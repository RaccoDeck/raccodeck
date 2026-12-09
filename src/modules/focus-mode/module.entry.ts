import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import {
  OVERLAY_LANE,
  OVERLAY_LAYER,
} from '../../core/ui-kit/overlay-layer-manager';
import { getDeepActiveElement, isEditableTarget } from '../../core/dom/keyboard';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';

const HOTSPOT_ID = 'nsp-focus-mode-hotspot';
const HIDDEN_ATTR = 'data-nsp-focus-mode-hidden';
const FILTER_ATTR = 'data-nsp-focus-mode-filter-collapsed';
const ORIGINAL_DISPLAY_ATTR = 'data-nsp-focus-mode-original-display';
const DEMO_MODE_ATTR = 'data-nsp-focus-demo-mode';
const UI_NOISE_ATTR = 'data-nsp-ui-noise-reduced';

const topChromeSelectors = [
  '#ns_header',
  '#ns-header',
  '#div__header',
  '#ns_navigation',
  '.ns-header',
  '.ns-application-header',
  '[data-widget="ApplicationHeader"]',
  '[data-widget="ShellHeader"]',
  '[data-automation-id="application-header"]',
];

const savedSearchFilterSelectors = [
  '#div__filters',
  '#filters',
  '#searchfilters',
  '#filter_table',
  '.uir-filters',
  '.uir-search-filters',
  '.uir-search-filters-container',
  '[data-search-filters]',
  '[data-nsp-search-filters]',
];

const demoSensitiveSelectors = [
  '#spn_cRR_d1',
  '#spn_cRR_d2',
  '.ns-user-name',
  '.ns-role-name',
  '[data-automation-id="user-menu"]',
  '[data-nsp-demo-sensitive]',
];

const uiNoiseSelectors = [
  '.guided-learning',
  '.guidedLearning',
  '.in-app-help',
  '.walkthrough',
  '[data-widget="GuidedLearning"]',
  '[data-automation-id="guided-learning"]',
  '[data-nsp-ui-noise]',
];

let keyHandler: ((event: KeyboardEvent) => void) | null = null;
let scrollHandler: (() => void) | null = null;
let focusChromeHidden = false;
let hotspotSurface: ShadowSurface | undefined;
let demoPrivacyBridge: NativeStyleBridge | undefined;
let uiNoiseBridge: NativeStyleBridge | undefined;
let activeDocument: Document | undefined;
let activeWindow: Window | undefined;

function uniqueElements(elements: Element[]): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const result: HTMLElement[] = [];
  for (const element of elements) {
    const HtmlElement = element.ownerDocument.defaultView?.HTMLElement ?? HTMLElement;
    if (!(element instanceof HtmlElement)) continue;
    const htmlElement = element as HTMLElement;
    if (seen.has(htmlElement)) continue;
    if (htmlElement.id === HOTSPOT_ID || htmlElement.closest('#nsp-command-center')) continue;
    seen.add(htmlElement);
    result.push(htmlElement);
  }
  return result;
}

export function getTopChromeCandidates(doc: Document = document): HTMLElement[] {
  return uniqueElements(topChromeSelectors.flatMap((selector) => Array.from(doc.querySelectorAll(selector))));
}

export function getSavedSearchFilterCandidates(doc: Document = document): HTMLElement[] {
  return uniqueElements(savedSearchFilterSelectors.flatMap((selector) => Array.from(doc.querySelectorAll(selector))));
}

function rememberDisplay(element: HTMLElement): void {
  if (!element.hasAttribute(ORIGINAL_DISPLAY_ATTR)) {
    element.setAttribute(ORIGINAL_DISPLAY_ATTR, element.style.display);
  }
}

function setHidden(element: HTMLElement, hidden: boolean, markerAttribute: string): void {
  if (hidden) {
    rememberDisplay(element);
    element.setAttribute(markerAttribute, '1');
    element.style.display = 'none';
    return;
  }

  if (!element.hasAttribute(markerAttribute)) return;
  element.style.display = element.getAttribute(ORIGINAL_DISPLAY_ATTR) ?? '';
  element.removeAttribute(markerAttribute);
  element.removeAttribute(ORIGINAL_DISPLAY_ATTR);
}

export function setFocusChromeHidden(hidden: boolean, doc: Document = document): number {
  focusChromeHidden = hidden;
  doc.documentElement.toggleAttribute('data-nsp-focus-mode-active', hidden);
  if (hotspotSurface?.host.ownerDocument === doc) {
    hotspotSurface.host.toggleAttribute('data-nsp-focus-mode-active', hidden);
  }
  const candidates = getTopChromeCandidates(doc);
  for (const candidate of candidates) {
    setHidden(candidate, hidden, HIDDEN_ATTR);
  }
  return candidates.length;
}

export function isSavedSearchUrl(url: string): boolean {
  return /\/app\/common\/search\/(?:savedsearchresults|searchresults)\.nl/i.test(url);
}

export function applySavedSearchFilterAutoCollapse(
  doc: Document,
  url: string,
  scrollY: number,
  threshold: number,
): number {
  const shouldCollapse = isSavedSearchUrl(url) && scrollY > Math.max(0, threshold);
  const candidates = getSavedSearchFilterCandidates(doc);
  for (const candidate of candidates) {
    setHidden(candidate, shouldCollapse, FILTER_ATTR);
  }
  return candidates.length;
}

export function setDemoPrivacyModeEnabled(enabled: boolean, doc: Document = document): number {
  demoPrivacyBridge?.destroy();
  demoPrivacyBridge = undefined;
  doc.documentElement.toggleAttribute(DEMO_MODE_ATTR, enabled);
  const candidates = uniqueElements(demoSensitiveSelectors.flatMap((selector) => Array.from(doc.querySelectorAll(selector))));
  if (enabled && candidates.length) {
    demoPrivacyBridge = createNativeStyleBridge({
      document: doc,
      moduleId: 'focus-mode-demo',
      css: `
[data-nsp-focus-mode-demo] {
  filter: blur(5px) !important;
  text-shadow: 0 0 8px currentColor !important;
}
`,
    });
    for (const candidate of candidates) demoPrivacyBridge.mark(candidate);
  }
  return candidates.length;
}

export function setUiNoiseReductionEnabled(enabled: boolean, doc: Document = document): number {
  uiNoiseBridge?.destroy();
  uiNoiseBridge = undefined;
  doc.documentElement.toggleAttribute(UI_NOISE_ATTR, enabled);
  const candidates = uniqueElements(uiNoiseSelectors.flatMap((selector) => Array.from(doc.querySelectorAll(selector))));
  if (enabled && candidates.length) {
    uiNoiseBridge = createNativeStyleBridge({
      document: doc,
      moduleId: 'focus-mode-ui-noise',
      css: `
[data-nsp-focus-mode-ui-noise] {
  display: none !important;
}
`,
    });
    for (const candidate of candidates) uiNoiseBridge.mark(candidate);
  }
  return candidates.length;
}

const FOCUS_MODE_HOTSPOT_CSS = `
:host {
  position: fixed;
  top: 0;
  left: 0;
  width: 28px;
  height: 28px;

  border: 0;
  background: transparent;
  cursor: pointer;
  opacity: 0.04;
}
:host(:focus-within),
:host(:hover) {
  opacity: 0.42;
  background: rgba(49, 105, 127, 0.18);
  outline: 2px solid rgba(49, 105, 127, 0.62);
  outline-offset: 0;
}
:host([data-nsp-focus-mode-active]) {
  opacity: 0.12;
}
`;

export function ensureFocusModeHotspot(doc: Document = document): HTMLElement {
  const existing = doc.getElementById(HOTSPOT_ID);
  if (
    existing instanceof (doc.defaultView?.HTMLElement ?? HTMLElement) &&
    hotspotSurface &&
    !hotspotSurface.lease.released &&
    hotspotSurface.host === existing
  ) {
    return existing;
  }

  hotspotSurface?.destroy();
  hotspotSurface = undefined;
  existing?.remove();

  const surface = createShadowSurface({
    document: doc,
    owner: 'focus-mode',
    slot: 'hotspot',
    layer: OVERLAY_LAYER.overlay,
    lane: OVERLAY_LANE.free,
    css: FOCUS_MODE_HOTSPOT_CSS,
  });
  const host = surface.host;
  host.id = HOTSPOT_ID;
  host.toggleAttribute('data-nsp-focus-mode-active', focusChromeHidden);
  const button = doc.createElement('button');
  button.type = 'button';
  button.title = 'Toggle RaccoDeck focus mode';
  button.setAttribute('aria-label', 'Toggle RaccoDeck focus mode');
  host.addEventListener('click', () => {
    setFocusChromeHidden(!focusChromeHidden, doc);
  });
  surface.root.append(button);
  hotspotSurface = surface;
  return host;
}

function numericSetting(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function booleanSetting(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value === 'true';
  return fallback;
}

function installKeyboardToggle(doc: Document): void {
  if (keyHandler) doc.removeEventListener('keydown', keyHandler);
  keyHandler = (event: KeyboardEvent) => {
    if (event.key !== ' ' || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey) return;
    const active = getDeepActiveElement(doc);
    const pathTarget = event.composedPath()[0];
    const target = active || (
      pathTarget && typeof (pathTarget as Element).closest === 'function'
        ? pathTarget as Element
        : null
    );
    if (isEditableTarget(target)) return;
    event.preventDefault();
    setFocusChromeHidden(!focusChromeHidden, doc);
  };
  doc.addEventListener('keydown', keyHandler);
}

function installSavedSearchAutoCollapse(context: FeatureContext, doc: Document): void {
  const targetWindow = doc.defaultView ?? window;
  if (scrollHandler) activeWindow?.removeEventListener('scroll', scrollHandler);
  const autoCollapse = booleanSetting(context.settings?.autoCollapseSavedSearchFilters, true);
  const threshold = numericSetting(context.settings?.scrollThreshold, 160);

  scrollHandler = () => {
    if (!autoCollapse) return;
    applySavedSearchFilterAutoCollapse(doc, context.url, targetWindow.scrollY, threshold);
  };
  targetWindow.addEventListener('scroll', scrollHandler, { passive: true });
  scrollHandler();
}

function enableFocusMode(context: FeatureContext): void {
  cleanup();
  const targetDocument = context.uiAdapter?.contentDocument ?? document;
  activeDocument = targetDocument;
  activeWindow = targetDocument.defaultView ?? window;
  ensureFocusModeHotspot(targetDocument);
  installKeyboardToggle(targetDocument);
  installSavedSearchAutoCollapse(context, targetDocument);
  setDemoPrivacyModeEnabled(booleanSetting(context.settings?.demoMode, false), targetDocument);
  setUiNoiseReductionEnabled(booleanSetting(context.settings?.reduceUiNoise, false), targetDocument);
  if (booleanSetting(context.settings?.hideChromeOnEnable, false)) {
    setFocusChromeHidden(true, targetDocument);
  }
}

function cleanup(): void {
  const targetDocument = activeDocument ?? document;
  const targetWindow = activeWindow ?? targetDocument.defaultView ?? window;
  if (keyHandler) {
    targetDocument.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
  if (scrollHandler) {
    targetWindow.removeEventListener('scroll', scrollHandler);
    scrollHandler = null;
  }
  setFocusChromeHidden(false, targetDocument);
  for (const candidate of getSavedSearchFilterCandidates(targetDocument)) {
    setHidden(candidate, false, FILTER_ATTR);
  }
  hotspotSurface?.destroy();
  hotspotSurface = undefined;
  targetDocument.getElementById(HOTSPOT_ID)?.remove();
  demoPrivacyBridge?.destroy();
  demoPrivacyBridge = undefined;
  uiNoiseBridge?.destroy();
  uiNoiseBridge = undefined;
  targetDocument.documentElement.removeAttribute('data-nsp-focus-mode-active');
  targetDocument.documentElement.removeAttribute(DEMO_MODE_ATTR);
  targetDocument.documentElement.removeAttribute(UI_NOISE_ATTR);
  activeDocument = undefined;
  activeWindow = undefined;
}

const entry: FeatureEntry = {
  onEnable(context) {
    enableFocusMode(context);
  },
  onPageLoad(context) {
    enableFocusMode(context);
  },
  onDisable() {
    cleanup();
  },
};

export default entry;
