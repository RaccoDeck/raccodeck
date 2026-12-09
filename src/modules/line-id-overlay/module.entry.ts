import type { FeatureEntry } from '../../core/feature-contract';
import { getLineIds } from '../../core/page-bridge/page-bridge';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';

const BADGE_CLASS = 'nsp-line-id-badge';
let activeCleanup: (() => void) | undefined;

const CSS = `
  :host {
    all: initial;
    display: inline-block; 
    margin-left: 4px; 
    vertical-align: middle;
    padding: 0 5px; 
    box-sizing: border-box;
    font: 600 10px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: #b3261e; 
    background: rgba(179,38,30,0.12);
    border: 1px solid rgba(179,38,30,0.4); 
    border-radius: 4px;
    cursor: pointer; 
    user-select: all; 
    white-space: nowrap;
    transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  }
  :host(:hover) { 
    background: rgba(179,38,30,0.22); 
  }
  :host(.${BADGE_CLASS}-new) { 
    opacity: 0.55; 
    cursor: default; 
  }
  :host(.${BADGE_CLASS}-copied) {
    background: rgba(34, 139, 34, 0.18);
    border-color: rgba(34, 139, 34, 0.6);
    color: #1b5e20;
  }
`;

function getSublistIds(ownerDocument: Document): string[] {
  const tables = ownerDocument.querySelectorAll<HTMLTableElement>('table.uir-machine-table[id]');
  const ids: string[] = [];
  tables.forEach(table => {
    const id = table.id.replace(/_(splits|tab)$/i, '');
    if (id && !id.startsWith('recmachcustrecord')) {
      ids.push(id.toLowerCase());
    }
  });
  return ids;
}

function createBadge(key: string, ownerDocument: Document, isCurrent: () => boolean, timers: Set<ReturnType<typeof setTimeout>>): HTMLSpanElement {
  const badge = ownerDocument.createElement('span');
  // Created decoration ownership must be explicit: native row certificates
  // cannot infer it from a class annotation on a potentially native element.
  badge.setAttribute('data-nsp-injected', 'line-id-overlay');
  badge.className = key === 'new' ? `${BADGE_CLASS} ${BADGE_CLASS}-new` : BADGE_CLASS;
  badge.title = key === 'new' ? 'Unsaved line' : 'Click to copy lineuniquekey';
  const root = badge.attachShadow({ mode: 'open' });
  const style = ownerDocument.createElement('style');
  style.textContent = CSS;
  const label = ownerDocument.createElement('span');
  label.textContent = key === 'new' ? 'new' : `key ${key}`;
  root.append(style, label);
  if (key !== 'new') {
    badge.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isCurrent() || !badge.isConnected) return;
      ownerDocument.defaultView?.navigator.clipboard?.writeText(key).then(() => {
        if (!isCurrent() || !badge.isConnected) return;
        label.textContent = 'copied!';
        badge.classList.add(`${BADGE_CLASS}-copied`);
        badge.title = `Copied lineuniquekey: ${key}`;
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (isCurrent() && badge.isConnected) {
            label.textContent = `key ${key}`;
            badge.classList.remove(`${BADGE_CLASS}-copied`);
            badge.title = 'Click to copy lineuniquekey';
          }
        }, 1200);
        timers.add(timer);
      }).catch(() => undefined);
    });
  }
  return badge;
}

function cleanup(): void {
  activeCleanup?.();
}

function mountLineIdOverlay(context: Parameters<NonNullable<FeatureEntry['onEnable']>>[0]): void {
  if (context.scope?.signal.aborted) return;
  cleanup();
  const ownerDocument = context.uiAdapter?.contentDocument ?? context.pageContext?.targetDocument ?? document;
  const originalUrl = getNetSuiteApplicationDocumentUrl(ownerDocument) ?? context.url;
  const owned = new Map<Element, { key: string; badge: HTMLSpanElement; cell: Element }>();
  const ownedNodes = new WeakSet<Node>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;
  let generation = 0;
  let pending = false;
  let dirty = false;
  const isCurrent = () => !disposed && !context.scope?.signal.aborted
    && (!context.uiAdapter || context.uiAdapter.contentDocument === ownerDocument)
    && (getNetSuiteApplicationDocumentUrl(ownerDocument) ?? context.url) === originalUrl;
  const scan = async () => {
    if (!isCurrent()) return;
    const request = generation;
    const tables = [...ownerDocument.querySelectorAll<HTMLTableElement>('table.uir-machine-table[id]')];
    const tableIds = tables.map(table => table.id);
    const rowsBefore = tables.flatMap(table => [...table.querySelectorAll('tr.uir-machine-row')]);
    const rowKeys = rowsBefore.map(row => [row.getAttribute('data-lineuniquekey'), row.getAttribute('data-nsp-line-unique-key')]);
    const sublists = getSublistIds(ownerDocument);
    const response = sublists.length ? await getLineIds(sublists) : { ok: true as const, data: {} };
    if (!isCurrent() || request !== generation || !response.ok) return;
    if (tables.some((table, index) => !table.isConnected || table.id !== tableIds[index])) return;
    const currentRows = [...ownerDocument.querySelectorAll('table.uir-machine-table[id] tr.uir-machine-row')];
    if (currentRows.length !== rowsBefore.length || currentRows.some((row, index) => row !== rowsBefore[index]
      || row.getAttribute('data-lineuniquekey') !== rowKeys[index][0]
      || row.getAttribute('data-nsp-line-unique-key') !== rowKeys[index][1])) return;
    const retained = new Set<Element>();
    for (const table of tables) {
      const keys = response.data[table.id.replace(/_(splits|tab)$/i, '').toLowerCase()];
      [...table.querySelectorAll('tr.uir-machine-row')].forEach((row, index) => {
        const key = keys?.[index];
        const cell = row.querySelector('td:first-child');
        if (!key || !cell) return;
        retained.add(row);
        const old = owned.get(row);
        if (old?.key === key && old.cell === cell && old.badge.parentElement === cell) return;
        old?.badge.remove();
        const badge = createBadge(key, ownerDocument, isCurrent, timers);
        ownedNodes.add(badge);
        owned.set(row, { key, cell, badge });
        cell.append(badge);
      });
    }
    for (const [row, record] of owned) {
      if (!retained.has(row)) { record.badge.remove(); owned.delete(row); }
    }
  };
  const drain = () => {
    if (!isCurrent()) { dirty = false; return; }
    if (pending || !dirty) return;
    pending = true;
    dirty = false;
    // The typed promise can time out before its browser executor finishes.
    // Serialize this mount's promises, without claiming executor cancellation.
    void scan().catch(() => undefined).finally(() => {
      pending = false;
      if (!isCurrent()) { dirty = false; return; }
      drain();
    });
  };
  const schedule = () => {
    // Invalidate immediately, including while an older read is still pending.
    generation += 1;
    dirty = isCurrent();
    drain();
  };
  const relevant = (record: MutationRecord) => {
    const changed = [...record.addedNodes, ...record.removedNodes];
    if (record.type === 'childList' && changed.length && changed.every(node => ownedNodes.has(node))) return false;
    const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
    if (target?.closest(`.${BADGE_CLASS}`)) return false;
    return !!target?.closest('table.uir-machine-table') || changed.some(node => node.nodeType === 1
      && ((node as Element).matches('table.uir-machine-table') || (node as Element).querySelector('table.uir-machine-table')));
  };
  const unsubscribe = subscribeDomMutations('line-id-overlay', records => {
    if (records.some(relevant)) schedule();
  }, ownerDocument.documentElement, { attributeFilter: ['id', 'class', 'data-lineuniquekey', 'data-nsp-line-unique-key'] });
  const dispose = () => {
    if (disposed) return;
    disposed = true; generation += 1; dirty = false; unsubscribe();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    for (const { badge } of owned.values()) badge.remove();
    owned.clear();
    if (activeCleanup === dispose) activeCleanup = undefined;
  };
  activeCleanup = dispose;
  context.scope?.add(dispose);
  schedule();
}

const entry: FeatureEntry = {
  onEnable(context) {
    mountLineIdOverlay(context);
  },

  onDisable() {
    cleanup();
  },

  onPageLoad(context) {
    mountLineIdOverlay(context);
  },
};

export default entry;
