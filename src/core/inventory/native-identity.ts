import { inventoryId, type InventoryTransaction } from './contract';
import { isComputedVisible } from '../dom/visible';

const OWNED = '[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot]';
/** Native URLs/explicit ID controls only; never infer identity from display text. */
export function readNativeInventoryId(target: Element, field: 'item' | 'inventorylocation' | 'location'): string | undefined {
  if (!target.isConnected || target.closest(OWNED)) return;
  const doc = target.ownerDocument, table = target.closest('table');
  const ids = new Set<string>(); let ambiguous = false;
  const nodes = [target, ...target.querySelectorAll('a[href],input,select')];
  for (const node of nodes) {
    if (node.closest(OWNED) || node.closest('table') !== table) continue;
    if (node.matches('a[href]')) {
      if (!isComputedVisible(node as HTMLElement, OWNED)) continue;
      try {
        const url = new URL(node.getAttribute('href')!, doc.location.href);
        const path = field === 'item' ? /^\/app\/common\/item\/(?:item|invtitem)\.nl$/i : /^\/app\/common\/otherlists\/locationtype\.nl$/i;
        if (url.origin !== doc.location.origin || url.username || url.password || !path.test(url.pathname)) continue;
        const id = url.searchParams.getAll('id');
        if (id.length !== 1 || !inventoryId(id[0])) ambiguous = true; else ids.add(id[0]);
      } catch { /* An unrelated URL is not identity. */ }
    } else if (node.matches('select,input[type="hidden"]') && (node.getAttribute('name') === field || node.getAttribute('data-ns-field') === field)) {
      const value = (node as HTMLInputElement | HTMLSelectElement).value;
      if (!inventoryId(value)) ambiguous = true; else ids.add(value);
    }
  }
  return !ambiguous && ids.size === 1 ? [...ids][0] : undefined;
}
export function savedInventoryTransaction(doc: Document, row?: Element, locationField: 'inventorylocation' | 'location' = 'inventorylocation'): InventoryTransaction | undefined {
  try {
    const url = new URL(doc.location.href), id = url.searchParams.get('id');
    if (!/^\/app\/accounting\/transactions\/(?:salesord|estimate|purchord|trnfrord|custinvc|cashsale)\.nl$/i.test(url.pathname)
      || !inventoryId(id) || url.searchParams.getAll('id').length !== 1 || /^(?:t|true|1)$/i.test(url.searchParams.get('e') ?? '') || url.searchParams.get('memdoc') === 'T') return;
    const keys = row ? [...row.querySelectorAll<HTMLInputElement>('input[type="hidden"][name="lineuniquekey"]')]
      .filter(node => !node.closest(OWNED) && node.closest('tr') === row).map(node => node.value) : [];
    const lineKey = keys.length === 1 && inventoryId(keys[0]) ? keys[0] : undefined;
    return { id, locationField, ...(lineKey ? { lineKey } : {}) };
  } catch { return; }
}
