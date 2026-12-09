import {
  getNetSuiteColumnIdFromHeader,
  inferFieldKind,
  isInsideRaccoDeckOwnedSurface,
  readElementValue,
  removeInjectedText,
  type NetSuiteFieldReference,
} from './dom-fields';
import type { NetSuiteCollectionResult, NetSuiteUiAdapter } from './ui-adapter';

const CELL = 'td, th, [role="gridcell"], [role="cell"], [role="columnheader"]';
const GRID = 'table, [role="grid"], [role="table"], [role="treegrid"], oj-table';
const HEADER = 'th, [role="columnheader"], td.listheadertd, td.listheadertdleft, .uir-list-header-td, .uir-machine-headerrow > td, .uir-list-headerrow > td, .listheaderrow > td, tr[id$="_headerrow"] > td';

function identity(element: HTMLElement): string | undefined {
  return element.getAttribute('data-ns-tooltip-field')?.trim() || getNetSuiteColumnIdFromHeader(element);
}

/** UI placement/targeting only. Never merge these anchors into body/schema data. */
export function collectNetSuiteFieldIdentityAnchors(
  adapter: NetSuiteUiAdapter,
  maxCandidates = Number.POSITIVE_INFINITY,
): NetSuiteCollectionResult<NetSuiteFieldReference> {
  const contentRoot = adapter.contentRoot;
  const contentDocument = adapter.contentDocument;
  const current = () => adapter.contentRoot === contentRoot && adapter.contentDocument === contentDocument;
  const limit = Number.isFinite(maxCandidates) ? Math.max(0, Math.floor(maxCandidates)) : Number.POSITIVE_INFINITY;
  const semantic = adapter.collectFieldsResult(limit);
  if (semantic.status !== 'available' && semantic.status !== 'partial') return semantic;
  const stale = (): NetSuiteCollectionResult<NetSuiteFieldReference> => ({
    status: 'pending', items: [], complete: false,
    assessment: { state: 'pending', reason: 'The native content target changed during field collection.', evidence: ['content:changed'] },
  });
  if (!current()) return stale();
  const inScope = (element: HTMLElement) => element.ownerDocument === contentDocument &&
    contentRoot.contains(element) && !isInsideRaccoDeckOwnedSurface(element);
  const items = semantic.items.filter(({ labelElement }) => inScope(labelElement)).slice(0, limit);
  const seen = new Set(items.map(({ labelElement }) => labelElement));
  const uiMode = adapter.contentMode;
  const gridHeaders = new Map<Element, Map<string, HTMLElement[]>>();
  if (items.length < limit) {
    const candidates = adapter.queryContentAll<HTMLElement>(CELL);
    if (!current()) return stale();
    for (const cell of candidates) {
      if (items.length >= limit) break;
      if (seen.has(cell) || !inScope(cell)) continue;
      const id = identity(cell);
      if (!id) continue;
      const grid = cell.closest(GRID);
      const isHeader = cell.matches(HEADER);
      if (grid && !gridHeaders.has(grid)) {
        const byId = new Map<string, HTMLElement[]>();
        for (const header of grid.querySelectorAll<HTMLElement>(HEADER)) {
          const headerId = identity(header);
          if (!headerId || !inScope(header) || header.closest(GRID) !== grid) continue;
          const matches = byId.get(headerId) ?? [];
          matches.push(header);
          byId.set(headerId, matches);
        }
        gridHeaders.set(grid, byId);
      }
      const headers = grid ? gridHeaders.get(grid)?.get(id) ?? [] : [];
      const label = headers.length === 1 ? removeInjectedText(headers[0]) || id : id;
      const control = [...cell.querySelectorAll<HTMLElement>('input, textarea, select')].find((element) =>
        element.closest(CELL) === cell && !isInsideRaccoDeckOwnedSurface(element),
      );
      const valueElement = isHeader ? undefined : control ?? cell;
      items.push({
        id, label, labelElement: cell, valueElement,
        value: isHeader ? '' : control ? readElementValue(control) : removeInjectedText(cell),
        fieldKind: isHeader ? 'empty' : inferFieldKind(valueElement),
        uiMode,
      });
      seen.add(cell);
    }
  }
  return current() ? { ...semantic, items } : stale();
}
