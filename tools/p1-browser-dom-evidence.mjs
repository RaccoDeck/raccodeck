const SELECTORS = Object.freeze({
  advancedPdfFloatingPreviewHost:
    '[data-nsp-overlay-owner="advanced-pdf-template-documenter"]'
    + '[data-nsp-overlay-slot="floating-preview"]',
  advancedPdfFloatingPreviewPanel: '#nsp-advanced-pdf-preview',
  advancedPdfPlaceholder: '[data-nsp-advanced-pdf-preview-placeholder="1"]',
  advancedPdfNativeEditor: '#pdftemplate-editor',
  advancedPdfNativeRichTextEditor: '#pdftemplate-editor .uir-rteditor',
  advancedPdfSidePreview: '#nsp-advanced-pdf-side-preview',
  advancedPdfSidePreviewDivider: '#nsp-advanced-pdf-side-preview-divider',
  advancedPdfSidePreviewFrame: '#nsp-advanced-pdf-side-preview-frame',
  advancedPdfToolbar: '#nsp-advanced-pdf-toolbar',
  commandCenter: '#nsp-command-center',
  commandCenterInsidePortal: '[data-nsp-overlay-portal="1"] #nsp-command-center',
  overlayPortal: '[data-nsp-overlay-portal="1"]',
});

const SINGLETON_SIGNAL_KEYS = Object.freeze([
  'advancedPdfFloatingPreviewHostCount',
  'advancedPdfFloatingPreviewPanelCount',
  'advancedPdfPlaceholderCount',
  'advancedPdfNativeEditorCount',
  'advancedPdfNativeRichTextEditorCount',
  'advancedPdfSidePreviewCount',
  'advancedPdfSidePreviewDividerCount',
  'advancedPdfSidePreviewFrameCount',
  'advancedPdfToolbarCount',
  'commandCenterCount',
]);

export const P1_BROWSER_DOM_SELECTORS = SELECTORS;

function isoTimestamp(value) {
  const timestamp = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error('P1 browser DOM evidence requires a valid observation timestamp.');
  }
  return timestamp.toISOString();
}

function count(document, selector) {
  return document.querySelectorAll(selector).length;
}

function roundedRect(element) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const inlineMinHeightPx = Number.parseFloat(element.style.minHeight);
  return Object.freeze({
    bottom: Math.round(rect.bottom),
    height: Math.round(rect.height),
    inlineMinHeightPx: Number.isFinite(inlineMinHeightPx)
      ? Math.round(inlineMinHeightPx)
      : null,
    top: Math.round(rect.top),
  });
}

export function collectP1BrowserDomSnapshot(
  document,
  href,
  observedAt = new Date(),
) {
  if (!document?.documentElement || typeof document.querySelectorAll !== 'function') {
    throw new Error('P1 browser DOM evidence requires a live Document.');
  }
  const directOverlayPortalCount = Array.from(document.documentElement.children)
    .filter((element) => element.getAttribute('data-nsp-overlay-portal') === '1')
    .length;
  const signals = {
    advancedPdfFloatingPreviewHostCount: count(
      document,
      SELECTORS.advancedPdfFloatingPreviewHost,
    ),
    advancedPdfFloatingPreviewPanelCount: count(
      document,
      SELECTORS.advancedPdfFloatingPreviewPanel,
    ),
    advancedPdfPlaceholderCount: count(document, SELECTORS.advancedPdfPlaceholder),
    advancedPdfNativeEditorCount: count(document, SELECTORS.advancedPdfNativeEditor),
    advancedPdfNativeRichTextEditorCount: count(
      document,
      SELECTORS.advancedPdfNativeRichTextEditor,
    ),
    advancedPdfSidePreviewCount: count(document, SELECTORS.advancedPdfSidePreview),
    advancedPdfSidePreviewDividerCount: count(
      document,
      SELECTORS.advancedPdfSidePreviewDivider,
    ),
    advancedPdfSidePreviewFrameCount: count(
      document,
      SELECTORS.advancedPdfSidePreviewFrame,
    ),
    advancedPdfToolbarCount: count(document, SELECTORS.advancedPdfToolbar),
    commandCenterCount: count(document, SELECTORS.commandCenter),
    commandCenterInsidePortalCount: count(
      document,
      SELECTORS.commandCenterInsidePortal,
    ),
    directOverlayPortalCount,
    overlayPortalCount: count(document, SELECTORS.overlayPortal),
  };
  const duplicateOwnedNodeCount = SINGLETON_SIGNAL_KEYS.reduce(
    (total, key) => total + Math.max(0, signals[key] - 1),
    0,
  );
  const suspectedStaleHostCount = duplicateOwnedNodeCount
    + Math.max(0, directOverlayPortalCount - 1);

  return Object.freeze({
    schemaVersion: 1,
    observedAt: isoTimestamp(observedAt),
    href: String(href ?? ''),
    documentReadyState: document.readyState,
    geometry: Object.freeze({
      nativeEditor: roundedRect(document.querySelector(SELECTORS.advancedPdfNativeEditor)),
      nativeRichTextEditor: roundedRect(
        document.querySelector(SELECTORS.advancedPdfNativeRichTextEditor),
      ),
      viewportHeight: Math.round(document.defaultView?.innerHeight ?? 0),
    }),
    signals: Object.freeze({
      ...signals,
      duplicateOwnedNodeCount,
      suspectedStaleHostCount,
    }),
    readOnlyLimits: Object.freeze({
      consoleErrorCount: 'operator-observation-required',
      consoleWarningCount: 'operator-observation-required',
      hostPageInteractive: 'operator-observation-required',
      hostPageNotRefreshed: 'operator-observation-required',
      nativePreviewSubmissionCount: 'operator-observation-required',
    }),
  });
}

export function buildP1BrowserDomCollectorSource() {
  const selectors = JSON.stringify(SELECTORS);
  const singletonSignalKeys = JSON.stringify(SINGLETON_SIGNAL_KEYS);
  return `(() => {
  const selectors = Object.freeze(${selectors});
  const singletonSignalKeys = Object.freeze(${singletonSignalKeys});
  const count = (selector) => document.querySelectorAll(selector).length;
  const roundedRect = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const inlineMinHeightPx = Number.parseFloat(element.style.minHeight);
    return Object.freeze({
      bottom: Math.round(rect.bottom),
      height: Math.round(rect.height),
      inlineMinHeightPx: Number.isFinite(inlineMinHeightPx)
        ? Math.round(inlineMinHeightPx)
        : null,
      top: Math.round(rect.top),
    });
  };
  const directOverlayPortalCount = Array.from(document.documentElement.children)
    .filter((element) => element.getAttribute('data-nsp-overlay-portal') === '1')
    .length;
  const signals = {
    advancedPdfFloatingPreviewHostCount: count(selectors.advancedPdfFloatingPreviewHost),
    advancedPdfFloatingPreviewPanelCount: count(selectors.advancedPdfFloatingPreviewPanel),
    advancedPdfPlaceholderCount: count(selectors.advancedPdfPlaceholder),
    advancedPdfNativeEditorCount: count(selectors.advancedPdfNativeEditor),
    advancedPdfNativeRichTextEditorCount: count(selectors.advancedPdfNativeRichTextEditor),
    advancedPdfSidePreviewCount: count(selectors.advancedPdfSidePreview),
    advancedPdfSidePreviewDividerCount: count(selectors.advancedPdfSidePreviewDivider),
    advancedPdfSidePreviewFrameCount: count(selectors.advancedPdfSidePreviewFrame),
    advancedPdfToolbarCount: count(selectors.advancedPdfToolbar),
    commandCenterCount: count(selectors.commandCenter),
    commandCenterInsidePortalCount: count(selectors.commandCenterInsidePortal),
    directOverlayPortalCount,
    overlayPortalCount: count(selectors.overlayPortal),
  };
  const duplicateOwnedNodeCount = singletonSignalKeys.reduce(
    (total, key) => total + Math.max(0, signals[key] - 1),
    0,
  );
  return Object.freeze({
    schemaVersion: 1,
    observedAt: new Date().toISOString(),
    href: location.href,
    documentReadyState: document.readyState,
    geometry: Object.freeze({
      nativeEditor: roundedRect(document.querySelector(selectors.advancedPdfNativeEditor)),
      nativeRichTextEditor: roundedRect(
        document.querySelector(selectors.advancedPdfNativeRichTextEditor),
      ),
      viewportHeight: Math.round(document.defaultView?.innerHeight ?? 0),
    }),
    signals: Object.freeze({
      ...signals,
      duplicateOwnedNodeCount,
      suspectedStaleHostCount:
        duplicateOwnedNodeCount + Math.max(0, directOverlayPortalCount - 1),
    }),
    readOnlyLimits: Object.freeze({
      consoleErrorCount: 'operator-observation-required',
      consoleWarningCount: 'operator-observation-required',
      hostPageInteractive: 'operator-observation-required',
      hostPageNotRefreshed: 'operator-observation-required',
      nativePreviewSubmissionCount: 'operator-observation-required',
    }),
  });
})()`;
}
