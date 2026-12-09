import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import {
  type NetSuiteFieldReference,
  type NetSuiteSublistReference,
} from '../../core/netsuite/dom-fields';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const FIELD_SUBLIST_METADATA_FIELD_LIMIT = 500;
export const FIELD_SUBLIST_METADATA_SUBLIST_LIMIT = 100;
export const FIELD_SUBLIST_METADATA_FIELD_RENDER_LIMIT = 250;
export const FIELD_SUBLIST_METADATA_SUBLIST_RENDER_LIMIT = 50;
export const FIELD_SUBLIST_METADATA_COLUMN_SUMMARY_LIMIT = 2_000;

export interface FieldSublistMetadataReport {
  capture: {
    fieldsTruncated: boolean;
    sublistsTruncated: boolean;
    truncated: boolean;
  };
  context: ReturnType<typeof getNetSuiteUrlContext>;
  fields: Array<{
    id: string;
    label: string;
    uiMode: string;
    valueKind: 'empty' | 'input' | 'text';
  }>;
  sublists: Array<{
    id: string;
    label: string;
    rowCount: number;
    columnCount: number;
    columns: Array<{ id?: string; index: number; label: string }>;
  }>;
  url: string;
}

function getValueKind(field: NetSuiteFieldReference): 'empty' | 'input' | 'text' {
  if (!field.value) return 'empty';
  if (field.valueElement?.matches('input, textarea, select')) {
    return 'input';
  }
  return 'text';
}

export function buildFieldSublistMetadataReport(
  url: string,
  root: ParentNode = document,
  contextRoot: ParentNode = root,
): FieldSublistMetadataReport {
  const adapter = resolveNetSuiteUiAdapter(root);
  const fieldCandidates = adapter.collectFields(FIELD_SUBLIST_METADATA_FIELD_LIMIT + 1);
  const sublistCandidates = adapter.collectSublists(FIELD_SUBLIST_METADATA_SUBLIST_LIMIT + 1);
  const fields = fieldCandidates.slice(0, FIELD_SUBLIST_METADATA_FIELD_LIMIT);
  const sublists = sublistCandidates.slice(0, FIELD_SUBLIST_METADATA_SUBLIST_LIMIT);
  const fieldsTruncated = fieldCandidates.length > fields.length;
  const sublistsTruncated = sublistCandidates.length > sublists.length;

  return {
    capture: {
      fieldsTruncated,
      sublistsTruncated,
      truncated: fieldsTruncated || sublistsTruncated,
    },
    context: getNetSuiteUrlContext(url, contextRoot),
    fields: fields.map((field) => ({
      id: field.id,
      label: field.label,
      uiMode: field.uiMode,
      valueKind: getValueKind(field),
    })),
    sublists: sublists.map((sublist) => ({
      id: sublist.id,
      label: sublist.label,
      rowCount: sublist.rowCount,
      columnCount: sublist.columnCount,
      columns: sublist.columns.map((column) => ({ ...column })),
    })),
    url,
  };
}

function appendCell(row: HTMLTableRowElement, text: string): HTMLTableCellElement {
  const cell = row.ownerDocument.createElement('td');
  cell.textContent = text;
  row.appendChild(cell);
  return cell;
}

function appendCodeCell(row: HTMLTableRowElement, text: string): HTMLTableCellElement {
  const cell = appendCell(row, '');
  const code = row.ownerDocument.createElement('code');
  code.textContent = text;
  cell.appendChild(code);
  return cell;
}

function makeTable(ownerDocument: Document, headers: string[]): HTMLTableElement {
  const table = ownerDocument.createElement('table');
  const head = ownerDocument.createElement('thead');
  const row = ownerDocument.createElement('tr');
  for (const header of headers) {
    const th = ownerDocument.createElement('th');
    th.textContent = header;
    row.appendChild(th);
  }
  head.appendChild(row);
  table.appendChild(head);
  table.appendChild(ownerDocument.createElement('tbody'));
  return table;
}

function summarizeColumns(sublist: Pick<NetSuiteSublistReference, 'columns'>): string {
  if (!sublist.columns.length) return '';
  const summary = sublist.columns.map((column) => column.id || column.label).join(', ');
  return summary.length <= FIELD_SUBLIST_METADATA_COLUMN_SUMMARY_LIMIT
    ? summary
    : `${summary.slice(0, FIELD_SUBLIST_METADATA_COLUMN_SUMMARY_LIMIT - 3)}...`;
}

export function renderFieldSublistMetadataPanel(
  container: HTMLElement,
  context?: FeatureContext,
): void {
  const panelDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    context ?? { url: panelDocument.location.href },
    panelDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const hostDocument = context?.uiAdapter?.hostDocument ?? panelDocument;
  const report = buildFieldSublistMetadataReport(target.expectedUrl, target.contentDocument, hostDocument);
  const root = panelDocument.createElement('div');

  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.context.pageType} | ${report.context.uiMode} | ${report.fields.length} fields | ${report.sublists.length} sublists${report.capture.truncated ? ' | bounded result' : ''}`;
  root.appendChild(summary);

  const copy = panelDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy metadata JSON';
  copy.addEventListener('click', () => panelDocument.defaultView?.navigator.clipboard?.writeText(JSON.stringify(report, null, 2)).catch(() => undefined));
  root.appendChild(copy);

  const fieldTitle = panelDocument.createElement('h3');
  fieldTitle.textContent = 'Fields';
  root.appendChild(fieldTitle);

  const fieldTable = makeTable(panelDocument, ['Field ID', 'Label', 'Value kind', 'UI']);
  const fieldBody = fieldTable.tBodies[0];
  for (const field of report.fields.slice(0, FIELD_SUBLIST_METADATA_FIELD_RENDER_LIMIT)) {
    const row = panelDocument.createElement('tr');
    appendCodeCell(row, field.id);
    appendCell(row, field.label);
    appendCell(row, field.valueKind);
    appendCell(row, field.uiMode);
    fieldBody.appendChild(row);
  }
  root.appendChild(fieldTable);
  if (report.fields.length > FIELD_SUBLIST_METADATA_FIELD_RENDER_LIMIT) {
    const note = panelDocument.createElement('p');
    note.className = 'muted';
    note.textContent = `Table preview limited to ${FIELD_SUBLIST_METADATA_FIELD_RENDER_LIMIT} fields; copied JSON keeps the bounded report.`;
    root.appendChild(note);
  }

  const sublistTitle = panelDocument.createElement('h3');
  sublistTitle.textContent = 'Sublists';
  root.appendChild(sublistTitle);

  const sublistTable = makeTable(panelDocument, ['Sublist ID', 'Label', 'Rows', 'Columns', 'Column IDs']);
  const sublistBody = sublistTable.tBodies[0];
  for (const sublist of report.sublists.slice(0, FIELD_SUBLIST_METADATA_SUBLIST_RENDER_LIMIT)) {
    const row = panelDocument.createElement('tr');
    appendCodeCell(row, sublist.id);
    appendCell(row, sublist.label);
    appendCell(row, String(sublist.rowCount));
    appendCell(row, String(sublist.columnCount));
    appendCell(row, summarizeColumns(sublist));
    sublistBody.appendChild(row);
  }
  root.appendChild(sublistTable);
  if (report.sublists.length > FIELD_SUBLIST_METADATA_SUBLIST_RENDER_LIMIT) {
    const note = panelDocument.createElement('p');
    note.className = 'muted';
    note.textContent = `Table preview limited to ${FIELD_SUBLIST_METADATA_SUBLIST_RENDER_LIMIT} sublists; copied JSON keeps the bounded report.`;
    root.appendChild(note);
  }

  container.textContent = '';
  container.appendChild(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'field-sublist-metadata', context });
  },
  renderPanel(container, context) {
    renderFieldSublistMetadataPanel(container, context);
  },
};

export default entry;
