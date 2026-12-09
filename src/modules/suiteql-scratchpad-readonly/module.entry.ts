import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import type { ExcelHtmlWorksheet } from '../../core/export/excel-html';
import { downloadBinaryFile, downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { serializeWorksheetsToXlsx, XLSX_MIME_TYPE } from '../../core/export/xlsx';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { runReadOnlySuiteQl } from '../../core/page-bridge/page-bridge';
import { isReadOnlySuiteQl } from '../../core/page-bridge/suiteql-readonly';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import {
  createSuiteQlHistoryEntry,
  createSuiteQlSnippetEntry,
  createSuiteQlVariableEntry,
  hashSuiteQlQuery,
  normalizeStoredSuiteQlHistory,
  normalizeStoredSuiteQlSnippets,
  normalizeStoredSuiteQlVariables,
  normalizeSuiteQlVariableName,
  SUITEQL_HISTORY_STORAGE_KEY as HISTORY_STORAGE_KEY,
  SUITEQL_SNIPPETS_STORAGE_KEY as SNIPPETS_STORAGE_KEY,
  SUITEQL_VARIABLES_STORAGE_KEY as VARIABLES_STORAGE_KEY,
  type SuiteQlHistoryEntry,
  type SuiteQlSnippetEntry,
  type SuiteQlVariableEntry,
} from './storage-schema';
import { formatSuiteQl } from './sql-formatter';
import { getNetSuiteRecordLink } from './record-links';
import { getSuiteQlErrorHint } from './error-hints';
import {
  generateSuiteScript21MappedQuery,
  generateSuiteScript21PagedQuery,
  generateSuiteScript21Snippet,
} from './suitescript-generator';

export {
  createSuiteQlHistoryEntry,
  createSuiteQlSnippetEntry,
  createSuiteQlVariableEntry,
  normalizeSuiteQlHistory,
  normalizeSuiteQlSnippets,
  normalizeSuiteQlVariables,
  type SuiteQlHistoryEntry,
  type SuiteQlSnippetEntry,
  type SuiteQlVariableEntry,
} from './storage-schema';

export { formatSuiteQl } from './sql-formatter';
export { getNetSuiteRecordLink } from './record-links';
export { getSuiteQlErrorHint } from './error-hints';
export {
  generateSuiteScript21MappedQuery,
  generateSuiteScript21PagedQuery,
  generateSuiteScript21Snippet,
} from './suitescript-generator';

export interface SuiteQlPatternDefinition {
  category: string;
  defaultVariables: Record<string, string>;
  description: string;
  id: string;
  query: string;
  title: string;
}

export interface SuiteQlResultFormatHelper {
  format: string;
  rows: string;
  use: string;
}

export interface SuiteQlResultSummary {
  columnCount: number;
  columns: string[];
  previewedRowCount: number;
  previewLimit: number;
  rowCount: number;
  truncated: boolean;
}

export interface SuiteQlColumnProfile {
  column: string;
  detectedKinds: string[];
  emptyCount: number;
  nonEmptyCount: number;
  sampleValues: string[];
}

export interface SuiteQlResultExplanation {
  columnProfiles: SuiteQlColumnProfile[];
  profileLimit: number;
  warnings: string[];
}

interface SuiteQlResultRenderOptions {
  elapsedMs?: number;
  previewLimit?: number;
  query?: string;
  sourceUrl?: string;
}

const PROFILE_SAMPLE_LIMIT = 4;
const PROFILE_VALUE_LIMIT = 80;

export const BUILT_IN_SUITEQL_PATTERNS: readonly SuiteQlPatternDefinition[] = [
  {
    category: 'Records',
    defaultVariables: { limit: '25' },
    description: 'Recent customer identifiers and entity names.',
    id: 'customer-identifiers',
    query: 'SELECT id, entityid, companyname FROM customer FETCH FIRST {{limit}} ROWS ONLY',
    title: 'Customer identifiers',
  },
  {
    category: 'Transactions',
    defaultVariables: { limit: '25' },
    description: 'Recent transaction identifiers and dates.',
    id: 'recent-transactions',
    query: 'SELECT id, tranid, trandate FROM transaction ORDER BY trandate DESC FETCH FIRST {{limit}} ROWS ONLY',
    title: 'Recent transactions',
  },
  {
    category: 'Scripts',
    defaultVariables: { limit: '25' },
    description: 'Script and deployment identifiers for developer review.',
    id: 'script-deployments',
    query: 'SELECT script.id, script.scriptid, script.name FROM script FETCH FIRST {{limit}} ROWS ONLY',
    title: 'Script identifiers',
  },
  {
    category: 'Accounting',
    defaultVariables: { limit: '25' },
    description: 'Accounting periods with posting status and date ranges (inspired by Tim Dietrich).',
    id: 'accounting-periods',
    query: 'SELECT id, periodname, startdate, enddate, isclosed, isposting FROM accountingperiod ORDER BY startdate DESC FETCH FIRST {{limit}} ROWS ONLY',
    title: 'Accounting periods',
  },
  {
    category: 'Accounting',
    defaultVariables: { limit: '25' },
    description: 'Accounts mapped to subsidiaries with resolved names via BUILTIN.DF.',
    id: 'account-subsidiary-map',
    query: 'SELECT account.id AS account_id, account.acctnumber, account.fullname, BUILTIN.DF(accountsubsidiarymap.subsidiary) AS subsidiary_name FROM account INNER JOIN accountsubsidiarymap ON account.id = accountsubsidiarymap.account ORDER BY account.acctnumber FETCH FIRST {{limit}} ROWS ONLY',
    title: 'Account-subsidiary map',
  },
  {
    category: 'Transactions',
    defaultVariables: { limit: '25' },
    description: 'Open customer invoices with total amounts aggregated by entity.',
    id: 'ar-aging-summary',
    query: "SELECT transaction.entity AS customer_id, BUILTIN.DF(transaction.entity) AS customer_name, SUM(transaction.foreigntotal) AS total_amount FROM transaction WHERE transaction.type = 'CustInvc' AND transaction.status = 'open' GROUP BY transaction.entity ORDER BY total_amount DESC FETCH FIRST {{limit}} ROWS ONLY",
    title: 'AR open invoices summary',
  },
  {
    category: 'Transactions',
    defaultVariables: { limit: '25' },
    description: 'Item lines with formatted names, quantities, rates and amounts using BUILTIN.DF.',
    id: 'transaction-lines-df',
    query: "SELECT transaction.id AS transaction_id, transaction.tranid, transactionline.linesequencenumber, transactionline.item AS item_id, BUILTIN.DF(transactionline.item) AS item_name, transactionline.quantity, transactionline.rate, transactionline.amount FROM transaction INNER JOIN transactionline ON transaction.id = transactionline.transaction WHERE transactionline.mainline = 'F' ORDER BY transaction.id DESC FETCH FIRST {{limit}} ROWS ONLY",
    title: 'Transaction item lines with BUILTIN.DF',
  },
  {
    category: 'Audit',
    defaultVariables: { limit: '25' },
    description: 'Recent audit trail changes with author and field names via BUILTIN.DF.',
    id: 'system-notes-audit',
    query: 'SELECT systemnote.id, systemnote.recordtypeid, systemnote.recordid, systemnote.date, BUILTIN.DF(systemnote.name) AS author, BUILTIN.DF(systemnote.field) AS field_name, systemnote.oldvalue, systemnote.newvalue FROM systemnote ORDER BY systemnote.date DESC FETCH FIRST {{limit}} ROWS ONLY',
    title: 'System notes audit trail',
  },
];

function suiteQlVariableMap(entries: readonly SuiteQlVariableEntry[]): Record<string, string> {
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

function formatSuiteQlVariableValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "''";
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  if (/^(?:true|false)$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^null$/i.test(trimmed)) return 'NULL';
  return `'${trimmed.replace(/'/g, "''")}'`;
}

export function materializeSuiteQlPattern(
  pattern: SuiteQlPatternDefinition,
  variables: readonly SuiteQlVariableEntry[] = [],
): string {
  const mergedVariables = {
    ...pattern.defaultVariables,
    ...suiteQlVariableMap(variables),
  };

  return pattern.query.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_token, variableName: string) =>
    formatSuiteQlVariableValue(mergedVariables[variableName.toLowerCase()] ?? ''),
  );
}

export function findSuiteQlPattern(patternId: string): SuiteQlPatternDefinition | undefined {
  return BUILT_IN_SUITEQL_PATTERNS.find((pattern) => pattern.id === patternId);
}

export function serializeSuiteQlRowsToCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';

  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escapeCell = (value: unknown): string => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  return [
    columns.map(escapeCell).join(','),
    ...rows.map((row) => columns.map((column) => escapeCell(row[column])).join(',')),
  ].join('\n');
}

export function serializeSuiteQlRowsToXlsx(rows: Record<string, unknown>[]): Uint8Array {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const worksheet: ExcelHtmlWorksheet = {
    headers: columns,
    name: 'SuiteQL Results',
    rows: rows.map((row) => columns.map((column) => String(row[column] ?? ''))),
  };
  return serializeWorksheetsToXlsx('NetSuite SuiteQL results', [worksheet]);
}

function compactProfileValue(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const normalized = (text ?? '').replace(/\s+/g, ' ').trim();
  return normalized.length > PROFILE_VALUE_LIMIT ? `${normalized.slice(0, PROFILE_VALUE_LIMIT - 3)}...` : normalized;
}

function classifySuiteQlValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'empty';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'text';
  if (value instanceof Date) return 'date';
  if (typeof value === 'object') return 'object';
  const text = String(value).trim();
  if (!text) return 'empty';
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return 'number';
  if (/^(?:true|false)$/i.test(text)) return 'boolean';
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$/.test(text)) return 'date';
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) return 'json-like';
  return 'text';
}

export function buildSuiteQlResultExplanation(
  rows: Record<string, unknown>[],
  sampleLimit = PROFILE_SAMPLE_LIMIT,
): SuiteQlResultExplanation {
  const summary = buildSuiteQlResultSummary(rows);
  const warnings: string[] = [];
  if (summary.truncated) {
    warnings.push(`Preview is capped at ${summary.previewLimit} rows; exports and this profile use all ${summary.rowCount} returned rows.`);
  }

  const columnProfiles = summary.columns.map((column) => {
    const detectedKinds = new Set<string>();
    const sampleValues: string[] = [];
    let emptyCount = 0;
    let nonEmptyCount = 0;

    for (const row of rows) {
      const value = row[column];
      const kind = classifySuiteQlValue(value);
      if (kind === 'empty') {
        emptyCount += 1;
        continue;
      }

      detectedKinds.add(kind);
      nonEmptyCount += 1;
      const sample = compactProfileValue(value);
      if (sample && sampleValues.length < sampleLimit && !sampleValues.includes(sample)) {
        sampleValues.push(sample);
      }
    }

    if (detectedKinds.size > 1) {
      warnings.push(`${column} has mixed detected value types: ${Array.from(detectedKinds).join(', ')}.`);
    }

    return {
      column,
      detectedKinds: Array.from(detectedKinds).sort(),
      emptyCount,
      nonEmptyCount,
      sampleValues,
    };
  });

  return { columnProfiles, profileLimit: sampleLimit, warnings };
}

export function buildSuiteQlResultSummary(
  rows: Record<string, unknown>[],
  previewLimit = 100,
): SuiteQlResultSummary {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const rowCount = rows.length;
  const previewedRowCount = Math.min(rowCount, previewLimit);

  return {
    columnCount: columns.length,
    columns,
    previewedRowCount,
    previewLimit,
    rowCount,
    truncated: rowCount > previewLimit,
  };
}

export function buildSuiteQlResultFormatHelpers(summary: SuiteQlResultSummary): SuiteQlResultFormatHelper[] {
  const rowScope = summary.truncated
    ? `all ${summary.rowCount} returned rows; preview shows ${summary.previewedRowCount}`
    : `all ${summary.rowCount} returned rows`;

  return [
    {
      format: 'JSON',
      rows: rowScope,
      use: 'Typed review, audit notes, and replay-safe local comparison.',
    },
    {
      format: 'CSV',
      rows: rowScope,
      use: 'Spreadsheet review or diffing in plain text tools.',
    },
    {
      format: 'XLSX',
      rows: rowScope,
      use: 'Excel review without HTML conversion or external dependencies.',
    },
  ];
}

export function buildSuiteQlResultFilename(
  query: string | undefined,
  rows: Record<string, unknown>[],
  extension: string,
  urlLike = location.href,
): string {
  const normalizedQuery = query?.trim();
  let pageType: string | undefined;
  let accountId: string | undefined;
  try {
    const context = getNetSuiteUrlContext(urlLike);
    pageType = context.pageType !== 'unknown' ? context.pageType : undefined;
    accountId = context.accountId;
  } catch {
    pageType = undefined;
    accountId = undefined;
  }

  return buildExportFilename(
    [
      'netsuite',
      'suiteql-results',
      accountId ? `account-${accountId}` : undefined,
      pageType,
      normalizedQuery ? `query-${hashSuiteQlQuery(normalizedQuery)}` : undefined,
      `${rows.length}-rows`,
    ],
    extension,
    'netsuite-suiteql-results',
  );
}

async function readSuiteQlHistory(): Promise<SuiteQlHistoryEntry[]> {
  const result = await browser.storage.local.get(HISTORY_STORAGE_KEY as any);
  return normalizeStoredSuiteQlHistory((result as Record<string, unknown>)?.[HISTORY_STORAGE_KEY]);
}

async function loadSuiteQlHistory(): Promise<SuiteQlHistoryEntry[]> {
  try {
    return await readSuiteQlHistory();
  } catch {
    return [];
  }
}

async function saveSuiteQlHistoryEntry(
  query: string,
  rowCount: number,
  signal?: AbortSignal,
): Promise<SuiteQlHistoryEntry[]> {
  if (signal?.aborted) return [];
  const entry = createSuiteQlHistoryEntry(query, rowCount);
  await runCollectionStorageMutation({ entry, type: 'suiteql.history-upsert' });
  if (signal?.aborted) return [];
  return readSuiteQlHistory();
}

export async function clearSuiteQlHistory(): Promise<SuiteQlHistoryEntry[]> {
  await runCollectionStorageMutation({ type: 'suiteql.history-clear' });
  return [];
}

async function readSuiteQlSnippets(): Promise<SuiteQlSnippetEntry[]> {
  const result = await browser.storage.local.get(SNIPPETS_STORAGE_KEY as any);
  return normalizeStoredSuiteQlSnippets((result as Record<string, unknown>)?.[SNIPPETS_STORAGE_KEY]);
}

async function loadSuiteQlSnippets(): Promise<SuiteQlSnippetEntry[]> {
  try {
    return await readSuiteQlSnippets();
  } catch {
    return [];
  }
}

async function saveSuiteQlSnippet(query: string, name?: string): Promise<SuiteQlSnippetEntry[]> {
  const normalizedQuery = query.trim();
  if (!isReadOnlySuiteQl(normalizedQuery)) {
    throw new Error('Only one SELECT/WITH statement can be saved as a SuiteQL snippet.');
  }

  const entry = createSuiteQlSnippetEntry(normalizedQuery, name);
  await runCollectionStorageMutation({ entry, type: 'suiteql.snippet-upsert' });
  return readSuiteQlSnippets();
}

async function deleteSuiteQlSnippet(id: string): Promise<SuiteQlSnippetEntry[]> {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) return loadSuiteQlSnippets();
  await runCollectionStorageMutation({ id: normalizedId, type: 'suiteql.snippet-remove' });
  return readSuiteQlSnippets();
}

export async function clearSuiteQlSnippets(): Promise<SuiteQlSnippetEntry[]> {
  await runCollectionStorageMutation({ type: 'suiteql.snippets-clear' });
  return [];
}

async function readSuiteQlVariables(): Promise<SuiteQlVariableEntry[]> {
  const result = await browser.storage.local.get(VARIABLES_STORAGE_KEY as any);
  return normalizeStoredSuiteQlVariables((result as Record<string, unknown>)?.[VARIABLES_STORAGE_KEY]);
}

async function loadSuiteQlVariables(): Promise<SuiteQlVariableEntry[]> {
  try {
    return await readSuiteQlVariables();
  } catch {
    return [];
  }
}

async function saveSuiteQlVariable(name: string, value: string): Promise<SuiteQlVariableEntry[]> {
  const entry = createSuiteQlVariableEntry(name, value);
  await runCollectionStorageMutation({ entry, type: 'suiteql.variable-upsert' });
  return readSuiteQlVariables();
}

async function deleteSuiteQlVariable(name: string): Promise<SuiteQlVariableEntry[]> {
  const normalizedName = normalizeSuiteQlVariableName(name);
  if (!normalizedName) return loadSuiteQlVariables();
  await runCollectionStorageMutation({ name: normalizedName, type: 'suiteql.variable-remove' });
  return readSuiteQlVariables();
}

export async function clearSuiteQlVariables(): Promise<SuiteQlVariableEntry[]> {
  await runCollectionStorageMutation({ type: 'suiteql.variables-clear' });
  return [];
}

function createSuiteQlScratchpadButton(label: string, ownerDocument: Document): HTMLButtonElement {
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  return button;
}

function isElementNode(value: EventTarget | null): value is HTMLElement {
  return Boolean(value && 'nodeType' in value && value.nodeType === 1);
}

function resolveSuiteQlSourceUrl(context: FeatureContext, ownerDocument: Document): string {
  const contentDocument = context.uiAdapter?.contentDocument;
  const candidates = [contentDocument?.location?.href, context.url, ownerDocument.location?.href].filter(
    (candidate): candidate is string => Boolean(candidate),
  );
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname) && /^\/app\//i.test(parsed.pathname)) {
        return parsed.href;
      }
    } catch {
      // Continue with the next bounded candidate.
    }
  }
  return context.url || candidates[0] || 'about:blank';
}

export function renderSuiteQlResults(
  container: HTMLElement,
  rows: Record<string, unknown>[],
  options: SuiteQlResultRenderOptions = {},
): void {
  const ownerDocument = container.ownerDocument;
  const clipboard = ownerDocument.defaultView?.navigator.clipboard;
  container.textContent = '';
  if (!rows.length) {
    container.textContent = 'No rows returned.';
    return;
  }

  const summary = buildSuiteQlResultSummary(rows, options.previewLimit);
  const sourceUrl = options.sourceUrl ?? ownerDocument.location?.href ?? 'about:blank';
  const resultsCard = ownerDocument.createElement('div');
  resultsCard.className = 'suiteql-results-card';
  resultsCard.style.background = '#ffffff';
  resultsCard.style.border = '1px solid #d0d7de';
  resultsCard.style.borderRadius = '8px';
  resultsCard.style.boxShadow = '0 1px 3px rgba(0,0,0,0.05)';
  resultsCard.style.overflow = 'hidden';
  resultsCard.style.display = 'grid';
  resultsCard.style.gap = '0';

  // 1. Top Toolbar (Badges, Search, Export buttons)
  const headerBar = ownerDocument.createElement('div');
  headerBar.className = 'suiteql-results-header';
  headerBar.style.background = '#f8fafc';
  headerBar.style.borderBottom = '1px solid #e2e8f0';
  headerBar.style.padding = '8px 12px';
  headerBar.style.display = 'flex';
  headerBar.style.flexWrap = 'wrap';
  headerBar.style.alignItems = 'center';
  headerBar.style.justifyContent = 'space-between';
  headerBar.style.gap = '10px';

  const headerLeft = ownerDocument.createElement('div');
  headerLeft.style.display = 'flex';
  headerLeft.style.alignItems = 'center';
  headerLeft.style.flexWrap = 'wrap';
  headerLeft.style.gap = '8px';

  const rowBadge = ownerDocument.createElement('span');
  rowBadge.style.background = '#dcfce7';
  rowBadge.style.color = '#15803d';
  rowBadge.style.fontWeight = '600';
  rowBadge.style.fontSize = '11px';
  rowBadge.style.padding = '2px 8px';
  rowBadge.style.borderRadius = '12px';
  rowBadge.textContent = `${summary.rowCount} row${summary.rowCount > 1 ? 's' : ''}`;

  const colBadge = ownerDocument.createElement('span');
  colBadge.style.background = '#f1f5f9';
  colBadge.style.color = '#475569';
  colBadge.style.fontSize = '11px';
  colBadge.style.padding = '2px 8px';
  colBadge.style.borderRadius = '12px';
  colBadge.textContent = `${summary.columnCount} cols`;

  const filterInput = ownerDocument.createElement('input');
  filterInput.type = 'search';
  filterInput.placeholder = '🔍 Filter results...';
  filterInput.className = 'suiteql-result-filter';
  filterInput.style.padding = '4px 8px';
  filterInput.style.fontSize = '12px';
  filterInput.style.border = '1px solid #cbd5e1';
  filterInput.style.borderRadius = '6px';
  filterInput.style.width = '180px';
  filterInput.style.outline = 'none';

  headerLeft.append(rowBadge);
  if (typeof options.elapsedMs === 'number') {
    const timingBadge = ownerDocument.createElement('span');
    timingBadge.style.background = '#e0f2fe';
    timingBadge.style.color = '#0369a1';
    timingBadge.style.fontSize = '11px';
    timingBadge.style.fontWeight = '500';
    timingBadge.style.padding = '2px 8px';
    timingBadge.style.borderRadius = '12px';
    timingBadge.textContent = `⏱ ${Math.round(options.elapsedMs)}ms`;
    headerLeft.append(timingBadge);
  }
  headerLeft.append(colBadge, filterInput);

  const actions = ownerDocument.createElement('div');
  actions.className = 'row-actions';
  actions.style.display = 'flex';
  actions.style.alignItems = 'center';
  actions.style.flexWrap = 'wrap';
  actions.style.gap = '4px';

  const copyCsv = createSuiteQlScratchpadButton('Copy CSV', ownerDocument);
  copyCsv.addEventListener('click', () => clipboard?.writeText(serializeSuiteQlRowsToCsv(rows)).catch(() => undefined));

  const copyJson = createSuiteQlScratchpadButton('Copy JSON', ownerDocument);
  copyJson.addEventListener('click', () => clipboard?.writeText(JSON.stringify(rows, null, 2)).catch(() => undefined));

  const copySuiteScript = createSuiteQlScratchpadButton('Copy SuiteScript 2.1', ownerDocument);
  copySuiteScript.title = 'Copy SuiteScript 2.1 AMD module using N/query (asMappedResults)';
  copySuiteScript.style.background = '#e0f2fe';
  copySuiteScript.style.borderColor = '#bae6fd';
  copySuiteScript.style.color = '#0369a1';
  copySuiteScript.style.fontWeight = '600';
  copySuiteScript.addEventListener('click', () => {
    const code = generateSuiteScript21MappedQuery(options.query || '');
    clipboard?.writeText(code).then(() => {
      copySuiteScript.textContent = 'Copied!';
      setTimeout(() => {
        copySuiteScript.textContent = 'Copy SuiteScript 2.1';
      }, 1500);
    }).catch(() => undefined);
  });

  const downloadCsv = createSuiteQlScratchpadButton('Download .csv', ownerDocument);
  downloadCsv.addEventListener('click', () =>
    downloadTextFile(
      buildSuiteQlResultFilename(options.query, rows, 'csv', sourceUrl),
      serializeSuiteQlRowsToCsv(rows),
      'text/csv;charset=utf-8',
      ownerDocument,
    ),
  );

  const downloadJson = createSuiteQlScratchpadButton('Download .json', ownerDocument);
  downloadJson.addEventListener('click', () =>
    downloadTextFile(
      buildSuiteQlResultFilename(options.query, rows, 'json', sourceUrl),
      JSON.stringify(rows, null, 2),
      'application/json;charset=utf-8',
      ownerDocument,
    ),
  );

  const downloadXlsx = createSuiteQlScratchpadButton('Download .xlsx', ownerDocument);
  downloadXlsx.addEventListener('click', () =>
    downloadBinaryFile(
      buildSuiteQlResultFilename(options.query, rows, 'xlsx', sourceUrl),
      serializeSuiteQlRowsToXlsx(rows),
      XLSX_MIME_TYPE,
      ownerDocument,
    ),
  );

  actions.append(copyCsv, copyJson, copySuiteScript, downloadCsv, downloadJson, downloadXlsx);
  headerBar.append(headerLeft, actions);
  resultsCard.append(headerBar);

  // Subtitle with exact metrics text expected by tests and users
  const detail = ownerDocument.createElement('div');
  detail.className = 'muted';
  detail.style.padding = '4px 12px';
  detail.style.fontSize = '11px';
  detail.style.background = '#ffffff';
  detail.style.borderBottom = '1px solid #f1f5f9';
  const timing = typeof options.elapsedMs === 'number' ? ` returned in ${Math.round(options.elapsedMs)}ms` : '';
  detail.textContent = `${summary.rowCount} row(s)${timing} | ${summary.columnCount} column(s) | showing ${summary.previewedRowCount}`;
  resultsCard.append(detail);

  if (summary.truncated) {
    const truncation = ownerDocument.createElement('div');
    truncation.className = 'muted';
    truncation.style.padding = '4px 12px';
    truncation.style.fontSize = '11px';
    truncation.style.color = '#92400e';
    truncation.style.background = '#fef3c7';
    truncation.style.borderBottom = '1px solid #fde68a';
    truncation.textContent = `Preview truncated to first ${summary.previewLimit} rows. Copy or download JSON/CSV/XLSX for all ${summary.rowCount} returned rows.`;
    resultsCard.append(truncation);
  }

  // 2. Data Table (Directly visible!)
  const tableContainer = ownerDocument.createElement('div');
  tableContainer.style.maxHeight = '500px';
  tableContainer.style.overflow = 'auto';
  tableContainer.style.position = 'relative';

  const columns = summary.columns;
  let sortColumn: string | null = null;
  let sortAscending = true;
  let currentFilter = '';

  const table = ownerDocument.createElement('table');
  table.className = 'suiteql-preview';
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.style.fontSize = '12px';

  const head = ownerDocument.createElement('thead');
  head.style.position = 'sticky';
  head.style.top = '0';
  head.style.zIndex = '2';

  const headRow = ownerDocument.createElement('tr');
  headRow.style.background = '#f8fafc';
  headRow.style.borderBottom = '2px solid #e2e8f0';

  const headerCells: { col: string; th: HTMLTableCellElement }[] = [];

  for (const column of columns) {
    const header = ownerDocument.createElement('th');
    header.style.cursor = 'pointer';
    header.style.padding = '8px 12px';
    header.style.textAlign = 'left';
    header.style.fontWeight = '600';
    header.style.color = '#334155';
    header.style.userSelect = 'none';
    header.title = `Click to sort by ${column}`;
    header.textContent = column;
    header.addEventListener('click', () => {
      if (sortColumn === column) {
        if (sortAscending) {
          sortAscending = false;
        } else {
          sortColumn = null;
          sortAscending = true;
        }
      } else {
        sortColumn = column;
        sortAscending = true;
      }
      updateTable();
    });
    headRow.append(header);
    headerCells.push({ col: column, th: header });
  }
  head.append(headRow);
  const body = ownerDocument.createElement('tbody');
  table.append(head, body);
  tableContainer.append(table);
  resultsCard.append(tableContainer);

  // Table footer with row counter
  const tableFooter = ownerDocument.createElement('div');
  tableFooter.style.padding = '6px 12px';
  tableFooter.style.fontSize = '11px';
  tableFooter.style.color = '#64748b';
  tableFooter.style.background = '#f8fafc';
  tableFooter.style.borderTop = '1px solid #e2e8f0';
  tableFooter.style.display = 'flex';
  tableFooter.style.justifyContent = 'space-between';
  tableFooter.style.alignItems = 'center';

  const filterCount = ownerDocument.createElement('span');
  filterCount.className = 'muted';
  filterCount.style.fontSize = '11px';
  tableFooter.append(filterCount);
  resultsCard.append(tableFooter);

  const previewSlice = rows.slice(0, summary.previewLimit);

  function updateTable(): void {
    const term = currentFilter.trim().toLowerCase();
    let displayList = previewSlice;
    if (term) {
      displayList = previewSlice.filter((row) =>
        columns.some((col) => {
          const val = row[col];
          return val !== null && val !== undefined && String(val).toLowerCase().includes(term);
        })
      );
    }

    if (sortColumn) {
      const col = sortColumn;
      const factor = sortAscending ? 1 : -1;
      displayList = [...displayList].sort((a, b) => {
        const valA = a[col];
        const valB = b[col];
        if (valA === valB) return 0;
        if (valA === null || valA === undefined) return 1;
        if (valB === null || valB === undefined) return -1;
        const numA = Number(valA);
        const numB = Number(valB);
        if (!isNaN(numA) && !isNaN(numB) && typeof valA !== 'boolean' && typeof valB !== 'boolean') {
          return (numA - numB) * factor;
        }
        return String(valA).localeCompare(String(valB)) * factor;
      });
    }

    for (const { col, th } of headerCells) {
      if (col === sortColumn) {
        th.textContent = `${col} ${sortAscending ? '▲' : '▼'}`;
        th.style.background = '#e0f2fe';
        th.style.color = '#0369a1';
      } else {
        th.textContent = col;
        th.style.background = '#f8fafc';
        th.style.color = '#334155';
      }
    }

    if (term) {
      filterCount.textContent = `Showing ${displayList.length} of ${previewSlice.length} previewed row(s)`;
    } else {
      filterCount.textContent = `${displayList.length} previewed row(s)`;
    }

    body.textContent = '';
    if (!displayList.length) {
      const tr = ownerDocument.createElement('tr');
      const td = ownerDocument.createElement('td');
      td.colSpan = Math.max(1, columns.length);
      td.className = 'muted';
      td.style.textAlign = 'center';
      td.style.padding = '18px';
      td.textContent = 'No matching rows found.';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }

    for (let rowIndex = 0; rowIndex < displayList.length; rowIndex += 1) {
      const row = displayList[rowIndex];
      const tr = ownerDocument.createElement('tr');
      const isOdd = rowIndex % 2 === 1;
      tr.style.background = isOdd ? '#f8fafc' : '#ffffff';

      tr.addEventListener('mouseenter', () => {
        tr.style.background = '#f0f9ff';
      });
      tr.addEventListener('mouseleave', () => {
        tr.style.background = isOdd ? '#f8fafc' : '#ffffff';
      });

      for (const column of columns) {
        const td = ownerDocument.createElement('td');
        td.style.padding = '7px 12px';
        td.style.borderBottom = '1px solid #f1f5f9';
        td.style.color = '#1e293b';
        const val = row[column];
        const link = val !== undefined && val !== null ? getNetSuiteRecordLink(column, val) : null;
        if (link) {
          const a = ownerDocument.createElement('a');
          a.href = link;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'suiteql-record-link';
          a.style.color = '#0284c7';
          a.style.fontWeight = '500';
          a.style.textDecoration = 'underline';
          a.textContent = String(val);
          a.title = `Open record (${column})`;
          td.appendChild(a);
        } else {
          td.textContent = String(val ?? '');
        }
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
  }

  filterInput.addEventListener('input', () => {
    currentFilter = filterInput.value;
    updateTable();
  });

  updateTable();
  container.appendChild(resultsCard);

  // 3. Collapsible Auxiliary Diagnostics (Neatly tucked away, expandable on demand)
  const metaSection = ownerDocument.createElement('div');
  metaSection.style.display = 'grid';
  metaSection.style.gap = '8px';
  metaSection.style.marginTop = '10px';

  // 3.1 Column Profiling Details
  const explanation = buildSuiteQlResultExplanation(rows);
  const profileDetails = ownerDocument.createElement('details');
  profileDetails.style.background = '#f8fafc';
  profileDetails.style.border = '1px solid #e2e8f0';
  profileDetails.style.borderRadius = '6px';
  profileDetails.style.padding = '8px 12px';

  const profileSummary = ownerDocument.createElement('summary');
  profileSummary.style.cursor = 'pointer';
  profileSummary.style.fontWeight = '600';
  profileSummary.style.fontSize = '12px';
  profileSummary.style.color = '#334155';
  profileSummary.textContent = `Result profile: ${explanation.columnProfiles.length} column(s), up to ${explanation.profileLimit} sample value(s) per column.`;
  profileDetails.appendChild(profileSummary);

  if (explanation.warnings.length) {
    const warningList = ownerDocument.createElement('ul');
    warningList.className = 'muted';
    warningList.style.margin = '6px 0';
    warningList.style.fontSize = '11px';
    for (const warning of explanation.warnings.slice(0, 4)) {
      const item = ownerDocument.createElement('li');
      item.textContent = warning;
      warningList.appendChild(item);
    }
    profileDetails.appendChild(warningList);
  }

  const profileTable = ownerDocument.createElement('table');
  profileTable.className = 'suiteql-result-profile';
  profileTable.style.width = '100%';
  profileTable.style.borderCollapse = 'collapse';
  profileTable.style.marginTop = '8px';
  profileTable.style.fontSize = '11px';

  const profileHead = ownerDocument.createElement('thead');
  const profileHeadRow = ownerDocument.createElement('tr');
  profileHeadRow.style.background = '#e2e8f0';
  for (const label of ['Column', 'Detected type', 'Non-empty', 'Empty', 'Samples']) {
    const header = ownerDocument.createElement('th');
    header.style.padding = '6px 8px';
    header.style.textAlign = 'left';
    header.textContent = label;
    profileHeadRow.append(header);
  }
  profileHead.append(profileHeadRow);
  const profileBody = ownerDocument.createElement('tbody');
  for (const profile of explanation.columnProfiles) {
    const tr = ownerDocument.createElement('tr');
    tr.style.borderBottom = '1px solid #e2e8f0';
    for (const value of [
      profile.column,
      profile.detectedKinds.join(', ') || 'empty',
      profile.nonEmptyCount,
      profile.emptyCount,
      profile.sampleValues.join(' | '),
    ]) {
      const td = ownerDocument.createElement('td');
      td.style.padding = '4px 8px';
      td.textContent = String(value);
      tr.appendChild(td);
    }
    profileBody.appendChild(tr);
  }
  profileTable.append(profileHead, profileBody);
  profileDetails.appendChild(profileTable);
  metaSection.appendChild(profileDetails);

  // 3.2 Export Format Helpers Details
  const helpersDetails = ownerDocument.createElement('details');
  helpersDetails.style.background = '#f8fafc';
  helpersDetails.style.border = '1px solid #e2e8f0';
  helpersDetails.style.borderRadius = '6px';
  helpersDetails.style.padding = '8px 12px';

  const helpersSummary = ownerDocument.createElement('summary');
  helpersSummary.style.cursor = 'pointer';
  helpersSummary.style.fontWeight = '600';
  helpersSummary.style.fontSize = '12px';
  helpersSummary.style.color = '#334155';
  helpersSummary.textContent = t('featureSuiteQlScratchpadFormatHelpersTitle', 'Result format helpers');
  helpersDetails.appendChild(helpersSummary);

  const { table: formatTable, body: formatBody } = createDataTable(
    [
      t('featureSuiteQlScratchpadFormatHelpersFormat', 'Format'),
      t('featureSuiteQlScratchpadFormatHelpersUse', 'Best for'),
      t('featureSuiteQlScratchpadFormatHelpersRows', 'Rows'),
    ],
    {
      caption: t('featureSuiteQlScratchpadFormatHelpersCaption', 'SuiteQL export format helpers'),
      document: ownerDocument,
    },
  );
  formatTable.style.width = '100%';
  formatTable.style.fontSize = '11px';
  formatTable.style.marginTop = '6px';

  for (const helper of buildSuiteQlResultFormatHelpers(summary)) {
    const tr = ownerDocument.createElement('tr');
    for (const value of [helper.format, helper.use, helper.rows]) {
      const td = ownerDocument.createElement('td');
      td.style.padding = '4px 8px';
      td.textContent = value;
      tr.appendChild(td);
    }
    formatBody.appendChild(tr);
  }
  helpersDetails.appendChild(formatTable);
  metaSection.appendChild(helpersDetails);

  container.appendChild(metaSection);
}

function renderHistory(container: HTMLElement, history: SuiteQlHistoryEntry[], query: HTMLTextAreaElement): void {
  const ownerDocument = container.ownerDocument;
  container.textContent = '';
  if (!history.length) {
    container.textContent = 'No local query history yet.';
    return;
  }

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '6px';

  for (const entry of history.slice(0, 5)) {
    const button = createSuiteQlScratchpadButton(entry.query.length > 90 ? `${entry.query.slice(0, 87)}...` : entry.query, ownerDocument);
    button.title = `${entry.createdAt} | ${entry.rowCount} rows`;
    button.addEventListener('click', () => {
      query.value = entry.query;
      query.focus();
    });
    list.appendChild(button);
  }

  container.appendChild(list);
}

function renderSnippets(container: HTMLElement, snippets: SuiteQlSnippetEntry[], query: HTMLTextAreaElement): void {
  const ownerDocument = container.ownerDocument;
  container.textContent = '';
  if (!snippets.length) {
    container.textContent = 'No saved SuiteQL snippets yet.';
    return;
  }

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '6px';

  for (const entry of snippets.slice(0, 10)) {
    const row = ownerDocument.createElement('p');
    row.className = 'row-actions';
    const load = createSuiteQlScratchpadButton(entry.name, ownerDocument);
    load.title = `${entry.createdAt} | ${entry.query}`;
    load.addEventListener('click', () => {
      query.value = entry.query;
      query.focus();
    });
    const remove = createSuiteQlScratchpadButton('Delete snippet', ownerDocument);
    remove.dataset.snippetId = entry.id;
    row.append(load, remove);
    list.appendChild(row);
  }

  container.appendChild(list);
}

function renderVariables(container: HTMLElement, variables: SuiteQlVariableEntry[]): void {
  const ownerDocument = container.ownerDocument;
  container.textContent = '';
  if (!variables.length) {
    container.textContent = t('featureSuiteQlScratchpadNoVariables', 'No local SuiteQL variables yet.');
    return;
  }

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '6px';

  for (const entry of variables.slice(0, 10)) {
    const row = ownerDocument.createElement('p');
    row.className = 'row-actions';
    const label = ownerDocument.createElement('span');
    label.textContent = `{{${entry.name}}} = ${entry.value}`;
    const remove = createSuiteQlScratchpadButton(t('featureSuiteQlScratchpadDeleteVariable', 'Delete variable'), ownerDocument);
    remove.dataset.variableName = entry.name;
    row.append(label, remove);
    list.appendChild(row);
  }

  container.appendChild(list);
}

async function render(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  const ownerDocument = container.ownerDocument;
  const sourceUrl = resolveSuiteQlSourceUrl(context, ownerDocument);
  const signal = context.scope?.signal;
  const isActive = (): boolean => signal?.aborted !== true;
  const setBusy = (busy: boolean): void => {
    if (isActive()) helpers?.setBusy(busy);
  };
  const setStatus = (status: Parameters<FeaturePanelHelpers['setStatus']>[0]): void => {
    if (isActive()) helpers?.setStatus(status);
  };

  if (!isActive()) return;
  container.textContent = 'Loading SuiteQL scratchpad...';
  setStatus('Loading SuiteQL history...');

  const history = await loadSuiteQlHistory();
  if (!isActive()) return;
  const snippets = await loadSuiteQlSnippets();
  if (!isActive()) return;
  const variables = await loadSuiteQlVariables();
  if (!isActive()) return;
  const root = ownerDocument.createElement('div');
  const query = ownerDocument.createElement('textarea');
  query.rows = 8;
  query.placeholder = 'SELECT id, entityid FROM customer FETCH FIRST 10 ROWS ONLY';
  if (typeof context.panelInput?.query === 'string') {
    query.value = context.panelInput.query;
  } else {
    try {
      const pending = sessionStorage.getItem('nsp_pending_suiteql_query');
      if (pending) {
        sessionStorage.removeItem('nsp_pending_suiteql_query');
        query.value = pending;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  const patternsSection = ownerDocument.createElement('section');
  const patternsHeading = ownerDocument.createElement('h3');
  patternsHeading.textContent = t('featureSuiteQlScratchpadPatternsTitle', 'SuiteQL patterns');
  const patternActions = ownerDocument.createElement('p');
  patternActions.className = 'row-actions';
  for (const pattern of BUILT_IN_SUITEQL_PATTERNS) {
    const loadPattern = createSuiteQlScratchpadButton(pattern.title, ownerDocument);
    loadPattern.dataset.patternId = pattern.id;
    loadPattern.title = `${pattern.category} | ${pattern.description}`;
    patternActions.append(loadPattern);
  }
  const variableName = ownerDocument.createElement('input');
  variableName.type = 'text';
  variableName.placeholder = t('featureSuiteQlScratchpadVariableNamePlaceholder', 'Variable name');
  const variableValue = ownerDocument.createElement('input');
  variableValue.type = 'text';
  variableValue.placeholder = t('featureSuiteQlScratchpadVariableValuePlaceholder', 'Variable value');
  const variableActions = ownerDocument.createElement('p');
  variableActions.className = 'row-actions';
  const saveVariable = createSuiteQlScratchpadButton(t('featureSuiteQlScratchpadSaveVariable', 'Save variable'), ownerDocument);
  const clearVariables = createSuiteQlScratchpadButton(t('featureSuiteQlScratchpadClearVariables', 'Clear variables'), ownerDocument);
  variableActions.append(saveVariable, clearVariables);
  const variablesBlock = ownerDocument.createElement('div');
  variablesBlock.className = 'muted';
  patternsSection.append(patternsHeading, patternActions, variableName, variableValue, variableActions, variablesBlock);
  const snippetName = ownerDocument.createElement('input');
  snippetName.type = 'text';
  snippetName.placeholder = 'Optional snippet name';
  const run = ownerDocument.createElement('button');
  run.type = 'button';
  const output = ownerDocument.createElement('div');
  output.className = 'muted';
  const snippetActions = ownerDocument.createElement('p');
  snippetActions.className = 'row-actions';
  const saveSnippet = createSuiteQlScratchpadButton('Save snippet', ownerDocument);
  const clearSnippets = createSuiteQlScratchpadButton('Clear saved snippets', ownerDocument);
  snippetActions.append(saveSnippet, clearSnippets);
  const snippetsBlock = ownerDocument.createElement('div');
  snippetsBlock.className = 'muted';
  const historyActions = ownerDocument.createElement('p');
  historyActions.className = 'row-actions';
  const clearHistory = createSuiteQlScratchpadButton('Clear query history', ownerDocument);
  historyActions.append(clearHistory);
  const historyBlock = ownerDocument.createElement('div');
  historyBlock.className = 'muted';
  const updateHistory = (nextHistory: SuiteQlHistoryEntry[]) => {
    if (!isActive()) return;
    renderHistory(historyBlock, nextHistory, query);
    clearHistory.disabled = nextHistory.length === 0;
  };
  const updateSnippets = (nextSnippets: SuiteQlSnippetEntry[]) => {
    if (!isActive()) return;
    renderSnippets(snippetsBlock, nextSnippets, query);
    clearSnippets.disabled = nextSnippets.length === 0;
  };
  let currentVariables = variables;
  const updateVariables = (nextVariables: SuiteQlVariableEntry[]) => {
    if (!isActive()) return;
    currentVariables = nextVariables;
    renderVariables(variablesBlock, nextVariables);
    clearVariables.disabled = nextVariables.length === 0;
  };

  patternActions.addEventListener('click', (event) => {
    if (!isActive()) return;
    const target = isElementNode(event.target) ? event.target : undefined;
    const patternId = target?.dataset.patternId;
    if (!patternId) return;
    const pattern = BUILT_IN_SUITEQL_PATTERNS.find((entry) => entry.id === patternId);
    if (!pattern) return;

    query.value = materializeSuiteQlPattern(pattern, currentVariables);
    query.focus();
    setStatus({ text: t('featureSuiteQlScratchpadPatternLoaded', 'SuiteQL pattern loaded locally.'), tone: 'success' });
  });

  variablesBlock.addEventListener('click', async (event) => {
    if (!isActive()) return;
    const target = isElementNode(event.target) ? event.target : undefined;
    const variableNameToDelete = target?.dataset.variableName;
    if (!variableNameToDelete) return;

    target.setAttribute('aria-busy', 'true');
    setStatus(t('featureSuiteQlScratchpadDeletingVariable', 'Deleting SuiteQL variable...'));
    const nextVariables = await deleteSuiteQlVariable(variableNameToDelete);
    if (!isActive()) return;
    updateVariables(nextVariables);
    setStatus({ text: t('featureSuiteQlScratchpadVariableDeleted', 'SuiteQL variable deleted.'), tone: 'success' });
  });

  saveVariable.addEventListener('click', async () => {
    if (!isActive()) return;
    const name = variableName.value.trim();
    const value = variableValue.value;
    if (!name) {
      variableName.focus();
      return;
    }

    saveVariable.disabled = true;
    setStatus(t('featureSuiteQlScratchpadSavingVariable', 'Saving SuiteQL variable...'));
    try {
      const nextVariables = await saveSuiteQlVariable(name, value);
      if (!isActive()) return;
      updateVariables(nextVariables);
      variableName.value = '';
      variableValue.value = '';
      setStatus({ text: t('featureSuiteQlScratchpadVariableSaved', 'SuiteQL variable saved locally.'), tone: 'success' });
    } catch (error) {
      if (!isActive()) return;
      output.textContent = error instanceof Error ? error.message : t('featureSuiteQlScratchpadInvalidVariable', 'Invalid SuiteQL variable.');
      setStatus({
        text: t('featureSuiteQlScratchpadInvalidVariable', 'Invalid SuiteQL variable.'),
        tone: 'error',
      });
    } finally {
      if (isActive()) saveVariable.disabled = false;
    }
  });

  clearVariables.addEventListener('click', async () => {
    if (!isActive()) return;
    clearVariables.disabled = true;
    setStatus(t('featureSuiteQlScratchpadClearingVariables', 'Clearing SuiteQL variables...'));
    const nextVariables = await clearSuiteQlVariables();
    if (!isActive()) return;
    updateVariables(nextVariables);
    setStatus({ text: t('featureSuiteQlScratchpadVariablesCleared', 'SuiteQL variables cleared.'), tone: 'success' });
  });

  snippetsBlock.addEventListener('click', async (event) => {
    if (!isActive()) return;
    const target = isElementNode(event.target) ? event.target : undefined;
    const id = target?.dataset.snippetId;
    if (!id) return;

    target.setAttribute('aria-busy', 'true');
    setStatus('Deleting SuiteQL snippet...');
    const nextSnippets = await deleteSuiteQlSnippet(id);
    if (!isActive()) return;
    updateSnippets(nextSnippets);
    setStatus({ text: 'SuiteQL snippet deleted.', tone: 'success' });
  });

  saveSnippet.addEventListener('click', async () => {
    if (!isActive()) return;
    const currentSql = query.value.trim();
    if (!isReadOnlySuiteQl(currentSql)) {
      output.textContent = 'Only one SELECT/WITH statement can be saved as a snippet.';
      setStatus({ text: 'Only one SELECT/WITH statement can be saved as a snippet.', tone: 'warning' });
      return;
    }

    saveSnippet.disabled = true;
    setStatus('Saving SuiteQL snippet...');
    try {
      const nextSnippets = await saveSuiteQlSnippet(currentSql, snippetName.value);
      if (!isActive()) return;
      updateSnippets(nextSnippets);
      snippetName.value = '';
      setStatus({ text: 'SuiteQL snippet saved locally.', tone: 'success' });
    } catch (error) {
      if (!isActive()) return;
      const message = error instanceof Error
        ? error.message
        : 'Unable to save the SuiteQL snippet.';
      output.textContent = message;
      setStatus({ text: message, tone: 'error' });
    } finally {
      if (isActive()) saveSnippet.disabled = false;
    }
  });

  clearSnippets.addEventListener('click', async () => {
    if (!isActive()) return;
    clearSnippets.disabled = true;
    setStatus('Clearing SuiteQL snippets...');
    const nextSnippets = await clearSuiteQlSnippets();
    if (!isActive()) return;
    updateSnippets(nextSnippets);
    setStatus({ text: 'SuiteQL saved snippets cleared.', tone: 'success' });
  });

  clearHistory.addEventListener('click', async () => {
    if (!isActive()) return;
    clearHistory.disabled = true;
    setStatus('Clearing SuiteQL history...');
    const nextHistory = await clearSuiteQlHistory();
    if (!isActive()) return;
    updateHistory(nextHistory);
    setStatus({ text: 'SuiteQL query history cleared.', tone: 'success' });
  });

  run.addEventListener('click', async () => {
    if (!isActive()) return;
    const sql = query.value.trim();
    if (!isReadOnlySuiteQl(sql)) {
      output.textContent = 'Only one SELECT/WITH statement is allowed.';
      setStatus({ text: 'Only one SELECT/WITH statement is allowed.', tone: 'warning' });
      return;
    }

    run.disabled = true;
    run.setAttribute('aria-busy', 'true');
    setBusy(true);
    setStatus('Running SuiteQL...');
    output.textContent = 'Running...';
    const startTime = performance.now();
    try {
      const result = await runReadOnlySuiteQl(sql);
      const elapsedMs = Math.round(performance.now() - startTime);
      if (!isActive()) return;
      if (!result.ok) {
        output.textContent = '';
        const errorContainer = ownerDocument.createElement('div');
        errorContainer.style.display = 'grid';
        errorContainer.style.gap = '8px';

        const errorMsg = ownerDocument.createElement('div');
        errorMsg.style.color = '#a12a2a';
        errorMsg.style.fontWeight = '600';
        errorMsg.textContent = result.error;
        errorContainer.appendChild(errorMsg);

        const hint = getSuiteQlErrorHint(result.error, sql);
        if (hint) {
          const hintBox = ownerDocument.createElement('div');
          hintBox.className = 'suiteql-error-hint';
          hintBox.style.background = '#fff8e6';
          hintBox.style.border = '1px solid #ffd591';
          hintBox.style.borderRadius = '4px';
          hintBox.style.padding = '8px 12px';
          hintBox.style.fontSize = '12px';
          hintBox.style.color = '#874d00';
          hintBox.style.lineHeight = '1.4';
          hintBox.textContent = `💡 Hint: ${hint}`;
          errorContainer.appendChild(hintBox);
        }

        output.appendChild(errorContainer);
        setStatus({ text: `${result.error} (${elapsedMs}ms)`, tone: 'error' });
        return;
      }

      renderSuiteQlResults(output, result.data.rows, { query: sql, sourceUrl, elapsedMs });
      if (!isActive()) return;
      const updatedHistory = await saveSuiteQlHistoryEntry(sql, result.data.rows.length, signal);
      if (!isActive()) return;
      updateHistory(updatedHistory);
      setStatus({ text: `${result.data.rows.length} row(s) returned in ${elapsedMs}ms.`, tone: 'success' });
    } finally {
      if (isActive()) {
        run.disabled = false;
        run.removeAttribute('aria-busy');
        setBusy(false);
      }
    }
  });

  const workspaceHeader = ownerDocument.createElement('header');
  workspaceHeader.style.alignItems = 'center';
  workspaceHeader.style.display = 'flex';
  workspaceHeader.style.flexWrap = 'wrap';
  workspaceHeader.style.gap = '10px';
  workspaceHeader.style.justifyContent = 'space-between';
  const workspaceTitle = ownerDocument.createElement('div');
  const workspaceHeading = ownerDocument.createElement('h3');
  workspaceHeading.textContent = t('featureSuiteQlScratchpadWorkspaceTitle', 'SuiteQL scratchpad');
  workspaceHeading.style.margin = '0';
  const workspaceHint = ownerDocument.createElement('p');
  workspaceHint.className = 'muted';
  workspaceHint.textContent = t('featureSuiteQlScratchpadWorkspaceHint', 'Read-only: one SELECT or WITH statement at a time.');
  workspaceHint.style.margin = '2px 0 0';

  const creditNotice = ownerDocument.createElement('p');
  creditNotice.className = 'muted';
  creditNotice.style.fontSize = '11px';
  creditNotice.style.margin = '2px 0 0';
  const creditPrefix = ownerDocument.createTextNode('Inspired by ');
  const creditLink = ownerDocument.createElement('a');
  creditLink.href = 'https://timdietrich.me';
  creditLink.target = '_blank';
  creditLink.rel = 'noopener noreferrer';
  creditLink.style.color = '#0b69a3';
  creditLink.style.textDecoration = 'underline';
  creditLink.textContent = 'Tim Dietrich';
  const creditSuffix = ownerDocument.createTextNode("’s SuiteQL Query Tool & resources.");
  creditNotice.append(creditPrefix, creditLink, creditSuffix);

  workspaceTitle.append(workspaceHeading, workspaceHint, creditNotice);
  const expand = createSuiteQlScratchpadButton(t('featureSuiteQlScratchpadExpandWorkspace', 'Expand workspace'), ownerDocument);
  expand.setAttribute('aria-pressed', 'false');
  expand.addEventListener('click', () => {
    if (!isActive()) return;
    const workbench = container.closest<HTMLElement>('.workbench');
    const expanded = !workbench?.classList.contains('is-suiteql-expanded');
    workbench?.classList.toggle('is-suiteql-expanded', expanded);
    expand.textContent = expanded ? t('featureSuiteQlScratchpadCompactWorkspace', 'Use compact view') : t('featureSuiteQlScratchpadExpandWorkspace', 'Expand workspace');
    expand.setAttribute('aria-pressed', String(expanded));
  });
  workspaceHeader.append(workspaceTitle, expand);

  const queryCard = ownerDocument.createElement('section');
  queryCard.style.background = '#f6f8f8';
  queryCard.style.border = '1px solid #c9d2da';
  queryCard.style.borderRadius = '6px';
  queryCard.style.display = 'grid';
  queryCard.style.gap = '10px';
  queryCard.style.padding = '12px';
  const queryLabel = ownerDocument.createElement('label');
  queryLabel.textContent = t('featureSuiteQlScratchpadQueryLabel', 'Query');
  queryLabel.style.display = 'grid';
  queryLabel.style.fontWeight = '700';
  queryLabel.style.gap = '6px';
  queryLabel.append(query);
  const runActions = ownerDocument.createElement('div');
  runActions.className = 'row-actions';
  runActions.style.alignItems = 'center';
  runActions.style.justifyContent = 'space-between';
  run.style.background = '#174253';
  run.style.borderColor = '#174253';
  run.style.color = '#fff';
  run.style.fontWeight = '700';
  run.textContent = t('featureSuiteQlScratchpadRunSelect', 'Run SELECT');

  const formatBtn = createSuiteQlScratchpadButton(t('featureSuiteQlScratchpadFormatSql', 'Format SQL'), ownerDocument);
  formatBtn.title = 'Beautify SQL syntax and keywords';
  formatBtn.addEventListener('click', () => {
    if (!isActive()) return;
    const current = query.value;
    if (!current.trim()) return;
    const formatted = formatSuiteQl(current);
    query.value = formatted;
    query.focus();
    setStatus({ text: 'SQL formatted.', tone: 'neutral' });
  });

  const copySuiteScriptBtn = createSuiteQlScratchpadButton('Copy SuiteScript', ownerDocument);
  copySuiteScriptBtn.title = 'Copy AMD SuiteScript 2.1 module using N/query';
  copySuiteScriptBtn.addEventListener('click', () => {
    if (!isActive()) return;
    const current = query.value.trim();
    if (!current) return;
    const code = generateSuiteScript21MappedQuery(current);
    ownerDocument.defaultView?.navigator.clipboard?.writeText(code).then(() => {
      setStatus({ text: 'SuiteScript 2.1 snippet copied to clipboard.', tone: 'success' });
    }).catch(() => undefined);
  });

  const runButtons = ownerDocument.createElement('div');
  runButtons.className = 'row-actions';
  runButtons.style.alignItems = 'center';
  runButtons.style.gap = '8px';
  runButtons.append(run, formatBtn, copySuiteScriptBtn);

  const runHint = ownerDocument.createElement('span');
  runHint.className = 'muted';
  runHint.textContent = t('featureSuiteQlScratchpadRunHint', 'Returns data only; no record changes are made.');
  runActions.append(runButtons, runHint);
  queryCard.append(queryLabel, runActions);

  const librarySection = ownerDocument.createElement('details');
  librarySection.open = true;
  const librarySummary = ownerDocument.createElement('summary');
  librarySummary.textContent = t('featureSuiteQlScratchpadSnippetLibrary', 'Snippet library');
  librarySummary.style.cursor = 'pointer';
  librarySummary.style.fontWeight = '700';
  const libraryHint = ownerDocument.createElement('p');
  libraryHint.className = 'muted';
  libraryHint.textContent = t('featureSuiteQlScratchpadSnippetLibraryHint', 'Save named local snippets, reload them, or remove them.');
  const libraryActions = ownerDocument.createElement('div');
  libraryActions.className = 'row-actions';
  libraryActions.style.margin = '8px 0';
  libraryActions.append(snippetName, ...Array.from(snippetActions.children));
  librarySection.append(librarySummary, libraryHint, libraryActions, snippetsBlock);

  const toolsSection = ownerDocument.createElement('details');
  const toolsSummary = ownerDocument.createElement('summary');
  toolsSummary.textContent = t('featureSuiteQlScratchpadTemplatesAndVariables', 'Templates and variables');
  toolsSummary.style.cursor = 'pointer';
  toolsSummary.style.fontWeight = '700';
  patternActions.style.margin = '8px 0';
  variableActions.style.margin = '8px 0';
  toolsSection.append(toolsSummary, patternActions, variableName, variableValue, variableActions, variablesBlock);

  const historySection = ownerDocument.createElement('details');
  const historySummary = ownerDocument.createElement('summary');
  historySummary.textContent = t('featureSuiteQlScratchpadRecentQueries', 'Recent queries');
  historySummary.style.cursor = 'pointer';
  historySummary.style.fontWeight = '700';
  historyActions.style.margin = '8px 0';
  historySection.append(historySummary, historyActions, historyBlock);

  root.style.display = 'grid';
  root.style.gap = '14px';
  root.style.maxWidth = '1180px';
  root.append(workspaceHeader, queryCard, output, librarySection, toolsSection, historySection);
  if (!isActive()) return;
  updateHistory(history);
  updateSnippets(snippets);
  updateVariables(variables);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suiteql-scratchpad-readonly', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context, helpers);
  },
};

export default entry;
