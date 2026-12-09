import { normalizeSearchText as normalize, normalizeText as cleanText } from '../../core/utils/text';
import { getDocumentForRoot as documentForRoot } from '../../core/dom/document';
import { getVisibleText, isVisibleElement as isVisibleElementCore } from '../../core/dom/visible';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { LifecycleScope } from '../../core/lifecycle-scope';
import {
  isNetSuiteHostname,
  resolveSameOriginNetSuiteHttpsUrl,
} from '../../core/netsuite/hosts';
import {
  getVisibleTableCaption,
  getVisibleTableHeaders,
  serializeTableToCsv,
  tableRowsToRecords as toRecords,
  serializeTableToMarkdown,
  type DomTableSnapshot,
} from '../../core/netsuite/dom-tables';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface CsvImportStatusTable {
  caption: string;
  headers: string[];
  rows: Record<string, string>[];
  sourceTable: DomTableSnapshot;
}

export interface CsvImportResponseLink {
  label: string;
  url: string;
}

export interface CsvImportMappingRow {
  required: boolean;
  sampleValue: string;
  sourceColumn: string;
  status: string;
  targetFieldId: string;
  targetLabel: string;
}

export interface CsvImportNavigationLink {
  label: string;
  url: string;
}

export interface CsvImportWorkbench {
  mappings: CsvImportMappingRow[];
  navigationLinks: CsvImportNavigationLink[];
}

export interface CsvImportStatusExport {
  capturedMappingCount: number;
  capturedNavigationLinkCount: number;
  capturedResponseLinkCount: number;
  capturedRowCount: number;
  capturedTableCount: number;
  exportable: boolean;
  mappingLimit: number;
  navigationLinkLimit: number;
  pageKind: CsvImportPageKind;
  responseLinks: CsvImportResponseLink[];
  responseLinkLimit: number;
  rowLimit: number;
  tableLimit: number;
  tables: CsvImportStatusTable[];
  totalRelevantMappingCount: number;
  totalRelevantNavigationLinkCount: number;
  totalRelevantResponseLinkCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
  workbench: CsvImportWorkbench;
}

export const CSV_RESPONSE_PREVIEW_LIMIT = 1_000_000;
export const CSV_IMPORT_LINK_SCAN_LIMIT = 2_000;
export const CSV_IMPORT_RESPONSE_LINK_LIMIT = 100;
export const CSV_IMPORT_NAVIGATION_LINK_LIMIT = 100;
export const CSV_IMPORT_TABLE_SCAN_LIMIT = 200;
export const CSV_IMPORT_TABLE_LIMIT = 50;
export const CSV_IMPORT_ROW_LIMIT = 5_000;
export const CSV_IMPORT_MAPPING_LIMIT = 100;
export const CSV_IMPORT_VALUE_LENGTH_LIMIT = 2_000;

export type CsvImportPageKind = 'assistant' | 'mapping' | 'response' | 'status' | 'unsupported';

const ownedSelector = '#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]';
const sensitivePattern = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;

export interface CsvResponsePreview {
  content: string;
  truncated: boolean;
}

export async function readCsvResponsePreview(
  response: Pick<Response, 'body'>,
  limit = CSV_RESPONSE_PREVIEW_LIMIT,
  signal?: AbortSignal,
): Promise<CsvResponsePreview> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming response body is unavailable.');
  const decoder = new TextDecoder();
  let content = '';
  let bytesRead = 0;
  let truncated = false;
  const abortRead = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', abortRead, { once: true });
  try {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    while (bytesRead < limit) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (done) break;
      if (!value) continue;
      const remaining = limit - bytesRead;
      if (value.byteLength >= remaining) {
        content += decoder.decode(value.slice(0, remaining), { stream: true });
        bytesRead += remaining;
        truncated = true;
        await reader.cancel();
        break;
      }
      bytesRead += value.byteLength;
      content += decoder.decode(value, { stream: true });
    }
    content += decoder.decode();
    return { content, truncated };
  } finally {
    signal?.removeEventListener('abort', abortRead);
    reader.releaseLock();
  }
}
const sanitizeCsvImportValue = createVisibleTextSanitizer({ limit: CSV_IMPORT_VALUE_LENGTH_LIMIT });

const isVisibleElement = (element: HTMLElement): boolean => isVisibleElementCore(element, ownedSelector);
const visibleText = (element: HTMLElement | null | undefined): string => getVisibleText(element, sanitizeCsvImportValue, ownedSelector);

function isNoticePage(root: ParentNode): boolean {
  const doc = documentForRoot(root);
  const title = cleanText(doc?.title);
  const heading = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, .uir-page-title, .uir-page-title-firstline'))
    .filter(isVisibleElement)
    .map(visibleText)
    .join(' ');
  const message = Array.from(root.querySelectorAll<HTMLElement>('.uir-message-box, [role="alert"]'))
    .filter(isVisibleElement)
    .map(visibleText)
    .join(' ');
  return /\bnotice\b/i.test(`${title} ${heading}`) && /\b(page not found|permission|unexpected error|not available)\b/i.test(message);
}

export function detectCsvImportPageKind(root: ParentNode, url: string): CsvImportPageKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unsupported';
  }
  if (
    parsed.protocol !== 'https:' ||
    !isNetSuiteHostname(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    isNoticePage(root)
  ) return 'unsupported';

  const path = parsed.pathname.toLowerCase();
  if (!path.startsWith('/app/setup/')) return 'unsupported';
  if (/\/(?:csvstatus|csvimportstatus)\.nl$/.test(path)) return 'status';
  if (/\/(?:csvmapping|csvmap)\.nl$/.test(path)) return 'mapping';
  if (/\/(?:csvimport|csvimportassistant)\.nl$/.test(path)) return 'assistant';
  if (/\/(?:csvresponse|uploadlogcsv)\.nl$/.test(path)) return 'response';
  return 'unsupported';
}

const tableCaption = (table: HTMLTableElement, index: number): string => getVisibleTableCaption(table, index, sanitizeCsvImportValue);
const tableHeaders = (table: HTMLTableElement) => getVisibleTableHeaders(table, isVisibleElement, visibleText);

function collectVisibleCsvTables(root: ParentNode): {
  tables: DomTableSnapshot[];
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
} {
  const allTables = Array.from(root.querySelectorAll<HTMLTableElement>('table'));
  const scanned = allTables.slice(0, CSV_IMPORT_TABLE_SCAN_LIMIT);
  const candidates = scanned
    .filter(isVisibleElement)
    .map((table, index) => ({ table, caption: tableCaption(table, index), ...tableHeaders(table) }));

  const relevant = candidates.flatMap((item) => {
    const retained = item.headers
      .map((header, index) => ({ header: header || `Column ${index + 1}`, index }))
      .filter(({ header }) => !sensitivePattern.test(header));
    if (!retained.length) return [];
    const allRows = Array.from(item.table.querySelectorAll<HTMLTableRowElement>('tr')).filter(isVisibleElement);
    const dataRows = item.hasHeader ? allRows.slice(1) : allRows;
    const previewRows = dataRows.slice(0, 50).map((row) => {
      const cells = Array.from(row.querySelectorAll<HTMLElement>('td'));
      return retained.map(({ index }) => visibleText(cells[index]));
    }).filter((row) => row.some(Boolean));
    const preview = {
      caption: item.caption,
      headers: retained.map(({ header }) => header),
      rows: previewRows,
    } satisfies DomTableSnapshot;
    if (!looksLikeCsvImportTable(preview) && !looksLikeCsvMappingTable(preview)) return [];
    return [{ ...item, retained, dataRows }];
  });

  const totalRelevantRowCount = relevant.reduce((count, item) => count + item.dataRows.length, 0);
  let remainingRows = CSV_IMPORT_ROW_LIMIT;
  const tables: DomTableSnapshot[] = [];
  for (const item of relevant.slice(0, CSV_IMPORT_TABLE_LIMIT)) {
    if (remainingRows <= 0) break;
    const rows = item.dataRows.slice(0, remainingRows).map((row) => {
      const cells = Array.from(row.querySelectorAll<HTMLElement>('td'));
      return item.retained.map(({ index }) => visibleText(cells[index]));
    }).filter((row) => row.some(Boolean));
    remainingRows -= rows.length;
    if (rows.length) {
      tables.push({
        caption: item.caption,
        headers: item.retained.map(({ header }) => header),
        rows,
      });
    }
  }
  return {
    tables,
    totalRelevantRowCount,
    totalRelevantTableCount: relevant.length,
    truncated:
      allTables.length > CSV_IMPORT_TABLE_SCAN_LIMIT ||
      relevant.length > CSV_IMPORT_TABLE_LIMIT ||
      totalRelevantRowCount > CSV_IMPORT_ROW_LIMIT,
  };
}

function looksLikeCsvImportTable(table: DomTableSnapshot): boolean {
  const haystack = normalize([table.caption, ...table.headers, ...table.rows.flat().slice(0, 50)].join(' '));
  const headerText = normalize(table.headers.join(' '));
  const captionText = normalize(table.caption);
  const hasImportLanguage = haystack.includes('csv') || haystack.includes('import');
  const hasStatusLanguage =
    haystack.includes('status') ||
    haystack.includes('result') ||
    haystack.includes('response') ||
    haystack.includes('processed') ||
    haystack.includes('failed') ||
    haystack.includes('error');
  const hasJobColumns =
    headerText.includes('job') ||
    headerText.includes('import') ||
    headerText.includes('status') ||
    headerText.includes('records') ||
    headerText.includes('errors');
  return table.rows.length > 0 && ((hasImportLanguage && hasStatusLanguage) || captionText.includes('csv import') || (hasImportLanguage && hasJobColumns));
}

function isCsvStatusPage(url: string): boolean {
  try {
    const parsed = new URL(url, location.href);
    return /\/csvstatus\.nl$/i.test(parsed.pathname);
  } catch {
    return /csvstatus\.nl/i.test(url);
  }
}

function extractPotentialUrls(raw: string): string[] {
  const trimmed = raw.trim();
  const directUrl = /^(https?:\/\/|\/)/i.test(trimmed) ? [trimmed] : [];
  const quotedUrls = Array.from(trimmed.matchAll(/['"]((?:https?:\/\/|\/)[^'"]+)['"]/gi), (match) => match[1]);
  return [...directUrl, ...quotedUrls];
}

function toSameOriginUrl(raw: string, baseUrl: string): string | undefined {
  const target = resolveSameOriginNetSuiteHttpsUrl(raw, baseUrl);
  return target ? sanitizeNetSuiteUrl(target.toString()) : undefined;
}

export function isCsvUploadLogResponseUrl(urlLike: string): boolean {
  try {
    const parsed = new URL(urlLike);
    const workQueueIds = parsed.searchParams.getAll('wqid');
    return (
      parsed.protocol === 'https:'
      && isNetSuiteHostname(parsed.hostname)
      && !parsed.username
      && !parsed.password
      && !parsed.port
      && !parsed.hash
      && /^\/app\/setup\/upload\/csv\/uploadlogcsv\.nl$/i.test(parsed.pathname)
      && workQueueIds.length === 1
      && /^\d{1,20}$/.test(workQueueIds[0])
      && Array.from(parsed.searchParams.keys()).every((key) => key.toLowerCase() === 'wqid')
    );
  } catch {
    return false;
  }
}
export function isCsvLegacyResponseUrl(urlLike: string): boolean {
  try {
    const parsed = new URL(urlLike);
    const responseIds = parsed.searchParams.getAll('id');
    return (
      parsed.protocol === 'https:'
      && isNetSuiteHostname(parsed.hostname)
      && !parsed.username
      && !parsed.password
      && !parsed.port
      && !parsed.hash
      && /^\/app\/setup\/upload\/csvresponse\.nl$/i.test(parsed.pathname)
      && responseIds.length === 1
      && /^\d{1,20}$/.test(responseIds[0])
      && Array.from(parsed.searchParams.keys()).every((key) => key.toLowerCase() === 'id')
    );
  } catch {
    return false;
  }
}


function looksLikeCsvResponseLink(element: HTMLElement, raw: string, pageIsCsvStatus: boolean): boolean {
  const text = normalize([
    element.textContent ?? '',
    element.getAttribute('title') ?? '',
    element.getAttribute('aria-label') ?? '',
    element.getAttribute('id') ?? '',
    element.getAttribute('name') ?? '',
    element.closest('tr')?.textContent ?? '',
    raw,
  ].join(' '));

  if (text.includes('csv response')) return true;
  if (text.includes('response file')) return true;
  if (pageIsCsvStatus && text.includes('response') && (text.includes('download') || text.includes('view'))) return true;
  return pageIsCsvStatus && /csv.*response|response.*csv/i.test(raw);
}

function collectResponseLinks(root: ParentNode, url: string): {
  links: CsvImportResponseLink[];
  truncated: boolean;
} {
  const pageIsCsvStatus = isCsvStatusPage(url);
  const links = new Map<string, CsvImportResponseLink>();
  const allCandidates = Array.from(root.querySelectorAll<HTMLElement>('a[href], [onclick]'));

  for (const element of allCandidates.slice(0, CSV_IMPORT_LINK_SCAN_LIMIT)) {
    if (!isVisibleElement(element)) continue;
    const rawCandidates = [
      element.getAttribute('href') ?? '',
      element.getAttribute('onclick') ?? '',
    ].filter(Boolean);

    for (const raw of rawCandidates) {
      for (const candidate of extractPotentialUrls(raw)) {
        const responseUrl = toSameOriginUrl(candidate, url);
        if (!responseUrl) continue;
        if (
          !isCsvUploadLogResponseUrl(responseUrl)
          && !(isCsvLegacyResponseUrl(responseUrl) && looksLikeCsvResponseLink(element, raw, pageIsCsvStatus))
        ) {
          continue;
        }

        const label = visibleText(element) || sanitizeCsvImportValue(element.getAttribute('title')) || 'CSV response';
        if (sensitivePattern.test(label)) continue;
        links.set(responseUrl, { label, url: responseUrl });
      }
    }
  }

  return {
    links: Array.from(links.values()).sort((a, b) => a.label.localeCompare(b.label) || a.url.localeCompare(b.url)),
    truncated: allCandidates.length > CSV_IMPORT_LINK_SCAN_LIMIT,
  };
}

export function collectCsvImportResponseLinks(root: ParentNode = document, url = location.href): CsvImportResponseLink[] {
  return collectResponseLinks(root, url).links.slice(0, CSV_IMPORT_RESPONSE_LINK_LIMIT);
}

function columnIndex(headers: readonly string[], patterns: readonly RegExp[]): number {
  return headers.findIndex((header) => patterns.some((pattern) => pattern.test(normalize(header))));
}

function looksLikeCsvMappingTable(table: DomTableSnapshot): boolean {
  const headers = table.headers.map(normalize);
  const headerText = headers.join(' ');
  const hasSourceColumn = headers.some((header) => /(csv|source|input|file|column)/i.test(header));
  const hasTargetColumn = headers.some((header) => /(netsuite|target|field|mapped)/i.test(header));
  const hasMappingLanguage = /mapping|mapped|field id|internal id|required|mandatory/.test(headerText);
  return table.rows.length > 0 && hasSourceColumn && hasTargetColumn && hasMappingLanguage;
}

function collectMappings(tables: readonly DomTableSnapshot[]): CsvImportMappingRow[] {
  const mappings: CsvImportMappingRow[] = [];

  for (const table of tables.filter(looksLikeCsvMappingTable)) {
    const sourceIndex = columnIndex(table.headers, [/csv/, /source/, /input/, /file column/, /^column$/]);
    const targetIndex = columnIndex(table.headers, [/netsuite field/, /target field/, /mapped field/, /^field$/]);
    const fieldIdIndex = columnIndex(table.headers, [/field id/, /internal id/, /script id/]);
    const requiredIndex = columnIndex(table.headers, [/required/, /mandatory/]);
    const sampleIndex = columnIndex(table.headers, [/sample/, /example/, /value/]);
    const statusIndex = columnIndex(table.headers, [/status/, /result/, /message/, /error/]);

    for (const row of table.rows) {
      const sourceColumn = sourceIndex >= 0 ? row[sourceIndex] ?? '' : '';
      const targetLabel = targetIndex >= 0 ? row[targetIndex] ?? '' : '';
      const targetFieldId = fieldIdIndex >= 0 ? row[fieldIdIndex] ?? '' : '';
      if (!sourceColumn && !targetLabel && !targetFieldId) continue;

      const requiredText = requiredIndex >= 0 ? row[requiredIndex] ?? '' : '';
      mappings.push({
        required: /\b(?:yes|true|required|mandatory)\b|\*/i.test(requiredText),
        sampleValue: sanitizeCsvImportValue(sampleIndex >= 0 ? row[sampleIndex] ?? '' : ''),
        sourceColumn: sanitizeCsvImportValue(sourceColumn),
        status: sanitizeCsvImportValue(statusIndex >= 0 ? row[statusIndex] ?? '' : ''),
        targetFieldId: sanitizeCsvImportValue(targetFieldId),
        targetLabel: sanitizeCsvImportValue(targetLabel),
      });
    }
  }

  return mappings;
}

export function collectCsvImportMappings(tables: readonly DomTableSnapshot[]): CsvImportMappingRow[] {
  return collectMappings(tables).slice(0, CSV_IMPORT_MAPPING_LIMIT);
}

function looksLikeSafeCsvNavigation(element: HTMLElement, raw: string): boolean {
  const visibleText = normalize([
    element.textContent ?? '',
    element.getAttribute('title') ?? '',
    element.getAttribute('aria-label') ?? '',
    element.closest('tr')?.textContent ?? '',
  ].join(' '));
  const text = normalize([
    visibleText,
    raw,
  ].join(' '));

  if (/(submit|save|run|retry|upload|delete|finish|cancel|process import|start import)/i.test(visibleText)) return false;
  return /(csv import assistant|csv import status|import status|import map|mapping|view status|view results|csvstatus|csvimport|csvmapping)/i.test(text);
}

function collectNavigationLinks(root: ParentNode, url: string): {
  links: CsvImportNavigationLink[];
  truncated: boolean;
} {
  const links = new Map<string, CsvImportNavigationLink>();
  const allCandidates = Array.from(root.querySelectorAll<HTMLElement>('a[href], [onclick]'));

  for (const element of allCandidates.slice(0, CSV_IMPORT_LINK_SCAN_LIMIT)) {
    if (!isVisibleElement(element)) continue;
    const rawCandidates = [
      element.getAttribute('href') ?? '',
      element.getAttribute('onclick') ?? '',
    ].filter(Boolean);

    for (const raw of rawCandidates) {
      if (!looksLikeSafeCsvNavigation(element, raw)) continue;

      for (const candidate of extractPotentialUrls(raw)) {
        const navigationUrl = toSameOriginUrl(candidate, url);
        if (!navigationUrl || /csvresponse\.nl/i.test(navigationUrl)) continue;

        const label = visibleText(element) || sanitizeCsvImportValue(element.getAttribute('title')) || 'CSV import link';
        if (sensitivePattern.test(label)) continue;
        links.set(navigationUrl, { label, url: navigationUrl });
      }
    }
  }

  return {
    links: Array.from(links.values()).sort((a, b) => a.label.localeCompare(b.label) || a.url.localeCompare(b.url)),
    truncated: allCandidates.length > CSV_IMPORT_LINK_SCAN_LIMIT,
  };
}

export function collectCsvImportNavigationLinks(root: ParentNode = document, url = location.href): CsvImportNavigationLink[] {
  return collectNavigationLinks(root, url).links.slice(0, CSV_IMPORT_NAVIGATION_LINK_LIMIT);
}

export function buildCsvImportStatusExport(root: ParentNode = document, url = location.href): CsvImportStatusExport {
  const pageKind = detectCsvImportPageKind(root, url);
  const supported = pageKind !== 'unsupported';
  const tableCollection = supported
    ? collectVisibleCsvTables(root)
    : { tables: [], totalRelevantRowCount: 0, totalRelevantTableCount: 0, truncated: false };
  const tables = tableCollection.tables
    .filter(looksLikeCsvImportTable)
    .map((table) => ({
      caption: table.caption,
      headers: table.headers,
      rows: toRecords(table),
      sourceTable: table,
    }));
  const allMappings = collectMappings(tableCollection.tables);
  const mappings = allMappings.slice(0, CSV_IMPORT_MAPPING_LIMIT);
  const responseCollection = supported
    ? collectResponseLinks(root, url)
    : { links: [], truncated: false };
  const navigationCollection = supported
    ? collectNavigationLinks(root, url)
    : { links: [], truncated: false };
  const responseLinks = responseCollection.links.slice(0, CSV_IMPORT_RESPONSE_LINK_LIMIT);
  const navigationLinks = navigationCollection.links.slice(0, CSV_IMPORT_NAVIGATION_LINK_LIMIT);
  const capturedRowCount = tableCollection.tables.reduce((count, table) => count + table.rows.length, 0);
  const values = [
    ...responseLinks.flatMap((link) => [link.label, link.url]),
    ...navigationLinks.flatMap((link) => [link.label, link.url]),
    ...mappings.flatMap((mapping) => [
      mapping.sampleValue,
      mapping.sourceColumn,
      mapping.status,
      mapping.targetFieldId,
      mapping.targetLabel,
    ]),
    ...tableCollection.tables.flatMap((table) => [table.caption, ...table.headers, ...table.rows.flat()]),
  ];
  const exportable = supported && (
    tables.length > 0 ||
    responseLinks.length > 0 ||
    mappings.length > 0 ||
    navigationLinks.length > 0
  );
  return {
    capturedMappingCount: mappings.length,
    capturedNavigationLinkCount: navigationLinks.length,
    capturedResponseLinkCount: responseLinks.length,
    capturedRowCount,
    capturedTableCount: tableCollection.tables.length,
    exportable,
    mappingLimit: CSV_IMPORT_MAPPING_LIMIT,
    navigationLinkLimit: CSV_IMPORT_NAVIGATION_LINK_LIMIT,
    pageKind,
    responseLinks,
    responseLinkLimit: CSV_IMPORT_RESPONSE_LINK_LIMIT,
    rowLimit: CSV_IMPORT_ROW_LIMIT,
    tableLimit: CSV_IMPORT_TABLE_LIMIT,
    tables,
    totalRelevantMappingCount: allMappings.length,
    totalRelevantNavigationLinkCount: navigationCollection.links.length,
    totalRelevantResponseLinkCount: responseCollection.links.length,
    totalRelevantRowCount: tableCollection.totalRelevantRowCount,
    totalRelevantTableCount: tableCollection.totalRelevantTableCount,
    truncated:
      tableCollection.truncated ||
      responseCollection.truncated ||
      navigationCollection.truncated ||
      allMappings.length > CSV_IMPORT_MAPPING_LIMIT ||
      responseCollection.links.length > CSV_IMPORT_RESPONSE_LINK_LIMIT ||
      navigationCollection.links.length > CSV_IMPORT_NAVIGATION_LINK_LIMIT ||
      values.some((value) => value.length >= CSV_IMPORT_VALUE_LENGTH_LIMIT),
    url: sanitizeNetSuiteUrl(url),
    valueLengthLimit: CSV_IMPORT_VALUE_LENGTH_LIMIT,
    workbench: {
      mappings,
      navigationLinks,
    },
  };
}

export function serializeCsvImportStatusToMarkdown(exportData: CsvImportStatusExport): string {
  const mappingRows = exportData.workbench.mappings.map((mapping) =>
    `| ${mapping.sourceColumn.replace(/\|/g, '\\|')} | ${mapping.targetLabel.replace(/\|/g, '\\|')} | \`${mapping.targetFieldId.replace(/\|/g, '\\|')}\` | ${mapping.required ? 'Yes' : 'No'} | ${mapping.sampleValue.replace(/\|/g, '\\|')} | ${mapping.status.replace(/\|/g, '\\|')} |`,
  );
  const navigationRows = exportData.workbench.navigationLinks.map((link) => `- [${link.label}](${link.url})`);
  return [
    '# CSV import visible status export',
    '',
    `Source: ${exportData.url}`,
    `Page kind: ${exportData.pageKind}`,
    `Evidence tables: ${exportData.capturedTableCount} captured / ${exportData.totalRelevantTableCount} detected (limit ${exportData.tableLimit})`,
    `Visible rows: ${exportData.capturedRowCount} captured / ${exportData.totalRelevantRowCount} detected (limit ${exportData.rowLimit})`,
    `Mappings: ${exportData.capturedMappingCount} captured / ${exportData.totalRelevantMappingCount} detected (limit ${exportData.mappingLimit})`,
    `Response links: ${exportData.capturedResponseLinkCount} captured / ${exportData.totalRelevantResponseLinkCount} detected (limit ${exportData.responseLinkLimit})`,
    `Navigation links: ${exportData.capturedNavigationLinkCount} captured / ${exportData.totalRelevantNavigationLinkCount} detected (limit ${exportData.navigationLinkLimit})`,
    `Truncated: ${exportData.truncated ? 'yes' : 'no'}`,
    '',
    '## Mapping workbench',
    '',
    mappingRows.length
      ? ['| CSV/source column | NetSuite field | Field ID | Required | Sample value | Status |', '| --- | --- | --- | --- | --- | --- |', ...mappingRows].join('\n')
      : 'No visible CSV field mappings detected.',
    '',
    navigationRows.length
      ? ['## Safe navigation links', '', ...navigationRows].join('\n')
      : '## Safe navigation links\n\nNone detected.',
    '',
    ...exportData.tables.map((table) => serializeTableToMarkdown(table.sourceTable)),
  ].join('\n\n');
}

function appendLinkButton(
  parent: HTMLElement,
  label: string,
  onClick: () => unknown,
  scope?: LifecycleScope,
): void {
  const document = parent.ownerDocument;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  const listener = () => { void onClick(); };
  if (scope) scope.listen(button, 'click', listener);
  else button.addEventListener('click', listener);
  parent.append(button);
}

function renderResponseLinkCard(
  responseLink: CsvImportResponseLink,
  scope: LifecycleScope,
  ownerDocument: Document = document,
): HTMLElement {
  const document = ownerDocument;
  const card = document.createElement('article');
  card.style.border = '1px solid #bae6fd';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '8px';
  card.style.padding = '10px';

  const title = document.createElement('strong');
  title.textContent = responseLink.label;
  const meta = document.createElement('code');
  meta.style.overflowWrap = 'anywhere';
  meta.textContent = responseLink.url;

  const actions = document.createElement('div');
  actions.className = 'toolbar';
  const preview = document.createElement('pre');
  preview.hidden = true;
  preview.style.maxHeight = '260px';
  preview.style.overflow = 'auto';
  let activeController: AbortController | undefined;
  scope.add(() => activeController?.abort());
  appendLinkButton(actions, t('featureCsvImportStatusExporterPreviewResponse', 'Preview response'), async () => {
    activeController?.abort();
    const requestController = new AbortController();
    activeController = requestController;
    preview.hidden = false;
    preview.textContent = t('featureCsvImportStatusExporterLoadingResponse', 'Loading visible response…');
    try {
      const response = await fetch(responseLink.url, {
        credentials: 'same-origin',
        signal: requestController.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > CSV_RESPONSE_PREVIEW_LIMIT) {
        throw new Error(`Response exceeds the ${CSV_RESPONSE_PREVIEW_LIMIT}-byte preview limit.`);
      }
      const responsePreview = await readCsvResponsePreview(
        response,
        CSV_RESPONSE_PREVIEW_LIMIT,
        requestController.signal,
      );
      if (requestController.signal.aborted || !preview.isConnected) return;
      preview.textContent = responsePreview.content || t('featureCsvImportStatusExporterEmptyResponse', 'The response is empty.');
      if (responsePreview.truncated) preview.textContent += `\n\n${t('featureCsvImportStatusExporterResponseTruncated', 'Preview truncated at 1 MB.')}`;
    } catch {
      if (requestController.signal.aborted || !preview.isConnected) return;
      preview.textContent = t('featureCsvImportStatusExporterResponseUnavailable', 'The response could not be loaded. Use View response or Download response instead.');
    } finally {
      if (activeController === requestController) activeController = undefined;
    }
  }, scope);
  appendLinkButton(actions, t('featureCsvImportStatusExporterViewResponse', 'View response'), () => document.defaultView?.open(responseLink.url, '_blank', 'noopener,noreferrer'), scope);
  appendLinkButton(actions, t('featureCsvImportStatusExporterDownloadResponse', 'Download response'), () => {
    const link = document.createElement('a');
    link.href = responseLink.url;
    link.download = '';
    link.rel = 'noreferrer';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
  }, scope);
  appendCopyButton(actions, t('featureCsvImportStatusExporterCopyResponseUrl', 'Copy response URL'), () => responseLink.url);

  card.append(title, meta, actions, preview);
  return card;
}

function renderTableCard(
  table: CsvImportStatusTable,
  ownerDocument: Document = document,
): HTMLElement {
  const document = ownerDocument;
  const card = document.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '8px';
  card.style.padding = '10px';

  const title = document.createElement('strong');
  title.textContent = table.caption;
  const meta = document.createElement('span');
  meta.className = 'muted';
  meta.textContent = `${table.rows.length} row(s) | ${table.headers.length} column(s)`;

  const actions = document.createElement('div');
  actions.className = 'toolbar';
  appendCopyButton(actions, t('featureCsvImportStatusExporterCopyCsv', 'Copy CSV'), () => serializeTableToCsv(table.sourceTable));
  appendCopyButton(actions, t('featureCsvImportStatusExporterCopyMarkdown', 'Copy Markdown'), () => serializeTableToMarkdown(table.sourceTable));
  appendCopyButton(actions, t('featureCsvImportStatusExporterCopyJson', 'Copy JSON'), () => JSON.stringify(table, null, 2));

  const preview = document.createElement('table');
  const head = document.createElement('thead');
  const headerRow = document.createElement('tr');
  for (const header of table.headers) {
    const th = document.createElement('th');
    th.textContent = header;
    headerRow.append(th);
  }
  head.append(headerRow);
  preview.append(head);
  const body = document.createElement('tbody');
  for (const rowData of table.sourceTable.rows.slice(0, 10)) {
    const row = document.createElement('tr');
    for (let index = 0; index < table.headers.length; index += 1) {
      const cell = document.createElement('td');
      cell.textContent = rowData[index] ?? '';
      row.append(cell);
    }
    body.append(row);
  }
  preview.append(body);

  card.append(title, meta, actions, preview);
  return card;
}

function renderCsvImportWorkbench(
  workbench: CsvImportWorkbench,
  ownerDocument: Document = document,
): HTMLElement {
  const document = ownerDocument;
  const section = document.createElement('section');
  section.style.display = 'grid';
  section.style.gap = '8px';

  const title = document.createElement('h3');
  title.textContent = t('featureCsvImportStatusExporterWorkbenchTitle', 'CSV import workbench');
  section.append(title);

  if (workbench.mappings.length) {
    const { table, body } = createDataTable(
      [
        t('featureCsvImportStatusExporterSourceColumn', 'CSV/source column'),
        t('featureCsvImportStatusExporterNetSuiteField', 'NetSuite field'),
        t('featureCsvImportStatusExporterFieldId', 'Field ID'),
        t('featureCsvImportStatusExporterRequired', 'Required'),
        t('featureCsvImportStatusExporterSampleValue', 'Sample value'),
        t('featureCsvImportStatusExporterMappingStatus', 'Status'),
      ],
      {
        caption: t('featureCsvImportStatusExporterMappingCaption', 'Visible CSV import field mappings'),
        document,
      },
    );
    for (const mapping of workbench.mappings) {
      const tr = document.createElement('tr');
      for (const value of [
        mapping.sourceColumn,
        mapping.targetLabel,
        mapping.targetFieldId,
        mapping.required ? 'Yes' : 'No',
        mapping.sampleValue,
        mapping.status,
      ]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      body.append(tr);
    }
    section.append(table);
  } else {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = t('featureCsvImportStatusExporterNoMappings', 'No visible CSV field mappings detected.');
    section.append(empty);
  }

  if (workbench.navigationLinks.length) {
    const { table, body } = createDataTable(
      [
        t('featureCsvImportStatusExporterNavigationLabel', 'Link'),
        t('featureCsvImportStatusExporterNavigationUrl', 'URL'),
        t('featureCsvImportStatusExporterNavigationActions', 'Actions'),
      ],
      {
        caption: t('featureCsvImportStatusExporterNavigationCaption', 'Safe CSV import navigation links'),
        document,
      },
    );
    for (const link of workbench.navigationLinks) {
      const tr = document.createElement('tr');
      const label = document.createElement('td');
      label.textContent = link.label;
      const url = document.createElement('td');
      const code = document.createElement('code');
      code.style.overflowWrap = 'anywhere';
      code.textContent = link.url;
      url.append(code);
      const actions = document.createElement('td');
      appendLinkButton(actions, t('featureCsvImportStatusExporterOpenLink', 'Open link'), () => document.defaultView?.open(link.url, '_blank', 'noopener,noreferrer'));
      appendCopyButton(actions, t('featureCsvImportStatusExporterCopyUrl', 'Copy URL'), () => link.url);
      tr.append(label, url, actions);
      body.append(tr);
    }
    section.append(table);
  }

  return section;
}

function createPanelScope(root: HTMLElement, context?: FeatureContext): LifecycleScope {
  const scope = new LifecycleScope();
  const parentSignal = context?.scope?.signal;
  if (parentSignal) {
    if (parentSignal.aborted) {
      void scope.dispose();
    } else {
      scope.listen(parentSignal, 'abort', () => { void scope.dispose(); }, { once: true });
    }
  }
  const document = root.ownerDocument;
  if (root.isConnected && document.documentElement) {
    const Observer = document.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new Observer(() => {
      if (!root.isConnected) void scope.dispose();
    });
    scope.observe(observer, document.documentElement, { childList: true, subtree: true });
  }
  return scope;
}

export function renderCsvImportStatusExporterPanel(
  container: HTMLElement,
  context?: FeatureContext,
): void {
  const pageDocument = context?.uiAdapter?.contentDocument ?? document;
  const pageUrl = context?.url ?? location.href;
  {
  const document = container.ownerDocument;
  const exportData = buildCsvImportStatusExport(pageDocument, pageUrl);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = exportData.pageKind === 'unsupported'
    ? 'This is not a supported NetSuite CSV import status, mapping, assistant, or response page.'
    : `${exportData.tables.length} visible CSV import status/result table(s), ${exportData.capturedMappingCount} mapping(s), and ${exportData.capturedResponseLinkCount} CSV response link(s) detected.`;

  const warning = document.createElement('p');
  warning.className = 'muted';
  warning.textContent = exportData.truncated
    ? `The visible export was truncated to ${exportData.tableLimit} tables, ${exportData.rowLimit} rows, ${exportData.mappingLimit} mappings, ${exportData.responseLinkLimit} response links, ${exportData.navigationLinkLimit} navigation links, and ${exportData.valueLengthLimit} characters per value.`
    : 'Visible DOM only; no import is run, retried, uploaded, saved, or submitted.';

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  if (exportData.exportable) {
    appendCopyButton(toolbar, t('featureCsvImportStatusExporterCopyAllJson', 'Copy all JSON'), () => JSON.stringify(exportData, null, 2));
    appendCopyButton(toolbar, t('featureCsvImportStatusExporterCopyAllMarkdown', 'Copy all Markdown'), () => serializeCsvImportStatusToMarkdown(exportData));
  }

  root.append(summary, warning, toolbar, renderCsvImportWorkbench(exportData.workbench, document));
  container.textContent = '';
  container.append(root);
  const panelScope = createPanelScope(root, context);

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  for (const responseLink of exportData.responseLinks) {
    list.append(renderResponseLinkCard(responseLink, panelScope, document));
  }
  for (const table of exportData.tables) {
    list.append(renderTableCard(table, document));
  }

  root.append(list);
  }
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'csv-import-status-exporter', context });
  },
  renderPanel(container, context) {
    renderCsvImportStatusExporterPanel(container, context);
  },
};

export default entry;
