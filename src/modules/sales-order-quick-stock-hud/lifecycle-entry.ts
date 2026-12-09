import { defineLifecycle } from '../../platform/contracts';
import type { NetSuiteSublistReference } from '../../core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isComputedVisible } from '../../core/dom/visible';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { getLocaleSnapshot, subscribeToLocale } from '../../ui/i18n';
import { evaluateStockHud, type StockLruCache } from './stock-calculator';
import { HUD_CLASS, OWNED, getStockHeaderRows, readStockRow, resolveStockCell, type StockRowObservation } from './row-reader';
import { mountStockHudTheme, removeStockHud, renderStockHudElement, stockHudHasFocus } from './presentation';

const ITEM_TABLE = '#item_splits, #item_table, [data-ns-sublist-id="item"], [data-sublist-id="item"]';
const LOCATION = '#location, [name="location"], input[id^="inpt_location"]';
let ownerSequence = 0;
interface RowState { observation: StockRowObservation; hud: HTMLElement; fingerprint: string; stale: boolean }
type RowStates = Map<HTMLTableRowElement, RowState>;

export function isSalesOrderPage(urlLike = location.href): boolean {
  try { return /\/(?:salesord|estimate)\.nl$/i.test(new URL(urlLike).pathname); }
  catch { return false; }
}

function locationKey(doc: Document): string {
  return JSON.stringify([...doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>(LOCATION)]
    .filter(element => !element.closest(ITEM_TABLE) && isComputedVisible(element, OWNED))
    .map(element => element.value ?? element.textContent));
}

/** Fresh DOM always wins; this cache parameter is only a compatibility sink. */
export function updateSalesOrderRowsHud(
  doc: Document = document,
  cache?: StockLruCache,
  states: RowStates = new Map(),
  sublists: readonly NetSuiteSublistReference[] = resolveNetSuiteUiAdapter(doc).collectSublists(100),
): void {
  const tables = new Set(sublists.filter(list => list.id === 'item' && list.element.tagName === 'TABLE').map(list => list.element as HTMLTableElement));
  // The shared collector does not discover a plain legacy #item_table without a machine class.
  doc.querySelectorAll<HTMLTableElement>('table#item_table').forEach(table => tables.add(table));
  const retained = new Set<HTMLElement>();
  const currentRows = new Set<HTMLTableRowElement>();
  const bodyLocation = locationKey(doc);
  let remaining = 500;
  cache?.clear();
  for (const table of tables) {
    const headers = getStockHeaderRows(table);
    for (const row of [...table.rows]) {
      if (remaining <= 0) break;
      if (row.closest('table') !== table) continue;
      const observation = readStockRow(row, headers);
      if (!observation) continue;
      remaining--;
      observation.contextKey = JSON.stringify([observation.stock.locationSource === 'inventorylocation' ? null : bodyLocation, observation.contextKey]);
      currentRows.add(row);
      const previous = states.get(row);
      const changed = previous && (previous.observation.contextKey !== observation.contextKey
        || previous.observation.locationCell !== observation.locationCell);
      const freshAvailability = previous && (previous.observation.availableCell !== observation.availableCell
        || previous.observation.availableRaw !== observation.availableRaw);
      const stale = Boolean((changed || previous?.stale) && !freshAvailability);
      if (stale) {
        observation.stock.unknownReason = 'context-changed';
        observation.stock.provenance = { ...observation.stock.provenance!, state: 'stale' };
      }
      // Identity includes document route, row and observed context; no label-to-ID fabrication.
      cache?.set(JSON.stringify([doc.location?.href, row.id || row.rowIndex, observation.contextKey]), observation.stock);
      const evaluated = evaluateStockHud(observation.stock);
      const fingerprint = JSON.stringify([getLocaleSnapshot().revision, { ...evaluated, provenance: { ...evaluated.provenance, asOf: '' } }]);
      let hud = previous?.hud;
      if (!hud?.isConnected || hud.parentElement !== observation.itemCell || previous?.fingerprint !== fingerprint) {
        const focused = Boolean(hud && stockHudHasFocus(hud));
        if (hud) removeStockHud(hud);
        hud = renderStockHudElement(doc, evaluated);
        observation.itemCell.append(hud);
        mountStockHudTheme(hud);
        if (focused) hud.shadowRoot?.querySelector<HTMLElement>('[data-stock-trigger]')?.focus({ preventScroll: true });
      }
      states.set(row, { observation, hud, fingerprint, stale });
      retained.add(hud);
    }
  }
  for (const [row, state] of states) if (!currentRows.has(row)) { removeStockHud(state.hud); states.delete(row); }
  doc.querySelectorAll<HTMLElement>(`.${HUD_CLASS}`).forEach(hud => { if (!retained.has(hud)) removeStockHud(hud); });
}

export function removeSalesOrderHuds(doc: Document = document): void {
  doc.querySelectorAll<HTMLElement>(`.${HUD_CLASS}`).forEach(removeStockHud);
}

export default defineLifecycle({
  page(context) {
    const adapter = context.uiAdapter;
    if (!adapter?.supports('content-document') || !adapter.supports('record-sublists-read')) return;
    const doc = adapter.contentDocument;
    const documentRoot = doc.documentElement;
    const contentFrame = doc.defaultView?.frameElement;
    const initialUrl = doc.location?.href ?? context.url;
    if (!isSalesOrderPage(initialUrl)) return;
    const scope = context.scope!;
    const states: RowStates = new Map();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const current = () => !disposed && !scope.disposed && !scope.signal.aborted
      && adapter.contentDocument === doc && doc.documentElement === documentRoot
      && (!contentFrame || (contentFrame.isConnected && 'contentDocument' in contentFrame && contentFrame.contentDocument === doc))
      && (doc.location?.href ?? context.url) === initialUrl;
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe(); untranslate();
      doc.removeEventListener('input', onChange, true);
      doc.removeEventListener('change', onChange, true);
      doc.defaultView?.removeEventListener('popstate', onRoute);
      doc.defaultView?.removeEventListener('hashchange', onRoute);
      for (const state of states.values()) removeStockHud(state.hud);
      states.clear(); removeSalesOrderHuds(doc);
    };
    const run = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (!current()) { cleanup(); return; }
      if (!adapter.isFormInited()) {
        for (const state of states.values()) removeStockHud(state.hud);
        states.clear();
        return;
      }
      updateSalesOrderRowsHud(doc, undefined, states, adapter.collectSublists(100));
    };
    const schedule = () => {
      if (!current()) { cleanup(); return; }
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(run, 120);
    };
    const invalidate = (target: Element) => {
      for (const [row, state] of states) {
        if (target.closest(ITEM_TABLE) && !row.contains(target)) continue;
        const contextCells = [state.observation.itemCell, state.observation.locationCell, resolveStockCell(row, 'units').cell];
        const bodyLocationChanged = target.matches(LOCATION) && !target.closest(ITEM_TABLE) && state.observation.stock.locationSource !== 'inventorylocation';
        if (!bodyLocationChanged && !contextCells.some(cell => cell?.contains(target))) continue;
        state.stale = true;
        removeStockHud(state.hud);
      }
    };
    function onChange(event: Event) {
      const target = event.target as Element | null;
      if (!target?.closest || target.closest(OWNED)) return;
      if (!target.closest(ITEM_TABLE) && !target.matches(LOCATION)) return;
      invalidate(target); schedule();
    }
    function onRoute() { if (!current()) cleanup(); }
    const unsubscribe = subscribeDomMutations(`stock-hud:${++ownerSequence}`, mutations => {
      if (!current()) { cleanup(); return; }
      const relevant = mutations.some(mutation => {
        const target = mutation.target.nodeType === 1 ? mutation.target as Element : mutation.target.parentElement;
        if (!target || target.closest(OWNED)) return false;
        if (mutation.type === 'childList' && [...mutation.addedNodes, ...mutation.removedNodes].every(node => node.nodeType === 1 && (node as Element).matches(OWNED))) return false;
        const changedElements = [...mutation.addedNodes, ...mutation.removedNodes]
          .filter((node): node is Element => node.nodeType === 1 && !(node as Element).matches(OWNED));
        const changedLocations = changedElements.flatMap(element => [
          ...(element.matches(LOCATION) ? [element] : []), ...element.querySelectorAll(LOCATION),
        ]);
        // NetSuite can replace the body selector without dispatching input/change.
        // Removed controls are detached: retain the mutation target's row/body context.
        if (!target.closest(ITEM_TABLE)) {
          for (const location of changedLocations) {
            if (!location.closest(ITEM_TABLE) && !location.closest(OWNED)) invalidate(location);
          }
        }
        const affectsRows = Boolean(target.closest(ITEM_TABLE) || target.matches(LOCATION) || mutation.attributeName === 'lang'
          || changedLocations.length || changedElements.some(element => element.matches(ITEM_TABLE) || element.querySelector(ITEM_TABLE)));
        if (affectsRows && (mutation.type !== 'attributes' || ['href', 'value'].includes(mutation.attributeName ?? ''))) invalidate(target);
        return affectsRows;
      });
      if (relevant) schedule();
    }, doc.documentElement, { characterData: true, attributeFilter: ['href', 'value', 'lang', 'hidden', 'aria-hidden', 'style', 'class', 'data-ns-field', 'data-field-id', 'data-ns-column-id', 'data-nsps-id'] });
    const untranslate = subscribeToLocale(run);
    doc.addEventListener('input', onChange, true);
    doc.addEventListener('change', onChange, true);
    doc.defaultView?.addEventListener('popstate', onRoute);
    doc.defaultView?.addEventListener('hashchange', onRoute);
    schedule();
    return cleanup;
  },
});
