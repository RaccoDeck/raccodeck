import { createHash } from 'node:crypto';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { buildP1AdvancedPdfSourceHashCollectorSource } from '../tools/p1-advanced-pdf-source-hash.mjs';
import {
  createP1FirefoxAdvancedPdfEvidenceTemplate,
  prepareP1FirefoxAdvancedPdfLedgerEntry,
} from '../tools/p1-firefox-advanced-pdf-evidence.mjs';

const href = 'https://example.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104&nl=F';
const phaseTimes = {
  baseline: '2026-08-02T19:01:00.000Z',
  previewLoaded: '2026-08-02T19:02:00.000Z',
  commandCenterOpen: '2026-08-02T19:03:00.000Z',
  afterEscape: '2026-08-02T19:04:00.000Z',
  cleanup: '2026-08-02T19:05:00.000Z',
};
const phaseExpected = {
  baseline: { placeholder: 1, frame: 0, side: 1, toolbar: 1, command: 0, portal: 1 },
  previewLoaded: { placeholder: 0, frame: 1, side: 1, toolbar: 1, command: 0, portal: 1 },
  commandCenterOpen: { placeholder: 0, frame: 1, side: 1, toolbar: 1, command: 1, portal: 1 },
  afterEscape: { placeholder: 0, frame: 1, side: 1, toolbar: 1, command: 0, portal: 1 },
  cleanup: { placeholder: 0, frame: 0, side: 0, toolbar: 0, command: 0, portal: 0 },
};
const limits = {
  consoleErrorCount: 'operator-observation-required',
  consoleWarningCount: 'operator-observation-required',
  hostPageInteractive: 'operator-observation-required',
  hostPageNotRefreshed: 'operator-observation-required',
  nativePreviewSubmissionCount: 'operator-observation-required',
};
const provenance = {
  schemaVersion: 1,
  artifacts: [{ id: 'firefox-production', sha256: 'A'.repeat(64) }],
  reloadTargets: {
    firefox: {
      background: { sha256: 'B'.repeat(64) },
      contentScript: { sha256: 'C'.repeat(64) },
      manifest: { sha256: 'D'.repeat(64) },
    },
  },
};

function capture(phase) {
  const expected = phaseExpected[phase];
  return {
    schemaVersion: 1,
    observedAt: phaseTimes[phase],
    href,
    documentReadyState: 'complete',
    signals: {
      advancedPdfFloatingPreviewHostCount: 0,
      advancedPdfFloatingPreviewPanelCount: 0,
      advancedPdfPlaceholderCount: expected.placeholder,
      advancedPdfSidePreviewCount: expected.side,
      advancedPdfSidePreviewFrameCount: expected.frame,
      advancedPdfToolbarCount: expected.toolbar,
      commandCenterCount: expected.command,
      commandCenterInsidePortalCount: expected.command,
      directOverlayPortalCount: expected.portal,
      duplicateOwnedNodeCount: 0,
      overlayPortalCount: expected.portal,
      suspectedStaleHostCount: 0,
    },
    readOnlyLimits: { ...limits },
  };
}

function hashCapture(observedAt, hash = 'E'.repeat(64)) {
  return {
    schemaVersion: 1,
    observedAt,
    href,
    adapter: 'ace',
    characterCount: 120,
    byteCount: 124,
    sha256: hash,
  };
}

function validInput() {
  return {
    schemaVersion: 1,
    scenarioId: 'firefox-advanced-pdf-current-artifact-smoke',
    testedBy: 'P1 Firefox tester',
    observedAt: '2026-08-02T19:07:00.000Z',
    references: ['capture/firefox-advanced-pdf.json'],
    sourceHashes: {
      baseline: hashCapture('2026-08-02T19:00:00.000Z'),
      cleanup: hashCapture('2026-08-02T19:06:00.000Z'),
    },
    captures: Object.fromEntries(
      Object.keys(phaseExpected).map((phase) => [phase, capture(phase)]),
    ),
    operatorObservations: {
      exactTemporaryAddonLoaded: true,
      explicitPreviewActionCount: 1,
      nativeSaveActionCount: 0,
      nativeWriteActionCount: 0,
      sandboxWarningCountZero: true,
      consoleErrorCount: 0,
      consoleWarningCount: 0,
    },
  };
}

describe('P1 Firefox Advanced PDF evidence preparation', () => {
  it('hashes a selected textarea without changing its contents or DOM', async () => {
    const window = new Window({ url: href });
    const textarea = window.document.createElement('textarea');
    textarea.value = '<pdf>abc</pdf>';
    window.document.body.append(textarea);
    const before = window.document.documentElement.outerHTML;
    const source = buildP1AdvancedPdfSourceHashCollectorSource();
    const run = window.Function('$0', 'return ' + source);

    const result = await run(textarea);

    expect(result).toMatchObject({
      schemaVersion: 1,
      href,
      adapter: 'textarea',
      characterCount: textarea.value.length,
      byteCount: textarea.value.length,
      sha256: createHash('sha256').update(textarea.value).digest('hex').toUpperCase(),
    });
    expect(window.document.documentElement.outerHTML).toBe(before);
    expect(source).not.toMatch(/\.append\(|\.remove\(|setAttribute\(|dispatchEvent\(|fetch\(/);
  });

  it('prepares an exact Firefox ledger entry from the complete smoke', () => {
    const entry = prepareP1FirefoxAdvancedPdfLedgerEntry(validInput(), provenance);

    expect(entry).toMatchObject({
      id: 'firefox-advanced-pdf-current-artifact-smoke',
      browser: 'firefox',
      status: 'validated-current-artifact',
      evidence: {
        artifactId: 'firefox-production',
        artifactSha256: 'A'.repeat(64),
        backgroundSha256: 'B'.repeat(64),
        contentScriptSha256: 'C'.repeat(64),
        manifestSha256: 'D'.repeat(64),
      },
    });
    expect(Object.keys(entry.evidence.assertionResults)).toHaveLength(10);
    expect(Object.values(entry.evidence.assertionResults).every(Boolean)).toBe(true);
  });

  it('accepts a baseline hash completed after the DOM snapshot but before Preview', () => {
    const input = validInput();
    input.sourceHashes.baseline.observedAt = '2026-08-02T19:01:00.032Z';

    expect(() => prepareP1FirefoxAdvancedPdfLedgerEntry(input, provenance))
      .not.toThrow();
  });

  it('emits an incomplete template that cannot qualify as evidence', () => {
    const template = createP1FirefoxAdvancedPdfEvidenceTemplate();

    expect(template.captures.cleanup).toBeNull();
    expect(template.sourceHashes).toEqual({ baseline: null, cleanup: null });
    expect(template.operatorObservations.exactTemporaryAddonLoaded).toBe(false);
  });

  it.each([
    ['changed source', (input) => {
      input.sourceHashes.cleanup.sha256 = 'F'.repeat(64);
    }, 'byte-for-byte unchanged'],
    ['missing submitted preview iframe', (input) => {
      input.captures.previewLoaded.signals.advancedPdfSidePreviewFrameCount = 0;
    }, 'advancedPdfSidePreviewFrameCount must be 1'],
    ['stale cleanup portal', (input) => {
      input.captures.cleanup.signals.directOverlayPortalCount = 1;
    }, 'directOverlayPortalCount must be 0'],
    ['duplicate explicit Preview', (input) => {
      input.operatorObservations.explicitPreviewActionCount = 2;
    }, 'explicitPreviewActionCount must be 1'],
    ['native Save', (input) => {
      input.operatorObservations.nativeSaveActionCount = 1;
    }, 'nativeSaveActionCount must be zero'],
    ['sandbox warning', (input) => {
      input.operatorObservations.sandboxWarningCountZero = false;
    }, 'sandboxWarningCountZero must be true'],
    ['baseline hash after Preview', (input) => {
      input.sourceHashes.baseline.observedAt = '2026-08-02T19:02:00.001Z';
    }, 'Baseline source hash must precede Preview'],
  ])('rejects %s', (_label, mutate, message) => {
    const input = validInput();
    mutate(input);

    expect(() => prepareP1FirefoxAdvancedPdfLedgerEntry(input, provenance))
      .toThrow(message);
  });
});
