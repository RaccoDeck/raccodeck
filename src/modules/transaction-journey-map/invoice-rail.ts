import { createSvgIcon } from '../../core/icons/svg-icon';
import type { FeatureContext } from '../../core/feature-contract';
import { Z_INDEX } from '../../core/ui-kit/z-index';
import { t } from '../../ui/i18n';
import { captureReadableJourneyTransaction } from './next-frame-channel';

type JourneyForm = NonNullable<ReturnType<typeof captureReadableJourneyTransaction>>;
type Authorize = (form: JourneyForm, assertCurrent: () => void) => Promise<unknown>;

const drawerSelector = 'ns-ui-toolkit-record-tab-drawer';
const railSelector = ':scope > .ns-ui-toolkit-record-tab-drawer__inner > .ns-ui-toolkit-tab-drawer > oj-tab-bar.tab-drawer__tab-bar.oj-tabbar-vertical.oj-tabbar-icon-only[role="tablist"][data-automation-type="ns-ui-tab-bar"]';
const tabSelector = ':scope > .oj-tabbar-listview-container > .oj-tabbar-listview > ul.oj-tabbar-element.oj-tabbar-has-icons[role="presentation"] > li.oj-tabbar-item-element[role="presentation"] > a[role="tab"][data-automation-type="ns-ui-tab-bar-tab"]';
const buttonId = 'nsp-tjm-rail-button';
const mapId = 'nsp-transaction-journey-map';
const owners = new WeakMap<Document, {
  dispose: () => void;
  adopt: (context: FeatureContext) => boolean;
  expanded: (open: boolean) => void;
  takeFocus: () => HTMLElement | undefined;
}>();

export function disposeJourneyRail(doc: Document) { owners.get(doc)?.dispose(); }
export function setJourneyRailExpanded(doc: Document, open: boolean) { owners.get(doc)?.expanded(open); }
export function takeJourneyRailFocus(doc: Document) { return owners.get(doc)?.takeFocus(); }

export function mountJourneyRail(view: Window & typeof globalThis, context: FeatureContext, authorize: Authorize) {
  const doc = view.document;
  if (owners.get(doc)?.adopt(context)) return;
  disposeJourneyRail(doc);
  const holder = doc.createElement('span');
  holder.dataset.nspInjected = 'true';
  holder.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;';
  // The native rail paints at the inline layer, even over later flex siblings.
  holder.style.zIndex = String(Z_INDEX.sticky);
  const button = doc.createElement('button');
  button.id = buttonId;
  button.type = 'button';
  button.title = 'RaccoDeck — ' + t('tjmOpenDrawer', 'Open transaction journey');
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-controls', mapId);
  const expanded = (open: boolean) => button.setAttribute('aria-expanded', String(open));
  expanded(!!doc.querySelector('#' + mapId + '.nsp-tjm-drawer'));
  const svg = createSvgIcon(doc, 'route', { size: 24 });
  svg.setAttribute('focusable', 'false');
  button.append(svg);
  const style = doc.createElement('style');
  style.textContent = '#'+buttonId+'{position:absolute;pointer-events:auto;display:grid;place-items:center;box-sizing:border-box;margin:0;padding:0;border:0;border-radius:4px;color:var(--oj-core-text-color-secondary,inherit);background:transparent;cursor:pointer}'+
    '#'+buttonId+':hover,#'+buttonId+'[aria-expanded="true"]{background:var(--oj-core-bg-color-hover,rgba(100,100,100,.12))}'+
    '#'+buttonId+':focus-visible{outline:2px solid currentColor;outline-offset:-3px}';
  holder.append(style, button);

  let disposed = false, returnFocus = false, launching = false;
  let rail: Element | undefined, authorized: JourneyForm | undefined, pending: JourneyForm | undefined;
  let animation = 0;
  const current = () => !disposed && !context.scope?.signal.aborted && view.location.href === context.url;
  // The holder is outside Oracle JET's tab list and flex layout. Derive the next row
  // from the actual icon spacing, including when the native drawer or viewport resizes.
  function position() {
    if (!rail?.isConnected || !authorized?.current() || !current()) { holder.remove(); return; }
    const visible = (start: Element, stop?: Element) => {
      for (let node: Element | null = start; node && node !== stop; node = node.parentElement) {
        if (node.matches('[hidden],[inert],[aria-hidden="true"]')) return false;
        const style = view.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      }
      return true;
    };
    if (!visible(rail)) { holder.remove(); return; }
    const rows = Array.from(rail.querySelectorAll(tabSelector)).filter(anchor => visible(anchor, rail))
      .map(anchor => ({ anchor, row: anchor.parentElement!, rect: anchor.parentElement!.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0);
    const lastRow = rows.at(-1);
    if (!lastRow) { holder.remove(); return; }
    const last = lastRow.rect, previous = rows.at(-2)?.rect;
    const bounds = rail.getBoundingClientRect();
    let step = last.height;
    if (previous) {
      step = Math.max(step, last.top + last.height / 2 - previous.top - previous.height / 2);
    } else {
      const style = view.getComputedStyle(lastRow.row);
      const pixels = (value: string) => value.endsWith('px') ? Math.max(0, parseFloat(value)) : 0;
      step += pixels(view.getComputedStyle(lastRow.row.parentElement!).rowGap) + pixels(style.marginTop) + pixels(style.marginBottom);
    }
    const top = last.top + step;
    if (!bounds.width || !bounds.height || top + last.height > bounds.bottom || last.left < bounds.left || last.right > bounds.right) {
      holder.remove(); return;
    }
    // Paint after the native rail in its own stacking context. Only the button accepts pointer events.
    if (rail.nextElementSibling !== holder) rail.after(holder);
    const origin = holder.getBoundingClientRect();
    button.style.color = view.getComputedStyle(lastRow.anchor).color;
    Object.assign(button.style, { left: (last.left - origin.left) + 'px', top: (top - origin.top) + 'px',
      width: last.width + 'px', height: last.height + 'px' });
  }
  function schedulePosition() {
    if (!animation && !disposed) animation = view.requestAnimationFrame(() => { animation = 0; position(); });
  }
  const Observer = view.MutationObserver;
  const observer = new Observer(reconcile);
  const resize = view.ResizeObserver ? new view.ResizeObserver(schedulePosition) : undefined;
  function reconcile() {
    if (!current()) { dispose(); return; }
    observer.disconnect();
    resize?.disconnect();
    const drawers = doc.querySelectorAll(drawerSelector);
    const drawer = drawers.length === 1 && !drawers[0].closest('[data-nsp-injected],[data-nsp-overlay-portal],[data-nsp-shadow-surface],[id^="nsp-"]') ? drawers[0] : undefined;
    const rails = drawer?.querySelectorAll(railSelector);
    rail = rails?.length === 1 ? rails[0] : undefined;
    // Observe direct ancestor replacement and the small native tab list. Edits to
    // invoice fields and sublists never schedule rail work.
    const visibilityAttributes = ['hidden', 'inert', 'aria-hidden', 'style', 'class'];
    const structure = { childList: true, attributes: true, attributeFilter: visibilityAttributes };
    const observeParents = (node: Element | null) => {
      for (let parent = node?.parentElement; parent; parent = parent.parentElement) observer.observe(parent, structure);
    };
    for (const frame of doc.querySelectorAll('iframe#classicIframe')) {
      observeParents(frame);
      observer.observe(frame, { attributes: true, attributeFilter: ['src', 'srcdoc', 'sandbox', 'id'] });
    }
    for (const candidate of drawers) observeParents(candidate);
    if (drawer) {
      const inner = drawer.querySelector(':scope > .ns-ui-toolkit-record-tab-drawer__inner');
      observer.observe(drawer, structure);
      if (inner) observer.observe(inner, structure);
      const layout = inner?.querySelector(':scope > .ns-ui-toolkit-tab-drawer');
      if (layout) observer.observe(layout, structure);
    }
    if (!rail) { holder.remove(); return; }
    observer.observe(rail, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'data-automation-type', ...visibilityAttributes] });
    resize?.observe(rail);
    rail.querySelectorAll(tabSelector).forEach(tab => resize?.observe(tab.parentElement!));
    if (authorized?.current()) { position(); return; }
    holder.remove();
    authorized = undefined;
    if (pending?.current()) return;
    const form = captureReadableJourneyTransaction(view);
    if (!form) return;
    pending = form;
    const assertCurrent = () => { if (!current() || !form.current()) throw new Error('The transaction frame changed.'); };
    void authorize(form, assertCurrent).then(() => {
      if (current() && form.current() && pending === form) { authorized = form; position(); }
    }).catch(() => { /* The Tools menu retains its normal availability and feedback. */ })
      .finally(() => { if (pending === form) pending = undefined; });
  }
  button.addEventListener('click', async () => {
    if (launching || !current() || !authorized?.current() || !rail?.isConnected || !button.isConnected) return;
    const target = authorized;
    launching = returnFocus = true;
    try {
      const { launchFeature } = await import('../../core/content-orchestrator');
      if (!current() || !target.current()) return;
      const result = await launchFeature('transaction-journey-map', context.url, { isTopFrame: true });
      if (!result.ok) { returnFocus = false; authorized = undefined; reconcile(); }
    } catch { returnFocus = false; }
    finally { launching = false; }
  });
  const onLoad = (event: Event) => { if ((event.target as Element)?.id === 'classicIframe') reconcile(); };
  doc.addEventListener('load', onLoad, true);
  view.addEventListener('resize', schedulePosition);
  doc.addEventListener('scroll', schedulePosition, { capture: true, passive: true });
  const timers = [200, 800, 2000, 5000, 10000].map(delay => view.setTimeout(() => { if (!holder.isConnected) reconcile(); }, delay));
  function dispose() {
    if (disposed) return;
    disposed = true;
    owners.delete(doc);
    observer.disconnect();
    resize?.disconnect();
    view.cancelAnimationFrame(animation);
    timers.forEach(timer => view.clearTimeout(timer));
    view.removeEventListener('resize', schedulePosition);
    doc.removeEventListener('scroll', schedulePosition, true);
    doc.removeEventListener('load', onLoad, true);
    holder.remove();
  }
  function bind(next: FeatureContext) {
    context = next;
    next.scope?.add(() => { if (context === next) dispose(); });
  }
  owners.set(doc, { dispose, expanded, adopt(next) {
    // Enable and page hooks run back to back. Keep the actual focused/pressed
    // control connected while its cleanup passes to the current page scope.
    if (!current() || next.url !== context.url || next.scope?.signal.aborted) return false;
    bind(next);
    reconcile();
    return true;
  }, takeFocus() {
    const target = returnFocus && button.isConnected ? button : undefined;
    returnFocus = false;
    return target;
  } });
  bind(context);
  reconcile();
}
