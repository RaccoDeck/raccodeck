import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuitePageUrl } from '../../core/netsuite/hosts';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

export { isNetSuitePageUrl as isNetSuitePage } from '../../core/netsuite/hosts';
import { getNetSuiteContentDocument as getDocument } from '../../core/netsuite/content-document';

export interface FixedSublistSettings {
  freezeFirstColumn?: boolean;
  freezeHeader?: boolean;
  maxSublistHeightVh?: number;
  [key: string]: unknown;
}

const STYLE_ID = 'nsp-fixed-sublist-style';
const CONTAINER_CLASS = 'nsp-fixed-sublist-active';
const NATIVE_MARKER = 'data-nsp-fixed-sublist-columns';
const nativeBridges = new WeakMap<Document, NativeStyleBridge>();

function buildFixedSublistColumnCss(settings: FixedSublistSettings = {}): string {
  const maxVh = settings.maxSublistHeightVh ?? 70;
  const freezeCol = settings.freezeFirstColumn !== false;
  const freezeHdr = settings.freezeHeader !== false;

  return `
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    .${CONTAINER_CLASS} {
      max-height: ${maxVh}vh !important;
      overflow: auto !important;
      position: relative !important;
    }

    ${
      freezeHdr
        ? `
    .${CONTAINER_CLASS} .uir-machine-headerrow,
    .${CONTAINER_CLASS} .uir-list-headerrow,
    .${CONTAINER_CLASS} thead tr th,
    .${CONTAINER_CLASS} table.uir-list-table > tbody > tr:first-child th {
      position: sticky !important;
      top: 0 !important;
      z-index: 15 !important;
      background: #f8fafc !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    `
        : ''
    }

    ${
      freezeCol
        ? `
    .${CONTAINER_CLASS} table tr td:first-child,
    .${CONTAINER_CLASS} table tr th:first-child {
      position: sticky !important;
      left: 0 !important;
      z-index: 12 !important;
      background: inherit;
    }
    .${CONTAINER_CLASS} thead tr th:first-child,
    .${CONTAINER_CLASS} .uir-machine-headerrow th:first-child {
      z-index: 20 !important;
      background: #f8fafc !important;
    }
    `
        : ''
    }

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.uir-classic .${CONTAINER_CLASS} thead tr th,
    body.uir-classic .${CONTAINER_CLASS} .uir-machine-headerrow {
      background: #e5e5e5 !important;
      border-bottom: 1px solid #cccccc;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.ns-redwood .${CONTAINER_CLASS} thead tr th,
    body.ns-redwood .${CONTAINER_CLASS} .uir-machine-headerrow,
    [data-theme="redwood"] .${CONTAINER_CLASS} thead tr th {
      background: #f4f5f7 !important;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Overrides                              */
    /* ========================================================================== */
    body.ns-next .${CONTAINER_CLASS} thead tr th,
    [data-theme="next"] .${CONTAINER_CLASS} thead tr th {
      background: #ffffff !important;
      border-bottom: 2px solid #0070d2;
    }
  `.replaceAll(`.${CONTAINER_CLASS}`, `[${NATIVE_MARKER}].${CONTAINER_CLASS}`);
}

function updateFixedSublistColumnStyles(doc: Document, settings: FixedSublistSettings = {}): NativeStyleBridge {
  nativeBridges.get(doc)?.destroy();
  doc.getElementById(STYLE_ID)?.remove();
  const bridge = createNativeStyleBridge({
    moduleId: 'fixed-sublist-columns',
    document: doc,
    css: buildFixedSublistColumnCss(settings),
  });
  nativeBridges.set(doc, bridge);
  return bridge;
}

export function applyFixedSublists(root: ParentNode = document, settings: FixedSublistSettings = {}): number {
  const doc = getDocument(root);
  const bridge = updateFixedSublistColumnStyles(doc, settings);

  const containers = doc.querySelectorAll<HTMLElement>(
    '.uir-machine-table-container, .uir-list-table-container, div[id$="_splits"], div[id$="_form"] .listtable',
  );

  let appliedCount = 0;
  for (const c of containers) {
    if (!c.classList.contains(CONTAINER_CLASS)) {
      c.classList.add(CONTAINER_CLASS);
      appliedCount++;
    }
    bridge.mark(c);
  }

  return appliedCount;
}

export function cleanupFixedSublists(root: ParentNode = document): void {
  const doc = getDocument(root);
  doc.getElementById(STYLE_ID)?.remove();
  nativeBridges.get(doc)?.destroy();
  nativeBridges.delete(doc);
  const containers = doc.querySelectorAll(`.${CONTAINER_CLASS}`);
  for (const c of containers) {
    c.classList.remove(CONTAINER_CLASS);
  }
}

const entry: FeatureEntry = {
  onDisable(context) {
    cleanupFixedSublists(context.uiAdapter?.contentDocument ?? document);
  },
  onEnable(context) {
    if (isNetSuitePageUrl(context.url)) {
      applyFixedSublists(context.uiAdapter?.contentDocument ?? document, context.settings as FixedSublistSettings);
    }
  },
  onPageLoad(context) {
    if (isNetSuitePageUrl(context.url)) {
      applyFixedSublists(context.uiAdapter?.contentDocument ?? document, context.settings as FixedSublistSettings);
    }
  },
};

export default entry;
