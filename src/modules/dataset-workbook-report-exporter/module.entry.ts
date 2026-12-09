import type { FeatureEntry } from '../../core/feature-contract';
import { normalizeText as clean } from '../../core/utils/text';
import { getDocumentForRoot as documentForRoot } from '../../core/dom/document';
import { getFirstVisibleText } from '../../core/dom/visible';
import { getVisibleText, isVisibleElement as isVisibleElementCore } from '../../core/dom/visible';
import { collectRelevantDomTables, getVisibleTableCaption, getVisibleTableHeaders, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { getNetSuiteUrlContext, type NetSuitePageType } from '../../core/netsuite/detector';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const DATASET_WORKBOOK_LINK_LIMIT = 500;
export const DATASET_WORKBOOK_LINK_SCAN_LIMIT = 5_000;
export const DATASET_WORKBOOK_TABLE_LIMIT = 50;
export const DATASET_WORKBOOK_TABLE_SCAN_LIMIT = 200;
export const DATASET_WORKBOOK_ROW_LIMIT = 5_000;
export const DATASET_WORKBOOK_VALUE_LENGTH_LIMIT = 2_000;

export type DatasetWorkbookReportPageKind = 'dataset' | 'report' | 'unsupported' | 'workbook';

export interface DataAssetLink {
  href: string;
  id?: string;
  kind: 'dataset' | 'report' | 'workbook';
  label: string;
}

export interface DatasetWorkbookReport {
  capturedLinkCount: number;
  capturedRowCount: number;
  capturedTableCount: number;
  exportable: boolean;
  linkLimit: number;
  links: DataAssetLink[];
  pageKind: DatasetWorkbookReportPageKind;
  pageType: NetSuitePageType;
  rowLimit: number;
  tableLimit: number;
  tables: DomTableSnapshot[];
  totalRelevantLinkCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
}

const relevantTablePattern = /\b(dataset|workbook|report|result|column|criteria|measure|dimension)\b/i;
const sensitivePattern = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;
const ownedSelector = '#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]';

const sanitizeDatasetWorkbookValue = createVisibleTextSanitizer({ limit: DATASET_WORKBOOK_VALUE_LENGTH_LIMIT });

const isVisibleElement = (element: HTMLElement): boolean => isVisibleElementCore(element, ownedSelector);
const visibleText = (element: HTMLElement | null | undefined): string => getVisibleText(element, sanitizeDatasetWorkbookValue, ownedSelector);

const visiblePageHeading = (root: ParentNode): string =>
  getFirstVisibleText(root, 'h1, h2, .uir-page-title-firstline, .pt_title', isVisibleElement, visibleText);

export function detectDatasetWorkbookReportPageKind(
  root: ParentNode,
  url: string,
): DatasetWorkbookReportPageKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unsupported';
  }
  if (parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) return 'unsupported';

  const path = parsed.pathname.toLowerCase();
  if (path.includes('/app/common/dataset/') || path.includes('/usr-api/datasets/')) return 'dataset';
  if (path.includes('/app/common/reporting/workbook')) return 'workbook';
  if (
    path.includes('/app/reporting/') ||
    /\/(report|reportrunner|financialreport|financial)\.nl$/.test(path)
  ) return 'report';

  const doc = documentForRoot(root);
  const titleAndHeading = `${clean(doc?.title)} ${visiblePageHeading(root)}`;
  if (/\b(dataset builder|suiteanalytics dataset)\b/i.test(titleAndHeading)) return 'dataset';
  if (/\b(workbook builder|suiteanalytics workbook|saved workbook)\b/i.test(titleAndHeading)) return 'workbook';
  if (/\b(report builder|report results?|financial report)\b/i.test(titleAndHeading)) return 'report';
  return 'unsupported';
}

function classifyLink(href: string, label: string): DataAssetLink['kind'] | undefined {
  const haystack = `${href} ${label}`.toLowerCase();
  if (haystack.includes('workbook')) return 'workbook';
  if (haystack.includes('dataset')) return 'dataset';
  if (haystack.includes('report')) return 'report';
  return undefined;
}

function idFromHref(href: string, baseUrl: string): string | undefined {
  try {
    const url = new URL(href, baseUrl);
    const value = url.searchParams.get('id') ?? url.searchParams.get('reportid') ?? url.searchParams.get('dataset');
    return value && /^[A-Za-z0-9_.:-]{1,200}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function collectLinks(root: ParentNode, sourceUrl: URL): {
  links: DataAssetLink[];
  totalRelevantLinkCount: number;
  truncated: boolean;
} {
  const seen = new Set<string>();
  const links: DataAssetLink[] = [];
  const allCandidates = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'));
  const candidates = allCandidates.slice(0, DATASET_WORKBOOK_LINK_SCAN_LIMIT);

  for (const link of candidates) {
    if (!isVisibleElement(link)) continue;
    const label = visibleText(link) || sanitizeDatasetWorkbookValue(link.title);
    if (!label || sensitivePattern.test(label)) continue;
    let parsed: URL;
    try {
      parsed = new URL(link.getAttribute('href') ?? '', sourceUrl);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'https:' || parsed.origin !== sourceUrl.origin || !isNetSuiteHostname(parsed.hostname)) continue;
    const kind = classifyLink(parsed.href, label);
    if (!kind) continue;
    const href = sanitizeNetSuiteUrl(parsed.href);
    const key = `${kind}:${href}:${label}`.toLocaleLowerCase('en-US');
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ href, id: idFromHref(parsed.href, sourceUrl.href), kind, label });
  }

  return {
    links,
    totalRelevantLinkCount: links.length,
    truncated: allCandidates.length > DATASET_WORKBOOK_LINK_SCAN_LIMIT,
  };
}

const tableCaption = (table: HTMLTableElement, index: number): string => getVisibleTableCaption(table, index, sanitizeDatasetWorkbookValue);
const tableHeaders = (table: HTMLTableElement) => getVisibleTableHeaders(table, isVisibleElement, visibleText);

function hasValueAtLimit(links: readonly DataAssetLink[], tables: readonly DomTableSnapshot[]): boolean {
  const values = [
    ...links.flatMap((link) => [link.href, link.id ?? '', link.label]),
    ...tables.flatMap((table) => [table.caption, ...table.headers, ...table.rows.flat()]),
  ];
  return values.some((value) => value.length >= DATASET_WORKBOOK_VALUE_LENGTH_LIMIT);
}

export function collectDatasetWorkbookReport(root: ParentNode = document, url = location.href): DatasetWorkbookReport {
  const context = getNetSuiteUrlContext(url, root);
  const pageKind = detectDatasetWorkbookReportPageKind(root, url);
  const supported = pageKind !== 'unsupported';
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    parsed = undefined;
  }
  const linkCollection = supported && parsed
    ? collectLinks(root, parsed)
    : { links: [], totalRelevantLinkCount: 0, truncated: false };
  const tableCollection = supported
    ? collectRelevantDomTables(root, {
      tableScanLimit: DATASET_WORKBOOK_TABLE_SCAN_LIMIT,
      tableLimit: DATASET_WORKBOOK_TABLE_LIMIT,
      rowLimit: DATASET_WORKBOOK_ROW_LIMIT,
      isVisible: isVisibleElement,
      visibleText,
      getCaption: tableCaption,
      getHeaders: tableHeaders,
      isRelevant: (caption, headers) => relevantTablePattern.test([caption, ...headers].join(' ')),
      retainHeader: (header) => !sensitivePattern.test(header),
    })
    : { tables: [], totalRelevantRowCount: 0, totalRelevantTableCount: 0, truncated: false };
  const links = linkCollection.links.slice(0, DATASET_WORKBOOK_LINK_LIMIT);
  const tables = tableCollection.tables;
  const capturedRowCount = tables.reduce((count, table) => count + table.rows.length, 0);
  const exportable = supported && (links.length > 0 || tables.length > 0);

  return {
    capturedLinkCount: links.length,
    capturedRowCount,
    capturedTableCount: tables.length,
    exportable,
    linkLimit: DATASET_WORKBOOK_LINK_LIMIT,
    links,
    pageKind,
    pageType: context.pageType,
    rowLimit: DATASET_WORKBOOK_ROW_LIMIT,
    tableLimit: DATASET_WORKBOOK_TABLE_LIMIT,
    tables,
    totalRelevantLinkCount: linkCollection.totalRelevantLinkCount,
    totalRelevantRowCount: tableCollection.totalRelevantRowCount,
    totalRelevantTableCount: tableCollection.totalRelevantTableCount,
    truncated:
      linkCollection.truncated ||
      linkCollection.links.length > DATASET_WORKBOOK_LINK_LIMIT ||
      tableCollection.truncated ||
      hasValueAtLimit(links, tables),
    url: sanitizeNetSuiteUrl(context.url),
    valueLengthLimit: DATASET_WORKBOOK_VALUE_LENGTH_LIMIT,
  };
}

export function serializeDatasetWorkbookReportMarkdown(report: DatasetWorkbookReport): string {
  const escapeCell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  return [
    '# Dataset/workbook/report export',
    '',
    `Source: ${report.url}`,
    `Page kind: ${report.pageKind}`,
    `Visible asset links: ${report.capturedLinkCount} captured / ${report.totalRelevantLinkCount} detected (limit ${report.linkLimit})`,
    `Report-like tables: ${report.capturedTableCount} captured / ${report.totalRelevantTableCount} detected (limit ${report.tableLimit})`,
    `Visible rows: ${report.capturedRowCount} captured / ${report.totalRelevantRowCount} detected (limit ${report.rowLimit})`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Visible assets',
    '',
    '| Kind | ID | Label | URL |',
    '| --- | --- | --- | --- |',
    ...report.links.map((link) =>
      `| ${link.kind} | ${escapeCell(link.id ?? '')} | ${escapeCell(link.label)} | ${escapeCell(link.href)} |`
    ),
    '',
    ...report.tables.map(serializeTableToMarkdown),
  ].join('\n');
}

export function generateDatasetWorkbookReviewScript(report: DatasetWorkbookReport): string {
  return [
    '/**',
    ' * RaccoDeck dataset/workbook/report review scaffold.',
    ' * Generated from visible DOM links and report-like tables only.',
    ' * This does not reconstruct hidden SuiteAnalytics dataset, workbook, or report definitions.',
    ' */',
    "define(['N/query'], (query) => {",
    '  const visibleAssets = ' + JSON.stringify(report.links, null, 2).replace(/\n/g, '\n  ') + ';',
    '  const visibleTables = ' + JSON.stringify(report.tables, null, 2).replace(/\n/g, '\n  ') + ';',
    '',
    '  function summarize() {',
    '    return {',
    '      assetCount: visibleAssets.length,',
    '      pageKind: ' + JSON.stringify(report.pageKind) + ',',
    '      tableCount: visibleTables.length,',
    '      truncated: ' + JSON.stringify(report.truncated) + ',',
    '      source: ' + JSON.stringify(report.url) + ',',
    '      visibleAssets,',
    '      visibleTables,',
    '    };',
    '  }',
    '',
    '  return { summarize };',
    '});',
  ].join('\n');
}

export function generateDatasetWorkbookTypeScript(report: DatasetWorkbookReport): string {
  const visibleAssets = JSON.stringify(report.links, null, 2).replace(/\n/g, '\n  ');
  const visibleTables = JSON.stringify(report.tables, null, 2).replace(/\n/g, '\n  ');

  return [
    '/**',
    ' * RaccoDeck SuiteAnalytics visible-query TypeScript starter.',
    ' * Generated from the current page only; hidden SuiteAnalytics definitions are not reconstructed.',
    ' * Review before adapting this starter into an account script.',
    ' */',
    "import query = require('N/query');",
    '',
    "type VisibleAssetKind = 'dataset' | 'report' | 'workbook';",
    '',
    'interface VisibleAsset {',
    '  href: string;',
    '  id?: string;',
    '  kind: VisibleAssetKind;',
    '  label: string;',
    '}',
    '',
    'interface VisibleTable {',
    '  caption: string;',
    '  headers: string[];',
    '  rows: string[][];',
    '}',
    '',
    'interface VisibleQueryReview {',
    '  assetCount: number;',
    '  pageKind: string;',
    '  pageType: string;',
    '  source: string;',
    '  tableCount: number;',
    '  truncated: boolean;',
    '  visibleAssets: readonly VisibleAsset[];',
    '  visibleTables: readonly VisibleTable[];',
    '}',
    '',
    `const visibleAssets = ${visibleAssets} as const satisfies readonly VisibleAsset[];`,
    `const visibleTables = ${visibleTables} as const satisfies readonly VisibleTable[];`,
    '',
    'export function summarizeVisibleQuery(): VisibleQueryReview {',
    '  return {',
    '    assetCount: visibleAssets.length,',
    `    pageKind: ${JSON.stringify(report.pageKind)},`,
    `    pageType: ${JSON.stringify(report.pageType)},`,
    `    source: ${JSON.stringify(report.url)},`,
    '    tableCount: visibleTables.length,',
    `    truncated: ${JSON.stringify(report.truncated)},`,
    '    visibleAssets,',
    '    visibleTables,',
    '  };',
    '}',
    '',
    'export function createReviewQuery(): query.Query | undefined {',
    '  // Visible DOM evidence is exported above. Hidden workbook/dataset query definitions',
    '  // are intentionally not inferred by this clean-room starter.',
    '  return undefined;',
    '}',
  ].join('\n');
}

export function renderDatasetWorkbookReportExporterPanel(
  container: HTMLElement,
  rootNode: ParentNode = document,
  url = location.href,
): void {
  const report = collectDatasetWorkbookReport(rootNode, url);
  const markdown = serializeDatasetWorkbookReportMarkdown(report);
  const script = generateDatasetWorkbookReviewScript(report);
  const typeScript = generateDatasetWorkbookTypeScript(report);
  const doc = container.ownerDocument;
  const clipboard = doc.defaultView?.navigator.clipboard;
  const root = doc.createElement('div');
  const summary = doc.createElement('p');
  summary.className = 'muted';
  summary.textContent = report.exportable
    ? `${report.capturedLinkCount}/${report.totalRelevantLinkCount} visible asset link(s), ${report.capturedTableCount}/${report.totalRelevantTableCount} report-like table(s), and ${report.capturedRowCount}/${report.totalRelevantRowCount} visible row(s) captured.`
    : report.pageKind === 'unsupported'
      ? 'This is not a supported NetSuite dataset, workbook, or report page.'
      : 'No visible exportable dataset, workbook, or report evidence was detected on this page.';
  const warning = doc.createElement('p');
  warning.className = 'muted';
  warning.textContent = report.truncated
    ? `The visible export was truncated to ${report.linkLimit} links, ${report.tableLimit} tables, ${report.rowLimit} rows, and ${report.valueLengthLimit} characters per value.`
    : 'Visible DOM only; hidden SuiteAnalytics definitions are not reconstructed.';
  const toolbar = doc.createElement('div');
  toolbar.className = 'toolbar';
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy Markdown';
  copy.addEventListener('click', () => clipboard?.writeText(markdown).catch(() => undefined));
  const copyScript = doc.createElement('button');
  copyScript.type = 'button';
  copyScript.textContent = 'Copy SuiteScript review scaffold';
  copyScript.addEventListener('click', () => clipboard?.writeText(script).catch(() => undefined));
  const copyTypeScript = doc.createElement('button');
  copyTypeScript.type = 'button';
  copyTypeScript.textContent = 'Copy SuiteScript 2.x TypeScript';
  copyTypeScript.addEventListener('click', () => clipboard?.writeText(typeScript).catch(() => undefined));
  if (report.exportable) toolbar.append(copy, copyScript, copyTypeScript);
  const textarea = doc.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = report.exportable
    ? `${markdown}\n\n---\n\n${script}\n\n---\n\n${typeScript}`
    : 'Open a Dataset Builder, Workbook Query, Saved Workbook, or report-like results page to export visible SuiteAnalytics evidence.';
  root.append(summary, warning, toolbar, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'dataset-workbook-report-exporter', context });
  },
  renderPanel(container, context) {
    renderDatasetWorkbookReportExporterPanel(
      container,
      context.uiAdapter?.contentDocument ?? document,
      context.url || location.href,
    );
  },
};

export default entry;
