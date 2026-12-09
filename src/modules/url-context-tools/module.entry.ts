import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getFeatureHostDocument as getHostDocument } from '../../core/dom/document';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

const SESSION_PARAMS = new Set(['whence', 'siat', 'siawhc', 'sianv', 'cmid', 'scrollid']);
const MENU_PATH_SEPARATOR = ' > ';
const MENU_PATH_CONTAINER_SELECTORS = [
  '.uir-breadcrumb',
  '.breadcrumb',
  '[data-ns-breadcrumb]',
  '#ns_breadcrumb',
  '#breadcrumb',
  'nav[aria-label="breadcrumb"]',
  'nav[aria-label="Breadcrumb"]',
  '[role="navigation"][aria-label="breadcrumb"]',
  '[role="navigation"][aria-label="Breadcrumb"]',
];

export interface NetSuiteUrlParameter {
  key: string;
  value: string;
  sessionLike: boolean;
}

export interface NetSuiteUrlToolsSnapshot {
  cleanUrl: string;
  context: NetSuiteUrlContext;
  customRecordTypeId?: string;
  customRecordTypeSetupUrl?: string;
  editUrl?: string;
  markdownLinks: {
    clean: string;
    edit?: string;
    view?: string;
  };
  origin: string;
  parameters: NetSuiteUrlParameter[];
  path: string;
  menuPath?: string;
  menuPathSegments?: string[];
  recordBrowserUrl?: string;
  recordId?: string;
  recordTypeHint?: string;
  viewUrl?: string;
}

export function buildNetSuiteUrlToolsSnapshot(urlLike: string, root: ParentNode = document): NetSuiteUrlToolsSnapshot {
  const rootDocument = root instanceof Document ? root : root.ownerDocument;
  const parsed = new URL(urlLike, rootDocument?.location?.origin || location.origin);
  const parameters = [...parsed.searchParams.entries()].map(([key, value]) => ({
    key,
    sessionLike: SESSION_PARAMS.has(key.toLowerCase()),
    value,
  }));
  const recordContext = getNetSuiteRecordActionContext(parsed.href, root);
  const recordId = parsed.searchParams.get('id') ?? recordContext.recordId;
  const recordTypeHint = inferRecordTypeHint(parsed.pathname) ?? (recordId ? recordContext.recordType : undefined);
  const isNextRecordRoute = /^\/next\//i.test(parsed.pathname) && Boolean(recordId);
  const recordBrowserUrl = recordTypeHint ? buildRecordBrowserUrl(recordTypeHint, root).href : undefined;
  const customRecordTypeId = inferCustomRecordTypeId(parsed);
  const customRecordTypeSetupUrl = customRecordTypeId ? buildCustomRecordTypeSetupUrl(parsed, customRecordTypeId).href : undefined;
  const cleanUrl = buildCleanUrl(parsed).href;
  const viewUrl = recordId ? (isNextRecordRoute ? cleanUrl : buildRecordModeUrl(parsed, false).href) : undefined;
  const editUrl = recordId && !isNextRecordRoute ? buildRecordModeUrl(parsed, true).href : undefined;
  const pageLabel = buildMarkdownLabel(parsed, recordTypeHint, recordId);
  const menuPathSegments = collectNetSuiteMenuPath(root);
  const menuPath = menuPathSegments.length ? menuPathSegments.join(MENU_PATH_SEPARATOR) : undefined;

  return {
    cleanUrl,
    context: getNetSuiteUrlContext(parsed.href, root),
    customRecordTypeId,
    customRecordTypeSetupUrl,
    editUrl,
    markdownLinks: {
      clean: buildMarkdownLink(pageLabel, cleanUrl),
      edit: editUrl ? buildMarkdownLink(`${pageLabel} edit`, editUrl) : undefined,
      view: viewUrl ? buildMarkdownLink(`${pageLabel} view`, viewUrl) : undefined,
    },
    origin: parsed.origin,
    parameters,
    path: parsed.pathname,
    menuPath,
    menuPathSegments: menuPathSegments.length ? menuPathSegments : undefined,
    recordBrowserUrl,
    recordId,
    recordTypeHint,
    viewUrl,
  };
}

export function renderUrlContextToolsPanel(
  container: HTMLElement,
  sourceDocument: Document = container.ownerDocument,
  url = sourceDocument.location?.href || location.href,
): void {
  const snapshot = buildNetSuiteUrlToolsSnapshot(url, sourceDocument);
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${snapshot.context.hostname || 'Current page'} | ${snapshot.context.environment} | ${snapshot.context.pageType} | ${snapshot.context.uiMode}`;

  const actions = panelDocument.createElement('div');
  actions.className = 'toolbar';
  actions.append(
    makeCopyButton(panelDocument, 'Copy clean URL', snapshot.cleanUrl),
    makeCopyButton(panelDocument, 'Copy clean Markdown link', snapshot.markdownLinks.clean),
    makeCopyButton(panelDocument, 'Copy URL context JSON', JSON.stringify(snapshot, null, 2)),
  );
  if (snapshot.menuPath) {
    actions.append(makeCopyButton(panelDocument, t('urlContextToolsCopyMenuPath', 'Copy menu path'), snapshot.menuPath));
  }
  if (snapshot.viewUrl) {
    actions.append(makeCopyButton(panelDocument, 'Copy view URL', snapshot.viewUrl));
    if (snapshot.markdownLinks.view) actions.append(makeCopyButton(panelDocument, 'Copy view Markdown link', snapshot.markdownLinks.view));
  }
  if (snapshot.editUrl) {
    actions.append(makeCopyButton(panelDocument, 'Copy edit URL', snapshot.editUrl));
    if (snapshot.markdownLinks.edit) actions.append(makeCopyButton(panelDocument, 'Copy edit Markdown link', snapshot.markdownLinks.edit));
  }
  if (snapshot.recordBrowserUrl) {
    actions.append(
      makeCopyButton(panelDocument, 'Copy Records Browser URL', snapshot.recordBrowserUrl),
      makeOpenButton(panelDocument, 'Open Records Browser', snapshot.recordBrowserUrl),
    );
  }
  if (snapshot.customRecordTypeSetupUrl) {
    actions.append(
      makeCopyButton(panelDocument, 'Copy custom record type setup URL', snapshot.customRecordTypeSetupUrl),
      makeOpenButton(panelDocument, 'Open custom record type setup', snapshot.customRecordTypeSetupUrl),
    );
  }

  const table = panelDocument.createElement('table');
  table.append(renderInfoRows(panelDocument, snapshot));

  const paramsTitle = panelDocument.createElement('strong');
  paramsTitle.textContent = 'URL parameters';
  const params = panelDocument.createElement('table');
  params.append(renderParameterRows(panelDocument, snapshot.parameters));

  root.append(summary, actions, table, paramsTitle, params);
  container.textContent = '';
  container.append(root);
}

function buildCleanUrl(parsed: URL): URL {
  const clean = new URL(parsed.href);
  for (const key of [...clean.searchParams.keys()]) {
    if (SESSION_PARAMS.has(key.toLowerCase())) clean.searchParams.delete(key);
  }
  return clean;
}

function buildRecordModeUrl(parsed: URL, edit: boolean): URL {
  const modeUrl = buildCleanUrl(parsed);
  if (/^\/next\//i.test(modeUrl.pathname)) {
    const basePath = modeUrl.pathname.replace(/\/edit\/?$/i, '').replace(/\/$/, '');
    modeUrl.pathname = edit ? `${basePath}/edit` : basePath;
    modeUrl.searchParams.delete('e');
    return modeUrl;
  }
  if (edit) {
    modeUrl.searchParams.set('e', 'T');
  } else {
    modeUrl.searchParams.delete('e');
  }
  return modeUrl;
}

function normalizeMenuText(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[>›»/|: -]+|[>›»/|: -]+$/g, '')
    .trim();
}

function splitMenuText(value: string | null | undefined): string[] {
  return normalizeMenuText(value)
    .split(/\s*(?:>|›|»|\||\/)\s*/g)
    .map(normalizeMenuText)
    .filter((segment) => segment.length > 1 && !/^[>›»/|: -]+$/.test(segment));
}

function uniqueMenuSegments(segments: readonly string[]): string[] {
  const compact: string[] = [];
  for (const segment of segments) {
    if (!segment || compact[compact.length - 1] === segment) continue;
    compact.push(segment);
  }
  return compact;
}

function collectSegmentsFromContainer(container: Element): string[] {
  const semanticChildren = Array.from(container.querySelectorAll<HTMLElement>('a, [aria-current], [data-menu-label], span'));
  const fromChildren = uniqueMenuSegments(
    semanticChildren.flatMap((element) => splitMenuText(element.getAttribute('data-menu-label') || element.getAttribute('aria-label') || element.textContent)),
  );
  if (fromChildren.length >= 2) return fromChildren;

  const fromDirectChildren = uniqueMenuSegments(
    Array.from(container.children).flatMap((element) => splitMenuText((element as HTMLElement).innerText || element.textContent)),
  );
  if (fromDirectChildren.length >= 2) return fromDirectChildren;

  return uniqueMenuSegments(splitMenuText(container.textContent));
}

export function collectNetSuiteMenuPath(root: ParentNode = document): string[] {
  for (const selector of MENU_PATH_CONTAINER_SELECTORS) {
    for (const container of Array.from(root.querySelectorAll?.(selector) ?? [])) {
      const segments = collectSegmentsFromContainer(container);
      if (segments.length >= 2) return segments.slice(0, 12);
    }
  }
  return [];
}

function buildMarkdownLabel(parsed: URL, recordTypeHint?: string, recordId?: string): string {
  const host = parsed.hostname.replace(/^www\./, '');
  const record = recordTypeHint ? normalizeRecordsBrowserRecordType(recordTypeHint) : '';
  if (record && recordId) return `${record} ${recordId}`;
  if (record) return record;
  const leaf = parsed.pathname.split('/').filter(Boolean).pop()?.replace(/\.nl$/i, '') || host;
  return leaf.replace(/[-_]+/g, ' ');
}

export function buildMarkdownLink(label: string, url: string): string {
  const safeLabel = label.replace(/[[\]\\]/g, '\\$&').replace(/\s+/g, ' ').trim() || 'NetSuite link';
  return `[${safeLabel}](${url})`;
}

function inferCustomRecordTypeId(parsed: URL): string | undefined {
  const pathname = parsed.pathname.toLowerCase();
  if (pathname.endsWith('/app/common/custom/custrecord.nl')) return parsed.searchParams.get('id') ?? undefined;
  if (pathname.endsWith('/app/common/custom/custrecordentry.nl')) return parsed.searchParams.get('rectype') ?? undefined;
  if (pathname.endsWith('/app/common/custom/custrecordentrylist.nl')) return parsed.searchParams.get('rectype') ?? undefined;
  if (pathname.endsWith('/app/common/search/search.nl') && parsed.searchParams.get('searchtype') === 'Custom') {
    return parsed.searchParams.get('rectype') ?? undefined;
  }
  return undefined;
}

function buildCustomRecordTypeSetupUrl(parsed: URL, customRecordTypeId: string): URL {
  return new URL(`/app/common/custom/custrecord.nl?id=${encodeURIComponent(customRecordTypeId)}`, parsed.origin);
}

function inferRecordTypeHint(pathname: string): string | undefined {
  const leaf = pathname.split('/').pop()?.toLowerCase();
  if (!leaf?.endsWith('.nl')) return undefined;
  const base = leaf.slice(0, -3);
  if (!base || base === 'card' || base.includes('search')) return undefined;
  return base;
}

export function inferRecordsBrowserVersion(root: ParentNode = document): string {
  const text = root instanceof Document
    ? root.documentElement.outerHTML
    : Array.from(root.querySelectorAll?.('link[href], script[src], img[src]') ?? [])
      .map((element) => `${element.getAttribute('href') ?? ''} ${element.getAttribute('src') ?? ''}`)
      .join(' ');
  const browserMatch = text.match(/Browser(20\d{2})[_./-](\d)/i);
  if (browserMatch) return `Browser${browserMatch[1]}_${browserMatch[2]}`;
  const versionMatch = text.match(/NS_VER=(20\d{2})\.(\d)/i);
  if (versionMatch) return `Browser${versionMatch[1]}_${versionMatch[2]}`;
  return 'Browser2026_1';
}

export function normalizeRecordsBrowserRecordType(recordTypeHint: string): string {
  const normalized = recordTypeHint.toLowerCase();
  const aliases: Record<string, string> = {
    custjob: 'customer',
    salesord: 'salesorder',
    purchord: 'purchaseorder',
    vendbill: 'vendorbill',
  };
  return aliases[normalized] ?? normalized;
}

export function buildRecordBrowserUrl(recordTypeHint: string, root: ParentNode = document): URL {
  const version = inferRecordsBrowserVersion(root);
  const recordType = normalizeRecordsBrowserRecordType(recordTypeHint);
  return new URL(`https://system.netsuite.com/help/helpcenter/en_US/srbrowser/${version}/script/record/${recordType}.html`);
}

function makeCopyButton(root: Document, label: string, value: string): HTMLButtonElement {
  const button = root.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => root.defaultView?.navigator.clipboard?.writeText(value).catch(() => undefined));
  return button;
}

function makeOpenButton(root: Document, label: string, value: string): HTMLButtonElement {
  const button = root.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => root.defaultView?.open(value, '_blank', 'noopener,noreferrer'));
  return button;
}

function renderInfoRows(root: Document, snapshot: NetSuiteUrlToolsSnapshot): HTMLTableSectionElement {
  const body = root.createElement('tbody');
  for (const [label, value] of [
    ['Origin', snapshot.origin],
    ['Path', snapshot.path],
    ['Account', snapshot.context.accountId ?? ''],
    ['Environment', snapshot.context.environment],
    ['Page type', snapshot.context.pageType],
    [t('urlContextToolsMenuPathLabel', 'Menu path'), snapshot.menuPath ?? ''],
    ['Record type hint', snapshot.recordTypeHint ?? ''],
    ['Record ID', snapshot.recordId ?? ''],
    ['Custom record type ID', snapshot.customRecordTypeId ?? ''],
    ['Custom record type setup URL', snapshot.customRecordTypeSetupUrl ?? ''],
    ['Records Browser URL', snapshot.recordBrowserUrl ?? ''],
    ['Clean URL', snapshot.cleanUrl],
    ['Clean Markdown link', snapshot.markdownLinks.clean],
  ]) {
    const row = root.createElement('tr');
    const th = root.createElement('th');
    th.textContent = label;
    const td = root.createElement('td');
    td.textContent = value;
    row.append(th, td);
    body.append(row);
  }
  return body;
}

function renderParameterRows(root: Document, parameters: readonly NetSuiteUrlParameter[]): HTMLTableSectionElement {
  const body = root.createElement('tbody');
  if (!parameters.length) {
    const row = root.createElement('tr');
    const cell = root.createElement('td');
    cell.colSpan = 3;
    cell.className = 'muted';
    cell.textContent = 'No query parameters.';
    row.append(cell);
    body.append(row);
    return body;
  }

  for (const parameter of parameters) {
    const row = root.createElement('tr');
    for (const value of [parameter.key, parameter.value, parameter.sessionLike ? 'session/navigation' : 'data/context']) {
      const cell = root.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  return body;
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'url-context-tools', context });
  },
  renderPanel(container, context) {
    const sourceDocument = getHostDocument(context);
    renderUrlContextToolsPanel(container, sourceDocument, context.url);
  },
};

export default entry;
