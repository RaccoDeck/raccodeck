import { P1_CURRENT_SCENARIO_ASSERTIONS } from './p1-browser-evidence-contract.mjs';

const SCENARIO_ID = 'chrome-exact-build-and-open-reload';
const PHASES = Object.freeze([
  'preReload',
  'postReload',
  'commandCenterOpen',
  'afterEscape',
]);
const REQUIRED_OPERATOR_FLAGS = Object.freeze([
  'exactReloadTargetLoaded',
  'hostPageNotRefreshed',
  'preReloadNativePreviewSubmissionCountZero',
  'postReloadNativePreviewSubmissionCountZero',
  'hostPageInteractive',
  'sandboxWarningCountZero',
]);
const COMMON_SIGNAL_EXPECTATIONS = Object.freeze({
  advancedPdfFloatingPreviewHostCount: 0,
  advancedPdfFloatingPreviewPanelCount: 0,
  advancedPdfNativeEditorCount: 1,
  advancedPdfNativeRichTextEditorCount: 1,
  advancedPdfPlaceholderCount: 1,
  advancedPdfSidePreviewCount: 1,
  advancedPdfSidePreviewDividerCount: 1,
  advancedPdfSidePreviewFrameCount: 0,
  advancedPdfToolbarCount: 1,
  directOverlayPortalCount: 1,
  duplicateOwnedNodeCount: 0,
  overlayPortalCount: 1,
  suspectedStaleHostCount: 0,
});
const COMMAND_CENTER_EXPECTATIONS = Object.freeze({
  preReload: 1,
  postReload: 0,
  commandCenterOpen: 1,
  afterEscape: 0,
});

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function text(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function timestamp(value, label) {
  const normalized = text(value, label);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    || !Number.isFinite(Date.parse(normalized))
  ) {
    throw new Error(`${label} must be an ISO timestamp with timezone.`);
  }
  return normalized;
}

function zero(value, label) {
  if (value !== 0) throw new Error(`${label} must be zero.`);
  return value;
}

function finiteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return value;
}

function assertAdaptiveEditorGeometry(value, phase) {
  const geometry = object(value, `captures.${phase}.geometry`);
  const viewportHeight = finiteNumber(
    geometry.viewportHeight,
    `captures.${phase}.geometry.viewportHeight`,
  );
  if (viewportHeight <= 0) {
    throw new Error(`captures.${phase}.geometry.viewportHeight must be positive.`);
  }
  const nativeEditor = object(
    geometry.nativeEditor,
    `captures.${phase}.geometry.nativeEditor`,
  );
  const nativeRichTextEditor = object(
    geometry.nativeRichTextEditor,
    `captures.${phase}.geometry.nativeRichTextEditor`,
  );
  const nativeEditorTop = finiteNumber(
    nativeEditor.top,
    `captures.${phase}.geometry.nativeEditor.top`,
  );
  const richTextEditorTop = finiteNumber(
    nativeRichTextEditor.top,
    `captures.${phase}.geometry.nativeRichTextEditor.top`,
  );
  const nativeEditorMinHeight = finiteNumber(
    nativeEditor.inlineMinHeightPx,
    `captures.${phase}.geometry.nativeEditor.inlineMinHeightPx`,
  );
  const richTextEditorMinHeight = finiteNumber(
    nativeRichTextEditor.inlineMinHeightPx,
    `captures.${phase}.geometry.nativeRichTextEditor.inlineMinHeightPx`,
  );
  if (nativeEditorTop <= 0 || richTextEditorTop <= 0) {
    throw new Error(`captures.${phase} editor geometry must have positive viewport offsets.`);
  }
  const expectedNativeAvailableHeight = Math.min(
    1200,
    Math.max(320, Math.round(viewportHeight - nativeEditorTop - 24)),
  );
  const expectedRichTextEditorMinHeight = Math.min(
    1200,
    Math.max(320, Math.round(viewportHeight - richTextEditorTop - 24)),
  );
  if (nativeEditorMinHeight < expectedNativeAvailableHeight || nativeEditorMinHeight > 1200) {
    throw new Error(
      `captures.${phase}.geometry.nativeEditor.inlineMinHeightPx must fill the available viewport.`,
    );
  }
  if (Math.abs(richTextEditorMinHeight - expectedRichTextEditorMinHeight) > 1) {
    throw new Error(
      `captures.${phase}.geometry.nativeRichTextEditor.inlineMinHeightPx must match the adaptive viewport height.`,
    );
  }
}

function sha256(value, label) {
  const normalized = text(value, label).toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalized)) {
    throw new Error(`${label} must be a 64-character SHA-256 value.`);
  }
  return normalized;
}

function assertCapture(value, phase) {
  const capture = object(value, `captures.${phase}`);
  if (capture.schemaVersion !== 1) {
    throw new Error(`captures.${phase}.schemaVersion must be 1.`);
  }
  const observedAt = timestamp(capture.observedAt, `captures.${phase}.observedAt`);
  const href = text(capture.href, `captures.${phase}.href`);
  let url;
  try {
    url = new URL(href);
  } catch {
    throw new Error(`captures.${phase}.href must be an absolute URL.`);
  }
  if (
    url.protocol !== 'https:'
    || !/(?:^|\.)netsuite\.com$/i.test(url.hostname)
    || url.pathname.toLowerCase()
      !== '/app/common/custom/advancedprint/pdftemplate.nl'
  ) {
    throw new Error(`captures.${phase}.href must be an HTTPS NetSuite Advanced PDF template URL.`);
  }
  if (!['interactive', 'complete'].includes(capture.documentReadyState)) {
    throw new Error(`captures.${phase}.documentReadyState must be interactive or complete.`);
  }
  const signals = object(capture.signals, `captures.${phase}.signals`);
  for (const [signal, expected] of Object.entries(COMMON_SIGNAL_EXPECTATIONS)) {
    if (signals[signal] !== expected) {
      throw new Error(`captures.${phase}.signals.${signal} must be ${expected}.`);
    }
  }
  assertAdaptiveEditorGeometry(capture.geometry, phase);
  const commandCenterCount = COMMAND_CENTER_EXPECTATIONS[phase];
  if (signals.commandCenterCount !== commandCenterCount) {
    throw new Error(
      `captures.${phase}.signals.commandCenterCount must be ${commandCenterCount}.`,
    );
  }
  if (signals.commandCenterInsidePortalCount !== commandCenterCount) {
    throw new Error(
      `captures.${phase}.signals.commandCenterInsidePortalCount must be ${commandCenterCount}.`,
    );
  }
  const limits = object(capture.readOnlyLimits, `captures.${phase}.readOnlyLimits`);
  for (const key of [
    'consoleErrorCount',
    'consoleWarningCount',
    'hostPageInteractive',
    'hostPageNotRefreshed',
    'nativePreviewSubmissionCount',
  ]) {
    if (limits[key] !== 'operator-observation-required') {
      throw new Error(
        `captures.${phase}.readOnlyLimits.${key} must remain operator-observation-required.`,
      );
    }
  }
  return Object.freeze({ capture, href: url.href, observedAt });
}

function exactChromePins(provenanceValue) {
  const provenance = object(provenanceValue, 'provenance');
  if (provenance.schemaVersion !== 1) {
    throw new Error('provenance.schemaVersion must be 1.');
  }
  const artifacts = provenance.artifacts;
  if (!Array.isArray(artifacts)) throw new Error('provenance.artifacts must be an array.');
  const artifact = artifacts.find((candidate) => candidate?.id === 'chrome-production');
  if (!artifact) throw new Error('provenance must pin chrome-production.');
  const reload = object(object(provenance.reloadTargets, 'provenance.reloadTargets').chrome,
    'provenance.reloadTargets.chrome');
  return Object.freeze({
    artifactId: 'chrome-production',
    artifactSha256: sha256(artifact.sha256, 'chrome-production.sha256'),
    backgroundSha256: sha256(object(reload.background, 'chrome.background').sha256,
      'chrome.background.sha256'),
    contentScriptSha256: sha256(object(reload.contentScript, 'chrome.contentScript').sha256,
      'chrome.contentScript.sha256'),
    manifestSha256: sha256(object(reload.manifest, 'chrome.manifest').sha256,
      'chrome.manifest.sha256'),
  });
}

export function createP1ChromeReloadEvidenceTemplate() {
  return {
    schemaVersion: 1,
    scenarioId: SCENARIO_ID,
    testedBy: '',
    observedAt: '',
    references: [],
    captures: Object.fromEntries(PHASES.map((phase) => [phase, null])),
    operatorObservations: {
      exactReloadTargetLoaded: false,
      hostPageNotRefreshed: false,
      preReloadNativePreviewSubmissionCountZero: false,
      postReloadNativePreviewSubmissionCountZero: false,
      hostPageInteractive: false,
      sandboxWarningCountZero: false,
      consoleErrorCount: null,
      consoleWarningCount: null,
    },
  };
}

export function prepareP1ChromeReloadLedgerEntry(inputValue, provenanceValue) {
  const input = object(inputValue, 'input');
  if (input.schemaVersion !== 1 || input.scenarioId !== SCENARIO_ID) {
    throw new Error(`input must target schemaVersion 1 scenario ${SCENARIO_ID}.`);
  }
  const capturesObject = object(input.captures, 'captures');
  const captures = Object.fromEntries(
    PHASES.map((phase) => [phase, assertCapture(capturesObject[phase], phase)]),
  );
  const firstHref = captures.preReload.href;
  for (const phase of PHASES) {
    if (captures[phase].href !== firstHref) {
      throw new Error('All captures must use the same NetSuite URL.');
    }
  }
  const captureTimes = PHASES.map((phase) => Date.parse(captures[phase].observedAt));
  if (captureTimes.some((value, index) => index > 0 && value < captureTimes[index - 1])) {
    throw new Error('Capture timestamps must follow the P1 scenario phase order.');
  }

  const observations = object(input.operatorObservations, 'operatorObservations');
  for (const flag of REQUIRED_OPERATOR_FLAGS) {
    if (observations[flag] !== true) {
      throw new Error(`operatorObservations.${flag} must be true.`);
    }
  }
  zero(observations.consoleErrorCount, 'operatorObservations.consoleErrorCount');
  zero(observations.consoleWarningCount, 'operatorObservations.consoleWarningCount');
  const references = input.references;
  if (!Array.isArray(references) || references.length === 0) {
    throw new Error('references must contain at least one evidence reference.');
  }
  const normalizedReferences = references.map((reference, index) =>
    text(reference, `references[${index}]`));
  const evidenceObservedAt = timestamp(input.observedAt, 'observedAt');
  if (Date.parse(evidenceObservedAt) < captureTimes[captureTimes.length - 1]) {
    throw new Error('observedAt must be at or after the final capture timestamp.');
  }
  const assertionResults = Object.fromEntries(
    P1_CURRENT_SCENARIO_ASSERTIONS[SCENARIO_ID].map((assertionId) => [
      assertionId,
      true,
    ]),
  );
  const evidence = {
    ...exactChromePins(provenanceValue),
    observedAt: evidenceObservedAt,
    testedBy: text(input.testedBy, 'testedBy'),
    references: normalizedReferences,
    consoleErrorCount: observations.consoleErrorCount,
    consoleWarningCount: observations.consoleWarningCount,
    assertionResults,
  };
  return Object.freeze({
    id: SCENARIO_ID,
    browser: 'chrome',
    status: 'validated-current-artifact',
    evidence: Object.freeze(evidence),
  });
}
