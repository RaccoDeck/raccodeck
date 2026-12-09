import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendAuditWarnings, getCurrentFileCabinetFolderId as currentFolderId, getFileCabinetArtifactContextKey as artifactContextKey } from '../../core/netsuite/file-cabinet-context';
import {
  detectPageWriteCapabilities,
  type FileWriteOperation,
} from '../../core/page-bridge/page-write-runner';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { buildFileCabinetUiWorkflowExport, detectFileCabinetUiWorkflow, formatFileCabinetUiWorkflowSummary } from '../../core/write/file-cabinet-ui-workflow';
import { appendNativeFileUploadAssistant } from '../../core/write/native-file-upload';
import {
  findNativeScriptFileInputForUrl,
  isScriptFileUploadUrl,
  MAX_SCRIPT_UPLOAD_BYTES,
  mountNativeScriptFileDropZone,
  SCRIPT_DROP_ZONE_ID,
} from '../../core/write/native-script-file-drop';
import {
  getFileWriteRetryFingerprint,
  hashFileWriteContents,
  releaseFileWriteRetryFingerprint,
  reserveFileWriteRetryFingerprint,
  runAuditedFileWriteOperation,
  shouldLatchFileWriteRetry,
} from '../../core/write/file-write-audit';
import { createDisposableUatMarker } from '../../core/write/disposable-uat';
import { buildFileWriteCapabilityProbeExport, formatFileWriteCapabilityProbeSummary } from '../../core/write/file-capability-probe';
import { detectDomNativeWriteCapabilities, type WriteCapabilityReport } from '../../core/write/write-capability-detector';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { isFeatureEnabled, getFeatureToggles } from '../../core/storage/feature-toggles';
import { scriptFileLabManifest } from './module.manifest';
import { t } from '../../ui/i18n';

interface DisposableScriptArtifact {
  contextKey?: string;
  fileId: string;
  fileName: string;
  folderId: string;
  marker: string;
}

let lastScriptArtifact: DisposableScriptArtifact | undefined;

export function buildDisposableScriptName(marker: string): string {
  return `${marker.trim() || 'raccodeck'}-script-file-lab.js`;
}

export function buildDisposableScriptContents(
  marker: string,
  revision: 'created' | 'updated' = 'created',
): string {
  const markerLiteral = JSON.stringify(marker.trim())
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return [
    '/**',
    ' * RaccoDeck disposable Script File Lab generated file.',
    ` * Revision: ${revision}.`,
    ' * This file is not deployed or executed.',
    ' */',
    'define([], () => ({ marker: ' + markerLiteral + ' }));',
    '',
  ].join('\n');
}

export function buildScriptFileCreateOperation(marker: string, folderId: string): FileWriteOperation {
  const contents = buildDisposableScriptContents(marker);
  return {
    contentHash: hashFileWriteContents(contents),
    contents,
    fileName: buildDisposableScriptName(marker),
    fileType: 'JAVASCRIPT',
    folderId,
    kind: 'fileCreate',
  };
}

export function buildScriptFileUpdateOperation(artifact: DisposableScriptArtifact): FileWriteOperation {
  const contents = buildDisposableScriptContents(artifact.marker, 'updated');
  return {
    contentHash: hashFileWriteContents(contents),
    contents,
    fileId: artifact.fileId,
    fileName: artifact.fileName,
    fileType: 'JAVASCRIPT',
    folderId: artifact.folderId,
    kind: 'fileUpdate',
  };
}

export function buildScriptFileDeleteOperation(artifact: DisposableScriptArtifact, _confirmation?: string): FileWriteOperation {
  return {
    fileId: artifact.fileId,
    kind: 'fileDelete',
  };
}

/** @deprecated File operations no longer require per-operation confirmation phrases. */
export function withScriptFileWriteConfirmation(operation: FileWriteOperation, _confirmation: string): FileWriteOperation {
  return operation;
}

export function formatScriptFileWritePreview(operation: FileWriteOperation): string {
  if (operation.kind === 'fileCreate') {
    return `Create ${operation.fileName} in folder ${operation.folderId}; hash ${operation.contentHash}`;
  }
  if (operation.kind === 'fileUpdate') {
    return `Replace script file ${operation.fileId} with ${operation.fileName}; hash ${operation.contentHash}`;
  }
  return `Delete script file ${operation.fileId}`;
}

function appendInput(parent: HTMLElement, labelText: string, value: string, testId?: string): HTMLInputElement {
  const document = parent.ownerDocument;
  const label = document.createElement('label');
  label.textContent = labelText;
  label.style.display = 'grid';
  label.style.gap = '4px';
  const input = document.createElement('input');
  if (testId) input.dataset.testid = testId;
  input.value = value;
  label.append(input);
  parent.append(label);
  return input;
}

interface ButtonBusyGroup {
  busy: boolean;
  buttons: Set<HTMLButtonElement>;
  refresh?: () => void;
}

function appendScriptFileLabButton(
  parent: HTMLElement,
  label: string,
  onClick: () => void | Promise<void>,
  disabled = false,
  busyGroup?: ButtonBusyGroup,
): HTMLButtonElement {
  const document = parent.ownerDocument;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  busyGroup?.buttons.add(button);
  button.addEventListener('click', () => {
    if (busyGroup?.busy) return;
    const run = async (): Promise<void> => {
      if (busyGroup) {
        busyGroup.busy = true;
        for (const candidate of busyGroup.buttons) candidate.disabled = true;
      }
      try {
        await onClick();
      } finally {
        if (busyGroup) {
          busyGroup.busy = false;
          for (const candidate of busyGroup.buttons) candidate.disabled = false;
          busyGroup.refresh?.();
        }
      }
    };
    void run();
  });
  parent.append(button);
  return button;
}

function appendWorkflowSummary(parent: HTMLElement, lines: string[]): void {
  const document = parent.ownerDocument;
  const section = document.createElement('section');
  section.dataset.testid = 'script-file-ui-workflow';
  section.style.border = '1px solid var(--nsp-border, rgba(148, 163, 184, 0.35))';
  section.style.borderRadius = '6px';
  section.style.padding = '8px';
  const heading = document.createElement('h4');
  heading.textContent = 'UI-assisted native target';
  const list = document.createElement('ul');
  list.style.margin = '6px 0 0';
  list.style.paddingLeft = '18px';
  for (const line of lines) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  section.append(heading, list);
  parent.append(section);
}

function scriptFileActionId(operation: FileWriteOperation): string {
  return operation.kind === 'fileCreate'
    ? 'create-disposable-script-file'
    : operation.kind === 'fileUpdate'
      ? 'replace-disposable-script-file'
      : 'delete-disposable-script-file';
}

function unexpectedScriptFileResult(operation: FileWriteOperation): string {
  return `Unexpected script file ${operation.kind.slice('file'.length).toLocaleLowerCase()} result.`;
}

function renderScriptFileLabLockedState(container: HTMLElement, moduleEnabled: boolean): void {
  const document = container.ownerDocument;
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '8px';
  const heading = document.createElement('h3');
  heading.textContent = 'Module disabled';
  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Enable this module to use its audited disposable file workflow.';
  root.append(heading, summary);
  if (!moduleEnabled) {
    const moduleSummary = document.createElement('p');
    moduleSummary.className = 'muted';
    moduleSummary.textContent = 'This module is disabled.';
    root.append(moduleSummary);
  }
  container.textContent = '';
  container.append(root);
}

export function renderScriptFileLabPanel(
  container: HTMLElement,
  context: FeatureContext,
  powerModeEnabled = false,
  moduleEnabled = true,
  _highRiskMode: unknown = 'off',
): void {
  if (!moduleEnabled) {
    renderScriptFileLabLockedState(container, moduleEnabled);
    return;
  }

  const pageDocument = context.uiAdapter?.contentDocument ?? document;
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const contextUrl = context.url || (hostDocument === document
    ? location.href
    : hostDocument.location?.href || location.href);
  const getCurrentPageUrl = (): string => hostDocument === document
    ? location.href
    : hostDocument.location?.href || contextUrl;
  {
  const document = container.ownerDocument;
  const navigator = document.defaultView?.navigator ?? globalThis.navigator;
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  const visibleContext = buildFeatureExclusionContext(contextUrl, pageDocument);
  const liveFolderId = currentFolderId(contextUrl);
  if (lastScriptArtifact) {
    const liveArtifactKey = artifactContextKey(
      contextUrl,
      visibleContext.accountId,
      visibleContext.role,
      liveFolderId,
    );
    if (lastScriptArtifact.contextKey !== liveArtifactKey) lastScriptArtifact = undefined;
  }
  const marker = createDisposableUatMarker();
  const folderId = lastScriptArtifact?.folderId ?? liveFolderId;
  const domCapabilities = detectDomNativeWriteCapabilities(pageDocument, contextUrl);
  const uiWorkflow = detectFileCabinetUiWorkflow(pageDocument, contextUrl, {

    fileId: lastScriptArtifact?.fileId ?? '',
    fileName: lastScriptArtifact?.fileName ?? buildDisposableScriptName(lastScriptArtifact?.marker ?? marker),
    folderId,
    marker: lastScriptArtifact?.marker ?? marker,
  });
  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Creates, replaces, and deletes .js files through typed or visible NetSuite capabilities. The naming marker labels generated UAT files; it is not an authorization or deletion guard. Files are not deployed or executed.';
  root.append(summary);
  const capability = document.createElement('p');
  capability.className = domCapabilities.fileCabinetPage ? 'muted' : 'warning';
  capability.textContent = domCapabilities.fileCabinetPage
    ? 'File Cabinet page detected. N/file is normally server-side only in client pages; use the probe as diagnostics or delegate to a visible native script file form.'
    : 'Open a native File Cabinet or SuiteScripts file page before using UI-assisted script file workflows.';
  root.append(capability);

  appendWorkflowSummary(root, formatFileCabinetUiWorkflowSummary(uiWorkflow));
  const nativeScriptInput = isScriptFileUploadUrl(contextUrl)
    ? findNativeScriptFileInputForUrl(pageDocument, contextUrl)
    : undefined;
  if (nativeScriptInput) appendNativeFileUploadAssistant(root, pageDocument, contextUrl, {
    auditPending: t('nativeFileUploadAuditPending', 'Native upload was delegated; its durable audit outcome remains pending. Do not retry this selection.'),
    cancel: t('nativeFileUploadCancel', 'Cancel pending upload'),
    cancelled: t('nativeFileUploadCancelled', 'Native upload delegation cancelled before the NetSuite action.'),
    delegate: t('nativeFileUploadDelegate', 'Delegate native upload'),
    delegating: t('nativeFileUploadDelegating', 'Native upload delegated. NetSuite may navigate before its result is visible.'),
    dropMultiple: t('nativeFileUploadDropMultiple', 'Drop exactly one file at a time.'),
    dropPrompt: t('nativeFileUploadDropPrompt', 'Drop one file here, or click to use the visible NetSuite file picker.'),
    dropSelected: (file) => `${t('nativeFileUploadDropSelected', 'Dropped file')}: ${file.name} (${file.size} bytes, ${file.type})`,
    dropUnavailable: t('nativeFileUploadDropUnavailable', 'NetSuite did not accept this dropped file. Use its visible file picker instead.'),
    fileSelected: (file) => `${t('nativeFileUploadFileSelected', 'Selected file')}: ${file.name} (${file.size} bytes, ${file.type})`,
    noFileSelected: t('nativeFileUploadNoFileSelected', 'Choose a file with the visible NetSuite file field first.'),
    progress: ({ current, label, maximum }) => {
      const amount = current === undefined ? '' : maximum === undefined ? String(current) : `${current}/${maximum}`;
      return [t('nativeFileUploadProgress', 'Native upload progress'), label, amount].filter(Boolean).join(': ');
    },    recordFailed: t('nativeFileUploadRecordFailed', 'The upload was not delegated because its local intent audit could not be recorded.'),
    retry: t('nativeFileUploadRetry', 'Retry native upload'),
    selectionChanged: t('nativeFileUploadSelectionChanged', 'The selected file changed before delegation. Review the current selection and retry.'),
    selectionRejected: (reason) => reason,
    targetChanged: t('nativeFileUploadTargetChanged', 'The visible NetSuite upload target changed before delegation. Review the current target and retry.'),
    summary: t('nativeFileUploadSummary', 'Uses only the file already selected in NetSuite’s visible field. It does not read file contents or call an upload API.'),
    title: t('nativeFileUploadTitle', 'Native file upload'),
    visibleCollision: (fileName) => `${t('nativeFileUploadVisibleCollision', 'Visible name collision')}: ${fileName}. ${t('nativeFileUploadVisibleCollisionAdvice', 'Verify NetSuite collision behavior before continuing.')}`,
  }, {
    actionId: 'delegate-native-upload',
    allowedExtensions: ['.js'],
    expectedFileInput: nativeScriptInput,
    featureId: 'script-file-lab',
    maximumBytes: MAX_SCRIPT_UPLOAD_BYTES,
    minimumBytes: 1,
    getCurrentRole: () => buildFeatureExclusionContext(getCurrentPageUrl(), pageDocument).role,
    role: visibleContext.role,
    signal: context.scope?.signal,
  });

  const markerInput = appendInput(root, 'Optional UAT file naming marker', lastScriptArtifact?.marker ?? marker, 'script-file-marker');
  const folderInput = appendInput(root, 'SuiteScripts folder internal id', folderId, 'script-file-folder');
  const artifactInput = appendInput(root, 'Script file internal id', lastScriptArtifact?.fileId ?? '', 'script-file-artifact');

  let replaceButton: HTMLButtonElement | undefined;
  let deleteButton: HTMLButtonElement | undefined;
  const writeBusyGroup: ButtonBusyGroup = { busy: false, buttons: new Set() };
  const syncArtifactControls = (): void => {
    const artifactId = artifactInput.value.trim();
    const invalid = !/^[1-9]\d*$/.test(artifactId);
    if (replaceButton) replaceButton.disabled = invalid || writeBusyGroup.busy;
    if (deleteButton) deleteButton.disabled = invalid || writeBusyGroup.busy;
  };
  writeBusyGroup.refresh = syncArtifactControls;
  artifactInput.addEventListener('input', syncArtifactControls);
  const preview = document.createElement('pre');
  preview.dataset.testid = 'script-file-write-preview';
  preview.textContent = [
    `Create: ${formatScriptFileWritePreview(buildScriptFileCreateOperation(markerInput.value.trim(), folderInput.value.trim()))}`,
    artifactInput.value
      ? `Replace: ${formatScriptFileWritePreview(buildScriptFileUpdateOperation({
        fileId: artifactInput.value.trim(),
        fileName: buildDisposableScriptName(markerInput.value.trim()),
        folderId: folderInput.value.trim(),
        marker: markerInput.value.trim(),
      }))}`
      : 'Replace: enter a disposable script file id first.',
  ].join('\n');
  root.append(preview);
  const status = document.createElement('p');
  status.dataset.testid = 'script-file-write-status';
  status.className = 'muted';
  root.append(status);
  const runGuardedFileWrite = async (
    operation: FileWriteOperation,
    options: Parameters<typeof runAuditedFileWriteOperation>[2],
  ) => {
    const fingerprint = getFileWriteRetryFingerprint(operation, contextUrl);
    const reservation = reserveFileWriteRetryFingerprint(pageDocument, fingerprint);
    if (reservation === 'invalid') {
      return { auditWarnings: [], error: 'The unresolved-operation guard is invalid. Reload the page before any script file write.' };
    }
    if (reservation === 'duplicate') {
      return {
        auditWarnings: [],
        error: 'This exact script file operation is already in progress or has an unresolved prior outcome. Change an input or reload, then verify NetSuite before any retry.',
      };
    }
    if (reservation === 'full') {
      return {
        auditWarnings: [],
        error: 'The unresolved-operation guard is full. Reload and verify File Cabinet before any further write.',
      };
    }
    try {
      const execution = await runAuditedFileWriteOperation(operation, contextUrl, options);
      if (!shouldLatchFileWriteRetry(execution)) {
        releaseFileWriteRetryFingerprint(pageDocument, fingerprint);
      }
      return execution;
    } catch {
      return {
        auditWarnings: [],
        error: 'The script file operation ended without an observable result. Do not retry until File Cabinet is verified.',
        outcomeUnknown: true,
      };
    }
  };

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  let lastProbeReport: WriteCapabilityReport | undefined;

  const probeButton = appendScriptFileLabButton(toolbar, 'Probe script file capability', async () => {
    probeButton.disabled = true;
    probeButton.setAttribute('aria-busy', 'true');
    status.className = 'muted';
    status.textContent = 'Probing standalone script file write capability...';
    try {
      const result = await detectPageWriteCapabilities(8000);
      if (!result.ok) {
        status.className = 'warning';
        status.textContent = `Capability probe failed: ${result.error}`;
        return;
      }
      status.className = result.data.recommendedFilePath === 'none' ? 'warning' : 'muted';
      lastProbeReport = result.data;
      copyProbeButton.disabled = false;
      status.textContent = formatFileWriteCapabilityProbeSummary(result.data);
    } finally {
      probeButton.disabled = false;
      probeButton.removeAttribute('aria-busy');
    }
  });
  const copyProbeButton = appendScriptFileLabButton(toolbar, 'Copy capability JSON', () => {
    if (!lastProbeReport) {
      status.className = 'warning';
      status.textContent = 'Run the capability probe before copying JSON.';
      return;
    }
    const payload = buildFileWriteCapabilityProbeExport('script-file-lab', contextUrl, lastProbeReport);
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).then(() => {
      status.className = 'muted';
      status.textContent = 'Capability JSON copied.';
    }).catch(() => undefined);
  }, true);
  appendScriptFileLabButton(toolbar, 'Copy UI target JSON', () => {
    if (!navigator.clipboard?.writeText) {
      status.className = 'warning';
      status.textContent = 'Clipboard is not available for UI target JSON.';
      return;
    }
    const markerValue = markerInput.value.trim();
    const target = {
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableScriptName(markerValue),
      folderId: folderInput.value.trim(),
      marker: markerValue,
    };
    const report = detectFileCabinetUiWorkflow(pageDocument, contextUrl, target);
    const payload = buildFileCabinetUiWorkflowExport('script-file-lab', contextUrl, target, report);
    void navigator.clipboard.writeText(JSON.stringify(payload, null, 2)).then(() => {
      status.className = report.actions.create.ready || report.actions.update.ready || report.actions.delete.ready ? 'muted' : 'warning';
      status.textContent = 'UI target JSON copied.';
    }).catch(() => undefined);
  });

  appendScriptFileLabButton(toolbar, 'Create disposable script file', async () => {
    const markerValue = markerInput.value.trim();
    const folderId = folderInput.value.trim();
    if (!/^-?\d+$/.test(folderId)) {
      status.textContent = 'A signed numeric folder id is required.';
      return;
    }
    const operation = buildScriptFileCreateOperation(markerValue, folderId);
    const execution = await runGuardedFileWrite(operation, {
      actionId: scriptFileActionId(operation),
      featureId: 'script-file-lab',
      marker: markerValue,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(getCurrentPageUrl(), pageDocument).role,
      signal: context.scope?.signal,
      unexpectedResultError: unexpectedScriptFileResult(operation),
    });
    const resultData = execution.result;
    const error = execution.error;
    if (execution.outcomeUnknown || resultData?.outcome === 'unknown') {
      status.className = 'warning';
      status.textContent = appendAuditWarnings(
        resultData?.cleanup?.guidance ?? error ?? 'The create outcome is unknown. Do not retry until File Cabinet is verified.',
        execution.auditWarnings,
      );
      return;
    }
    if (!resultData) {
      status.className = 'warning';
      status.textContent = appendAuditWarnings(error || 'Unexpected script file create result.', execution.auditWarnings);
      return;
    }
    if (!resultData.fileId) {
      status.className = 'warning';
      status.textContent = 'The create result did not include a valid file id. Verify File Cabinet before retrying.';
      return;
    }
    lastScriptArtifact = {
      contextKey: artifactContextKey(contextUrl, visibleContext.accountId, visibleContext.role, liveFolderId),
      fileId: resultData.fileId,
      fileName: resultData.fileName || buildDisposableScriptName(markerValue),
      folderId,
      marker: markerValue,
    };
    renderScriptFileLabPanel(container, context, powerModeEnabled, moduleEnabled, _highRiskMode);
    const nextStatus = container.querySelector<HTMLElement>('[data-testid="script-file-write-status"]');
    if (nextStatus) {
      nextStatus.className = execution.auditWarnings.length ? 'warning' : 'muted';
      nextStatus.textContent = appendAuditWarnings(
        `Created disposable script file ${resultData.fileId}.`,
        execution.auditWarnings,
      );
    }
  }, false, writeBusyGroup);

  replaceButton = appendScriptFileLabButton(toolbar, 'Replace disposable script file', async () => {
    const artifact = {
      contextKey: artifactContextKey(contextUrl, visibleContext.accountId, visibleContext.role, liveFolderId),
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableScriptName(markerInput.value.trim()),
      folderId: folderInput.value.trim(),
      marker: markerInput.value.trim(),
    };
    if (!/^[1-9]\d*$/.test(artifact.fileId) || !/^-?\d+$/.test(artifact.folderId)) {
      status.textContent = 'A positive numeric file id and signed numeric folder id are required.';
      return;
    }
    const operation = buildScriptFileUpdateOperation(artifact);
    const execution = await runGuardedFileWrite(operation, {
      actionId: scriptFileActionId(operation),
      featureId: 'script-file-lab',
      marker: artifact.marker,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(getCurrentPageUrl(), pageDocument).role,
      signal: context.scope?.signal,
      unexpectedResultError: unexpectedScriptFileResult(operation),
    });
    const resultData = execution.result;
    const error = execution.error;
    if (execution.outcomeUnknown || resultData?.outcome === 'unknown') {
      status.className = 'warning';
      status.textContent = appendAuditWarnings(
        resultData?.cleanup?.guidance ?? error ?? 'The replacement outcome is unknown. Do not retry until File Cabinet is verified.',
        execution.auditWarnings,
      );
      return;
    }
    if (!resultData) {
      status.className = 'warning';
      status.textContent = appendAuditWarnings(error || 'Unexpected script file update result.', execution.auditWarnings);
      return;
    }
    if (!resultData.fileId) {
      status.className = 'warning';
      status.textContent = 'The replacement result did not include a valid file id. Verify File Cabinet before retrying.';
      return;
    }
    lastScriptArtifact = { ...artifact, fileId: resultData.fileId };
    renderScriptFileLabPanel(container, context, powerModeEnabled, moduleEnabled, _highRiskMode);
    const nextStatus = container.querySelector<HTMLElement>('[data-testid="script-file-write-status"]');
    if (nextStatus) {
      const partial = resultData.outcome === 'partial' && resultData.cleanup?.step === 'delete-original'
        ? resultData.cleanup
        : undefined;
      nextStatus.className = partial || execution.auditWarnings.length ? 'warning' : 'muted';
      const message = partial
        ? `Replacement script file ${resultData.fileId} was created, but original file ${partial.originalFileId} remains. ${partial.guidance}`
        : `Replaced script file ${resultData.fileId}.`;
      nextStatus.textContent = appendAuditWarnings(message, execution.auditWarnings);
    }
  }, !artifactInput.value, writeBusyGroup);

  deleteButton = appendScriptFileLabButton(toolbar, 'Delete disposable script file', async () => {
    const artifact = {
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableScriptName(markerInput.value.trim()),
      folderId: folderInput.value.trim(),
      marker: markerInput.value.trim(),
    };
    if (!/^[1-9]\d*$/.test(artifact.fileId)) {
      status.textContent = 'A positive numeric file id is required.';
      return;
    }
    const operation = buildScriptFileDeleteOperation(artifact);
    const execution = await runGuardedFileWrite(operation, {
      actionId: scriptFileActionId(operation),
      featureId: 'script-file-lab',
      marker: artifact.marker,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(getCurrentPageUrl(), pageDocument).role,
      signal: context.scope?.signal,
      unexpectedResultError: unexpectedScriptFileResult(operation),
    });
    const resultData = execution.result;
    const error = execution.error;
    if (execution.outcomeUnknown || resultData?.outcome === 'unknown') {
      status.className = 'warning';
      status.textContent = appendAuditWarnings(
        resultData?.cleanup?.guidance ?? error ?? 'The delete outcome is unknown. Do not retry until File Cabinet is verified.',
        execution.auditWarnings,
      );
      return;
    }
    status.className = execution.auditWarnings.length || !resultData ? 'warning' : 'muted';
    status.textContent = appendAuditWarnings(
      resultData ? `Deleted disposable script file ${artifact.fileId}.` : error || 'Unexpected script file delete result.',
      execution.auditWarnings,
    );
    if (resultData) lastScriptArtifact = undefined;
  }, !artifactInput.value, writeBusyGroup);
  syncArtifactControls();

  root.append(toolbar);
  container.textContent = '';
  container.append(root);
  }
}

const entry: FeatureEntry = {
  onPageLoad(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? document;
    const pageUrl = context.url || (hostDocument === document
      ? location.href
      : hostDocument.location?.href || location.href);
    mountNativeScriptFileDropZone(
      contentDocument,
      pageUrl,
      context.scope,
      undefined,
      () => hostDocument === document
        ? location.href
        : hostDocument.location?.href || pageUrl,
    );
  },
  onDisable(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? document;
    contentDocument.getElementById(SCRIPT_DROP_ZONE_ID)?.remove();
    if (hostDocument !== contentDocument) {
      hostDocument.getElementById(SCRIPT_DROP_ZONE_ID)?.remove();
    }
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-file-lab', context });
  },
  async renderPanel(container, context) {
    const toggles = await getFeatureToggles();
    renderScriptFileLabPanel(container, context, true, isFeatureEnabled(scriptFileLabManifest as any, toggles));
  },
};

export default entry;
