import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { normalizeTextLimited as cleanText } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import type { FeatureContext, FeaturePanelHelpers } from '../../platform/contracts';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeUrlsInText as sanitizeString } from '../../core/netsuite/url-sanitization';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { formatNumber, getLocaleSnapshot, initializeLocale, subscribeToLocale, t, translate } from '../../ui/i18n';

export const JSON_FIELD_CANDIDATE_LIMIT = 1_000;
export const JSON_FIELD_CAPTURE_LIMIT = 100;
export const JSON_FIELD_TEXT_LIMIT = 100_000;
export const JSON_FIELD_TOTAL_TEXT_LIMIT = 500_000;
export const JSON_FIELD_PRETTY_TEXT_LIMIT = 200_000;
export const JSON_FIELD_NODE_LIMIT = 5_000;
export const JSON_FIELD_DEPTH_LIMIT = 30;
export const JSON_FIELD_LABEL_LIMIT = 300;
export const JSON_FIELD_ID_LIMIT = 200;
export const JSON_FIELD_COPY_TIMEOUT_MS = 2_500;

const CANDIDATE_SELECTOR = [
  'textarea',
  'input[type="text"]',
  'input:not([type])',
  'pre',
  'code',
  '.debuggingText',
].join(',');
const OWNED_SELECTOR = [
  '[data-nsp-json-field-inspector]',
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[data-nsp-injected]',
  '[data-nsp-shadow-surface]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_KEY_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface JsonFieldCandidateV2 {
  fieldId: string;
  label: string;
  path: string;
  prettyJson: string;
  redactedValues: number;
  rootType: 'array' | 'object';
  size: number;
  sourceSignature: string;
}

export interface JsonFieldInspectionReport {
  candidateElementsExamined: number;
  candidateElementsTotal: number;
  captured: number;
  hiddenOrOwnedExcluded: number;
  invalidExcluded: number;
  oversizedOrComplexExcluded: number;
  redactedValues: number;
  sensitiveCandidateExcluded: number;
  sourceCharactersCaptured: number;
  supportedPage: boolean;
  supportReason?: string;
  truncated: boolean;
  url: string;
}

export interface JsonFieldInspectionSnapshot {
  candidates: JsonFieldCandidateV2[];
  report: JsonFieldInspectionReport;
}

export interface JsonFieldInspectorTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

const candidateSources = new WeakMap<JsonFieldCandidateV2, HTMLElement>();
const panelDisposers = new WeakMap<HTMLElement, () => void>();
let panelSequence = 0;

function isBlockedJsonFieldInspectorDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (
    /^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) ||
    ownerDocument.querySelector('input[type="password"]')
  ) return true;
  const text = cleanText(
    ownerDocument.body?.innerText || ownerDocument.body?.textContent,
    40_000,
  ).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyJsonFieldInspectorTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): JsonFieldInspectorTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return {
      allowed: false,
      reason: 'JSON Field Inspector requires an HTTPS NetSuite application page.',
      url: safeUrl,
    };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return {
      allowed: false,
      reason: 'JSON Field Inspector target changed before inspection started.',
      url: safeUrl,
    };
  }
  if (isBlockedJsonFieldInspectorDocument(root)) {
    return {
      allowed: false,
      reason: 'JSON Field Inspector is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

function isVisibleJsonFieldCandidate(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (
      current.hidden ||
      current.getAttribute('aria-hidden') === 'true' ||
      current.matches(OWNED_SELECTOR)
    ) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.visibility === 'collapse'
    ) return false;
  }
  return true;
}

function sourceSignature(value: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return `${value.length}:${(hash >>> 0).toString(16)}`;
}

function getElementValue(element: HTMLElement): string {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
    return (element as HTMLTextAreaElement | HTMLInputElement).value;
  }
  return element.textContent ?? '';
}

function getFieldId(element: HTMLElement): string {
  return cleanText(
    element.getAttribute('data-field-name') ??
      element.getAttribute('name') ??
      element.id ??
      element.closest<HTMLElement>('[data-field-name]')?.getAttribute('data-field-name') ??
      'json-field',
    JSON_FIELD_ID_LIMIT,
  ).toLowerCase();
}

function getLabel(element: HTMLElement, fieldId: string): string {
  const ownerDocument = element.ownerDocument;
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label]');
  const explicit = wrapper?.getAttribute('data-nsps-label') ?? wrapper?.getAttribute('data-label');
  if (explicit) return cleanText(explicit, JSON_FIELD_LABEL_LIMIT);
  const labelledBy = element.getAttribute('aria-labelledby');
  const labelText = labelledBy
    ?.split(/\s+/)
    .slice(0, 20)
    .map((id) => ownerDocument.getElementById(id)?.textContent?.trim())
    .filter(Boolean)
    .join(' ');
  return cleanText(labelText || fieldId, JSON_FIELD_LABEL_LIMIT);
}

function inspectComplexity(value: JsonValue): boolean {
  const stack: Array<{ depth: number; value: JsonValue }> = [{ depth: 0, value }];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop()!;
    nodes += 1;
    if (nodes > JSON_FIELD_NODE_LIMIT || current.depth > JSON_FIELD_DEPTH_LIMIT) return false;
    if (!current.value || typeof current.value !== 'object') continue;
    const children = Array.isArray(current.value)
      ? current.value
      : Object.values(current.value);
    for (const child of children) stack.push({ depth: current.depth + 1, value: child });
  }
  return true;
}

function sanitizeJsonValue(
  value: JsonValue,
  key: string | undefined,
  stats: { redactedValues: number },
): JsonValue {
  if (key && SENSITIVE_KEY_PATTERN.test(key)) {
    stats.redactedValues += 1;
    return '[redacted]';
  }
  if (typeof value === 'string') return sanitizeString(value);
  if (Array.isArray(value)) {
    return value.map((child) => sanitizeJsonValue(child, undefined, stats));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        cleanText(childKey, JSON_FIELD_LABEL_LIMIT),
        sanitizeJsonValue(childValue, childKey, stats),
      ]),
    );
  }
  return value;
}

function tryParseObjectJson(value: string): JsonValue[] | { [key: string]: JsonValue } | undefined {
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > JSON_FIELD_TEXT_LIMIT ||
    !(
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    )
  ) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as JsonValue;
    if (!parsed || typeof parsed !== 'object' || !inspectComplexity(parsed)) return undefined;
    return parsed as JsonValue[] | { [key: string]: JsonValue };
  } catch {
    return undefined;
  }
}

function emptyReport(
  qualification: JsonFieldInspectorTargetQualification,
): JsonFieldInspectionReport {
  return {
    candidateElementsExamined: 0,
    candidateElementsTotal: 0,
    captured: 0,
    hiddenOrOwnedExcluded: 0,
    invalidExcluded: 0,
    oversizedOrComplexExcluded: 0,
    redactedValues: 0,
    sensitiveCandidateExcluded: 0,
    sourceCharactersCaptured: 0,
    supportedPage: false,
    supportReason: qualification.reason,
    truncated: false,
    url: qualification.url,
  };
}

export function collectJsonFieldInspection(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = location.href,
): JsonFieldInspectionSnapshot {
  const qualification = qualifyJsonFieldInspectorTarget(expectedUrl, root, liveUrl);
  if (!qualification.allowed) {
    return { candidates: [], report: emptyReport(qualification) };
  }
  // Extension UI is outside the inspection domain, including its counters and
  // safety budget. Mounting/removing a sibling tool must not stale this report
  // or consume the budget reserved for native NetSuite candidates.
  const elementsWithSentinel: HTMLElement[] = [];
  for (const element of root.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR)) {
    if (element.closest(OWNED_SELECTOR)) continue;
    elementsWithSentinel.push(element);
    if (elementsWithSentinel.length > JSON_FIELD_CANDIDATE_LIMIT) break;
  }
  const elements = elementsWithSentinel.slice(0, JSON_FIELD_CANDIDATE_LIMIT);
  const candidates: JsonFieldCandidateV2[] = [];
  let hiddenOrOwnedExcluded = 0;
  let invalidExcluded = 0;
  let oversizedOrComplexExcluded = 0;
  let redactedValues = 0;
  let sensitiveCandidateExcluded = 0;
  let sourceCharactersCaptured = 0;
  let truncated = elementsWithSentinel.length > elements.length;

  for (const element of elements) {
    if (candidates.length >= JSON_FIELD_CAPTURE_LIMIT) {
      truncated = true;
      break;
    }
    if (!isVisibleJsonFieldCandidate(element) || element.parentElement?.closest(CANDIDATE_SELECTOR)) {
      hiddenOrOwnedExcluded += 1;
      continue;
    }
    const fieldId = getFieldId(element);
    const label = getLabel(element, fieldId);
    if (SENSITIVE_KEY_PATTERN.test(`${fieldId} ${label}`)) {
      sensitiveCandidateExcluded += 1;
      continue;
    }
    const raw = getElementValue(element);
    const trimmed = raw.trim();
    if (trimmed.length > JSON_FIELD_TEXT_LIMIT) {
      oversizedOrComplexExcluded += 1;
      continue;
    }
    if (sourceCharactersCaptured + trimmed.length > JSON_FIELD_TOTAL_TEXT_LIMIT) {
      truncated = true;
      break;
    }
    const parsed = tryParseObjectJson(raw);
    if (!parsed) {
      if (/^[\[{]/.test(trimmed)) oversizedOrComplexExcluded += 1;
      else invalidExcluded += 1;
      continue;
    }
    const stats = { redactedValues: 0 };
    const sanitized = sanitizeJsonValue(parsed, undefined, stats);
    const prettyJson = JSON.stringify(sanitized, null, 2);
    if (prettyJson.length > JSON_FIELD_PRETTY_TEXT_LIMIT) {
      oversizedOrComplexExcluded += 1;
      continue;
    }
    const candidate: JsonFieldCandidateV2 = {
      fieldId,
      label,
      path: element.id
        ? `#${cleanText(element.id, JSON_FIELD_ID_LIMIT)}`
        : element.tagName.toLowerCase(),
      prettyJson,
      redactedValues: stats.redactedValues,
      rootType: Array.isArray(parsed) ? 'array' : 'object',
      size: trimmed.length,
      sourceSignature: sourceSignature(raw),
    };
    candidateSources.set(candidate, element);
    candidates.push(candidate);
    redactedValues += stats.redactedValues;
    sourceCharactersCaptured += trimmed.length;
  }

  candidates.sort((left, right) => left.fieldId.localeCompare(right.fieldId));
  return {
    candidates,
    report: {
      candidateElementsExamined: elements.length,
      candidateElementsTotal: elementsWithSentinel.length,
      captured: candidates.length,
      hiddenOrOwnedExcluded,
      invalidExcluded,
      oversizedOrComplexExcluded,
      redactedValues,
      sensitiveCandidateExcluded,
      sourceCharactersCaptured,
      supportedPage: true,
      truncated,
      url: qualification.url,
    },
  };
}

export function collectJsonFieldCandidatesV2(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = location.href,
): JsonFieldCandidateV2[] {
  return collectJsonFieldInspection(root, expectedUrl, liveUrl).candidates;
}

function isCandidateCurrent(candidate: JsonFieldCandidateV2): boolean {
  const source = candidateSources.get(candidate);
  return Boolean(
    source?.isConnected &&
    isVisibleJsonFieldCandidate(source) &&
    sourceSignature(getElementValue(source)) === candidate.sourceSignature,
  );
}

export function serializeJsonFieldInspection(
  snapshot: JsonFieldInspectionSnapshot,
): string {
  return JSON.stringify({
    capture: snapshot.report,
    fields: snapshot.candidates.map((candidate) => ({
      fieldId: candidate.fieldId,
      json: JSON.parse(candidate.prettyJson) as JsonValue,
      label: candidate.label,
      path: candidate.path,
      redactedValues: candidate.redactedValues,
      rootType: candidate.rootType,
      size: candidate.size,
    })),
  }, null, 2);
}

export async function writeJsonFieldClipboardText(
  value: string,
  ownerDocument: Document = document,
  signal?: AbortSignal,
): Promise<void> {
  if (value.length > JSON_FIELD_PRETTY_TEXT_LIMIT * JSON_FIELD_CAPTURE_LIMIT + JSON_FIELD_TEXT_LIMIT) {
    throw new Error('JSON clipboard limit exceeded.');
  }
  await copyTextToClipboard(value, ownerDocument, {
    allowFallback: false, signal, timeoutMs: JSON_FIELD_COPY_TIMEOUT_MS,
  });
}

function isSnapshotCurrent(snapshot: JsonFieldInspectionSnapshot, root: ParentNode, expectedUrl: string, liveUrl: string): boolean {
  if (!snapshot.candidates.every(isCandidateCurrent)) return false;
  // Recollect within the same bounds: checking only old candidates misses a
  // new JSON field or an invalid field that has since become valid JSON.
  const current = collectJsonFieldInspection(root, expectedUrl, liveUrl);
  if (current.candidates.length !== snapshot.candidates.length) return false;
  return current.candidates.every((candidate, index) => {
    const previous = snapshot.candidates[index];
    return candidateSources.get(candidate) === candidateSources.get(previous)
      && candidate.sourceSignature === previous.sourceSignature;
  }) && serializeJsonFieldInspection(current) === serializeJsonFieldInspection(snapshot);
}

export function renderJsonFieldInspectorPanelV2(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  panelDisposers.get(container)?.();
  if (context.scope?.signal.aborted) return;
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  let session: ReturnType<typeof createInspectionPanelSession> | undefined;
  let snapshot: JsonFieldInspectionSnapshot = { candidates: [], report: emptyReport({ allowed: false, url: '' }) };
  let selected: JsonFieldCandidateV2 | undefined;
  let state: 'ready' | 'refreshing' | 'copying' | 'copied' | 'copy-error' | 'stale-source' | 'stale-target' = 'ready';
  let copyKind: 'report' | 'pretty' = 'report';
  let copiedLength = 0;
  let sourceStale = false;
  let operation: 'none' | 'copying' | 'refreshing' = 'none';
  let refreshTimer: number | undefined;
  const listButtons = new Map<JsonFieldCandidateV2, HTMLButtonElement>();

  const root = ownerDocument.createElement('div');
  root.dataset.nspJsonFieldInspector = '1';
  root.dataset.nspInjected = 'json-field-inspector';
  root.className = 'nsp-inspection-panel nsp-rds-scope';
  const style = ownerDocument.createElement('style');
  style.textContent = inspectionPanelCss;
  const note = ownerDocument.createElement('p');
  note.className = 'nsp-inspection-panel__muted';
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'nsp-inspection-panel__toolbar';
  const refreshButton = createRedwoodButton(ownerDocument, { icon: 'refresh', label: '', variant: 'primary' });
  refreshButton.dataset.testid = 'json-field-refresh';
  const copyReportButton = createRedwoodButton(ownerDocument, { icon: 'copy', label: '' });
  copyReportButton.dataset.testid = 'json-field-copy-report';
  toolbar.append(refreshButton, copyReportButton);
  const status = createRedwoodStatus(ownerDocument);
  status.element.dataset.testid = 'json-field-status';
  const summary = ownerDocument.createElement('p');
  summary.className = 'nsp-inspection-panel__metrics';
  const list = ownerDocument.createElement('div');
  list.className = 'nsp-inspection-panel__list';
  const detail = ownerDocument.createElement('div');
  detail.className = 'nsp-inspection-panel__detail';
  detail.dataset.nspJsonFieldInspectorDetail = '1';
  const title = ownerDocument.createElement('h3');
  const meta = ownerDocument.createElement('p'); meta.className = 'nsp-inspection-panel__meta';
  const copyPrettyButton = createRedwoodButton(ownerDocument, { icon: 'copy', label: '' });
  const preview = ownerDocument.createElement('pre');
  preview.className = 'nsp-inspection-panel__preview'; preview.tabIndex = 0;
  const empty = ownerDocument.createElement('p');
  detail.append(title, meta, copyPrettyButton, preview, empty);
  root.append(style, note, toolbar, status.element, summary, list, detail);

  const busy = () => operation !== 'none';
  const renderStatus = (): string => {
    if (state === 'stale-target') return t('jsonFieldTargetChanged', 'Inspection target changed. Reopen the tool on the current page.');
    if (!snapshot.report.supportedPage) return t('jsonFieldUnsupported', 'JSON inspection is unavailable on this page or document structure.');
    if (state === 'stale-source') return t('jsonFieldSourceChanged', 'Visible JSON changed. Refresh the inspection before copying.');
    if (state === 'refreshing') return t('jsonFieldRefreshing', 'Refreshing...');
    if (state === 'copying') return t('jsonFieldCopying', 'Copying...');
    if (state === 'copy-error') return t('jsonFieldCopyError', 'Unable to copy JSON. Clipboard access failed or timed out.');
    if (state === 'copied') return translate('jsonFieldCopied', { params: { label: copyKind === 'report' ? t('jsonFieldReportLabel', 'Inspection JSON') : t('jsonFieldPrettyLabel', 'Pretty JSON'), count: formatNumber(copiedLength) } });
    return translate('jsonFieldReady', { params: { count: formatNumber(snapshot.report.captured), redacted: formatNumber(snapshot.report.redactedValues) } })
      + (snapshot.report.truncated ? ' · ' + t('jsonFieldTruncated', 'Capture truncated by safety limits.') : '');
  };
  const renderLocale = (): void => {
    if (session?.scope.signal.aborted) return;
    root.lang = getLocaleSnapshot().language;
    note.textContent = t('jsonFieldNote', 'Inspects visible JSON objects and arrays locally. It never replaces fields, fetches data, or modifies NetSuite.');
    summary.textContent = snapshot.report.supportedPage ? translate('jsonFieldSummary', { params: { count: formatNumber(snapshot.report.captured), examined: formatNumber(snapshot.report.candidateElementsExamined) } }) : t('jsonFieldUnsupported', 'JSON inspection is unavailable on this page or document structure.');
    setRedwoodButtonLabel(refreshButton, state === 'refreshing' ? t('jsonFieldRefreshing', 'Refreshing...') : t('jsonFieldRefresh', 'Refresh visible JSON'));
    setRedwoodButtonLabel(copyReportButton, state === 'copying' && copyKind === 'report' ? t('jsonFieldCopying', 'Copying...') : t('jsonFieldCopyReport', 'Copy inspection JSON'));
    setRedwoodButtonLabel(copyPrettyButton, state === 'copying' && copyKind === 'pretty' ? t('jsonFieldCopying', 'Copying...') : t('jsonFieldCopyPretty', 'Copy pretty JSON'));
    empty.textContent = t('jsonFieldEmpty', 'No valid visible JSON object or array was found in a textarea, text input, pre, code, or debugging block.');
    preview.setAttribute('aria-label', t('jsonFieldPreview', 'Formatted JSON preview'));
    if (selected) meta.textContent = translate('jsonFieldMetadata', { params: { type: selected.rootType === 'array' ? t('jsonFieldArray', 'Array') : t('jsonFieldObject', 'Object'), size: formatNumber(selected.size), redacted: formatNumber(selected.redactedValues) } }) + ' · ' + selected.path;
    const disabled = busy() || state === 'stale-target' || !snapshot.report.supportedPage;
    refreshButton.disabled = disabled;
    copyReportButton.disabled = disabled || sourceStale;
    copyPrettyButton.disabled = disabled || sourceStale || !selected;
    for (const [candidate, button] of listButtons) {
      button.disabled = disabled;
      button.setAttribute('aria-pressed', String(candidate === selected));
      button.setAttribute('aria-label', translate('jsonFieldSelect', { params: { field: candidate.label || candidate.fieldId } }));
    }
    for (const button of [refreshButton, copyReportButton, copyPrettyButton]) button.setAttribute('aria-busy', String(busy() && (button === refreshButton ? state === 'refreshing' : state === 'copying')));
    status.setTone(state === 'copy-error' ? 'danger' : state.startsWith('stale') ? 'warning' : 'neutral');
    status.setText(renderStatus(), { busy: busy() });
  };
  const invalidateSource = (): false => {
    sourceStale = true; state = 'stale-source'; renderLocale();
    helpers?.setStatus({ text: renderStatus(), tone: 'warning' });
    return false;
  };
  const sourceIsCurrent = (): boolean => {
    if (!snapshot.report.supportedPage || !session?.isCurrent() || sourceStale) return false;
    const target = session.target;
    return isSnapshotCurrent(snapshot, target.contentDocument, target.expectedUrl, target.liveUrl()) || invalidateSource();
  };
  const renderCandidate = (candidate: JsonFieldCandidateV2 | undefined): void => {
    selected = candidate;
    title.textContent = candidate ? `${candidate.label} (${candidate.fieldId})` : '';
    preview.textContent = candidate?.prettyJson ?? '';
    for (const node of [title, meta, copyPrettyButton, preview]) node.hidden = !candidate;
    empty.hidden = Boolean(candidate);
    if (candidate) copyPrettyButton.dataset.jsonFieldCopy = candidate.fieldId;
    else delete copyPrettyButton.dataset.jsonFieldCopy;
    renderLocale();
  };
  const renderSnapshot = (): void => {
    const previous = selected && candidateSources.get(selected);
    list.replaceChildren(); listButtons.clear();
    for (const candidate of snapshot.candidates) {
      const button = createRedwoodButton(ownerDocument, { label: `${candidate.label} (${candidate.fieldId})`, icon: 'braces', className: 'nsp-inspection-panel__candidate' });
      button.dataset.testid = 'json-field-select'; button.dataset.fieldId = candidate.fieldId;
      // Detached or superseded list controls cannot select an old snapshot.
      button.addEventListener('click', () => {
        if (button.parentElement === list && listButtons.get(candidate) === button
          && snapshot.candidates.includes(candidate) && !busy() && session?.isCurrent()
          && sourceIsCurrent()) renderCandidate(candidate);
      });
      listButtons.set(candidate, button); list.append(button);
    }
    renderCandidate(snapshot.candidates.find((candidate) => candidateSources.get(candidate) === previous) ?? snapshot.candidates[0]);
  };
  const runCopy = async (kind: 'report' | 'pretty'): Promise<void> => {
    if (busy() || !session?.isCurrent() || !sourceIsCurrent() || (kind === 'pretty' && !selected)) return;
    if (kind === 'pretty' && (!snapshot.candidates.includes(selected!) || !isCandidateCurrent(selected!))) {
      invalidateSource(); return;
    }
    copyKind = kind; operation = 'copying'; state = 'copying'; helpers?.setBusy(true); renderLocale();
    try {
      const text = kind === 'report' ? serializeJsonFieldInspection(snapshot) : selected!.prettyJson;
      await writeJsonFieldClipboardText(text, ownerDocument, session.signal);
      if (!session.isCurrent() || !sourceIsCurrent()) return;
      copiedLength = text.length; state = 'copied';
      helpers?.setStatus({ text: renderStatus(), tone: 'success' });
    } catch {
      if (!session.isCurrent()) return;
      if (!sourceIsCurrent()) return;
      state = 'copy-error'; helpers?.setStatus({ text: renderStatus(), tone: 'error' });
    } finally {
      operation = 'none';
      if (session.isCurrent()) { helpers?.setBusy(false); renderLocale(); }
    }
  };

  container.replaceChildren(root);
  session = createInspectionPanelSession(root, context, 'json-field-inspector', () => {
    operation = 'none'; state = 'stale-target'; helpers?.setBusy(false); renderLocale();
    helpers?.setStatus({ text: renderStatus(), tone: 'warning' });
  });
  panelDisposers.set(container, session.dispose);
  session.scope.add(() => {
    if (refreshTimer !== undefined) ownerWindow.clearTimeout(refreshTimer);
    refreshTimer = undefined;
    if (panelDisposers.get(container) === session?.dispose) panelDisposers.delete(container);
  });
  session.scope.listen(refreshButton, 'click', () => {
    if (busy() || refreshTimer !== undefined || !snapshot.report.supportedPage || !session?.isCurrent()) return;
    operation = 'refreshing'; state = 'refreshing'; helpers?.setBusy(true); renderLocale();
    refreshTimer = ownerWindow.setTimeout(() => {
      refreshTimer = undefined;
      if (!session?.isCurrent()) return;
      const target = session.target;
      snapshot = collectJsonFieldInspection(target.contentDocument, target.expectedUrl, target.liveUrl());
      if (!session.isCurrent()) return;
      sourceStale = false; operation = 'none'; state = 'ready'; helpers?.setBusy(false); renderSnapshot();
      helpers?.setStatus({ text: renderStatus(), tone: snapshot.report.supportedPage && !snapshot.report.truncated ? 'neutral' : 'warning' });
    }, 0);
  });
  session.scope.listen(copyReportButton, 'click', () => { void runCopy('report'); });
  session.scope.listen(copyPrettyButton, 'click', () => { void runCopy('pretty'); });
  session.scope.add(subscribeToLocale(renderLocale));
  const markSourceChange = (): void => {
    if (!sourceStale && snapshot.report.supportedPage && session?.isCurrent()) invalidateSource();
  };
  const onInput = (event: Event): void => {
    const element = event.target as Element | null;
    if (element?.nodeType === 1 && !element.closest(OWNED_SELECTOR) && element.matches(CANDIDATE_SELECTOR)) markSourceChange();
  };
  session.scope.listen(session.target.contentDocument, 'input', onInput, true);
  session.scope.listen(session.target.contentDocument, 'change', onInput, true);
  const containsNativeCandidate = (element: Element): boolean => {
    if (element.closest(OWNED_SELECTOR)) return false;
    if (element.matches(CANDIDATE_SELECTOR)) return true;
    for (const candidate of element.querySelectorAll(CANDIDATE_SELECTOR)) {
      if (!candidate.closest(OWNED_SELECTOR)) return true;
    }
    return false;
  };
  session.scope.add(subscribeDomMutations(`json-field-inspector:sources:${++panelSequence}`, (records) => {
    if (sourceStale) return;
    if (records.some((record) => {
      const element = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      if (element?.closest(OWNED_SELECTOR)) return false;
      if (element?.closest(CANDIDATE_SELECTOR)) return true;
      if (record.type === 'attributes' && element && containsNativeCandidate(element)) return true;
      return [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === 1
        && containsNativeCandidate(node as Element));
    })) markSourceChange();
  }, session.target.contentDocument, {
    characterData: true, attributeFilter: ['id', 'name', 'value', 'hidden', 'style', 'class', 'aria-hidden', 'data-field-name', 'data-label', 'data-nsps-label'],
  }));
  if (session.isCurrent()) {
    const target = session.target;
    snapshot = collectJsonFieldInspection(target.contentDocument, target.expectedUrl, target.liveUrl());
    renderSnapshot();
    helpers?.setStatus({ text: renderStatus(), tone: snapshot.report.supportedPage && !snapshot.report.truncated ? 'neutral' : 'warning' });
    void initializeLocale().then(() => { if (!session?.scope.signal.aborted) renderLocale(); }).catch(() => undefined);
  }
}
