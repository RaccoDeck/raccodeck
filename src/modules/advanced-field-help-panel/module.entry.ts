import { LifecycleScope, type FeatureContext, type FeatureEntry } from '../../platform/contracts';
import { type NetSuiteFieldKind, type NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { detectNetSuiteBusinessRoute } from '../../core/netsuite/detector';
import { resolveNativeControlPage, watchNativeControlPage } from '../../core/netsuite/native-control-page';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { escapeFormulaSafeCsv } from '../../core/utils/text';
import { appendDecorativeIcon } from '../../core/icons/dom-icon';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { advancedFieldHelpCss } from './styles';
import { createFieldHelpTabbedLayout } from './tabbed-layout';
import { parseSystemNoteRows } from '../system-notes-live-filter/module.entry';
import { classifyCustomField, getCustomFieldFallbackLink, getCustomFieldDiscoveryUrl, getCustomFieldMetadataUrl, normalizeCustomFieldDefinitionUrl, resolveCustomFieldDefinitionFromList, resolveNativeCustomFieldDefinition } from '../../core/netsuite/custom-field-links';
import {
  createCustomFieldRelations,
  createUnavailableCustomFieldRelations,
  markCustomFieldMetadataUnavailable,
  mergeCustomFieldRelations,
  readCustomFieldMetadata,
  readCustomFieldSelectedValues,
  type CustomFieldRelations,
} from '../../core/netsuite/custom-field-metadata';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { bindShadowTheme } from '../../core/ui-kit/shadow-theme';
import { runPageBridgeCommand, runReadOnlySuiteQl, type BridgeResult } from '../../core/page-bridge/page-bridge';
import {
  runRecordWriteOperation,
  type FieldHelpWriteOperation,
  type FieldHelpWriteResult,
} from '../../core/page-bridge/page-write-runner';
import { sha256Hex16, sha256JsonAuditHash as sha256AuditHash } from '../../core/security/hash';
import { fieldHelpPayloadHash, registerFieldHelpLease, urlsMatch, type FieldHelpLeaseOwner, type FieldHelpScopedMutation, type FieldHelpScopedWriteOperation } from '../../core/write/field-help-lease';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditFinalStatusV2,
} from '../../core/storage/write-power-mode';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { createRedwoodBadge, createRedwoodButton, createRedwoodField, redwoodPrimitiveCss, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { claimOverlay, OVERLAY_LAYER, type OverlayLease } from '../../core/ui-kit/overlay-layer-manager';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { getFeatureToggles } from '../../core/storage/feature-toggles';
import { getLocaleSnapshot, initializeLocale, subscribeToLocale, t, translate, translatePlural } from '../../ui/i18n';

const FIELD_HELP_CARD_ATTR = 'data-nsp-advanced-field-help-card';
const FIELD_HELP_NATIVE_BLOCK_ATTR = 'data-nsp-advanced-field-help-native-block';
const FIELD_HELP_NATIVE_CONTAINER_ATTR = 'data-nsp-advanced-field-help-native-container';
const FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR = 'data-nsp-advanced-field-help-original-style';
const FIELD_HELP_NATIVE_REBUILT_ATTR = 'data-nsp-advanced-field-help-rebuilt';
const FIELD_HELP_NATIVE_SIZE_INITIALIZED_ATTR = 'data-nsp-advanced-field-help-size-initialized';
const FIELD_HELP_FRAME_PARENT_FALLBACK_DELAY_MS = 700;
const FIELD_HELP_POPUP_WIDTH = '760px';
const FIELD_HELP_POPUP_MIN_WIDTH = '620px';
const FIELD_HELP_POPUP_MIN_HEIGHT = '520px';
const FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN = 48;
const FIELD_HELP_NATIVE_TITLE_BAR_FALLBACK_HEIGHT = 36;
const FIELD_HELP_MAX_FIELDS = 500;
const FIELD_HELP_MAX_OPTIONS = 500;
const FIELD_HELP_MAX_OPTION_TEXT_LENGTH = 2_000;
const FIELD_HELP_MAX_VALUE_LENGTH = 100_000;
const FIELD_HELP_RELATION_FETCH_TIMEOUT_MS = 12_000;
const FIELD_HELP_RELATION_MAX_BYTES = 1_000_000;
const FIELD_HELP_VIEW_OPTIONS_FETCH_TIMEOUT_MS = 12_000;
const FIELD_HELP_VIEW_OPTIONS_MAX_BYTES = 5_000_000;
const FIELD_HELP_VIEW_OPTIONS_CACHE_LIMIT = 50;
const FIELD_HELP_COPY_TIMEOUT_MS = 2_500;
const FIELD_HELP_PASTE_TIMEOUT_MS = 2_500;
const fieldHelpStatusMessages = new WeakMap<HTMLElement, () => string>();
const fieldHelpViewOptionsCache = new Map<string, FieldHelpOption[]>();
const floatingFieldHelpOwners = new Map<Document, { dispose(): void }>();

function fieldHelpText<T extends HTMLElement>(node: T, key: string, fallback: string): T {
  node.dataset.nspAfhI18n = key;
  node.dataset.nspAfhFallback = fallback;
  if (node.dataset.nspComponent === 'button') {
    setRedwoodButtonLabel(node as unknown as HTMLButtonElement, t(key, fallback));
    node.title = t(key, fallback);
  } else node.textContent = t(key, fallback);
  return node;
}

function refreshFieldHelpText(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-nsp-afh-i18n]').forEach((node) => {
    const label = t(node.dataset.nspAfhI18n!, node.dataset.nspAfhFallback!);
    if (node.dataset.nspComponent === 'button') {
      setRedwoodButtonLabel(node as HTMLButtonElement, node.getAttribute('aria-busy') === 'true'
        ? t(node.dataset.nspAfhBusyI18n || 'advancedFieldHelpCopying', node.dataset.nspAfhBusyFallback || 'Copying…') : label);
      node.title = label;
    } else node.textContent = label;
  });
}

let detachClickListener: (() => void) | undefined;
const fieldHelpFrameFirstSeenAt = new WeakMap<HTMLIFrameElement, number>();
const fieldHelpPopupFirstSeenAt = new WeakMap<HTMLElement, number>();
const titleBarClickBlockers = new WeakMap<HTMLElement, (event: MouseEvent) => void>();
const titleBarObservers = new WeakMap<HTMLElement, MutationObserver>();
const nativeFieldHelpLayoutObservers = new WeakMap<HTMLElement, {
  interval?: number;
  mutation: MutationObserver;
  ownerWindow: Window;
  resize?: ResizeObserver;
}>();
const nativeFieldHelpOriginalContent = new WeakMap<HTMLElement, Node[]>();
const nativeFieldHelpReplacementContent = new WeakMap<HTMLElement, HTMLElement>();
interface NativeFieldHelpActionBaseline {
  control: HTMLElement;
  parent: Node;
  nextSibling: Node | null;
  shell: HTMLElement;
  originalClass: string | null;
  injectedClass: string | null;
  alreadyHadClass: boolean;
}
const nativeFieldHelpActionBaselines = new WeakMap<HTMLElement, NativeFieldHelpActionBaseline[]>();
const activeFieldHelpControllers = new Set<AbortController>();
const activeFieldHelpAnimationFrames = new Map<Window, Set<number>>();
const activeFieldHelpTimeouts = new Map<Window, Set<number>>();
const nativeFieldHelpStyleBridges = new WeakMap<Document, NativeStyleBridge>();
let fieldHelpWriteInFlight: AbortController | undefined;
let fieldHelpPopupSequence = 0;
interface PendingNativeHelpEnhancement {
  context: FeatureContext;
  expiresAt: number;
  field: NetSuiteFieldReference;
  helpMarker: HTMLElement;
  isCurrent(): boolean;
}
let pendingNativeHelpEnhancement: PendingNativeHelpEnhancement | undefined;

export interface AdvancedFieldHelpRow {
  fieldId: string;
  fieldKind: NetSuiteFieldKind;
  hasNativeHelp: boolean;
  label: string;
  recordHint?: string;
  source: 'custom' | 'native';
}

interface FieldHelpOption {
  text: string;
  value: string;
}

interface FieldHelpRuntimeSnapshot {
  canSetDisabled?: boolean;
  canSetMandatory?: boolean;
  canSetValue?: boolean;
  clientScripts?: Array<{ id: string; name: string; status?: string; version?: string; events?: string[] }>;
  disabled?: boolean;
  fieldId: string;
  lineIndex?: number;
  options: FieldHelpOption[];
  recordId?: string;
  recordType?: string;
  required?: boolean;
  sublistId?: string;
  text: string;
  value: string;
}

export interface AdvancedFieldHelpTargetQualification {
  allowed: boolean;
  reason?: string;
  url?: string;
}

function normalizeFieldHelpTargetUrl(url: URL): string {
  const normalized = new URL(url.href);
  normalized.hash = '';
  normalized.searchParams.delete('whence');
  return normalized.href;
}

function isAdvancedFieldHelpUnavailableDocument(root: ParentNode): boolean {
  const doc = root instanceof Document ? root : root.ownerDocument ?? document;
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim()) || doc.querySelector('input[type="password"]')) {
    return true;
  }
  const text = normalizeHelpText(doc.body?.innerText || doc.body?.textContent || '')
    .slice(0, 40_000)
    .toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyAdvancedFieldHelpTarget(
  currentUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): AdvancedFieldHelpTargetQualification {
  const safeUrl = resolveSameOriginNetSuiteHttpsUrl(currentUrl, currentUrl);
  const isAppUrl = safeUrl && /^\/app\//i.test(safeUrl.pathname) && /\.nl$/i.test(safeUrl.pathname);
  const isNextUrl = safeUrl && /^\/next\//i.test(safeUrl.pathname);
  if (!safeUrl || (!isAppUrl && !isNextUrl)) {
    return { allowed: false, reason: 'Advanced Field Help requires an HTTPS NetSuite application page.' };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, currentUrl);
  if (!liveTarget || normalizeFieldHelpTargetUrl(liveTarget) !== normalizeFieldHelpTargetUrl(safeUrl)) {
    return { allowed: false, reason: 'Advanced Field Help target changed before the operation started.' };
  }
  if (isAdvancedFieldHelpUnavailableDocument(root)) {
    return { allowed: false, reason: 'Advanced Field Help is unavailable on login, Notice, permission, error, or expired-session pages.' };
  }
  return { allowed: true, url: safeUrl.href };
}

function isCurrentAdvancedFieldHelpTarget(expectedUrl: string, root: ParentNode = document): boolean {
  return qualifyAdvancedFieldHelpTarget(expectedUrl, root).allowed;
}

function createFieldHelpController(): AbortController {
  const controller = new AbortController();
  activeFieldHelpControllers.add(controller);
  controller.signal.addEventListener('abort', () => activeFieldHelpControllers.delete(controller), { once: true });
  return controller;
}

export interface DiffToken {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export function computeWordDiff(oldStr: string, newStr: string): DiffToken[] {
  if (!oldStr && !newStr) return [];
  if (oldStr === newStr) return [{ type: 'same', text: oldStr }];
  if (!oldStr) return [{ type: 'added', text: newStr }];
  if (!newStr) return [{ type: 'removed', text: oldStr }];

  const tokenize = (s: string) => s.match(/\s+|\S+/g) || [];
  const oldTokens = tokenize(oldStr);
  const newTokens = tokenize(newStr);

  const n = oldTokens.length;
  const m = newTokens.length;

  if (n * m > 20000) {
    return [
      { type: 'removed', text: oldStr },
      { type: 'added', text: newStr },
    ];
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      if (oldTokens[i] === newTokens[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const reversed: DiffToken[] = [];
  let i = n;
  let j = m;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldTokens[i - 1] === newTokens[j - 1]) {
      reversed.push({ type: 'same', text: oldTokens[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      reversed.push({ type: 'added', text: newTokens[j - 1] });
      j--;
    } else if (i > 0 && (j === 0 || dp[i][j - 1] < dp[i - 1][j])) {
      reversed.push({ type: 'removed', text: oldTokens[i - 1] });
      i--;
    }
  }

  reversed.reverse();
  const result: DiffToken[] = [];
  for (const token of reversed) {
    if (result.length > 0 && result[result.length - 1].type === token.type) {
      result[result.length - 1].text += token.text;
    } else {
      result.push({ ...token });
    }
  }
  return result;
}

export function buildAuditRowsCsv(
  rows: Array<{ date: string; user: string; context?: string; type?: string; role?: string; oldValue: string; newValue: string }>,
): string {
  const escapeCsv = (val: string) => {
    const cell = escapeFormulaSafeCsv(val ?? '');
    return cell.startsWith('"') ? cell : `"${cell}"`;
  };
  const header = ['Date', 'User', 'Context', 'Type', 'Old Value', 'New Value'].map(escapeCsv).join(',');
  const lines = rows.map((r) => [r.date, r.user, r.context ?? r.role ?? '', r.type ?? '', r.oldValue, r.newValue].map(escapeCsv).join(','));
  return '\uFEFF' + [header, ...lines].join('\r\n');
}

export function exportAuditRowsToCsv(
  rows: Array<{ date: string; user: string; context?: string; type?: string; role?: string; oldValue: string; newValue: string }>,
  fieldId: string = 'field',
  recordId: string = '',
  ownerDocument: Document = document,
): string {
  const csvContent = buildAuditRowsCsv(rows);
  try {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = ownerDocument.createElement('a');
    link.href = url;
    link.download = `audit-${fieldId}-${recordId || 'field'}.csv`;
    ownerDocument.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // In headless or test environments where URL.createObjectURL is unavailable
  }
  return csvContent;
}

export function formatJsValue(val: string): string {
  if (!val) return "''";
  const trimmed = val.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  if (/^(true|false|t|f)$/i.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    return lower === 't' || lower === 'true' ? 'true' : 'false';
  }
  return JSON.stringify(val);
}

function releaseFieldHelpController(controller: AbortController): void {
  activeFieldHelpControllers.delete(controller);
}

function releaseFieldHelpHandle(handles: Map<Window, Set<number>>, ownerWindow: Window, id: number): void {
  const ownerHandles = handles.get(ownerWindow);
  ownerHandles?.delete(id);
  if (!ownerHandles?.size) handles.delete(ownerWindow);
}

function scheduleFieldHelpTimeout(callback: () => void, delay: number, ownerWindow = window): number {
  const id = ownerWindow.setTimeout(() => {
    releaseFieldHelpHandle(activeFieldHelpTimeouts, ownerWindow, id);
    callback();
  }, delay);
  const ownerHandles = activeFieldHelpTimeouts.get(ownerWindow) ?? new Set<number>();
  ownerHandles.add(id);
  activeFieldHelpTimeouts.set(ownerWindow, ownerHandles);
  return id;
}

function scheduleFieldHelpAnimationFrame(callback: FrameRequestCallback, ownerWindow = window): number {
  const id = ownerWindow.requestAnimationFrame((timestamp) => {
    releaseFieldHelpHandle(activeFieldHelpAnimationFrames, ownerWindow, id);
    callback(timestamp);
  });
  const ownerHandles = activeFieldHelpAnimationFrames.get(ownerWindow) ?? new Set<number>();
  ownerHandles.add(id);
  activeFieldHelpAnimationFrames.set(ownerWindow, ownerHandles);
  return id;
}

function cancelAdvancedFieldHelpAsyncWork(): void {
  for (const controller of activeFieldHelpControllers) controller.abort();
  activeFieldHelpControllers.clear();
  for (const [ownerWindow, ids] of activeFieldHelpTimeouts) for (const id of ids) ownerWindow.clearTimeout(id);
  activeFieldHelpTimeouts.clear();
  for (const [ownerWindow, ids] of activeFieldHelpAnimationFrames) for (const id of ids) ownerWindow.cancelAnimationFrame(id);
  activeFieldHelpAnimationFrames.clear();
}

interface LiveFieldSetResult {
  capabilityPath: 'nlapi' | 'currentRecord' | 'dom-assisted';
  text: string;
  value: string;
}

interface LiveFieldFlagResult {
  capabilityPath: 'nlapi';
  disabled?: boolean;
  required?: boolean;
}

interface NativeFieldHelpContent {
  customizeAction?: HTMLElement;
  fieldIdText?: string;
  helpText: string;
  title: string;
}

function parseNlFieldHelpArgs(onclick: string): string[] {
  return Array.from(onclick.matchAll(/'([^']*)'|"([^"]*)"/g)).map((match) => match[1] ?? match[2] ?? '');
}

function getFieldSource(fieldId: string): 'custom' | 'native' {
  return classifyCustomField(fieldId) || /^cust[a-z0-9]*_/i.test(fieldId) ? 'custom' : 'native';
}

function inferCustomFieldCategory(fieldId: string): string {
  const labels: Record<string, [string, string]> = {
    body: ['advancedFieldHelpCategoryBody', 'Transaction body field'],
    column: ['advancedFieldHelpCategoryColumn', 'Transaction column field'],
    entity: ['advancedFieldHelpCategoryEntity', 'Entity field'],
    item: ['advancedFieldHelpCategoryItem', 'Item field'],
    'item-number': ['advancedFieldHelpCategoryItemNumber', 'Item number field'],
    record: ['advancedFieldHelpCategoryRecord', 'Custom record field'],
    crm: ['advancedFieldHelpCategoryCrm', 'CRM field'],
    page: ['advancedFieldHelpCategoryPage', 'Suitelet/page field'],
  };
  const label = labels[classifyCustomField(fieldId) ?? ''];
  return label ? t(...label) : t('advancedFieldHelpCustomField', 'Custom field');
}

export function parseCustomFieldRelations(
  definitionHtml: string,
  metadataXml: string | undefined,
  fieldId: string,
  currentUrl = location.href,
): CustomFieldRelations {
  const resolution = resolveCustomFieldDefinitionFromList(definitionHtml, fieldId, currentUrl);
  const relation = createCustomFieldRelations(resolution);
  return metadataXml ? readCustomFieldMetadata(relation, metadataXml, fieldId, currentUrl) : relation;
}

function clearFieldHelpTimeout(id: number | undefined, ownerWindow: Window = window): void {
  if (id === undefined) return;
  ownerWindow.clearTimeout(id);
  releaseFieldHelpHandle(activeFieldHelpTimeouts, ownerWindow, id);
}

async function readBoundedFieldHelpResponse(
  response: Response,
  requestedUrl: URL,
  expectedType: 'html' | 'xml',
  currentUrl: string,
  signal?: AbortSignal,
  maxBytes = FIELD_HELP_RELATION_MAX_BYTES,
  allowRedirect = false,
): Promise<string | undefined> {
  if (signal?.aborted || !response.ok || (!allowRedirect && response.redirected) || !isCurrentAdvancedFieldHelpTarget(currentUrl)) return undefined;
  const responseUrl = resolveSameOriginNetSuiteHttpsUrl(response.url || requestedUrl.href, currentUrl);
  if (!responseUrl) return undefined;
  if (!allowRedirect && normalizeFieldHelpTargetUrl(responseUrl) !== normalizeFieldHelpTargetUrl(requestedUrl)) return undefined;
  const contentLength = Number(response.headers?.get?.('content-length') ?? '0');
  if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > maxBytes) return undefined;
  const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
  if (expectedType === 'html' ? !/^text\/html(?:;|$)/.test(contentType) : !/^(?:text|application)\/xml(?:;|$)/.test(contentType)) {
    return undefined;
  }
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = ''; let bytes = 0;
  let abortRead: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    abortRead = () => { void reader.cancel().catch(() => undefined); reject(new DOMException('Read cancelled.', 'AbortError')); };
    signal?.addEventListener('abort', abortRead, { once: true });
  });
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), aborted]);
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) { void reader.cancel().catch(() => undefined); return undefined; }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    if (abortRead) signal?.removeEventListener('abort', abortRead);
    reader.releaseLock();
  }
  if (signal?.aborted) return undefined;
  if (!isCurrentAdvancedFieldHelpTarget(currentUrl)) return undefined;
  const parsed = new DOMParser().parseFromString(text, expectedType === 'html' ? 'text/html' : 'text/xml');
  if (
    /^(?:notice|netsuite login)$/i.test(parsed.title.trim()) ||
    parsed.querySelector('input[type="password"]') ||
    /permission violation|you do not have permission|unexpected error|your session has timed out/i.test(
      (parsed.body?.textContent || parsed.documentElement.textContent || '').slice(0, 40_000),
    )
  ) {
    return undefined;
  }
  return text;
}

export async function loadCustomFieldRelations(
  fieldId: string,
  currentUrl = location.href,
  signal?: AbortSignal,
  nativeDefinitionUrl?: string,
  nativeDefinitionLabel = '',
  contentUrl = currentUrl,
  isContentCurrent: () => boolean = () => true,
  fieldRoot?: Element,
): Promise<CustomFieldRelations | undefined> {
  const target = qualifyAdvancedFieldHelpTarget(currentUrl);
  if (signal?.aborted || !isContentCurrent() || !target.allowed || !target.url || !classifyCustomField(fieldId)) return undefined;
  if (!resolveSameOriginNetSuiteHttpsUrl(contentUrl, target.url)) return undefined;
  const listUrl = getCustomFieldDiscoveryUrl(fieldId, contentUrl);
  const directMetadata = nativeDefinitionUrl && getCustomFieldMetadataUrl(nativeDefinitionUrl, fieldId, target.url);
  nativeDefinitionUrl = nativeDefinitionUrl && normalizeCustomFieldDefinitionUrl(nativeDefinitionUrl, fieldId, target.url);
  if (!listUrl && !directMetadata) return undefined;
  const requestController = createFieldHelpController();
  const abortFromParent = (): void => requestController.abort();
  signal?.addEventListener('abort', abortFromParent, { once: true });
  if (signal?.aborted) requestController.abort();
  let timedOut = false;
  const timeoutId = scheduleFieldHelpTimeout(() => { timedOut = true; requestController.abort(); }, FIELD_HELP_RELATION_FETCH_TIMEOUT_MS);
  let relation = createUnavailableCustomFieldRelations();
  const withSelectedValues = (candidate: CustomFieldRelations): CustomFieldRelations => (
    fieldRoot?.isConnected && isContentCurrent()
      ? readCustomFieldSelectedValues(candidate, fieldId, fieldRoot, contentUrl)
      : candidate
  );
  try {
    if (directMetadata) {
      relation = createCustomFieldRelations({ status: 'resolved', definition: {
        href: nativeDefinitionUrl!, label: nativeDefinitionLabel.replace(/\s+/g, ' ').trim().slice(0, 500),
      } }, 'native-field-link');
    } else {
      const definitionResponse = await fetch(listUrl!, {
        credentials: 'same-origin', redirect: 'error', signal: requestController.signal,
      });
      const definitionHtml = await readBoundedFieldHelpResponse(definitionResponse, new URL(listUrl!), 'html', target.url, requestController.signal);
      if (signal?.aborted || (requestController.signal.aborted && !timedOut) || !isCurrentAdvancedFieldHelpTarget(target.url) || !isContentCurrent()) return undefined;
      if (definitionHtml === undefined || requestController.signal.aborted) return withSelectedValues(relation);
      relation = createCustomFieldRelations(resolveCustomFieldDefinitionFromList(definitionHtml, fieldId, contentUrl, listUrl));
    }
    const metadataHref = directMetadata || (relation.customField && getCustomFieldMetadataUrl(relation.customField.href, fieldId, target.url));
    if (!metadataHref || requestController.signal.aborted) return withSelectedValues(relation);
    relation = markCustomFieldMetadataUnavailable(relation);
    const metadataResponse = await fetch(metadataHref, {
      credentials: 'same-origin', redirect: 'error', signal: requestController.signal,
    });
    const metadataXml = await readBoundedFieldHelpResponse(metadataResponse, new URL(metadataHref), 'xml', target.url, requestController.signal);
    if (signal?.aborted || (requestController.signal.aborted && !timedOut) || !isCurrentAdvancedFieldHelpTarget(target.url) || !isContentCurrent()) return undefined;
    if (metadataXml) {
      return withSelectedValues(readCustomFieldMetadata(relation, metadataXml, fieldId, target.url));
    }
    return withSelectedValues(relation);
  } catch {
    return signal?.aborted || (requestController.signal.aborted && !timedOut) || !isCurrentAdvancedFieldHelpTarget(target.url) || !isContentCurrent()
      ? undefined : withSelectedValues(relation);
  } finally {
    clearFieldHelpTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromParent);
    releaseFieldHelpController(requestController);
  }
}

function isDropdownChromeText(value: string): boolean {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return /^More Options\b/i.test(normalized) || /\binitializeDropdowns\b|\bExtensibleField\b|\bdropdown/i.test(normalized);
}

function readCleanVisibleText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    [
      'script',
      'style',
      'svg',
      'title',
      '.ddarrowSpan',
      '.dropdownArrow',
      '.uir-field-widget',
      '[aria-hidden="true"]',
    ].join(','),
  ).forEach((node) => node.remove());
  return clone.textContent?.trim().replace(/\s+/g, ' ') ?? '';
}

function getFieldDeclaredType(field: NetSuiteFieldReference, helpMarker?: HTMLElement): string {
  const wrapper = helpMarker
    ? getFieldWrapper(field, helpMarker)
    : field.valueElement?.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td');
  return (
    wrapper?.getAttribute('data-field-type') ??
    wrapper?.getAttribute('data-fieldtype') ??
    field.valueElement?.getAttribute('data-fieldtype') ??
    ''
  ).toLowerCase();
}

function readFieldWrapperDisplayText(field: NetSuiteFieldReference, helpMarker?: HTMLElement): string {
  const wrapper = helpMarker
    ? getFieldWrapper(field, helpMarker)
    : field.valueElement?.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td');
  if (!wrapper) return '';

  const clone = wrapper.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    [
      'script',
      'style',
      'svg',
      'title',
      'button',
      '[role="button"]',
      '[data-help-field]',
      '[data-field-help]',
      'a.uir-field-help',
      'input',
      'select',
      'textarea',
      '.ddarrowSpan',
      '.dropdownArrow',
      '.uir-field-widget',
      '[aria-hidden="true"]',
      '[data-nsps-type="field_label"]',
      '.uir-label',
      `[id="${cssEscape(field.id)}_fs_lbl"]`,
      `[id="${cssEscape(field.id)}_fs_lbl_uir_label"]`,
      `[id="${cssEscape(field.id)}_lbl"]`,
      `[id="${cssEscape(field.id)}_lbl_uir_label"]`,
    ].join(','),
  ).forEach((node) => node.remove());

  let text = clone.textContent?.trim().replace(/\s+/g, ' ') ?? '';
  const label = field.label.trim().replace(/\s+/g, ' ');
  if (label && text.toLowerCase().startsWith(label.toLowerCase())) {
    text = text.slice(label.length).trim();
  }
  return isDropdownChromeText(text) ? '' : text;
}

function findDropdownDisplayInput(ownerDocument: Document, fieldId: string, scope?: HTMLElement): HTMLInputElement | undefined {
  const escaped = cssEscape(fieldId);
  return scope?.querySelector<HTMLInputElement>(
    'input.dropdownInput, input[role="combobox"], input[name^="inpt_"], input[id^="inpt_"]',
  ) ?? ownerDocument.querySelector<HTMLInputElement>(
    `input[name="inpt_${escaped}"], input[id^="inpt_${escaped}"], #${escaped}_fs input[role="combobox"]`,
  ) ?? undefined;
}

function readFieldText(field: NetSuiteFieldReference, helpMarker?: HTMLElement): string {
  const element = field.valueElement;
  if (element instanceof HTMLSelectElement) {
    return Array.from(element.selectedOptions).map((option) => option.textContent?.trim() ?? '').filter(Boolean).join(', ');
  }
  if (element instanceof HTMLInputElement && element.type === 'checkbox') {
    return element.checked ? 'checked' : 'unchecked';
  }
  if (element instanceof HTMLTextAreaElement) {
    return isDropdownChromeText(element.value) ? '' : element.value;
  }
  const dropdownInput = element ? findDropdownDisplayInput(element.ownerDocument, field.id, element) : undefined;
  if (dropdownInput?.value.trim() && !isDropdownChromeText(dropdownInput.value)) return dropdownInput.value.trim();

  if (element instanceof HTMLInputElement && element.type === 'hidden') {
    const displayFromOwner = findDropdownDisplayInput(element.ownerDocument, field.id);
    if (displayFromOwner?.value.trim() && !isDropdownChromeText(displayFromOwner.value)) return displayFromOwner.value.trim();
    const wrapperText = readFieldWrapperDisplayText(field, helpMarker);
    if (wrapperText) return wrapperText;
    return isDropdownChromeText(element.value) ? '' : element.value.trim();
  }

  if (element instanceof HTMLInputElement && element.type !== 'hidden') {
    return isDropdownChromeText(element.value) ? '' : element.value;
  }

  const visibleText = element ? readCleanVisibleText(element) : '';
  if (visibleText && !isDropdownChromeText(visibleText)) return visibleText;
  const wrapperText = readFieldWrapperDisplayText(field, helpMarker);
  if (wrapperText && !isDropdownChromeText(wrapperText)) return wrapperText;
  return isDropdownChromeText(field.value) ? '' : field.value;
}

function resolveFieldDisplayText(
  field: NetSuiteFieldReference,
  helpMarker: HTMLElement,
  candidateText: string | undefined,
  currentValue: string,
): string {
  const cleanCandidate = isDropdownChromeText(candidateText ?? '') ? '' : (candidateText ?? '').trim();
  if (cleanCandidate && cleanCandidate !== currentValue) return cleanCandidate;

  const declaredType = getFieldDeclaredType(field, helpMarker);
  const isHiddenField = field.valueElement instanceof HTMLInputElement && field.valueElement.type === 'hidden';
  if (isHiddenField || declaredType === 'select' || declaredType === 'multiselect') {
    const wrapperText = readFieldWrapperDisplayText(field, helpMarker);
    if (wrapperText && wrapperText !== currentValue) return wrapperText;
  }

  return cleanCandidate || currentValue;
}

function isHelpCandidate(element: Element | null | undefined): boolean {
  if (!element || element.nodeType !== 1) return false;
  const onclick = element.getAttribute('onclick') ?? '';
  return (
    element.getAttribute('data-flh-available') === 'true' ||
    element.hasAttribute('data-ns-tooltip-field') ||
    element.hasAttribute('data-field-help') ||
    element.hasAttribute('data-help-field') ||
    /nlFieldHelp|fieldHelp|showFieldHelp/i.test(onclick)
  );
}

function helpCandidateTargetsField(element: HTMLElement, fieldId: string): boolean {
  const normalizedFieldId = fieldId.toLowerCase();
  const explicitFieldId =
    element.getAttribute('data-ns-tooltip-field') ??
    element.getAttribute('data-field-help') ??
    element.getAttribute('data-help-field');
  if (explicitFieldId?.toLowerCase() === normalizedFieldId) return true;

  const onclickArgs = parseNlFieldHelpArgs(element.getAttribute('onclick') ?? '');
  return onclickArgs.some((arg) => {
    const normalizedArg = arg.toLowerCase();
    return normalizedArg === normalizedFieldId || normalizedArg === `${normalizedFieldId}_fs`;
  });
}

function getHelpMarkerExplicitFieldId(helpMarker: HTMLElement): string | undefined {
  const explicitFieldId =
    helpMarker.getAttribute('data-ns-tooltip-field') ??
    helpMarker.getAttribute('data-field-help') ??
    helpMarker.getAttribute('data-help-field');
  if (explicitFieldId) return explicitFieldId.toLowerCase();

  const onclickArgs = parseNlFieldHelpArgs(helpMarker.getAttribute('onclick') ?? '');
  const fieldHelpIndex = onclickArgs.findIndex((arg) => /^field help$/i.test(arg));
  const candidate = fieldHelpIndex >= 0 ? onclickArgs[fieldHelpIndex + 1] : onclickArgs[0];
  return /^[a-z][a-z0-9_]*$/i.test(candidate ?? '') ? candidate.toLowerCase() : undefined;
}

function findHelpMarker(field: NetSuiteFieldReference): HTMLElement | undefined {
  if (isHelpCandidate(field.labelElement)) return field.labelElement;

  const nested = field.labelElement.querySelector<HTMLElement>(
    [
      '[data-flh-available="true"]',
      '[data-ns-tooltip-field]',
      '[data-field-help]',
      '[data-help-field]',
      '[onclick*="nlFieldHelp"]',
      '[onclick*="fieldHelp"]',
      '[onclick*="showFieldHelp"]',
    ].join(','),
  );
  if (nested) return nested;

  const owner = field.labelElement.closest<HTMLElement>('.uir-field-wrapper, .uir-field, tr, td, div');
  const scopedCandidates = Array.from(
    owner?.querySelectorAll<HTMLElement>(
      [
        '[data-flh-available="true"]',
        '[data-ns-tooltip-field]',
        '[data-field-help]',
        '[data-help-field]',
        '[onclick]',
      ].join(','),
    ) ?? [],
  );
  return scopedCandidates.find((candidate) => isHelpCandidate(candidate) && helpCandidateTargetsField(candidate, field.id));
}

function getRecordHint(helpMarker: HTMLElement | undefined): string | undefined {
  if (!helpMarker) return undefined;
  const onclick = helpMarker.getAttribute('onclick') ?? '';
  const args = parseNlFieldHelpArgs(onclick);
  return helpMarker.getAttribute('data-record-type') ??
    helpMarker.getAttribute('data-ns-record-type') ??
    args[3] ??
    args[2] ??
    undefined;
}

export function resolveEffectiveRecordType(
  currentUrl: string,
  doc?: Document | null,
  helpMarker?: HTMLElement,
  runtimeRecordType?: string,
  routeRecordType?: string,
): string {
  if (runtimeRecordType && runtimeRecordType !== 'Unknown') return runtimeRecordType;
  if (routeRecordType && routeRecordType !== 'Unknown') return routeRecordType;
  const hint = getRecordHint(helpMarker);
  if (hint && hint !== 'Unknown') return hint;

  try {
    const parsedUrl = new URL(currentUrl, typeof location !== 'undefined' ? location.origin : 'https://system.netsuite.com');
    const rectype = parsedUrl.searchParams.get('rectype');
    if (rectype && /^\d+$/.test(rectype)) {
      return `customrecord${rectype}`;
    }
    if (rectype && /^customrecord/i.test(rectype)) {
      return rectype;
    }
    const recordTypeParam = parsedUrl.searchParams.get('recordtype') || parsedUrl.searchParams.get('record_type');
    if (recordTypeParam && /^[a-z0-9_]+$/i.test(recordTypeParam)) {
      return recordTypeParam;
    }
    const pathname = parsedUrl.pathname.toLowerCase();
    if (pathname.includes('/custrecordentry.nl') && rectype) {
      return `customrecord${rectype}`;
    }
    if (pathname.includes('/salesord.nl')) return 'transaction';
    if (pathname.includes('/estimate.nl')) return 'transaction';
    if (pathname.includes('/custinvc.nl')) return 'transaction';
    if (pathname.includes('/opprtnty.nl')) return 'transaction';
    if (pathname.includes('/purchord.nl')) return 'transaction';
    if (pathname.includes('/vendbill.nl')) return 'transaction';
    if (pathname.includes('/custjob.nl')) return 'customer';
    if (pathname.includes('/vendor.nl')) return 'vendor';
    if (pathname.includes('/contact.nl')) return 'contact';
    if (pathname.includes('/employee.nl')) return 'employee';
    if (pathname.includes('/item.nl')) return 'item';
    if (pathname.includes('/account.nl')) return 'account';
  } catch {
    // ignore malformed url
  }

  if (doc) {
    const rectypeInput = doc.querySelector<HTMLInputElement>(
      'input[type="hidden"][name="rectype"], input[type="hidden"]#rectype, input[type="hidden"][name="baserectype"]'
    );
    if (rectypeInput?.value && /^\d+$/.test(rectypeInput.value.trim())) {
      return `customrecord${rectypeInput.value.trim()}`;
    }
    if (rectypeInput?.value && /^customrecord/i.test(rectypeInput.value.trim())) {
      return rectypeInput.value.trim();
    }

    const recordTypeInput = doc.querySelector<HTMLInputElement>(
      'input[type="hidden"][name="recordtype"], input[type="hidden"]#recordtype, input[type="hidden"][name="record_type"]'
    );
    if (recordTypeInput?.value && /^[a-z0-9_]+$/i.test(recordTypeInput.value.trim())) {
      return recordTypeInput.value.trim();
    }

    const dataRecordType = doc.querySelector<HTMLElement>('[data-record-type], [data-recordtype], form[data-type]')
      ?.getAttribute('data-record-type') || doc.querySelector<HTMLElement>('[data-recordtype]')?.getAttribute('data-recordtype');
    if (dataRecordType && /^[a-z0-9_]+$/i.test(dataRecordType.trim())) {
      return dataRecordType.trim();
    }
  }

  return '';
}

function getHelpMarkerFieldId(helpMarker: HTMLElement, fields: readonly NetSuiteFieldReference[]): string | undefined {
  const explicitFieldId = getHelpMarkerExplicitFieldId(helpMarker);
  if (explicitFieldId) return explicitFieldId.toLowerCase();

  const onclickArgs = parseNlFieldHelpArgs(helpMarker.getAttribute('onclick') ?? '').map((arg) => arg.toLowerCase());
  return fields.find((field) =>
    onclickArgs.some((arg) => arg === field.id || arg === `${field.id}_fs`),
  )?.id;
}

function inferFallbackFieldKind(valueElement: HTMLElement | undefined, wrapper: HTMLElement | null): NetSuiteFieldKind {
  const declaredType = (wrapper?.getAttribute('data-field-type') ?? valueElement?.getAttribute('data-fieldtype') ?? '')
    .toLowerCase();
  if (declaredType === 'checkbox') return 'checkbox';
  if (declaredType === 'date' || declaredType === 'datetime' || declaredType === 'datetime-local') return 'date';
  if (declaredType === 'multiselect') return 'multiselect';
  if (declaredType === 'radio') return 'radio';
  if (declaredType === 'select') return 'select';
  if (declaredType === 'textarea') return 'textarea';

  if (valueElement instanceof HTMLTextAreaElement) return 'textarea';
  if (valueElement instanceof HTMLSelectElement) return 'select';
  if (valueElement instanceof HTMLInputElement) {
    const type = valueElement.type.toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'date' || type === 'datetime-local' || type === 'month' || type === 'time') return 'date';
    if (type === 'hidden') return 'hidden';
    if (type === 'number' || type === 'range') return 'number';
    if (type === 'radio') return 'radio';
    return 'input';
  }

  return valueElement?.textContent?.trim() ? 'text' : 'empty';
}

function findFallbackValueElement(root: ParentNode, helpMarker: HTMLElement, fieldId: string): HTMLElement | undefined {
  const ownerDocument = helpMarker.ownerDocument;
  const direct =
    ownerDocument.getElementById(fieldId) ??
    ownerDocument.getElementById(`${fieldId}_val`) ??
    ownerDocument.getElementById(`${fieldId}_display`) ??
    ownerDocument.getElementById(`${fieldId}_fs`);
  if (direct instanceof HTMLElement) return direct;

  const wrapper = helpMarker.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td');
  const labelled =
    wrapper?.querySelector<HTMLElement>(`[aria-labelledby~="${fieldId}_fs_lbl"]`) ??
    root.querySelector<HTMLElement>(`[aria-labelledby~="${fieldId}_fs_lbl"]`);
  if (labelled && !labelled.contains(helpMarker)) return labelled;

  return wrapper?.querySelector<HTMLElement>(
    [
      'input:not([type="hidden"])',
      'select',
      'textarea',
      '[data-nsps-type="field_input"]',
      '.uir-field-input',
      '.uir-field',
    ].join(','),
  ) ?? undefined;
}

function buildFallbackFieldForHelpMarker(
  helpMarker: HTMLElement,
  root: ParentNode,
): NetSuiteFieldReference | undefined {
  const fieldId = getHelpMarkerExplicitFieldId(helpMarker);
  if (!fieldId) return undefined;

  const escapedFieldId = globalThis.CSS?.escape?.(fieldId) ?? fieldId.replace(/["\\]/g, '\\$&');
  const wrapper = helpMarker.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td');
  const labelElement =
    wrapper?.querySelector<HTMLElement>(`#${escapedFieldId}_fs_lbl, #${escapedFieldId}_fs_lbl_uir_label`) ??
    helpMarker;
  const valueElement = findFallbackValueElement(root, helpMarker, fieldId);

  const adapter = resolveNetSuiteUiAdapter(root);
  return {
    id: fieldId,
    fieldKind: inferFallbackFieldKind(valueElement, wrapper),
    label: labelElement.textContent?.trim().replace(/\s+/g, ' ') || fieldId,
    labelElement,
    uiMode: adapter.contentMode,
    value: valueElement ? readFieldText({ id: fieldId, fieldKind: 'text', label: fieldId, labelElement, uiMode: adapter.contentMode, value: '', valueElement }) : '',
    valueElement,
  };
}

export function detectSublistContext(element: HTMLElement | undefined): { sublistId?: string; lineIndex?: number } {
  if (!element) return {};
  const row = element.closest?.('tr[id*="_row_"], tr[id*="row"], tr.uir-machine-row');
  if (row) {
    const rowId = row.id || '';
    const match = rowId.match(/^([a-z0-9_]+?)_row_([0-9]+)$/i) || rowId.match(/^([a-z0-9_]+?)row([0-9]+)$/i);
    if (match) {
      const sublistId = match[1];
      const lineNum = Number.parseInt(match[2], 10);
      const lineIndex = Number.isFinite(lineNum) && lineNum > 0 ? lineNum - 1 : 0;
      return { sublistId, lineIndex };
    }
    const table = row.closest?.('table.uir-machine-table, [id$="_splits"], [data-ns-sublist-id], [data-sublist-id]');
    const sublistId = table?.getAttribute('data-sublist-id')
      || table?.getAttribute('data-ns-sublist-id')
      || table?.id?.replace(/_splits|_machine$/i, '');
    const lineIndex = (row as HTMLTableRowElement).rowIndex !== undefined && (row as HTMLTableRowElement).rowIndex > 0
      ? (row as HTMLTableRowElement).rowIndex - 1
      : undefined;
    if (sublistId) return { sublistId, lineIndex };
  }
  const sublistContainer = element.closest?.('[data-sublist-id], [data-ns-sublist-id], [id$="_splits"]');
  if (sublistContainer) {
    const sublistId = sublistContainer.getAttribute('data-sublist-id')
      || sublistContainer.getAttribute('data-ns-sublist-id')
      || sublistContainer.id?.replace(/_splits|_machine$/i, '');
    if (sublistId) return { sublistId };
  }
  return {};
}

function findFieldForHelpMarker(helpMarker: HTMLElement, root: ParentNode = document): NetSuiteFieldReference | undefined {
  const fields = resolveNetSuiteUiAdapter(root).collectFields(FIELD_HELP_MAX_FIELDS);
  const explicitFieldId = getHelpMarkerFieldId(helpMarker, fields);
  if (explicitFieldId) {
    const exact = fields.find((field) => field.id === explicitFieldId);
    if (exact) return exact;
  }

  return fields.find((field) =>
    field.labelElement === helpMarker ||
    field.labelElement.contains(helpMarker) ||
    findHelpMarker(field) === helpMarker,
  ) ?? buildFallbackFieldForHelpMarker(helpMarker, root);
}

/**
 * Resolves an actual NetSuite Field Help control from a click.  RaccoDeck
 * widgets can be rendered inside a NetSuite field wrapper (for example the
 * File Cabinet CodeMirror field); those clicks must not fall back to the
 * wrapper's native help link.
 */
export function findHelpMarkerFromClick(event: MouseEvent): HTMLElement | undefined {
  const target = event.target;
  if (!target || (target as Node).nodeType !== 1) return undefined;
  const targetElement = target as HTMLElement;
  if (targetElement.closest('[data-nsp-shadow-surface], [data-nsp-injected], [data-nsp-placement-slot], [data-nsp-overlay-portal]')) return undefined;

  // A real help marker can be a child of a field wrapper, so always honour a
  // marker that was directly clicked before applying broader UI exclusions.
  for (const item of event.composedPath()) {
    if ((item as Node).nodeType === 1 && isHelpCandidate(item as HTMLElement)) return item as HTMLElement;
  }

  if (targetElement.closest(
    '[data-nsp-file-cabinet-editor-panel], .nsp-file-cabinet-editor-panel, [data-nsp-workbench-host], [data-nsp-command-center-host]',
  )) {
    return undefined;
  }

  const closest = targetElement.closest<HTMLElement>(
    [
      '[data-flh-available="true"]',
      '[data-ns-tooltip-field]',
      '[data-field-help]',
      '[data-help-field]',
      '[onclick*="nlFieldHelp"]',
      '[onclick*="fieldHelp"]',
      '[onclick*="showFieldHelp"]',
    ].join(','),
  );
  if (isHelpCandidate(closest)) return closest ?? undefined;

  // Never infer help from the entire field wrapper.  Rich fields contain
  // buttons, CodeMirror and extension controls; treating any of those clicks
  // as a label click starts the native Field Help flow by mistake.
  const labelWrapper = targetElement.closest<HTMLElement>('.uir-label, [id$="_fs_lbl_uir_label"], [id$="_fs_lbl"]');
  if (labelWrapper) {
    const helpLink = labelWrapper.querySelector<HTMLElement>('[onclick*="nlFieldHelp"], [data-flh-available="true"], [data-ns-tooltip-field], a[title="What\'s this?"]');
    if (isHelpCandidate(helpLink)) return helpLink ?? undefined;
  }

  return undefined;
}

function clearAdvancedFieldHelpCard(ownerDocument?: Document): void {
  if (ownerDocument) floatingFieldHelpOwners.get(ownerDocument)?.dispose();
  else for (const owner of [...floatingFieldHelpOwners.values()]) owner.dispose();
  (ownerDocument ?? document).querySelectorAll(`[${FIELD_HELP_CARD_ATTR}="1"]`).forEach(card => card.remove());
}

export function resolveFieldFromElement(
  element: HTMLElement,
  root: ParentNode = document,
): NetSuiteFieldReference | undefined {
  const adapter = resolveNetSuiteUiAdapter(root);
  const fields = adapter.collectFields(FIELD_HELP_MAX_FIELDS);

  // 1. Exact match on field labelElement or valueElement
  const directMatch = fields.find((f) =>
    f.labelElement === element ||
    f.labelElement.contains(element) ||
    f.valueElement === element ||
    (f.valueElement && f.valueElement.contains(element)),
  );
  if (directMatch) return directMatch;

  // 2. Check wrapper
  const wrapper = element.closest<HTMLElement>(
    '.uir-field-wrapper, .uir-field, [data-field-name], [data-nsps-type="field"], td.uir-form-field, tr.uir-machine-row td, .uir-label, [id$="_fs_lbl"], [id$="_fs_lbl_uir_label"]',
  );
  if (wrapper) {
    const wrapperMatch = fields.find((f) =>
      wrapper.contains(f.labelElement) ||
      (f.valueElement && wrapper.contains(f.valueElement)),
    );
    if (wrapperMatch) return wrapperMatch;
  }

  // 3. Extract field ID from attributes on element or wrapper
  const rawFieldId =
    element.getAttribute('data-field-name') ||
    element.getAttribute('data-field-id') ||
    element.getAttribute('data-field') ||
    element.getAttribute('name') ||
    element.getAttribute('id') ||
    wrapper?.getAttribute('data-field-name') ||
    wrapper?.getAttribute('data-field-id') ||
    wrapper?.getAttribute('data-field') ||
    wrapper?.getAttribute('name') ||
    wrapper?.getAttribute('id') ||
    '';

  // Clean common NetSuite prefixes/suffixes (inpt_, _fs_lbl, _val, _display, etc.)
  const cleanedFieldId = rawFieldId
    .replace(/^inpt_/i, '')
    .replace(/_fs_lbl_uir_label$/i, '')
    .replace(/_fs_lbl$/i, '')
    .replace(/_val$/i, '')
    .replace(/_display$/i, '')
    .replace(/_fs$/i, '')
    .replace(/_formattedValue$/i, '')
    .trim();

  if (cleanedFieldId) {
    const byId = fields.find((f) => f.id.toLowerCase() === cleanedFieldId.toLowerCase());
    if (byId) return byId;

    // 4. Fallback: synthesize field reference if it looks like a valid field ID
    if (/^[a-z][a-z0-9_]*$/i.test(cleanedFieldId)) {
      const labelEl = wrapper?.querySelector<HTMLElement>('label, .uir-label, span[id$="_fs_lbl"]') ?? element;
      const valEl = (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)
        ? element
        : (wrapper?.querySelector<HTMLElement>('input, select, textarea') ?? undefined);
      return {
        id: cleanedFieldId.toLowerCase(),
        fieldKind: inferFallbackFieldKind(valEl, wrapper ?? null),
        label: labelEl.textContent?.trim().replace(/\s+/g, ' ') || cleanedFieldId,
        labelElement: labelEl,
        uiMode: adapter.contentMode,
        value: valEl ? readFieldText({ id: cleanedFieldId, fieldKind: 'text', label: cleanedFieldId, labelElement: labelEl, uiMode: adapter.contentMode, value: '', valueElement: valEl }) : '',
        valueElement: valEl,
      };
    }
  }

  // 5. Check if it's inside a sublist
  const { sublistId } = detectSublistContext(element);
  if (sublistId && cleanedFieldId) {
    return {
      id: cleanedFieldId.toLowerCase(),
      fieldKind: 'text',
      label: cleanedFieldId,
      labelElement: element,
      uiMode: adapter.contentMode,
      value: '',
    };
  }

  return undefined;
}

export function showAdvancedFieldHelpFloatingCard(
  field: NetSuiteFieldReference,
  anchor: HTMLElement,
  context: FeatureContext,
): HTMLElement {
  const ownerDocument = anchor.ownerDocument ?? document;
  clearAdvancedFieldHelpCard(ownerDocument);
  const scope = new LifecycleScope();
  let lease: OverlayLease;
  let session: InspectionPanelSession | undefined;
  let disposed = false;
  const fieldControl = field.valueElement;
  const capturedControl = ownerDocument.getElementById(field.id);
  const current = () => !disposed && !context.scope?.signal.aborted && anchor.isConnected && anchor.ownerDocument === ownerDocument
    && field.labelElement.isConnected && field.labelElement.ownerDocument === ownerDocument && (!fieldControl || fieldControl.isConnected)
    && ownerDocument.getElementById(field.id) === capturedControl && Boolean(session?.isCurrent());
  const overlay = ownerDocument.createElement('div');
  overlay.setAttribute(FIELD_HELP_CARD_ATTR, '1');
  overlay.className = 'nsp-afh-floating-overlay';
  overlay.style.cssText = [
    'position: fixed',
    'inset: 0',
    'background: rgba(15, 28, 37, 0.4)',
    'backdrop-filter: blur(2px)',
    'display: flex',
    'align-items: center',
    'justify-content: center',
    'padding: 24px',
    'box-sizing: border-box',
  ].join(';');

  const card = ownerDocument.createElement('div');
  card.className = 'nsp-afh-floating-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', field.label);
  card.style.cssText = [
    'position: relative',
    'width: min(840px, 94vw)',
    'height: min(680px, 90vh)',
    'background: var(--nsp-color-surface-panel, #ffffff)',
    'border-radius: 12px',
    'box-shadow: 0 24px 48px rgba(0, 0, 0, 0.2), 0 4px 12px rgba(0, 0, 0, 0.08)',
    'display: flex',
    'flex-direction: column',
    'overflow: hidden',
  ].join(';');

  const header = ownerDocument.createElement('div');
  header.className = 'nsp-afh-floating-header';
  header.style.cssText = [
    'display: flex',
    'align-items: center',
    'justify-content: space-between',
    'padding: 10px 16px',
    'background: var(--nsp-color-surface-subtle, #f5f5f6)',
    'border-bottom: 1px solid var(--nsp-color-border-subtle, #e0e0e0)',
    'user-select: none',
  ].join(';');

  const title = ownerDocument.createElement('div');
  title.style.cssText = 'display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; color: #161514; font-family: var(--nsp-font-family, sans-serif);';
  title.textContent = 'RaccoDeck Advanced Field Help';

  const closeBtn = ownerDocument.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('advancedFieldHelpClose', 'Close'));
  closeBtn.style.cssText = [
    'border: none',
    'background: transparent',
    'cursor: pointer',
    'padding: 4px 8px',
    'color: #555',
    'border-radius: 4px',
    'display: flex',
    'align-items: center',
    'justify-content: center',
  ].join(';');
  const closeIcon = createSvgIcon(ownerDocument, 'close', { size: 16 });
  closeBtn.append(closeIcon);
  const requestClose = () => owner.dispose();
  closeBtn.addEventListener('click', requestClose);

  header.append(title, closeBtn);

  const body = ownerDocument.createElement('div');
  body.style.cssText = 'flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column;';

  card.append(header, body);
  overlay.append(card);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) requestClose();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || disposed) return;
    if (!current()) { owner.dispose(); return; }
    if (lease.consumeEscape(e)) {
      e.preventDefault();
      e.stopPropagation();
      requestClose();
    }
  };
  const onAbort = () => owner.dispose();
  const owner = { dispose() {
    if (disposed) return;
    disposed = true;
    ownerDocument.removeEventListener('keydown', onKeyDown, true);
    context.scope?.signal.removeEventListener('abort', onAbort);
    session?.signal.removeEventListener('abort', onAbort);
    void scope.dispose();
    session?.dispose();
    lease.release();
    overlay.remove();
    if (floatingFieldHelpOwners.get(ownerDocument) === owner) floatingFieldHelpOwners.delete(ownerDocument);
    // Modal focus return stays with the manager, including any surviving modal.
  } };
  // A semantic modal without an automatic close callback keeps the manager's
  // focus/modal barrier while this consumer honors defaultPrevented via its lease.
  lease = claimOverlay({ document: ownerDocument, owner: 'advanced-field-help-panel', slot: 'floating-card', layer: OVERLAY_LAYER.modal });
  lease.host.append(overlay);
  session = createInspectionPanelSession(overlay, context, 'advanced-field-help-panel', onAbort);
  floatingFieldHelpOwners.set(ownerDocument, owner);
  ownerDocument.addEventListener('keydown', onKeyDown, true);
  context.scope?.signal.addEventListener('abort', onAbort, { once: true });
  session.signal.addEventListener('abort', onAbort, { once: true });
  scope.add(subscribeDomMutations(`advanced-field-help-floating:${++fieldHelpPopupSequence}`, () => {
    if (!current()) owner.dispose();
  }, ownerDocument));
  try {
    body.append(renderAdvancedFieldHelpRedwoodPopup(ownerDocument, field, anchor, { ...context, scope }, { helpText: '', title: field.label }));
    if (current() && !lease.released) closeBtn.focus({ preventScroll: true });
    else owner.dispose();
  } catch (error) { owner.dispose(); throw error; }
  return overlay;
}

function findSameOriginFieldHelpDocuments(root: ParentNode): Document[] {
  const frames = Array.from(
    root.querySelectorAll<HTMLIFrameElement>(
      '#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[name*="fieldhelp" i]',
    ),
  );
  const docs: Document[] = [];
  for (const frame of frames) {
    try {
      if (frame.contentDocument) docs.push(frame.contentDocument);
    } catch {
      // Cross-origin frames keep the parent-dialog fallback path.
    }
  }
  return docs;
}

function hasWaitedForNativeFieldHelpPayload(popup: HTMLElement): boolean {
  const firstSeenAt = fieldHelpPopupFirstSeenAt.get(popup) ?? Date.now();
  fieldHelpPopupFirstSeenAt.set(popup, firstSeenAt);
  return Date.now() - firstSeenAt >= 1200;
}

function getFieldHelpFrameDocument(frame: HTMLIFrameElement): Document | undefined {
  try {
    return frame.contentDocument ?? undefined;
  } catch {
    return undefined;
  }
}

function nativeHelpComposedContains(owner: Node, node: Node): boolean {
  const visited = new Set<Node>();
  let current: Node | null = node;
  while (current && !visited.has(current)) {
    if (current === owner) return true;
    visited.add(current);
    current = current.parentNode ?? (current as ShadowRoot).host ?? null;
  }
  return false;
}

function restoreOwnedNativeHelpContent(container: HTMLElement, content: HTMLElement, originalNodes: Node[]): void {
  const actions = nativeFieldHelpActionBaselines.get(container) ?? [];
  const restoredActions = new Set<Node>();
  for (const baseline of actions) {
    const { control, parent, shell, nextSibling } = baseline;
    // A native owner may have removed, moved or adopted the action meanwhile.
    if (control.parentNode !== shell || !nativeHelpComposedContains(content, shell)
      || control.ownerDocument !== container.ownerDocument || parent.ownerDocument !== container.ownerDocument
      || (parent !== container && parent.isConnected) || control.contains(parent)) continue;
    parent.insertBefore(control, nextSibling?.parentNode === parent ? nextSibling : null);
    if (control.getAttribute('class') === baseline.injectedClass) {
      if (baseline.originalClass === null) control.removeAttribute('class');
      else control.setAttribute('class', baseline.originalClass);
    } else if (!baseline.alreadyHadClass) {
      control.classList.remove('nsp-afh__native-action');
    }
    restoredActions.add(control);
  }
  const unownedActions = new Set(actions.filter(action => !restoredActions.has(action.control)).map(action => action.control));
  const restorable = originalNodes.filter(node => node.ownerDocument === container.ownerDocument
    && !unownedActions.has(node as HTMLElement)
    && (!node.isConnected || restoredActions.has(node) || nativeHelpComposedContains(content, node)));
  // Replace only our rendered node: retain any fresh native siblings.
  content.replaceWith(...restorable);
}

function restoreRebuiltNativeFieldHelpContentInRoot(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(`[${FIELD_HELP_NATIVE_REBUILT_ATTR}="1"]`).forEach((container) => {
    const originalNodes = nativeFieldHelpOriginalContent.get(container);
    const content = nativeFieldHelpReplacementContent.get(container);
    if (originalNodes !== undefined && content?.parentNode === container) {
      restoreOwnedNativeHelpContent(container, content, originalNodes);
    }
    nativeFieldHelpOriginalContent.delete(container);
    nativeFieldHelpReplacementContent.delete(container);
    nativeFieldHelpActionBaselines.delete(container);
    container.removeAttribute(FIELD_HELP_NATIVE_REBUILT_ATTR);
  });
}

function disconnectNativeFieldHelpLayoutObserver(popup: HTMLElement): void {
  const observers = nativeFieldHelpLayoutObservers.get(popup);
  if (!observers) return;
  observers.mutation.disconnect();
  observers.resize?.disconnect();
  if (observers.interval !== undefined) observers.ownerWindow.clearInterval(observers.interval);
  nativeFieldHelpLayoutObservers.delete(popup);
}

function clearAdvancedFieldHelpNativeBlocksInRoot(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(`[${FIELD_HELP_NATIVE_CONTAINER_ATTR}]`).forEach((container) => {
    disconnectNativeFieldHelpLayoutObserver(container);
  });
  restoreRebuiltNativeFieldHelpContentInRoot(root);
  root.querySelectorAll(`[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]:not([data-nsp-afh-inspection])`).forEach((block) => block.remove());
  root.querySelectorAll<HTMLElement>('[data-widget="WindowTitleBar"], [class*="WindowTitleBar" i], [class*="titlebar" i], .x-window-header').forEach((titleBar) => {
    const blocker = titleBarClickBlockers.get(titleBar);
    if (blocker) titleBar.removeEventListener('click', blocker, true);
    titleBarClickBlockers.delete(titleBar);
    const observer = titleBarObservers.get(titleBar);
    if (observer) observer.disconnect();
    titleBarObservers.delete(titleBar);
  });
  root.querySelectorAll<HTMLElement>(`[${FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR}]`).forEach((element) => {
    const originalStyle = element.getAttribute(FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR);
    element.removeAttribute(FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR);
    if (originalStyle) {
      element.setAttribute('style', originalStyle);
    } else {
      element.removeAttribute('style');
    }
  });
  root.querySelectorAll(`[${FIELD_HELP_NATIVE_CONTAINER_ATTR}]`).forEach((container) => {
    container.removeAttribute(FIELD_HELP_NATIVE_CONTAINER_ATTR);
  });
  root.querySelectorAll(`[${FIELD_HELP_NATIVE_REBUILT_ATTR}]`).forEach((container) => {
    container.removeAttribute(FIELD_HELP_NATIVE_REBUILT_ATTR);
  });
  root.querySelectorAll(`[${FIELD_HELP_NATIVE_SIZE_INITIALIZED_ATTR}]`).forEach((container) => {
    container.removeAttribute(FIELD_HELP_NATIVE_SIZE_INITIALIZED_ATTR);
  });
  // An iframe Document has a different realm/constructor; instanceof Document
  // would miss it and leave the content bridge stylesheet behind on teardown.
  const ownerDocument = root.nodeType === 9 ? root as Document : root.ownerDocument;
  const bridge = ownerDocument && nativeFieldHelpStyleBridges.get(ownerDocument);
  bridge?.destroy();
  if (ownerDocument) nativeFieldHelpStyleBridges.delete(ownerDocument);
}

function clearAdvancedFieldHelpNativeBlocks(root: ParentNode = document): void {
  cancelAdvancedFieldHelpAsyncWork();
  clearAdvancedFieldHelpNativeBlocksInRoot(root);
  for (const frameDocument of findSameOriginFieldHelpDocuments(root)) {
    clearAdvancedFieldHelpNativeBlocksInRoot(frameDocument);
  }
}

function preserveNativeInlineStyle(element: HTMLElement): void {
  if (element.hasAttribute(FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR)) return;
  element.setAttribute(FIELD_HELP_NATIVE_ORIGINAL_STYLE_ATTR, element.getAttribute('style') ?? '');
}

function setTemporaryNativeStyle(element: HTMLElement, property: string, value: string): void {
  preserveNativeInlineStyle(element);
  if (element.style.getPropertyValue(property) === value && element.style.getPropertyPriority(property) === 'important') return;
  element.style.setProperty(property, value, 'important');
}

function setTemporaryNativeStyleSoft(element: HTMLElement, property: string, value: string): void {
  preserveNativeInlineStyle(element);
  if (element.style.getPropertyValue(property) === value && element.style.getPropertyPriority(property) !== 'important') return;
  element.style.setProperty(property, value);
}

function ensureNativeFieldHelpChromeStyles(ownerDocument: Document): void {
  if (nativeFieldHelpStyleBridges.has(ownerDocument)) return;
  // The same bridge owns the outer popup and its content document. Only the
  // outer window gets viewport margins/minima and a native resize handle.
  const popupSelector = `[${FIELD_HELP_NATIVE_CONTAINER_ATTR}]:not([${FIELD_HELP_NATIVE_CONTAINER_ATTR}="content"])`;
  nativeFieldHelpStyleBridges.set(ownerDocument, createNativeStyleBridge({
    css: `
    ${popupSelector} {
      max-height: calc(100vh - ${FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN}px) !important;
      max-width: calc(100vw - 48px) !important;
      min-height: min(${FIELD_HELP_POPUP_MIN_HEIGHT}, calc(100vh - ${FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN}px)) !important;
      min-width: min(${FIELD_HELP_POPUP_MIN_WIDTH}, calc(100vw - 48px)) !important;
      overflow: hidden !important;
      resize: both !important;
    }
    ${popupSelector} > div {
      min-height: 0 !important;
      overflow: visible !important;
    }
    ${popupSelector} [data-widget="WindowBody"] {
      display: block !important;
      overflow: hidden !important;
    }
    ${popupSelector} iframe#fieldhelp_frame,
    ${popupSelector} iframe[id*="fieldhelp" i],
    ${popupSelector} iframe[name*="fieldhelp" i] {
      display: block !important;
      overflow: hidden !important;
      width: 100% !important;
    }
  `,
    document: ownerDocument,
    moduleId: 'advanced-field-help-native-container',
  }));
}

function keepNativePopupInViewport(popup: HTMLElement): void {
  const ownerWindow = popup.ownerDocument.defaultView;
  if (!ownerWindow) return;
  const rect = popup.getBoundingClientRect();
  const margin = 16;
  const top = Math.min(Math.max(margin, rect.top), Math.max(margin, ownerWindow.innerHeight - rect.height - margin));
  const left = Math.min(Math.max(margin, rect.left), Math.max(margin, ownerWindow.innerWidth - rect.width - margin));
  if (top === rect.top && left === rect.left) return;

  preserveNativeInlineStyle(popup);
  if (top !== rect.top) popup.style.top = `${top}px`;
  if (left !== rect.left) popup.style.left = `${left}px`;
}

function setButtonBusy(button: HTMLButtonElement, text: string): void {
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  if (button.dataset.nspComponent === 'button') setRedwoodButtonLabel(button, text);
  else button.textContent = text;
}

function restoreButton(button: HTMLButtonElement, text: string): void {
  button.disabled = false;
  button.removeAttribute('aria-busy');
  if (button.dataset.nspComponent === 'button') setRedwoodButtonLabel(button, text);
  else button.textContent = text;
}

function normalizeHelpText(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isHTMLElementLike(element: Element | null | undefined): element is HTMLElement {
  return Boolean(element && 'style' in element && typeof (element as HTMLElement).style?.setProperty === 'function');
}

function isNativeCustomizeControl(element: HTMLElement): boolean {
  const label = normalizeHelpText(element.textContent ?? '') || normalizeHelpText(element.getAttribute('value') ?? '');
  return /^customi[sz]e$/i.test(label);
}

function findNativeCustomizeAction(target: HTMLElement): HTMLElement | undefined {
  const candidate = Array.from(
    target.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="submit"], a'),
  ).find(isNativeCustomizeControl);
  if (!candidate?.parentNode) return undefined;
  // Capture before moving a control; original nodes retain their real listeners.
  if (!nativeFieldHelpOriginalContent.has(target)) {
    nativeFieldHelpOriginalContent.set(target, Array.from(target.childNodes));
  }
  const shell = target.ownerDocument.createElement('span');
  shell.className = 'nsp-afh__native-action-shell';
  appendDecorativeIcon(shell, 'edit', 16);
  const baseline: NativeFieldHelpActionBaseline = {
    control: candidate, parent: candidate.parentNode, nextSibling: candidate.nextSibling, shell,
    originalClass: candidate.getAttribute('class'), injectedClass: null,
    alreadyHadClass: candidate.classList.contains('nsp-afh__native-action'),
  };
  candidate.classList.add('nsp-afh__native-action');
  baseline.injectedClass = candidate.getAttribute('class');
  const baselines = nativeFieldHelpActionBaselines.get(target) ?? [];
  baselines.push(baseline);
  nativeFieldHelpActionBaselines.set(target, baselines);
  shell.append(candidate);
  return shell;
}

function findNativeTitle(popup: HTMLElement | undefined): string {
  const titleBar = popup?.querySelector<HTMLElement>(
    '[data-widget="WindowTitleBar"], [class*="WindowTitleBar" i], [class*="titlebar" i], .x-window-header',
  );
  return normalizeHelpText(titleBar?.textContent ?? '') || 'Field Help';
}

function readRenderedText(element: HTMLElement): string {
  const renderedText = (element as HTMLElement & { innerText?: string }).innerText;
  return normalizeHelpText(renderedText || element.textContent || '');
}

function readNativeHelpCloneText(clone: HTMLElement): string {
  // Detached clones do not reliably expose rendered block boundaries through
  // innerText. Read their structure without modifying or mounting native nodes.
  const blockTags = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3',
    'H4', 'H5', 'H6', 'HEADER', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE',
    'SECTION', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
  ]);
  const parts: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === 3) { parts.push(node.textContent ?? ''); return; }
    if (node.nodeType !== 1) return;
    const tagName = (node as Element).tagName;
    if (tagName === 'BR' || tagName === 'HR') { parts.push('\n'); return; }
    const block = blockTags.has(tagName);
    if (block) parts.push('\n');
    node.childNodes.forEach(visit);
    if (block) parts.push('\n');
  };
  visit(clone);
  return normalizeHelpText(parts.join(''));
}

function cloneNativeHelpTextSource(element: HTMLElement): HTMLElement {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    [
      `[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]`,
      'script',
      'style',
      'noscript',
      'svg',
      '[aria-hidden="true"]',
    ].join(','),
  ).forEach((node) => node.remove());
  clone.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="submit"], a')
    .forEach((node) => { if (isNativeCustomizeControl(node)) node.remove(); });
  return clone;
}

function cleanNativeHelpText(rawText: string, fieldId?: string, title?: string): string {
  let text = normalizeHelpText(rawText);
  if (!text) return '';

  text = text
    .replace(/\b(?:RaccoDeck|PowerToys)\s+Advanced(?:\s*-\s*Field\s+Help)?\b/gi, '')
    .replace(/\bAdvanced\s+field\s+help\b/gi, '')
    .replace(/\bCopy\s+Field\s+Id\b/gi, '')
    .replace(/\bCopy\s+Field\s+ID\b/gi, '')
    .replace(/\bCopy\s+Value\b/gi, '')
    .replace(/\bCustomi[sz]e\b/gi, '')
    .replace(/\bNo\s+native\s+help\s+text\s+was\s+captured\s+for\s+this\s+field\.\b/gi, '')
    .replace(/\bField\s*ID\s*:\s*[a-z0-9_]+/gi, '');

  const removableLines = new Set(
    [title, fieldId, fieldId ? `Field ID: ${fieldId}` : undefined]
      .filter((value): value is string => Boolean(value))
      .map((value) => normalizeHelpText(value).toLowerCase()),
  );
  text = text
    .split(/\n+/)
    .map((line) => normalizeHelpText(line))
    .filter((line) => {
      if (!line) return false;
      const normalized = line.toLowerCase();
      if (removableLines.has(normalized)) return false;
      return normalized !== 'field help';
    })
    .join('\n');

  return normalizeHelpText(text);
}

function getNativeFieldHelpTextCandidate(element: HTMLElement, fieldId?: string, title?: string): string {
  return cleanNativeHelpText(readNativeHelpCloneText(cloneNativeHelpTextSource(element)), fieldId, title);
}

function isLikelyPageShellHelpText(value: string): boolean {
  const normalized = value.replace(/\s+/g, '');
  return (
    value.length > 3000 ||
    /HelpFeedback.*NetSuite.*List.*Search/i.test(value) ||
    /ActivitiesTransactionsListsReportsAnalyticsDocumentsSetupCustomization/i.test(normalized)
  );
}

function scoreNativeHelpTextCandidate(value: string): number {
  let score = 0;
  if (value.length <= 1200) score += 3;
  if (/[.!?]/.test(value)) score += 1;
  if (isLikelyPageShellHelpText(value)) score -= 10;
  return score;
}

function findBestNativeHelpTextCandidate(
  target: HTMLElement,
  popup: HTMLElement | undefined,
  fieldId?: string,
  title?: string,
): string {
  const candidates: string[] = [];
  candidates.push(getNativeFieldHelpTextCandidate(target, fieldId, title));

  const ownerBody = target.ownerDocument.body;
  const ownerBodyBelongsToFieldHelpFrame = Boolean(target.ownerDocument.defaultView?.frameElement);
  if (ownerBodyBelongsToFieldHelpFrame && isHTMLElementLike(ownerBody) && ownerBody !== target) {
    candidates.push(getNativeFieldHelpTextCandidate(ownerBody, fieldId, title));
  }

  const windowBody = popup?.querySelector<HTMLElement>('[data-widget="WindowBody"]');
  if (windowBody && windowBody !== target) {
    candidates.push(getNativeFieldHelpTextCandidate(windowBody, fieldId, title));
  }

  const frame = popup?.querySelector<HTMLIFrameElement>('#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[name*="fieldhelp" i]');
  const frameDocument = frame ? getFieldHelpFrameDocument(frame) : undefined;
  const frameBody = frameDocument?.body;
  if (isHTMLElementLike(frameBody) && frameBody !== target && frameBody !== ownerBody) {
    candidates.push(getNativeFieldHelpTextCandidate(frameBody, fieldId, title));
  }

  const cleanedCandidates = candidates
    .map((candidate) => cleanNativeHelpText(candidate, fieldId, title))
    .filter((candidate) => candidate && !isDropdownChromeText(candidate) && !isLikelyPageShellHelpText(candidate));

  return cleanedCandidates
    .sort((a, b) => scoreNativeHelpTextCandidate(b) - scoreNativeHelpTextCandidate(a) || a.length - b.length)[0] ?? '';
}

export function extractNativeFieldHelpContent(
  target: HTMLElement,
  popup?: HTMLElement,
  field?: NetSuiteFieldReference,
): NativeFieldHelpContent {
  const clone = target.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    [
      `[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]`,
      'script',
      'style',
      'noscript',
    ].join(','),
  ).forEach((element) => element.remove());

  const rawText = readNativeHelpCloneText(clone);
  const fieldIdMatch = rawText.match(/\bField\s*ID\s*:\s*([a-z0-9_]+)/i);
  const fieldIdText = fieldIdMatch?.[1] ?? field?.id;
  const title = findNativeTitle(popup);

  return {
    customizeAction: findNativeCustomizeAction(target),
    fieldIdText,
    helpText: findBestNativeHelpTextCandidate(target, popup, fieldIdText, title),
    title,
  };
}

export function replaceNativeFieldHelpContent(target: HTMLElement, content: HTMLElement): void {
  if (!nativeFieldHelpOriginalContent.has(target)) {
    nativeFieldHelpOriginalContent.set(target, Array.from(target.childNodes));
  }
  target.setAttribute(FIELD_HELP_NATIVE_REBUILT_ATTR, '1');
  nativeFieldHelpReplacementContent.set(target, content);
  target.replaceChildren(content);
}

function cssEscape(value: string): string {
  return globalThis.CSS?.escape?.(value) ?? value.replace(/["\\]/g, '\\$&');
}

function getFieldWrapper(field: NetSuiteFieldReference, helpMarker: HTMLElement): HTMLElement | null {
  const ownerDocument = field.labelElement.ownerDocument || helpMarker.ownerDocument;
  const exact = ownerDocument.querySelector<HTMLElement>(
    `.uir-field-wrapper[data-field-name="${cssEscape(field.id)}"], [data-nsps-type="field"][data-field-name="${cssEscape(field.id)}"]`,
  );
  if (exact) return exact;
  return field.valueElement?.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td') ??
    helpMarker.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td');
}

export const STANDARD_RECORD_TARGET_URLS: Readonly<Record<string, string>> = Object.freeze({
  account: '/app/accounting/general/account.nl',
  class: '/app/common/other/classification.nl',
  customer: '/app/common/entity/custjob.nl',
  customform: '/app/common/custom/customform.nl',
  department: '/app/common/other/department.nl',
  employee: '/app/common/entity/employee.nl',
  entity: '/app/common/entity/custjob.nl',
  item: '/app/common/item/item.nl',
  location: '/app/common/other/location.nl',
  subsidiary: '/app/common/other/subsidiary.nl',
  taxcode: '/app/common/custom/taxcode.nl',
  terms: '/app/common/other/terms.nl',
  vendor: '/app/common/entity/company.nl',
});

export function resolveRecordTargetUrl(
  fieldId: string,
  ownerDocument: Document,
  ownerWindow?: Window,
): string | undefined {
  const normalizedId = fieldId.toLowerCase().replace(/_display$/, '');
  const win = ownerWindow ?? ownerDocument.defaultView ?? (typeof window !== 'undefined' ? window : undefined);

  // 1. Check window['Sync' + fieldId]
  if (win) {
    try {
      const syncCandidate = (win as unknown as Record<string, unknown>)[`Sync${fieldId}`] ??
        (win as unknown as Record<string, unknown>)[`Sync${normalizedId}`];
      if (typeof syncCandidate === 'function') {
        const fnStr = Function.prototype.toString.call(syncCandidate);
        const match = fnStr.match(/nlOpenWindow\(['"]([^'"]+)['"]/);
        if (match?.[1]) {
          const rawUrl = match[1].replace('target', 'target_');
          const cleanUrl = rawUrl.split('?')[0];
          if (cleanUrl.startsWith('/app/')) return cleanUrl;
        }
      }
    } catch {
      // ignore
    }

    // 2. Check window['PopupSearch' + fieldId]
    try {
      const popupSearchCandidate = (win as unknown as Record<string, unknown>)[`PopupSearch${fieldId}`] ??
        (win as unknown as Record<string, unknown>)[`PopupSearch${normalizedId}`];
      if (typeof popupSearchCandidate === 'function') {
        const fnStr = Function.prototype.toString.call(popupSearchCandidate);
        const match = fnStr.match(/searchtype=([A-Za-z0-9_]+)/i);
        if (match?.[1]) {
          const searchType = match[1].toLowerCase();
          if (STANDARD_RECORD_TARGET_URLS[searchType]) return STANDARD_RECORD_TARGET_URLS[searchType];
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Inspect DOM elements: popup link, magnifier icon, onclick
  const escaped = cssEscape(fieldId);
  const popupLink = ownerDocument.getElementById(`${fieldId}_popup_link`) ??
    ownerDocument.getElementById(`${fieldId}_popup_mclk`) ??
    ownerDocument.querySelector<HTMLElement>(`a[id^="${escaped}"][id*="popup"], #${escaped}_popup, a[onclick*="Sync${fieldId}"]`);

  if (popupLink) {
    const onclick = popupLink.getAttribute('onclick') ?? '';
    const match = onclick.match(/nlOpenWindow\(['"]([^'"]+)['"]/);
    if (match?.[1]) {
      const cleanUrl = match[1].replace('target', 'target_').split('?')[0];
      if (cleanUrl.startsWith('/app/')) return cleanUrl;
    }
    const href = popupLink.getAttribute('href') ?? '';
    if (href.startsWith('/app/') && href.includes('.nl')) {
      return href.split('?')[0];
    }
  }

  // 4. Fallback to standard entity/item/transaction mappings
  if (STANDARD_RECORD_TARGET_URLS[normalizedId]) {
    return STANDARD_RECORD_TARGET_URLS[normalizedId];
  }

  return undefined;
}

export function buildRecordTargetHref(targetUrl: string, internalId: string): string {
  const separator = targetUrl.includes('?') ? '&' : '?';
  return `${targetUrl}${separator}id=${encodeURIComponent(internalId.trim())}`;
}

function findNamedInput(ownerDocument: Document, fieldId: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | undefined {
  const escaped = cssEscape(fieldId);
  const hiddenById = ownerDocument.querySelector<HTMLInputElement>(`input[type="hidden"][id^="hddn_${escaped}"]`);
  if (hiddenById) return hiddenById;
  const named = ownerDocument.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    `input[name="${escaped}"], select[name="${escaped}"], textarea[name="${escaped}"], input#${escaped}, select#${escaped}, textarea#${escaped}`,
  );
  return named ?? undefined;
}

function readFieldInternalValue(field: NetSuiteFieldReference, helpMarker: HTMLElement): string {
  const ownerDocument = helpMarker.ownerDocument;
  const escaped = cssEscape(field.id);
  const element = field.valueElement;

  // 1. If element is a select element
  if (element instanceof HTMLSelectElement) {
    if (element.multiple) {
      const selected = Array.from(element.selectedOptions).map((opt) => opt.value.trim()).filter(Boolean);
      if (selected.length) return selected.join(',');
    }
    return element.value.trim();
  }

  // 2. Check for NetSuite hidden input (primary source for dropdowns/selects in Edit mode)
  const isDisplayInput = element instanceof HTMLInputElement &&
    (element.name?.startsWith('inpt_') || element.id?.startsWith('inpt_') || element.classList?.contains('dropdownInput'));

  const hiddenInput = ownerDocument.querySelector<HTMLInputElement>(
    `input[type="hidden"][name="${escaped}"], input[type="hidden"]#${escaped}, input[type="hidden"][id^="hddn_${escaped}"]`,
  ) ?? (ownerDocument.getElementsByName(field.id)[0] instanceof HTMLInputElement && (ownerDocument.getElementsByName(field.id)[0] as HTMLInputElement).type === 'hidden'
    ? (ownerDocument.getElementsByName(field.id)[0] as HTMLInputElement)
    : undefined);

  if (hiddenInput && hiddenInput.value && !isDropdownChromeText(hiddenInput.value)) {
    const raw = hiddenInput.value.trim();
    if (raw.includes('\u0005')) {
      return raw.split('\u0005').map((item) => item.trim()).filter(Boolean).join(',');
    }
    return raw;
  }

  // 3. Check for checkbox
  if (element instanceof HTMLInputElement && element.type === 'checkbox') return element.checked ? 'T' : 'F';

  // 4. Check named input if element is not the display input
  if (!isDisplayInput) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return element.value;
    }
  }

  const named = findNamedInput(ownerDocument, field.id);
  if (named instanceof HTMLSelectElement) {
    if (named.multiple) {
      const selected = Array.from(named.selectedOptions).map((opt) => opt.value.trim()).filter(Boolean);
      if (selected.length) return selected.join(',');
    }
    return named.value.trim();
  }
  if (named instanceof HTMLInputElement && named.type === 'checkbox') return named.checked ? 'T' : 'F';
  if (named?.value && !isDropdownChromeText(named.value)) {
    const raw = named.value.trim();
    if (raw.includes('\u0005')) {
      return raw.split('\u0005').map((item) => item.trim()).filter(Boolean).join(',');
    }
    return raw;
  }

  // 5. Classic View mode & Next UI: extract internal ID from linked entity/record links or data attributes
  const wrapper = getFieldWrapper(field, helpMarker);
  const candidateContainers = [
    wrapper,
    field.valueElement,
    ownerDocument.getElementById(`${field.id}_val`),
    ownerDocument.getElementById(`${field.id}_fs`),
  ].filter((c): c is HTMLElement => Boolean(c));

  const extractedIds: string[] = [];
  for (const container of candidateContainers) {
    const links = container.querySelectorAll<HTMLAnchorElement>(
      'a[href*="id="], .uir-field a[href], [data-nsps-type="field_input"] a[href], span[id*="_val"] a[href], span[id*="_fs"] a[href]',
    );
    for (const link of links) {
      const target = resolveSameOriginNetSuiteHttpsUrl(link.getAttribute('href'), link.ownerDocument.location.href);
      const linkedId = target?.searchParams.get('id')?.trim() ?? '';
      if (/^[1-9]\d*$/.test(linkedId) && !extractedIds.includes(linkedId)) {
        extractedIds.push(linkedId);
      }
    }
    if (extractedIds.length) return extractedIds.join(',');

    const dataVal = container.getAttribute('data-value') ?? container.getAttribute('data-id');
    if (dataVal && /^[1-9]\d*$/.test(dataVal.trim())) {
      return dataVal.trim();
    }
  }

  return isDropdownChromeText(field.value) ? '' : field.value;
}

function readBooleanFieldFlag(field: NetSuiteFieldReference, helpMarker: HTMLElement, flag: 'disabled' | 'required'): boolean | undefined {
  const element = field.valueElement;
  const wrapper = getFieldWrapper(field, helpMarker);
  const selector = flag === 'required'
    ? '[required], [aria-required="true"], .uir-required-icon, .required'
    : '[disabled], [aria-disabled="true"], .disabled, .uir-disabled';

  const direct = element?.matches(selector) || Boolean(element?.querySelector(selector));
  if (direct) return true;
  if (flag === 'disabled' && element instanceof HTMLInputElement && element.disabled) return true;
  if (flag === 'disabled' && element instanceof HTMLSelectElement && element.disabled) return true;
  if (flag === 'disabled' && element instanceof HTMLTextAreaElement && element.disabled) return true;
  if (flag === 'required' && element instanceof HTMLInputElement && element.required) return true;
  if (flag === 'required' && element instanceof HTMLSelectElement && element.required) return true;
  if (flag === 'required' && element instanceof HTMLTextAreaElement && element.required) return true;
  if (flag === 'required' && /\*$/.test(field.label.trim())) return true;
  if (wrapper?.querySelector(selector)) return true;
  const wrapperValue = wrapper?.getAttribute(`data-${flag}`)?.trim().toLowerCase();
  if (wrapperValue === 'true') return true;
  if (wrapperValue === 'false') return false;

  return undefined;
}

function normalizeOption(candidate: unknown): FieldHelpOption | undefined {
  if (!candidate) return undefined;

  if (Array.isArray(candidate)) {
    const [value, text] = candidate;
    const normalizedValue = String(value ?? '').trim().slice(0, FIELD_HELP_MAX_OPTION_TEXT_LENGTH);
    const normalizedText = String(text ?? value ?? '').trim().slice(0, FIELD_HELP_MAX_OPTION_TEXT_LENGTH);
    return normalizedValue || normalizedText ? { text: normalizedText || normalizedValue, value: normalizedValue } : undefined;
  }

  if (typeof candidate === 'object') {
    const row = candidate as Record<string, unknown>;
    const value = row.value ?? row.id ?? row.internalId ?? row.internalid ?? row.key;
    const text = row.text ?? row.label ?? row.name ?? row.display ?? row.displayValue ?? value;
    const normalizedValue = String(value ?? '').trim().slice(0, FIELD_HELP_MAX_OPTION_TEXT_LENGTH);
    const normalizedText = String(text ?? '').trim().slice(0, FIELD_HELP_MAX_OPTION_TEXT_LENGTH);
    return normalizedValue || normalizedText ? { text: normalizedText || normalizedValue, value: normalizedValue } : undefined;
  }

  const text = String(candidate).trim().slice(0, FIELD_HELP_MAX_OPTION_TEXT_LENGTH);
  return text ? { text, value: text } : undefined;
}

function normalizeOptions(candidates: unknown): FieldHelpOption[] {
  const source = Array.isArray(candidates)
    ? candidates
    : candidates && typeof candidates === 'object'
      ? Object.values(candidates as Record<string, unknown>)
      : [];
  const seen = new Set<string>();
  const options: FieldHelpOption[] = [];
  for (const candidate of source) {
    if (options.length >= FIELD_HELP_MAX_OPTIONS) break;
    const option = normalizeOption(candidate);
    if (!option) continue;
    const key = `${option.value}\u0000${option.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(option);
  }
  return options;
}

function parseOptionsAttribute(value: string | null | undefined): FieldHelpOption[] {
  if (!value?.trim()) return [];
  try {
    return normalizeOptions(JSON.parse(value));
  } catch {
    return [];
  }
}

function readOptionsFromSelect(select: HTMLSelectElement): FieldHelpOption[] {
  if (!select.options) return [];
  return Array.from(select.options).slice(0, FIELD_HELP_MAX_OPTIONS)
    .map((option) => ({
      text: option.textContent?.trim() || option.value,
      value: option.value.trim(),
    }))
    .filter((option) => option.value || option.text);
}

function dedupeOptions(options: readonly FieldHelpOption[]): FieldHelpOption[] {
  const seen = new Set<string>();
  const result: FieldHelpOption[] = [];
  for (const option of options) {
    if (result.length >= FIELD_HELP_MAX_OPTIONS) break;
    const key = `${option.value}\u0000${option.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(option);
  }
  return result;
}

function readFieldOptionsFromDom(field: NetSuiteFieldReference, helpMarker: HTMLElement): FieldHelpOption[] {
  const ownerDocument = helpMarker.ownerDocument;
  const escaped = cssEscape(field.id);
  const candidates: FieldHelpOption[] = [];

  if (field.valueElement instanceof HTMLSelectElement) {
    candidates.push(...readOptionsFromSelect(field.valueElement));
  }

  const directSelect = ownerDocument.querySelector<HTMLElement>(`#${escaped}, select[name="${escaped}"]`);
  if (directSelect instanceof HTMLSelectElement) candidates.push(...readOptionsFromSelect(directSelect));

  const dropdownNodes = ownerDocument.querySelectorAll<HTMLElement>(
    [
      `.ns-dropdown[data-name="${escaped}"]`,
      `.ns-multi-dropdown[data-name="${escaped}"]`,
      `[data-name="${escaped}"][data-options]`,
      `[data-fieldid="${escaped}"][data-options]`,
      `#${escaped}_fs[data-options]`,
    ].join(','),
  );
  for (const node of dropdownNodes) {
    candidates.push(
      ...parseOptionsAttribute(node.getAttribute('data-options')),
      ...parseOptionsAttribute(node.getAttribute('data-dropdown-options')),
      ...parseOptionsAttribute(node.dataset.options),
    );
  }

  const win = ownerDocument.defaultView ?? (typeof window !== 'undefined' ? window : undefined);
  if (win) {
    const rawRecord = win as unknown as Record<string, unknown>;
    const windowOptionsArrays = [
      rawRecord[`${field.id}_fs_options`],
      rawRecord[`inpt_${field.id}_fs_options`],
      rawRecord[`${field.id}_options`],
      rawRecord[`inpt_${field.id}_options`],
    ];
    for (const arr of windowOptionsArrays) {
      if (Array.isArray(arr) && arr.length) {
        const start = arr.length % 2 !== 0 ? 1 : 0;
        for (let i = start; i < arr.length - 1; i += 2) {
          if (arr[i] !== undefined && arr[i + 1] !== undefined) {
            const val = String(arr[i] ?? '').trim();
            const txt = String(arr[i + 1] ?? '').trim();
            if (val || txt) {
              candidates.push({ value: val, text: txt || val });
            }
          }
        }
      }
    }
  }

  if (win && (typeof (win as unknown as Record<string, unknown>).getDropdown === 'function' || typeof (win as unknown as Record<string, unknown>).getMultiDropdown === 'function')) {
    const displayInput = findDropdownDisplayInput(ownerDocument, field.id, field.valueElement);
    const targets = [
      displayInput,
      ownerDocument.getElementsByName(`inpt_${field.id}`)[0],
      ownerDocument.getElementById(`inpt_${field.id}`),
    ].filter(Boolean);
    const getDdFns = [
      (win as unknown as Record<string, unknown>).getDropdown,
      (win as unknown as Record<string, unknown>).getMultiDropdown,
    ].filter((fn): fn is (target: unknown) => { valueArray?: unknown[]; textArray?: unknown[]; buildArray?: () => void; build?: () => void } => typeof fn === 'function');
    for (const getDd of getDdFns) {
      for (const tgt of targets) {
        try {
          const dd = getDd(tgt);
          if (dd) {
            if (typeof dd.buildArray === 'function' && (!Array.isArray(dd.valueArray) || !dd.valueArray.length)) {
              try { dd.buildArray(); } catch { /* ignore */ }
            }
            if (typeof dd.build === 'function' && (!Array.isArray(dd.valueArray) || !dd.valueArray.length)) {
              try { dd.build(); } catch { /* ignore */ }
            }
            if (dd.valueArray && dd.textArray) {
              for (let i = 0; i < dd.valueArray.length; i++) {
                if (dd.valueArray[i] !== undefined && dd.valueArray[i] !== null) {
                  candidates.push({
                    value: String(dd.valueArray[i]).trim(),
                    text: String(dd.textArray[i] ?? dd.valueArray[i]).trim(),
                  });
                }
              }
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }

  if (!candidates.length) {
    const scripts = ownerDocument.querySelectorAll('script');
    for (const s of scripts) {
      const content = s.textContent || '';
      const found = extractOptionsFromScriptContent(content, field.id);
      if (found.length) {
        candidates.push(...found);
        break;
      }
    }
  }

  return dedupeOptions(candidates);
}

function getDomRecordId(doc: Document): string | undefined {
  const input = doc.querySelector<HTMLInputElement>('input[name="id"], input#id');
  if (input?.value && /^\d+$/.test(input.value.trim())) return input.value.trim();
  try {
    const url = new URL(doc.location?.href || location.href);
    const id = url.searchParams.get('id');
    if (id && /^\d+$/.test(id.trim())) return id.trim();
  } catch {
    // ignore
  }
  return undefined;
}

function buildInitialRuntimeSnapshot(field: NetSuiteFieldReference, helpMarker: HTMLElement): FieldHelpRuntimeSnapshot {
  const value = readFieldInternalValue(field, helpMarker);
  const doc = helpMarker.ownerDocument ?? document;
  const escaped = cssEscape(field.id);
  const hasInput = Boolean(
    field.valueElement?.matches('input, select, textarea') ||
    field.valueElement?.querySelector('input, select, textarea') ||
    findNamedInput(doc, field.id) ||
    doc.querySelector(`input[name="${escaped}"], select[name="${escaped}"], textarea[name="${escaped}"], input#${escaped}, select#${escaped}, textarea#${escaped}, input#inpt_${escaped}, input[name="inpt_${escaped}"]`),
  );
  return {
    canSetDisabled: hasInput,
    canSetMandatory: hasInput,
    canSetValue: hasInput,
    disabled: readBooleanFieldFlag(field, helpMarker, 'disabled'),
    fieldId: field.id,
    options: readFieldOptionsFromDom(field, helpMarker),
    recordId: getDomRecordId(doc),
    recordType: getRecordHint(helpMarker),
    required: readBooleanFieldFlag(field, helpMarker, 'required'),
    text: resolveFieldDisplayText(field, helpMarker, readFieldText(field, helpMarker), value),
    value,
  };
}

function isSelectLikeField(field: NetSuiteFieldReference, helpMarker: HTMLElement): boolean {
  const fieldKind = field.fieldKind.toLowerCase();
  if (fieldKind === 'select' || fieldKind === 'multiselect') return true;
  const declaredType = getFieldDeclaredType(field, helpMarker);
  return declaredType === 'select' || declaredType === 'multiselect';
}

function getViewOptionsCacheKey(fieldId: string, currentUrl: string): string | undefined {
  const target = qualifyAdvancedFieldHelpTarget(currentUrl);
  if (!target.allowed || !target.url) return undefined;
  return `${normalizeFieldHelpTargetUrl(new URL(target.url))}\u0000${fieldId}`;
}

function cacheViewFieldOptions(key: string, options: FieldHelpOption[]): void {
  fieldHelpViewOptionsCache.delete(key);
  fieldHelpViewOptionsCache.set(key, options);
  while (fieldHelpViewOptionsCache.size > FIELD_HELP_VIEW_OPTIONS_CACHE_LIMIT) {
    const oldest = fieldHelpViewOptionsCache.keys().next().value as string | undefined;
    if (!oldest) break;
    fieldHelpViewOptionsCache.delete(oldest);
  }
}

function parseJsArrayLiteral(raw: string): string[] {
  const items: string[] = [];
  const tokenRegex = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+(?:\.\d+)?)|(null|undefined)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match[1] !== undefined) {
      items.push(match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
    } else if (match[2] !== undefined) {
      items.push(match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    } else if (match[3] !== undefined) {
      items.push(match[3]);
    } else if (match[4] !== undefined) {
      items.push('');
    }
  }
  return items;
}

function extractOptionsFromScriptContent(content: string, fieldId: string): FieldHelpOption[] {
  const options: FieldHelpOption[] = [];
  if (!content || !fieldId) return options;
  if (!content.includes(fieldId) && !content.includes(`inpt_${fieldId}`)) return options;

  const escaped = cssEscape(fieldId);
  const scriptBlockRegex = new RegExp(`(?:inpt_${escaped}|${escaped})(?:_fs)?_options\\s*=\\s*(\\[[\\s\\S]*?\\]);`, 'i');
  const blockMatch = content.match(scriptBlockRegex);
  if (blockMatch && blockMatch[1]) {
    const blockContent = blockMatch[1];
    const pairRegex = /\[\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+))\s*,\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+))\s*\]/g;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairRegex.exec(blockContent)) !== null && options.length < FIELD_HELP_MAX_OPTIONS) {
      const val = (pairMatch[1] !== undefined ? pairMatch[1] : pairMatch[2] !== undefined ? pairMatch[2] : pairMatch[3] ?? '').trim();
      const txt = (pairMatch[4] !== undefined ? pairMatch[4] : pairMatch[5] !== undefined ? pairMatch[5] : pairMatch[6] ?? val).trim();
      if (val || txt) {
        options.push({ value: val, text: txt || val });
      }
    }
    if (options.length === 0) {
      const rawItems = parseJsArrayLiteral(blockContent);
      if (rawItems.length >= 2) {
        const start = rawItems.length % 2 !== 0 ? 1 : 0;
        for (let i = start; i < rawItems.length - 1; i += 2) {
          const val = rawItems[i]?.trim();
          const txt = rawItems[i + 1]?.trim();
          if (val || txt) {
            options.push({ value: val, text: txt || val });
          }
        }
      }
    }
  }

  if (options.length === 0) {
    const addOptRegex = new RegExp(`(?:${escaped}|inpt_${escaped})\\.addOption\\(\\s*(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)"|(-?\\d+))\\s*,\\s*(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)"|(-?\\d+))`, 'g');
    let m: RegExpExecArray | null;
    while ((m = addOptRegex.exec(content)) !== null && options.length < FIELD_HELP_MAX_OPTIONS) {
      const optVal = (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] ?? '').trim();
      const optTxt = (m[4] !== undefined ? m[4] : m[5] !== undefined ? m[5] : m[6] ?? optVal).trim();
      if (optVal || optTxt) {
        options.push({ value: optVal, text: optTxt || optVal });
      }
    }
  }

  return options;
}

async function loadViewFieldOptionsFromEditPage(
  fieldId: string,
  currentUrl: string,
  signal: AbortSignal,
  isContentCurrent: () => boolean,
): Promise<FieldHelpOption[] | undefined> {
  if (!/^[a-z][a-z0-9_]{0,255}$/i.test(fieldId) || signal.aborted || !isContentCurrent()) return undefined;
  const target = qualifyAdvancedFieldHelpTarget(currentUrl);
  const route = target.url ? detectNetSuiteBusinessRoute(target.url) : undefined;
  if (!target.allowed || !target.url || route?.variant !== 'record-view' || !route.recordId) return undefined;

  const cacheKey = getViewOptionsCacheKey(fieldId, target.url);
  const cached = cacheKey && fieldHelpViewOptionsCache.get(cacheKey);
  if (cached) return cached.map((option) => ({ ...option }));

  const editUrl = new URL(target.url);
  editUrl.hash = '';
  editUrl.searchParams.set('e', 'T');
  const requestController = createFieldHelpController();
  const abortFromParent = (): void => requestController.abort();
  signal.addEventListener('abort', abortFromParent, { once: true });
  if (signal.aborted) requestController.abort();
  const timeoutId = scheduleFieldHelpTimeout(
    () => requestController.abort(),
    FIELD_HELP_VIEW_OPTIONS_FETCH_TIMEOUT_MS,
  );

  try {
    const response = await fetch(editUrl.href, {
      credentials: 'same-origin',
      redirect: 'follow',
      signal: requestController.signal,
    });
    const html = await readBoundedFieldHelpResponse(
      response,
      editUrl,
      'html',
      target.url,
      requestController.signal,
      FIELD_HELP_VIEW_OPTIONS_MAX_BYTES,
      true,
    );
    if (!html || signal.aborted || requestController.signal.aborted || !isContentCurrent()) return undefined;

    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const escaped = cssEscape(fieldId);
    const options: FieldHelpOption[] = [];

    // 1. Direct select element
    const directSelect = parsed.querySelector<HTMLSelectElement>(`select[name="${escaped}"], select#${escaped}`);
    if (directSelect) options.push(...readOptionsFromSelect(directSelect));

    // 2. Dropdown elements with data-options
    const dropdownNodes = parsed.querySelectorAll<HTMLElement>(
      [
        `.ns-dropdown[data-name="${escaped}"]`,
        `.ns-multi-dropdown[data-name="${escaped}"]`,
        `[data-name="${escaped}"][data-options]`,
        `[data-fieldid="${escaped}"][data-options]`,
        `#${escaped}_fs[data-options]`,
        `[data-name="${escaped}"][data-dropdown-options]`,
      ].join(',')
    );
    for (const node of dropdownNodes) {
      options.push(
        ...parseOptionsAttribute(node.getAttribute('data-options')),
        ...parseOptionsAttribute(node.getAttribute('data-dropdown-options')),
        ...parseOptionsAttribute(node.dataset.options),
      );
    }

    // 3. Look inside wrapper if found
    if (!options.length) {
      const wrapper = Array.from(parsed.querySelectorAll<HTMLElement>('.uir-field-wrapper[data-field-name], [data-nsps-type="field"][data-field-name]'))
        .find((candidate) => candidate.getAttribute('data-field-name') === fieldId);
      if (wrapper) {
        const select = wrapper.querySelector<HTMLSelectElement>('select');
        if (select) options.push(...readOptionsFromSelect(select));
        const dd = wrapper.querySelector<HTMLElement>('[data-options], [data-dropdown-options]');
        if (dd) {
          options.push(
            ...parseOptionsAttribute(dd.getAttribute('data-options')),
            ...parseOptionsAttribute(dd.getAttribute('data-dropdown-options')),
          );
        }
      }
    }

    // 4. Script tags for dropdown definitions
    if (!options.length) {
      const scripts = parsed.querySelectorAll('script');
      for (const s of scripts) {
        const content = s.textContent || '';
        const found = extractOptionsFromScriptContent(content, fieldId);
        if (found.length) {
          options.push(...found);
          break;
        }
      }
    }

    const bounded = dedupeOptions(options);
    if (cacheKey && bounded.length) cacheViewFieldOptions(cacheKey, bounded);
    return bounded;
  } catch {
    return undefined;
  } finally {
    clearFieldHelpTimeout(timeoutId);
    signal.removeEventListener('abort', abortFromParent);
    releaseFieldHelpController(requestController);
  }
}

export interface MachineAuditRow {
  date: string;
  fieldname: string;
  name: string;
  context: string;
  type: string;
  role: string;
  oldvalue: string;
  newvalue: string;
}

export interface SystemNotesPageOption {
  label: string;
  index: number;
  selected: boolean;
}

export interface MachineAuditResult {
  rows: MachineAuditRow[];
  pageIndex: number;
  totalPages: number;
  totalCount: number;
  pageLabel: string;
  hasMore: boolean;
  options: SystemNotesPageOption[];
}

export function parseSystemNotesPagination(responseText: string): {
  pageIndex: number;
  totalPages: number;
  totalCount: number;
  pageLabel: string;
  options: SystemNotesPageOption[];
} {
  const options: SystemNotesPageOption[] = [];
  const regex = /addSelectOption\s*\([^,]+,\s*[^,]+,\s*['"]([^'"]+)['"]\s*,\s*['"](-?\d+)['"]\s*,\s*(true|false)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(responseText)) !== null) {
    const label = match[1];
    const index = parseInt(match[2], 10);
    const selected = match[3] === 'true';
    if (index >= 0) {
      options.push({ label, index, selected });
    }
  }

  let selectedOpt = options.find((o) => o.selected);
  if (!selectedOpt && options.length > 0) {
    selectedOpt = options[0];
  }

  const pageIndex = selectedOpt ? selectedOpt.index : 0;
  const totalPages = Math.max(options.length, 1);
  const pageLabel = selectedOpt ? selectedOpt.label : '';

  let totalCount = 0;
  if (pageLabel) {
    const m = /\bof\s+(\d+)\b/i.exec(pageLabel);
    if (m) {
      totalCount = parseInt(m[1], 10);
    }
  }

  return {
    pageIndex,
    totalPages,
    totalCount,
    pageLabel,
    options,
  };
}

export async function fetchSublistMachineAuditHistory(
  currentUrl: string,
  fieldId: string,
  fieldLabel?: string,
  signal?: AbortSignal,
  pageIndex: number = 0,
): Promise<MachineAuditResult> {
  const emptyResult: MachineAuditResult = {
    rows: [],
    pageIndex: 0,
    totalPages: 1,
    totalCount: 0,
    pageLabel: '',
    hasMore: false,
    options: [],
  };
  if (!currentUrl || !fieldId) return emptyResult;

  let baseUri: URL;
  try {
    baseUri = new URL(currentUrl, typeof location !== 'undefined' ? location.href : 'https://system.netsuite.com');
  } catch {
    return emptyResult;
  }

  if (!baseUri.pathname.includes('/app/')) return emptyResult;

  const requestController = createFieldHelpController();
  const abortFromParent = () => requestController.abort();
  signal?.addEventListener('abort', abortFromParent, { once: true });
  const timeoutId = scheduleFieldHelpTimeout(() => requestController.abort(), 4000);

  try {
    const machineUrl = new URL(baseUri.toString());
    machineUrl.searchParams.set('machine', 'systemnotes');
    machineUrl.searchParams.set('q', 'systemnotesrange');
    machineUrl.searchParams.set('si', String(pageIndex));
    machineUrl.searchParams.set('si_searchid', '-2300');
    machineUrl.searchParams.set('si_sortcol', 'SystemNote_DATE_raw');
    machineUrl.searchParams.set('si_sortdir', 'DESC');
    machineUrl.searchParams.set('si_SystemNote_FIELD', fieldId.toUpperCase());
    if (pageIndex > 0) {
      machineUrl.searchParams.set('f', 'T');
    }
    machineUrl.searchParams.set('_', String(Date.now()));

    let response = await fetch(machineUrl.toString(), {
      credentials: 'same-origin',
      headers: { Accept: 'text/html,*/*' },
      signal: requestController.signal,
    });

    const results: MachineAuditRow[] = [];
    let paginationInfo = {
      pageIndex,
      totalPages: 1,
      totalCount: 0,
      pageLabel: '',
      options: [] as SystemNotesPageOption[],
    };

    if (response.ok) {
      const text = await response.text();
      if (text && (text.includes('systemnotes') || text.includes('machine'))) {
        paginationInfo = parseSystemNotesPagination(text);
        const parser = new DOMParser();
        const parsedDoc = parser.parseFromString(text, 'text/html');
        const domRows = parseSystemNoteRows(parsedDoc);
        if (domRows.length > 0) {
          for (const row of domRows) {
            results.push({
              date: row.date,
              name: row.user,
              context: row.context || '',
              type: row.type || '',
              role: row.context && row.type ? `${row.type} • ${row.context}` : row.context || row.type || '',
              fieldname: row.field || fieldId,
              oldvalue: row.oldValue,
              newvalue: row.newValue,
            });
          }
          return {
            rows: results,
            pageIndex: paginationInfo.pageIndex,
            totalPages: paginationInfo.totalPages,
            totalCount: paginationInfo.totalCount || results.length,
            pageLabel: paginationInfo.pageLabel,
            hasMore: paginationInfo.pageIndex < paginationInfo.totalPages - 1,
            options: paginationInfo.options,
          };
        }
      }
    }

    if (results.length === 0 && !requestController.signal.aborted) {
      machineUrl.searchParams.delete('si_SystemNote_FIELD');
      machineUrl.searchParams.set('_', String(Date.now()));

      response = await fetch(machineUrl.toString(), {
        credentials: 'same-origin',
        headers: { Accept: 'text/html,*/*' },
        signal: requestController.signal,
      });

      if (response.ok) {
        const text = await response.text();
        if (text && (text.includes('systemnotes') || text.includes('machine'))) {
          paginationInfo = parseSystemNotesPagination(text);
          const parser = new DOMParser();
          const parsedDoc = parser.parseFromString(text, 'text/html');
          const domRows = parseSystemNoteRows(parsedDoc);
          if (domRows.length > 0) {
            const normId = fieldId.toLowerCase();
            const normLabel = (fieldLabel || '').toLowerCase();
            const cleanId = normId.replace(/^custrecord_|^custbody_|^custentity_|^custcol_/, '');
            const filtered = domRows.filter((r) => {
              if (!r.field) return true;
              const f = r.field.toLowerCase().trim();
              return f === normId || f === normLabel || f === cleanId
                || f.includes(normLabel) || normLabel.includes(f)
                || (normId && f.includes(normId)) || (cleanId && f.includes(cleanId));
            });
            for (const row of filtered) {
              results.push({
                date: row.date,
                name: row.user,
                context: row.context || '',
                type: row.type || '',
                role: row.context && row.type ? `${row.type} • ${row.context}` : row.context || row.type || '',
                fieldname: row.field || fieldId,
                oldvalue: row.oldValue,
                newvalue: row.newValue,
              });
            }
          }
        }
      }
    }

    return {
      rows: results,
      pageIndex: paginationInfo.pageIndex,
      totalPages: paginationInfo.totalPages,
      totalCount: paginationInfo.totalCount || results.length,
      pageLabel: paginationInfo.pageLabel,
      hasMore: paginationInfo.pageIndex < paginationInfo.totalPages - 1,
      options: paginationInfo.options,
    };
  } catch {
    return emptyResult;
  } finally {
    clearFieldHelpTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromParent);
    releaseFieldHelpController(requestController);
  }
}

async function readFieldRuntimeFromPage(
  fieldId: string,
  currentUrl: string,
  sublistId?: string,
  lineIndex?: number,
  recordType?: string,
  recordId?: string,
): Promise<BridgeResult<FieldHelpRuntimeSnapshot>> {
  if (!isCurrentAdvancedFieldHelpTarget(currentUrl)) {
    return { ok: false, error: 'Advanced Field Help target changed before the runtime read.' };
  }
  const payload: { fieldId: string; sublistId?: string; lineIndex?: number; recordType?: string; recordId?: string } = { fieldId };
  if (sublistId) payload.sublistId = sublistId;
  if (lineIndex !== undefined) payload.lineIndex = lineIndex;
  if (recordType) payload.recordType = recordType;
  if (recordId) payload.recordId = recordId;
  const result = await runPageBridgeCommand<FieldHelpRuntimeSnapshot>('fieldHelpSnapshot', payload, 4500);
  if (!result.ok) return result;
  if (!isCurrentAdvancedFieldHelpTarget(currentUrl) || result.data.fieldId !== fieldId) {
    return { ok: false, error: 'Advanced Field Help runtime response did not match the current field target.' };
  }
  return {
    ok: true,
    data: {
      ...result.data,
      lineIndex: result.data.lineIndex,
      options: dedupeOptions(result.data.options).slice(0, FIELD_HELP_MAX_OPTIONS),
      recordId: result.data.recordId?.slice(0, 256),
      recordType: result.data.recordType?.slice(0, 256),
      sublistId: result.data.sublistId?.slice(0, 256),
      text: result.data.text.slice(0, FIELD_HELP_MAX_VALUE_LENGTH),
      value: result.data.value.slice(0, FIELD_HELP_MAX_VALUE_LENGTH),
    },
  };
}

interface FieldHelpWriteOptions {
  beforeDisabled?: boolean;
  beforeRequired?: boolean;
  beforeValue?: string;
  contextUrl?: string;
  isCurrent?: () => boolean;
  leaseOwner?: FieldHelpLeaseOwner;
}
type AuditedFieldHelpResult<T> = BridgeResult<T> & { auditPending?: boolean };

export function hashAdvancedFieldHelpValue(fieldId: string, value: string, text = ''): string {
  return sha256Hex16(`${fieldId}\n${value}\n${text}`);
}

function classifyFieldHelpAuditStatus(result: BridgeResult<unknown>): HighRiskAuditFinalStatusV2 {
  if (result.ok) return 'success';
  if (/timed out|timeout/i.test(result.error || '')) return 'timeout';
  return 'error';
}

export function buildFieldHelpHighRiskAuditInput(
  operation: FieldHelpWriteOperation,
  status: HighRiskAuditFinalStatusV2,
  contextUrl: string,
  result?: FieldHelpWriteResult,
  role?: string,
): CreateHighRiskAuditEntryV2Input {
  const beforeValue =
    operation.kind === 'fieldHelpSetValue'
      ? operation.beforeValue ?? (result?.kind === 'fieldHelpSetValue' ? result.beforeValue : undefined)
      : operation.kind === 'fieldHelpSetMandatory'
        ? operation.beforeRequired ?? (result?.kind === 'fieldHelpSetMandatory' ? result.beforeRequired : undefined)
        : operation.beforeDisabled ?? (result?.kind === 'fieldHelpSetDisabled' ? result.beforeDisabled : undefined);
  const afterValue =
    operation.kind === 'fieldHelpSetValue'
      ? { text: operation.text ?? '', value: operation.value }
      : operation.kind === 'fieldHelpSetMandatory'
        ? operation.required
        : operation.disabled;
  const actionId = operation.kind === 'fieldHelpSetValue'
    ? 'set-live-value'
    : operation.kind === 'fieldHelpSetMandatory'
      ? 'set-mandatory'
      : 'set-disabled';

  return {
    actionId,
    featureId: 'advanced-field-help-panel',
    operation: operation.kind,
    pageUrl: contextUrl,
    result: status === 'success'
      ? 'Field help change applied.'
      : status === 'timeout'
        ? 'Field help change timed out.'
        : 'Field help change failed.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: sha256AuditHash({
          afterValue,
          beforeValue: beforeValue ?? 'unknown',
          fieldId: operation.fieldId,
          kind: operation.kind,
        }),
        marker: `field:${operation.fieldId}`,
      },
    },
    status,
    target: operation.fieldId,
    targetUrl: operation.url ?? contextUrl,
  };
}

async function runAuditedFieldHelpWrite<T extends FieldHelpWriteOperation>(
  operation: T,
  contextUrl: string,
  timeoutMs: number,
  ownerIsCurrent: () => boolean = () => true,
  leaseOwner?: FieldHelpLeaseOwner,
): Promise<AuditedFieldHelpResult<FieldHelpWriteResult>> {
  const target = qualifyAdvancedFieldHelpTarget(contextUrl);
  if (!target.allowed || !target.url) {
    return { ok: false, error: target.reason || 'Advanced Field Help target is unavailable.' };
  }
  if (!/^[a-z][a-z0-9_]{0,255}$/i.test(operation.fieldId)) {
    return { ok: false, error: 'Advanced Field Help requires a valid field ID.' };
  }
  const correlatedOperation = { ...operation, url: target.url } as T;
  const role = buildFeatureExclusionContext(target.url, document).role;
  const root = document.documentElement;
  const capturedUrl = location.href;
  const control = document.getElementById(operation.fieldId) ?? document.querySelector(`[name="${operation.fieldId}"]`) ?? findNamedInput(document, operation.fieldId);
  const isCurrent = () => ownerIsCurrent() && document.documentElement === root && urlsMatch(location.href, capturedUrl)
    && buildFeatureExclusionContext(target.url!, document).role === role
    && (document.getElementById(operation.fieldId) ?? document.querySelector(`[name="${operation.fieldId}"]`) ?? findNamedInput(document, operation.fieldId)) === control
    && (!control || control.isConnected);
  if (!isCurrent()) return { ok: false, error: 'Field Help target is no longer current.' };
  const issuedAt = Date.now();
  const lease = registerFieldHelpLease(operation.fieldId, target.url, leaseOwner ?? { root: document.documentElement, signal: new AbortController().signal, isCurrent });
  if (!lease) return { ok: false, error: 'Field Help lifetime could not be created. No write was dispatched.' };
  const preparedIntent = buildFieldHelpHighRiskAuditInput(correlatedOperation, 'error', target.url, undefined, role);
  preparedIntent.safeguards!.payload.hash = fieldHelpPayloadHash(correlatedOperation);
  const { result: _result, status: _status, ...intentInput } = preparedIntent;
  let intent: Awaited<ReturnType<typeof beginHighRiskAction>>;
  try {
    intent = await beginHighRiskAction(intentInput);
  } catch {
    lease.revoke();
    return { ok: false, error: 'Field change was not started because its audit intent could not be stored.' };
  }

  let result: BridgeResult<FieldHelpWriteResult>;
  try {
    const scoped: FieldHelpScopedWriteOperation = { kind: 'fieldHelpScopedWrite', phase: 'execute', featureId: 'advanced-field-help-panel',
      leaseId: lease.leaseId, markerId: lease.markerId, intentId: intent.id, issuedAt, expiresAt: issuedAt + 5000,
      payloadHash: fieldHelpPayloadHash(correlatedOperation), url: target.url, mutation: correlatedOperation };
    result = isCurrent() && Date.now() < scoped.expiresAt
      ? await runRecordWriteOperation(scoped, timeoutMs) as BridgeResult<FieldHelpWriteResult>
      : { ok: false, error: 'Field Help target changed while its audit intent was stored. No write was dispatched.' };
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    lease.revoke();
  }
  const status = classifyFieldHelpAuditStatus(result);
  const finalInput = buildFieldHelpHighRiskAuditInput(
    correlatedOperation,
    status,
    target.url,
    result.ok ? result.data : undefined,
    role,
  );
  finalInput.safeguards!.payload.hash = fieldHelpPayloadHash(correlatedOperation);
  if (!result.ok) finalInput.result = result.error;
  try {
    await completeHighRiskAction(intent, {
      result: finalInput.result,
      safeguards: finalInput.safeguards,
      status,
    });
  } catch {
    // The durable intent remains authoritative; finalization must not hide the business result.
    return { ...result, auditPending: true };
  }
  return result;
}

export async function setAdvancedFieldHelpLiveValue(
  fieldId: string,
  value: string,
  text = '',
  options: FieldHelpWriteOptions = {},
): Promise<AuditedFieldHelpResult<LiveFieldSetResult>> {
  if (value.length > FIELD_HELP_MAX_VALUE_LENGTH || text.length > FIELD_HELP_MAX_OPTION_TEXT_LENGTH) {
    return { ok: false, error: 'Advanced Field Help value exceeded the allowed boundary.' };
  }
  const contextUrl = options.contextUrl || location.href;
  const valueHash = hashAdvancedFieldHelpValue(fieldId, value, text);
  const operation: FieldHelpWriteOperation = {
    beforeValue: options.beforeValue,
    fieldId,
    kind: 'fieldHelpSetValue',
    text,
    url: contextUrl,
    value,
    valueHash,
  };
  return runAuditedFieldHelpWrite(operation, contextUrl, 6000, options.isCurrent, options.leaseOwner) as Promise<BridgeResult<LiveFieldSetResult>>;
}

export async function setAdvancedFieldHelpMandatory(
  fieldId: string,
  required: boolean,
  options: FieldHelpWriteOptions = {},
): Promise<AuditedFieldHelpResult<LiveFieldFlagResult>> {
  const contextUrl = options.contextUrl || location.href;
  const operation: FieldHelpWriteOperation = {
    beforeRequired: options.beforeRequired,
    fieldId,
    kind: 'fieldHelpSetMandatory',
    required,
    url: contextUrl,
  };
  return runAuditedFieldHelpWrite(operation, contextUrl, 4500, options.isCurrent, options.leaseOwner) as Promise<BridgeResult<LiveFieldFlagResult>>;
}

export async function setAdvancedFieldHelpDisabled(
  fieldId: string,
  disabled: boolean,
  options: FieldHelpWriteOptions = {},
): Promise<AuditedFieldHelpResult<LiveFieldFlagResult>> {
  const contextUrl = options.contextUrl || location.href;
  const operation: FieldHelpWriteOperation = {
    beforeDisabled: options.beforeDisabled,
    disabled,
    fieldId,
    kind: 'fieldHelpSetDisabled',
    url: contextUrl,
  };
  return runAuditedFieldHelpWrite(operation, contextUrl, 4500, options.isCurrent, options.leaseOwner) as Promise<BridgeResult<LiveFieldFlagResult>>;
}

function appendAdvancedFieldHelpStyles(root: ShadowRoot): void {
  const style = root.ownerDocument.createElement('style');
  style.setAttribute('data-nsp-advanced-field-help-shadow-style', '');
  style.textContent = advancedFieldHelpCss;
  root.append(style);
}

function setStatus(status: HTMLElement, message: string | (() => string), tone: 'neutral' | 'success' | 'error' = 'neutral'): void {
  status.classList.toggle('is-success', tone === 'success');
  status.classList.toggle('is-error', tone === 'error');
  const render = typeof message === 'function' ? message : () => message;
  fieldHelpStatusMessages.set(status, render);
  status.textContent = render();
}

type FieldHelpClipboardRead = { kind: 'read'; text: string }
  | { kind: 'unavailable' | 'denied' | 'failed' | 'timeout' | 'aborted' };

function readFieldHelpClipboard(ownerDocument: Document, signal: AbortSignal): Promise<FieldHelpClipboardRead> {
  const ownerWindow = ownerDocument.defaultView;
  if (signal.aborted) return Promise.resolve({ kind: 'aborted' });
  let clipboard: Clipboard | undefined;
  try { clipboard = ownerWindow?.navigator.clipboard; }
  catch { return Promise.resolve({ kind: 'unavailable' }); }
  if (!ownerWindow || typeof clipboard?.readText !== 'function') return Promise.resolve({ kind: 'unavailable' });
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId: number | undefined;
    const finish = (result: FieldHelpClipboardRead): void => {
      if (settled) return;
      settled = true;
      clearFieldHelpTimeout(timeoutId, ownerWindow);
      signal.removeEventListener('abort', abort);
      resolve(result);
    };
    const abort = (): void => finish({ kind: 'aborted' });
    signal.addEventListener('abort', abort, { once: true });
    timeoutId = scheduleFieldHelpTimeout(() => finish({ kind: 'timeout' }), FIELD_HELP_PASTE_TIMEOUT_MS, ownerWindow);
    // The browser read itself cannot be revoked. Only the wait and local UI
    // ownership end; a late browser resolution is consumed without side effects.
    try {
      Promise.resolve(clipboard.readText()).then(
        text => finish({ kind: 'read', text }),
        error => finish({ kind: error && typeof error === 'object' && error.name === 'NotAllowedError' ? 'denied' : 'failed' }),
      );
    } catch (error) {
      finish({ kind: error && typeof error === 'object' && 'name' in error && error.name === 'NotAllowedError' ? 'denied' : 'failed' });
    }
  });
}

async function copyAdvancedFieldHelpText(
  text: string,
  ownerDocument: Document,
  status: HTMLElement,
  button: HTMLButtonElement,
  label: string | (() => string),
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted || button.getAttribute('aria-busy') === 'true') return;
  const originalLabel = button.textContent || t('advancedFieldHelpCopy', 'Copy');
  setButtonBusy(button, t('advancedFieldHelpCopying', 'Copying…'));
  const labelText = () => typeof label === 'function' ? label() : label;
  setStatus(status, () => translate('advancedFieldHelpCopyPending', { params: { label: labelText() } }));
  try {
    await copyTextToClipboard(text, ownerDocument, { allowFallback: false, signal, timeoutMs: FIELD_HELP_COPY_TIMEOUT_MS });
    if (signal?.aborted || !status.isConnected) return;
    setStatus(status, () => translate('advancedFieldHelpCopyDone', { params: { label: labelText() } }), 'success');
  } catch {
    if (signal?.aborted || !status.isConnected) return;
    setStatus(status, () => t('advancedFieldHelpCopyFailed', 'Copy failed. Clipboard access is unavailable.'), 'error');
  } finally {
    if (!signal?.aborted && button.isConnected) restoreButton(button, button.dataset.nspAfhI18n
      ? t(button.dataset.nspAfhI18n, button.dataset.nspAfhFallback || originalLabel) : originalLabel);
  }
}

function appendFieldRow(
  parent: HTMLElement,
  label: string,
  value: string,
  isCode = false,
): { row: HTMLElement; valueNode: HTMLElement } {
  const ownerDocument = parent.ownerDocument;
  const row = ownerDocument.createElement('div');
  row.className = 'nsp-afh__field-row';
  const labelNode = ownerDocument.createElement('span');
  labelNode.className = 'nsp-afh__field-label';
  const labelKey = 'advancedFieldHelp' + label.replace(/\s+(.)/g, (_match, char: string) => char.toUpperCase());
  fieldHelpText(labelNode, labelKey, label);
  const valueNode = ownerDocument.createElement('strong');
  valueNode.className = isCode ? 'nsp-afh__field-value is-code' : 'nsp-afh__field-value';
  valueNode.textContent = value || t('advancedFieldHelpEmpty', '(empty)');
  row.append(labelNode, valueNode);
  parent.append(row);
  return { row, valueNode };
}

interface BooleanToggleControl {
  falseButton: HTMLButtonElement;
  root: HTMLElement;
  trueButton: HTMLButtonElement;
}

function createBooleanToggleControl(
  ownerDocument: Document,
  label: string,
  testId: string,
): BooleanToggleControl {
  const root = ownerDocument.createElement('div');
  root.className = 'nsp-afh__flag-toggle';
  root.dataset.testid = testId;

  const labelNode = ownerDocument.createElement('span');
  labelNode.className = 'nsp-afh__flag-label';
  labelNode.textContent = label;

  const segmented = ownerDocument.createElement('span');
  segmented.className = 'nsp-afh__segmented';
  segmented.setAttribute('role', 'group');
  segmented.setAttribute('aria-label', label);

  const trueButton = createRedwoodButton(ownerDocument, { label: 'T', className: 'nsp-afh__toggle-option' });
  trueButton.dataset.testid = `${testId}-true`;
  trueButton.setAttribute('aria-label', `${label}: true`);

  const falseButton = createRedwoodButton(ownerDocument, { label: 'F', className: 'nsp-afh__toggle-option' });
  falseButton.dataset.testid = `${testId}-false`;
  falseButton.setAttribute('aria-label', `${label}: false`);

  segmented.append(trueButton, falseButton);
  root.append(labelNode, segmented);
  return { falseButton, root, trueButton };
}

function refreshBooleanToggleControl(control: BooleanToggleControl, key: string, fallback: string): void {
  const label = t(key, fallback);
  control.root.querySelector<HTMLElement>('.nsp-afh__flag-label')!.textContent = label;
  control.root.querySelector('[role="group"]')?.setAttribute('aria-label', label);
  control.trueButton.setAttribute('aria-label', label + ': ' + t('advancedFieldHelpTrue', 'true'));
  control.falseButton.setAttribute('aria-label', label + ': ' + t('advancedFieldHelpFalse', 'false'));
}

function updateBooleanToggleControl(
  control: BooleanToggleControl,
  value: boolean | undefined,
  canSet: boolean | undefined,
  busy = false,
): void {
  for (const [button, buttonValue] of [
    [control.trueButton, true],
    [control.falseButton, false],
  ] as const) {
    button.classList.toggle('is-active', value === buttonValue);
    button.setAttribute('aria-pressed', value === buttonValue ? 'true' : 'false');
    button.disabled = busy || !canSet || value === buttonValue;
    button.toggleAttribute('aria-busy', busy);
  }
}

function isCurrentOption(option: FieldHelpOption, currentValue: string): boolean {
  if (option.value === currentValue) return true;
  return currentValue.split(/\s*,\s*/).filter(Boolean).includes(option.value);
}

function updateOptionsTable(
  tableBody: HTMLElement,
  options: readonly FieldHelpOption[],
  currentValue: string,
  canSetValue: boolean,
  showActions: boolean,
  onSelect: (option: FieldHelpOption, button: HTMLButtonElement) => void,
): void {
  tableBody.textContent = '';
  const ownerDocument = tableBody.ownerDocument;
  for (const option of options) {
    const row = ownerDocument.createElement('tr');
    const isCurrent = isCurrentOption(option, currentValue);
    if (isCurrent) row.className = 'is-current';
    const valueCell = ownerDocument.createElement('td');
    valueCell.className = 'nsp-afh__option-value';
    valueCell.textContent = option.value || t('advancedFieldHelpEmpty', '(empty)');
    const textCell = ownerDocument.createElement('td');
    textCell.textContent = option.text || t('advancedFieldHelpEmpty', '(empty)');
    row.append(valueCell, textCell);
    if (showActions) {
      const actionCell = ownerDocument.createElement('td');
      actionCell.className = 'nsp-afh__option-action';
      const button = createRedwoodButton(ownerDocument, {
        label: translate(isCurrent ? 'advancedFieldHelpCurrent' : 'advancedFieldHelpSet'),
        disabled: isCurrent || !canSetValue,
      });
      button.dataset.current = String(isCurrent);
      button.setAttribute('aria-label', translate(isCurrent ? 'advancedFieldHelpCurrentOption' : 'advancedFieldHelpSetOption', {
        params: { option: option.text || option.value },
      }));
      button.addEventListener('click', () => onSelect(option, button));
      actionCell.append(button);
      row.append(actionCell);
    }
    tableBody.append(row);
  }
}

export function renderAdvancedFieldHelpRedwoodPopup(
  ownerDocument: Document,
  field: NetSuiteFieldReference,
  helpMarker: HTMLElement,
  context: FeatureContext,
  nativeContent: NativeFieldHelpContent = { helpText: '', title: 'Field Help' },
  options: { readOnly?: boolean } = {},
): HTMLElement {
  const contextUrl = context.url || location.href;
  const runtime = buildInitialRuntimeSnapshot(field, helpMarker);
  const fieldDocument = field.labelElement.ownerDocument;
  // Page transports currently address this window, never an embedded form.
  // Keep iframe fields inspectable without borrowing capabilities from the host.
  const fieldTarget = resolveFeatureContentTarget(context, fieldDocument, () => true);
  const fieldRoot = fieldDocument.documentElement;
  const fieldControl = field.valueElement;
  const capturedControl = fieldDocument.getElementById(field.id);
  const fieldRole = buildFeatureExclusionContext(contextUrl, fieldDocument).role;
  const fieldFrame = fieldDocument.defaultView?.frameElement;
  const popupIsCurrent = () => isCurrentAdvancedFieldHelpTarget(contextUrl)
    && !context.scope?.signal.aborted
    && fieldDocument.documentElement === fieldRoot
    && fieldDocument.getElementById(field.id) === capturedControl
    && (!fieldControl || fieldControl.isConnected)
    && buildFeatureExclusionContext(contextUrl, fieldDocument).role === fieldRole
    && (!fieldFrame || (fieldFrame.isConnected && 'contentDocument' in fieldFrame && fieldFrame.contentDocument === fieldDocument))
    && field.labelElement.isConnected
    && fieldTarget.liveUrl() === fieldTarget.expectedUrl
    && (!context.uiAdapter || context.uiAdapter.contentDocument === fieldDocument);
  const route = context.pageContext?.route ?? context.uiAdapter?.pageContext?.route ?? detectNetSuiteBusinessRoute(contextUrl);
  // A read-only field on an edit form is not a view page. A setter is a runtime
  // capability, never inferred from the presence/absence of a DOM input.
  const isViewMode = !options.readOnly && fieldDocument === document && route.variant === 'record-view' && Boolean(route.recordId);
  const readOnly = Boolean(options.readOnly || fieldDocument !== document || isViewMode);
  // A native View popup can safely read the same field snapshot as Edit. Explicit
  // Workbench inspection and iframe fields still avoid a window-scoped transport.
  const canReadRuntime = !options.readOnly && fieldDocument === document;
  runtime.canSetValue = false;
  runtime.canSetDisabled = false;
  runtime.canSetMandatory = false;
  let setterChecked = false;
  let popupWriteBusy = false;
  const source = getFieldSource(field.id);
  const fieldTitle = field.label.replace(/\s*\*$/, '').trim() || field.id;
  const fieldIdText = nativeContent.fieldIdText || field.id;

  const host = ownerDocument.createElement('div');
  host.setAttribute(FIELD_HELP_NATIVE_BLOCK_ATTR, '1');
  if (options.readOnly) host.setAttribute('data-nsp-afh-inspection', '1');
  host.setAttribute('data-nsp-shadow-surface', 'advanced-field-help-panel');
  const shadowRoot = host.attachShadow({ mode: 'open' });
  const primitives = ownerDocument.createElement('style');
  primitives.textContent = redwoodPrimitiveCss;
  shadowRoot.append(primitives);
  appendAdvancedFieldHelpStyles(shadowRoot);
  const section = ownerDocument.createElement('section');
  section.setAttribute('aria-label', `Advanced field help for ${field.id}`);
  section.className = 'nsp-afh';
  section.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (target?.closest?.('a') && !popupIsCurrent()) event.preventDefault();
  }, true);
  const activityController = options.readOnly ? new AbortController() : createFieldHelpController();
  bindShadowTheme(host, activityController.signal);
  const abortPopup = (): void => activityController.abort();
  context.scope?.signal.addEventListener('abort', abortPopup, { once: true });
  if (context.scope?.signal.aborted) abortPopup();
  // Native help may itself be hosted inside an iframe. Removing its parent
  // iframe does not necessarily produce a mutation in the inner document.
  const lifetimeDocuments = new Set<Document>([ownerDocument]);
  const lifetimeFrames: Element[] = [];
  let lifetimeDocument = ownerDocument;
  try {
    while (lifetimeDocument.defaultView?.frameElement) {
      const frame = lifetimeDocument.defaultView.frameElement;
      lifetimeFrames.push(frame);
      lifetimeDocument = frame.ownerDocument;
      if (lifetimeDocuments.has(lifetimeDocument)) break;
      lifetimeDocuments.add(lifetimeDocument);
    }
  } catch { /* Inaccessible ancestors are covered by the owning feature scope. */ }
  const lifetimeId = ++fieldHelpPopupSequence;
  const removeLifetimeWatches = [...lifetimeDocuments].map((doc, index) =>
    subscribeDomMutations(`advanced-field-help-popup:${lifetimeId}:${index}`, () => {
      if (!host.isConnected || !popupIsCurrent() || lifetimeFrames.some((frame) => !frame.isConnected)) abortPopup();
    }, doc));
  const removeLifetimeWatch = (): void => { for (const remove of removeLifetimeWatches) remove(); };
  activityController.signal.addEventListener('abort', () => {
    removeLifetimeWatch();
    context.scope?.signal.removeEventListener('abort', abortPopup);
  }, { once: true });

  const banner = ownerDocument.createElement('div');
  banner.className = 'nsp-afh__banner';

  const titleWrap = ownerDocument.createElement('div');
  titleWrap.className = 'nsp-afh__banner-copy';
  const eyebrow = ownerDocument.createElement('div');
  eyebrow.className = 'nsp-afh__eyebrow';
  fieldHelpText(eyebrow, 'advancedFieldHelpEyebrow', 'RaccoDeck Advanced');
  eyebrow.style.display = 'none';

  const title = ownerDocument.createElement('h2');
  title.className = 'nsp-afh__title';
  title.textContent = fieldTitle;

  const idChip = ownerDocument.createElement('div');
  idChip.className = 'nsp-afh__field-id-chip';
  idChip.title = t('advancedFieldHelpCopyId', 'Copy Field ID');

  const idTag = ownerDocument.createElement('span');
  idTag.className = 'nsp-afh__badge-tag nsp-afh__id-tag';
  idTag.textContent = 'ID';

  const scriptId = ownerDocument.createElement('code');
  scriptId.className = 'nsp-afh__script-id';
  scriptId.textContent = fieldIdText;

  idChip.append(idTag, scriptId);

  const statusRegion = createStatusRegion({ className: 'nsp-afh__status', document: ownerDocument });
  const status = statusRegion.element;
  const clipboardPasteBindings: Array<() => void> = [];
  const refreshClipboardPasteButtons = (): void => { for (const refresh of clipboardPasteBindings) refresh(); };
  const bindClipboardPaste = (
    button: HTMLButtonElement,
    control: HTMLInputElement | HTMLTextAreaElement,
    revision: () => number,
    canPaste: () => boolean,
  ): void => {
    const controlDocument = control.ownerDocument;
    const controlWindow = controlDocument.defaultView;
    const controlRoot = controlDocument.documentElement;
    const ownerFrames = lifetimeFrames.map(frame => ({ frame, document: 'contentDocument' in frame ? frame.contentDocument : undefined }));
    let pending: AbortController | undefined;
    let dispatchingInput = false;
    const current = (): boolean => !activityController.signal.aborted && section.isConnected && host.isConnected
      && popupIsCurrent() && control.ownerDocument === controlDocument && button.ownerDocument === controlDocument
      && controlDocument.documentElement === controlRoot && controlDocument.defaultView === controlWindow
      && ownerFrames.every(({ frame, document }) => frame.isConnected && 'contentDocument' in frame && frame.contentDocument === document)
      && control.isConnected && button.isConnected
      && shadowRoot.querySelector(`[data-testid="${control.dataset.testid}"]`) === control;
    const allowed = (): boolean => current() && canPaste() && !popupWriteBusy
      && !(fieldHelpWriteInFlight && !fieldHelpWriteInFlight.signal.aborted);
    const refresh = (): void => {
      if (pending && !allowed()) pending.abort();
      button.disabled = Boolean(pending) || !allowed();
    };
    clipboardPasteBindings.push(refresh);
    const changed = (): void => {
      if (!pending || dispatchingInput) return;
      pending.abort();
      if (current()) setStatus(status, () => t('advancedFieldHelpPasteInterrupted', 'The editor changed while reading clipboard. Paste again to use the current text.'));
    };
    control.addEventListener('input', changed);
    activityController.signal.addEventListener('abort', () => {
      pending?.abort();
      control.removeEventListener('input', changed);
      refresh();
    }, { once: true });
    button.dataset.nspAfhBusyI18n = 'advancedFieldHelpPastePending';
    button.dataset.nspAfhBusyFallback = 'Reading clipboard…';
    button.addEventListener('click', async () => {
      if (pending || button.disabled || !allowed()) return;
      const capturedRevision = revision();
      const capturedValue = control.value;
      const request = new AbortController();
      pending = request;
      setButtonBusy(button, t('advancedFieldHelpPastePending', 'Reading clipboard…'));
      setStatus(status, () => t('advancedFieldHelpPastePending', 'Reading clipboard…'));
      try {
        const result = await readFieldHelpClipboard(controlDocument, request.signal);
        if (request.signal.aborted || pending !== request || !allowed()
          || revision() !== capturedRevision || control.value !== capturedValue) return;
        if (result.kind !== 'read') {
          if (result.kind === 'aborted') return;
          const messages = {
            unavailable: ['advancedFieldHelpPasteUnavailable', 'Clipboard reading is unavailable. The editor was unchanged.'],
            denied: ['advancedFieldHelpPasteDenied', 'Clipboard access was denied. The editor was unchanged.'],
            failed: ['advancedFieldHelpPasteFailed', 'Clipboard reading failed. The editor was unchanged.'],
            timeout: ['advancedFieldHelpPasteTimeout', 'Clipboard reading timed out. The editor was unchanged.'],
          } as const;
          const message = messages[result.kind];
          setStatus(status, () => t(message[0], message[1]), 'error');
          return;
        }
        if (!result.text) {
          setStatus(status, () => t('advancedFieldHelpPasteEmpty', 'Clipboard is empty. The editor was unchanged.'));
          return;
        }
        control.value = result.text;
        dispatchingInput = true;
        try {
          const InputEvent = controlWindow?.Event ?? Event;
          control.dispatchEvent(new InputEvent('input', { bubbles: true }));
        } finally { dispatchingInput = false; }
        // The owned input listener increments the revision once. A synchronous
        // native/extension listener may replace or edit it during dispatch.
        if (request.signal.aborted || pending !== request || !allowed()
          || revision() !== capturedRevision + 1 || control.value !== result.text) return;
        control.focus();
        setStatus(status, () => t('advancedFieldHelpPasteDone', 'Clipboard text pasted into the editor.'), 'success');
      } finally {
        if (pending === request) pending = undefined;
        restoreButton(button, t('advancedFieldHelpPaste', 'Paste from clipboard'));
        refresh();
      }
    });
  };

  const copyId = createRedwoodButton(ownerDocument, { label: '', icon: 'copy', iconOnly: true });
  copyId.dataset.testid = 'advanced-field-help-copy-id';
  fieldHelpText(copyId, 'advancedFieldHelpCopyId', 'Copy Field ID');
  copyId.addEventListener('click', (e) => {
    e.stopPropagation();
    void copyAdvancedFieldHelpText(field.id, ownerDocument, status, copyId, () => t('advancedFieldHelpFieldId', 'Field ID'), activityController.signal);
  });
  idChip.append(copyId);
  idChip.addEventListener('click', () => {
    copyId.click();
  });

  titleWrap.append(eyebrow, title, idChip);

  const copyValue = createRedwoodButton(ownerDocument, { label: '', icon: 'copy', iconOnly: true });
  copyValue.dataset.testid = 'advanced-field-help-copy-value';
  fieldHelpText(copyValue, 'advancedFieldHelpCopyValue', 'Copy Value');
  copyValue.addEventListener('click', () => {
    void copyAdvancedFieldHelpText(runtime.value, ownerDocument, status, copyValue, () => t('advancedFieldHelpFieldValue', 'Field value'), activityController.signal);
  });

  const copyText = createRedwoodButton(ownerDocument, { label: '', icon: 'copy', iconOnly: true });
  copyText.dataset.testid = 'advanced-field-help-copy-text';
  fieldHelpText(copyText, 'advancedFieldHelpCopyText', 'Copy Text');
  copyText.addEventListener('click', () => {
    void copyAdvancedFieldHelpText(runtime.text || runtime.value, ownerDocument, status, copyText, () => t('advancedFieldHelpFieldText', 'Field text'), activityController.signal);
  });

  const body = ownerDocument.createElement('div');
  body.className = 'nsp-afh__body';

  const helpPanel = ownerDocument.createElement('article');
  helpPanel.className = 'nsp-afh__panel';
  const helpPanelHeader = ownerDocument.createElement('div');
  helpPanelHeader.className = 'nsp-afh__panel-header';
  const helpPanelTitle = ownerDocument.createElement('div');
  helpPanelTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(helpPanelTitle, 'advancedFieldHelpNativeHelp', 'Native help');
  helpPanelHeader.append(helpPanelTitle);
  if (nativeContent.customizeAction) helpPanelHeader.append(nativeContent.customizeAction);

  const helpText = ownerDocument.createElement('div');
  helpText.className = nativeContent.helpText ? 'nsp-afh__native-help' : 'nsp-afh__native-help is-empty';
  if (nativeContent.helpText) helpText.textContent = nativeContent.helpText;
  else fieldHelpText(helpText, 'advancedFieldHelpHelpMissing', 'No native help text was captured for this field.');
  helpPanel.append(helpPanelHeader, helpText);

  const inspector = ownerDocument.createElement('aside');
  inspector.className = 'nsp-afh__inspector';
  const inspectorHeader = ownerDocument.createElement('div');
  inspectorHeader.className = 'nsp-afh__panel-header';
  const inspectorTitle = ownerDocument.createElement('div');
  inspectorTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(inspectorTitle, 'advancedFieldHelpTechnicalDetails', 'Technical details');
  inspectorHeader.append(inspectorTitle);

  const details = ownerDocument.createElement('div');
  details.className = 'nsp-afh__field-list';
  const targetUrl = resolveRecordTargetUrl(field.id, ownerDocument);
  const { valueNode } = appendFieldRow(details, 'Value', runtime.value, true);
  if (targetUrl && /^[1-9]\d*$/.test(runtime.value.trim())) {
    const link = ownerDocument.createElement('a');
    link.className = 'nsp-afh__link';
    link.href = buildRecordTargetHref(targetUrl, runtime.value);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = runtime.value;
    link.title = t('advancedFieldHelpOpenTargetRecord', 'Open target record');
    valueNode.replaceChildren(link);
  }
  const { valueNode: textNode } = appendFieldRow(details, 'Text', runtime.text);
  const { valueNode: sourceNode } = appendFieldRow(details, 'Source', source);
  appendFieldRow(details, 'Type', getFieldDeclaredType(field, helpMarker) || field.fieldKind);
  const { valueNode: recordNode } = appendFieldRow(
    details,
    'Record',
    resolveEffectiveRecordType(contextUrl, fieldDocument, helpMarker, runtime.recordType, route.recordType) || 'Unknown',
  );
  const sublistCtx = detectSublistContext(field.valueElement || helpMarker || field.labelElement);
  let sublistNode: HTMLElement | undefined;
  let lineNode: HTMLElement | undefined;
  if (sublistCtx.sublistId) {
    sublistNode = appendFieldRow(details, 'Sublist', sublistCtx.sublistId).valueNode;
  }
  if (sublistCtx.lineIndex !== undefined) {
    lineNode = appendFieldRow(details, 'Line', String(sublistCtx.lineIndex + 1)).valueNode;
  }
  const booleanDetailText = (value: boolean | undefined): string => value === undefined
    ? t('advancedFieldHelpUnknown', 'Unknown')
    : t(value ? 'advancedFieldHelpTrue' : 'advancedFieldHelpFalse', value ? 'true' : 'false');
  const requiredReadOnlyNode = readOnly
    ? appendFieldRow(details, 'Mandatory', booleanDetailText(runtime.required)).valueNode
    : undefined;
  const disabledReadOnlyNode = readOnly
    ? appendFieldRow(details, 'Disabled', booleanDetailText(runtime.disabled)).valueNode
    : undefined;
  const updateReadOnlyDetails = (): void => {
    if (requiredReadOnlyNode) requiredReadOnlyNode.textContent = booleanDetailText(runtime.required);
    if (disabledReadOnlyNode) disabledReadOnlyNode.textContent = booleanDetailText(runtime.disabled);
    const effectiveSublist = runtime.sublistId || sublistCtx.sublistId;
    if (effectiveSublist) {
      if (!sublistNode) sublistNode = appendFieldRow(details, 'Sublist', effectiveSublist).valueNode;
      else sublistNode.textContent = effectiveSublist;
    }
    const effectiveLine = runtime.lineIndex ?? sublistCtx.lineIndex;
    if (effectiveLine !== undefined) {
      if (!lineNode) lineNode = appendFieldRow(details, 'Line', String(effectiveLine + 1)).valueNode;
      else lineNode.textContent = String(effectiveLine + 1);
    }
  };
  const relationLocaleBindings: (() => void)[] = [];
  if (source === 'custom') {
    const { valueNode: categoryNode } = appendFieldRow(details, 'Custom type', inferCustomFieldCategory(field.id));
    relationLocaleBindings.push(() => { categoryNode.textContent = inferCustomFieldCategory(field.id); });
    const { valueNode: customFieldNode } = appendFieldRow(details, 'Custom field', ' ');
    const nativeResolution = resolveNativeCustomFieldDefinition(field.id, contextUrl, field.labelElement);
    let knownDefinition = nativeResolution.definition?.href;
    let knownDefinitionLabel = nativeResolution.definition?.label || '';
    let knownDefinitionFieldType: string | undefined;
    const { valueNode: fieldTypeNode } = appendFieldRow(details, 'Field type', t('advancedFieldHelpUnknown', 'Unknown'));
    const { valueNode: underlyingSourceNode } = appendFieldRow(details, 'Underlying source', t('advancedFieldHelpNotResolved', 'Not resolved'));
    const { valueNode: storageNode } = appendFieldRow(details, 'Store Value', t('advancedFieldHelpIndeterminate', 'Indeterminate'));
    const { valueNode: selectedDestinationsNode } = appendFieldRow(details, 'Selected destinations', t('advancedFieldHelpNotResolved', 'Not resolved'));
    const contentTarget = resolveFeatureContentTarget(context, ownerDocument, () => true);
    const fallback = getCustomFieldFallbackLink(field.id, contentTarget.expectedUrl);
    const relationsArea = ownerDocument.createElement('div');
    relationsArea.className = 'nsp-afh__relations';
    const relationStatus = createStatusRegion({ document: ownerDocument, className: 'nsp-afh__relation-loader' });
    const loadButton = createRedwoodButton(ownerDocument, { label: '', icon: 'file-search' });
    loadButton.dataset.testid = 'advanced-field-help-customization-load';
    const customLink = ownerDocument.createElement('a');
    customLink.className = 'nsp-afh__relation-link';
    customLink.dataset.testid = 'advanced-field-help-customization-link';
    customLink.target = '_blank'; customLink.rel = 'noopener noreferrer';
    const renderDefinition = () => {
      if (!knownDefinition) { customFieldNode.textContent = t('advancedFieldHelpUnavailable', 'Unavailable'); return; }
      customLink.href = knownDefinition;
      // Native names are content, not translation keys. Keep the actual link
      // node stable across locale refreshes and metadata failures.
      customLink.textContent = knownDefinitionLabel || t('advancedFieldHelpOpenCustomField', 'Open custom field');
      customLink.title = t('advancedFieldHelpOpenCustomField', 'Open custom field');
      if (customFieldNode.childNodes.length !== 1 || customFieldNode.firstChild !== customLink) customFieldNode.replaceChildren(customLink);
    };
    renderDefinition();
    if (fallback) {
      const listLink = ownerDocument.createElement('a');
      listLink.className = 'nsp-afh__relation-link';
      listLink.dataset.testid = 'advanced-field-help-customization-list';
      listLink.href = fallback.href; listLink.target = '_blank'; listLink.rel = 'noopener noreferrer';
      fieldHelpText(listLink, fallback.kind === 'record-type' ? 'advancedFieldHelpCustomRecordType' : 'advancedFieldHelpCustomList',
        fallback.kind === 'record-type' ? 'Open record type — Fields tab' : 'Open customization list');
      relationsArea.append(listLink);
    }
    const canLookup = Boolean(knownDefinition || getCustomFieldDiscoveryUrl(field.id, contentTarget.expectedUrl));
    let hasLoadedRelations = false;
    let loadingRelations = false;
    let lastRelations: CustomFieldRelations | undefined;
    const extraRows: HTMLElement[] = [];
    const setEvidenceText = (node: HTMLElement, value: string, status: string, provenance: string): void => {
      node.dataset.evidenceStatus = status;
      node.dataset.evidenceProvenance = provenance;
      if (node.childNodes.length !== 1 || node.firstChild?.nodeType !== Node.TEXT_NODE || node.textContent !== value) {
        node.textContent = value;
      }
    };
    const setEvidenceLink = (node: HTMLElement, href: string, label: string, status: string, provenance: string): void => {
      node.dataset.evidenceStatus = status;
      node.dataset.evidenceProvenance = provenance;
      const current = node.childNodes.length === 1 ? node.firstElementChild as HTMLAnchorElement | null : null;
      if (current?.localName === 'a' && current.href === href && current.textContent === label) return;
      const link = ownerDocument.createElement('a');
      link.className = 'nsp-afh__relation-link';
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = label;
      node.replaceChildren(link);
    };
    const renderRelationEvidence = (): void => {
      fieldTypeNode.textContent = knownDefinitionFieldType || t('advancedFieldHelpUnknown', 'Unknown');

      const sourceEvidence = lastRelations?.source;
      if (sourceEvidence?.status === 'resolved' && sourceEvidence.value?.href) {
        setEvidenceLink(underlyingSourceNode, sourceEvidence.value.href, sourceEvidence.value.label,
          sourceEvidence.status, sourceEvidence.provenance);
      } else if ((sourceEvidence?.status === 'resolved' || sourceEvidence?.status === 'partial') && sourceEvidence.value) {
        setEvidenceText(underlyingSourceNode, sourceEvidence.value.label, sourceEvidence.status, sourceEvidence.provenance);
      } else {
        const text = loadingRelations ? t('advancedFieldHelpLoading', 'Loading')
          : sourceEvidence?.status === 'unresolved' ? t('advancedFieldHelpUnverified', 'Unverified')
          : sourceEvidence?.status === 'not-exposed' ? t('advancedFieldHelpNotExposed', 'Not exposed')
          : sourceEvidence?.status === 'unavailable' ? t('advancedFieldHelpUnavailable', 'Unavailable')
          : t('advancedFieldHelpNotResolved', 'Not resolved');
        setEvidenceText(underlyingSourceNode, text, sourceEvidence?.status || 'not-read', sourceEvidence?.provenance || 'none');
      }

      const storageEvidence = lastRelations?.storage;
      const storageText = loadingRelations ? t('advancedFieldHelpLoading', 'Loading')
        : storageEvidence?.status === 'resolved' ? storageEvidence.value === true
          ? t('advancedFieldHelpYes', 'Yes') : t('advancedFieldHelpNo', 'No')
        : t('advancedFieldHelpIndeterminate', 'Indeterminate');
      setEvidenceText(storageNode, storageText, storageEvidence?.status || 'not-read', storageEvidence?.provenance || 'none');

      const selectedEvidence = lastRelations?.selectedValues;
      if ((selectedEvidence?.status === 'resolved' || selectedEvidence?.status === 'partial') && selectedEvidence.value?.length) {
        const signature = selectedEvidence.value.map((destination) => `${destination.href}\u0000${destination.text}`).join('\u0001');
        if (selectedDestinationsNode.dataset.evidenceSignature !== signature) {
          const children: Node[] = [];
          selectedEvidence.value.forEach((destination, index) => {
            if (index) children.push(ownerDocument.createTextNode(', '));
            const link = ownerDocument.createElement('a');
            link.className = 'nsp-afh__relation-link';
            link.href = destination.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = destination.text || destination.value || '';
            children.push(link);
          });
          selectedDestinationsNode.replaceChildren(...children);
          selectedDestinationsNode.dataset.evidenceSignature = signature;
        }
        selectedDestinationsNode.dataset.evidenceStatus = selectedEvidence.status;
        selectedDestinationsNode.dataset.evidenceProvenance = selectedEvidence.provenance;
      } else if (selectedEvidence?.status === 'resolved' && selectedEvidence.value?.length === 0) {
        delete selectedDestinationsNode.dataset.evidenceSignature;
        setEvidenceText(selectedDestinationsNode, t('advancedFieldHelpNoSelection', 'None selected'),
          selectedEvidence.status, selectedEvidence.provenance);
      } else {
        delete selectedDestinationsNode.dataset.evidenceSignature;
        const text = loadingRelations ? t('advancedFieldHelpLoading', 'Loading')
          : selectedEvidence?.status === 'unavailable' ? t('advancedFieldHelpUnavailable', 'Unavailable')
          : selectedEvidence?.status === 'not-exposed' ? t('advancedFieldHelpNotExposed', 'Not exposed')
          : t('advancedFieldHelpNotResolved', 'Not resolved');
        setEvidenceText(selectedDestinationsNode, text, selectedEvidence?.status || 'not-read', selectedEvidence?.provenance || 'none');
      }
    };
    const refreshRelations = () => {
      renderDefinition();
      renderRelationEvidence();
      setRedwoodButtonLabel(loadButton, loadingRelations ? t('advancedFieldHelpLoading', 'Loading')
        : hasLoadedRelations ? t('advancedFieldHelpRefreshRelations', 'Refresh definition details')
        : knownDefinition ? t('advancedFieldHelpCustomMetadata', 'Load definition details') : t('advancedFieldHelpCustomLookup', 'Find field definition'));
      loadButton.disabled = loadingRelations || activityController.signal.aborted || !popupIsCurrent();
      loadButton.setAttribute('aria-busy', String(loadingRelations));
      relationStatus.element.dataset.definitionStatus = lastRelations?.definitionStatus || 'not-read';
      relationStatus.element.dataset.metadataStatus = lastRelations?.metadataStatus || 'not-read';
      relationStatus.element.dataset.sourceStatus = lastRelations?.sourceStatus || 'not-read';
      relationStatus.element.dataset.storageStatus = lastRelations?.storage.status || 'not-read';
      relationStatus.element.dataset.selectedValuesStatus = lastRelations?.selectedValues.status || 'not-read';
      relationStatus.setText(loadingRelations ? t('advancedFieldHelpLoading', 'Loading')
        : lastRelations?.definitionStatus === 'unavailable' ? t('advancedFieldHelpDefinitionUnavailable', 'The definition page could not be read. Check access or try again.')
        : lastRelations?.definitionStatus === 'ambiguous' ? t('advancedFieldHelpDefinitionAmbiguous', 'Several field definitions match. Open the customization list to identify the correct field.')
        : lastRelations?.definitionStatus === 'unsupported' ? t('advancedFieldHelpDefinitionUnsupported', 'This customization page structure is not recognized.')
        : lastRelations?.definitionStatus === 'not-found' ? t('advancedFieldHelpDefinitionNotOnPage', 'No exact match on the customization page read. Other pages may contain this field.')
        : lastRelations?.metadataStatus === 'unavailable' ? t('advancedFieldHelpMetadataUnavailable', 'Definition found; its metadata could not be read. You can open the definition directly.')
        : lastRelations && ['unrecognized', 'mismatch', 'ambiguous'].includes(lastRelations.metadataStatus)
          ? t('advancedFieldHelpMetadataUnrecognized', 'Definition found; metadata could not be verified for this field.')
        : lastRelations?.sourceStatus === 'unresolved' ? t('advancedFieldHelpSourceUnverified', 'Definition found; the backing list or record is not verified. Open the definition to inspect it.')
        : lastRelations && [lastRelations.source.status, lastRelations.storage.status, lastRelations.selectedValues.status]
          .some((status) => status !== 'resolved')
          ? t('advancedFieldHelpRelationsPartial', 'Some relationship details could not be verified.')
        : !canLookup ? classifyCustomField(field.id) === 'page'
          ? t('advancedFieldHelpPageField', 'Page/Suitelet fields may be created by a script and have no saved custom-field definition.')
          : t('advancedFieldHelpCustomNoRoute', 'No verified definition link is available for this field.')
        : lastRelations?.definitionStatus === 'resolved' ? '' : t('advancedFieldHelpCustomLookupHint', 'Looks up this script ID in the accessible customization list. No record is changed.'), { busy: loadingRelations });
    };
    relationLocaleBindings.push(refreshRelations);
    const loadRelations = async (): Promise<void> => {
      if (!canLookup || loadingRelations || activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      loadingRelations = true; refreshRelations();
      try {
        const relations = await loadCustomFieldRelations(field.id, contextUrl, activityController.signal,
          knownDefinition, knownDefinitionLabel, contentTarget.expectedUrl, popupIsCurrent,
          getFieldWrapper(field, helpMarker) ?? field.labelElement);
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        for (const row of extraRows.splice(0)) row.remove();
        const mergedRelations = mergeCustomFieldRelations(lastRelations, relations);
        lastRelations = mergedRelations;
        if (mergedRelations?.customField) {
          if (knownDefinition !== mergedRelations.customField.href) knownDefinitionFieldType = undefined;
          knownDefinition = mergedRelations.customField.href;
          knownDefinitionLabel = mergedRelations.customField.label || knownDefinitionLabel;
          knownDefinitionFieldType = mergedRelations.fieldType || knownDefinitionFieldType;
          if (mergedRelations.sourceList) {
            const sourceRow = appendFieldRow(details, 'Source list', ' ');
            const link = ownerDocument.createElement('a');
            link.className = 'nsp-afh__relation-link'; link.href = mergedRelations.sourceList.href;
            link.target = '_blank'; link.rel = 'noopener noreferrer';
            fieldHelpText(link, 'advancedFieldHelpOpenSourceList', 'Open source list');
            sourceRow.valueNode.replaceChildren(link); extraRows.push(sourceRow.row);
          }
          if (mergedRelations.formula) extraRows.push(appendFieldRow(details, 'Formula', mergedRelations.formula, true).row);
        }
      } finally {
        hasLoadedRelations = true;
        loadingRelations = false;
        if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) refreshRelations();
      }
    };
    loadButton.addEventListener('click', () => { void loadRelations(); });
    if (canLookup) relationsArea.append(loadButton);
    relationsArea.append(relationStatus.element);
    inspector.append(relationsArea);
    if (canLookup) void Promise.resolve().then(loadRelations);
  }

  const flagBar = ownerDocument.createElement('div');
  flagBar.className = 'nsp-afh__flag-bar';
  const mandatoryToggle = createBooleanToggleControl(ownerDocument, 'Mandatory', 'advanced-field-help-set-mandatory');
  const disabledToggle = createBooleanToggleControl(ownerDocument, 'Disabled', 'advanced-field-help-set-disabled');
  flagBar.append(mandatoryToggle.root, disabledToggle.root);

  let input: HTMLInputElement | HTMLTextAreaElement | undefined;
  let inputDirty = false;
  let inputRevision = 0;
  let pasteButton: HTMLButtonElement | undefined;
  let applyButton: HTMLButtonElement | undefined;
  const editor = ownerDocument.createElement('div');
  editor.className = 'nsp-afh__editor';
  editor.hidden = readOnly;
  flagBar.hidden = readOnly;
  const editorLabel = ownerDocument.createElement('span');
  const viewBadge = isViewMode ? createRedwoodBadge(ownerDocument, '', 'warning') : undefined;
  {
    const label = ownerDocument.createElement('label');
    const labelSpan = ownerDocument.createElement('span');
    labelSpan.append(editorLabel);
    if (viewBadge) {
      viewBadge.classList.add('nsp-afh__view-mode-badge');
      labelSpan.append(viewBadge);
    }
    label.append(labelSpan);
    input = field.fieldKind === 'textarea' || field.valueElement?.tagName.toLowerCase() === 'textarea'
      ? ownerDocument.createElement('textarea') : ownerDocument.createElement('input');
    if (input.tagName.toLowerCase() === 'textarea') (input as HTMLTextAreaElement).rows = 5;
    input.dataset.testid = 'advanced-field-help-live-value';
    input.value = runtime.value;
    input.addEventListener('input', () => { inputDirty = true; inputRevision += 1; });
    const editorInputs = ownerDocument.createElement('div');
    editorInputs.className = 'nsp-afh__editor-inputs';
    pasteButton = createRedwoodButton(ownerDocument, {
      label: '',
      icon: 'clipboard',
      iconOnly: true,
      variant: 'ghost',
      disabled: !runtime.canSetValue,
    });
    pasteButton.dataset.testid = 'advanced-field-help-live-paste';
    fieldHelpText(pasteButton, 'advancedFieldHelpPaste', 'Paste from clipboard');
    bindClipboardPaste(pasteButton, input, () => inputRevision, () => runtime.canSetValue === true);
    applyButton = createRedwoodButton(ownerDocument, { label: translate('advancedFieldHelpSet'), disabled: !runtime.canSetValue });
    applyButton.dataset.testid = 'advanced-field-help-live-set';
    editorInputs.append(input, pasteButton, applyButton);
    label.append(editorInputs);
    editor.append(label);
  }

  inspector.prepend(inspectorHeader, details);
  let directEditArea: HTMLElement | undefined;
  let openDirectEditArea: ((value: string) => void) | undefined;
  if (isViewMode) {
    directEditArea = ownerDocument.createElement('div');
    directEditArea.className = 'nsp-afh__direct-edit-area';

    const directEditLabel = ownerDocument.createElement('label');
    const labelSpan = ownerDocument.createElement('span');
    const titleText = ownerDocument.createElement('span');
    fieldHelpText(titleText, 'advancedFieldHelpSetValue', 'Set value');
    const viewBadge = createRedwoodBadge(ownerDocument, '', 'warning');
    fieldHelpText(viewBadge, 'advancedFieldHelpViewMode', 'View Mode');
    viewBadge.classList.add('nsp-afh__view-mode-badge');
    labelSpan.append(titleText, viewBadge);
    directEditLabel.append(labelSpan);

    const directEditInputs = ownerDocument.createElement('div');
    directEditInputs.className = 'nsp-afh__editor-inputs';

    const directEditInput = field.fieldKind === 'textarea' || field.valueElement?.tagName.toLowerCase() === 'textarea'
      ? ownerDocument.createElement('textarea') : ownerDocument.createElement('input');
    if (directEditInput.tagName.toLowerCase() === 'textarea') (directEditInput as HTMLTextAreaElement).rows = 5;
    else (directEditInput as HTMLInputElement).type = 'text';
    directEditInput.className = 'nsp-afh__direct-edit-input';
    directEditInput.dataset.testid = 'advanced-field-help-view-edit-input';
    directEditInput.value = runtime.value;
    let directEditRevision = 0;
    directEditInput.addEventListener('input', () => { directEditRevision += 1; });

    const directEditPaste = createRedwoodButton(ownerDocument, {
      label: '',
      icon: 'clipboard',
      iconOnly: true,
      variant: 'ghost',
    });
    directEditPaste.dataset.testid = 'advanced-field-help-view-edit-paste';
    fieldHelpText(directEditPaste, 'advancedFieldHelpPaste', 'Paste from clipboard');

    const directEditSubmit = createRedwoodButton(ownerDocument, {
      label: translate('advancedFieldHelpSet'),
    });
    directEditSubmit.dataset.testid = 'advanced-field-help-view-edit-submit';
    fieldHelpText(directEditSubmit, 'advancedFieldHelpSet', 'Set');
    bindClipboardPaste(directEditPaste, directEditInput, () => directEditRevision, () => isViewMode && !directEditSubmit.disabled);

    directEditInputs.append(directEditInput, directEditPaste, directEditSubmit);
    directEditLabel.append(directEditInputs);
    directEditArea.append(directEditLabel);

    openDirectEditArea = (value) => {
      if (activityController.signal.aborted || !popupIsCurrent()) return;
      directEditInput.value = value;
      section.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-actions"]')?.click();
      directEditInput.focus();
    };

    // Backward-compatibility hook for test suites expecting a view-edit trigger button
    const directEditButton = createRedwoodButton(ownerDocument, {
      label: t('advancedFieldHelpDirectEdit', 'Direct edit (View mode)'),
    });
    directEditButton.dataset.testid = 'advanced-field-help-view-edit';
    directEditButton.style.display = 'none';
    directEditButton.addEventListener('click', () => { openDirectEditArea?.(directEditInput.value); });
    directEditArea.append(directEditButton);

    directEditSubmit.addEventListener('click', async () => {
      const recId = String(runtime.recordId || route.recordId || '');
      const recType = resolveEffectiveRecordType(contextUrl, fieldDocument, helpMarker, runtime.recordType, route.recordType);
      if (!recId || !recType) {
        setStatus(status, () => t('advancedFieldHelpDirectEditFailed', 'Field update failed: record ID or type unavailable.'));
        return;
      }
      const newValue = directEditInput.value.trim();
      const confirmMessage = t('advancedFieldHelpDirectEditConfirm', 'Are you sure you want to update this field directly on this record?');
      const confirmFn = ownerDocument.defaultView?.confirm ?? window.confirm;
      const confirmed = typeof confirmFn === 'function' ? confirmFn(confirmMessage) : true;
      if (!confirmed) return;
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;

      directEditSubmit.disabled = true;
      refreshClipboardPasteButtons();
      setStatus(status, () => t('advancedFieldHelpLoading', 'Loading…'));
      const issuedAt = Date.now();
      const lease = registerFieldHelpLease(field.id, contextUrl, { root: host, signal: activityController.signal,
        isCurrent: () => section.isConnected && popupIsCurrent() }, true);
      if (!lease) { directEditSubmit.disabled = false; refreshClipboardPasteButtons(); setStatus(status, () => 'Field Help lifetime is unavailable. No write was dispatched.', 'error'); return; }
      try {
        const mutation: FieldHelpScopedMutation = { kind: 'fieldHelpViewValue', beforeValue: runtime.value, value: newValue,
          fieldId: field.id, recordId: recId, recordType: recType, url: contextUrl, valueHash: hashAdvancedFieldHelpValue(field.id, newValue) };
        const auditInput = buildFieldHelpHighRiskAuditInput({
          kind: 'fieldHelpSetValue', fieldId: field.id, value: newValue, text: '',
          beforeValue: runtime.value, valueHash: hashAdvancedFieldHelpValue(field.id, newValue), url: contextUrl,
        }, 'error', contextUrl, undefined, fieldRole);
        auditInput.safeguards!.payload.hash = fieldHelpPayloadHash(mutation);
        const { result: _result, status: _status, ...intentInput } = auditInput;
        const intent = await beginHighRiskAction({ ...intentInput, actionId: 'set-view-body-field', operation: 'bodyField', target: `${recType}:${recId}:${field.id}` });
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent() || Date.now() >= issuedAt + 5000) {
          await completeHighRiskAction(intent, { status: 'blocked', result: 'Field Help target changed before dispatch. No write was dispatched.' }).catch(() => undefined);
          return;
        }
        const writeResult = await runRecordWriteOperation({
          kind: 'fieldHelpScopedWrite', phase: 'execute', featureId: 'advanced-field-help-panel', leaseId: lease.leaseId, markerId: lease.markerId,
          intentId: intent.id, issuedAt, expiresAt: issuedAt + 5000, payloadHash: fieldHelpPayloadHash(mutation), url: contextUrl, mutation,
        });
        let auditPending = false;
        await completeHighRiskAction(intent, {
          status: writeResult.ok ? 'success' : 'error', result: writeResult.ok ? 'View body field applied.' : writeResult.error,
        }).catch(() => { auditPending = true; });
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        if (writeResult.ok) {
          runtime.value = newValue;
          runtime.text = newValue;
          updateRuntime({ value: newValue, text: newValue });
          setStatus(status, () => auditPending ? t('advancedFieldHelpAuditFinalizationPending', 'The change was applied; audit finalization was not confirmed.') : t('advancedFieldHelpDirectEditSuccess', 'Field updated successfully.'), auditPending ? 'neutral' : 'success');
        } else {
          setStatus(status, () => (writeResult.error || t('advancedFieldHelpDirectEditFailed', 'Field update failed.')) + (auditPending ? ` ${t('advancedFieldHelpAuditFinalizationUnconfirmed', 'Audit finalization was not confirmed.')}` : ''), 'error');
        }
      } catch (error) {
        if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) {
          setStatus(status, () => error instanceof Error ? error.message : t('advancedFieldHelpDirectEditFailed', 'Field update failed.'), 'error');
        }
      } finally {
        lease.revoke();
        if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) directEditSubmit.disabled = false;
        refreshClipboardPasteButtons();
      }
    });
  }

  const optionsPanel = ownerDocument.createElement('div');
  optionsPanel.className = 'nsp-afh__panel nsp-afh__options';
  optionsPanel.hidden = runtime.options.length === 0;
  const optionsHeader = ownerDocument.createElement('div');
  optionsHeader.className = 'nsp-afh__panel-header';
  const optionsTitle = ownerDocument.createElement('div');
  optionsTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(optionsTitle, 'advancedFieldHelpSelectOptions', 'Select options');
  optionsHeader.append(optionsTitle);
  const optionsEmpty = ownerDocument.createElement('p');
  optionsEmpty.className = 'nsp-afh__options-empty';
  let optionsLoading = false;
  const refreshOptionsEmpty = (): void => {
    optionsPanel.setAttribute('aria-busy', String(optionsLoading));
    optionsEmpty.textContent = optionsLoading
      ? t('advancedFieldHelpLoading', 'Loading…')
      : t('advancedFieldHelpOptionsUnavailable', 'Select options are not exposed by this NetSuite page mode.');
  };
  const optionsFilter = ownerDocument.createElement('div');
  optionsFilter.className = 'nsp-afh__options-filter';
  const optionsSearch = ownerDocument.createElement('input');
  optionsSearch.type = 'search';
  optionsSearch.className = 'nsp-afh__options-search';
  const optionsCount = ownerDocument.createElement('span');
  optionsCount.className = 'nsp-afh__options-count';
  optionsFilter.append(optionsSearch, optionsCount);
  const optionsScroll = ownerDocument.createElement('div');
  optionsScroll.className = 'nsp-afh__options-scroll';
  const { table: optionsTable, body: optionsBody } = createDataTable(
    readOnly ? ['Internal ID', 'Text'] : ['Internal ID', 'Text', ''],
    { document: ownerDocument },
  );
  optionsScroll.append(optionsTable);
  optionsPanel.append(optionsHeader, optionsFilter, optionsEmpty, optionsScroll);

  const auditPanel = ownerDocument.createElement('div');
  auditPanel.className = 'nsp-afh__panel nsp-afh__audit';
  const auditHeader = ownerDocument.createElement('div');
  auditHeader.className = 'nsp-afh__panel-header';
  const auditTitle = ownerDocument.createElement('div');
  auditTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(auditTitle, 'advancedFieldHelpAuditTab', 'Audit');

  const auditActions = ownerDocument.createElement('div');
  auditActions.className = 'nsp-afh__audit-actions';

  const auditDiffToggle = createRedwoodButton(ownerDocument, {
    label: t('advancedFieldHelpAuditDiffToggle', 'Show visual diff'),
    icon: 'file-search',
    variant: 'ghost',
  });
  auditDiffToggle.classList.add('nsp-afh__audit-diff-toggle');
  auditDiffToggle.dataset.testid = 'advanced-field-help-audit-diff-toggle';

  const auditExportCsv = createRedwoodButton(ownerDocument, {
    label: '',
    icon: 'download',
    iconOnly: true,
  });
  auditExportCsv.classList.add('nsp-afh__audit-export-csv');
  auditExportCsv.dataset.testid = 'advanced-field-help-audit-export-csv';
  auditExportCsv.title = t('advancedFieldHelpAuditExportCsv', 'Export CSV');

  const auditRefresh = createRedwoodButton(ownerDocument, {
    label: '',
    icon: 'refresh',
    iconOnly: true,
  });
  auditRefresh.dataset.testid = 'advanced-field-help-audit-refresh';
  auditRefresh.title = t('advancedFieldHelpAuditRefresh', 'Refresh audit history');

  auditActions.append(auditDiffToggle, auditExportCsv, auditRefresh);
  auditHeader.append(auditTitle, auditActions);

  const auditStatusRegion = createStatusRegion({ className: 'nsp-afh__audit-status', document: ownerDocument });
  const auditScroll = ownerDocument.createElement('div');
  auditScroll.className = 'nsp-afh__audit-scroll';
  const { table: auditTable, body: auditBody } = createDataTable(
    [
      t('advancedFieldHelpAuditDate', 'Date'),
      t('advancedFieldHelpAuditUser', 'User'),
      t('advancedFieldHelpAuditContext', 'Context'),
      t('advancedFieldHelpAuditType', 'Type'),
      t('advancedFieldHelpAuditOldValue', 'Old value'),
      t('advancedFieldHelpAuditNewValue', 'New value'),
    ],
    { document: ownerDocument },
  );
  auditScroll.append(auditTable);

  let currentAuditPageIndex = 0;
  let currentAuditTotalPages = 1;

  const auditPagination = ownerDocument.createElement('div');
  auditPagination.className = 'nsp-afh__audit-pagination';
  auditPagination.dataset.testid = 'advanced-field-help-audit-pagination';
  auditPagination.style.display = 'none';

  const auditPaginationInfo = ownerDocument.createElement('span');
  auditPaginationInfo.className = 'nsp-afh__audit-pagination-info';
  auditPaginationInfo.dataset.testid = 'advanced-field-help-audit-page-info';

  const auditPageSelect = ownerDocument.createElement('select');
  auditPageSelect.className = 'nsp-afh__audit-page-select';
  auditPageSelect.dataset.testid = 'advanced-field-help-audit-page-select';
  auditPageSelect.setAttribute('aria-label', t('advancedFieldHelpAuditSelectPage', 'Select audit page'));

  const auditPaginationNav = ownerDocument.createElement('div');
  auditPaginationNav.className = 'nsp-afh__audit-pagination-nav';

  const auditPrevBtn = createRedwoodButton(ownerDocument, {
    label: '',
    icon: 'chevron-left',
    iconOnly: true,
    variant: 'secondary',
  });
  auditPrevBtn.dataset.testid = 'advanced-field-help-audit-prev';
  auditPrevBtn.title = t('advancedFieldHelpAuditPrevPage', 'Previous page');

  const auditNextBtn = createRedwoodButton(ownerDocument, {
    label: '',
    icon: 'chevron-right',
    iconOnly: true,
    variant: 'secondary',
  });
  auditNextBtn.dataset.testid = 'advanced-field-help-audit-next';
  auditNextBtn.title = t('advancedFieldHelpAuditNextPage', 'Next page');

  auditPaginationNav.append(auditPrevBtn, auditNextBtn);
  auditPagination.append(auditPaginationInfo, auditPageSelect, auditPaginationNav);
  auditPanel.append(auditHeader, auditStatusRegion.element, auditScroll, auditPagination);

  const updateAuditPagination = (
    pageIndex: number,
    totalPages: number,
    pageLabel: string,
    options: SystemNotesPageOption[],
  ): void => {
    currentAuditPageIndex = pageIndex;
    currentAuditTotalPages = totalPages;

    if (totalPages <= 1) {
      auditPagination.style.display = 'none';
      return;
    }

    auditPagination.style.display = 'flex';
    auditPaginationInfo.textContent = pageLabel || `Page ${pageIndex + 1} / ${totalPages}`;

    if (options.length > 1) {
      auditPageSelect.style.display = '';
      auditPageSelect.replaceChildren();
      for (const opt of options) {
        const optElem = ownerDocument.createElement('option');
        optElem.value = String(opt.index);
        optElem.textContent = opt.label;
        optElem.selected = opt.index === pageIndex;
        auditPageSelect.append(optElem);
      }
    } else {
      auditPageSelect.style.display = 'none';
    }

    auditPrevBtn.disabled = pageIndex <= 0;
    auditNextBtn.disabled = pageIndex >= totalPages - 1;
  };

  let auditLoaded = false;
  let auditLoading = false;
  let showDiffMode = false;
  let loadedAuditRows: Array<{
    date: string;
    user: string;
    context: string;
    type: string;
    role: string;
    oldValue: string;
    newValue: string;
  }> = [];

  const renderAuditRows = (): void => {
    auditBody.replaceChildren();
    for (const row of loadedAuditRows) {
      const tr = ownerDocument.createElement('tr');
      const dateCell = ownerDocument.createElement('td');
      dateCell.textContent = row.date;
      const userCell = ownerDocument.createElement('td');
      userCell.textContent = row.user;
      const contextCell = ownerDocument.createElement('td');
      contextCell.textContent = row.context || row.role || '';
      const typeCell = ownerDocument.createElement('td');
      typeCell.textContent = row.type || '';
      const oldCell = ownerDocument.createElement('td');
      const newCell = ownerDocument.createElement('td');

      if (showDiffMode && (row.oldValue || row.newValue)) {
        const tokens = computeWordDiff(row.oldValue, row.newValue);
        oldCell.replaceChildren();
        newCell.replaceChildren();
        for (const token of tokens) {
          if (token.type === 'removed') {
            const del = ownerDocument.createElement('del');
            del.className = 'nsp-afh__diff-del';
            del.textContent = token.text;
            oldCell.append(del);
          } else if (token.type === 'added') {
            const ins = ownerDocument.createElement('ins');
            ins.className = 'nsp-afh__diff-ins';
            ins.textContent = token.text;
            newCell.append(ins);
          } else {
            oldCell.append(ownerDocument.createTextNode(token.text));
            newCell.append(ownerDocument.createTextNode(token.text));
          }
        }
      } else {
        oldCell.textContent = row.oldValue;
        newCell.textContent = row.newValue;
      }
      tr.append(dateCell, userCell, contextCell, typeCell, oldCell, newCell);
      auditBody.append(tr);
    }
  };

  const loadFieldAuditHistory = async (targetPageIndex: number = 0): Promise<void> => {
    let recordId = runtime.recordId || route.recordId;
    if (!recordId) {
      const idInput = fieldDocument.querySelector<HTMLInputElement>('input[name="id"], input#id')
        || ownerDocument.querySelector<HTMLInputElement>('input[name="id"], input#id');
      if (idInput?.value && /^\d+$/.test(idInput.value.trim())) {
        recordId = idInput.value.trim();
        runtime.recordId = recordId;
      }
    }
    if (auditLoading || activityController.signal.aborted || !popupIsCurrent()) return;
    auditLoading = true;
    auditStatusRegion.setText(t('advancedFieldHelpAuditLoading', 'Loading audit history…'), { busy: true });
    auditBody.replaceChildren();
    loadedAuditRows = [];

    // 1. Native sublist machine request (bypasses SuiteQL row-level restrictions and server-filters by field)
    try {
      const pageUrl = fieldDocument.location?.href || contextUrl;
      const machineResult = await fetchSublistMachineAuditHistory(
        pageUrl,
        field.id,
        field.label,
        activityController.signal,
        targetPageIndex,
      );
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (machineResult.rows.length > 0) {
        loadedAuditRows = machineResult.rows.map((r) => ({
          date: r.date,
          user: r.name,
          context: r.context || '',
          type: r.type || '',
          role: r.role || '',
          oldValue: r.oldvalue,
          newValue: r.newvalue,
        }));
        renderAuditRows();
        auditStatusRegion.setText('');
        updateAuditPagination(machineResult.pageIndex, machineResult.totalPages, machineResult.pageLabel, machineResult.options);
        auditLoaded = true;
        auditLoading = false;
        return;
      }
    } catch {
      // Machine request error ignored; proceed to live DOM inspection
    }
    if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;

    // 2. Check DOM fallback (e.g. System Notes already loaded under System Information tab)
    try {
      const domRows = parseSystemNoteRows(fieldDocument);
      if (domRows.length > 0) {
        const normId = field.id.toLowerCase();
        const normLabel = field.label.toLowerCase();
        const cleanId = normId.replace(/^custrecord_|^custbody_|^custentity_|^custcol_/, '');
        const matched = domRows.filter((r) => {
          if (!r.field) return true;
          const f = r.field.toLowerCase().trim();
          return f === normId || f === normLabel || f === cleanId
            || f.includes(normLabel) || normLabel.includes(f)
            || (normId && f.includes(normId)) || (cleanId && f.includes(cleanId));
        });
        if (matched.length > 0) {
          loadedAuditRows = matched.map((r) => ({
            date: r.date,
            user: r.user,
            context: r.context || '',
            type: r.type || '',
            role: r.context && r.type ? `${r.type} • ${r.context}` : r.context || r.type || '',
            oldValue: r.oldValue,
            newValue: r.newValue,
          }));
          renderAuditRows();
          auditStatusRegion.setText('');
          updateAuditPagination(0, 1, '', []);
          auditLoaded = true;
          auditLoading = false;
          return;
        }
      }
    } catch {
      // DOM check error ignored; proceed to native search
    }

    // 3. Native client search via page bridge (nlapiSearchRecord/N/search) - runs in < 100ms against partitioned systemnote index!
    const sanitizedRecordId = String(recordId || '').replace(/[^0-9]/g, '');
    if (canReadRuntime) {
      try {
        const payload: { recordId?: string; fieldId?: string } = {};
        if (sanitizedRecordId) payload.recordId = sanitizedRecordId;
        if (field.id) payload.fieldId = field.id;
        const bridgeRes = await runPageBridgeCommand<Array<{ date: string; name: string; role: string; type?: string; context?: string; fieldname: string; oldvalue: string; newvalue: string }>>(
          'fieldHelpAuditHistory',
          payload,
          3500,
        );
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        if (bridgeRes.ok && Array.isArray(bridgeRes.data) && bridgeRes.data.length > 0) {
          const normId = field.id.toLowerCase();
          const normLabel = field.label.toLowerCase();
          const cleanId = normId.replace(/^custrecord_|^custbody_|^custentity_|^custcol_/, '');
          const filtered = bridgeRes.data.filter((r) => {
            if (!r.fieldname) return true;
            const f = String(r.fieldname).toLowerCase().trim();
            return f === normId || f === normLabel || f === cleanId
              || f.includes(normLabel) || normLabel.includes(f)
              || (normId && f.includes(normId)) || (cleanId && f.includes(cleanId));
          });
          const rows = filtered.length > 0 ? filtered : bridgeRes.data;
          if (rows.length > 0) {
            auditStatusRegion.setText('');
            loadedAuditRows = rows.map((row) => ({
              date: String(row.date ?? ''),
              user: String(row.name ?? ''),
              context: String(row.context ?? row.role ?? ''),
              type: String(row.type ?? ''),
              role: String(row.role ?? ''),
              oldValue: String(row.oldvalue ?? ''),
              newValue: String(row.newvalue ?? ''),
            }));
            renderAuditRows();
            updateAuditPagination(0, 1, '', []);
            auditLoaded = true;
            auditLoading = false;
            return;
          }
        }
      } catch {
        // Fall back to SuiteQL if page bridge search fails
      }
    }
    if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;

    // 4. SuiteQL fallback with 2500ms timeout
    try {
      if (!sanitizedRecordId) {
        auditStatusRegion.setText(t('advancedFieldHelpAuditUnavailable', 'Audit history is only available for saved records.'));
        updateAuditPagination(0, 1, '', []);
        return;
      }
      const query = `SELECT date, BUILTIN.DF(name) AS name, BUILTIN.DF(role) AS role, type, field AS fieldname, oldvalue, newvalue FROM systemnote WHERE recordid = ${sanitizedRecordId} ORDER BY date DESC`;
      const timeoutPromise = new Promise<{ ok: false; error: string }>((resolve) => {
        scheduleFieldHelpTimeout(() => resolve({ ok: false, error: 'SuiteQL query timed out.' }), 2500);
      });
      let result = await Promise.race([
        runReadOnlySuiteQl(query, 100),
        timeoutPromise,
      ]);
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (!result.ok && !activityController.signal.aborted) {
        const fallbackQuery = `SELECT date, name, role, field AS fieldname, oldvalue, newvalue FROM systemnote WHERE recordid = ${sanitizedRecordId} ORDER BY date DESC`;
        result = await runReadOnlySuiteQl(fallbackQuery, 100);
      }

      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (!result.ok) {
        auditStatusRegion.setText(t('advancedFieldHelpAuditEmpty', 'No audit history found for this field.'));
        updateAuditPagination(0, 1, '', []);
        return;
      }
      const allRows = result.data.rows || [];
      const normId = field.id.toLowerCase();
      const normLabel = field.label.toLowerCase();
      const cleanId = normId.replace(/^custrecord_|^custbody_|^custentity_|^custcol_/, '');
      const filtered = allRows.filter((r) => {
        if (!r.fieldname) return true;
        const f = String(r.fieldname).toLowerCase().trim();
        return f === normId || f === normLabel || f === cleanId
          || f.includes(normLabel) || normLabel.includes(f)
          || (normId && f.includes(normId)) || (cleanId && f.includes(cleanId));
      });
      const rows = filtered.length > 0 ? filtered : allRows.filter((r) => !r.fieldname);
      if (rows.length === 0) {
        auditStatusRegion.setText(t('advancedFieldHelpAuditEmpty', 'No audit history found for this field.'));
        updateAuditPagination(0, 1, '', []);
        return;
      }
      auditStatusRegion.setText('');
      loadedAuditRows = rows.map((row) => ({
        date: String(row.date ?? ''),
        user: String(row.name ?? ''),
        context: String(row.context ?? row.role ?? ''),
        type: String(row.type ?? ''),
        role: String(row.role ?? ''),
        oldValue: String(row.oldvalue ?? ''),
        newValue: String(row.newvalue ?? ''),
      }));
      renderAuditRows();
      updateAuditPagination(0, 1, '', []);
      auditLoaded = true;
    } catch {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) {
        auditStatusRegion.setText(t('advancedFieldHelpAuditEmpty', 'No audit history found for this field.'));
        updateAuditPagination(0, 1, '', []);
      }
    } finally {
      auditLoading = false;
    }
  };
  auditRefresh.addEventListener('click', () => { void loadFieldAuditHistory(0); });
  auditPrevBtn.addEventListener('click', () => {
    if (currentAuditPageIndex > 0) void loadFieldAuditHistory(currentAuditPageIndex - 1);
  });
  auditNextBtn.addEventListener('click', () => {
    if (currentAuditPageIndex < currentAuditTotalPages - 1) void loadFieldAuditHistory(currentAuditPageIndex + 1);
  });
  auditPageSelect.addEventListener('change', () => {
    const target = parseInt(auditPageSelect.value, 10);
    if (!isNaN(target) && target !== currentAuditPageIndex) void loadFieldAuditHistory(target);
  });
  auditDiffToggle.addEventListener('click', () => {
    showDiffMode = !showDiffMode;
    auditDiffToggle.classList.toggle('is-active', showDiffMode);
    renderAuditRows();
  });
  auditExportCsv.addEventListener('click', () => {
    const recId = String(runtime.recordId || route.recordId || '');
    if (loadedAuditRows.length) {
      exportAuditRowsToCsv(loadedAuditRows, field.id, recId, ownerDocument);
    }
  });

  const codePanel = ownerDocument.createElement('div');
  codePanel.className = 'nsp-afh__panel nsp-afh__code';
  const codeHeader = ownerDocument.createElement('div');
  codeHeader.className = 'nsp-afh__panel-header';
  const codeTitle = ownerDocument.createElement('div');
  codeTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(codeTitle, 'advancedFieldHelpCodeTab', 'Code');
  codeHeader.append(codeTitle);

  const codeContainer = ownerDocument.createElement('div');
  codeContainer.className = 'nsp-afh__code-container';
  codePanel.append(codeHeader, codeContainer);

  const renderCodeSnippets = (): void => {
    codeContainer.replaceChildren();
    const recType = resolveEffectiveRecordType(contextUrl, fieldDocument, helpMarker, runtime.recordType, route.recordType);
    const recId = String(runtime.recordId || route.recordId || '');
    const effectiveSublist = runtime.sublistId || sublistCtx.sublistId;
    const effectiveLine = runtime.lineIndex ?? sublistCtx.lineIndex ?? 0;

    const snippets: Array<{ key: string; defaultTitle: string; code: string; testId: string }> = [
      {
        key: 'advancedFieldHelpCodeGetValue',
        defaultTitle: 'Get Value (SuiteScript 2.1)',
        code: `record.getValue({ fieldId: '${field.id}' });`,
        testId: 'advanced-field-help-code-getvalue',
      },
      {
        key: 'advancedFieldHelpCodeSetValue',
        defaultTitle: 'Set Value (SuiteScript 2.1)',
        code: `record.setValue({ fieldId: '${field.id}', value: ${formatJsValue(runtime.value)} });`,
        testId: 'advanced-field-help-code-setvalue',
      },
      {
        key: 'advancedFieldHelpCodeGetText',
        defaultTitle: 'Get Text (SuiteScript 2.1)',
        code: `record.getText({ fieldId: '${field.id}' });`,
        testId: 'advanced-field-help-code-gettext',
      },
      {
        key: 'advancedFieldHelpCodeSetText',
        defaultTitle: 'Set Text (SuiteScript 2.1)',
        code: `record.setText({ fieldId: '${field.id}', text: ${formatJsValue(runtime.text || runtime.value)} });`,
        testId: 'advanced-field-help-code-settext',
      },
    ];

    if (effectiveSublist) {
      snippets.push(
        {
          key: 'advancedFieldHelpCodeSublistGetValue',
          defaultTitle: 'Sublist Get Value (SuiteScript 2.1)',
          code: `record.getSublistValue({ sublistId: '${effectiveSublist}', fieldId: '${field.id}', line: ${effectiveLine} });`,
          testId: 'advanced-field-help-code-sublist-getvalue',
        },
        {
          key: 'advancedFieldHelpCodeSublistSetValue',
          defaultTitle: 'Sublist Set Value (SuiteScript 2.1)',
          code: `record.setSublistValue({ sublistId: '${effectiveSublist}', fieldId: '${field.id}', line: ${effectiveLine}, value: ${formatJsValue(runtime.value)} });`,
          testId: 'advanced-field-help-code-sublist-setvalue',
        },
        {
          key: 'advancedFieldHelpCodeSublistGetText',
          defaultTitle: 'Sublist Get Text (SuiteScript 2.1)',
          code: `record.getSublistText({ sublistId: '${effectiveSublist}', fieldId: '${field.id}', line: ${effectiveLine} });`,
          testId: 'advanced-field-help-code-sublist-gettext',
        },
        {
          key: 'advancedFieldHelpCodeSublistCurrentGetValue',
          defaultTitle: 'Current Sublist Value - Dynamic Mode (SuiteScript 2.1)',
          code: `record.getCurrentSublistValue({ sublistId: '${effectiveSublist}', fieldId: '${field.id}' });`,
          testId: 'advanced-field-help-code-sublist-current-getvalue',
        },
        {
          key: 'advancedFieldHelpCodeSublistCurrentSetValue',
          defaultTitle: 'Current Sublist Set Value - Dynamic Mode (SuiteScript 2.1)',
          code: `record.setCurrentSublistValue({ sublistId: '${effectiveSublist}', fieldId: '${field.id}', value: ${formatJsValue(runtime.value)} });`,
          testId: 'advanced-field-help-code-sublist-current-setvalue',
        },
      );
    }

    snippets.push({
      key: 'advancedFieldHelpCodeSuiteQl',
      defaultTitle: 'SuiteQL Query',
      code: `SELECT id, ${field.id} FROM ${recType || 'record'} WHERE id = ${recId || '123'};`,
      testId: 'advanced-field-help-code-suiteql',
    });

    for (const s of snippets) {
      const card = ownerDocument.createElement('div');
      card.className = 'nsp-afh__code-card';
      const cardHeader = ownerDocument.createElement('div');
      cardHeader.className = 'nsp-afh__code-header';
      const cardTitle = ownerDocument.createElement('span');
      cardTitle.className = 'nsp-afh__code-title';
      fieldHelpText(cardTitle, s.key, s.defaultTitle);
      const copyBtn = createRedwoodButton(ownerDocument, {
        label: '',
        icon: 'copy',
        iconOnly: true,
      });
      copyBtn.classList.add('nsp-afh__code-copy');
      copyBtn.dataset.testid = s.testId;
      copyBtn.title = t('advancedFieldHelpCopySnippet', 'Copy snippet');
      copyBtn.addEventListener('click', () => {
        void copyAdvancedFieldHelpText(s.code, ownerDocument, status, copyBtn, () => t(s.key, s.defaultTitle), activityController.signal);
      });
      cardHeader.append(cardTitle);

      if (s.key === 'advancedFieldHelpCodeSuiteQl') {
        const openSuiteQlBtn = createRedwoodButton(ownerDocument, {
          label: t('advancedFieldHelpOpenSuiteQl', 'Open in Scratchpad'),
          icon: 'database',
          variant: 'ghost',
        });
        openSuiteQlBtn.dataset.testid = 'advanced-field-help-code-open-suiteql';
        openSuiteQlBtn.title = t('advancedFieldHelpOpenSuiteQlTitle', 'Open query in SuiteQL Scratchpad');
        openSuiteQlBtn.addEventListener('click', () => {
          try {
            sessionStorage.setItem('nsp_pending_suiteql_query', s.code);
          } catch {
            // Ignore storage errors
          }
          void openWorkbench({ initialFeatureId: 'suiteql-scratchpad-readonly', context: { url: contextUrl } });
        });
        cardHeader.append(openSuiteQlBtn);
      }

      cardHeader.append(copyBtn);
      const pre = ownerDocument.createElement('pre');
      pre.className = 'nsp-afh__code-pre';
      const code = ownerDocument.createElement('code');
      code.textContent = s.code;
      pre.append(code);
      card.append(cardHeader, pre);
      codeContainer.append(card);
    }

    if (recType) {
      const linkCard = ownerDocument.createElement('div');
      linkCard.className = 'nsp-afh__code-card';
      const link = ownerDocument.createElement('a');
      link.className = 'nsp-afh__link';
      link.href = `https://system.netsuite.com/help/helpcenter/en_US/srb/content/record/${encodeURIComponent(recType)}.html`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = t('advancedFieldHelpCodeRecordsBrowser', 'Open Records Browser');
      link.textContent = t('advancedFieldHelpCodeRecordsBrowser', 'Open Records Browser') + ' (' + recType + ') ';
      link.append(createSvgIcon(ownerDocument, 'external-link', { size: 12 }));
      linkCard.append(link);
      codeContainer.append(linkCard);
    }

    void getFeatureToggles().then((toggles) => {
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      const ccTools: Array<{ id: string; label: string; icon: 'database' | 'file-search' | 'search' | 'code' | 'table' }> = [
        { id: 'suiteql-scratchpad-readonly', label: 'SuiteQL Scratchpad', icon: 'database' },
        { id: 'record-inspector', label: 'Record Inspector', icon: 'file-search' },
        { id: 'customization-quick-finder', label: 'Quick Finder', icon: 'search' },
        { id: 'suitescript-converter', label: 'SuiteScript Converter', icon: 'code' },
        { id: 'erd-schema-visualizer', label: 'ERD Schema Visualizer', icon: 'table' },
      ];
      const activeTools = ccTools.filter((tool) => toggles[tool.id] !== false);
      if (activeTools.length === 0) return;

      const existingSection = codeContainer.querySelector('.nsp-afh__cc-tools-card');
      if (existingSection) existingSection.remove();

      const ccCard = ownerDocument.createElement('div');
      ccCard.className = 'nsp-afh__code-card nsp-afh__cc-tools-card';
      const ccHeader = ownerDocument.createElement('div');
      ccHeader.className = 'nsp-afh__code-header';
      const ccTitle = ownerDocument.createElement('span');
      ccTitle.className = 'nsp-afh__code-title';
      fieldHelpText(ccTitle, 'advancedFieldHelpCommandCenterTools', 'Command Center Tools');
      ccHeader.append(ccTitle);

      const ccGrid = ownerDocument.createElement('div');
      ccGrid.className = 'nsp-afh__cc-tools-grid';

      for (const tool of activeTools) {
        const toolBtn = createRedwoodButton(ownerDocument, {
          label: tool.label,
          icon: tool.icon,
          variant: 'secondary',
        });
        toolBtn.title = `Open ${tool.label} in Command Center`;
        toolBtn.addEventListener('click', () => {
          if (tool.id === 'suiteql-scratchpad-readonly') {
            const suiteQlSnippet = snippets.find((sn) => sn.key === 'advancedFieldHelpCodeSuiteQl');
            if (suiteQlSnippet) {
              try {
                sessionStorage.setItem('nsp_pending_suiteql_query', suiteQlSnippet.code);
              } catch {
                // Ignore storage errors
              }
            }
          }
          void openWorkbench({ initialFeatureId: tool.id, context: { url: contextUrl } });
        });
        ccGrid.append(toolBtn);
      }

      ccCard.append(ccHeader, ccGrid);
      codeContainer.append(ccCard);
    });
  };

  const scriptsPanel = ownerDocument.createElement('div');
  scriptsPanel.className = 'nsp-afh__panel nsp-afh__scripts';
  const scriptsHeader = ownerDocument.createElement('div');
  scriptsHeader.className = 'nsp-afh__panel-header';
  const scriptsTitle = ownerDocument.createElement('div');
  scriptsTitle.className = 'nsp-afh__panel-title';
  fieldHelpText(scriptsTitle, 'advancedFieldHelpScriptsTab', 'Scripts');
  const scriptsRefresh = createRedwoodButton(ownerDocument, {
    label: '',
    icon: 'refresh',
    iconOnly: true,
  });
  scriptsRefresh.dataset.testid = 'advanced-field-help-scripts-refresh';
  scriptsRefresh.title = t('advancedFieldHelpAuditRefresh', 'Refresh');
  scriptsHeader.append(scriptsTitle, scriptsRefresh);

  const scriptsStatusRegion = createStatusRegion({ className: 'nsp-afh__scripts-status', document: ownerDocument });
  const scriptsContainer = ownerDocument.createElement('div');
  scriptsContainer.className = 'nsp-afh__scripts-container';
  scriptsPanel.append(scriptsHeader, scriptsStatusRegion.element, scriptsContainer);

  let scriptsLoaded = false;
  let scriptsLoading = false;
  const loadScriptsAndDependencies = async (): Promise<void> => {
    if (scriptsLoading || activityController.signal.aborted || !popupIsCurrent()) return;
    scriptsLoading = true;
    scriptsStatusRegion.setText(t('advancedFieldHelpScriptsLoading', 'Loading client scripts and dependencies…'), { busy: true });
    scriptsContainer.replaceChildren();

    try {
      const recType = String(runtime.recordType || route.recordType || getRecordHint(helpMarker) || '');
      const inPageScripts = runtime.clientScripts || [];
      const deployedScripts: Array<{ id: string; name: string; events: string[]; status: string; version?: string }> = [];

      if (recType) {
        const escapedRecType = recType.replace(/'/g, "''").toUpperCase();
        const query = `SELECT s.name, s.scriptid, s.fieldchangedfunction, s.validatefieldfunction, s.postsourcingfunction, s.lineinitfunction, s.validatelinefunction, sd.status, sd.isdeployed FROM ScriptDeployment sd INNER JOIN Script s ON sd.script = s.id WHERE UPPER(sd.recordtype) = '${escapedRecType}' AND sd.isdeployed = 'T'`;
        const result = await runReadOnlySuiteQl(query, 50);
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        if (result.ok && result.data.rows) {
          for (const row of result.data.rows) {
            const evts: string[] = [];
            if (row.fieldchangedfunction && row.fieldchangedfunction !== 'F') evts.push(`fieldChanged: ${row.fieldchangedfunction}`);
            if (row.validatefieldfunction && row.validatefieldfunction !== 'F') evts.push(`validateField: ${row.validatefieldfunction}`);
            if (row.postsourcingfunction && row.postsourcingfunction !== 'F') evts.push(`postSourcing: ${row.postsourcingfunction}`);
            if (row.lineinitfunction && row.lineinitfunction !== 'F') evts.push(`lineInit: ${row.lineinitfunction}`);
            if (row.validatelinefunction && row.validatelinefunction !== 'F') evts.push(`validateLine: ${row.validatelinefunction}`);
            deployedScripts.push({
              id: String(row.scriptid || ''),
              name: String(row.name || row.scriptid || 'Deployed Script'),
              events: evts,
              status: String(row.status || 'Deployed'),
            });
          }
        }
      }

      const allScripts: Array<{ id: string; name: string; events?: string[]; status?: string; version?: string }> = [...inPageScripts];
      for (const ds of deployedScripts) {
        if (!allScripts.some((s) => s.id === ds.id || s.name === ds.name)) {
          allScripts.push(ds);
        }
      }

      if (allScripts.length === 0) {
        scriptsStatusRegion.setText(t('advancedFieldHelpScriptsNone', 'No client scripts detected for this record.'));
      } else {
        scriptsStatusRegion.setText('');
        for (const cs of allScripts) {
          const card = ownerDocument.createElement('div');
          card.className = 'nsp-afh__code-card';
          const h = ownerDocument.createElement('div');
          h.className = 'nsp-afh__code-header';
          const nameSpan = ownerDocument.createElement('strong');
          nameSpan.textContent = cs.name;
          const idCode = ownerDocument.createElement('code');
          idCode.textContent = cs.id;
          h.append(nameSpan, idCode);
          card.append(h);

          if (cs.events && cs.events.length) {
            const evWrap = ownerDocument.createElement('div');
            for (const ev of cs.events) {
              const badge = ownerDocument.createElement('span');
              badge.className = 'nsp-afh__event-badge';
              badge.textContent = ev;
              evWrap.append(badge);
            }
            card.append(evWrap);
          }
          scriptsContainer.append(card);
        }
      }

      if (source === 'custom') {
        const depSection = ownerDocument.createElement('div');
        depSection.className = 'nsp-afh__dep-section';
        const depTitle = ownerDocument.createElement('div');
        depTitle.className = 'nsp-afh__dep-title';
        depTitle.textContent = t('advancedFieldHelpScriptsDependencies', 'Custom Field Dependencies');
        depSection.append(depTitle);

        const escapedFieldId = field.id.replace(/'/g, "''");
        const depQuery = `SELECT s.id, s.name, s.scriptid, s.scripttype FROM Script s WHERE UPPER(s.description) LIKE '%${escapedFieldId}%' OR UPPER(s.name) LIKE '%${escapedFieldId}%'`;
        const depResult = await runReadOnlySuiteQl(depQuery, 20);
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        const depRows = depResult.ok && depResult.data.rows ? depResult.data.rows : [];
        if (depRows.length === 0) {
          const noneP = ownerDocument.createElement('p');
          noneP.className = 'nsp-afh__reader-hint';
          noneP.textContent = t('advancedFieldHelpScriptsDependenciesNone', 'No direct dependencies detected.');
          depSection.append(noneP);
        } else {
          for (const row of depRows) {
            const rowDiv = ownerDocument.createElement('div');
            rowDiv.className = 'nsp-afh__code-card';
            rowDiv.textContent = `${row.name} (${row.scriptid}) [${row.scripttype}]`;
            depSection.append(rowDiv);
          }
        }
        scriptsContainer.append(depSection);
      }

      scriptsLoaded = true;
    } catch {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) {
        scriptsStatusRegion.setText(t('advancedFieldHelpAuditError', 'Unable to load client scripts.'));
      }
    } finally {
      scriptsLoading = false;
    }
  };
  scriptsRefresh.addEventListener('click', () => { void loadScriptsAndDependencies(); });

  const layout = createFieldHelpTabbedLayout({
    section, banner, titleWrap, copyId, copyValue, copyText, valueNode, textNode, body,
    helpPanel, inspector, flagBar, editor, optionsPanel, auditPanel, codePanel, scriptsPanel, status,
    customizeAction: nativeContent.customizeAction,
    directEditArea,
    hasDirectEdit: isViewMode,
  }, nativeContent.helpText, readOnly, activityController.signal, `nsp-afh-${lifetimeId}`, (tab) => {
    if (tab === 'options') void loadSelectOptions();
    if (tab === 'audit' && !auditLoaded) void loadFieldAuditHistory();
    if (tab === 'scripts' && !scriptsLoaded) void loadScriptsAndDependencies();
  });


  const updateRuntime = (next: Partial<FieldHelpRuntimeSnapshot>): void => {
    if (activityController.signal.aborted) return;
    Object.assign(runtime, {
      ...next,
      options: next.options?.length ? dedupeOptions(next.options) : runtime.options,
    });
    recordNode.textContent = resolveEffectiveRecordType(contextUrl, fieldDocument, helpMarker, runtime.recordType, route.recordType) || t('advancedFieldHelpUnknown', 'Unknown');
    sourceNode.textContent = source === 'custom' ? t('advancedFieldHelpCustom', 'custom') : t('advancedFieldHelpNative', 'native');
    updateReadOnlyDetails();
    copyValue.disabled = !runtime.value || copyValue.getAttribute('aria-busy') === 'true';
    copyText.disabled = (!runtime.text && !runtime.value) || copyText.getAttribute('aria-busy') === 'true';
    const shouldShowOptions = runtime.options.length > 0 || isSelectLikeField(field, helpMarker);
    optionsPanel.hidden = !shouldShowOptions;
    const hasAudit = Boolean((runtime.recordId || route.recordId || canReadRuntime) && !options.readOnly);
    const hasScripts = Boolean(runtime.recordType || route.recordType || (runtime.clientScripts && runtime.clientScripts.length > 0));
    renderCodeSnippets();
    layout.update(runtime.value, runtime.text, shouldShowOptions, targetUrl, hasAudit, hasScripts);
    optionsEmpty.hidden = runtime.options.length > 0;
    optionsFilter.hidden = runtime.options.length === 0;
    optionsScroll.hidden = runtime.options.length === 0;
    refreshOptionsEmpty();
    updateBooleanToggleControl(mandatoryToggle, runtime.required, runtime.canSetMandatory, popupWriteBusy);
    updateBooleanToggleControl(disabledToggle, runtime.disabled, runtime.canSetDisabled, popupWriteBusy);
    if (applyButton) applyButton.disabled = popupWriteBusy || runtime.canSetValue !== true;
    refreshClipboardPasteButtons();

    const renderFilteredOptions = (): void => {
      const term = optionsSearch.value.trim().toLowerCase();
      const filtered = term
        ? runtime.options.filter((opt) => opt.text.toLowerCase().includes(term) || opt.value.toLowerCase().includes(term))
        : runtime.options;
      optionsCount.textContent = term
        ? translate('advancedFieldHelpFilteredCount', { params: { shown: filtered.length, total: runtime.options.length } })
        : translatePlural({ one: 'advancedFieldHelpOptionCountOne', other: 'advancedFieldHelpOptionCountOther' }, runtime.options.length);
      updateOptionsTable(
        optionsBody,
        filtered,
        runtime.value,
        runtime.canSetValue === true && !popupWriteBusy,
        !readOnly,
        (option, button) => {
          if (runtime.canSetValue !== true || popupWriteBusy) return;
          if (isViewMode) {
            if (openDirectEditArea) {
              openDirectEditArea(option.value);
              return;
            }
          }
          if (!input || !applyButton) return;
          input.value = option.value;
          inputDirty = true;
          void applyLiveValue(option.value, option.text, button);
        },
      );
    };

    optionsSearch.oninput = () => renderFilteredOptions();
    renderFilteredOptions();
  };

  let optionsLoaded = false;
  async function loadSelectOptions(): Promise<void> {
    if (
      !canReadRuntime ||
      optionsLoading ||
      optionsLoaded ||
      activityController.signal.aborted ||
      !popupIsCurrent()
    ) return;
    if (runtime.options.length > 1) {
      optionsLoaded = true;
      return;
    }
    optionsLoading = true;
    refreshOptionsEmpty();
    try {
      if (isViewMode) {
        const loaded = await loadViewFieldOptionsFromEditPage(
          field.id,
          contextUrl,
          activityController.signal,
          popupIsCurrent,
        );
        if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
        if (loaded?.length && !activityController.signal.aborted && popupIsCurrent()) {
          optionsLoaded = true;
          updateRuntime({ options: loaded });
          return;
        }
      }

      const bridgeResult = await readFieldRuntimeFromPage(
        field.id,
        contextUrl,
        sublistCtx.sublistId,
        sublistCtx.lineIndex,
      );
      if (bridgeResult.ok && bridgeResult.data.options.length > 0 && !activityController.signal.aborted && popupIsCurrent()) {
        optionsLoaded = true;
        updateRuntime({ options: bridgeResult.data.options });
        return;
      }

      if (!activityController.signal.aborted && popupIsCurrent()) {
        const domOptions = readFieldOptionsFromDom(field, helpMarker);
        if (domOptions.length > 0) {
          optionsLoaded = true;
          updateRuntime({ options: domOptions });
        } else if (runtime.value && !runtime.options.length) {
          updateRuntime({ options: [{ value: runtime.value, text: runtime.text || runtime.value }] });
        }
      }
    } finally {
      optionsLoading = false;
      if (!activityController.signal.aborted && popupIsCurrent()) refreshOptionsEmpty();
    }
  }

  const setPopupWriteBusy = (busy: boolean): void => {
    popupWriteBusy = busy;
    section.setAttribute('aria-busy', String(busy));
    if (applyButton) applyButton.disabled = busy || runtime.canSetValue !== true;
    refreshClipboardPasteButtons();
    updateBooleanToggleControl(mandatoryToggle, runtime.required, runtime.canSetMandatory, busy);
    updateBooleanToggleControl(disabledToggle, runtime.disabled, runtime.canSetDisabled, busy);
    optionsBody.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.disabled = busy || runtime.canSetValue !== true || button.dataset.current === 'true';
    });
  };

  const beginPopupWrite = (): boolean => {
    if (
      (fieldHelpWriteInFlight && !fieldHelpWriteInFlight.signal.aborted) ||
      activityController.signal.aborted ||
      !section.isConnected ||
      !popupIsCurrent()
    ) {
      setStatus(
        status,
        (fieldHelpWriteInFlight && !fieldHelpWriteInFlight.signal.aborted)
          ? t('advancedFieldHelpBusyChange', 'Another Advanced Field Help change is already in progress.')
          : t('advancedFieldHelpStaleTarget', 'The NetSuite field target changed. Reopen Field Help before applying a change.'),
        'error',
      );
      return false;
    }
    fieldHelpWriteInFlight = activityController;
    setPopupWriteBusy(true);
    return true;
  };

  const finishPopupWrite = (): void => {
    if (fieldHelpWriteInFlight === activityController) fieldHelpWriteInFlight = undefined;
    if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) {
      updateRuntime({});
      setPopupWriteBusy(false);
    }
  };

  const applyLiveValue = async (nextValue: string, nextText: string, button: HTMLButtonElement): Promise<void> => {
    if (runtime.canSetValue !== true) return;
    if (!beginPopupWrite()) return;
    setButtonBusy(button, translate('advancedFieldHelpSetting'));
    setStatus(status, () => translate('advancedFieldHelpUpdatingValue'));
    const beforeValue = runtime.value;
    const revision = inputRevision;
    try {
      const result = await setAdvancedFieldHelpLiveValue(field.id, nextValue, nextText, {
        beforeValue,
        contextUrl,
        isCurrent: () => !activityController.signal.aborted && section.isConnected && popupIsCurrent(),
        leaseOwner: { root: host, signal: activityController.signal, isCurrent: () => section.isConnected && popupIsCurrent() },
      });
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (result.ok) {
        updateRuntime({
          text: result.data.text ?? nextText ?? nextValue,
          value: result.data.value ?? nextValue,
        });
        if (input && inputRevision === revision) { input.value = runtime.value; inputDirty = false; }
        setStatus(status, () => result.auditPending
          ? t('advancedFieldHelpAuditFinalizationPending', 'The change was applied; audit finalization was not confirmed.')
          : translate('advancedFieldHelpValueUpdated', { params: { path: result.data.capabilityPath } }), result.auditPending ? 'neutral' : 'success');
      } else {
        setStatus(status, () => (result.error || translate('advancedFieldHelpChangeFailed')) + (result.auditPending ? ` ${t('advancedFieldHelpAuditFinalizationUnconfirmed', 'Audit finalization was not confirmed.')}` : ''), 'error');
      }
    } catch {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) setStatus(status, () => translate('advancedFieldHelpChangeFailed'), 'error');
    } finally {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) {
        restoreButton(button, translate(button !== applyButton && nextValue === runtime.value ? 'advancedFieldHelpCurrent' : 'advancedFieldHelpSet'));
      }
      finishPopupWrite();
    }
  };

  applyButton?.addEventListener('click', () => {
    if (!input || !applyButton || runtime.canSetValue !== true || popupWriteBusy) return;
    const val = isSelectLikeField(field, helpMarker) ? input.value.trim() : input.value;
    if (isViewMode) {
      const confirmFn = ownerDocument.defaultView?.confirm ?? window.confirm;
      if (typeof confirmFn !== 'function') return;
      {
        const proceed = confirmFn(
          translate('advancedFieldHelpViewConfirm', { params: { field: fieldTitle, id: field.id, value: val } })
        );
        if (!proceed) return;
      }
    }
    void applyLiveValue(val, '', applyButton);
  });

  const applyMandatoryState = async (nextRequired: boolean, button: HTMLButtonElement): Promise<void> => {
    if (!runtime.canSetMandatory) return;
    if (!beginPopupWrite()) return;
    updateBooleanToggleControl(mandatoryToggle, runtime.required, runtime.canSetMandatory, true);
    button.classList.add('is-active');
    setStatus(status, () => t('advancedFieldHelpUpdatingMandatory', 'Updating mandatory state through the audited write runner…'));
    const beforeRequired = runtime.required;
    try {
      const result = await setAdvancedFieldHelpMandatory(field.id, nextRequired, {
        beforeRequired,
        contextUrl,
        isCurrent: () => !activityController.signal.aborted && section.isConnected && popupIsCurrent(),
        leaseOwner: { root: host, signal: activityController.signal, isCurrent: () => section.isConnected && popupIsCurrent() },
      });
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (result.ok) {
        updateRuntime({ required: result.data.required ?? nextRequired });
        setStatus(status, () => result.auditPending
          ? t('advancedFieldHelpAuditFinalizationPending', 'The change was applied; audit finalization was not confirmed.')
          : translate('advancedFieldHelpMandatoryUpdated', { params: { path: result.data.capabilityPath } }), result.auditPending ? 'neutral' : 'success');
      } else {
        setStatus(status, () => (result.error || translate('advancedFieldHelpChangeFailed')) + (result.auditPending ? ` ${t('advancedFieldHelpAuditFinalizationUnconfirmed', 'Audit finalization was not confirmed.')}` : ''), 'error');
      }
    } catch {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) setStatus(status, () => translate('advancedFieldHelpChangeFailed'), 'error');
    } finally {
      finishPopupWrite();
    }
  };

  mandatoryToggle.trueButton.addEventListener('click', () => {
    void applyMandatoryState(true, mandatoryToggle.trueButton);
  });
  mandatoryToggle.falseButton.addEventListener('click', () => {
    void applyMandatoryState(false, mandatoryToggle.falseButton);
  });

  const applyDisabledState = async (nextDisabled: boolean, button: HTMLButtonElement): Promise<void> => {
    if (!runtime.canSetDisabled) return;
    if (!beginPopupWrite()) return;
    updateBooleanToggleControl(disabledToggle, runtime.disabled, runtime.canSetDisabled, true);
    button.classList.add('is-active');
    setStatus(status, () => t('advancedFieldHelpUpdatingDisabled', 'Updating disabled state through the audited write runner…'));
    const beforeDisabled = runtime.disabled;
    try {
      const result = await setAdvancedFieldHelpDisabled(field.id, nextDisabled, {
        beforeDisabled,
        contextUrl,
        isCurrent: () => !activityController.signal.aborted && section.isConnected && popupIsCurrent(),
        leaseOwner: { root: host, signal: activityController.signal, isCurrent: () => section.isConnected && popupIsCurrent() },
      });
      if (activityController.signal.aborted || !section.isConnected || !popupIsCurrent()) return;
      if (result.ok) {
        updateRuntime({ disabled: result.data.disabled ?? nextDisabled });
        setStatus(status, () => result.auditPending
          ? t('advancedFieldHelpAuditFinalizationPending', 'The change was applied; audit finalization was not confirmed.')
          : translate('advancedFieldHelpDisabledUpdated', { params: { path: result.data.capabilityPath } }), result.auditPending ? 'neutral' : 'success');
      } else {
        setStatus(status, () => (result.error || translate('advancedFieldHelpChangeFailed')) + (result.auditPending ? ` ${t('advancedFieldHelpAuditFinalizationUnconfirmed', 'Audit finalization was not confirmed.')}` : ''), 'error');
      }
    } catch {
      if (!activityController.signal.aborted && section.isConnected && popupIsCurrent()) setStatus(status, () => translate('advancedFieldHelpChangeFailed'), 'error');
    } finally {
      finishPopupWrite();
    }
  };

  disabledToggle.trueButton.addEventListener('click', () => {
    void applyDisabledState(true, disabledToggle.trueButton);
  });
  disabledToggle.falseButton.addEventListener('click', () => {
    void applyDisabledState(false, disabledToggle.falseButton);
  });

  const refreshLocale = (): void => {
    if (activityController.signal.aborted) return;
    host.lang = getLocaleSnapshot().language;
    refreshFieldHelpText(shadowRoot);
    layout.refreshLocale();
    refreshBooleanToggleControl(mandatoryToggle, 'advancedFieldHelpMandatory', 'Mandatory');
    refreshBooleanToggleControl(disabledToggle, 'advancedFieldHelpDisabled', 'Disabled');
    updateReadOnlyDetails();
    refreshOptionsEmpty();
    const headings = [t('advancedFieldHelpInternalId', 'Internal ID'), t('advancedFieldHelpText', 'Text'), t('advancedFieldHelpActions', 'Actions')];
    optionsTable.querySelectorAll('th').forEach((node, index) => { node.textContent = headings[index]; });
    for (const refresh of relationLocaleBindings) refresh();
    section.setAttribute('aria-label', translate('advancedFieldHelpInspectField', { params: { field: fieldTitle } }));
    scriptId.textContent = fieldIdText;
    editorLabel.textContent = translate('advancedFieldHelpSetValue');
    if (viewBadge) {
      viewBadge.textContent = translate('advancedFieldHelpViewMode');
      viewBadge.title = translate('advancedFieldHelpViewHint');
    }
    optionsSearch.placeholder = translate('advancedFieldHelpFilterPlaceholder');
    optionsSearch.setAttribute('aria-label', translate('advancedFieldHelpFilterLabel'));
    if (applyButton) setRedwoodButtonLabel(applyButton, translate(popupWriteBusy ? 'advancedFieldHelpSetting' : 'advancedFieldHelpSet'));
    // Preserve the editor/filter nodes, values, selection and focus. No actions rerun.
    updateRuntime({});
    const renderStatus = fieldHelpStatusMessages.get(status);
    if (renderStatus) status.textContent = renderStatus();
    else setStatus(status, () => readOnly ? t('advancedFieldHelpReadOnly', 'Read-only inspection: visible page data only. No record changes are available here.')
      : translate(setterChecked ? 'advancedFieldHelpSetterUnavailable' : 'advancedFieldHelpCheckingSetter'));
  };
  refreshLocale();
  const unsubscribeLocale = subscribeToLocale(refreshLocale);
  activityController.signal.addEventListener('abort', unsubscribeLocale, { once: true });
  if (activityController.signal.aborted) { unsubscribeLocale(); removeLifetimeWatch(); }

  if (canReadRuntime) void readFieldRuntimeFromPage(field.id, contextUrl, sublistCtx.sublistId, sublistCtx.lineIndex).then((result) => {
    if (
      activityController.signal.aborted ||
      !section.isConnected || !popupIsCurrent()
    ) return;
    setterChecked = true;
    if (!result.ok || !popupIsCurrent()) {
      updateRuntime({ canSetDisabled: false, canSetMandatory: false, canSetValue: false });
      setStatus(status, () => readOnly ? t('advancedFieldHelpReadOnly', 'This field is read-only in the current form.')
        : translate('advancedFieldHelpSetterUnavailable'));
      return;
    }
    const nextValue = readOnly && !result.data.value ? runtime.value : result.data.value ?? runtime.value;
    const nextText = readOnly && !result.data.text ? runtime.text : result.data.text || runtime.text;
    const hasControlInput = fieldControl instanceof HTMLInputElement
      || fieldControl instanceof HTMLSelectElement
      || fieldControl instanceof HTMLTextAreaElement
      || Boolean(findNamedInput(fieldDocument, field.id));
    updateRuntime({
      ...result.data,
      canSetDisabled: !readOnly && (result.data.canSetDisabled === true || (!sublistCtx.sublistId && hasControlInput)),
      canSetMandatory: !readOnly && (result.data.canSetMandatory === true || (!sublistCtx.sublistId && hasControlInput)),
      canSetValue: !readOnly && (result.data.canSetValue === true || hasControlInput),
      disabled: result.data.disabled ?? runtime.disabled,
      lineIndex: result.data.lineIndex ?? runtime.lineIndex,
      options: result.data.options.length ? result.data.options : runtime.options,
      recordType: result.data.recordType || runtime.recordType,
      required: result.data.required ?? runtime.required,
      sublistId: result.data.sublistId || runtime.sublistId,
      text: resolveFieldDisplayText(field, helpMarker, nextText, nextValue),
      value: nextValue,
    });
    setStatus(status, () => readOnly ? t('advancedFieldHelpReadOnly', 'This field is read-only in the current form.')
      : translate(runtime.canSetValue ? 'advancedFieldHelpReadyToSave' : 'advancedFieldHelpSetterUnavailable'));
    if (input && !inputDirty && !input.matches(':focus')) input.value = runtime.value;
  });

  shadowRoot.append(section);
  return host;
}

function isElementVisiblyAvailable(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
  const style = getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function looksLikeNativeFieldHelpPopup(element: HTMLElement): boolean {
  if (element.matches('a, button, [role="button"], [data-widget="MenuButton"]')) return false;
  if (element.closest(`[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]`)) return false;
  if (element.className.toString().includes('uir-summary-field-helper')) return false;
  if (element.querySelector('#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[name*="fieldhelp" i]')) return true;

  const marker = [
    element.id,
    element.className?.toString() ?? '',
    element.getAttribute('aria-label') ?? '',
    element.getAttribute('title') ?? '',
    element.getAttribute('data-widget') ?? '',
  ].join(' ');
  if (/\buir-field-help\b|\bnshelp\b|(?:^|[_\-\s])fieldhelp(?:$|[_\-\s])|(?:^|[_\-\s])field-help(?:$|[_\-\s])/i.test(marker)) {
    return true;
  }

  const text = element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  if (element.getAttribute('data-widget') === 'Modal' && /^Field Help\b/i.test(text)) return true;
  return /\b(field help|field id|internal id|script id)\b/i.test(text) && !/\b(RaccoDeck|PowerToys|Advanced field help)\b/i.test(text);
}

function looksLikeGenericNativeHelpPopover(element: HTMLElement): boolean {
  if (element.matches('a, button, [role="button"], [data-widget="MenuButton"]')) return false;
  if (element.closest(`[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]`)) return false;
  if (element.querySelector('[data-widget="MenuItem"], [role="menuitem"], [role="menu"]')) return false;
  if (element.closest('[data-nsp-workbench-host], [data-nsp-command-center-host]')) return false;
  const role = element.getAttribute('role');
  const widget = element.getAttribute('data-widget');
  if (role !== 'dialog' && role !== 'tooltip' && widget !== 'Popover') return false;

  const text = element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return text.length > 0 && text.length < 6000 && !/\b(RaccoDeck|PowerToys|Advanced field help)\b/i.test(text);
}

function getVisibleRect(element: HTMLElement): DOMRect | undefined {
  if (!isElementVisiblyAvailable(element)) return undefined;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return undefined;
  return rect;
}

function getElementDepth(element: HTMLElement): number {
  let depth = 0;
  let current: Element | null = element;
  while (current?.parentElement) {
    depth += 1;
    current = current.parentElement;
  }
  return depth;
}

function getNumericZIndex(element: HTMLElement): number {
  const value = Number.parseInt(getComputedStyle(element).zIndex, 10);
  return Number.isFinite(value) ? value : 0;
}

function distanceFromAnchor(rect: DOMRect, anchor: HTMLElement): number {
  const anchorRect = anchor.getBoundingClientRect();
  const anchorX = anchorRect.left + anchorRect.width / 2;
  const anchorY = anchorRect.top + anchorRect.height / 2;
  const rectX = rect.left + rect.width / 2;
  const rectY = rect.top + rect.height / 2;
  return Math.hypot(anchorX - rectX, anchorY - rectY);
}

function findLikelyVisibleFieldHelpOverlay(root: ParentNode, anchor?: HTMLElement): HTMLElement | undefined {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      [
        'div',
        'section',
        'aside',
        'article',
        'dialog',
        '[role="dialog"]',
        '[role="tooltip"]',
        '[data-widget="Popover"]',
        '[class*="popover" i]',
        '[class*="tooltip" i]',
        '[class*="popup" i]',
        '[id*="popup" i]',
      ].join(','),
    ),
  );

  const scored = candidates
    .filter((candidate) =>
      !candidate.closest(`[${FIELD_HELP_CARD_ATTR}="1"], [${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"], [data-nsp-workbench-host], [data-nsp-command-center-host]`) &&
      !candidate.querySelector('[data-widget="MenuItem"], [role="menuitem"], [role="menu"]') &&
      !candidate.contains(anchor ?? null) &&
      !(anchor?.contains(candidate) ?? false),
    )
    .map((candidate) => {
      const rect = getVisibleRect(candidate);
      const text = candidate.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const style = getComputedStyle(candidate);
      const zIndex = getNumericZIndex(candidate);
      const positioned = style.position === 'fixed' || style.position === 'absolute' || style.position === 'sticky';
      if (
        !rect ||
        rect.width < 160 ||
        rect.height < 48 ||
        rect.width > window.innerWidth * 0.92 ||
        rect.height > window.innerHeight * 0.92 ||
        text.length === 0 ||
        text.length > 6000 ||
        /\b(RaccoDeck|PowerToys|Advanced field help)\b/i.test(text) ||
        (!positioned && zIndex < 10)
      ) {
        return undefined;
      }

      const anchorDistance = anchor ? distanceFromAnchor(rect, anchor) : 0;
      if (anchor && anchorDistance > Math.max(window.innerWidth, window.innerHeight) * 0.9) return undefined;

      return {
        anchorDistance,
        candidate,
        depth: getElementDepth(candidate),
        zIndex,
      };
    })
    .filter((value): value is NonNullable<typeof value> => Boolean(value));

  scored.sort((a, b) =>
    b.zIndex - a.zIndex ||
    a.anchorDistance - b.anchorDistance ||
    a.depth - b.depth,
  );

  return scored[0]?.candidate;
}

export function findNativeFieldHelpPopup(root: ParentNode = document, anchor?: HTMLElement): HTMLElement | undefined {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      [
        '.uir-field-help',
        '.uir-field-help-popup',
        '.field-help',
        '.fieldhelp',
        '.nshelp',
        '#fieldhelp',
        '#fieldhelp_popup',
        '[id*="fieldhelp" i]',
        '[class*="fieldhelp" i]',
        '[id*="field-help" i]',
        '[class*="field-help" i]',
        '[role="tooltip"]',
        '[role="dialog"]',
        '[class*="popover" i]',
        '[class*="tooltip" i]',
        '[class*="popup" i]',
        '[id*="popup" i]',
        'div[data-widget="Popover"]',
      ].join(','),
    ),
  );

  const explicit = candidates
    .filter((candidate) => !(candidate instanceof HTMLIFrameElement))
    .filter((candidate) => !candidate.closest(`[${FIELD_HELP_CARD_ATTR}="1"]`))
    .filter(isElementVisiblyAvailable)
    .filter((candidate) => looksLikeNativeFieldHelpPopup(candidate) || looksLikeGenericNativeHelpPopover(candidate))
    .map((candidate) => {
      const rect = getVisibleRect(candidate);
      const hasFieldHelpFrame = candidate.querySelector('#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[name*="fieldhelp" i]') ? 1 : 0;
      const isDialog = candidate.getAttribute('role') === 'dialog' || candidate.getAttribute('data-widget') === 'Modal' ? 1 : 0;
      const anchorDistance = anchor && rect ? distanceFromAnchor(rect, anchor) : 0;
      return {
        anchorDistance,
        candidate,
        hasFieldHelpFrame,
        isDialog,
        zIndex: getNumericZIndex(candidate),
      };
    })
    .filter((value): value is NonNullable<typeof value> => Boolean(value))
    .sort((a, b) =>
      b.hasFieldHelpFrame - a.hasFieldHelpFrame ||
      b.isDialog - a.isDialog ||
      b.zIndex - a.zIndex ||
      a.anchorDistance - b.anchorDistance,
    )[0]?.candidate;
  return explicit ?? findLikelyVisibleFieldHelpOverlay(root, anchor);
}

interface NativeFieldHelpInsertionTarget {
  frame?: HTMLIFrameElement;
  target: HTMLElement;
}

function findFieldHelpFrameInsertionTarget(frameDocument: Document): HTMLElement | undefined {
  const fieldHelpBody = frameDocument.getElementById('body_div');
  if (!isHTMLElementLike(frameDocument.body)) return undefined;
  if (isHTMLElementLike(fieldHelpBody)) {
    const frameText = normalizeHelpText(frameDocument.body.textContent ?? '');
    const bodyDivText = normalizeHelpText(fieldHelpBody.textContent ?? '');
    const hasMeaningfulSiblingContent =
      frameDocument.body.children.length > 1 &&
      frameText.length > bodyDivText.length + 20;
    return hasMeaningfulSiblingContent ? frameDocument.body : fieldHelpBody;
  }

  const hasNativeContent = Boolean(frameDocument.body.textContent?.trim()) || frameDocument.body.children.length > 0;
  return hasNativeContent ? frameDocument.body : undefined;
}

function hasWaitedForFieldHelpFrame(frame: HTMLIFrameElement): boolean {
  const firstSeenAt = fieldHelpFrameFirstSeenAt.get(frame) ?? Date.now();
  fieldHelpFrameFirstSeenAt.set(frame, firstSeenAt);
  return Date.now() - firstSeenAt >= FIELD_HELP_FRAME_PARENT_FALLBACK_DELAY_MS;
}

function findNativeFieldHelpInsertionTarget(popup: HTMLElement): NativeFieldHelpInsertionTarget | undefined {
  const fieldHelpFrame = popup.querySelector<HTMLIFrameElement>(
    '#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[name*="fieldhelp" i]',
  );
  if (fieldHelpFrame) {
    const frameDocument = getFieldHelpFrameDocument(fieldHelpFrame);
    const frameTarget = frameDocument ? findFieldHelpFrameInsertionTarget(frameDocument) : undefined;
    if (frameTarget) return { frame: fieldHelpFrame, target: frameTarget };
    if (!hasWaitedForFieldHelpFrame(fieldHelpFrame)) return undefined;

    const windowBody = popup.querySelector<HTMLElement>('[data-widget="WindowBody"]');
    if (windowBody) return { frame: fieldHelpFrame, target: windowBody };
    if (fieldHelpFrame.parentElement instanceof HTMLElement) {
      return { frame: fieldHelpFrame, target: fieldHelpFrame.parentElement };
    }
    return undefined;
  }

  const windowBody = popup.querySelector<HTMLElement>('[data-widget="WindowBody"]');
  if (windowBody) {
    if (!normalizeHelpText(readRenderedText(windowBody)) && !hasWaitedForNativeFieldHelpPayload(popup)) return undefined;
    return { target: windowBody };
  }

  return { target: popup };
}

function readCssPixels(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function getPopupMaxHeight(popup: HTMLElement): number {
  return Math.max(0, (popup.ownerDocument.defaultView?.innerHeight ?? 0) - FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN);
}

function getInitialPopupHeight(popup: HTMLElement): string {
  return `${Math.min(680, getPopupMaxHeight(popup))}px`;
}

function getInitialPopupWidth(popup: HTMLElement): string {
  const available = Math.max(0, (popup.ownerDocument.defaultView?.innerWidth ?? 0) - 48);
  return `${Math.min(Number.parseInt(FIELD_HELP_POPUP_WIDTH, 10), available)}px`;
}

function findNativeFieldHelpTitleBar(popup: HTMLElement): HTMLElement | undefined {
  return popup.querySelector<HTMLElement>(
    '[data-widget="WindowTitleBar"], [class*="WindowTitleBar" i], [class*="titlebar" i], .x-window-header',
  ) ?? undefined;
}

function getElementVisualHeight(element: HTMLElement | undefined, fallback = 0): number {
  if (!element) return fallback;
  const rectHeight = element.getBoundingClientRect().height;
  const inlineHeight = readCssPixels(element.style.height);
  const minHeight = readCssPixels(element.style.minHeight);
  return Math.max(rectHeight, inlineHeight ?? 0, minHeight ?? 0, fallback);
}

function getNativeFieldHelpFrameHeight(popup: HTMLElement): number {
  const popupHeight = getElementVisualHeight(
    popup,
    Number.parseInt(FIELD_HELP_POPUP_MIN_HEIGHT, 10),
  );
  const titleHeight = getElementVisualHeight(
    findNativeFieldHelpTitleBar(popup),
    FIELD_HELP_NATIVE_TITLE_BAR_FALLBACK_HEIGHT,
  );
  const maxFrameHeight = Math.max(0, getPopupMaxHeight(popup) - titleHeight);
  return Math.min(Math.max(0, Math.floor(popupHeight - titleHeight)), maxFrameHeight);
}

function setFieldHelpFrameCssHeight(frame: HTMLIFrameElement, frameHeight: number): void {
  const frameDocument = getFieldHelpFrameDocument(frame);
  if (!frameDocument) return;
  const value = `${frameHeight}px`;
  const targets = [frameDocument.documentElement, frameDocument.body, frameDocument.getElementById('body_div')]
    .filter(isHTMLElementLike);
  for (const target of targets) {
    setTemporaryNativeStyle(target, '--nsp-afh-available-height', value);
  }
}

function expandNativeHelpParentChain(start: HTMLElement | null, stopAt: HTMLElement): void {
  let current = start;
  while (current) {
    if (current === stopAt) break;
    setTemporaryNativeStyle(current, 'display', 'block');
    setTemporaryNativeStyleSoft(current, 'height', 'auto');
    setTemporaryNativeStyleSoft(current, 'min-height', '0');
    setTemporaryNativeStyleSoft(current, 'overflow', 'visible');
    setTemporaryNativeStyleSoft(current, 'overflow-y', 'visible');
    current = current.parentElement;
  }
}

function findNativeFieldHelpWindowBody(popup: HTMLElement, frame: HTMLIFrameElement): HTMLElement | undefined {
  return Array.from(popup.querySelectorAll<HTMLElement>('[data-widget="WindowBody"]'))
    .find((candidate) => candidate.contains(frame)) ?? (
      frame.parentElement instanceof HTMLElement ? frame.parentElement : undefined
    );
}

function lockNativeHelpFrameBodyChain(
  frame: HTMLIFrameElement,
  windowBody: HTMLElement | undefined,
  frameHeight: number,
): void {
  const value = `${frameHeight}px`;
  let current: HTMLElement | null = frame.parentElement;
  while (current) {
    setTemporaryNativeStyle(current, 'box-sizing', 'border-box');
    setTemporaryNativeStyle(current, 'display', 'block');
    setTemporaryNativeStyle(current, 'height', value);
    setTemporaryNativeStyle(current, 'margin', '0');
    setTemporaryNativeStyle(current, 'max-height', value);
    setTemporaryNativeStyle(current, 'min-height', '0');
    setTemporaryNativeStyle(current, 'overflow', 'hidden');
    setTemporaryNativeStyle(current, 'overflow-y', 'hidden');
    setTemporaryNativeStyle(current, 'padding', '0');
    setTemporaryNativeStyle(current, 'width', '100%');
    if (current === windowBody) break;
    current = current.parentElement;
  }
}

function lockNativeHelpOuterShell(
  popup: HTMLElement,
  windowBody: HTMLElement | undefined,
  frameHeight: number,
): void {
  if (!windowBody) return;
  const titleHeight = getElementVisualHeight(
    findNativeFieldHelpTitleBar(popup),
    FIELD_HELP_NATIVE_TITLE_BAR_FALLBACK_HEIGHT,
  );
  const shellHeight = `${frameHeight + titleHeight}px`;
  let current = windowBody.parentElement;
  while (current && current !== popup) {
    setTemporaryNativeStyle(current, 'box-sizing', 'border-box');
    setTemporaryNativeStyle(current, 'display', 'block');
    setTemporaryNativeStyle(current, 'height', shellHeight);
    setTemporaryNativeStyle(current, 'margin', '0');
    setTemporaryNativeStyle(current, 'max-height', shellHeight);
    setTemporaryNativeStyle(current, 'min-height', '0');
    setTemporaryNativeStyle(current, 'overflow', 'hidden');
    setTemporaryNativeStyle(current, 'overflow-y', 'hidden');
    setTemporaryNativeStyle(current, 'padding', '0');
    setTemporaryNativeStyle(current, 'width', '100%');
    current = current.parentElement;
  }
}

function resetFieldHelpFrameDocumentChrome(frame: HTMLIFrameElement): void {
  const frameDocument = getFieldHelpFrameDocument(frame);
  if (!frameDocument) return;
  const targets = [frameDocument.documentElement, frameDocument.body, frameDocument.getElementById('body_div')]
    .filter(isHTMLElementLike);
  for (const target of targets) {
    setTemporaryNativeStyle(target, 'box-sizing', 'border-box');
    setTemporaryNativeStyle(target, 'margin', '0');
    setTemporaryNativeStyle(target, 'padding', '0');
    setTemporaryNativeStyle(target, 'width', '100%');
  }
  if (isHTMLElementLike(frameDocument.body)) {
    setTemporaryNativeStyle(frameDocument.body, 'background', 'transparent');
    setTemporaryNativeStyle(frameDocument.body, 'overflow', 'hidden');
  }
}

function resizeNativeFieldHelpFrame(popup: HTMLElement, frame: HTMLIFrameElement): void {
  const resize = (): void => {
    try {
      const frameHeight = getNativeFieldHelpFrameHeight(popup);
      const value = `${frameHeight}px`;
      const windowBody = findNativeFieldHelpWindowBody(popup, frame);
      setTemporaryNativeStyle(frame, 'border', '0');
      setTemporaryNativeStyle(frame, 'box-sizing', 'border-box');
      setTemporaryNativeStyle(frame, 'display', 'block');
      setTemporaryNativeStyle(frame, 'height', value);
      setTemporaryNativeStyle(frame, 'left', '0');
      setTemporaryNativeStyle(frame, 'margin', '0');
      setTemporaryNativeStyle(frame, 'max-height', value);
      setTemporaryNativeStyle(frame, 'min-height', value);
      setTemporaryNativeStyle(frame, 'overflow', 'hidden');
      setTemporaryNativeStyle(frame, 'overflow-y', 'hidden');
      setTemporaryNativeStyle(frame, 'padding', '0');
      setTemporaryNativeStyle(frame, 'top', '0');
      setTemporaryNativeStyle(frame, 'width', '100%');
      lockNativeHelpFrameBodyChain(frame, windowBody, frameHeight);
      lockNativeHelpOuterShell(popup, windowBody, frameHeight);
      setFieldHelpFrameCssHeight(frame, frameHeight);
    } catch {
      // Cross-origin frames keep the native frame size.
    }
  };
  resize();
  scheduleFieldHelpAnimationFrame(resize, popup.ownerDocument.defaultView ?? window);
}

function enforceNativeFieldHelpTitle(titleBar: HTMLElement): void {
  const targetTitle = 'RaccoDeck Advanced Field Help';
  const titleTextEl = titleBar.querySelector<HTMLElement>(
    '.x-window-header-text, .x-title-text, .x-window-title, [class*="title-text" i], [class*="header-text" i], [class*="window-title" i]'
  );
  if (titleTextEl) {
    if (titleTextEl.textContent !== targetTitle) {
      titleTextEl.textContent = targetTitle;
    }
    return;
  }
  const candidate = Array.from(titleBar.querySelectorAll<HTMLElement>('span, div')).find(
    (el) => !el.classList.contains('x-tool') && !el.closest('.x-tool') && !el.querySelector('button, svg, img') && /^Field Help\b/i.test(el.textContent?.trim() || '')
  );
  if (candidate) {
    if (candidate.textContent !== targetTitle) {
      candidate.textContent = targetTitle;
    }
    return;
  }
  if (titleBar.classList.contains('x-window-header') && /^Field Help\b/i.test(titleBar.textContent?.trim() || '')) {
    for (const node of Array.from(titleBar.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE && /^Field Help\b/i.test(node.nodeValue?.trim() || '')) {
        node.nodeValue = targetTitle;
        break;
      }
    }
  }
}

function styleNativeFieldHelpChrome(popup: HTMLElement, initializeSize = true): void {
  ensureNativeFieldHelpChromeStyles(popup.ownerDocument);
  setTemporaryNativeStyle(popup, 'border', '0');
  setTemporaryNativeStyle(popup, 'border-radius', '9px');
  setTemporaryNativeStyle(popup, 'box-shadow', '0 18px 48px rgba(15, 28, 37, 0.28), 0 2px 10px rgba(15, 28, 37, 0.12)');
  setTemporaryNativeStyle(popup, 'max-height', `calc(100vh - ${FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN}px)`);
  setTemporaryNativeStyle(popup, 'max-width', 'calc(100vw - 48px)');
  setTemporaryNativeStyle(popup, 'min-height', `min(${FIELD_HELP_POPUP_MIN_HEIGHT}, calc(100vh - ${FIELD_HELP_POPUP_MAX_HEIGHT_MARGIN}px))`);
  setTemporaryNativeStyle(popup, 'min-width', `min(${FIELD_HELP_POPUP_MIN_WIDTH}, calc(100vw - 48px))`);
  setTemporaryNativeStyle(popup, 'overflow', 'hidden');
  setTemporaryNativeStyle(popup, 'overflow-y', 'hidden');
  setTemporaryNativeStyle(popup, 'resize', 'both');
  if (initializeSize && !popup.hasAttribute(FIELD_HELP_NATIVE_SIZE_INITIALIZED_ATTR)) {
    setTemporaryNativeStyle(popup, 'height', getInitialPopupHeight(popup));
    setTemporaryNativeStyle(popup, 'width', getInitialPopupWidth(popup));
    popup.setAttribute(FIELD_HELP_NATIVE_SIZE_INITIALIZED_ATTR, '1');
  }

  const titleBar = findNativeFieldHelpTitleBar(popup);
  if (titleBar) {
    if (!titleBarClickBlockers.has(titleBar)) {
      const blocker = (event: MouseEvent): void => {
        event.preventDefault();
        event.stopPropagation();
      };
      titleBar.addEventListener('click', blocker, true);
      titleBarClickBlockers.set(titleBar, blocker);
    }
    enforceNativeFieldHelpTitle(titleBar);
    if (!titleBarObservers.has(titleBar)) {
      const Observer = popup.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
      const observer = new Observer(() => {
        enforceNativeFieldHelpTitle(titleBar);
      });
      observer.observe(titleBar, { childList: true, characterData: true, subtree: true });
      titleBarObservers.set(titleBar, observer);
    }
  }
}

function prepareNativeFieldHelpLayout(
  popup: HTMLElement,
  insertionTarget: HTMLElement,
  frame?: HTMLIFrameElement,
  initializeSize = true,
): void {
  styleNativeFieldHelpChrome(popup, initializeSize);
  if (insertionTarget !== popup) {
    // A definite content height lets the Shadow DOM's 100% flex layout fill
    // the frame. Reusing viewport-based popup rules inside the iframe would
    // subtract the outer margins again and create a second resize handle.
    setTemporaryNativeStyle(insertionTarget, '--nsp-afh-available-height', `${getNativeFieldHelpFrameHeight(popup)}px`);
    setTemporaryNativeStyle(insertionTarget, 'display', 'block');
    setTemporaryNativeStyle(insertionTarget, 'box-sizing', 'border-box');
    setTemporaryNativeStyle(insertionTarget, 'height', 'var(--nsp-afh-available-height)');
    setTemporaryNativeStyle(insertionTarget, 'min-height', '0');
    setTemporaryNativeStyle(insertionTarget, 'max-height', 'none');
    setTemporaryNativeStyle(insertionTarget, 'width', '100%');
    setTemporaryNativeStyle(insertionTarget, 'min-width', '0');
    setTemporaryNativeStyle(insertionTarget, 'max-width', 'none');
    setTemporaryNativeStyle(insertionTarget, 'margin', '0');
    setTemporaryNativeStyle(insertionTarget, 'padding', '0');
    setTemporaryNativeStyle(insertionTarget, 'overflow', 'hidden');
    setTemporaryNativeStyle(insertionTarget, 'overflow-y', 'hidden');
    setTemporaryNativeStyle(insertionTarget, 'resize', 'none');
    expandNativeHelpParentChain(insertionTarget.parentElement, popup);
  }

  if (frame) {
    resetFieldHelpFrameDocumentChrome(frame);
    setTemporaryNativeStyle(frame, 'display', 'block');
    setTemporaryNativeStyle(frame, 'width', '100%');
    setTemporaryNativeStyle(frame, 'overflow', 'hidden');
    resizeNativeFieldHelpFrame(popup, frame);
    frame.addEventListener('load', () => {
      const tb = findNativeFieldHelpTitleBar(popup);
      if (tb) enforceNativeFieldHelpTitle(tb);
    });
  }

  scheduleFieldHelpAnimationFrame(
    () => keepNativePopupInViewport(popup),
    popup.ownerDocument.defaultView ?? window,
  );
}

function installNativeFieldHelpLayoutGuard(
  popup: HTMLElement,
  insertionTarget: HTMLElement,
  frame?: HTMLIFrameElement,
): void {
  disconnectNativeFieldHelpLayoutObserver(popup);
  let queued = false;
  const refresh = (): void => {
    queued = false;
    if (!popup.isConnected || !popup.hasAttribute(FIELD_HELP_NATIVE_CONTAINER_ATTR)) return;
    prepareNativeFieldHelpLayout(popup, insertionTarget, frame, false);
  };
  const schedule = (): void => {
    if (queued) return;
    queued = true;
    scheduleFieldHelpAnimationFrame(refresh, popup.ownerDocument.defaultView ?? window);
  };
  const ownerWindow = popup.ownerDocument.defaultView ?? window;
  const Observer = ownerWindow.MutationObserver ?? MutationObserver;
  const observer = new Observer(schedule);
  observer.observe(popup, {
    attributeFilter: ['style', 'class'],
    attributes: true,
    subtree: true,
  });
  const head = insertionTarget.ownerDocument.head;
  if (head) observer.observe(head, { childList: true });
  const resizeObserver = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
  resizeObserver?.observe(popup);
  const interval = ownerWindow.setInterval(() => {
    if (!popup.isConnected) {
      disconnectNativeFieldHelpLayoutObserver(popup);
      return;
    }
    schedule();
  }, 500);
  nativeFieldHelpLayoutObservers.set(popup, {
    interval,
    mutation: observer,
    ownerWindow,
    resize: resizeObserver,
  });
  for (const delay of [0, 80, 240, 600, 1200]) {
    scheduleFieldHelpTimeout(schedule, delay, ownerWindow);
  }
}

function createNativeFieldHelpTargetCheck(
  field: NetSuiteFieldReference,
  helpMarker: HTMLElement,
  context: FeatureContext,
  ownerIsCurrent: () => boolean,
): () => boolean {
  const fieldDocument = field.labelElement.ownerDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? fieldDocument;
  const fieldRoot = fieldDocument.documentElement;
  const hostRoot = hostDocument.documentElement;
  const labelRoot = field.labelElement.getRootNode();
  const markerRoot = helpMarker.getRootNode();
  const controlRoot = field.valueElement?.getRootNode();
  const capturedControl = fieldDocument.getElementById(field.id);
  const target = resolveFeatureContentTarget(context, fieldDocument, () => true);
  const frames: { frame: Element; document: Document; parent: Document; root: Node; parentRoot: HTMLElement }[] = [];
  let frameChainAvailable = true;
  let ancestorDocument = fieldDocument;
  const visited = new Set<Document>();
  try {
    while (ancestorDocument.defaultView?.frameElement) {
      if (visited.has(ancestorDocument)) { frameChainAvailable = false; break; }
      visited.add(ancestorDocument);
      const frame = ancestorDocument.defaultView.frameElement;
      const parent = frame.ownerDocument;
      frames.push({ frame, document: ancestorDocument, parent, root: frame.getRootNode(), parentRoot: parent.documentElement });
      ancestorDocument = parent;
    }
  } catch { frameChainAvailable = false; }
  return () => {
    try {
      return ownerIsCurrent() && !context.scope?.signal.aborted && frameChainAvailable
        && fieldDocument.documentElement === fieldRoot && hostDocument.documentElement === hostRoot
        && helpMarker.isConnected && helpMarker.ownerDocument === fieldDocument && helpMarker.getRootNode() === markerRoot
        && field.labelElement.isConnected && field.labelElement.ownerDocument === fieldDocument && field.labelElement.getRootNode() === labelRoot
        && (!field.valueElement || (field.valueElement.isConnected && field.valueElement.ownerDocument === fieldDocument && field.valueElement.getRootNode() === controlRoot))
        && fieldDocument.getElementById(field.id) === capturedControl
        && (!context.uiAdapter || context.uiAdapter.contentDocument === fieldDocument)
        && target.contentDocument === fieldDocument
        && qualifyAdvancedFieldHelpTarget(context.url, hostDocument, hostDocument.location.href).allowed
        && qualifyAdvancedFieldHelpTarget(target.expectedUrl, fieldDocument, target.liveUrl()).allowed
        && frames.every(({ frame, document: child, parent, root, parentRoot }) => frame.isConnected
          && frame.ownerDocument === parent && frame.getRootNode() === root && parent.documentElement === parentRoot
          && 'contentDocument' in frame && frame.contentDocument === child);
    } catch { return false; }
  };
}

function nativeFieldHelpPopupMatchesField(popup: HTMLElement, insertionTarget: NativeFieldHelpInsertionTarget, fieldId: string): boolean {
  const fieldIds: string[] = [];
  const frame = insertionTarget.frame;
  if (frame) {
    try {
      const source = new URL(frame.getAttribute('src') || frame.src, popup.ownerDocument.location.href);
      const nativeId = source.searchParams.get('f') || source.searchParams.get('field');
      if (nativeId) fieldIds.push(nativeId);
    } catch { /* An absent URL hint leaves the existing native payload path available. */ }
  }
  const textSource = cloneNativeHelpTextSource(insertionTarget.target);
  // Detached clones can flatten adjacent block text into one apparent field ID.
  // Add separators only to the clone; native content and actions stay intact.
  textSource.querySelectorAll('p, div, li, td, th, tr, dd, dt, br').forEach(node => {
    node.append(textSource.ownerDocument.createTextNode('\n'));
  });
  const nativeText = readRenderedText(textSource);
  const payloadId = nativeText.match(/\bField\s*ID\s*:\s*([a-z0-9_]+)/i)?.[1];
  if (payloadId) fieldIds.push(payloadId);
  // Reusing an already-enhanced native node must retain its actual field.
  const enhancedId = insertionTarget.target.querySelector<HTMLElement>(`[${FIELD_HELP_NATIVE_BLOCK_ATTR}="1"]`)
    ?.shadowRoot?.querySelector('.nsp-afh__script-id')?.textContent?.trim();
  if (enhancedId) fieldIds.push(enhancedId);
  return fieldIds.every(id => id.toLowerCase() === fieldId.toLowerCase());
}

function enhanceNativeFieldHelpPopup(
  popup: HTMLElement,
  field: NetSuiteFieldReference,
  helpMarker: HTMLElement,
  context: FeatureContext,
  isCurrent: () => boolean,
): boolean {
  const insertionTarget = findNativeFieldHelpInsertionTarget(popup);
  if (!insertionTarget || !isCurrent() || !popup.isConnected || !insertionTarget.target.isConnected
    || !isElementVisiblyAvailable(popup)
    || !nativeFieldHelpPopupMatchesField(popup, insertionTarget, field.id)
    || (popup.ownerDocument !== helpMarker.ownerDocument && popup.ownerDocument !== context.uiAdapter?.hostDocument)
    || (insertionTarget.frame && (!insertionTarget.frame.isConnected || !popup.contains(insertionTarget.frame)
      || (insertionTarget.target.ownerDocument !== popup.ownerDocument
        && getFieldHelpFrameDocument(insertionTarget.frame) !== insertionTarget.target.ownerDocument)))) return false;
  clearAdvancedFieldHelpCard();
  clearAdvancedFieldHelpNativeBlocks();
  const nativeContent = extractNativeFieldHelpContent(insertionTarget.target, popup, field);
  ensureNativeFieldHelpChromeStyles(popup.ownerDocument);
  nativeFieldHelpStyleBridges.get(popup.ownerDocument)?.mark(popup);
  ensureNativeFieldHelpChromeStyles(insertionTarget.target.ownerDocument);
  nativeFieldHelpStyleBridges.get(insertionTarget.target.ownerDocument)?.mark(insertionTarget.target);
  if (insertionTarget.target !== popup) {
    insertionTarget.target.setAttribute(FIELD_HELP_NATIVE_CONTAINER_ATTR, 'content');
  }
  prepareNativeFieldHelpLayout(popup, insertionTarget.target, insertionTarget.frame);
  replaceNativeFieldHelpContent(
    insertionTarget.target,
    renderAdvancedFieldHelpRedwoodPopup(
      insertionTarget.target.ownerDocument,
      field,
      helpMarker,
      context,
      nativeContent,
    ),
  );
  if (insertionTarget.frame) resizeNativeFieldHelpFrame(popup, insertionTarget.frame);
  installNativeFieldHelpLayoutGuard(popup, insertionTarget.target, insertionTarget.frame);
  return true;
}

function tryEnhancePendingNativeFieldHelp(fallbackContext?: FeatureContext, ownerIsCurrent: () => boolean = () => true): boolean {
  if (!ownerIsCurrent() || fallbackContext?.scope?.signal.aborted) return false;
  const pending = pendingNativeHelpEnhancement;
  if (pending) {
    if (Date.now() > pending.expiresAt || !pending.isCurrent()) {
      if (pendingNativeHelpEnhancement === pending) pendingNativeHelpEnhancement = undefined;
      return false;
    }
    const searchDoc = pending.helpMarker.ownerDocument;
    const popup = findNativeFieldHelpPopup(searchDoc, pending.helpMarker) ?? findNativeFieldHelpPopup(document, pending.helpMarker);
    if (popup && enhanceNativeFieldHelpPopup(popup, pending.field, pending.helpMarker, pending.context,
      () => pendingNativeHelpEnhancement === pending && pending.isCurrent())) {
      if (pendingNativeHelpEnhancement === pending) pendingNativeHelpEnhancement = undefined;
      return true;
    }
    // A pending click owns its result. Independent discovery must not consume
    // another native frame while that exact attempt is still outstanding.
    return false;
  }

  const adapter = fallbackContext?.uiAdapter ?? resolveNetSuiteUiAdapter(document);
  const rootDoc = adapter.contentDocument;
  const frameElements = Array.from(rootDoc.querySelectorAll('#fieldhelp_frame, iframe[id*="fieldhelp" i], iframe[src*="fieldhelp.nl"]'));
  for (const element of frameElements) {
    if (!(element instanceof HTMLIFrameElement)) continue;
    const frame = element;
    const popup = frame.closest<HTMLElement>('[data-widget="Modal"], [role="dialog"], .uir-field-help-popup, .x-window') ?? (frame.parentElement instanceof HTMLElement ? frame.parentElement : undefined);
    if (!popup || popup.hasAttribute(FIELD_HELP_NATIVE_CONTAINER_ATTR)) continue;

    try {
      const srcUrl = new URL(frame.src, location.href);
      const fieldId = srcUrl.searchParams.get('f') || srcUrl.searchParams.get('field');
      const label = srcUrl.searchParams.get('fl') || srcUrl.searchParams.get('title') || fieldId;

      if (fieldId) {
        const field: NetSuiteFieldReference = {
          id: fieldId,
          fieldKind: 'text',
          label: label || fieldId,
          labelElement: popup,
          uiMode: adapter.contentMode,
          value: '',
        };
        const helpMarker = frame;
        const ctx = fallbackContext ?? { url: location.href };
        const isCurrent = createNativeFieldHelpTargetCheck(field, helpMarker, ctx, ownerIsCurrent);
        if (enhanceNativeFieldHelpPopup(popup, field, helpMarker, ctx, isCurrent)) {
          return true;
        }
      }
    } catch {
      // ignore URL parsing error
    }
  }

  return false;
}

function scheduleNativeFieldHelpEnhancement(
  field: NetSuiteFieldReference,
  helpMarker: HTMLElement,
  context: FeatureContext,
  ownerIsCurrent: () => boolean,
): PendingNativeHelpEnhancement {
  const targetIsCurrent = createNativeFieldHelpTargetCheck(field, helpMarker, context, ownerIsCurrent);
  const markerFieldId = getHelpMarkerExplicitFieldId(helpMarker);
  const pending: PendingNativeHelpEnhancement = {
    context,
    expiresAt: Date.now() + 5000,
    field,
    helpMarker,
    isCurrent: () => targetIsCurrent() && isHelpCandidate(helpMarker)
      && getHelpMarkerExplicitFieldId(helpMarker) === markerFieldId
      && (!markerFieldId || markerFieldId === field.id.toLowerCase())
      && findHelpMarker(field) === helpMarker,
  };
  pendingNativeHelpEnhancement = pending;

  for (const delay of [0, 50, 150, 300, 700, 1200, 2000, 3000, 4500]) {
    scheduleFieldHelpTimeout(
      () => {
        if (pendingNativeHelpEnhancement === pending) tryEnhancePendingNativeFieldHelp(context, ownerIsCurrent);
      },
      delay,
      context.uiAdapter?.contentDocument.defaultView ?? window,
    );
  }
  return pending;
}

const NATIVE_FIELD_HELP_CANDIDATE_SELECTOR = [
  '#fieldhelp_frame',
  'iframe[id*="fieldhelp" i]',
  'iframe[src*="fieldhelp.nl"]',
  '.uir-field-help-popup',
  '[data-widget="Modal"]',
  '[role="dialog"]',
].join(', ');

function nodeMayContainNativeFieldHelp(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  if (element.closest(`[${FIELD_HELP_NATIVE_CONTAINER_ATTR}="1"]`)) return false;
  return element.matches(NATIVE_FIELD_HELP_CANDIDATE_SELECTOR)
    || element.querySelector(NATIVE_FIELD_HELP_CANDIDATE_SELECTOR) !== null;
}

function mutationsMayContainNativeFieldHelp(records: readonly MutationRecord[]): boolean {
  return records.some((record) => {
    const target = record.target.nodeType === Node.ELEMENT_NODE
      ? record.target as Element
      : record.target.parentElement;
    if (target?.closest(`[${FIELD_HELP_NATIVE_CONTAINER_ATTR}="1"]`)) return false;
    return nodeMayContainNativeFieldHelp(record.target)
      || Array.from(record.addedNodes).some(nodeMayContainNativeFieldHelp);
  });
}

export function attachAdvancedFieldHelpEnhancer(context: FeatureContext = { url: location.href }): void {
  detachClickListener?.();
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const target = qualifyAdvancedFieldHelpTarget(context.url, hostDocument, hostDocument.location.href);
  if (!target.allowed || !target.url || context.scope?.signal.aborted) return;
  const targetUrl = target.url;
  const correlatedContext = { ...context, url: targetUrl };
  const listeners = new Map<Document, () => void>();
  let boundDocument: Document | undefined;
  let boundUrl: string | undefined;
  let disposed = false;
  let invokedNativeHelpAttempt: PendingNativeHelpEnhancement | undefined;
  const onClick = (event: MouseEvent): void => {
    const doc = boundDocument;
    if (disposed || context.scope?.signal.aborted || !doc || event.currentTarget !== doc) return;
    const page = resolveNativeControlPage(correlatedContext);
    if (!page || page.document !== doc || page.url !== boundUrl || !doc.documentElement?.isConnected) return;
    const HtmlElement = (doc.defaultView as (Window & { HTMLElement?: typeof HTMLElement }) | null)?.HTMLElement;
    const targetElement = HtmlElement && event.target instanceof HtmlElement ? event.target : undefined;
    if (!targetElement || targetElement.ownerDocument !== doc || !targetElement.isConnected) return;
    const isAlt = event.altKey || (event.metaKey && event.altKey);

    // Ignore clicks inside RaccoDeck UI surfaces
    if (targetElement.closest('[data-nsp-shadow-surface], [data-nsp-injected], [data-nsp-placement-slot], [data-nsp-overlay-portal], [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-advanced-field-help-card]')) {
      return;
    }

    if (isAlt) {
      const field = resolveFieldFromElement(targetElement, doc);
      if (field && isCurrentAdvancedFieldHelpTarget(targetUrl)) {
        event.preventDefault();
        event.stopPropagation();
        const helpMarker = findHelpMarker(field) ?? findHelpMarkerFromClick(event);
        if (helpMarker) {
          const pending = scheduleNativeFieldHelpEnhancement(field, helpMarker, correlatedContext,
            () => !disposed && boundDocument === doc);
          invokedNativeHelpAttempt = pending;
          try {
            helpMarker.click();
          } catch {
            // fallback
          } finally {
            if (invokedNativeHelpAttempt === pending) invokedNativeHelpAttempt = undefined;
          }
          scheduleFieldHelpTimeout(() => {
            if (pendingNativeHelpEnhancement !== pending) return;
            if (!pending.isCurrent() || !targetElement.isConnected || targetElement.ownerDocument !== doc
              || targetElement.getRootNode() !== helpMarker.getRootNode()) {
              pendingNativeHelpEnhancement = undefined;
              return;
            }
            if (tryEnhancePendingNativeFieldHelp(correlatedContext, () => !disposed)) return;
            if (pendingNativeHelpEnhancement !== pending || !pending.isCurrent()) return;
            pendingNativeHelpEnhancement = undefined;
            showAdvancedFieldHelpFloatingCard(field, targetElement, correlatedContext);
          }, 400, doc.defaultView ?? window);
        } else {
          showAdvancedFieldHelpFloatingCard(field, targetElement, correlatedContext);
        }
        return;
      }
    }

    const helpMarker = findHelpMarkerFromClick(event);
    if (!helpMarker || !boundDocument || helpMarker.ownerDocument !== boundDocument) return;
    // The synchronous native click invoked by Alt belongs to the outer attempt.
    // A later user click, including on this same marker, gets a new identity.
    if (invokedNativeHelpAttempt?.helpMarker === helpMarker && pendingNativeHelpEnhancement === invokedNativeHelpAttempt) return;
    const field = findFieldForHelpMarker(helpMarker, boundDocument);
    if (!field || !isCurrentAdvancedFieldHelpTarget(targetUrl)) return;
    scheduleNativeFieldHelpEnhancement(field, helpMarker, correlatedContext, () => !disposed && boundDocument === doc);
  };
  const unwatch = watchNativeControlPage(correlatedContext, 'advanced-field-help-native', (page) => {
    if (disposed) return;
    if (boundDocument && (boundDocument !== page?.document || boundUrl !== page?.url)) {
      pendingNativeHelpEnhancement = undefined;
      clearAdvancedFieldHelpNativeBlocks(boundDocument);
      clearAdvancedFieldHelpCard();
    }
    boundDocument = page?.document; boundUrl = page?.url;
    const docs = new Set(page ? [hostDocument, page.document] : []);
    for (const [doc, remove] of listeners) if (!docs.has(doc)) { remove(); listeners.delete(doc); }
    for (const doc of docs) if (!listeners.has(doc)) {
      doc.addEventListener('click', onClick, true);
      const removeObserver = subscribeDomMutations('advanced-field-help-native-popup:' + ++fieldHelpPopupSequence, (records) => {
        if (pendingNativeHelpEnhancement || mutationsMayContainNativeFieldHelp(records)) tryEnhancePendingNativeFieldHelp(correlatedContext, () => !disposed);
      }, doc);
      listeners.set(doc, () => { doc.removeEventListener('click', onClick, true); removeObserver(); });
    }
  });
  const cleanup = () => {
    if (disposed) return;
    disposed = true; unwatch();
    pendingNativeHelpEnhancement = undefined;
    for (const remove of listeners.values()) remove();
    listeners.clear();
    if (boundDocument) clearAdvancedFieldHelpNativeBlocks(boundDocument);
    clearAdvancedFieldHelpCard();
    context.scope?.signal.removeEventListener('abort', cleanup);
    if (detachClickListener === cleanup) detachClickListener = undefined;
  };
  detachClickListener = cleanup;
  context.scope?.signal.addEventListener('abort', cleanup, { once: true });
}

export function detachAdvancedFieldHelpEnhancer(): void {
  detachClickListener?.();
  pendingNativeHelpEnhancement = undefined;
  fieldHelpViewOptionsCache.clear();
  clearAdvancedFieldHelpCard();
  clearAdvancedFieldHelpNativeBlocks();
  for (const dispose of [...fieldHelpPanels.values()]) dispose();
  fieldHelpViewOptionsCache.clear();
}

export function collectAdvancedFieldHelpRows(root: ParentNode = document): AdvancedFieldHelpRow[] {
  return resolveNetSuiteUiAdapter(root).collectFields(FIELD_HELP_MAX_FIELDS).map((field) => {
    const helpMarker = findHelpMarker(field);
    return {
      fieldId: field.id,
      fieldKind: field.fieldKind,
      hasNativeHelp: Boolean(helpMarker),
      label: field.label,
      recordHint: getRecordHint(helpMarker),
      source: getFieldSource(field.id),
    };
  });
}

const fieldHelpPanels = new Map<HTMLElement, () => void>();

export function renderAdvancedFieldHelpPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  fieldHelpPanels.get(container)?.();
  const ownerDocument = container.ownerDocument;
  const scope = new LifecycleScope();
  let detailScope: LifecycleScope | undefined;
  const root = ownerDocument.createElement('div');
  root.dataset.nspAdvancedFieldHelpPanel = '1';
  root.dataset.nspInjected = 'advanced-field-help-index';
  root.className = 'nsp-afh-index nsp-rds-scope';
  const style = ownerDocument.createElement('style');
  style.textContent = redwoodPrimitiveCss + advancedFieldHelpCss;
  root.append(style);
  const summary = createStatusRegion({ document: ownerDocument });
  const intro = fieldHelpText(ownerDocument.createElement('p'), 'advancedFieldHelpIndexHint',
    'Inspect visible fields in View or Edit without opening native help. Inspection does not change the record.');
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'nsp-afh-index__toolbar';
  const search = ownerDocument.createElement('input');
  search.type = 'search';
  search.dataset.testid = 'advanced-field-help-filter';
  const searchField = createRedwoodField(ownerDocument, { control: search, label: '' });
  const copy = createRedwoodButton(ownerDocument, { label: t('advancedFieldHelpCopyJson', 'Copy JSON'), icon: 'copy' });
  const copyStatus = createStatusRegion({ document: ownerDocument });
  toolbar.append(searchField.element, copy);
  const list = ownerDocument.createElement('div');
  list.className = 'nsp-afh-index__table-scroll';
  const detail = ownerDocument.createElement('div');
  detail.className = 'nsp-afh-index__detail';
  detail.hidden = true;
  const back = createRedwoodButton(ownerDocument, { label: t('advancedFieldHelpBack', 'Back to fields') });
  back.dataset.testid = 'advanced-field-help-back';
  root.append(intro, toolbar, summary.element, copyStatus.element, list, detail);
  container.replaceChildren(root);

  let fields: NetSuiteFieldReference[] = [];
  let rows: AdvancedFieldHelpRow[] = [];
  let activeField: NetSuiteFieldReference | undefined;
  let activeUrl: string | undefined;
  let activeDocument: Document | undefined;
  let activeButton: HTMLButtonElement | undefined;
  const resolveTarget = () => resolveFeatureContentTarget(context, ownerDocument,
    (pathname) => (/^\/app\//i.test(pathname) && /\.nl$/i.test(pathname)) || /^\/next\//i.test(pathname));
  const closeDetail = (restoreFocus = false) => {
    void detailScope?.dispose(); detailScope = undefined;
    activeField = undefined; activeUrl = undefined; activeDocument = undefined;
    detail.replaceChildren(); detail.hidden = true; list.hidden = false;
    if (restoreFocus) (activeButton?.isConnected ? activeButton : search).focus();
  };
  const renderRows = () => {
    if (scope.signal.aborted) return;
    const term = search.value.trim().toLocaleLowerCase(getLocaleSnapshot().language);
    const { table, body } = createDataTable([
      t('advancedFieldHelpFieldId', 'Field ID'), t('advancedFieldHelpLabel', 'Label'),
      t('advancedFieldHelpNativeHelp', 'Native help'), t('advancedFieldHelpSource', 'Source'),
      t('advancedFieldHelpType', 'Type'), t('advancedFieldHelpRecord', 'Record'),
      t('advancedFieldHelpActions', 'Actions'),
    ], { caption: t('advancedFieldHelpIndexTitle', 'Advanced field help index'), document: ownerDocument });
    for (const field of fields.filter((item) => [item.id, item.label, item.value].join(' ').toLocaleLowerCase(getLocaleSnapshot().language).includes(term))) {
      const row = ownerDocument.createElement('tr');
      const marker = findHelpMarker(field);
      for (const value of [field.id, field.label, marker ? t('advancedFieldHelpYes', 'Yes') : t('advancedFieldHelpNo', 'No'),
        getFieldSource(field.id) === 'custom' ? t('advancedFieldHelpCustom', 'custom') : t('advancedFieldHelpNative', 'native'),
        field.fieldKind, getRecordHint(marker) ?? '']) {
        const cell = ownerDocument.createElement('td'); cell.textContent = value; row.append(cell);
      }
      const cell = ownerDocument.createElement('td');
      const inspect = createRedwoodButton(ownerDocument, { label: t('advancedFieldHelpInspect', 'Inspect'), icon: 'file-search' });
      inspect.dataset.testid = 'advanced-field-help-inspect';
      inspect.dataset.fieldId = field.id;
      inspect.setAttribute('aria-label', translate('advancedFieldHelpInspectField', { params: { field: field.label || field.id } }));
      inspect.addEventListener('click', () => {
        const target = resolveTarget();
        if (scope.signal.aborted || !field.labelElement.isConnected
          || field.labelElement.ownerDocument !== target.contentDocument
          || !qualifyAdvancedFieldHelpTarget(target.expectedUrl, target.contentDocument, target.liveUrl()).allowed) return;
        closeDetail();
        activeField = field; activeDocument = target.contentDocument; activeUrl = target.expectedUrl; activeButton = inspect;
        detailScope = new LifecycleScope();
        const popup = renderAdvancedFieldHelpRedwoodPopup(ownerDocument, field, marker ?? field.labelElement,
          { ...context, scope: detailScope }, { helpText: '', title: field.label }, { readOnly: true });
        detail.append(back, popup);
        detail.hidden = false; list.hidden = true; back.focus();
      });
      cell.append(inspect); row.append(cell); body.append(row);
    }
    list.replaceChildren(table);
  };
  const refresh = () => {
    if (scope.signal.aborted) return;
    const target = resolveTarget();
    if (activeField && (activeDocument !== target.contentDocument || activeUrl !== target.expectedUrl
      || !activeField.labelElement.isConnected)) closeDetail();
    const qualification = qualifyAdvancedFieldHelpTarget(target.expectedUrl, target.contentDocument, target.liveUrl());
    const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(target.contentDocument);
    const result = adapter.collectFieldsResult(FIELD_HELP_MAX_FIELDS);
    fields = qualification.allowed && (result.status === 'available' || result.status === 'partial') ? result.items : [];
    rows = fields.map((field) => ({ fieldId: field.id, label: field.label, fieldKind: field.fieldKind,
      hasNativeHelp: Boolean(findHelpMarker(field)), recordHint: getRecordHint(findHelpMarker(field)), source: getFieldSource(field.id) }));
    if (!qualification.allowed || !['available', 'partial'].includes(result.status)) {
      summary.setText(t('advancedFieldHelpStructureUnavailable', 'Field structure unavailable or not recognized. This is not an empty field list.'));
      closeDetail();
    } else if (!fields.length) summary.setText(t('advancedFieldHelpNoFields', 'No visible NetSuite fields were detected on this page.'));
    else summary.setText(translate('advancedFieldHelpIndexCount', { params: { count: fields.length, help: rows.filter((row) => row.hasNativeHelp).length } })
      + (result.status === 'partial' ? ' ' + t('advancedFieldHelpPartial', 'Only recognized fields are listed; coverage is partial.') : ''));
    copy.disabled = fields.length === 0 || copy.getAttribute('aria-busy') === 'true';
    renderRows();
  };
  const refreshLocale = () => {
    if (scope.signal.aborted) return;
    root.lang = getLocaleSnapshot().language;
    refreshFieldHelpText(root);
    const label = searchField.element.querySelector('.nsp-rds-field-label');
    if (label) label.textContent = t('advancedFieldHelpSearchFields', 'Find a field by label, ID or visible value');
    search.setAttribute('aria-label', t('advancedFieldHelpSearchFields', 'Find a field by label, ID or visible value'));
    setRedwoodButtonLabel(copy, t('advancedFieldHelpCopyJson', 'Copy JSON'));
    setRedwoodButtonLabel(back, t('advancedFieldHelpBack', 'Back to fields'));
    const renderStatus = fieldHelpStatusMessages.get(copyStatus.element);
    if (renderStatus) copyStatus.element.textContent = renderStatus();
    refresh();
  };
  search.addEventListener('input', renderRows);
  back.addEventListener('click', () => closeDetail(true));
  copy.addEventListener('click', () => {
    void copyAdvancedFieldHelpText(JSON.stringify(rows, null, 2), ownerDocument, copyStatus.element, copy,
      () => t('advancedFieldHelpJsonLabel', 'Field Help JSON'), scope.signal);
  });
  const dispose = () => {
    if (scope.signal.aborted) return;
    closeDetail(); void scope.dispose();
    context.scope?.signal.removeEventListener('abort', dispose);
    fieldHelpPanels.delete(container);
    root.remove();
  };
  fieldHelpPanels.set(container, dispose);
  context.scope?.signal.addEventListener('abort', dispose, { once: true });
  scope.add(subscribeToLocale(refreshLocale));
  scope.add(watchNativeControlPage({ ...context, scope }, 'advanced-field-help-index', refresh));
  scope.add(subscribeDomMutations('advanced-field-help-index-lifetime:' + ++fieldHelpPopupSequence, () => {
    if (!root.isConnected) dispose();
  }, ownerDocument));
  if (context.scope?.signal.aborted) dispose();
  else {
    refreshLocale();
    void initializeLocale().then(refreshLocale).catch(() => undefined);
  }
}

const entry: FeatureEntry = {
  onEnable(context) {
    attachAdvancedFieldHelpEnhancer(context);
  },
  onDisable() {
    detachAdvancedFieldHelpEnhancer();
  },
  onPageLoad(context) {
    attachAdvancedFieldHelpEnhancer(context);
  },
  onAction(context) {
    attachAdvancedFieldHelpEnhancer(context);
    openWorkbench({ initialFeatureId: 'advanced-field-help-panel', context });
  },
  renderPanel(container, context) {
    renderAdvancedFieldHelpPanel(container, context);
  },
};

export default entry;
