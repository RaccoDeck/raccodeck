import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { isComputedVisible } from '../../core/dom/visible';
import type { FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { collectBoundedVisiblePageText } from '../../core/netsuite/visible-page-text';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const RELATED_RECORD_LINK_CANDIDATE_LIMIT = 2_000;
export const RELATED_RECORD_LINK_LIMIT = 500;
export const RELATED_RECORD_DISPLAY_LIMIT_PER_CATEGORY = 100;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');

const SAFE_IDENTITY_PARAMS = ['id', 'rectype', 'recordtype', 'searchid'] as const;
const SAFE_IDENTITY_VALUE = /^[a-z0-9_-]{1,128}$/i;

export type RelatedRecordCategory = 'custom' | 'entity' | 'other' | 'transaction';

export interface RelatedRecordLink {
  category: RelatedRecordCategory;
  id?: string;
  recordType: string;
  text: string;
  url: string;
}

export interface RelatedRecordsTreeReport {
  capture: {
    linkCandidatesCaptured: number;
    linkCandidatesTotal: number;
    linksCaptured: number;
    linksDisplayed: number;
    truncated: boolean;
  };
  links: RelatedRecordLink[];
  supportedPage: boolean;
  supportReason?: string;
  url: string;
}

function compactText(value: string, limit: number): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, limit);
}

const isVisible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_SELECTOR);

function isBlockedRelatedRecordsDocument(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim())) return true;
  if (doc.querySelector('input[type="password"]')) return true;
  const text = collectBoundedVisiblePageText(root).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

function isSupportedSourcePath(pathname: string): boolean {
  return /^\/app\/(?:accounting\/transactions|common\/(?:custom|entity|search)|crm|support)\//i.test(pathname) && /\.nl$/i.test(pathname);
}

function hasSafeSourceIdentity(url: URL): boolean {
  if (/\/app\/common\/search\//i.test(url.pathname)) {
    const id = url.searchParams.get('searchid') ?? url.searchParams.get('id');
    return Boolean(id && SAFE_IDENTITY_VALUE.test(id));
  }
  const id = url.searchParams.get('id');
  return Boolean(id && /^\d{1,18}$/.test(id));
}

function buildSafeUrl(url: URL): string {
  const safe = new URL(`${url.origin}${url.pathname}`);
  for (const param of SAFE_IDENTITY_PARAMS) {
    const value = url.searchParams.get(param);
    if (value && SAFE_IDENTITY_VALUE.test(value)) safe.searchParams.set(param, value);
  }
  return safe.toString();
}

export function evaluateRelatedRecordsTreePage(
  root: ParentNode,
  url: string,
): { allowed: boolean; reason?: string; url: string } {
  try {
    const parsed = new URL(url);
    const safeUrl = buildSafeUrl(parsed);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return { allowed: false, reason: 'Related Records Tree requires an HTTPS NetSuite page.', url: safeUrl };
    }
    if (!isSupportedSourcePath(parsed.pathname) || !hasSafeSourceIdentity(parsed)) {
      return { allowed: false, reason: 'Open a NetSuite record view or saved-search page with a stable record identity.', url: safeUrl };
    }
    if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) {
      return { allowed: false, reason: 'Related Records Tree is unavailable while the current record is being edited.', url: safeUrl };
    }
    if (isBlockedRelatedRecordsDocument(root)) {
      return { allowed: false, reason: 'Related Records Tree is unavailable on login, Notice, permission, error, or expired-session pages.', url: safeUrl };
    }
    return { allowed: true, url: safeUrl };
  } catch {
    return { allowed: false, reason: 'Unable to parse the current NetSuite URL.', url: '' };
  }
}

function isSamePageTarget(expectedUrl: string, actualUrl: string): boolean {
  try {
    const expected = new URL(expectedUrl);
    const actual = new URL(actualUrl);
    const isEditMode = (url: URL) => /^(?:t|true|1)$/i.test(url.searchParams.get('e') ?? '');
    return buildSafeUrl(expected) === buildSafeUrl(actual) && isEditMode(expected) === isEditMode(actual);
  } catch {
    return false;
  }
}

function isComparableNetSuiteDocumentUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function classifyNetSuitePath(pathname: string): Pick<RelatedRecordLink, 'category' | 'recordType'> | undefined {
  const file = compactText(pathname.split('/').pop()?.replace(/\.nl$/i, '') ?? '', 128);
  if (!file || !/^[a-z0-9_-]+$/i.test(file)) return undefined;
  if (/^\/app\/accounting\/transactions\//i.test(pathname)) return { category: 'transaction', recordType: file };
  if (/^\/app\/(?:common\/entity|crm|support)\//i.test(pathname)) return { category: 'entity', recordType: file };
  if (/^\/app\/common\/custom\//i.test(pathname)) return { category: 'custom', recordType: file };
  if (/^\/app\/common\/search\//i.test(pathname)) return { category: 'other', recordType: file };
  return undefined;
}

function sanitizeRelatedRecordUrl(parsed: URL, base: URL): string | undefined {
  if (
    parsed.protocol !== 'https:' ||
    !isNetSuiteHostname(parsed.hostname) ||
    parsed.origin !== base.origin ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) return undefined;
  if (!classifyNetSuitePath(parsed.pathname) || !hasSafeSourceIdentity(parsed)) return undefined;
  return buildSafeUrl(parsed);
}

export function collectRelatedRecordLinks(root: ParentNode = document, currentUrl = location.href): RelatedRecordLink[] {
  let currentPage: URL;
  try {
    currentPage = new URL(currentUrl);
  } catch {
    return [];
  }
  if (currentPage.protocol !== 'https:' || !isNetSuiteHostname(currentPage.hostname)) return [];

  const current = buildSafeUrl(currentPage);
  const seen = new Set<string>();
  const links: RelatedRecordLink[] = [];
  const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .slice(0, RELATED_RECORD_LINK_CANDIDATE_LIMIT);

  for (const anchor of anchors) {
    if (!isVisible(anchor)) continue;
    let parsed: URL;
    try {
      parsed = new URL(anchor.getAttribute('href') ?? '', currentPage.href);
    } catch {
      continue;
    }
    const normalized = sanitizeRelatedRecordUrl(parsed, currentPage);
    if (!normalized || normalized === current || seen.has(normalized)) continue;
    const classification = classifyNetSuitePath(parsed.pathname);
    if (!classification) continue;
    const text = compactText(
      anchor.textContent || anchor.getAttribute('aria-label') || anchor.getAttribute('title') || '',
      160,
    );
    if (!text) continue;

    seen.add(normalized);
    links.push({
      ...classification,
      id: parsed.searchParams.get('id') ?? parsed.searchParams.get('searchid') ?? undefined,
      text,
      url: normalized,
    });
    if (links.length >= RELATED_RECORD_LINK_LIMIT) break;
  }

  return links.sort((a, b) => `${a.category}:${a.recordType}:${a.text}`.localeCompare(`${b.category}:${b.recordType}:${b.text}`));
}

export function buildRelatedRecordsTreeReport(
  root: ParentNode = document,
  currentUrl = location.href,
): RelatedRecordsTreeReport {
  const eligibility = evaluateRelatedRecordsTreePage(root, currentUrl);
  const documentUrl = getDocument(root).location?.href;
  const targetChanged = eligibility.allowed && isComparableNetSuiteDocumentUrl(documentUrl) && !isSamePageTarget(currentUrl, documentUrl);
  const supportedPage = eligibility.allowed && !targetChanged;
  const linkCandidatesTotal = root.querySelectorAll('a[href]').length;
  const linkCandidatesCaptured = supportedPage ? Math.min(linkCandidatesTotal, RELATED_RECORD_LINK_CANDIDATE_LIMIT) : 0;
  const links = supportedPage ? collectRelatedRecordLinks(root, currentUrl) : [];
  const linksDisplayed = links.reduce((count, link, index, all) => {
    const categoryIndex = all.slice(0, index).filter((candidate) => candidate.category === link.category).length;
    return count + (categoryIndex < RELATED_RECORD_DISPLAY_LIMIT_PER_CATEGORY ? 1 : 0);
  }, 0);
  return {
    capture: {
      linkCandidatesCaptured,
      linkCandidatesTotal,
      linksCaptured: links.length,
      linksDisplayed,
      truncated: linkCandidatesTotal > RELATED_RECORD_LINK_CANDIDATE_LIMIT || links.length >= RELATED_RECORD_LINK_LIMIT || linksDisplayed < links.length,
    },
    links,
    supportedPage,
    supportReason: targetChanged ? 'Related Records Tree target changed before capture.' : eligibility.reason,
    url: eligibility.url,
  };
}

export async function writeRelatedRecordsClipboardText(
  value: string,
  ownerDocument: Document = document,
): Promise<void> {
  const clipboard = ownerDocument.defaultView?.navigator.clipboard;
  const writeText = clipboard?.writeText?.bind(clipboard);
  if (writeText) {
    try {
      await writeText(value);
      return;
    } catch {
      // Content-script clipboard access may be unavailable; use selection fallback.
    }
  }
  const textarea = ownerDocument.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.position = 'absolute';
  textarea.style.top = '0';
  ownerDocument.body.append(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    if (!ownerDocument.execCommand('copy')) throw new Error('Clipboard copy unavailable.');
  } finally {
    textarea.remove();
  }
}

function renderTable(container: HTMLElement, links: readonly RelatedRecordLink[]): void {
  const ownerDocument = container.ownerDocument;
  const table = ownerDocument.createElement('table');
  const thead = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const header of ['Type', 'ID', 'Text', 'Link']) {
    const cell = ownerDocument.createElement('th');
    cell.scope = 'col';
    cell.textContent = header;
    headerRow.append(cell);
  }
  thead.append(headerRow);
  const body = ownerDocument.createElement('tbody');
  for (const link of links) {
    const row = ownerDocument.createElement('tr');
    for (const value of [link.recordType, link.id ?? '', link.text]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const linkCell = ownerDocument.createElement('td');
    const anchor = ownerDocument.createElement('a');
    anchor.href = link.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = 'Open';
    linkCell.append(anchor);
    row.append(linkCell);
    body.append(row);
  }
  table.append(thead, body);
  container.append(table);
}

export function renderRelatedRecordsTreeLitePanel(
  container: HTMLElement,
  currentUrl = location.href,
  rootNode: ParentNode = document,
): void {
  const report = buildRelatedRecordsTreeReport(rootNode, currentUrl);
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  if (!report.supportedPage) {
    const unavailable = ownerDocument.createElement('p');
    unavailable.setAttribute('role', 'status');
    unavailable.textContent = report.supportReason ?? 'Open a supported NetSuite page.';
    root.append(unavailable);
    container.textContent = '';
    container.append(root);
    return;
  }

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.links.length} visible related NetSuite link(s) captured from ${report.capture.linkCandidatesCaptured}/${report.capture.linkCandidatesTotal} bounded candidate link(s); ${report.capture.linksDisplayed} displayed${report.capture.truncated ? '; capture or display truncated.' : '.'}`;
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const copy = ownerDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy JSON';
  copy.disabled = report.links.length === 0;
  const copyStatus = ownerDocument.createElement('p');
  copyStatus.className = 'muted';
  copyStatus.setAttribute('role', 'status');
  copyStatus.setAttribute('aria-live', 'polite');
  copy.addEventListener('click', async () => {
    if (copy.getAttribute('aria-busy') === 'true') return;
    copy.disabled = true;
    copy.setAttribute('aria-busy', 'true');
    copy.textContent = 'Copying...';
    copyStatus.textContent = 'Copy JSON started.';
    try {
      await writeRelatedRecordsClipboardText(JSON.stringify(report, null, 2), ownerDocument);
      copy.textContent = 'Copied';
      copyStatus.textContent = 'Copy JSON copied.';
    } catch {
      copy.textContent = 'Retry copy';
      copyStatus.textContent = 'Copy JSON failed. Clipboard access is unavailable.';
    } finally {
      copy.disabled = report.links.length === 0;
      copy.removeAttribute('aria-busy');
    }
  });
  toolbar.append(copy);
  root.append(summary, toolbar, copyStatus);

  for (const category of ['transaction', 'entity', 'custom', 'other'] as const) {
    const grouped = report.links.filter((link) => link.category === category);
    if (!grouped.length) continue;
    const displayed = grouped.slice(0, RELATED_RECORD_DISPLAY_LIMIT_PER_CATEGORY);
    const heading = ownerDocument.createElement('h3');
    heading.textContent = `${category} (${displayed.length}/${grouped.length})`;
    root.append(heading);
    renderTable(root, displayed);
  }

  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'related-records-tree-lite', context });
  },
  renderPanel(container, context) {
    const target = resolveFeatureContentTarget(
      context,
      container.ownerDocument,
      (pathname) => /\.nl$/i.test(pathname),
    );
    renderRelatedRecordsTreeLitePanel(container, target.expectedUrl, target.contentDocument);
  },
};

export default entry;
