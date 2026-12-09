import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  HIGH_RISK_AUDIT_NOT_APPLICABLE,
  type BeginHighRiskActionInput,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
} from '../../core/storage/write-power-mode';
import {
  assignNativeUploadFile,
  captureNativeUploadFunctionalSnapshot,
  findNativeFileUploadTarget,
  getSuccessfulNativeUploadTargetValues,
  hashNativeSelectedFile,
  isSameNativeUploadFunctionalSnapshot,
  type NativeFileUploadTarget,
  type NativeUploadFunctionalSnapshot,
} from '../../core/write/native-file-upload';
import { hashOpaqueFileAuditTarget, sanitizeFileAuditUrl } from '../../core/write/file-write-audit';
import {
  registerFileCabinetUploadProvider,
  requestFileCabinetUpload,
  type UploadRequest,
  type UploadResult,
} from '../../core/write/filing-cabinet-upload-session';
import {
  getFileCabinetSiblingHost,
  releaseFileCabinetSiblingHost,
  readFileCabinetView,
} from '../../core/netsuite/file-cabinet-view-session';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { subscribeToLocale, t, translate } from '../../ui/i18n';
import { refreshNetSuiteFolder, tryDirectBatchUpload } from './direct-batch-upload';

export const MAX_FILING_CABINET_BATCH_FILES = 20;
export const MAX_FILING_CABINET_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILING_CABINET_BATCH_GUARDS = 32;

const FOLDER_LIST_PATH = '/app/common/media/mediaitemfolders.nl';
const NATIVE_UPLOAD_PATH = '/app/common/media/mediaitem.nl';
const DROP_ZONE_ID = 'filing-cabinet-drop-zone';
const UPLOAD_FRAME_ID = 'filing-cabinet-upload-iframe';
const NATIVE_NAVIGATION_TIMEOUT_MS = 30_000;

interface FilingCabinetBatchGuardState {
  inFlight: Set<string>;
  unresolved: Map<string, string>;
}

const FILING_CABINET_BATCH_GUARDS = new WeakMap<Document, FilingCabinetBatchGuardState>();

export function getFilingCabinetBatchFingerprint(
  uploadUrl: string,
  files: readonly File[],
): string | undefined {
  try {
    const url = new URL(uploadUrl);
    const folderIds = url.searchParams.getAll('folder');
    if (
      url.protocol !== 'https:'
      || !isNetSuiteHostname(url.hostname)
      || url.pathname.toLocaleLowerCase() !== NATIVE_UPLOAD_PATH
      || folderIds.length !== 1
      || !/^-?\d+$/.test(folderIds[0])
    ) return undefined;
    const fileHashes = files.map((file) => hashNativeSelectedFile({
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
    })).sort();
    return `sha256:${sha256Hex(JSON.stringify({ folderId: folderIds[0], fileHashes }))}`;
  } catch {
    return undefined;
  }
}

export type FilingCabinetBatchReservation =
  | { state: 'full' | 'in-flight' | 'invalid' | 'reserved' }
  | { message: string; state: 'unresolved' };

export function reserveFilingCabinetBatch(
  ownerDocument: Document,
  fingerprint: string,
): FilingCabinetBatchReservation {
  if (!/^sha256:[a-f0-9]{64}$/i.test(fingerprint)) return { state: 'invalid' };
  const state = FILING_CABINET_BATCH_GUARDS.get(ownerDocument) ?? {
    inFlight: new Set<string>(),
    unresolved: new Map<string, string>(),
  };
  const unresolvedMessage = state.unresolved.get(fingerprint);
  if (unresolvedMessage) return { message: unresolvedMessage, state: 'unresolved' };
  if (state.inFlight.size > 0) return { state: 'in-flight' };
  if (state.inFlight.size + state.unresolved.size >= MAX_FILING_CABINET_BATCH_GUARDS) {
    return { state: 'full' };
  }
  state.inFlight.add(fingerprint);
  FILING_CABINET_BATCH_GUARDS.set(ownerDocument, state);
  return { state: 'reserved' };
}

export function releaseFilingCabinetBatch(
  ownerDocument: Document,
  fingerprint: string,
): void {
  const state = FILING_CABINET_BATCH_GUARDS.get(ownerDocument);
  if (!state) return;
  state.inFlight.delete(fingerprint);
  if (state.inFlight.size === 0 && state.unresolved.size === 0) {
    FILING_CABINET_BATCH_GUARDS.delete(ownerDocument);
  }
}

export function markFilingCabinetBatchUnresolved(
  ownerDocument: Document,
  fingerprint: string,
  message: string,
): void {
  const state = FILING_CABINET_BATCH_GUARDS.get(ownerDocument) ?? {
    inFlight: new Set<string>(),
    unresolved: new Map<string, string>(),
  };
  state.inFlight.delete(fingerprint);
  state.unresolved.set(fingerprint, message);
  FILING_CABINET_BATCH_GUARDS.set(ownerDocument, state);
}

export function resetFilingCabinetBatchGuardsForTests(ownerDocument: Document): void {
  FILING_CABINET_BATCH_GUARDS.delete(ownerDocument);
}

export interface NativeFilingUploadControl {
  actionUrl: string;
  fileInput: HTMLInputElement;
  saveControl: HTMLElement;
}

export type FilingCabinetBatchValidation =
  | { ok: true; files: readonly File[] }
  | {
      ok: false;
      reason:
        | 'empty'
        | 'invalid-file-name'
        | 'invalid-file-size'
        | 'duplicate-file-name'
        | 'too-many-files'
        | 'file-too-large';
    };

function parseEligibleFolderPage(urlText: string): URL | undefined {
  try {
    const url = new URL(urlText);
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.port
      || url.searchParams.getAll('folder').length > 1
      || !isNetSuiteHostname(url.hostname)
      || url.pathname.toLowerCase() !== FOLDER_LIST_PATH
    ) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function isSameLiveFilingCabinetPage(expectedUrlText: string, currentUrlText: string): boolean {
  const expected = parseEligibleFolderPage(expectedUrlText);
  const current = parseEligibleFolderPage(currentUrlText);
  if (!expected || !current) return false;
  expected.hash = '';
  current.hash = '';
  return (
    expected.origin === current.origin
    && expected.pathname === current.pathname
    && expected.href === current.href
  );
}
function normalizeFolderId(value: string | null | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized && /^-?\d+$/.test(normalized) ? normalized : undefined;
}

function visibleFolderId(root: ParentNode, pageUrl: URL): string | undefined {
  const anchor = root.querySelector<HTMLAnchorElement>('#medialisthdr_t > a:last-child');
  if (!anchor) return undefined;
  try {
    const target = new URL(anchor.getAttribute('href') || anchor.href, pageUrl);
    if (target.origin !== pageUrl.origin || !isNetSuiteHostname(target.hostname)) return undefined;
    return normalizeFolderId(
      target.searchParams.get('folder') ?? target.searchParams.get('id'),
    );
  } catch {
    return undefined;
  }
}

export function buildFilingCabinetUploadUrl(
  urlText: string,
  root: ParentNode = document,
): string | undefined {
  const pageUrl = parseEligibleFolderPage(urlText);
  if (!pageUrl) return undefined;
  const rawFolderId = pageUrl.searchParams.get('folder');
  const explicitFolderId = normalizeFolderId(rawFolderId);
  if (rawFolderId !== null && explicitFolderId === undefined) return undefined;
  // NetSuite omits `folder=0` on the File Cabinet root page. Root is therefore
  // an exact native target, while an explicitly malformed folder remains blocked.
  const folderId = explicitFolderId ?? visibleFolderId(root, pageUrl) ?? '0';
  const target = new URL(NATIVE_UPLOAD_PATH, pageUrl.origin);
  target.searchParams.set('folder', folderId);
  return target.toString();
}

export function validateFilingCabinetUploadBatch(
  input: ArrayLike<File> | readonly File[],
): FilingCabinetBatchValidation {
  const files = Array.from(input);
  if (files.length === 0) return { ok: false, reason: 'empty' };
  if (files.length > MAX_FILING_CABINET_BATCH_FILES) {
    return { ok: false, reason: 'too-many-files' };
  }
  const normalizedNames = new Set<string>();
  for (const file of files) {
    const trimmedName = file.name.trim();
    if (
      !trimmedName
      || trimmedName === '.'
      || trimmedName === '..'
      || file.name.length > 255
      || /[\\/\u0000-\u001f\u007f]/.test(file.name)
    ) {
      return { ok: false, reason: 'invalid-file-name' };
    }
    if (!Number.isFinite(file.size) || file.size < 0) {
      return { ok: false, reason: 'invalid-file-size' };
    }
    if (file.size > MAX_FILING_CABINET_FILE_BYTES) {
      return { ok: false, reason: 'file-too-large' };
    }
    const normalizedName = trimmedName.normalize('NFC').toLocaleLowerCase('en-US');
    if (normalizedNames.has(normalizedName)) {
      return { ok: false, reason: 'duplicate-file-name' };
    }
    normalizedNames.add(normalizedName);
  }
  return { ok: true, files };
}

function isVisibleNativeControl(element: Element): element is HTMLElement {
  if (
    element.nodeType !== 1
    || typeof element.tagName !== 'string'
    || !('style' in element)
  ) return false;
  const htmlElement = element as HTMLElement;
  for (let current: HTMLElement | null = htmlElement; current; current = current.parentElement) {
    if (
      current.hidden
      || current.hasAttribute('inert')
      || ('disabled' in current && Boolean((current as HTMLInputElement).disabled))
      || current.getAttribute('aria-hidden') === 'true'
      || current.getAttribute('aria-disabled') === 'true'
    ) {
      return false;
    }
    const style = current.ownerDocument.defaultView?.getComputedStyle(current) ?? getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
  }
  return !(
    (htmlElement.tagName.toLocaleLowerCase() === 'button' || htmlElement.tagName.toLocaleLowerCase() === 'input')
    && (htmlElement as HTMLButtonElement | HTMLInputElement).disabled
  );
}

function isExpectedNativeFormAction(
  form: HTMLFormElement,
  uploadUrl: string,
): boolean {
  try {
    const expected = new URL(uploadUrl);
    const rawAction = form.getAttribute('action')?.trim();
    const action = rawAction ? new URL(rawAction, expected) : expected;
    const expectedFolder = normalizeFolderId(expected.searchParams.get('folder'));
    const actionFolder = normalizeFolderId(action.searchParams.get('folder'));
    const submittedFolderValues = getSuccessfulNativeUploadTargetValues(form, ['folder', 'folderid']);
    const formFolderValues = submittedFolderValues?.map(normalizeFolderId);
    return (
      expected.protocol === 'https:'
      && !expected.username
      && !expected.password
      && !expected.port
      && expected.searchParams.getAll('folder').length === 1
      && isNetSuiteHostname(expected.hostname)
      && expected.pathname.toLowerCase() === NATIVE_UPLOAD_PATH
      && action.protocol === 'https:'
      && !action.username
      && !action.password
      && !action.port
      && action.searchParams.getAll('folder').length <= 1
      && isNetSuiteHostname(action.hostname)
      && action.origin === expected.origin
      && action.pathname.toLowerCase() === NATIVE_UPLOAD_PATH
      && expectedFolder !== undefined
      && (actionFolder === undefined || actionFolder === expectedFolder)
      && formFolderValues !== undefined
      && (actionFolder !== undefined || formFolderValues.length > 0)
      && formFolderValues.every((folderId) => folderId === expectedFolder)
    );
  } catch {
    return false;
  }
}

function findNativeFilingUploadControl(
  root: ParentNode,
  uploadUrl: string,
): NativeFilingUploadControl | undefined {
  const namedInputs = Array.from(
    root.querySelectorAll<HTMLInputElement>('input[type="file"][name="mediafile"]'),
  ).filter(isVisibleNativeControl);
  const allInputs = Array.from(
    root.querySelectorAll<HTMLInputElement>('input[type="file"]'),
  ).filter(isVisibleNativeControl);
  const fileInput = allInputs.length === 1
    && namedInputs.length === 1
    && namedInputs[0] === allInputs[0]
    && allInputs[0].name === 'mediafile'
    ? allInputs[0]
    : undefined;
  const form = fileInput?.form;
  if (!fileInput || !form || !isExpectedNativeFormAction(form, uploadUrl)) {
    return undefined;
  }
  const nativeTarget = findNativeFileUploadTarget(root, uploadUrl, fileInput);
  if (!nativeTarget || nativeTarget.fileInput !== fileInput || nativeTarget.mode !== 'create') return undefined;
  return {
    actionUrl: nativeTarget.actionUrl,
    fileInput,
    saveControl: nativeTarget.saveControl,
  };
}

function prepareNativeFilingUploadControl(
  file: File,
  root: ParentNode,
  uploadUrl: string,
): NativeFilingUploadControl | undefined {
  const target = findNativeFilingUploadControl(root, uploadUrl);
  if (
    !target
    || !assignNativeUploadFile(target.fileInput, file)
  ) {
    return undefined;
  }
  return target;
}

export function hasExactNativeFilingUploadTarget(
  root: ParentNode,
  uploadUrl: string,
): boolean {
  return Boolean(findNativeFilingUploadControl(root, uploadUrl));
}

function asNativeFileUploadTarget(
  file: File,
  target: NativeFilingUploadControl,
  uploadUrl: string,
): NativeFileUploadTarget {
  return {
    actionUrl: target.actionUrl,
    fileId: '',
    fileInput: target.fileInput,
    fileName: file.name,
    mode: 'create',
    saveControl: target.saveControl,
  };
}

export function buildNativeFilingUploadAuditInput(
  file: File,
  pageUrl: string,
  uploadUrl: string,
  role?: string,
): BeginHighRiskActionInput {
  const payloadHash = hashNativeSelectedFile({
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
  });
  const folderId = normalizeFolderId(new URL(uploadUrl).searchParams.get('folder')) ?? 'unknown';
  return {
    actionId: 'delegate-native-upload-create',
    featureId: 'filing-cabinet-upload',
    operation: 'fileCreate',
    pageUrl: sanitizeFileAuditUrl(pageUrl),
    result: 'Native File Cabinet upload intent recorded; target continuity is pending.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: {
        hash: HIGH_RISK_AUDIT_NOT_APPLICABLE,
        state: HIGH_RISK_AUDIT_NOT_APPLICABLE,
      },
      dryRun: false,
      payload: {
        hash: payloadHash,
        marker: 'native-filing-upload',
      },
    },
    target: hashOpaqueFileAuditTarget('folder-id', folderId),
    targetUrl: sanitizeFileAuditUrl(uploadUrl),
  };
}

async function completeFilingUploadIntentBestEffort(
  intent: HighRiskAuditEntryV2,
  status: HighRiskAuditFinalStatusV2,
  result: string,
): Promise<void> {
  try {
    await completeHighRiskAction(intent, { result, status });
  } catch {
    // Retain the durable pending intent if the final transition cannot be stored.
  }
}

function isSamePreparedFilingUpload(
  file: File,
  expected: NativeFilingUploadControl,
  expectedSnapshot: NativeUploadFunctionalSnapshot,
  root: ParentNode,
  uploadUrl: string,
): boolean {
  const current = findNativeFilingUploadControl(root, uploadUrl);
  const files = expected.fileInput.files;
  return Boolean(
    current
    && expected.fileInput.isConnected
    && expected.saveControl.isConnected
    && current.fileInput === expected.fileInput
    && current.saveControl === expected.saveControl
    && files?.length === 1
    && files.item(0) === file
    && isSameNativeUploadFunctionalSnapshot(
      expectedSnapshot,
      asNativeFileUploadTarget(file, expected, uploadUrl),
      uploadUrl,
    ),
  );
}

async function delegateNativeFilingUploadAuditedWithSetup(
  file: File,
  root: ParentNode,
  pageUrl: string,
  uploadUrl: string,
  signal: AbortSignal,
  isContextCurrent: () => boolean,
  beforeClick: () => void,
  onClickStart: () => void,
  getCurrentRole?: () => string | undefined,
): Promise<void> {
  if (signal.aborted) throw abortError();
  const target = prepareNativeFilingUploadControl(file, root, uploadUrl);
  if (!target) throw new Error('NetSuite did not accept the selected file.');
  const nativeTarget = asNativeFileUploadTarget(file, target, uploadUrl);
  const functionalSnapshot = captureNativeUploadFunctionalSnapshot(nativeTarget, uploadUrl);
  if (!functionalSnapshot) throw new Error('The exact native NetSuite upload target is unavailable.');

  const visibleDocument = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
    ? root as Document
    : root.ownerDocument ?? document;
  const visibleContext = buildFeatureExclusionContext(pageUrl, visibleDocument);
  const readCurrentRole = (): string | undefined => {
    try {
      return getCurrentRole?.();
    } catch {
      return undefined;
    }
  };
  const expectedRole = getCurrentRole ? readCurrentRole() : visibleContext.role;
  const roleIsCurrent = (): boolean => !getCurrentRole || readCurrentRole() === expectedRole;
  const isPreparedTargetCurrent = (): boolean =>
    isContextCurrent()
    && roleIsCurrent()
    && isSamePreparedFilingUpload(file, target, functionalSnapshot, root, uploadUrl);

  const intent = await beginHighRiskAction(
    buildNativeFilingUploadAuditInput(file, pageUrl, uploadUrl, expectedRole),
  );
  let activeAudit = intent;
  const block = async (
    status: HighRiskAuditFinalStatusV2,
    auditResult: string,
    error: Error,
  ): Promise<never> => {
    await completeFilingUploadIntentBestEffort(activeAudit, status, auditResult);
    throw error;
  };

  if (signal.aborted) {
    return block(
      'cancelled',
      'Native File Cabinet upload was cancelled before delegation.',
      abortError(),
    );
  }
  if (!isPreparedTargetCurrent()) {
    return block(
      'blocked',
      'Native File Cabinet upload was blocked because its role, selected file, or functional target changed after intent storage.',
      new Error('The exact native NetSuite upload target changed before delegation.'),
    );
  }

  try {
    activeAudit = await authorizeHighRiskDelegation(intent, {
      result: 'Native File Cabinet upload delegation authorized; final continuity is pending.',
    });
  } catch {
    return block(
      'error',
      'Native File Cabinet upload was not delegated because authorization could not be persisted.',
      new Error('The native upload authorization could not be persisted.'),
    );
  }

  if (signal.aborted) {
    return block(
      'cancelled',
      'Native File Cabinet upload was cancelled after authorization and before the native click.',
      abortError(),
    );
  }
  if (!isPreparedTargetCurrent()) {
    return block(
      'blocked',
      'Native File Cabinet upload was blocked because its role, selected file, or functional target changed after authorization.',
      new Error('The exact native NetSuite upload target changed before delegation.'),
    );
  }

  const finalTargetIsCurrent = !signal.aborted && isPreparedTargetCurrent();
  if (!finalTargetIsCurrent) {
    return block(
      signal.aborted ? 'cancelled' : 'blocked',
      signal.aborted
        ? 'Native File Cabinet upload was cancelled before its final effect.'
        : 'Native File Cabinet upload was blocked by its final synchronous role, selection, and functional-target revalidation.',
      signal.aborted ? abortError() : new Error('The exact native NetSuite upload target changed before delegation.'),
    );
  }
  try {
    beforeClick();
  } catch {
    return block(
      'blocked',
      'Native File Cabinet upload was blocked because delegation setup failed.',
      new Error('The native upload delegation could not be prepared.'),
    );
  }
  try {
    onClickStart();
  } catch {
    return block(
      'blocked',
      'Native File Cabinet upload was blocked because effect tracking could not be armed.',
      new Error('The native upload effect could not be tracked.'),
    );
  }
  try {
    target.saveControl.click();
  } catch {
    await completeFilingUploadIntentBestEffort(
      activeAudit,
      'delegated-unobservable',
      'The visible NetSuite upload control was invoked after authorization, then threw; a page handler may have started the upload and the outcome is unknown.',
    );
    throw new Error('The native NetSuite upload outcome is unknown after its save control failed.');
  }
  await completeFilingUploadIntentBestEffort(
    activeAudit,
    'delegated-unobservable',
    'Native File Cabinet upload delegated; completion is not observable after navigation.',
  );
}

export function delegateNativeFilingUploadAudited(
  file: File,
  root: ParentNode,
  pageUrl: string,
  uploadUrl: string,
  signal: AbortSignal,
  isContextCurrent: () => boolean,
  getCurrentRole?: () => string | undefined,
): Promise<void> {
  return delegateNativeFilingUploadAuditedWithSetup(
    file,
    root,
    pageUrl,
    uploadUrl,
    signal,
    isContextCurrent,
    () => undefined,
    () => undefined,
    getCurrentRole,
  );
}
function abortError(): DOMException {
  return new DOMException('Filing Cabinet upload was cancelled.', 'AbortError');
}

export function buildFilingBatchInterruptionMessage(input: {
  currentEffectStarted: boolean;
  currentFileIndex: number;
  currentFileName?: string;
  delegatedCount: number;
  reason: string;
  totalCount: number;
}): string {
  const attemptedCount = input.currentEffectStarted
    ? Math.max(input.delegatedCount, input.currentFileIndex + 1)
    : input.delegatedCount;
  const untouchedCount = Math.max(0, input.totalCount - attemptedCount);
  const currentOutcome = input.currentEffectStarted
    ? ` The current file${input.currentFileName ? ` "${input.currentFileName}"` : ''} may already have been submitted; its outcome is unknown.`
    : ' The current file was not delegated.';
  return `Upload batch interrupted after ${input.delegatedCount}/${input.totalCount} file(s) were delegated.${currentOutcome}`
    + ` ${untouchedCount} file(s) were not attempted. ${input.reason}`
    + ' Do not drop this batch again. Refresh the File Cabinet folder, verify the attempted files, then upload only files confirmed missing.';
}

function waitForFrameLoad(
  frame: HTMLIFrameElement,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  const rootWindow = frame.ownerDocument.defaultView ?? window;
  return new Promise<void>((resolve, reject) => {
    const timeout = rootWindow.setTimeout(() => {
      cleanup();
      reject(new Error('The native NetSuite upload page did not finish loading.'));
    }, NATIVE_NAVIGATION_TIMEOUT_MS);
    const cleanup = (): void => {
      rootWindow.clearTimeout(timeout);
      frame.removeEventListener('load', onLoad);
      signal.removeEventListener('abort', onAbort);
    };
    const onLoad = (): void => {
      cleanup();
      resolve();
    };
    const onAbort = (): void => {
      cleanup();
      reject(abortError());
    };
    frame.addEventListener('load', onLoad, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function currentNativeDocument(
  frame: HTMLIFrameElement,
  uploadUrl: string,
): Document | undefined {
  try {
    const expected = new URL(uploadUrl);
    const actual = new URL(frame.contentWindow?.location.href || frame.src);
    const expectedFolder = normalizeFolderId(expected.searchParams.get('folder'));
    const actualFolder = normalizeFolderId(actual.searchParams.get('folder'));
    if (
      actual.origin !== expected.origin
      || actual.pathname.toLowerCase() !== NATIVE_UPLOAD_PATH
      || expectedFolder === undefined
      || actualFolder !== expectedFolder
    ) {
      return undefined;
    }
    return frame.contentDocument ?? undefined;
  } catch {
    return undefined;
  }
}

async function prepareNativeUploadDocument(
  frame: HTMLIFrameElement,
  uploadUrl: string,
  signal: AbortSignal,
): Promise<Document> {
  const current = currentNativeDocument(frame, uploadUrl);
  if (current && findNativeFilingUploadControl(current, uploadUrl)) return current;
  const loaded = waitForFrameLoad(frame, signal);
  frame.src = uploadUrl;
  await loaded;
  const next = currentNativeDocument(frame, uploadUrl);
  if (!next || !findNativeFilingUploadControl(next, uploadUrl)) {
    throw new Error('The exact native NetSuite upload form is unavailable.');
  }
  return next;
}

class SecuredFilingCabinetUploadEntry implements FeatureEntry {
  private controller?: AbortController;
  private dropZone?: HTMLDivElement;
  private iframe?: HTMLIFrameElement;
  private providerDispose?: () => void;
  private status?: HTMLElement;
  private uploadUrl?: string;
  private pageDocument?: Document;
  private pageUrl?: string;

  async onPageLoad(context: FeatureContext): Promise<void> {
    if (context.frame?.isTopFrame === false) return;
    const pageDocument = context.uiAdapter?.contentDocument ?? document;
    const uploadUrl = buildFilingCabinetUploadUrl(context.url, pageDocument);
    const isRedwood = context.uiAdapter?.contentMode === 'redwood'
      || pageDocument.body.dataset.pageTheme === 'redwood';
    const insertionTarget = isRedwood
      ? pageDocument.querySelector('.uir-page-title')
      : pageDocument.querySelector('.uir-list-name');
    if (
      uploadUrl
      && uploadUrl === this.uploadUrl
      && this.dropZone?.isConnected
      && this.providerDispose
    ) {
      return;
    }
    await this.onDisable();
    if (!uploadUrl || !insertionTarget) return;

    const controller = new AbortController();
    this.controller = controller;
    this.uploadUrl = uploadUrl;
    this.pageDocument = pageDocument;
    this.pageUrl = context.url;

    const dropZone = pageDocument.createElement('div');
    dropZone.id = DROP_ZONE_ID;
    dropZone.tabIndex = 0;
    dropZone.setAttribute('role', 'button');
    dropZone.dataset.nspOverlayOwner = 'filing-cabinet-upload';
    dropZone.dataset.nspInjected = 'true';
    dropZone.className = 'nsp-fc-drop-zone';
    Object.assign(dropZone.style, {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      height: '28px',
      padding: '0 12px',
      backgroundColor: '#f0fdf4',
      color: '#166534',
      border: '1px dashed #22c55e',
      borderRadius: '5px',
      fontFamily: isRedwood
        ? '"Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        : '"Open Sans", Arial, Helvetica, sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      cursor: 'pointer',
      verticalAlign: 'middle',
      boxSizing: 'border-box',
      userSelect: 'none',
      whiteSpace: 'nowrap',
      transition: 'background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease',
    });
    if (isRedwood) dropZone.style.marginLeft = '12px';

    const icon = createSvgIcon(pageDocument, 'upload', { size: 14 });
    const label = pageDocument.createElement('span');
    const status = pageDocument.createElement('span');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.style.margin = '0 0 0 6px';
    status.style.color = 'inherit';
    status.style.fontWeight = 'normal';
    status.style.fontSize = '11px';

    const fileInput = pageDocument.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.style.display = 'none';

    dropZone.append(icon, label, status, fileInput);
    this.dropZone = dropZone;
    this.status = status;
    const refreshCopy = (): void => {
      const instruction = t('fileCabinetUploadDropInstruction', 'Drop files here to upload them to the current folder');
      label.textContent = instruction;
      dropZone.setAttribute('aria-label', instruction);
    };
    refreshCopy();
    const unsubscribeLocale = subscribeToLocale(refreshCopy);

    const handleUploadFiles = (files: File[]): void => {
      if (!files.length) return;
      const view = readFileCabinetView(pageDocument, context.url);
      if (!view.folderId) {
        status.textContent = view.unavailableReason ?? 'The current File Cabinet folder is unavailable.';
        return;
      }
      void requestFileCabinetUpload({
        document: pageDocument,
        pageUrl: view.pageUrl,
        folderId: view.folderId,
        files,
        signal: controller.signal,
        isCurrent: () => {
          const current = readFileCabinetView(pageDocument, context.url);
          return this.pageDocument === pageDocument
            && current.revision === view.revision
            && current.folderId === view.folderId;
        },
        onProgress: (current, total) => {
          if (this.status === status) status.textContent = translate('fileCabinetUploadProgress', {
            fallback: 'Delegating {current}/{total}…',
            params: { current, total },
          });
        },
      }).then((result) => {
        if (!controller.signal.aborted && this.status === status) {
          status.textContent = result.state === 'cancelled'
            ? t('fileCabinetUploadCancelled', 'Upload cancelled before delegation completed.')
            : result.state === 'complete'
              ? result.message
              : result.state === 'delegated-unverified'
              ? translate('fileCabinetUploadDelegated', {
                  fallback: '{count} file(s) delegated to NetSuite; creation is not verified. Refresh and verify before retrying.',
                  params: { count: result.delegatedCount },
                })
              : result.state === 'partial'
                ? translate('fileCabinetUploadPartial', {
                    fallback: '{count}/{total} delegation(s) were confirmed. A native effect may already have started and its outcome is unknown. {reason} Refresh and verify attempted files before retrying.',
                    params: {
                      count: result.delegatedCount,
                      total: result.totalCount,
                      reason: /did not finish loading|timed out/i.test(result.message)
                        ? t('fileCabinetUploadNativeTimeout', 'NetSuite did not confirm that the native upload navigation finished.')
                        : t('fileCabinetUploadNativeInterrupted', 'NetSuite interrupted the native upload workflow before its outcome could be confirmed.'),
                    },
                  })
                : result.state === 'blocked'
                  ? t('fileCabinetUploadBlocked', 'NetSuite blocked this batch. Check the current folder, file names, file sizes, and unresolved upload guard before retrying.')
                  : result.state === 'failed'
                    ? t('fileCabinetUploadFailed', 'NetSuite could not start the native upload workflow. Verify the current folder and try again.')
                    : result.message;
        }
      });
    };

    dropZone.addEventListener('click', (event) => {
      if (event.target !== fileInput) {
        fileInput.click();
      }
    }, { signal: controller.signal });

    fileInput.addEventListener('change', () => {
      if (fileInput.files?.length) {
        handleUploadFiles(Array.from(fileInput.files));
        fileInput.value = '';
      }
    }, { signal: controller.signal });

    dropZone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        fileInput.click();
      }
    }, { signal: controller.signal });

    dropZone.addEventListener('mouseenter', () => {
      dropZone.style.backgroundColor = '#dcfce7';
      dropZone.style.borderColor = '#16a34a';
    }, { signal: controller.signal });
    dropZone.addEventListener('mouseleave', () => {
      dropZone.style.backgroundColor = '#f0fdf4';
      dropZone.style.borderColor = '#22c55e';
      dropZone.style.boxShadow = 'none';
    }, { signal: controller.signal });

    controller.signal.addEventListener('abort', () => {
      unsubscribeLocale();
      dropZone.remove();
      this.iframe?.remove();
      releaseFileCabinetSiblingHost(pageDocument);
    }, { once: true });
    dropZone.addEventListener('dragover', (event) => {
      event.preventDefault();
      dropZone.style.backgroundColor = '#bbf7d0';
      dropZone.style.borderColor = '#15803d';
      dropZone.style.boxShadow = '0 0 0 2px rgba(34, 197, 94, 0.3)';
    }, { signal: controller.signal });
    dropZone.addEventListener('dragleave', () => {
      dropZone.style.backgroundColor = '#f0fdf4';
      dropZone.style.borderColor = '#22c55e';
      dropZone.style.boxShadow = 'none';
    }, { signal: controller.signal });
    dropZone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropZone.style.backgroundColor = '#f0fdf4';
      dropZone.style.borderColor = '#22c55e';
      dropZone.style.boxShadow = 'none';
      const files = Array.from(event.dataTransfer?.files ?? []);
      handleUploadFiles(files);
    }, { signal: controller.signal });

    const mediaTable = pageDocument.getElementById('tbl_medialist');
    if (mediaTable) {
      mediaTable.addEventListener('dragover', (event) => {
        event.preventDefault();
        dropZone.style.backgroundColor = '#bbf7d0';
        dropZone.style.borderColor = '#15803d';
        dropZone.style.boxShadow = '0 0 0 2px rgba(34, 197, 94, 0.3)';
      }, { signal: controller.signal });
      mediaTable.addEventListener('dragleave', () => {
        dropZone.style.backgroundColor = '#f0fdf4';
        dropZone.style.borderColor = '#22c55e';
        dropZone.style.boxShadow = 'none';
      }, { signal: controller.signal });
      mediaTable.addEventListener('drop', (event) => {
        event.preventDefault();
        dropZone.style.backgroundColor = '#f0fdf4';
        dropZone.style.borderColor = '#22c55e';
        dropZone.style.boxShadow = 'none';
        const files = Array.from(event.dataTransfer?.files ?? []);
        handleUploadFiles(files);
      }, { signal: controller.signal });
    }

    const providerDispose = registerFileCabinetUploadProvider(
      pageDocument,
      (request) => {
        if (
          controller.signal.aborted
          || this.controller !== controller
          || this.pageDocument !== pageDocument
        ) {
          return Promise.resolve({
            state: 'cancelled',
            delegatedCount: 0,
            totalCount: request.files.length,
            message: 'Upload cancelled.',
          });
        }
        return this.uploadBatch(request, controller);
      },
    );
    this.providerDispose = providerDispose;
    context.scope?.add(() => {
      controller.abort();
      if (this.providerDispose === providerDispose) {
        providerDispose();
        this.providerDispose = undefined;
      }
      releaseFileCabinetSiblingHost(pageDocument);
    });
    getFileCabinetSiblingHost(pageDocument).appendChild(dropZone);
    context.scope?.trackNode(dropZone);
  }

  private ensureUploadFrame(pageDocument: Document): HTMLIFrameElement {
    if (this.iframe?.isConnected && this.iframe.ownerDocument === pageDocument) return this.iframe;
    this.iframe?.remove();
    const frame = pageDocument.createElement('iframe');
    frame.id = UPLOAD_FRAME_ID;
    frame.title = 'NetSuite native File Cabinet upload';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, {
      border: '0',
      clipPath: 'inset(50%)',
      height: '1px',
      overflow: 'hidden',
      pointerEvents: 'none',
      position: 'absolute',
      width: '1px',
    });
    frame.referrerPolicy = 'same-origin';
    frame.setAttribute('sandbox', 'allow-forms allow-same-origin allow-scripts');
    pageDocument.body.append(frame);
    this.iframe = frame;
    return frame;
  }

  private async uploadBatch(
    request: UploadRequest,
    providerController?: AbortController,
  ): Promise<UploadResult> {
    const { files, pageUrl } = request;
    const status = this.status;
    const pageDocument = this.pageDocument ?? status?.ownerDocument;
    if (!status || !pageDocument || pageDocument !== request.document) {
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: 'The File Cabinet upload view is unavailable.' };
    }
    if (
      request.signal.aborted
      || (providerController && (
        providerController.signal.aborted
        || this.controller !== providerController
      ))
    ) {
      return { state: 'cancelled', delegatedCount: 0, totalCount: files.length, message: 'Upload cancelled.' };
    }
    const pageTarget = new URL(pageUrl);
    pageTarget.searchParams.set('folder', request.folderId);
    const uploadUrl = buildFilingCabinetUploadUrl(pageTarget.href, pageDocument);
    if (!uploadUrl || normalizeFolderId(new URL(uploadUrl).searchParams.get('folder')) !== request.folderId) {
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: 'The exact File Cabinet folder is unavailable.' };
    }
    const validation = validateFilingCabinetUploadBatch(files);
    if (!validation.ok) {
      const message = {
        empty: 'Drop at least one file.',
        'duplicate-file-name': 'A batch cannot contain duplicate file names, including case-only or Unicode-equivalent variants.',
        'file-too-large': `Each file must be at most ${MAX_FILING_CABINET_FILE_BYTES} bytes.`,
        'invalid-file-name': 'A file name is invalid.',
        'invalid-file-size': 'A file size is invalid.',
        'too-many-files': `Drop at most ${MAX_FILING_CABINET_BATCH_FILES} files at once.`,
      }[validation.reason];
      status.textContent = message;
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message };
    }

    const fingerprint = getFilingCabinetBatchFingerprint(uploadUrl, validation.files);
    if (!fingerprint) {
      status.textContent = 'The exact File Cabinet batch target is invalid.';
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: status.textContent ?? 'The exact File Cabinet batch target is invalid.' };
    }
    const guardDocument = status.ownerDocument;
    const reservation = reserveFilingCabinetBatch(guardDocument, fingerprint);
    if (reservation.state === 'unresolved') {
      status.textContent = reservation.message;
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: reservation.message };
    }
    if (reservation.state === 'in-flight') {
      status.textContent = 'An upload batch is already in progress.';
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: status.textContent ?? 'An upload batch is already in progress.' };
    }
    if (reservation.state === 'full') {
      status.textContent = 'The unresolved upload guard is full. Reload and verify File Cabinet before another batch.';
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: status.textContent ?? 'The unresolved upload guard is full.' };
    }
    if (reservation.state !== 'reserved') {
      status.textContent = 'The unresolved upload guard is invalid. Reload before another batch.';
      return { state: 'blocked', delegatedCount: 0, totalCount: files.length, message: status.textContent ?? 'The unresolved upload guard is invalid.' };
    }
    if (!providerController) {
      releaseFilingCabinetBatch(guardDocument, fingerprint);
      return { state: 'cancelled', delegatedCount: 0, totalCount: files.length, message: 'Upload cancelled.' };
    }
    const operationController = new AbortController();
    const abort = (): void => operationController.abort();
    request.signal.addEventListener('abort', abort, { once: true });
    providerController.signal.addEventListener('abort', abort, { once: true });
    if (request.signal.aborted || providerController.signal.aborted) abort();
    if (operationController.signal.aborted) {
      releaseFilingCabinetBatch(guardDocument, fingerprint);
      return { state: 'cancelled', delegatedCount: 0, totalCount: files.length, message: 'Upload cancelled.' };
    }
    const nativeForm = pageDocument.querySelector<HTMLFormElement>('form[name="footer_actions_form"]');
    const useDirectBatch = Boolean(nativeForm);
    const frame = useDirectBatch ? null : this.ensureUploadFrame(pageDocument);
    const signal = operationController.signal;
    let currentEffectStarted = false;
    let currentFileIndex = -1;
    let delegatedCount = 0;
    try {
      for (let index = 0; index < validation.files.length; index += 1) {
        if (signal.aborted) throw abortError();
        if (!request.isCurrent()) throw new Error('The File Cabinet view changed before delegation.');
        const file = validation.files[index];
        currentFileIndex = index;
        currentEffectStarted = false;
        status.textContent = `Uploading ${index + 1}/${validation.files.length}: ${file.name}`;
        request.onProgress?.(index + 1, validation.files.length);

        if (useDirectBatch && nativeForm) {
          currentEffectStarted = true;
          await tryDirectBatchUpload(file, request.folderId, pageDocument, signal);
          currentEffectStarted = false;
          delegatedCount += 1;
        } else {
          const activeFrame = frame ?? this.ensureUploadFrame(pageDocument);
          const nativeDocument = await prepareNativeUploadDocument(
            activeFrame,
            uploadUrl,
            signal,
          );
          let navigated: Promise<void> | undefined;
          await delegateNativeFilingUploadAuditedWithSetup(
            file,
            nativeDocument,
            pageUrl,
            uploadUrl,
            signal,
            () => this.pageDocument === pageDocument
              && request.isCurrent()
              && currentNativeDocument(activeFrame, uploadUrl) === nativeDocument,
            () => {
              navigated = waitForFrameLoad(activeFrame, signal);
              void navigated.catch(() => undefined);
            },
            () => {
              currentEffectStarted = true;
            },
            () => buildFeatureExclusionContext(pageUrl, pageDocument).role,
          );
          if (!navigated) throw new Error('The native upload navigation was not observed.');
          await navigated;
          currentEffectStarted = false;
          delegatedCount += 1;
        }
      }

      if (useDirectBatch) {
        releaseFilingCabinetBatch(guardDocument, fingerprint);
        const successMessage = `${validation.files.length} file(s) uploaded successfully.`;
        status.textContent = successMessage;
        refreshNetSuiteFolder(pageDocument, request.folderId);
        return {
          state: 'complete',
          delegatedCount,
          totalCount: validation.files.length,
          message: successMessage,
        };
      }

      const unresolvedMessage = `${validation.files.length} file(s) were delegated to NetSuite, but upload completion is not observable. Do not drop this batch again. Refresh the folder list, verify the files, then upload only files confirmed missing.`;
      markFilingCabinetBatchUnresolved(guardDocument, fingerprint, unresolvedMessage);
      status.textContent = unresolvedMessage;
      return {
        state: 'delegated-unverified',
        delegatedCount,
        totalCount: validation.files.length,
        message: unresolvedMessage,
      };
    } catch (error) {
      const reason = error instanceof Error
        ? error.message
        : 'The native NetSuite upload could not be delegated.';
      if (delegatedCount > 0 || currentEffectStarted) {
        const unresolvedMessage = buildFilingBatchInterruptionMessage({
          currentEffectStarted,
          currentFileIndex,
          currentFileName: validation.files[currentFileIndex]?.name,
          delegatedCount,
          reason,
          totalCount: validation.files.length,
        });
        markFilingCabinetBatchUnresolved(guardDocument, fingerprint, unresolvedMessage);
        if (!signal.aborted) status.textContent = unresolvedMessage;
        return {
          state: 'partial',
          delegatedCount,
          totalCount: validation.files.length,
          message: unresolvedMessage,
        };
      } else {
        releaseFilingCabinetBatch(guardDocument, fingerprint);
        if (!signal.aborted) status.textContent = reason;
        return {
          state: signal.aborted ? 'cancelled' : 'failed',
          delegatedCount: 0,
          totalCount: validation.files.length,
          message: signal.aborted ? 'Upload cancelled.' : reason,
        };
      }
    } finally {
      request.signal.removeEventListener('abort', abort);
      providerController.signal.removeEventListener('abort', abort);
    }
  }

  async onDisable(): Promise<void> {
    const pageDocument = this.pageDocument;
    this.controller?.abort();
    this.controller = undefined;
    this.providerDispose?.();
    this.providerDispose = undefined;
    this.dropZone?.remove();
    this.dropZone = undefined;
    this.iframe?.remove();
    this.iframe = undefined;
    this.status = undefined;
    this.uploadUrl = undefined;
    this.pageDocument = undefined;
    this.pageUrl = undefined;
    if (pageDocument) releaseFileCabinetSiblingHost(pageDocument);
  }
}

export default new SecuredFilingCabinetUploadEntry();
