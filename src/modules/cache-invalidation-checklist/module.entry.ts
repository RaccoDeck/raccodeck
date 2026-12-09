import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeVisibleText } from '../../core/netsuite/url-sanitization';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { appendCopyButton as appendUiCopyButton, appendText } from '../../core/ui-kit/content';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export type CacheInvalidationTargetKind = 'heading' | 'label' | 'link' | 'native-control';
export type CacheInvalidationStepStatus = 'manual-only' | 'needs-target' | 'ready';
export type CacheInvalidationPageKind = 'cache-admin' | 'cache-context' | 'unsupported';

export interface CacheInvalidationTarget {
  kind: CacheInvalidationTargetKind;
  label: string;
  safety: string;
  url?: string;
}

export interface CacheInvalidationChecklistStep {
  description: string;
  evidence: string;
  id: string;
  label: string;
  status: CacheInvalidationStepStatus;
}

export interface CacheInvalidationChecklistReport {
  candidateLimit: number;
  capturedTargetCount: number;
  currentPath: string;
  exportable: boolean;
  isLikelyCachePage: boolean;
  nativeControlCount: number;
  origin: string;
  pageKind: CacheInvalidationPageKind;
  scannedCandidateCount: number;
  steps: CacheInvalidationChecklistStep[];
  targetLimit: number;
  targets: CacheInvalidationTarget[];
  totalRelevantTargetCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
  visibleLinkCount: number;
}

export const CACHE_INVALIDATION_CANDIDATE_LIMIT = 5_000;
export const CACHE_INVALIDATION_TARGET_LIMIT = 80;
export const CACHE_INVALIDATION_VALUE_LENGTH_LIMIT = 2_000;
const CACHE_TEXT_PATTERN =
  /\bcache\b|caches?|invalidation|invalidate|clear cache|flush|purge|CDN|SuiteCommerce|commerce cache|website cache|application cache|script cache|refresh cache/i;
const CACHE_PAGE_IDENTITY_PATTERN =
  /cache\s+(?:administration|invalidation|manager)|(?:clear|flush|purge|invalidate|refresh)\s+(?:the\s+)?cache|(?:website|commerce|suitecommerce|cdn|application)\s+cache/i;
const VOLATILE_URL_PARAMS = ['whence', 'ns-at', '_csrf', 'csrf', 'e', 'scrollid', 'cmid', 'siaT', 'siaWhc', 'siaNv'];
const SENSITIVE_PATTERN = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;
const OWNED_SELECTOR = '#nsp-command-center, [data-nsp-command-center], [data-nsp-command-center-host], [data-nsp-workbench], [data-nsp-workbench-host], [data-nsp-overlay-portal], [id^="nsp-"]';

const sanitizeCacheInvalidationVisibleValue = (value: string | null | undefined): string =>
  sanitizeVisibleText(value, { limit: CACHE_INVALIDATION_VALUE_LENGTH_LIMIT });

function getOrigin(urlLike: string): string {
  try {
    return new URL(urlLike).origin;
  } catch {
    return '';
  }
}

function getPathname(urlLike: string): string {
  try {
    return new URL(urlLike).pathname.toLowerCase();
  } catch {
    return '';
  }
}

function isHiddenByStyle(element: HTMLElement): boolean {
  if (element.style.display?.toLowerCase() === 'none') return true;
  const visibility = element.style.visibility?.toLowerCase();
  if (visibility === 'hidden' || visibility === 'collapse') return true;
  const computed = element.ownerDocument.defaultView?.getComputedStyle?.(element);
  return computed?.display === 'none' || computed?.visibility === 'hidden' || computed?.visibility === 'collapse';
}

function isVisibleCacheTarget(element: HTMLElement): boolean {
  if (element.tagName.toUpperCase() === 'INPUT' && (element as HTMLInputElement).type === 'hidden') return false;
  let current: HTMLElement | null = element;
  while (current) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || isHiddenByStyle(current)) return false;
    current = current.parentElement;
  }
  return true;
}

function isInsideRaccoDeckHost(element: HTMLElement): boolean {
  return Boolean(element.closest(OWNED_SELECTOR));
}

function getElementRawText(element: HTMLElement): string {
  const tagName = element.tagName.toUpperCase();
  const value =
    tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT'
      ? (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value
      : '';
  return cleanText([
    element.getAttribute('aria-label'),
    element.getAttribute('title'),
    value,
    element.textContent,
  ].filter(Boolean).join(' '));
}

function getElementText(element: HTMLElement): string {
  return sanitizeCacheInvalidationVisibleValue(getElementRawText(element));
}

function sanitizeCurrentUrl(urlLike: string): string {
  try {
    const parsed = new URL(urlLike);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) return '';
    for (const param of VOLATILE_URL_PARAMS) parsed.searchParams.delete(param);
    return sanitizeNetSuiteUrl(parsed.toString());
  } catch {
    return '';
  }
}

function hasMatchingDescendant(element: HTMLElement): boolean {
  for (const child of Array.from(element.querySelectorAll<HTMLElement>('a, button, input, label, legend, th, td, span, strong, code'))) {
    if (child === element || !isVisibleCacheTarget(child) || isInsideRaccoDeckHost(child)) continue;
    if (CACHE_TEXT_PATTERN.test(getElementText(child))) return true;
  }
  return false;
}

function sanitizeSameOriginUrl(href: string | null | undefined, baseUrl: string): string | undefined {
  const parsed = resolveSameOriginNetSuiteHttpsUrl(href, baseUrl);
  if (!parsed) return undefined;
  for (const param of VOLATILE_URL_PARAMS) parsed.searchParams.delete(param);
  return sanitizeNetSuiteUrl(parsed.toString());
}

function classifyTarget(element: HTMLElement, url: string): CacheInvalidationTarget {
  const label = getElementText(element);
  const tagName = element.tagName.toUpperCase();
  if (tagName === 'A') {
    const safeUrl = sanitizeSameOriginUrl(element.getAttribute('href'), url);
    return {
      kind: 'link',
      label,
      safety: safeUrl ? 'same-account link; explicit open only' : 'link not shown because it is external, unsafe, or non-HTTPS',
      url: safeUrl,
    };
  }
  if (tagName === 'BUTTON' || tagName === 'INPUT') {
    return {
      kind: 'native-control',
      label,
      safety: 'native control detected; RaccoDeck does not click or select it',
    };
  }
  if (/^H[1-6]$/i.test(element.tagName)) {
    return {
      kind: 'heading',
      label,
      safety: 'visible heading only',
    };
  }
  return {
    kind: 'label',
    label,
    safety: 'visible label only',
  };
}

function collectCacheInvalidationTargetEvidence(root: ParentNode, url: string): {
  scannedCandidateCount: number;
  targets: CacheInvalidationTarget[];
  totalRelevantTargetCount: number;
  truncated: boolean;
} {
  const allElements = Array.from(
    root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, a, button, input, label, legend, th, td, span, strong, code'),
  );
  const elements = allElements.slice(0, CACHE_INVALIDATION_CANDIDATE_LIMIT);
  const targets: CacheInvalidationTarget[] = [];
  const seen = new Set<string>();
  let totalRelevantTargetCount = 0;
  let valueWasTruncated = false;

  for (const element of elements) {
    if (!isVisibleCacheTarget(element) || isInsideRaccoDeckHost(element)) continue;
    const text = getElementText(element);
    if (!CACHE_TEXT_PATTERN.test(text) || SENSITIVE_PATTERN.test(text)) continue;
    if (hasMatchingDescendant(element)) continue;
    const target = classifyTarget(element, url);
    if (target.kind === 'link' && !target.url) continue;
    const dedupeKey = `${target.kind}:${target.label}:${target.url ?? ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    totalRelevantTargetCount += 1;
    if (getElementRawText(element).length > CACHE_INVALIDATION_VALUE_LENGTH_LIMIT) valueWasTruncated = true;
    if (targets.length < CACHE_INVALIDATION_TARGET_LIMIT) targets.push(target);
  }

  return {
    scannedCandidateCount: elements.length,
    targets,
    totalRelevantTargetCount,
    truncated:
      allElements.length > CACHE_INVALIDATION_CANDIDATE_LIMIT ||
      totalRelevantTargetCount > CACHE_INVALIDATION_TARGET_LIMIT ||
      valueWasTruncated,
  };
}

export function collectCacheInvalidationTargets(root: ParentNode = document, url = location.href): CacheInvalidationTarget[] {
  return collectCacheInvalidationTargetEvidence(root, url).targets;
}

function isNetSuiteNoticeOrError(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^notice$/i.test(cleanText(doc.title))) return true;
  const body = cleanText(doc.body?.textContent).toLowerCase();
  return /page not found|go back|permission violation|unexpected error|you do not have permission/.test(body);
}

export function detectCacheInvalidationPageKind(
  root: ParentNode,
  url: string,
  targets: readonly CacheInvalidationTarget[] = collectCacheInvalidationTargets(root, url),
): CacheInvalidationPageKind {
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
    isNetSuiteNoticeOrError(root)
  ) return 'unsupported';

  const file = parsed.pathname.toLowerCase().split('/').at(-1) ?? '';
  if (/^(?:cache|cachemanager|cacheinvalidation|invalidatecache|clearcache|cdncache)\.nl$/.test(file)) {
    return 'cache-admin';
  }

  const doc = getDocument(root);
  const heading = Array.from(
    root.querySelectorAll<HTMLElement>('h1, h2, .uir-page-title-firstline, .pt_title'),
  ).find((element) => isVisibleCacheTarget(element) && !isInsideRaccoDeckHost(element));
  const pageIdentity = sanitizeCacheInvalidationVisibleValue([doc.title, heading ? getElementText(heading) : ''].filter(Boolean).join(' '));
  return targets.length > 0 && CACHE_PAGE_IDENTITY_PATTERN.test(pageIdentity) ? 'cache-context' : 'unsupported';
}

function buildChecklistSteps(targets: readonly CacheInvalidationTarget[]): CacheInvalidationChecklistStep[] {
  const nativeControls = targets.filter((target) => target.kind === 'native-control').length;
  const links = targets.filter((target) => target.kind === 'link' && target.url).length;
  return [
    {
      description: 'Confirm the account, environment, role, site/domain, and affected artifact before any native NetSuite action.',
      evidence: 'Manual confirmation required',
      id: 'scope',
      label: 'Confirm scope',
      status: 'ready',
    },
    {
      description: 'Review visible cache-related labels and same-account links on the current page.',
      evidence: `${targets.length} visible cache target(s), ${links} same-account link(s)`,
      id: 'locate-target',
      label: 'Locate cache target',
      status: targets.length ? 'ready' : 'needs-target',
    },
    {
      description: 'Capture the current page URL, affected domain or site, and expected post-invalidation behavior.',
      evidence: 'Copy the checklist before using native NetSuite controls',
      id: 'before-state',
      label: 'Capture before state',
      status: 'ready',
    },
    {
      description: 'Use NetSuite native cache controls manually only after the target is confirmed. RaccoDeck does not select rows, click buttons, or submit the workflow.',
      evidence: nativeControls ? `${nativeControls} native cache control(s) visible` : 'No native cache control detected',
      id: 'native-action',
      label: 'Run native invalidation manually',
      status: 'manual-only',
    },
    {
      description: 'Reload or reopen the affected NetSuite page/site after native invalidation and compare with the captured expectation.',
      evidence: 'Manual verification required',
      id: 'verify',
      label: 'Verify after refresh',
      status: 'ready',
    },
    {
      description: 'Record the result, target URL, role, and any permission blocker. Disable this module or close the Workbench when done.',
      evidence: 'Manual note or copied checklist',
      id: 'record-result',
      label: 'Record result',
      status: 'ready',
    },
  ];
}

export function buildCacheInvalidationChecklistReport(
  root: ParentNode = document,
  url = location.href,
): CacheInvalidationChecklistReport {
  const evidence = collectCacheInvalidationTargetEvidence(root, url);
  const pageKind = detectCacheInvalidationPageKind(root, url, evidence.targets);
  const targets = pageKind === 'unsupported' ? [] : evidence.targets;
  const exportable = pageKind !== 'unsupported';
  return {
    candidateLimit: CACHE_INVALIDATION_CANDIDATE_LIMIT,
    capturedTargetCount: targets.length,
    currentPath: getPathname(url),
    exportable,
    isLikelyCachePage: exportable,
    nativeControlCount: targets.filter((target) => target.kind === 'native-control').length,
    origin: getOrigin(url),
    pageKind,
    scannedCandidateCount: evidence.scannedCandidateCount,
    steps: buildChecklistSteps(targets),
    targetLimit: CACHE_INVALIDATION_TARGET_LIMIT,
    targets,
    totalRelevantTargetCount: pageKind === 'unsupported' ? 0 : evidence.totalRelevantTargetCount,
    truncated: pageKind === 'unsupported' ? false : evidence.truncated,
    url: sanitizeCurrentUrl(url),
    valueLengthLimit: CACHE_INVALIDATION_VALUE_LENGTH_LIMIT,
    visibleLinkCount: targets.filter((target) => target.kind === 'link' && target.url).length,
  };
}

export function serializeCacheInvalidationChecklistToMarkdown(report: CacheInvalidationChecklistReport): string {
  return [
    '# Cache invalidation checklist',
    '',
    `Source URL: ${report.url}`,
    `Current path: ${report.currentPath}`,
    `Likely cache page: ${report.isLikelyCachePage ? 'yes' : 'no'}`,
    `Page kind: ${report.pageKind}`,
    `Visible cache targets: ${report.capturedTargetCount} captured / ${report.totalRelevantTargetCount} detected (limit ${report.targetLimit})`,
    `DOM candidates: ${report.scannedCandidateCount} scanned (limit ${report.candidateLimit})`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    `Native controls detected: ${report.nativeControlCount}`,
    '',
    '## Checklist',
    '',
    '| Status | Step | Evidence | Notes |',
    '| --- | --- | --- | --- |',
    ...report.steps.map((step) =>
      `| ${step.status} | ${escapeMarkdown(step.label)} | ${escapeMarkdown(step.evidence)} | ${escapeMarkdown(step.description)} |`,
    ),
    '',
    '## Visible Targets',
    '',
    '| Kind | Label | URL | Safety |',
    '| --- | --- | --- | --- |',
    ...report.targets.map((target) =>
      `| ${target.kind} | ${escapeMarkdown(target.label)} | ${escapeMarkdown(target.url ?? '')} | ${escapeMarkdown(target.safety)} |`,
    ),
    '',
    'Safety: this checklist is read-only. It does not select cache rows, click native NetSuite controls, submit invalidation jobs, or clear caches automatically.',
  ].join('\n');
}

function renderSummary(report: CacheInvalidationChecklistReport, ownerDocument: Document): HTMLElement {
  const list = ownerDocument.createElement('dl');
  list.style.display = 'grid';
  list.style.gap = '8px';
  list.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
  for (const [label, value] of [
    [t('cacheInvalidationChecklistCurrentPathLabel', 'Current path'), report.currentPath],
    [
      t('cacheInvalidationChecklistLikelyPageLabel', 'Likely cache page'),
      report.isLikelyCachePage ? t('cacheInvalidationChecklistYes', 'yes') : t('cacheInvalidationChecklistNo', 'no'),
    ],
    [t('cacheInvalidationChecklistVisibleTargetsLabel', 'Visible targets'), String(report.targets.length)],
  ] as const) {
    const item = ownerDocument.createElement('div');
    item.style.border = '1px solid #d8dee9';
    item.style.borderRadius = '6px';
    item.style.padding = '8px';
    const term = ownerDocument.createElement('dt');
    term.className = 'muted';
    term.textContent = String(label);
    const description = ownerDocument.createElement('dd');
    description.style.margin = '2px 0 0';
    description.textContent = String(value);
    item.append(term, description);
    list.append(item);
  }
  return list;
}

function renderStepsTable(report: CacheInvalidationChecklistReport, ownerDocument: Document): HTMLElement {
  const { table, body } = createDataTable(
    [
      t('cacheInvalidationChecklistStatusHeader', 'Status'),
      t('cacheInvalidationChecklistStepHeader', 'Step'),
      t('cacheInvalidationChecklistEvidenceHeader', 'Evidence'),
      t('cacheInvalidationChecklistNotesHeader', 'Notes'),
    ],
    { caption: t('cacheInvalidationChecklistStepsCaption', 'Cache invalidation checklist'), document: ownerDocument },
  );

  for (const step of report.steps) {
    const row = ownerDocument.createElement('tr');
    for (const value of [step.status, step.label, step.evidence, step.description]) {
      const cell = ownerDocument.createElement(value === step.label ? 'th' : 'td');
      if (value === step.label) cell.scope = 'row';
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }

  return table;
}

function renderTargetsTable(report: CacheInvalidationChecklistReport, ownerDocument: Document): HTMLElement {
  const { table, body } = createDataTable(
    [
      t('cacheInvalidationChecklistKindHeader', 'Kind'),
      t('cacheInvalidationChecklistLabelHeader', 'Label'),
      t('cacheInvalidationChecklistTargetHeader', 'Target'),
      t('cacheInvalidationChecklistSafetyHeader', 'Safety'),
    ],
    { caption: t('cacheInvalidationChecklistTargetsCaption', 'Visible cache-related targets'), document: ownerDocument },
  );

  for (const target of report.targets) {
    const row = ownerDocument.createElement('tr');
    const kind = ownerDocument.createElement('td');
    kind.textContent = target.kind;
    const label = ownerDocument.createElement('th');
    label.scope = 'row';
    label.textContent = target.label;
    const targetCell = ownerDocument.createElement('td');
    if (target.url) {
      const link = ownerDocument.createElement('a');
      link.href = target.url;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.textContent = target.url;
      targetCell.append(link);
    } else {
      targetCell.textContent = t('cacheInvalidationChecklistNoSafeUrl', 'No safe URL');
    }
    const safety = ownerDocument.createElement('td');
    safety.textContent = target.safety;
    row.append(kind, label, targetCell, safety);
    body.append(row);
  }

  if (!report.targets.length) {
    const row = ownerDocument.createElement('tr');
    const cell = ownerDocument.createElement('td');
    cell.colSpan = 4;
    cell.textContent = t('cacheInvalidationChecklistNoTargets', 'No visible cache-related labels or links detected.');
    row.append(cell);
    body.append(row);
  }

  return table;
}

export function renderCacheInvalidationChecklistPanel(
  container: HTMLElement,
  url = location.href,
  helpers?: FeaturePanelHelpers,
  rootNode: ParentNode = document,
): void {
  const ownerDocument = container.ownerDocument;
  const report = buildCacheInvalidationChecklistReport(rootNode, url);
  const json = JSON.stringify(report, null, 2);
  const markdown = serializeCacheInvalidationChecklistToMarkdown(report);
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  appendText(root, 'h3', t('featureCacheInvalidationChecklistName', 'Cache Invalidation Checklist'));
  appendText(
    root,
    'p',
    t(
      'cacheInvalidationChecklistSummary',
      'Builds a read-only checklist from visible cache-related labels and same-account links. It never selects rows, clicks native controls, or submits invalidation workflows.',
    ),
    'muted',
  );

  if (!report.exportable) {
    appendText(
      root,
      'p',
      t(
        'cacheInvalidationChecklistUnsupported',
        'This is not a supported NetSuite cache administration page. No checklist was exported.',
      ),
      'muted',
    );
    container.textContent = '';
    container.append(root);
    return;
  }

  if (report.truncated) {
    appendText(
      root,
      'p',
      `Visible evidence was truncated to ${report.targetLimit} targets from ${report.candidateLimit} scanned candidates and ${report.valueLengthLimit} characters per value.`,
      'muted',
    );
  }

  const status = createStatusRegion({
    initialText: `${t('cacheInvalidationChecklistStatusSummary', 'Visible cache targets')}: ${report.targets.length}`,
    document: ownerDocument,
  });

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendUiCopyButton(toolbar, t('cacheInvalidationChecklistCopyJson', 'Copy JSON'), () => json, { onCopied: () => {
    status.setText(t('cacheInvalidationChecklistJsonCopied', 'Cache checklist JSON copied.'));
    helpers?.setStatus({ text: t('cacheInvalidationChecklistJsonCopied', 'Cache checklist JSON copied.'), tone: 'success' });
  }});
  appendUiCopyButton(toolbar, t('cacheInvalidationChecklistCopyMarkdown', 'Copy Markdown'), () => markdown, { onCopied: () => {
    status.setText(t('cacheInvalidationChecklistMarkdownCopied', 'Cache checklist Markdown copied.'));
    helpers?.setStatus({ text: t('cacheInvalidationChecklistMarkdownCopied', 'Cache checklist Markdown copied.'), tone: 'success' });
  }});

  root.append(
    toolbar,
    status.element,
    renderSummary(report, ownerDocument),
    renderStepsTable(report, ownerDocument),
    renderTargetsTable(report, ownerDocument),
  );
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'cache-invalidation-checklist', context });
  },
  renderPanel(container, context, helpers) {
    renderCacheInvalidationChecklistPanel(
      container,
      context?.url || location.href,
      helpers,
      context.uiAdapter?.contentDocument ?? container.ownerDocument,
    );
  },
};

export default entry;
