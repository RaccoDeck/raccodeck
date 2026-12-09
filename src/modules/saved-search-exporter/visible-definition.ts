import { isComputedVisible } from '../../core/dom/visible';
import { snapshotDomTable } from '../../core/netsuite/dom-tables';
import type { SavedSearchDefinitionSection } from './template-schema';

const OWNED_UI = '[id^="nsp-"], [data-nsp-injected], [data-nsp-command-center-host], [data-nsp-workbench-host], [data-nsp-overlay-portal]';
const visible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_UI);

/** Visible DOM sections only, never a reconstruction of the saved API definition. */
export function collectVisibleSavedSearchDefinition(root: ParentNode): {
  columns: SavedSearchDefinitionSection[];
  criteria: SavedSearchDefinitionSection[];
} {
  const result = { columns: [] as SavedSearchDefinitionSection[], criteria: [] as SavedSearchDefinitionSection[] };
  for (const [index, table] of Array.from(root.querySelectorAll<HTMLTableElement>('table')).entries()) {
    if (!visible(table)) continue;
    const snapshot = snapshotDomTable(table, index, { isVisible: visible });
    if (!snapshot.rows.length) continue;
    // Generated "Column 1" fallback labels and business values are not structural evidence.
    const labels = [snapshot.caption, ...snapshot.headers.filter(label => !/^Column \d+$/i.test(label))].join(' ');
    const criteria = /^(?:filters|summaryfilters)_(?:splits|table)$/i.test(table.id)
      || /\b(?:criteria|filters?|operator)\b/i.test(labels);
    const columns = /^returnfields_(?:splits|table)$/i.test(table.id)
      || /\b(?:results?|columns?|summary|sort by|function)\b/i.test(labels);
    const section = { title: snapshot.caption, headers: snapshot.headers, rows: snapshot.rows };
    if (criteria) result.criteria.push(section);
    if (columns) result.columns.push(section);
  }
  return result;
}
