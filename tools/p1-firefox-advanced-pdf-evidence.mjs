import { P1_CURRENT_SCENARIO_ASSERTIONS } from './p1-browser-evidence-contract.mjs';

const SCENARIO_ID = 'firefox-advanced-pdf-current-artifact-smoke';
const PHASES = Object.freeze([
  'baseline',
  'previewLoaded',
  'commandCenterOpen',
  'afterEscape',
  'cleanup',
]);
const PHASE_EXPECTATIONS = Object.freeze({
  baseline: Object.freeze({
    advancedPdfPlaceholderCount: 1,
    advancedPdfSidePreviewFrameCount: 0,
    advancedPdfSidePreviewCount: 1,
    advancedPdfToolbarCount: 1,
    commandCenterCount: 0,
    directOverlayPortalCount: 1,
    overlayPortalCount: 1,
  }),
  previewLoaded: Object.freeze({
    advancedPdfPlaceholderCount: 0,
    advancedPdfSidePreviewFrameCount: 1,
    advancedPdfSidePreviewCount: 1,
    advancedPdfToolbarCount: 1,
    commandCenterCount: 0,
    directOverlayPortalCount: 1,
    overlayPortalCount: 1,
  }),
  commandCenterOpen: Object.freeze({
    advancedPdfPlaceholderCount: 0,
    advancedPdfSidePreviewFrameCount: 1,
    advancedPdfSidePreviewCount: 1,
    advancedPdfToolbarCount: 1,
    commandCenterCount: 1,
    directOverlayPortalCount: 1,
    overlayPortalCount: 1,
  }),
  afterEscape: Object.freeze({
    advancedPdfPlaceholderCount: 0,
    advancedPdfSidePreviewFrameCount: 1,
    advancedPdfSidePreviewCount: 1,
    advancedPdfToolbarCount: 1,
    commandCenterCount: 0,
    directOverlayPortalCount: 1,
    overlayPortalCount: 1,
  }),
  cleanup: Object.freeze({
    advancedPdfPlaceholderCount: 0,
    advancedPdfSidePreviewFrameCount: 0,
    advancedPdfSidePreviewCount: 0,
    advancedPdfToolbarCount: 0,
    commandCenterCount: 0,
    directOverlayPortalCount: 0,
    overlayPortalCount: 0,
  }),
});

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(label + ' must be an object.');
  }
  return value;
}

function text(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(label + ' must be a non-empty string.');
  }
  return value.trim();
}

function timestamp(value, label) {
  const normalized = text(value, label);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    || !Number.isFinite(Date.parse(normalized))
  ) {
    throw new Error(label + ' must be an ISO timestamp with timezone.');
  }
  return normalized;
}

function sha256(value, label) {
  const normalized = text(value, label).toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalized)) {
    throw new Error(label + ' must be a 64-character SHA-256 value.');
  }
  return normalized;
}

function exactFirefoxPins(provenanceValue) {
  const provenance = object(provenanceValue, 'provenance');
  if (provenance.schemaVersion !== 1) throw new Error('provenance.schemaVersion must be 1.');
  if (!Array.isArray(provenance.artifacts)) {
    throw new Error('provenance.artifacts must be an array.');
  }
  const artifact = provenance.artifacts.find(
    (candidate) => candidate?.id === 'firefox-production',
  );
  if (!artifact) throw new Error('provenance must pin firefox-production.');
  const reloadTargets = object(provenance.reloadTargets, 'provenance.reloadTargets');
  const reload = object(reloadTargets.firefox, 'provenance.reloadTargets.firefox');
  return Object.freeze({
    artifactId: 'firefox-production',
    artifactSha256: sha256(artifact.sha256, 'firefox-production.sha256'),
    backgroundSha256: sha256(
      object(reload.background, 'firefox.background').sha256,
      'firefox.background.sha256',
    ),
    contentScriptSha256: sha256(
      object(reload.contentScript, 'firefox.contentScript').sha256,
      'firefox.contentScript.sha256',
    ),
    manifestSha256: sha256(
      object(reload.manifest, 'firefox.manifest').sha256,
      'firefox.manifest.sha256',
    ),
  });
}

function advancedPdfUrl(value, label) {
  const href = text(value, label);
  let url;
  try {
    url = new URL(href);
  } catch {
    throw new Error(label + ' must be an absolute URL.');
  }
  if (
    url.protocol !== 'https:'
    || !/(?:^|\.)netsuite\.com$/i.test(url.hostname)
    || url.pathname.toLowerCase()
      !== '/app/common/custom/advancedprint/pdftemplate.nl'
  ) {
    throw new Error(label + ' must be an HTTPS NetSuite Advanced PDF template URL.');
  }
  return url.href;
}

function capture(value, phase) {
  const item = object(value, 'captures.' + phase);
  if (item.schemaVersion !== 1) {
    throw new Error('captures.' + phase + '.schemaVersion must be 1.');
  }
  if (!['interactive', 'complete'].includes(item.documentReadyState)) {
    throw new Error(
      'captures.' + phase + '.documentReadyState must be interactive or complete.',
    );
  }
  const signals = object(item.signals, 'captures.' + phase + '.signals');
  const expected = PHASE_EXPECTATIONS[phase];
  for (const [signal, expectedValue] of Object.entries(expected)) {
    if (signals[signal] !== expectedValue) {
      throw new Error(
        'captures.' + phase + '.signals.' + signal + ' must be ' + expectedValue + '.',
      );
    }
  }
  if (
    signals.commandCenterInsidePortalCount !== expected.commandCenterCount
    || signals.advancedPdfFloatingPreviewHostCount !== 0
    || signals.advancedPdfFloatingPreviewPanelCount !== 0
    || signals.duplicateOwnedNodeCount !== 0
    || signals.suspectedStaleHostCount !== 0
  ) {
    throw new Error('captures.' + phase + ' contains an unexpected owned or stale surface.');
  }
  const limits = object(item.readOnlyLimits, 'captures.' + phase + '.readOnlyLimits');
  for (const key of [
    'consoleErrorCount',
    'consoleWarningCount',
    'hostPageInteractive',
    'hostPageNotRefreshed',
    'nativePreviewSubmissionCount',
  ]) {
    if (limits[key] !== 'operator-observation-required') {
      throw new Error(
        'captures.' + phase + '.readOnlyLimits.' + key
          + ' must remain operator-observation-required.',
      );
    }
  }
  return Object.freeze({
    href: advancedPdfUrl(item.href, 'captures.' + phase + '.href'),
    observedAt: timestamp(item.observedAt, 'captures.' + phase + '.observedAt'),
  });
}

function sourceHash(value, label) {
  const item = object(value, label);
  if (item.schemaVersion !== 1) throw new Error(label + '.schemaVersion must be 1.');
  if (!['ace', 'codemirror', 'textarea', 'input', 'contenteditable', 'text']
    .includes(item.adapter)) {
    throw new Error(label + '.adapter is invalid.');
  }
  if (!Number.isInteger(item.characterCount) || item.characterCount < 0) {
    throw new Error(label + '.characterCount must be a non-negative integer.');
  }
  if (!Number.isInteger(item.byteCount) || item.byteCount < 0) {
    throw new Error(label + '.byteCount must be a non-negative integer.');
  }
  return Object.freeze({
    adapter: item.adapter,
    byteCount: item.byteCount,
    characterCount: item.characterCount,
    href: advancedPdfUrl(item.href, label + '.href'),
    observedAt: timestamp(item.observedAt, label + '.observedAt'),
    sha256: sha256(item.sha256, label + '.sha256'),
  });
}

export function createP1FirefoxAdvancedPdfEvidenceTemplate() {
  return {
    schemaVersion: 1,
    scenarioId: SCENARIO_ID,
    testedBy: '',
    observedAt: '',
    references: [],
    sourceHashes: {
      baseline: null,
      cleanup: null,
    },
    captures: Object.fromEntries(PHASES.map((phase) => [phase, null])),
    operatorObservations: {
      exactTemporaryAddonLoaded: false,
      explicitPreviewActionCount: null,
      nativeSaveActionCount: null,
      nativeWriteActionCount: null,
      sandboxWarningCountZero: false,
      consoleErrorCount: null,
      consoleWarningCount: null,
    },
  };
}

export function prepareP1FirefoxAdvancedPdfLedgerEntry(inputValue, provenanceValue) {
  const input = object(inputValue, 'input');
  if (input.schemaVersion !== 1 || input.scenarioId !== SCENARIO_ID) {
    throw new Error(
      'input must target schemaVersion 1 scenario ' + SCENARIO_ID + '.',
    );
  }
  const captureInput = object(input.captures, 'captures');
  const captures = Object.fromEntries(
    PHASES.map((phase) => [phase, capture(captureInput[phase], phase)]),
  );
  const href = captures.baseline.href;
  const times = PHASES.map((phase) => Date.parse(captures[phase].observedAt));
  for (const phase of PHASES) {
    if (captures[phase].href !== href) {
      throw new Error('All captures must use the same NetSuite URL.');
    }
  }
  if (times.some((value, index) => index > 0 && value < times[index - 1])) {
    throw new Error('Capture timestamps must follow the Firefox smoke phase order.');
  }
  const sourceHashes = object(input.sourceHashes, 'sourceHashes');
  const baselineHash = sourceHash(sourceHashes.baseline, 'sourceHashes.baseline');
  const cleanupHash = sourceHash(sourceHashes.cleanup, 'sourceHashes.cleanup');
  if (baselineHash.href !== href || cleanupHash.href !== href) {
    throw new Error('Source hashes and captures must use the same NetSuite URL.');
  }
  if (
    baselineHash.sha256 !== cleanupHash.sha256
    || baselineHash.characterCount !== cleanupHash.characterCount
    || baselineHash.byteCount !== cleanupHash.byteCount
  ) {
    throw new Error('Advanced PDF source must remain byte-for-byte unchanged.');
  }
  if (
    Date.parse(baselineHash.observedAt) >= times[1]
    || Date.parse(cleanupHash.observedAt) < times[times.length - 1]
  ) {
    throw new Error(
      'Baseline source hash must precede Preview and cleanup hash must follow cleanup.',
    );
  }
  const observations = object(input.operatorObservations, 'operatorObservations');
  if (observations.exactTemporaryAddonLoaded !== true) {
    throw new Error('operatorObservations.exactTemporaryAddonLoaded must be true.');
  }
  if (observations.explicitPreviewActionCount !== 1) {
    throw new Error('operatorObservations.explicitPreviewActionCount must be 1.');
  }
  for (const key of ['nativeSaveActionCount', 'nativeWriteActionCount']) {
    if (observations[key] !== 0) {
      throw new Error('operatorObservations.' + key + ' must be zero.');
    }
  }
  if (observations.sandboxWarningCountZero !== true) {
    throw new Error('operatorObservations.sandboxWarningCountZero must be true.');
  }
  for (const key of ['consoleErrorCount', 'consoleWarningCount']) {
    if (observations[key] !== 0) {
      throw new Error('operatorObservations.' + key + ' must be zero.');
    }
  }
  if (!Array.isArray(input.references) || input.references.length === 0) {
    throw new Error('references must contain at least one evidence reference.');
  }
  const evidenceObservedAt = timestamp(input.observedAt, 'observedAt');
  if (Date.parse(evidenceObservedAt) < Date.parse(cleanupHash.observedAt)) {
    throw new Error('observedAt must be at or after the cleanup source hash.');
  }
  const assertionResults = Object.fromEntries(
    P1_CURRENT_SCENARIO_ASSERTIONS[SCENARIO_ID].map((id) => [id, true]),
  );
  return Object.freeze({
    id: SCENARIO_ID,
    browser: 'firefox',
    status: 'validated-current-artifact',
    evidence: Object.freeze({
      ...exactFirefoxPins(provenanceValue),
      observedAt: evidenceObservedAt,
      testedBy: text(input.testedBy, 'testedBy'),
      references: input.references.map((reference, index) =>
        text(reference, 'references[' + index + ']')),
      consoleErrorCount: observations.consoleErrorCount,
      consoleWarningCount: observations.consoleWarningCount,
      assertionResults,
    }),
  });
}
