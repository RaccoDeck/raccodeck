import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { openWorkbench } from '../../core/ui-kit/workbench';

const RECORD_CATALOG_ENDPOINT = '/app/recordscatalog/rcendpoint.nl';
const CATALOG_PARAMETERS = {
  catalogType: 'SUITEQL',
  structureType: 'FLAT',
};

export interface SuiteQlRecordType {
  id: string;
  isAvailable?: boolean;
  label: string;
}

export interface SuiteQlField {
  dataType?: string;
  fieldType?: string;
  id: string;
  isAvailable?: boolean;
  label: string;
}

export interface SuiteQlJoin {
  cardinality?: string;
  fieldId?: string;
  id: string;
  label: string;
  targetTable?: string;
}

export interface SuiteQlRecordTypeDetail extends SuiteQlRecordType {
  fields: SuiteQlField[];
  joins: SuiteQlJoin[];
}

export interface SuiteQlSchemaListSnapshot {
  schemaVersion: 1;
  source: 'record-catalog-suiteql';
  tableCount: number;
  tables: SuiteQlRecordType[];
}

export interface SuiteQlTableSchemaSnapshot {
  fieldCount: number;
  joinCount: number;
  schemaVersion: 1;
  source: 'record-catalog-suiteql';
  table: SuiteQlRecordTypeDetail;
}

function buildRecordCatalogUrl(action: string, data: Record<string, unknown>, origin = location.origin): string {
  const payload = { ...CATALOG_PARAMETERS, ...data };
  const url = new URL(RECORD_CATALOG_ENDPOINT, origin);
  url.searchParams.set('action', action);
  url.searchParams.set('data', JSON.stringify(payload));
  return url.toString();
}

async function fetchCatalog<T>(action: string, data: Record<string, unknown>, origin?: string): Promise<T> {
  const response = await fetch(buildRecordCatalogUrl(action, data, origin), { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`${action} failed: ${response.status} ${response.statusText}`);
  const contentType = response.headers.get('content-type') ?? '';
  const body = await response.text();
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error(
      `${action} did not return Record Catalog JSON (${contentType || 'unknown content type'}). ` +
        'Confirm Record Catalog access for the current role.',
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`${action} returned invalid Record Catalog JSON.`);
  }
  const payload = typeof json === 'object' && json !== null ? json as Record<string, unknown> : null;
  if (payload?.status !== 'ok') throw new Error(`${action} returned an unexpected response.`);
  return payload.data as T;
}

export async function fetchSuiteQlRecordTypes(origin?: string): Promise<SuiteQlRecordType[]> {
  const data = await fetchCatalog<unknown[]>('getRecordTypes', {}, origin);
  return (Array.isArray(data) ? data : [])
    .filter((item): item is Record<string, unknown> => {
      return typeof item === 'object' && item !== null && (item as Record<string, unknown>).type === 'RECORD_TYPE';
    })
    .map((item) => ({
      id: String(item.id ?? ''),
      isAvailable: item.isAvailable === true,
      label: String(item.label ?? item.id ?? ''),
    }))
    .filter((item) => item.id);
}

export async function fetchSuiteQlRecordTypeDetail(scriptId: string, origin?: string): Promise<SuiteQlRecordTypeDetail> {
  const data = await fetchCatalog<Record<string, unknown>>('getRecordTypeDetail', { scriptId }, origin);
  const fields = Array.isArray(data.fields) ? data.fields : [];
  const joins = Array.isArray(data.joins) ? data.joins : [];

  return {
    id: String(data.id ?? scriptId),
    isAvailable: data.isAvailable === true,
    label: String(data.label ?? scriptId),
    fields: fields
      .filter((field): field is Record<string, unknown> => typeof field === 'object' && field !== null)
      .map((field) => ({
        dataType: field.dataType ? String(field.dataType) : undefined,
        fieldType: field.fieldType ? String(field.fieldType) : undefined,
        id: String(field.id ?? ''),
        isAvailable: field.isAvailable === true,
        label: String(field.label ?? field.id ?? ''),
      }))
      .filter((field) => field.id),
    joins: joins
      .filter((join): join is Record<string, unknown> => typeof join === 'object' && join !== null)
      .map((join) => {
        const target = typeof join.sourceTargetType === 'object' && join.sourceTargetType !== null
          ? join.sourceTargetType as Record<string, unknown>
          : {};
        return {
          cardinality: join.cardinality ? String(join.cardinality) : undefined,
          fieldId: join.fieldId ? String(join.fieldId) : undefined,
          id: String(join.id ?? ''),
          label: String(join.label ?? target.label ?? join.id ?? ''),
          targetTable: target.id ? String(target.id) : undefined,
        };
      })
      .filter((join) => join.id || join.targetTable),
  };
}

export function buildSuiteQlSchemaListSnapshot(recordTypes: SuiteQlRecordType[]): SuiteQlSchemaListSnapshot {
  return {
    schemaVersion: 1,
    source: 'record-catalog-suiteql',
    tableCount: recordTypes.length,
    tables: recordTypes,
  };
}

export function buildSuiteQlTableSchemaSnapshot(detail: SuiteQlRecordTypeDetail): SuiteQlTableSchemaSnapshot {
  return {
    fieldCount: detail.fields.length,
    joinCount: detail.joins.length,
    schemaVersion: 1,
    source: 'record-catalog-suiteql',
    table: detail,
  };
}

export function serializeSuiteQlSchemaSnapshot(
  snapshot: SuiteQlSchemaListSnapshot | SuiteQlTableSchemaSnapshot,
): string {
  return JSON.stringify(snapshot, null, 2);
}

export function buildSuiteQlSchemaFilename(
  target: { tableId?: string; type: 'table' | 'tables' },
  extension = 'json',
  urlLike = location.href,
): string {
  let accountId: string | undefined;
  try {
    accountId = getNetSuiteUrlContext(urlLike).accountId;
  } catch {
    accountId = undefined;
  }

  return buildExportFilename(
    [
      'netsuite',
      'suiteql-schema',
      accountId ? `account-${accountId}` : undefined,
      target.type === 'tables' ? 'tables' : `table-${target.tableId ?? 'detail'}`,
    ],
    extension,
    'netsuite-suiteql-schema',
  );
}

function clear(element: HTMLElement): void {
  while (element.firstChild) element.firstChild.remove();
}

export function buildTableSelectQuery(tableId: string, fields: readonly SuiteQlField[], limit = 25): string {
  const selectedFields = fields.length
    ? fields.slice(0, 15).map((f) => f.id).join(',\n  ')
    : 'id';
  return `SELECT\n  ${selectedFields}\nFROM ${tableId}\nFETCH FIRST ${limit} ROWS ONLY`;
}

function renderDetail(container: HTMLElement, detail: SuiteQlRecordTypeDetail, sourceUrl: string): void {
  const ownerDocument = container.ownerDocument;
  clear(container);
  const title = ownerDocument.createElement('h3');
  title.textContent = `${detail.label} (${detail.id})`;
  const stats = ownerDocument.createElement('p');
  stats.className = 'muted';
  stats.textContent = `${detail.fields.length} fields, ${detail.joins.length} joins.`;
  const snapshot = buildSuiteQlTableSchemaSnapshot(detail);
  const actions = ownerDocument.createElement('p');
  actions.className = 'row-actions';

  const openInScratchpad = ownerDocument.createElement('button');
  openInScratchpad.type = 'button';
  openInScratchpad.textContent = 'Query in Scratchpad';
  openInScratchpad.title = `Open ${detail.id} in SuiteQL Scratchpad with pre-filled SELECT`;
  openInScratchpad.addEventListener('click', () => {
    const sql = buildTableSelectQuery(detail.id, detail.fields);
    try {
      sessionStorage.setItem('nsp_pending_suiteql_query', sql);
    } catch {
      // Ignore storage restrictions
    }
    openWorkbench({ initialFeatureId: 'suiteql-scratchpad-readonly' });
  });

  const copySelect = ownerDocument.createElement('button');
  copySelect.type = 'button';
  copySelect.textContent = 'Copy SELECT';
  copySelect.title = `Copy SELECT statement for ${detail.id}`;
  copySelect.addEventListener('click', () => {
    const sql = buildTableSelectQuery(detail.id, detail.fields);
    ownerDocument.defaultView?.navigator.clipboard
      ?.writeText(sql)
      .then(() => {
        copySelect.textContent = 'Copied!';
        setTimeout(() => {
          copySelect.textContent = 'Copy SELECT';
        }, 1500);
      })
      .catch(() => undefined);
  });

  const copyJson = ownerDocument.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = 'Copy schema JSON';
  copyJson.addEventListener('click', () => {
    ownerDocument.defaultView?.navigator.clipboard
      ?.writeText(serializeSuiteQlSchemaSnapshot(snapshot))
      .catch(() => undefined);
  });
  const downloadJson = ownerDocument.createElement('button');
  downloadJson.type = 'button';
  downloadJson.textContent = 'Download schema JSON';
  downloadJson.addEventListener('click', () => {
    downloadTextFile(
      buildSuiteQlSchemaFilename({ tableId: detail.id, type: 'table' }, 'json', sourceUrl),
      serializeSuiteQlSchemaSnapshot(snapshot),
      'application/json;charset=utf-8',
      ownerDocument,
    );
  });
  actions.append(openInScratchpad, copySelect, copyJson, downloadJson);

  const fieldTable = ownerDocument.createElement('table');
  fieldTable.innerHTML = '<thead><tr><th>Field</th><th>Label</th><th>Type</th><th>Data</th></tr></thead>';
  const fieldBody = ownerDocument.createElement('tbody');
  for (const field of detail.fields.slice(0, 250)) {
    const row = ownerDocument.createElement('tr');
    [field.id, field.label, field.fieldType ?? '', field.dataType ?? ''].forEach((value) => {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    });
    fieldBody.append(row);
  }
  fieldTable.append(fieldBody);

  const joins = ownerDocument.createElement('p');
  joins.className = 'muted';
  joins.textContent = detail.joins.length
    ? `Joins: ${detail.joins.slice(0, 40).map((join) => join.targetTable ?? join.label).join(', ')}`
    : 'No joins reported for this table.';

  container.append(title, stats, actions, fieldTable, joins);
}

function renderRecordTypeList(
  container: HTMLElement,
  helpers: FeaturePanelHelpers,
  recordTypes: SuiteQlRecordType[],
  sourceUrl: string,
): void {
  const ownerDocument = container.ownerDocument;
  const origin = new URL(sourceUrl).origin;
  clear(container);
  const root = ownerDocument.createElement('div');
  const search = ownerDocument.createElement('input');
  search.type = 'search';
  search.placeholder = 'Filter tables...';
  const snapshot = buildSuiteQlSchemaListSnapshot(recordTypes);
  const actions = ownerDocument.createElement('p');
  actions.className = 'row-actions';
  const copyJson = ownerDocument.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = 'Copy table list JSON';
  copyJson.addEventListener('click', () => {
    ownerDocument.defaultView?.navigator.clipboard
      ?.writeText(serializeSuiteQlSchemaSnapshot(snapshot))
      .catch(() => undefined);
  });
  const downloadJson = ownerDocument.createElement('button');
  downloadJson.type = 'button';
  downloadJson.textContent = 'Download table list JSON';
  downloadJson.addEventListener('click', () => {
    downloadTextFile(
      buildSuiteQlSchemaFilename({ type: 'tables' }, 'json', sourceUrl),
      serializeSuiteQlSchemaSnapshot(snapshot),
      'application/json;charset=utf-8',
      ownerDocument,
    );
  });
  actions.append(copyJson, downloadJson);

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '6px';
  list.style.marginTop = '10px';

  const renderSuiteQlSchemaRows = () => {
    clear(list);
    const query = search.value.trim().toLowerCase();
    const visible = recordTypes.filter((recordType) => {
      return !query || `${recordType.id} ${recordType.label}`.toLowerCase().includes(query);
    });
    for (const recordType of visible.slice(0, 100)) {
      const button = ownerDocument.createElement('button');
      button.type = 'button';
      button.style.textAlign = 'left';
      button.textContent = `${recordType.label} (${recordType.id})`;
      button.addEventListener('click', async () => {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        helpers.setBusy(true);
        helpers.setStatus(`Loading ${recordType.id} schema...`);
        try {
          const detail = await fetchSuiteQlRecordTypeDetail(recordType.id, origin);
          renderDetail(container, detail, sourceUrl);
          helpers.setStatus({ text: `${recordType.id} schema loaded.`, tone: 'success' });
        } catch (error) {
          helpers.setStatus({ text: error instanceof Error ? error.message : 'Schema load failed.', tone: 'error' });
          button.disabled = false;
          button.removeAttribute('aria-busy');
        } finally {
          helpers.setBusy(false);
        }
      });
      list.append(button);
    }
    if (!visible.length) {
      const empty = ownerDocument.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No tables match the current filter.';
      list.append(empty);
    }
  };

  search.addEventListener('input', renderSuiteQlSchemaRows);
  root.append(search, actions, list);
  container.append(root);
  renderSuiteQlSchemaRows();
  search.focus();
}

function renderInitialPanel(container: HTMLElement, helpers: FeaturePanelHelpers, sourceUrl: string): void {
  const ownerDocument = container.ownerDocument;
  const origin = new URL(sourceUrl).origin;
  const root = ownerDocument.createElement('div');
  const note = ownerDocument.createElement('p');
  note.className = 'muted';
  note.textContent = 'Browse NetSuite Record Catalog SuiteQL tables and inspect fields without crawling the whole account.';
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = 'Load SuiteQL tables';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    helpers.setBusy(true);
    helpers.setStatus('Loading SuiteQL tables...');
    try {
      const recordTypes = await fetchSuiteQlRecordTypes(origin);
      renderRecordTypeList(container, helpers, recordTypes, sourceUrl);
      helpers.setStatus({ text: `${recordTypes.length} SuiteQL tables loaded.`, tone: 'success' });
    } catch (error) {
      helpers.setStatus({ text: error instanceof Error ? error.message : 'Unable to load SuiteQL schema.', tone: 'error' });
      button.disabled = false;
      button.removeAttribute('aria-busy');
    } finally {
      helpers.setBusy(false);
    }
  });

  const credit = ownerDocument.createElement('p');
  credit.className = 'muted';
  credit.style.fontSize = '11px';
  credit.style.margin = '4px 0 12px';
  const prefix = ownerDocument.createTextNode('Inspired by ');
  const link = ownerDocument.createElement('a');
  link.href = 'https://timdietrich.me';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.color = '#0b69a3';
  link.style.textDecoration = 'underline';
  link.textContent = 'Tim Dietrich';
  const suffix = ownerDocument.createTextNode("’s SuiteQL Query Tool & resources.");
  credit.append(prefix, link, suffix);

  root.append(note, credit, button);
  clear(container);
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suiteql-schema-explorer-lite', context });
  },
  renderPanel(container, context, helpers) {
    renderInitialPanel(container, helpers, context.url);
  },
};

export { buildRecordCatalogUrl };
export default entry;
