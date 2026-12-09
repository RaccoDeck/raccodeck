const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
const HUD = '.nsp-so-stock-hud[data-nsp-injected="sales-order-quick-stock-hud"][data-nsp-shadow-surface="sales-order-quick-stock-hud"]';

/** Structural ownership only: no item-label comparison or stock-data transfer. */
export function stockLensNativeCell(target?: HTMLElement): HTMLTableCellElement | undefined {
  if (!target?.isConnected || target.closest(OWNED)) return undefined;
  const cell = target.closest<HTMLTableCellElement>('td, th');
  const row = cell?.parentElement;
  const table = row?.closest('table');
  if (!cell || row?.tagName !== 'TR' || !table || target.closest('tr') !== row || target.closest('table') !== table
    || cell.ownerDocument !== target.ownerDocument || table.ownerDocument !== target.ownerDocument) return undefined;
  return cell;
}

export function hasStockHudInNativeCell(target?: HTMLElement): boolean {
  const cell = stockLensNativeCell(target);
  if (!cell) return false;
  // The HUD producer appends its owned host directly into the recognized item cell.
  const hud = cell.querySelector<HTMLElement>(`:scope > ${HUD}`);
  return Boolean(hud?.isConnected && hud.ownerDocument === target?.ownerDocument && hud.parentElement === cell
    && hud.closest('tr') === cell.parentElement && hud.closest('table') === cell.closest('table'));
}
