import { describe, expect, it } from 'vitest';
import {
  createP1ChromeReloadEvidenceTemplate,
  prepareP1ChromeReloadLedgerEntry,
} from '../tools/p1-chrome-reload-evidence.mjs';

const href = 'https://example.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104&nl=F';
const baseSignals = {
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
};
const limits = {
  consoleErrorCount: 'operator-observation-required',
  consoleWarningCount: 'operator-observation-required',
  hostPageInteractive: 'operator-observation-required',
  hostPageNotRefreshed: 'operator-observation-required',
  nativePreviewSubmissionCount: 'operator-observation-required',
};
const geometry = {
  nativeEditor: {
    bottom: 1000,
    height: 736,
    inlineMinHeightPx: 736,
    top: 264,
  },
  nativeRichTextEditor: {
    bottom: 976,
    height: 695,
    inlineMinHeightPx: 695,
    top: 281,
  },
  viewportHeight: 1000,
};
const phaseCommandCenterCounts = {
  preReload: 1,
  postReload: 0,
  commandCenterOpen: 1,
  afterEscape: 0,
};
const phaseTimes = {
  preReload: '2026-08-02T18:00:00.000Z',
  postReload: '2026-08-02T18:01:00.000Z',
  commandCenterOpen: '2026-08-02T18:02:00.000Z',
  afterEscape: '2026-08-02T18:03:00.000Z',
};
const provenance = {
  schemaVersion: 1,
  artifacts: [
    { id: 'chrome-production', sha256: 'A'.repeat(64) },
  ],
  reloadTargets: {
    chrome: {
      background: { sha256: 'B'.repeat(64) },
      contentScript: { sha256: 'C'.repeat(64) },
      manifest: { sha256: 'D'.repeat(64) },
    },
  },
};

function capture(phase, changes = {}) {
  const commandCenterCount = phaseCommandCenterCounts[phase];
  return {
    schemaVersion: 1,
    observedAt: phaseTimes[phase],
    href,
    documentReadyState: 'complete',
    geometry: structuredClone(geometry),
    signals: {
      ...baseSignals,
      commandCenterCount,
      commandCenterInsidePortalCount: commandCenterCount,
      ...changes.signals,
    },
    readOnlyLimits: { ...limits, ...changes.readOnlyLimits },
    ...changes.capture,
  };
}

function validInput() {
  return {
    schemaVersion: 1,
    scenarioId: 'chrome-exact-build-and-open-reload',
    testedBy: 'P1 tester',
    observedAt: '2026-08-02T18:04:00.000Z',
    references: ['capture/chrome-reload.json'],
    captures: Object.fromEntries(
      Object.keys(phaseCommandCenterCounts).map((phase) => [phase, capture(phase)]),
    ),
    operatorObservations: {
      exactReloadTargetLoaded: true,
      hostPageNotRefreshed: true,
      preReloadNativePreviewSubmissionCountZero: true,
      postReloadNativePreviewSubmissionCountZero: true,
      hostPageInteractive: true,
      sandboxWarningCountZero: true,
      consoleErrorCount: 0,
      consoleWarningCount: 0,
    },
  };
}

describe('P1 Chrome reload evidence preparation', () => {
  it('prepares the exact ledger entry only from complete passing evidence', () => {
    const entry = prepareP1ChromeReloadLedgerEntry(validInput(), provenance);

    expect(entry).toMatchObject({
      id: 'chrome-exact-build-and-open-reload',
      browser: 'chrome',
      status: 'validated-current-artifact',
      evidence: {
        artifactId: 'chrome-production',
        artifactSha256: 'A'.repeat(64),
        backgroundSha256: 'B'.repeat(64),
        contentScriptSha256: 'C'.repeat(64),
        manifestSha256: 'D'.repeat(64),
        consoleErrorCount: 0,
        consoleWarningCount: 0,
      },
    });
    expect(Object.keys(entry.evidence.assertionResults)).toHaveLength(14);
    expect(Object.values(entry.evidence.assertionResults).every(Boolean)).toBe(true);
  });

  it('prints a deliberately incomplete template that cannot be mistaken for evidence', () => {
    const template = createP1ChromeReloadEvidenceTemplate();

    expect(template.captures).toEqual({
      preReload: null,
      postReload: null,
      commandCenterOpen: null,
      afterEscape: null,
    });
    expect(template.operatorObservations.exactReloadTargetLoaded).toBe(false);
    expect(template.operatorObservations.consoleWarningCount).toBeNull();
  });

  it.each([
    ['an owned preview iframe', (input) => {
      input.captures.postReload.signals.advancedPdfSidePreviewFrameCount = 1;
    }, 'advancedPdfSidePreviewFrameCount must be 0'],
    ['a stale portal', (input) => {
      input.captures.postReload.signals.directOverlayPortalCount = 2;
    }, 'directOverlayPortalCount must be 1'],
    ['a missing fresh Command Center', (input) => {
      input.captures.commandCenterOpen.signals.commandCenterCount = 0;
    }, 'commandCenterCount must be 1'],
    ['a changed NetSuite URL', (input) => {
      input.captures.afterEscape.href = href.replace('id=104', 'id=105');
    }, 'same NetSuite URL'],
    ['a native Preview submission not proven zero', (input) => {
      input.operatorObservations.postReloadNativePreviewSubmissionCountZero = false;
    }, 'postReloadNativePreviewSubmissionCountZero must be true'],
    ['a sandbox warning', (input) => {
      input.operatorObservations.sandboxWarningCountZero = false;
    }, 'sandboxWarningCountZero must be true'],
    ['a stale fixed TinyMCE height', (input) => {
      input.captures.postReload.geometry.nativeRichTextEditor.inlineMinHeightPx = 400;
    }, 'must match the adaptive viewport height'],
    ['a non-zero warning count', (input) => {
      input.operatorObservations.consoleWarningCount = 1;
    }, 'consoleWarningCount must be zero'],
  ])('rejects %s', (_label, mutate, expectedMessage) => {
    const input = validInput();
    mutate(input);

    expect(() => prepareP1ChromeReloadLedgerEntry(input, provenance))
      .toThrow(expectedMessage);
  });
});
