import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendAuditWarnings, getCurrentFileCabinetFolderId as currentFolderId, getFileCabinetArtifactContextKey as artifactContextKey } from '../../core/netsuite/file-cabinet-context';
import {
  detectPageWriteCapabilities,
  type FileWriteOperation,
} from '../../core/page-bridge/page-write-runner';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { buildFileCabinetUiWorkflowExport, detectFileCabinetUiWorkflow, formatFileCabinetUiWorkflowSummary } from '../../core/write/file-cabinet-ui-workflow';
import {
  appendNativeFileUploadAssistant,
  isNativeFileCabinetPageUrl,
} from '../../core/write/native-file-upload';
import { isScriptFileUploadUrl } from '../../core/write/native-script-file-drop';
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
import { fileCabinetWriteLabManifest } from './module.manifest';
import { t } from '../../ui/i18n';

interface DisposableFileArtifact {
  contextKey?: string;
  fileId: string;
  fileName: string;
  folderId: string;
  marker: string;
}

let lastArtifact: DisposableFileArtifact | undefined;

export function buildDisposableTextFileName(marker: string): string {
  return `${marker.trim() || 'raccodeck'}-file-cabinet-lab.txt`;
}

export function buildDisposableTextFileContents(marker: string, revision = 'created'): string {
  const label = marker.trim() || 'RaccoDeck generated UAT file';
  return `${label}\nRaccoDeck disposable File Cabinet Write Lab ${revision} file.\n`;
}

export function buildFileCreateOperation(marker: string, folderId: string): FileWriteOperation {
  const contents = buildDisposableTextFileContents(marker);
  return {
    contentHash: hashFileWriteContents(contents),
    contents,
    fileName: buildDisposableTextFileName(marker),
    fileType: 'PLAINTEXT',
    folderId,
    kind: 'fileCreate',
  };
}

export function buildFileUpdateOperation(artifact: DisposableFileArtifact): FileWriteOperation {
  const contents = buildDisposableTextFileContents(artifact.marker, 'updated');
  return {
    contentHash: hashFileWriteContents(contents),
    contents,
    fileId: artifact.fileId,
    fileName: artifact.fileName,
    fileType: 'PLAINTEXT',
    folderId: artifact.folderId,
    kind: 'fileUpdate',
  };
}

export function buildFileDeleteOperation(artifact: DisposableFileArtifact, _confirmation?: string): FileWriteOperation {
  return {
    fileId: artifact.fileId,
    kind: 'fileDelete',
  };
}

/** @deprecated File operations no longer require per-operation confirmation phrases. */
export function withFileWriteConfirmation(operation: FileWriteOperation, _confirmation: string): FileWriteOperation {
  return operation;
}

export function formatFileWritePreview(operation: FileWriteOperation): string {
  if (operation.kind === 'fileCreate') {
    return `Create ${operation.fileName} in folder ${operation.folderId}; hash ${operation.contentHash}`;
  }
  if (operation.kind === 'fileUpdate') {
    return `Replace file ${operation.fileId} with ${operation.fileName}; hash ${operation.contentHash}`;
  }
  return `Delete file ${operation.fileId}`;
}

function appendInput(parent: HTMLElement, labelText: string, value: string, testId?: string): HTMLInputElement {
  const panelDocument = parent.ownerDocument;
  const label = panelDocument.createElement('label');
  label.textContent = labelText;
  label.style.display = 'grid';
  label.style.gap = '4px';
  const input = panelDocument.createElement('input');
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

function appendFileCabinetWriteButton(
  parent: HTMLElement,
  label: string,
  onClick: () => void | Promise<void>,
  disabled = false,
  busyGroup?: ButtonBusyGroup,
): HTMLButtonElement {
  const button = parent.ownerDocument.createElement('button');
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
  const panelDocument = parent.ownerDocument;
  const section = panelDocument.createElement('section');
  section.dataset.testid = 'file-cabinet-ui-workflow';
  section.style.border = '1px solid var(--nsp-border, rgba(148, 163, 184, 0.35))';
  section.style.borderRadius = '6px';
  section.style.padding = '8px';
  const heading = panelDocument.createElement('h4');
  heading.textContent = 'UI-assisted native target';
  const list = panelDocument.createElement('ul');
  list.style.margin = '6px 0 0';
  list.style.paddingLeft = '18px';
  for (const line of lines) {
    const item = panelDocument.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  section.append(heading, list);
  parent.append(section);
}

function fileActionId(operation: FileWriteOperation): string {
  return operation.kind === 'fileCreate'
    ? 'create-disposable-file'
    : operation.kind === 'fileUpdate'
      ? 'replace-disposable-file'
      : 'delete-disposable-file';
}

function renderFileCabinetLabLockedState(container: HTMLElement, moduleEnabled: boolean): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '8px';
  const heading = panelDocument.createElement('h3');
  heading.textContent = 'Module disabled';
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Enable this module to use its audited disposable file workflow.';
  root.append(heading, summary);
  if (!moduleEnabled) {
    const moduleSummary = panelDocument.createElement('p');
    moduleSummary.className = 'muted';
    moduleSummary.textContent = 'This module is disabled.';
    root.append(moduleSummary);
  }
  container.textContent = '';
  container.append(root);
}

export function renderFileCabinetWriteLabPanel(
  container: HTMLElement,
  context: FeatureContext,
  powerModeEnabled = false,
  moduleEnabled = true,
  _highRiskMode: unknown = 'off',
): void {
  if (!moduleEnabled) {
    renderFileCabinetLabLockedState(container, moduleEnabled);
    return;
  }

  const panelDocument = container.ownerDocument;
  const pageDocument = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const hostWindow = hostDocument.defaultView ?? window;
  const root = panelDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  const contextUrl = context.url || hostWindow.location.href;
  const visibleContext = buildFeatureExclusionContext(contextUrl, pageDocument);
  const liveFolderId = currentFolderId(contextUrl);
  if (lastArtifact) {
    const liveArtifactKey = artifactContextKey(
      contextUrl,
      visibleContext.accountId,
      visibleContext.role,
      liveFolderId,
    );
    if (lastArtifact.contextKey !== liveArtifactKey) lastArtifact = undefined;
  }
  const marker = createDisposableUatMarker();
  const folderId = lastArtifact?.folderId ?? liveFolderId;
  const domCapabilities = detectDomNativeWriteCapabilities(pageDocument, contextUrl);
  const uiWorkflow = detectFileCabinetUiWorkflow(pageDocument, contextUrl, {
    fileId: lastArtifact?.fileId ?? '',
    fileName: lastArtifact?.fileName ?? buildDisposableTextFileName(lastArtifact?.marker ?? marker),
    folderId,
    marker: lastArtifact?.marker ?? marker,
  });
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Creates, replaces, and deletes text files through typed or visible NetSuite capabilities. The naming marker labels generated UAT files; it is not an authorization or deletion guard.';
  root.append(summary);
  const capability = panelDocument.createElement('p');
  capability.className = domCapabilities.fileCabinetPage ? 'muted' : 'warning';
  capability.textContent = domCapabilities.fileCabinetPage
    ? 'File Cabinet page detected. N/file is normally server-side only in client pages; use the probe as diagnostics or delegate to a visible native add/edit/delete form.'
    : 'Open a native File Cabinet page before using UI-assisted file workflows.';
  root.append(capability);

  appendWorkflowSummary(root, formatFileCabinetUiWorkflowSummary(uiWorkflow));
  if (isNativeFileCabinetPageUrl(contextUrl) && !isScriptFileUploadUrl(contextUrl)) appendNativeFileUploadAssistant(root, pageDocument, contextUrl, {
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
    targetChanged: t('nativeFileUploadTargetChanged', 'The visible NetSuite upload target changed before delegation. Review the current target and retry.'),
    summary: t('nativeFileUploadSummary', 'Uses only the file already selected in NetSuite’s visible field. It does not read file contents or call an upload API.'),
    title: t('nativeFileUploadTitle', 'Native file upload'),
    visibleCollision: (fileName) => `${t('nativeFileUploadVisibleCollision', 'Visible name collision')}: ${fileName}. ${t('nativeFileUploadVisibleCollisionAdvice', 'Verify NetSuite collision behavior before continuing.')}`,
  }, {
    actionId: 'delegate-native-upload',
    featureId: 'file-cabinet-write-lab',
    getCurrentRole: () => buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role,
    role: visibleContext.role,
    signal: context.scope?.signal,
  });

  const markerInput = appendInput(root, 'Optional UAT file naming marker', lastArtifact?.marker ?? marker, 'file-write-marker');
  const folderInput = appendInput(root, 'Target folder internal id', folderId, 'file-write-folder');
  const artifactInput = appendInput(root, 'File internal id', lastArtifact?.fileId ?? '', 'file-write-artifact');
  let deleteButton: HTMLButtonElement | undefined;
  const writeBusyGroup: ButtonBusyGroup = { busy: false, buttons: new Set() };
  const syncArtifactControls = (): void => {
    const artifactId = artifactInput.value.trim();
    if (deleteButton) deleteButton.disabled = !/^[1-9]\d*$/.test(artifactId);
    if (writeBusyGroup.busy && deleteButton) deleteButton.disabled = true;
  };
  artifactInput.addEventListener('input', syncArtifactControls);
  writeBusyGroup.refresh = syncArtifactControls;
  const preview = panelDocument.createElement('pre');
  preview.dataset.testid = 'file-write-preview';
  preview.textContent = [
    `Create: ${formatFileWritePreview(buildFileCreateOperation(markerInput.value.trim(), folderInput.value.trim()))}`,
    artifactInput.value
      ? `Replace: ${formatFileWritePreview(buildFileUpdateOperation({
        fileId: artifactInput.value.trim(),
        fileName: buildDisposableTextFileName(markerInput.value.trim()),
        folderId: folderInput.value.trim(),
        marker: markerInput.value.trim(),
      }))}`
      : 'Replace: enter a disposable file id first.',
  ].join('\n');
  root.append(preview);
  const status = panelDocument.createElement('p');
  status.dataset.testid = 'file-write-status';
  status.className = 'muted';
  root.append(status);
  const runGuardedFileWrite = async (
    operation: FileWriteOperation,
    options: Parameters<typeof runAuditedFileWriteOperation>[2],
  ) => {
    const fingerprint = getFileWriteRetryFingerprint(operation, contextUrl);
    const reservation = reserveFileWriteRetryFingerprint(hostDocument, fingerprint);
    if (reservation === 'invalid') {
      return { auditWarnings: [], error: 'The unresolved-operation guard is invalid. Reload the page before any file write.' };
    }
    if (reservation === 'duplicate') {
      return {
        auditWarnings: [],
        error: 'This exact file operation is already in progress or has an unresolved prior outcome. Change an input or reload, then verify NetSuite before any retry.',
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
        releaseFileWriteRetryFingerprint(hostDocument, fingerprint);
      }
      return execution;
    } catch {
      return {
        auditWarnings: [],
        error: 'The file operation ended without an observable result. Do not retry until File Cabinet is verified.',
        outcomeUnknown: true,
      };
    }
  };

  const toolbar = panelDocument.createElement('div');
  toolbar.className = 'toolbar';
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  let lastProbeReport: WriteCapabilityReport | undefined;

  const probeButton = appendFileCabinetWriteButton(toolbar, 'Probe file capability', async () => {
    probeButton.disabled = true;
    probeButton.setAttribute('aria-busy', 'true');
    status.className = 'muted';
    status.textContent = 'Probing standalone file write capability...';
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
  const copyProbeButton = appendFileCabinetWriteButton(toolbar, 'Copy capability JSON', () => {
    if (!lastProbeReport) {
      status.className = 'warning';
      status.textContent = 'Run the capability probe before copying JSON.';
      return;
    }
    const payload = buildFileWriteCapabilityProbeExport('file-cabinet-write-lab', contextUrl, lastProbeReport);
    void panelDocument.defaultView?.navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).then(() => {
      status.className = 'muted';
      status.textContent = 'Capability JSON copied.';
    }).catch(() => undefined);
  }, true);
  appendFileCabinetWriteButton(toolbar, 'Copy UI target JSON', () => {
    const clipboard = panelDocument.defaultView?.navigator.clipboard;
    if (!clipboard?.writeText) {
      status.className = 'warning';
      status.textContent = 'Clipboard is not available for UI target JSON.';
      return;
    }
    const markerValue = markerInput.value.trim();
    const target = {
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableTextFileName(markerValue),
      folderId: folderInput.value.trim(),
      marker: markerValue,
    };
    const report = detectFileCabinetUiWorkflow(pageDocument, contextUrl, target);
    const payload = buildFileCabinetUiWorkflowExport('file-cabinet-write-lab', contextUrl, target, report);
    void clipboard.writeText(JSON.stringify(payload, null, 2)).then(() => {
      status.className = report.actions.create.ready || report.actions.update.ready || report.actions.delete.ready ? 'muted' : 'warning';
      status.textContent = 'UI target JSON copied.';
    }).catch(() => undefined);
  });

  appendFileCabinetWriteButton(toolbar, 'Create disposable file', async () => {
    const markerValue = markerInput.value.trim();
    const folderId = folderInput.value.trim();
    if (!/^-?\d+$/.test(folderId)) {
      status.textContent = 'A signed numeric folder id is required.';
      return;
    }
    const operation = buildFileCreateOperation(markerValue, folderId);
    const execution = await runGuardedFileWrite(operation, {
      actionId: fileActionId(operation),
      featureId: 'file-cabinet-write-lab',
      marker: markerValue,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role,
      signal: context.scope?.signal,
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
      status.textContent = appendAuditWarnings(error || 'Unexpected file create result.', execution.auditWarnings);
      return;
    }
    if (!resultData.fileId) {
      status.className = 'warning';
      status.textContent = 'The create result did not include a valid file id. Verify File Cabinet before retrying.';
      return;
    }
    lastArtifact = {
      contextKey: artifactContextKey(contextUrl, visibleContext.accountId, visibleContext.role, liveFolderId),
      fileId: resultData.fileId,
      fileName: resultData.fileName || buildDisposableTextFileName(markerValue),
      folderId,
      marker: markerValue,
    };
    renderFileCabinetWriteLabPanel(container, context, powerModeEnabled, moduleEnabled, _highRiskMode);
    const nextStatus = container.querySelector<HTMLElement>('[data-testid="file-write-status"]');
    if (nextStatus) {
      nextStatus.className = execution.auditWarnings.length ? 'warning' : 'muted';
      nextStatus.textContent = appendAuditWarnings(
        `Created disposable file ${resultData.fileId}.`,
        execution.auditWarnings,
      );
    }
  }, false, writeBusyGroup);

  appendFileCabinetWriteButton(toolbar, 'Replace disposable file', async () => {
    const artifact = {
      contextKey: artifactContextKey(contextUrl, visibleContext.accountId, visibleContext.role, liveFolderId),
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableTextFileName(markerInput.value.trim()),
      folderId: folderInput.value.trim(),
      marker: markerInput.value.trim(),
    };
    if (!/^[1-9]\d*$/.test(artifact.fileId) || !/^-?\d+$/.test(artifact.folderId)) {
      status.textContent = 'A positive numeric file id and signed numeric folder id are required.';
      return;
    }
    const operation = buildFileUpdateOperation(artifact);
    const execution = await runGuardedFileWrite(operation, {
      actionId: fileActionId(operation),
      featureId: 'file-cabinet-write-lab',
      marker: artifact.marker,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role,
      signal: context.scope?.signal,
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
      status.textContent = appendAuditWarnings(error || 'Unexpected file update result.', execution.auditWarnings);
      return;
    }
    if (!resultData.fileId) {
      status.className = 'warning';
      status.textContent = 'The replacement result did not include a valid file id. Verify File Cabinet before retrying.';
      return;
    }
    lastArtifact = { ...artifact, fileId: resultData.fileId };
    renderFileCabinetWriteLabPanel(container, context, powerModeEnabled, moduleEnabled, _highRiskMode);
    const nextStatus = container.querySelector<HTMLElement>('[data-testid="file-write-status"]');
    if (nextStatus) {
      const partial = resultData.outcome === 'partial' && resultData.cleanup?.step === 'delete-original'
        ? resultData.cleanup
        : undefined;
      nextStatus.className = partial || execution.auditWarnings.length ? 'warning' : 'muted';
      const message = partial
        ? `Replacement file ${resultData.fileId} was created, but original file ${partial.originalFileId} remains. ${partial.guidance}`
        : `Replaced file ${resultData.fileId}.`;
      nextStatus.textContent = appendAuditWarnings(message, execution.auditWarnings);
    }
  }, false, writeBusyGroup);

  deleteButton = appendFileCabinetWriteButton(toolbar, 'Delete disposable file', async () => {
    const artifact = {
      fileId: artifactInput.value.trim(),
      fileName: buildDisposableTextFileName(markerInput.value.trim()),
      folderId: folderInput.value.trim(),
      marker: markerInput.value.trim(),
    };
    if (!/^[1-9]\d*$/.test(artifact.fileId)) {
      status.textContent = 'A positive numeric file id is required.';
      return;
    }
    const operation = buildFileDeleteOperation(artifact);
    const execution = await runGuardedFileWrite(operation, {
      actionId: fileActionId(operation),
      featureId: 'file-cabinet-write-lab',
      marker: artifact.marker,
      role: visibleContext.role,
      getCurrentRole: () => buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role,
      signal: context.scope?.signal,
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
      resultData ? `Deleted disposable file ${artifact.fileId}.` : error || 'Unexpected file delete result.',
      execution.auditWarnings,
    );
    if (resultData) lastArtifact = undefined;
  }, !artifactInput.value, writeBusyGroup);
  syncArtifactControls();

  root.append(toolbar);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'file-cabinet-write-lab', context });
  },
  async renderPanel(container, context) {
    const toggles = await getFeatureToggles();
    renderFileCabinetWriteLabPanel(container, context, true, isFeatureEnabled(fileCabinetWriteLabManifest as any, toggles));
  },
};

export default entry;
