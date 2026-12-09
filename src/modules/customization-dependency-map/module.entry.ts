import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { isComputedVisible } from '../../core/dom/visible';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { collectBoundedVisiblePageText } from '../../core/netsuite/visible-page-text';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const CUSTOMIZATION_LINK_CANDIDATE_LIMIT = 2_000;
export const CUSTOMIZATION_DEPENDENCY_LIMIT = 500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');

export type CustomizationDependencyType =
  | 'bundle'
  | 'custom-field'
  | 'custom-form'
  | 'custom-record-type'
  | 'deployment'
  | 'file-cabinet'
  | 'record'
  | 'role'
  | 'saved-search'
  | 'script'
  | 'suiteapp'
  | 'workflow';

export interface CustomizationDependency {
  id?: string;
  label: string;
  type: CustomizationDependencyType;
  url: string;
}

export interface CustomizationDependencyReport {
  capture: {
    dependenciesCaptured: number;
    linkCandidatesCaptured: number;
    linkCandidatesTotal: number;
    truncated: boolean;
  };
  dependencies: CustomizationDependency[];
  supportedPage: boolean;
  supportReason?: string;
  url: string;
}

const pathClassifiers: Array<[CustomizationDependencyType, RegExp]> = [
  ['script', /\/app\/common\/scripting\/script(?:record)?\.nl/i],
  ['deployment', /\/app\/common\/scripting\/scriptdeployment\.nl/i],
  ['workflow', /\/app\/common\/workflow\/setup\/workflow/i],
  ['saved-search', /\/app\/common\/search\/savedsearch/i],
  ['custom-record-type', /\/app\/common\/custom\/custrecord/i],
  ['custom-field', /\/app\/common\/custom\/cust(field|entityfield|itemfield|colfield|bodyfield)/i],
  ['custom-form', /\/app\/common\/custom\/(custform|advformlayout|entryform|transactionform)/i],
  ['file-cabinet', /\/app\/common\/media\//i],
  ['bundle', /\/app\/bundler\//i],
  ['suiteapp', /\/app\/setup\/suiteapp/i],
  ['role', /\/app\/setup\/role/i],
  ['record', /\/app\/(common|accounting|crm|support)\//i],
];

function classifyUrl(url: URL): CustomizationDependencyType | undefined {
  return pathClassifiers.find(([, pattern]) => pattern.test(url.pathname))?.[0];
}

function safeNodeId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'node';
}

function compactLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, 90);
}

const isVisible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_SELECTOR);

function isBlockedDependencyMapDocument(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim())) return true;
  if (doc.querySelector('input[type="password"]')) return true;
  const pageText = collectBoundedVisiblePageText(root).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
}

export function evaluateCustomizationDependencyPage(
  root: ParentNode,
  url: string,
): { allowed: boolean; reason?: string; url: string } {
  try {
    const parsed = new URL(url);
    const safeSource = new URL(`${parsed.origin}${parsed.pathname}`);
    for (const param of ['id', 'scriptid', 'searchid', 'deploy', 'recordtype', 'rectype', 'bundleid']) {
      const value = parsed.searchParams.get(param);
      if (value && /^[a-z0-9_-]{1,128}$/i.test(value)) safeSource.searchParams.set(param, value);
    }
    if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) safeSource.searchParams.set('e', 'T');
    const safeUrl = sanitizeNetSuiteUrl(safeSource.toString());
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return { allowed: false, reason: 'Customization Dependency Map requires an HTTPS NetSuite page.', url: safeUrl };
    }
    if (/\/(?:app\/)?login(?:\/|\.nl|$)/i.test(parsed.pathname)) {
      return { allowed: false, reason: 'Customization Dependency Map is unavailable on login, Notice, permission, error, or expired-session pages.', url: safeUrl };
    }
    const classicApplicationPage = /^\/app\//i.test(parsed.pathname) && /\.nl$/i.test(parsed.pathname) && !/^\/app\/center\//i.test(parsed.pathname);
    const nextApplicationPage = /^\/next\/(?:[a-z0-9][a-z0-9-]*)(?:\/[a-z0-9._~-]+)*\/?$/i.test(parsed.pathname);
    if (!classicApplicationPage && !nextApplicationPage) {
      return { allowed: false, reason: 'Open a NetSuite customization, record, search, or File Cabinet page.', url: safeUrl };
    }
    if (isBlockedDependencyMapDocument(root)) {
      return { allowed: false, reason: 'Customization Dependency Map is unavailable on login, Notice, permission, error, or expired-session pages.', url: safeUrl };
    }
    return { allowed: true, url: safeUrl };
  } catch {
    return { allowed: false, reason: 'Unable to parse the current NetSuite URL.', url: '' };
  }
}

function isSamePageTarget(expectedUrl: string, actualUrl: string): boolean {
  try {
    const expected = new URL(sanitizeNetSuiteUrl(expectedUrl));
    const actual = new URL(sanitizeNetSuiteUrl(actualUrl));
    return expected.origin === actual.origin &&
      expected.pathname === actual.pathname &&
      expected.search === actual.search;
  } catch {
    return false;
  }
}

function isComparableNetSuiteDocumentUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname) && /^\/(?:app|next)\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function sanitizeDependencyUrl(parsed: URL, base: URL): string | undefined {
  if (
    parsed.protocol !== 'https:' ||
    !isNetSuiteHostname(parsed.hostname) ||
    parsed.origin !== base.origin ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) return undefined;

  const safe = new URL(`${parsed.origin}${parsed.pathname}`);
  for (const param of ['id', 'scriptid', 'searchid', 'deploy', 'recordtype', 'rectype', 'bundleid']) {
    const value = parsed.searchParams.get(param);
    if (value && /^[a-z0-9_-]{1,128}$/i.test(value)) safe.searchParams.set(param, value);
  }
  if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) safe.searchParams.set('e', 'T');
  return sanitizeNetSuiteUrl(safe.toString());
}

export function collectCustomizationDependencies(root: ParentNode = document, baseUrl = location.href): CustomizationDependency[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    base = new URL(location.href);
  }
  if (base.protocol !== 'https:' || !isNetSuiteHostname(base.hostname) || base.username || base.password || base.port) return [];

  const dependencies = new Map<string, CustomizationDependency>();
  const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .slice(0, CUSTOMIZATION_LINK_CANDIDATE_LIMIT);

  for (const anchor of anchors) {
    if (!isVisible(anchor)) continue;
    let parsed: URL;
    try {
      parsed = new URL(anchor.getAttribute('href') ?? '', base.href);
    } catch {
      continue;
    }

    const safeUrl = sanitizeDependencyUrl(parsed, base);
    if (!safeUrl) continue;

    const type = classifyUrl(parsed);
    if (!type) continue;

    const id = parsed.searchParams.get('id') ??
      parsed.searchParams.get('scriptid') ??
      parsed.searchParams.get('searchid') ??
      parsed.searchParams.get('deploy') ??
      parsed.searchParams.get('bundleid') ??
      undefined;
    const label = compactLabel(anchor.textContent ?? '') || id || parsed.pathname.split('/').pop() || type;
    const key = `${type}:${safeUrl}`;
    if (dependencies.has(key)) continue;

    dependencies.set(key, {
      id,
      label,
      type,
      url: safeUrl,
    });
    if (dependencies.size >= CUSTOMIZATION_DEPENDENCY_LIMIT) break;
  }

  return [...dependencies.values()].sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label));
}

export function buildCustomizationDependencyReport(
  root: ParentNode = document,
  baseUrl = location.href,
): CustomizationDependencyReport {
  const eligibility = evaluateCustomizationDependencyPage(root, baseUrl);
  const documentUrl = getDocument(root).location?.href;
  const targetChanged = eligibility.allowed && isComparableNetSuiteDocumentUrl(documentUrl) && !isSamePageTarget(baseUrl, documentUrl);
  const linkCandidatesTotal = root.querySelectorAll('a[href]').length;
  const supportedPage = eligibility.allowed && !targetChanged;
  const linkCandidatesCaptured = supportedPage
    ? Math.min(linkCandidatesTotal, CUSTOMIZATION_LINK_CANDIDATE_LIMIT)
    : 0;
  const dependencies = supportedPage ? collectCustomizationDependencies(root, baseUrl) : [];
  return {
    capture: {
      dependenciesCaptured: dependencies.length,
      linkCandidatesCaptured,
      linkCandidatesTotal,
      truncated: linkCandidatesTotal > CUSTOMIZATION_LINK_CANDIDATE_LIMIT || dependencies.length >= CUSTOMIZATION_DEPENDENCY_LIMIT,
    },
    dependencies,
    supportedPage,
    supportReason: targetChanged ? 'Customization Dependency Map target changed before capture.' : eligibility.reason,
    url: eligibility.url,
  };
}

export function buildCustomizationMermaid(dependencies: readonly CustomizationDependency[], sourceLabel = 'Current page'): string {
  const safeMermaidLabel = (value: string) => compactLabel(value).replace(/[<>&"`\[\]{}]/g, "'");
  const lines = ['graph LR', `  source["${safeMermaidLabel(sourceLabel)}"]`];
  dependencies.forEach((dependency, index) => {
    const nodeId = `${safeNodeId(dependency.type)}_${index}`;
    const label = safeMermaidLabel(`${dependency.type}: ${dependency.label}`);
    lines.push(`  ${nodeId}["${label}"]`);
    lines.push(`  source --> ${nodeId}`);
  });
  return lines.join('\n');
}

export async function writeCustomizationClipboardText(
  value: string,
  ownerDocument: Document = document,
  signal?: AbortSignal,
  isCurrent: () => boolean = () => !signal?.aborted,
): Promise<void> {
  if (!isCurrent() || signal?.aborted) throw new DOMException('Clipboard owner changed.', 'AbortError');
  try {
    await copyTextToClipboard(value, ownerDocument, { allowFallback: false, signal, timeoutMs: 5000 });
    return;
  } catch (error) {
    if (!isCurrent() || signal?.aborted) throw error;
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

function appendCustomizationDependencyCopyButton(
  parent: HTMLElement,
  status: HTMLElement,
  label: string,
  value: () => string,
  disabled: boolean,
  isCurrent: () => boolean,
  signal: () => AbortSignal,
): void {
  const ownerDocument = parent.ownerDocument;
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', async () => {
    if (!isCurrent() || button.getAttribute('aria-busy') === 'true') return;
    const captured = value();
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Copying...';
    status.textContent = `${label} started.`;
    try {
      await writeCustomizationClipboardText(captured, ownerDocument, signal(), isCurrent);
      if (!isCurrent()) return;
      button.textContent = 'Copied';
      status.textContent = `${label} copied.`;
    } catch {
      if (!isCurrent()) return;
      button.textContent = 'Retry copy';
      status.textContent = `${label} failed. Clipboard access is unavailable.`;
    } finally {
      if (isCurrent()) { button.disabled = disabled; button.removeAttribute('aria-busy'); }
    }
  });
  parent.append(button);
}

function renderTable(container: HTMLElement, dependencies: readonly CustomizationDependency[]): void {
  const ownerDocument = container.ownerDocument;
  const table = ownerDocument.createElement('table');
  const thead = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const header of ['Type', 'ID', 'Label', 'URL']) {
    const cell = ownerDocument.createElement('th');
    cell.textContent = header;
    headerRow.append(cell);
  }
  thead.append(headerRow);
  const body = ownerDocument.createElement('tbody');
  for (const dependency of dependencies) {
    const row = ownerDocument.createElement('tr');
    for (const value of [dependency.type, dependency.id ?? '', dependency.label, dependency.url]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(thead, body);
  container.append(table);
}

export function renderCustomizationDependencyMapPanel(
  container: HTMLElement,
  rootNode: ParentNode = document,
  url = location.href,
  context: FeatureContext = { url },
): void {
  const report = buildCustomizationDependencyReport(rootNode, url);
  const dependencies = report.dependencies;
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
  summary.textContent = `${dependencies.length} visible NetSuite customization/dependency link(s) classified from ${report.capture.linkCandidatesCaptured}/${report.capture.linkCandidatesTotal} bounded candidate link(s)${report.capture.truncated ? '; capture truncated.' : '.'}`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const copyStatus = ownerDocument.createElement('p');
  copyStatus.className = 'muted';
  copyStatus.setAttribute('role', 'status');
  copyStatus.setAttribute('aria-live', 'polite');
  const json = JSON.stringify(report, null, 2), mermaid = buildCustomizationMermaid(dependencies, getDocument(rootNode).title || 'Current page');
  let session: ReturnType<typeof createInspectionPanelSession>;
  const current = () => Boolean(session?.isCurrent() && evaluateCustomizationDependencyPage(rootNode, url).allowed);
  appendCustomizationDependencyCopyButton(toolbar, copyStatus, 'Copy JSON', () => json, dependencies.length === 0, current, () => session.signal);
  appendCustomizationDependencyCopyButton(toolbar, copyStatus, 'Copy Mermaid', () => mermaid, dependencies.length === 0, current, () => session.signal);
  root.append(summary, toolbar, copyStatus);
  renderTable(root, dependencies);
  container.textContent = '';
  container.append(root);
  session = createInspectionPanelSession(root, context, 'customization-dependency-map', () => session.dispose());
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'customization-dependency-map', context });
  },
  renderPanel(container, context) {
    const target = resolveFeatureContentTarget(
      context,
      container.ownerDocument,
      (pathname) => /\.nl$/i.test(pathname),
    );
    renderCustomizationDependencyMapPanel(container, target.contentDocument, target.expectedUrl, context);
  },
};

export default entry;
