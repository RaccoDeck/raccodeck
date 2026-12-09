import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { FeatureInitializationLifetime } from '../../core/netsuite/feature-initialization-lifetime';
import { Z_INDEX } from '../../core/ui-kit/z-index';
import { OVERLAY_LANE, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import {
  COLOR_THEME_ACTIVE_CLASS,
  COLOR_THEME_DOCUMENT_ATTRIBUTE,
  COLOR_THEME_EARLY_CLASS,
  COLOR_THEME_EARLY_STYLE_ID,
  COLOR_THEME_STYLE_ID,
  getColorThemePreferredScheme,
  isColorThemeIncompatiblePage,
  normalizeColorThemePalette,
  resolveColorThemeForSettings,
  type ColorThemeScheme,
} from './early-theme';
import {
  builtInColorThemes,
  resolveColorTheme,
  documentThemeTokenBlock,
  type CustomColorTheme,
  type ResolvedColorTheme,
  type ThemePaletteKey,
} from './theme-registry';
import { getColorThemeLibrary } from './theme-storage';
import { subscribeToLocale, t } from '../../ui/i18n';

const STYLE_ID = COLOR_THEME_STYLE_ID;
const ACTIVE_CLASS = COLOR_THEME_ACTIVE_CLASS;
const SWITCHER_ATTR = 'data-nsp-color-theme-switcher';
const SWITCHER_TRIGGER_WIDTH = 38;
const SWITCHER_TRIGGER_HEIGHT = 40;
const SWITCHER_ANCHOR_GAP = 4;
const SWITCHER_HEADER_SELECTORS = [
  '[data-widget="ApplicationHeader"]',
  '[data-automation-id="application-header"]',
  '#ns-header',
  '#div__header',
  '.ns-header',
  '.ns-application-header',
] as const;
const SWITCHER_QUICK_LINK_ANCHOR_SELECTORS = [
  '[data-automation-id="QuickLinkMenuItem"]',
  '[data-header-section="quick-link-menu"]',
  'button[aria-label="Create New"][data-widget="MenuButton"]',
] as const;

let colorThemeSystemCleanup: (() => void) | undefined;
const colorThemeSystemPresentations = new Set<() => void>();
let colorThemeObserverCleanup: (() => void) | undefined;
let colorThemeSwitcherCleanupCallbacks: Array<() => void> = [];
const colorThemeSwitcherDocuments = new Set<Document>();
const colorThemeDocuments = new Set<Document>();

type ColorThemeMode = 'system' | 'dark' | 'light';
type ColorThemeSummaryPlacement = 'static' | 'floating';
type ColorThemeActionBarPlacement = 'static' | 'floating';
type ColorThemeSettingKey = 'themeMode' | 'themePalette' | 'summaryPlacement' | 'actionBarPlacement';

const COLOR_THEME_SCHEME_OPTIONS: Array<{ label: string; value: ColorThemeScheme }> = [
  { label: 'Dark', value: 'dark' },
  { label: 'Light', value: 'light' },
];
const COLOR_THEME_SUMMARY_PLACEMENT_OPTIONS: Array<{ label: string; value: ColorThemeSummaryPlacement }> = [
  { label: 'Static', value: 'static' },
  { label: 'Floating', value: 'floating' },
];
const COLOR_THEME_ACTION_BAR_PLACEMENT_OPTIONS: Array<{ label: string; value: ColorThemeActionBarPlacement }> = [
  { label: 'Static', value: 'static' },
  { label: 'Floating', value: 'floating' },
];

function getActiveScheme(context?: FeatureContext): ColorThemeScheme {
  return getColorThemePreferredScheme(context?.settings);
}

function getPaletteKey(context?: FeatureContext): string {
  return normalizeColorThemePalette(context?.settings?.themePalette);
}

function getThemeMode(context?: FeatureContext): ColorThemeMode {
  const mode = context?.settings?.themeMode;
  return mode === 'dark' || mode === 'light' || mode === 'system' ? mode : 'system';
}

function getSummaryPlacement(context?: FeatureContext): ColorThemeSummaryPlacement {
  const placement = context?.settings?.summaryPlacement;
  return placement === 'static' || placement === 'floating' ? placement : 'floating';
}

function getActionBarPlacement(context?: FeatureContext): ColorThemeActionBarPlacement {
  const placement = context?.settings?.actionBarPlacement;
  return placement === 'static' || placement === 'floating' ? placement : 'static';
}

function getContextWithSetting(context: FeatureContext | undefined, key: ColorThemeSettingKey, value: string): FeatureContext {
  return {
    ...(context ?? { url: location.href }),
    url: context?.url ?? location.href,
    settings: {
      ...(context?.settings ?? {}),
      [key]: value,
    },
  };
}

function isTopFrameContext(context?: FeatureContext): boolean {
  return context?.frame?.isTopFrame !== false;
}

function shouldMountThemeSwitcher(context?: FeatureContext): boolean {
  return isTopFrameContext(context) && !isColorThemeIncompatiblePage(context?.url ?? location.href);
}

function getColorThemeHostDocument(context?: FeatureContext): Document {
  return context?.uiAdapter?.hostDocument ?? document;
}

function getColorThemeTargetDocuments(context?: FeatureContext): Document[] {
  const hostDocument = getColorThemeHostDocument(context);
  const contentDocument = context?.uiAdapter?.contentDocument;
  return contentDocument && contentDocument !== hostDocument ? [hostDocument, contentDocument] : [hostDocument];
}

function getColorThemeSwitcherCss(): string {
  return `
    :host {
      align-items: center !important;
      display: inline-flex !important;
      flex: 0 0 auto !important;
      font-family: "Open Sans", Arial, Helvetica, sans-serif !important;
      line-height: 1.2 !important;
      margin: 0 4px 0 0 !important;
      position: relative !important;
      --nsp-switcher-trigger-height: ${SWITCHER_TRIGGER_HEIGHT}px;
      --nsp-switcher-trigger-width: ${SWITCHER_TRIGGER_WIDTH}px;
    }

    :host(.nsp-color-theme-switcher-fallback) {
      margin: 0 !important;
      position: fixed !important;
      right: 16px !important;
      top: 12px !important;
    }

    :host(.nsp-color-theme-switcher-anchored) {
      align-items: flex-start !important;
      height: var(--nsp-switcher-trigger-height) !important;
      margin: 0 !important;
      position: fixed !important;
      width: var(--nsp-switcher-trigger-width) !important;
    }

    :host button {
      font: inherit !important;
    }

    .nsp-color-theme-switcher-trigger {
      align-items: center !important;
      cursor: pointer !important;
      display: inline-flex !important;
      height: var(--nsp-switcher-trigger-height) !important;
      justify-content: center !important;
      margin: 0 !important;
      min-height: var(--nsp-switcher-trigger-height) !important;
      padding: 0 !important;
      width: var(--nsp-switcher-trigger-width) !important;
    }

    :host(.nsp-color-theme-switcher-fallback) .nsp-color-theme-switcher-trigger {
      background: var(--nsp-theme-bg-elevated, #ffffff) !important;
      border: 1px solid var(--nsp-theme-border, #d7d7d4) !important;
      border-radius: 3px !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, .16) !important;
      color: var(--nsp-theme-text, #17202a) !important;
    }

    :host(.nsp-color-theme-switcher-fallback) .nsp-color-theme-switcher-trigger:hover,
    :host(.nsp-color-theme-switcher-fallback) .nsp-color-theme-switcher-trigger[aria-expanded="true"] {
      background: color-mix(in srgb, var(--nsp-theme-surface-2, #f4f6f8) 82%, transparent) !important;
      border-color: var(--nsp-theme-border, #d7d7d4) !important;
      color: var(--nsp-theme-text, #17202a) !important;
    }

    .nsp-color-theme-switcher-swatch {
      border: 1px solid rgba(255, 255, 255, .42) !important;
      border-radius: 999px !important;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, .18) !important;
      display: inline-block !important;
      flex: 0 0 auto !important;
      height: 12px !important;
      width: 12px !important;
    }

    .nsp-color-theme-switcher-trigger svg {
      color: currentColor !important;
      display: block !important;
      flex: 0 0 auto !important;
      height: 20px !important;
      width: 20px !important;
    }

    .nsp-color-theme-switcher-label,
    .nsp-color-theme-switcher-caret {
      display: none !important;
    }

    .nsp-color-theme-switcher-menu {
      background: var(--nsp-theme-bg-elevated, #ffffff) !important;
      border: 1px solid var(--nsp-theme-border-strong, #a9afb6) !important;
      border-radius: 6px !important;
      box-shadow: 0 18px 42px rgba(0, 0, 0, .28), 0 0 0 1px rgba(255, 255, 255, .05) !important;
      color: var(--nsp-theme-text, #17202a) !important;
      display: grid !important;
      gap: 12px !important;
      max-width: min(520px, calc(100vw - 24px)) !important;
      min-width: 430px !important;
      padding: 12px !important;
      position: absolute !important;
      right: 0 !important;
      top: calc(100% + 8px) !important;
      z-index: ${Z_INDEX.modal} !important;
    }

    .nsp-color-theme-switcher-menu[hidden] {
      display: none !important;
    }

    .nsp-color-theme-switcher-menu-title {
      color: var(--nsp-theme-muted, #4d5663) !important;
      display: block !important;
      font-size: 11px !important;
      font-weight: 700 !important;
      margin: 0 0 6px !important;
      text-transform: uppercase !important;
    }

    .nsp-color-theme-switcher-mode-row {
      display: grid !important;
      gap: 6px !important;
      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    }

    .nsp-color-theme-switcher-summary-row,
    .nsp-color-theme-switcher-action-row,
    .nsp-color-theme-switcher-feature-row {
      display: grid !important;
      gap: 6px !important;
      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    }

    .nsp-color-theme-switcher-mode,
    .nsp-color-theme-switcher-summary,
    .nsp-color-theme-switcher-action,
    .nsp-color-theme-switcher-feature,
    .nsp-color-theme-switcher-studio,
    .nsp-color-theme-switcher-palette {
      align-items: center !important;
      background: var(--nsp-theme-surface, #ffffff) !important;
      border: 1px solid var(--nsp-theme-border, #d7d7d4) !important;
      border-radius: 5px !important;
      color: var(--nsp-theme-text, #17202a) !important;
      cursor: pointer !important;
      display: inline-flex !important;
      gap: 8px !important;
      min-height: 32px !important;
      padding: 7px 9px !important;
      text-align: left !important;
    }

    .nsp-color-theme-switcher-mode {
      justify-content: center !important;
      text-align: center !important;
    }

    .nsp-color-theme-switcher-summary {
      justify-content: center !important;
      text-align: center !important;
    }

    .nsp-color-theme-switcher-action {
      justify-content: center !important;
      text-align: center !important;
    }

    .nsp-color-theme-switcher-feature {
      justify-content: flex-start !important;
    }

    .nsp-color-theme-switcher-feature-rail {
      align-items: center !important;
      background: var(--nsp-theme-link, #235f71) !important;
      border-radius: 999px !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--nsp-theme-link-hover, #174352) 72%, transparent) !important;
      display: inline-flex !important;
      flex: 0 0 auto !important;
      height: 18px !important;
      justify-content: flex-end !important;
      padding: 2px !important;
      width: 34px !important;
    }

    .nsp-color-theme-switcher-feature-thumb {
      background: #ffffff !important;
      border-radius: 999px !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, .28) !important;
      display: block !important;
      height: 14px !important;
      width: 14px !important;
    }

    .nsp-color-theme-switcher-studio {
      justify-content: center !important;
      text-align: center !important;
      width: 100% !important;
    }

    .nsp-color-theme-switcher-palette {
      justify-content: flex-start !important;
      width: 100% !important;
    }

    .nsp-color-theme-switcher-palette-list {
      display: grid !important;
      gap: 6px !important;
      max-height: 250px !important;
      overflow: auto !important;
      padding-right: 2px !important;
    }

    .nsp-color-theme-switcher-palette-groups {
      display: grid !important;
      gap: 10px !important;
      grid-template-columns: 1fr !important;
    }

    .nsp-color-theme-switcher-palette-group {
      background: var(--nsp-theme-surface, #ffffff) !important;
      border: 1px solid var(--nsp-theme-border, #d7d7d4) !important;
      border-radius: 6px !important;
      min-width: 0 !important;
      padding: 8px !important;
    }

    .nsp-color-theme-switcher-palette-group + .nsp-color-theme-switcher-palette-group {
      margin-top: 0 !important;
    }

    .nsp-color-theme-switcher-palette-group-title {
      align-items: center !important;
      color: var(--nsp-theme-muted, #4d5663) !important;
      display: flex !important;
      font-size: 10px !important;
      font-weight: 800 !important;
      gap: 8px !important;
      letter-spacing: .04em !important;
      margin: 0 0 6px !important;
      text-transform: uppercase !important;
    }

    .nsp-color-theme-switcher-palette-group-title::after {
      background: var(--nsp-theme-border, #d7d7d4) !important;
      content: "" !important;
      display: block !important;
      flex: 1 1 auto !important;
      height: 1px !important;
      opacity: .72 !important;
    }

    .nsp-color-theme-switcher-mode[aria-pressed="true"],
    .nsp-color-theme-switcher-summary[aria-pressed="true"],
    .nsp-color-theme-switcher-action[aria-pressed="true"],
    .nsp-color-theme-switcher-feature[aria-checked="true"],
    .nsp-color-theme-switcher-palette[aria-pressed="true"] {
      border-color: var(--nsp-theme-focus, #2f6678) !important;
      box-shadow: inset 0 0 0 1px var(--nsp-theme-focus, #2f6678) !important;
    }

    .nsp-color-theme-switcher-mode:disabled,
    .nsp-color-theme-switcher-summary:disabled,
    .nsp-color-theme-switcher-action:disabled,
    .nsp-color-theme-switcher-feature:disabled,
    .nsp-color-theme-switcher-studio:disabled,
    .nsp-color-theme-switcher-palette:disabled,
    .nsp-color-theme-switcher-trigger:disabled {
      cursor: wait !important;
      opacity: .68 !important;
    }

    .nsp-color-theme-switcher-status {
      color: var(--nsp-theme-muted, #4d5663) !important;
      font-size: 12px !important;
      margin: 0 !important;
      min-height: 16px !important;
    }

    .nsp-color-theme-switcher-status[data-tone="success"] {
      color: var(--nsp-theme-link-hover, #2f6678) !important;
    }

    .nsp-color-theme-switcher-status[data-tone="error"] {
      color: var(--nsp-theme-danger-text, #8f1d2c) !important;
    }

    @media (max-width: 680px) {
      :host {
        margin: 0 4px !important;
      }

      .nsp-color-theme-switcher-menu {
        min-width: min(280px, calc(100vw - 24px)) !important;
        right: 0 !important;
      }

      .nsp-color-theme-switcher-palette-groups {
        grid-template-columns: 1fr !important;
      }
    }
  `.replaceAll(' !important', '');
}

export function findColorThemeSwitcherHeaderTarget(root: ParentNode = document): HTMLElement | null {
  if (root.nodeType === 1 && typeof (root as Element).matches === 'function') {
    const element = root as HTMLElement;
    for (const selector of SWITCHER_HEADER_SELECTORS) {
      if (element.matches(selector)) return element;
    }
  }

  for (const selector of SWITCHER_HEADER_SELECTORS) {
    const target = root.querySelector<HTMLElement>(selector);
    if (target) return target;
  }

  return null;
}

export function findColorThemeSwitcherQuickLinkAnchor(root: ParentNode = document): HTMLElement | null {
  const visibleCandidates: HTMLElement[] = [];
  const fallbackCandidates: HTMLElement[] = [];

  if (root.nodeType === 1 && typeof (root as Element).matches === 'function') {
    const element = root as HTMLElement;
    for (const selector of SWITCHER_QUICK_LINK_ANCHOR_SELECTORS) {
      if (element.matches(selector)) {
        fallbackCandidates.push(element);
        if (isVisibleQuickLinkAnchor(element)) visibleCandidates.push(element);
      }
    }
  }

  for (const selector of SWITCHER_QUICK_LINK_ANCHOR_SELECTORS) {
    for (const target of Array.from(root.querySelectorAll<HTMLElement>(selector))) {
      if (fallbackCandidates.includes(target)) continue;
      fallbackCandidates.push(target);
      if (isVisibleQuickLinkAnchor(target)) visibleCandidates.push(target);
    }
  }

  return sortQuickLinkAnchors(visibleCandidates)[0] ?? sortQuickLinkAnchors(fallbackCandidates)[0] ?? null;
}

function isVisibleQuickLinkAnchor(element: HTMLElement): boolean {
  const ownerWindow = element.ownerDocument.defaultView;
  if (!ownerWindow) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (rect.bottom <= 0 || rect.right <= 0) return false;
  if (rect.top >= ownerWindow.innerHeight || rect.left >= ownerWindow.innerWidth) return false;

  const style = ownerWindow.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function sortQuickLinkAnchors(anchors: readonly HTMLElement[]): HTMLElement[] {
  return [...anchors].sort((a, b) => quickLinkAnchorScore(b) - quickLinkAnchorScore(a));
}

function quickLinkAnchorScore(anchor: HTMLElement): number {
  const rect = anchor.getBoundingClientRect();
  let score = 0;
  if (anchor.getAttribute('data-automation-id') === 'QuickLinkMenuItem') score += 100;
  if (anchor.getAttribute('data-header-section') === 'quick-link-menu') score += 80;
  if (anchor.getAttribute('aria-label') === 'Create New') score += 40;
  if (isVisibleQuickLinkAnchor(anchor)) score += 25;
  score += Math.max(0, Math.min(20, rect.left / 100));
  return score;
}

function anchorColorThemeSwitcherToQuickLink(host: HTMLElement, quickLinkAnchor: HTMLElement): void {
  const ownerDocument = host.ownerDocument;
  const rect = quickLinkAnchor.getBoundingClientRect();
  const width = Math.max(24, Math.round(rect.width || SWITCHER_TRIGGER_WIDTH));
  const height = Math.max(24, Math.round(rect.height || SWITCHER_TRIGGER_HEIGHT));
  const left = Math.max(8, Math.round(rect.left - width - SWITCHER_ANCHOR_GAP));
  const top = Math.max(8, Math.round(rect.top));
  const trigger = host.shadowRoot?.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger');

  if (host.parentElement !== ownerDocument.body) {
    ownerDocument.body.append(host);
  }

  host.classList.add('nsp-color-theme-switcher-header', 'nsp-color-theme-switcher-anchored');
  host.classList.remove('nsp-color-theme-switcher-fallback');
  host.style.setProperty('--nsp-switcher-trigger-height', `${height}px`);
  host.style.setProperty('--nsp-switcher-trigger-width', `${width}px`);
  host.style.left = `${left}px`;
  host.style.top = `${top}px`;
  host.style.right = '';
  host.style.marginLeft = '';
  if (trigger) applyNativeHeaderButtonLook(trigger);
}

function placeColorThemeSwitcherHost(host: HTMLElement): void {
  const ownerDocument = host.ownerDocument;
  const ownerWindow = ownerDocument.defaultView;
  const quickLinkAnchor = findColorThemeSwitcherQuickLinkAnchor(ownerDocument);
  if (quickLinkAnchor && isVisibleQuickLinkAnchor(quickLinkAnchor)) {
    anchorColorThemeSwitcherToQuickLink(host, quickLinkAnchor);
    return;
  }

  const target = findColorThemeSwitcherHeaderTarget(ownerDocument);
  const container = target ?? ownerDocument.body ?? ownerDocument.documentElement;
  if (host.parentElement !== container) {
    container.append(host);
  }

  host.classList.toggle('nsp-color-theme-switcher-header', Boolean(target));
  host.classList.toggle('nsp-color-theme-switcher-fallback', !target);
  host.classList.remove('nsp-color-theme-switcher-anchored');
  host.style.removeProperty('--nsp-switcher-trigger-height');
  host.style.removeProperty('--nsp-switcher-trigger-width');
  host.style.left = '';
  host.style.top = '';
  host.style.right = '';
  if (target) {
    const display = ownerWindow?.getComputedStyle(target).display ?? '';
    host.style.marginLeft = display.includes('flex') || display.includes('grid') ? 'auto' : '';
  } else {
    host.style.marginLeft = '';
  }
}

function keepColorThemeMenuInViewport(host: HTMLElement): void {
  const ownerWindow = host.ownerDocument.defaultView;
  const menu = host.shadowRoot?.querySelector<HTMLElement>('.nsp-color-theme-switcher-menu');
  if (!ownerWindow || !menu || menu.hidden) return;

  const margin = 12;
  const availableWidth = Math.max(0, ownerWindow.innerWidth - margin * 2);
  const availableHeight = Math.max(0, ownerWindow.innerHeight - margin * 2);
  menu.style.boxSizing = 'border-box';
  menu.style.maxWidth = `${Math.min(520, availableWidth)}px`;
  menu.style.minWidth = `${Math.min(ownerWindow.innerWidth <= 680 ? 280 : 430, availableWidth)}px`;
  menu.style.maxHeight = `${availableHeight}px`;
  menu.style.overflowX = 'auto';
  menu.style.overflowY = 'auto';

  // Measure from the normal anchor position each time, including after resize.
  menu.style.left = '';
  menu.style.right = '';
  menu.style.top = '';
  const rect = menu.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const left = Math.min(Math.max(margin, rect.left), Math.max(margin, ownerWindow.innerWidth - rect.width - margin));
  const top = Math.min(Math.max(margin, rect.top), Math.max(margin, ownerWindow.innerHeight - rect.height - margin));
  menu.style.left = `${left - hostRect.left}px`;
  menu.style.right = 'auto';
  menu.style.top = `${top - hostRect.top}px`;
}

function getSwitcherThemeChoices(customThemes: readonly CustomColorTheme[]): ResolvedColorTheme[] {
  const builtIns = builtInColorThemes.map((theme) => resolveColorTheme(theme.id, customThemes));
  const custom = customThemes.map((theme) => resolveColorTheme(theme.id, customThemes));
  return [...builtIns, ...custom];
}

function getSwitcherThemeGroups(
  customThemes: readonly CustomColorTheme[],
  scheme: ColorThemeScheme,
): Array<{ label: string; themes: ResolvedColorTheme[] }> {
  const choices = getSwitcherThemeChoices(customThemes);
  const themes = choices.filter((theme) => theme.scheme === scheme);
  return [
    { label: scheme === 'light' ? 'Light palettes' : 'Dark palettes', themes },
  ].filter((group) => group.themes.length > 0);
}

function createSwitcherSwatch(ownerDocument: Document, theme: ResolvedColorTheme): HTMLSpanElement {
  const swatch = ownerDocument.createElement('span');
  swatch.className = 'nsp-color-theme-switcher-swatch';
  swatch.style.background = theme.tokens.accent;
  swatch.title = theme.name;
  return swatch;
}

function createSwitcherTriggerIcon(ownerDocument: Document, theme: ResolvedColorTheme): SVGSVGElement {
  const svg = ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('role', 'presentation');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const circle = ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '8');
  circle.setAttribute('fill', 'none');
  circle.setAttribute('stroke', 'currentColor');
  circle.setAttribute('stroke-width', '1.8');

  const swatch = ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
  swatch.setAttribute('d', 'M12 4a8 8 0 0 0 0 16z');
  swatch.setAttribute('fill', theme.tokens.accent);

  const spark = ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
  spark.setAttribute('d', 'M15.5 8.5h2m-1-1v2M7.5 14.5h2m-1-1v2');
  spark.setAttribute('fill', 'none');
  spark.setAttribute('stroke', 'currentColor');
  spark.setAttribute('stroke-linecap', 'round');
  spark.setAttribute('stroke-width', '1.5');

  svg.append(swatch, circle, spark);
  return svg;
}

function applyNativeHeaderButtonLook(trigger: HTMLButtonElement): void {
  const referenceButton = findColorThemeSwitcherQuickLinkAnchor(trigger.ownerDocument);
  if (referenceButton?.className) {
    trigger.className = `${referenceButton.className} nsp-color-theme-switcher-trigger`.trim();
  }

  trigger.setAttribute('role', 'button');
  trigger.setAttribute('data-type', referenceButton?.getAttribute('data-type') ?? 'pure');
  trigger.setAttribute('data-hierarchy', referenceButton?.getAttribute('data-hierarchy') ?? 'default');
  trigger.setAttribute('data-has-badge', 'false');
  trigger.setAttribute('data-has-icon', 'true');
  trigger.setAttribute('data-has-label', 'false');
  trigger.setAttribute('data-icon-position', referenceButton?.getAttribute('data-icon-position') ?? 'right');
  trigger.setAttribute('data-size', referenceButton?.getAttribute('data-size') ?? 'small');
  trigger.setAttribute('data-bloom', referenceButton?.getAttribute('data-bloom') ?? 'false');
  trigger.setAttribute('data-widget', referenceButton?.getAttribute('data-widget') ?? 'Button');
  trigger.setAttribute('data-status', 'none');
}

export function unmountColorThemeHeaderSwitcher(): void {
  for (const cleanup of colorThemeSwitcherCleanupCallbacks.splice(0)) {
    try {
      cleanup();
    } catch {
      // Cross-document or detached cleanup errors are safely ignored
    }
  }
  for (const ownerDocument of new Set([document, ...colorThemeSwitcherDocuments])) {
    try {
      for (const host of ownerDocument.querySelectorAll<HTMLElement>(
        `[${SWITCHER_ATTR}], [data-nsp-color-theme-switcher], [data-nsp-shadow-surface="color-theme"]`,
      )) {
        host.remove();
      }
    } catch {
      // Cross-origin or detached documents are safely ignored
    }
  }
  colorThemeSwitcherDocuments.clear();
}

export function mountColorThemeHeaderSwitcher(context?: FeatureContext, customThemes: readonly CustomColorTheme[] = []): boolean {
  unmountColorThemeHeaderSwitcher();
  if (!shouldMountThemeSwitcher(context)) return false;

  const ownerDocument = getColorThemeHostDocument(context);
  const ownerWindow = ownerDocument.defaultView;
  if (!ownerWindow) return false;
  colorThemeSwitcherDocuments.add(ownerDocument);
  const shadowSurface = createShadowSurface({
    document: ownerDocument,
    owner: 'color-theme',
    slot: 'header-switcher',
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.free,
    css: getColorThemeSwitcherCss(),
  });
  const host = shadowSurface.host;
  host.setAttribute(SWITCHER_ATTR, '1');
  host.setAttribute('data-nsp-color-theme-switcher-mounted', '1');
  colorThemeSwitcherCleanupCallbacks.push(() => shadowSurface.destroy());
  placeColorThemeSwitcherHost(host);

  let currentContext = getContextWithSetting(context, 'themePalette', getPaletteKey(context));
  currentContext = getContextWithSetting(currentContext, 'themeMode', getThemeMode(context));
  currentContext = getContextWithSetting(currentContext, 'summaryPlacement', getSummaryPlacement(context));
  currentContext = getContextWithSetting(currentContext, 'actionBarPlacement', getActionBarPlacement(context));
  let displayedTheme = resolveColorThemeForSettings(currentContext.settings, customThemes);
  let paletteBindings: Array<{ original: ResolvedColorTheme; theme: ResolvedColorTheme; button: HTMLButtonElement }> = [];
  let isOpen = false;
  let busy = false;
  let busyKey: ColorThemeSettingKey | null = null;
  let busyValue = '';
  let statusText = () => t('colorThemeSwitcherReady', 'Theme controls ready.');
  let statusTone: 'neutral' | 'success' | 'error' = 'neutral';
  let localeBindings: Array<() => void> = [];
  const bindLocale = (refresh: () => void) => { refresh(); localeBindings.push(refresh); };
  const bindText = (node: HTMLElement | Text, read: () => string) => bindLocale(() => {
    const text = read();
    if (node.textContent !== text) node.textContent = text;
  });
  const message = (key: string, fallback: string, params: Record<string, string>) =>
    t(key, fallback).replace(/\{(label|name)\}/g, (token, name: string) => params[name] ?? token);
  const settingLabel = (key: ColorThemeSettingKey, value: string, fallback: string): string => {
    // Palette names and stored setting values are authored contracts; only the
    // owned choice caption is translated, including when a status remains open.
    if (key === 'themePalette') return fallback;
    const prefix = key === 'themeMode' ? 'settingColorThemeMode'
      : key === 'summaryPlacement' ? 'settingColorThemeSummaryPlacement' : 'settingColorThemeActionBarPlacement';
    const suffix = value === 'dark' ? 'Dark' : value === 'light' ? 'Light'
      : value === 'static' ? 'Static' : value === 'floating' ? 'Floating' : '';
    return suffix ? t(`${prefix}${suffix}Label`, fallback) : fallback;
  };

  const persistSetting = async (key: ColorThemeSettingKey, value: string, label: string) => {
    if (busy) return;
    if (String(currentContext.settings?.[key] ?? '') === value) {
      statusText = () => message('colorThemeSwitcherAlreadySelected', '{label} is already selected.', { label: settingLabel(key, value, label) });
      statusTone = 'neutral';
      render();
      return;
    }

    busy = true;
    busyKey = key;
    busyValue = value;
    statusText = () => message('colorThemeSwitcherApplying', 'Applying {label}...', { label: settingLabel(key, value, label) });
    statusTone = 'neutral';
    render();

    try {
      const storage = await import('../../core/storage/feature-toggles');
      await storage.setFeatureSetting('color-theme', key, value);
      currentContext = getContextWithSetting(currentContext, key, value);
      applyColorTheme(currentContext, customThemes);
      statusText = () => message('colorThemeSwitcherApplied', 'Applied {label}.', { label: settingLabel(key, value, label) });
      statusTone = 'success';
    } catch {
      statusText = () => message('colorThemeSwitcherApplyFailed', 'Unable to apply {label}.', { label: settingLabel(key, value, label) });
      statusTone = 'error';
    } finally {
      busy = false;
      busyKey = null;
      busyValue = '';
      render();
    }
  };

  const persistMode = async (scheme: ColorThemeScheme, label: string) => {
    if (busy) return;
    const currentScheme = getActiveScheme(currentContext);
    if (currentScheme === scheme && getThemeMode(currentContext) === scheme) {
      statusText = () => message('colorThemeSwitcherAlreadySelected', '{label} is already selected.', { label: settingLabel('themeMode', scheme, label) });
      statusTone = 'neutral';
      render();
      return;
    }

    busy = true;
    busyKey = 'themeMode';
    busyValue = scheme;
    statusText = () => message('colorThemeSwitcherApplying', 'Applying {label}...', { label: settingLabel('themeMode', scheme, label) });
    statusTone = 'neutral';
    render();

    try {
      const storage = await import('../../core/storage/feature-toggles');
      const nextContext = getContextWithSetting(currentContext, 'themeMode', scheme);
      const nextTheme = resolveColorThemeForSettings(nextContext.settings, customThemes);
      await storage.setFeatureSetting('color-theme', 'themeMode', scheme);
      if (getPaletteKey(currentContext) !== nextTheme.id) {
        await storage.setFeatureSetting('color-theme', 'themePalette', nextTheme.id);
      }
      currentContext = getContextWithSetting(nextContext, 'themePalette', nextTheme.id);
      applyColorTheme(currentContext, customThemes);
      statusText = () => message('colorThemeSwitcherApplied', 'Applied {label}.', { label: settingLabel('themeMode', scheme, label) });
      statusTone = 'success';
    } catch {
      statusText = () => message('colorThemeSwitcherApplyFailed', 'Unable to apply {label}.', { label: settingLabel('themeMode', scheme, label) });
      statusTone = 'error';
    } finally {
      busy = false;
      busyKey = null;
      busyValue = '';
      render();
    }
  };

  const disableColorThemeFeature = async () => {
    if (busy) return;
    busy = true;
    busyKey = 'themeMode';
    busyValue = 'disabled';
    statusText = () => t('colorThemeSwitcherDisabling', 'Disabling Color Theme...');
    statusTone = 'neutral';
    render();

    try {
      const activation = await import('../../core/feature-activation-service');
      await activation.setFeatureEnabled('color-theme', false);
      cleanupColorTheme();
    } catch {
      busy = false;
      busyKey = null;
      busyValue = '';
      statusText = () => t('colorThemeSwitcherDisableFailed', 'Unable to disable Color Theme.');
      statusTone = 'error';
      render();
    }
  };

  const openThemeStudio = async () => {
    if (busy) return;
    busy = true;
    busyKey = 'themePalette';
    busyValue = 'studio';
    statusText = () => t('colorThemeSwitcherOpeningStudio', 'Opening Theme Studio...');
    statusTone = 'neutral';
    render();

    try {
      const { browser } = await import('wxt/browser');
      await browser.tabs.create({ url: browser.runtime.getURL('/options.html#modules') });
      statusText = () => t('colorThemeSwitcherOpenedStudio', 'Opened Theme Studio.');
      statusTone = 'success';
    } catch {
      statusText = () => t('colorThemeSwitcherOpenStudioFailed', 'Unable to open Theme Studio.');
      statusTone = 'error';
    } finally {
      busy = false;
      busyKey = null;
      busyValue = '';
      render();
    }
  };

  function appendFeatureControls(menu: HTMLElement): void {
    const section = ownerDocument.createElement('section');
    const title = ownerDocument.createElement('strong');
    title.className = 'nsp-color-theme-switcher-menu-title';
    bindText(title, () => t('colorThemeSwitcherFeatureHeading', 'Feature'));
    const row = ownerDocument.createElement('div');
    row.className = 'nsp-color-theme-switcher-feature-row';

    const toggle = ownerDocument.createElement('button');
    toggle.type = 'button';
    toggle.className = 'nsp-color-theme-switcher-feature';
    toggle.disabled = busy;
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', 'true');
    toggle.setAttribute('aria-busy', String(busy && busyValue === 'disabled'));
    const toggleRail = ownerDocument.createElement('span');
    toggleRail.className = 'nsp-color-theme-switcher-feature-rail';
    toggleRail.setAttribute('aria-hidden', 'true');
    const toggleThumb = ownerDocument.createElement('span');
    toggleThumb.className = 'nsp-color-theme-switcher-feature-thumb';
    toggleRail.append(toggleThumb);
    const toggleText = ownerDocument.createTextNode('');
    bindText(toggleText, () => t('colorThemeSwitcherEnabled', 'Color Theme enabled'));
    toggle.append(toggleRail, toggleText);
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void disableColorThemeFeature();
    });

    const studio = ownerDocument.createElement('button');
    studio.type = 'button';
    studio.className = 'nsp-color-theme-switcher-studio';
    studio.disabled = busy;
    studio.setAttribute('aria-busy', String(busy && busyValue === 'studio'));
    bindText(studio, () => t('colorThemeSwitcherCreateCustom', 'Create custom theme'));
    studio.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void openThemeStudio();
    });

    row.append(toggle, studio);
    section.append(title, row);
    menu.append(section);
  }

  function appendModeControls(menu: HTMLElement): void {
    const section = ownerDocument.createElement('section');
    const title = ownerDocument.createElement('strong');
    title.className = 'nsp-color-theme-switcher-menu-title';
    bindText(title, () => t('colorThemeSwitcherAppearanceHeading', 'Appearance'));
    const row = ownerDocument.createElement('div');
    row.className = 'nsp-color-theme-switcher-mode-row';
    row.setAttribute('role', 'group');
    bindLocale(() => row.setAttribute('aria-label', t('colorThemeSwitcherAppearanceGroup', 'Theme appearance')));

    const currentScheme = getActiveScheme(currentContext);
    for (const option of COLOR_THEME_SCHEME_OPTIONS) {
      const button = ownerDocument.createElement('button');
      button.type = 'button';
      button.className = 'nsp-color-theme-switcher-mode';
      button.dataset.nspThemeScheme = option.value;
      bindText(button, () => settingLabel('themeMode', option.value, option.label));
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(option.value === currentScheme));
      button.setAttribute('aria-busy', String(busy && busyKey === 'themeMode' && busyValue === option.value));
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        void persistMode(option.value, option.label);
      });
      row.append(button);
    }

    section.append(title, row);
    menu.append(section);
  }

  function appendSummaryControls(menu: HTMLElement): void {
    const section = ownerDocument.createElement('section');
    const title = ownerDocument.createElement('strong');
    title.className = 'nsp-color-theme-switcher-menu-title';
    bindText(title, () => t('colorThemeSwitcherSummaryHeading', 'Summary'));
    const row = ownerDocument.createElement('div');
    row.className = 'nsp-color-theme-switcher-summary-row';
    row.setAttribute('role', 'group');
    bindLocale(() => row.setAttribute('aria-label', t('colorThemeSwitcherSummaryGroup', 'Summary placement')));

    const currentPlacement = getSummaryPlacement(currentContext);
    for (const option of COLOR_THEME_SUMMARY_PLACEMENT_OPTIONS) {
      const button = ownerDocument.createElement('button');
      button.type = 'button';
      button.className = 'nsp-color-theme-switcher-summary';
      bindText(button, () => settingLabel('summaryPlacement', option.value, option.label));
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(option.value === currentPlacement));
      button.setAttribute('aria-busy', String(busy && busyKey === 'summaryPlacement' && busyValue === option.value));
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        void persistSetting('summaryPlacement', option.value, option.label);
      });
      row.append(button);
    }

    section.append(title, row);
    menu.append(section);
  }

  function appendActionBarControls(menu: HTMLElement): void {
    const section = ownerDocument.createElement('section');
    const title = ownerDocument.createElement('strong');
    title.className = 'nsp-color-theme-switcher-menu-title';
    bindText(title, () => t('colorThemeSwitcherButtonsHeading', 'Buttons'));
    const row = ownerDocument.createElement('div');
    row.className = 'nsp-color-theme-switcher-action-row';
    row.setAttribute('role', 'group');
    bindLocale(() => row.setAttribute('aria-label', t('colorThemeSwitcherButtonsGroup', 'Bottom button bar placement')));

    const currentPlacement = getActionBarPlacement(currentContext);
    for (const option of COLOR_THEME_ACTION_BAR_PLACEMENT_OPTIONS) {
      const button = ownerDocument.createElement('button');
      button.type = 'button';
      button.className = 'nsp-color-theme-switcher-action';
      bindText(button, () => settingLabel('actionBarPlacement', option.value, option.label));
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(option.value === currentPlacement));
      button.setAttribute('aria-busy', String(busy && busyKey === 'actionBarPlacement' && busyValue === option.value));
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        void persistSetting('actionBarPlacement', option.value, option.label);
      });
      row.append(button);
    }

    section.append(title, row);
    menu.append(section);
  }

  function appendPaletteControls(menu: HTMLElement): void {
    const section = ownerDocument.createElement('section');
    const title = ownerDocument.createElement('strong');
    title.className = 'nsp-color-theme-switcher-menu-title';
    bindText(title, () => t('colorThemeSwitcherPaletteHeading', 'Palette'));
    const groups = ownerDocument.createElement('div');
    groups.className = 'nsp-color-theme-switcher-palette-groups';

    const currentScheme = getActiveScheme(currentContext);
    const currentPalette = resolveColorThemeForSettings(currentContext.settings, customThemes).id;
    for (const group of getSwitcherThemeGroups(customThemes, currentScheme)) {
      const groupElement = ownerDocument.createElement('div');
      groupElement.className = 'nsp-color-theme-switcher-palette-group';

      const groupTitle = ownerDocument.createElement('span');
      groupTitle.className = 'nsp-color-theme-switcher-palette-group-title';
      const readGroupLabel = () => getActiveScheme(currentContext) === 'light'
        ? t('colorThemeSwitcherLightPalettes', 'Light palettes') : t('colorThemeSwitcherDarkPalettes', 'Dark palettes');
      bindText(groupTitle, readGroupLabel);

      const list = ownerDocument.createElement('div');
      list.className = 'nsp-color-theme-switcher-palette-list';
      list.setAttribute('role', 'group');
      bindLocale(() => list.setAttribute('aria-label', readGroupLabel()));

      for (const theme of group.themes) {
        const button = ownerDocument.createElement('button');
        button.type = 'button';
        button.className = 'nsp-color-theme-switcher-palette';
        button.disabled = busy;
        button.setAttribute('aria-pressed', String(theme.id === currentPalette));
        button.setAttribute('aria-busy', String(busy && busyKey === 'themePalette' && busyValue === theme.id));
        const binding = { original: theme, theme, button };
        paletteBindings.push(binding);
        const name = ownerDocument.createTextNode('');
        bindText(name, () => binding.theme.name + (binding.theme.builtIn ? '' : t('colorThemeSwitcherCustomSuffix', ' (custom)')));
        button.append(createSwitcherSwatch(ownerDocument, theme), name);
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          void persistSetting('themePalette', binding.theme.id, binding.theme.name);
        });
        list.append(button);
      }

      groupElement.append(groupTitle, list);
      groups.append(groupElement);
    }

    section.append(title, groups);
    menu.append(section);
  }

  function render(): void {
    localeBindings = [];
    displayedTheme = resolveColorThemeForSettings(currentContext.settings, customThemes);
    paletteBindings = [];
    const shadowStyle = shadowSurface.root.querySelector('style');
    shadowSurface.root.replaceChildren();
    if (shadowStyle) shadowSurface.root.append(shadowStyle);

    const trigger = ownerDocument.createElement('button');
    trigger.type = 'button';
    trigger.className = 'nsp-color-theme-switcher-trigger';
    applyNativeHeaderButtonLook(trigger);
    trigger.disabled = busy;
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', String(isOpen));
    trigger.setAttribute('aria-busy', String(busy));
    bindLocale(() => {
      const label = busy ? t('colorThemeSwitcherApplyingTheme', 'Applying color theme')
        : message('colorThemeSwitcherTriggerTheme', 'Color theme: {name}', { name: displayedTheme.name });
      trigger.setAttribute('aria-label', label);
      trigger.title = label;
    });
    trigger.append(createSwitcherTriggerIcon(ownerDocument, displayedTheme));

    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setOpen(!isOpen);
    });

    const menu = ownerDocument.createElement('div');
    menu.className = 'nsp-color-theme-switcher-menu';
    menu.hidden = !isOpen;
    menu.setAttribute('role', 'menu');
    menu.addEventListener('click', (event) => event.stopPropagation());
    appendFeatureControls(menu);
    appendModeControls(menu);
    appendSummaryControls(menu);
    appendActionBarControls(menu);
    appendPaletteControls(menu);

    const status = ownerDocument.createElement('p');
    status.className = 'nsp-color-theme-switcher-status';
    status.setAttribute('aria-live', 'polite');
    status.dataset.tone = statusTone;
    bindText(status, () => statusText());
    menu.append(status);

    shadowSurface.root.append(trigger, menu);
    keepColorThemeMenuInViewport(host);
  }


  const refreshSystemPresentation = () => {
    if (context?.scope?.signal.aborted || !host.isConnected) return;
    displayedTheme = resolveColorThemeForSettings(currentContext.settings, customThemes);
    for (const binding of paletteBindings) {
      binding.theme = resolveColorThemeForSettings({ themeMode: displayedTheme.scheme, themePalette: binding.original.id }, customThemes);
      binding.button.setAttribute('aria-pressed', String(binding.theme.id === displayedTheme.id));
      const swatch = binding.button.querySelector<HTMLElement>('.nsp-color-theme-switcher-swatch');
      if (swatch) { swatch.style.background = binding.theme.tokens.accent; swatch.title = binding.theme.name; }
    }
    const trigger = shadowSurface.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger');
    trigger?.querySelector('svg > path')?.setAttribute('fill', displayedTheme.tokens.accent);
    for (const button of shadowSurface.root.querySelectorAll<HTMLElement>('.nsp-color-theme-switcher-mode')) {
      button.setAttribute('aria-pressed', String(button.dataset.nspThemeScheme === displayedTheme.scheme));
    }
    localeBindings.forEach(refresh => refresh());
    keepColorThemeMenuInViewport(host);
  };
  colorThemeSystemPresentations.add(refreshSystemPresentation);
  colorThemeSwitcherCleanupCallbacks.push(() => colorThemeSystemPresentations.delete(refreshSystemPresentation));

  const onPointerDown = (event: PointerEvent) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (!isOpen || path.includes(host) || host.contains(event.target as Node | null)) return;
    setOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isOpen) return;
    event.stopPropagation();
    setOpen(false);
  };
  let placementRefreshTimer: number | undefined;
  let placementObserverActive = false;
  const updatePlacement = () => {
    placeColorThemeSwitcherHost(host);
    keepColorThemeMenuInViewport(host);
  };
  const schedulePlacementUpdate = () => {
    if (placementRefreshTimer !== undefined) return;
    placementRefreshTimer = ownerWindow.setTimeout(() => {
      placementRefreshTimer = undefined;
      updatePlacement();
    }, 80);
  };
  const placementObserver = new ownerWindow.MutationObserver(schedulePlacementUpdate);
  const startPlacementObserver = () => {
    if (placementObserverActive) return;
    placementObserverActive = true;
    placementObserver.observe(ownerDocument.documentElement, { childList: true, subtree: true });
    updatePlacement();
  };
  const stopPlacementObserver = () => {
    if (!placementObserverActive) return;
    placementObserver.disconnect();
    placementObserverActive = false;
    if (placementRefreshTimer !== undefined) {
      ownerWindow.clearTimeout(placementRefreshTimer);
      placementRefreshTimer = undefined;
    }
  };
  const setOpen = (nextOpen: boolean) => {
    isOpen = nextOpen;
    if (isOpen) startPlacementObserver();
    else stopPlacementObserver();
    render();
  };

  ownerDocument.addEventListener('pointerdown', onPointerDown, true);
  ownerDocument.addEventListener('keydown', onKeyDown, true);
  ownerWindow.addEventListener('resize', updatePlacement);
  ownerWindow.addEventListener('scroll', updatePlacement, true);
  colorThemeSwitcherCleanupCallbacks.push(() => ownerDocument.removeEventListener('pointerdown', onPointerDown, true));
  colorThemeSwitcherCleanupCallbacks.push(() => ownerDocument.removeEventListener('keydown', onKeyDown, true));
  colorThemeSwitcherCleanupCallbacks.push(() => ownerWindow.removeEventListener('resize', updatePlacement));
  colorThemeSwitcherCleanupCallbacks.push(() => ownerWindow.removeEventListener('scroll', updatePlacement, true));
  colorThemeSwitcherCleanupCallbacks.push(() => {
    stopPlacementObserver();
  });
  colorThemeSwitcherCleanupCallbacks.push(() => host.remove());
  colorThemeSwitcherCleanupCallbacks.push(subscribeToLocale(() => {
    if (context?.scope?.signal.aborted || !host.isConnected) return;
    // Locale is presentation-only: preserve every control, focus and busy flag.
    localeBindings.forEach(refresh => refresh());
    keepColorThemeMenuInViewport(host);
  }));

  render();
  return true;
}

export function getColorThemeStyleText(
  theme: ResolvedColorTheme | string | ThemePaletteKey = 'graphite',
  customThemes: readonly CustomColorTheme[] = [],
  context?: FeatureContext,
): string {
  const resolvedTheme = typeof theme === 'string' ? resolveColorTheme(theme, customThemes) : theme;
  const isLightScheme = resolvedTheme.scheme === 'light';
  const printIconFilter = isLightScheme
    ? 'brightness(0) saturate(100%) invert(16%) sepia(11%) saturate(736%) hue-rotate(156deg) brightness(92%) contrast(91%)'
    : 'brightness(0) invert(86%)';
  const imageIconFilter = isLightScheme
    ? 'brightness(0) saturate(100%) invert(17%) sepia(12%) saturate(599%) hue-rotate(156deg) brightness(91%) contrast(91%)'
    : 'brightness(0) saturate(100%) invert(88%) sepia(10%) saturate(523%) hue-rotate(163deg) brightness(99%) contrast(91%)';
  const headerSvgFilter = isLightScheme
    ? 'brightness(0) saturate(100%) invert(17%) sepia(12%) saturate(599%) hue-rotate(156deg) brightness(91%) contrast(91%) drop-shadow(0 0 8px rgba(44, 57, 67, .08))'
    : 'brightness(0) saturate(100%) invert(82%) sepia(8%) saturate(349%) hue-rotate(165deg) brightness(94%) contrast(90%) drop-shadow(0 0 8px rgba(142, 167, 175, .10))';
  const logoSvgFilter = isLightScheme
    ? 'brightness(0) saturate(100%) invert(18%) sepia(10%) saturate(614%) hue-rotate(156deg) brightness(90%) contrast(92%) drop-shadow(0 0 8px rgba(44, 57, 67, .06))'
    : 'brightness(0) saturate(100%) invert(88%) sepia(5%) saturate(260%) hue-rotate(169deg) brightness(96%) contrast(92%) drop-shadow(0 0 8px rgba(142, 167, 175, .08))';
  const buttonShadow = isLightScheme
    ? 'none'
    : 'none';
  const buttonHoverShadow = isLightScheme
    ? '0 1px 4px rgba(44, 57, 67, .12)'
    : '0 1px 5px rgba(0, 0, 0, .24)';
  const primaryButtonShadow = isLightScheme
    ? '0 3px 0 color-mix(in srgb, var(--nsp-theme-link) 56%, #000), 0 7px 14px rgba(44, 57, 67, .16), inset 0 1px 0 rgba(255, 255, 255, .50)'
    : '0 3px 0 color-mix(in srgb, var(--nsp-theme-link) 48%, #000), 0 8px 16px rgba(0, 0, 0, .34), inset 0 1px 0 rgba(255, 255, 255, .14)';
  const primaryButtonBackground = isLightScheme ? 'var(--nsp-theme-link)' : 'var(--nsp-theme-link)';
  const primaryButtonHoverBackground = isLightScheme ? 'var(--nsp-theme-link-hover)' : 'var(--nsp-theme-link-hover)';
  const primaryButtonText = isLightScheme ? '#ffffff' : 'var(--nsp-theme-bg)';
  const summaryFloatingCss =
    getSummaryPlacement(context) === 'floating'
      ? `
    html.${ACTIVE_CLASS} .uir-summarybox-wrapper {
      position: sticky !important;
      top: 84px !important;
      z-index: 22 !important;
    }

    html.${ACTIVE_CLASS} .uir-summarybox {
      backdrop-filter: blur(8px) !important;
    }
`
      : '';
  const actionBarFloatingCss =
    getActionBarPlacement(context) === 'floating'
      ? `
    html.${ACTIVE_CLASS} #body {
      padding-bottom: 72px !important;
    }

    html.${ACTIVE_CLASS} .uir-buttons-bottom.uir-secondary-buttons {
      align-items: center !important;
      backdrop-filter: blur(10px) !important;
      background: color-mix(in srgb, var(--nsp-theme-bg) 94%, transparent) !important;
      border-top: 1px solid var(--nsp-theme-border) !important;
      bottom: 0 !important;
      box-shadow: 0 -14px 32px rgba(0, 0, 0, .18) !important;
      left: 0 !important;
      min-height: 58px !important;
      padding: 10px 24px 14px !important;
      position: fixed !important;
      right: 0 !important;
      z-index: ${Z_INDEX.sticky} !important;
    }

    html.${ACTIVE_CLASS} .uir-buttons-bottom.uir-secondary-buttons > table,
    html.${ACTIVE_CLASS} .uir-buttons-bottom.uir-secondary-buttons tr,
    html.${ACTIVE_CLASS} .uir-buttons-bottom.uir-secondary-buttons td {
      background: transparent !important;
    }
`
      : '';

  return `
    html.${ACTIVE_CLASS}[${COLOR_THEME_DOCUMENT_ATTRIBUTE}] {
${documentThemeTokenBlock(resolvedTheme.tokens)}
      /* The document token host has no NetSuite inline competitor. */
      background: var(--nsp-theme-page-bg);
      color-scheme: ${resolvedTheme.scheme};
      scrollbar-color: var(--nsp-theme-control-border) var(--nsp-theme-page-bg);
    }

    html.${ACTIVE_CLASS},
    html.${ACTIVE_CLASS} body,
    html.${ACTIVE_CLASS} #body,
    html.${ACTIVE_CLASS} #body.ns-child-component,
    html.${ACTIVE_CLASS} #div__body,
    html.${ACTIVE_CLASS} #div__footer,
    html.${ACTIVE_CLASS} #pagecontainer,
    html.${ACTIVE_CLASS} #main_form,
    html.${ACTIVE_CLASS} .uir-page,
    html.${ACTIVE_CLASS} .uir-page-body,
    html.${ACTIVE_CLASS} .ns-portlet-wrapper {
      background: var(--nsp-theme-page-bg) !important;
      color: var(--nsp-theme-page-fg) !important;
    }

    html.${ACTIVE_CLASS} #body.ns-child-component,
    html.${ACTIVE_CLASS} #ns-dashboard-portlets-container,
    html.${ACTIVE_CLASS} .ns-dashboard-refresh__body,
    html.${ACTIVE_CLASS} .ns-dashboard-refresh__layout {
      background-color: var(--nsp-theme-page-bg) !important;
      color: var(--nsp-theme-page-fg) !important;
    }

    html.${ACTIVE_CLASS} a,
    html.${ACTIVE_CLASS} a:visited,
    html.${ACTIVE_CLASS} .uir-list-link,
    html.${ACTIVE_CLASS} .dottedlink {
      color: var(--nsp-theme-link) !important;
    }

    html.${ACTIVE_CLASS} a:hover,
    html.${ACTIVE_CLASS} .dottedlink:hover {
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} .ns-link-button,
    html.${ACTIVE_CLASS} .ns-dashboard-action,
    html.${ACTIVE_CLASS} .ns-dashboard-action[role="button"],
    html.${ACTIVE_CLASS} .uir-no-link {
      color: var(--nsp-theme-link) !important;
    }

    html.${ACTIVE_CLASS} .ns-link-button:hover,
    html.${ACTIVE_CLASS} .ns-dashboard-action:hover {
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} #ns-header,
    html.${ACTIVE_CLASS} #div__header,
    html.${ACTIVE_CLASS} #ns_navigation,
    html.${ACTIVE_CLASS} #ns-header-menu-main,
    html.${ACTIVE_CLASS} .ns-header,
    html.${ACTIVE_CLASS} .ns-navbar,
    html.${ACTIVE_CLASS} .ns-menu,
    html.${ACTIVE_CLASS} .ns-menuitem,
    html.${ACTIVE_CLASS} .ns-menuitem > a,
    html.${ACTIVE_CLASS} .ns-menuitem-selected > a {
      background: var(--nsp-theme-surface) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #ns-header,
    html.${ACTIVE_CLASS} #div__header {
      box-shadow: 0 1px 0 rgba(255, 255, 255, .025), 0 16px 32px rgba(0, 0, 0, .14) !important;
    }

    html.${ACTIVE_CLASS} #div__header a,
    html.${ACTIVE_CLASS} #div__header button,
    html.${ACTIVE_CLASS} #div__header [role="button"],
    html.${ACTIVE_CLASS} #div__header [role="menuitem"] {
      color: var(--nsp-theme-text) !important;
      text-shadow: 0 0 10px rgba(149, 174, 183, .18) !important;
    }

    html.${ACTIVE_CLASS} #div__header > div,
    html.${ACTIVE_CLASS} #div__header [id^="uif"],
    html.${ACTIVE_CLASS} #div__header [class^="uif"],
    html.${ACTIVE_CLASS} #div__header [class*=" uif"] {
      background-color: transparent !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #div__header input:not([type="image"]),
    html.${ACTIVE_CLASS} #div__header [role="searchbox"],
    html.${ACTIVE_CLASS} #div__header [contenteditable="true"] {
      background: var(--nsp-theme-field) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .025), 0 0 18px rgba(149, 174, 183, .06) !important;
    }

    html.${ACTIVE_CLASS} #div__header a:hover,
    html.${ACTIVE_CLASS} #div__header button:hover,
    html.${ACTIVE_CLASS} #div__header [role="button"]:hover,
    html.${ACTIVE_CLASS} #div__header [aria-expanded="true"] {
      background: rgba(149, 174, 183, .10) !important;
      box-shadow: inset 0 -2px 0 rgba(199, 169, 95, .55), 0 0 18px rgba(149, 174, 183, .10) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .ns-menuitem:hover,
    html.${ACTIVE_CLASS} .ns-menuitem > a:hover,
    html.${ACTIVE_CLASS} .ns-menuitem-selected > a,
    html.${ACTIVE_CLASS} .ns-menuitem-selected {
      background: var(--nsp-theme-surface-2) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel,
    html.${ACTIVE_CLASS} .ns-portlet,
    html.${ACTIVE_CLASS} .ns-portlet-body,
    html.${ACTIVE_CLASS} .portlet,
    html.${ACTIVE_CLASS} .portletbody,
    html.${ACTIVE_CLASS} .portletBody,
    html.${ACTIVE_CLASS} .uir-portlet,
    html.${ACTIVE_CLASS} .uir-portlet-content,
    html.${ACTIVE_CLASS} [id*="portlet"],
    html.${ACTIVE_CLASS} [class*="portlet"] {
      background: var(--nsp-theme-surface) !important;
      border-color: rgba(255, 255, 255, .045) !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: 0 8px 24px rgba(0, 0, 0, .10), 0 0 20px rgba(142, 167, 175, .035), inset 0 1px 0 rgba(255, 255, 255, .018) !important;
    }

    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel *,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel ul,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel li,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel .ns-dashboard-panel,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel .ns-dashboard-link,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel .ns-dashboard-link a {
      background-color: transparent !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel .ns-dashboard-panel,
    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel li {
      background: var(--nsp-theme-bg-elevated) !important;
    }

    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel a,
    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel a,
    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel .ns-dashboard-action {
      color: var(--nsp-theme-link) !important;
    }

    html.${ACTIVE_CLASS} #ns-dashboard-navigation-panel a:hover,
    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel a:hover,
    html.${ACTIVE_CLASS} #ns-dashboard-heading-panel .ns-dashboard-action:hover {
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} .ns-portlet-title,
    html.${ACTIVE_CLASS} .portletheader,
    html.${ACTIVE_CLASS} .portletHeader,
    html.${ACTIVE_CLASS} .uir-portlet-title,
    html.${ACTIVE_CLASS} .uir-portlet-header,
    html.${ACTIVE_CLASS} .dashboard-portlet-header {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: inset 0 -1px 0 rgba(199, 169, 95, .12) !important;
    }

    html.${ACTIVE_CLASS} .ns-message-component,
    html.${ACTIVE_CLASS} .ns-content-manager,
    html.${ACTIVE_CLASS} .ns-content-panel,
    html.${ACTIVE_CLASS} .ns-dashboard-content-manager,
    html.${ACTIVE_CLASS} .nrp-header-wrapper,
    html.${ACTIVE_CLASS} .nrp-body-wrapper,
    html.${ACTIVE_CLASS} .nrp-content-wrapper,
    html.${ACTIVE_CLASS} [class^="nrp-"],
    html.${ACTIVE_CLASS} [class*=" nrp-"],
    html.${ACTIVE_CLASS} .ns-tasklink-controls,
    html.${ACTIVE_CLASS} .ns-tasklink-container,
    html.${ACTIVE_CLASS} .ns-tasklink-section,
    html.${ACTIVE_CLASS} .ns-tasklink-panel,
    html.${ACTIVE_CLASS} [class*="center-tab" i],
    html.${ACTIVE_CLASS} [class*="tasklink" i][class*="control" i],
    html.${ACTIVE_CLASS} [class*="tasklink" i][class*="container" i],
    html.${ACTIVE_CLASS} [class*="tasklink" i][class*="section" i],
    html.${ACTIVE_CLASS} [class*="tasklink" i][class*="panel" i] {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} [class^="nrp-"] div,
    html.${ACTIVE_CLASS} [class*=" nrp-"] div,
    html.${ACTIVE_CLASS} [class^="nrp-"] span,
    html.${ACTIVE_CLASS} [class*=" nrp-"] span {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .ns-tasklink-controls table,
    html.${ACTIVE_CLASS} .ns-tasklink-controls tbody,
    html.${ACTIVE_CLASS} .ns-tasklink-controls tr,
    html.${ACTIVE_CLASS} .ns-tasklink-controls td,
    html.${ACTIVE_CLASS} .ns-tasklink-controls ul,
    html.${ACTIVE_CLASS} .ns-tasklink-controls li,
    html.${ACTIVE_CLASS} .ns-tasklink-controls div,
    html.${ACTIVE_CLASS} .ns-tasklink-controls span,
    html.${ACTIVE_CLASS} .ns-tasklink-container table,
    html.${ACTIVE_CLASS} .ns-tasklink-container tbody,
    html.${ACTIVE_CLASS} .ns-tasklink-container tr,
    html.${ACTIVE_CLASS} .ns-tasklink-container td,
    html.${ACTIVE_CLASS} .ns-tasklink-container ul,
    html.${ACTIVE_CLASS} .ns-tasklink-container li,
    html.${ACTIVE_CLASS} .ns-tasklink-container div,
    html.${ACTIVE_CLASS} .ns-tasklink-container span {
      background-color: transparent !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .ns-tasklink-controls a,
    html.${ACTIVE_CLASS} .ns-tasklink-container a,
    html.${ACTIVE_CLASS} [class*="center-tab" i] a {
      color: var(--nsp-theme-link) !important;
    }

    html.${ACTIVE_CLASS} .ns-tasklink-controls a:hover,
    html.${ACTIVE_CLASS} .ns-tasklink-container a:hover,
    html.${ACTIVE_CLASS} [class*="center-tab" i] a:hover {
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} td.portlettext,
    html.${ACTIVE_CLASS} td.portlettextctr,
    html.${ACTIVE_CLASS} td.portlettextrt,
    html.${ACTIVE_CLASS} td.xxportlettext,
    html.${ACTIVE_CLASS} .portlettext,
    html.${ACTIVE_CLASS} .portlettextctr,
    html.${ACTIVE_CLASS} .portlettextrt,
    html.${ACTIVE_CLASS} .xxportlettext {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} [class*="listheadertd"],
    html.${ACTIVE_CLASS} [id^="div__lab"] {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #dashboard-tile-panel,
    html.${ACTIVE_CLASS} #dashboard-tile-panel tbody,
    html.${ACTIVE_CLASS} #dashboard-tile-panel tr,
    html.${ACTIVE_CLASS} #dashboard-tile-panel td {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile,
    html.${ACTIVE_CLASS} #dashboard-tile-panel td.dt-tile,
    html.${ACTIVE_CLASS} #dashboard-tile-panel [class*="dt-tile"] {
      background-color: var(--nsp-theme-surface-2) !important;
      background-image: linear-gradient(135deg, rgba(142, 167, 175, .13), rgba(29, 34, 40, .96) 44%, rgba(20, 23, 26, .98)) !important;
      border-color: rgba(255, 255, 255, .055) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .035), 0 0 16px rgba(142, 167, 175, .055) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile *,
    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile-kpi,
    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile-kpi-val,
    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile-title,
    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile-label {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
      text-shadow: 0 0 10px rgba(142, 167, 175, .14) !important;
    }

    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile-icon,
    html.${ACTIVE_CLASS} #dashboard-tile-panel img.dt-tile-icon,
    html.${ACTIVE_CLASS} #dashboard-tile-panel .dt-tile img {
      filter: brightness(.92) saturate(.82) contrast(.92) !important;
      opacity: .9 !important;
    }

    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable .uir-list-headerrow > td,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable td[id^="div__lab"],
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable td[class*="listheadertd"] {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody .uir-list-row-odd > td,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody .uir-list-row-even > td,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody .uir-list-row-tr > td,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody td.portlettext,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody td.portlettextctr,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody td.portlettextrt,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody td.xxportlettext,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody td.uir-list-row-cell {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody .uir-list-row-even > td,
    html.${ACTIVE_CLASS} .ns-portlet-content[data-portlet-class="SearchResultPortlet"] .ns-search-result-container .listtable tbody .uir-list-row-tr:nth-child(even) > td {
      background: var(--nsp-theme-row-alt) !important;
    }

    html.${ACTIVE_CLASS} .uir-list-legend-row span[style],
    html.${ACTIVE_CLASS} .uir-list-legend-row span[style*="#FFFFFF" i],
    html.${ACTIVE_CLASS} .uir-list-legend-row span[style*="background-color" i] {
      background: var(--nsp-theme-row-hover) !important;
      background-image: none !important;
      border: 1px solid var(--nsp-theme-border) !important;
      border-radius: 2px !important;
      color: var(--nsp-theme-text) !important;
      padding: 0 3px !important;
    }

    html.${ACTIVE_CLASS} #OJET_INLINEHTML_ARAP_PROECTDASHBOARD_CONTENT,
    html.${ACTIVE_CLASS} #custpage_seql_dashboard_fs,
    html.${ACTIVE_CLASS} #custpage_seql_dashboard_val,
    html.${ACTIVE_CLASS} .oj-flex,
    html.${ACTIVE_CLASS} .oj-flex-item {
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.myPanel,
    html.${ACTIVE_CLASS} .oj-flex-item.oj-panel.myPanel,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt3.myPanel,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt4.myPanel,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-green.myPanel,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-blue.myPanel {
      background-color: var(--nsp-theme-surface-2) !important;
      background-image: linear-gradient(135deg, rgba(142, 167, 175, .10), rgba(29, 34, 40, .97) 44%, rgba(20, 23, 26, .98)) !important;
      border-color: rgba(255, 255, 255, .055) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .03), 0 0 16px rgba(142, 167, 175, .04) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt4.myPanel {
      background-image: linear-gradient(135deg, rgba(104, 46, 48, .24), rgba(29, 34, 40, .97) 44%, rgba(20, 23, 26, .98)) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-green.myPanel {
      background-image: linear-gradient(135deg, rgba(82, 119, 76, .22), rgba(29, 34, 40, .97) 44%, rgba(20, 23, 26, .98)) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-blue.myPanel {
      background-image: linear-gradient(135deg, rgba(72, 96, 122, .24), rgba(29, 34, 40, .97) 44%, rgba(20, 23, 26, .98)) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt3.myPanel {
      background-image: linear-gradient(135deg, rgba(111, 91, 42, .22), rgba(29, 34, 40, .97) 44%, rgba(20, 23, 26, .98)) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.myPanel *,
    html.${ACTIVE_CLASS} .oj-flex-item.oj-panel.myPanel *,
    html.${ACTIVE_CLASS} #OJET_INLINEHTML_ARAP_PROECTDASHBOARD_CONTENT .oj-panel * {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt4.myPanel .kpiValue,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt4.myPanel [class*="amount" i] {
      color: var(--nsp-theme-danger-text) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-green.myPanel .kpiValue,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-green.myPanel [class*="amount" i] {
      color: #a8c993 !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-blue.myPanel .kpiValue,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-custom-alt-blue.myPanel [class*="amount" i] {
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt3.myPanel .kpiValue,
    html.${ACTIVE_CLASS} .oj-panel.oj-panel-alt3.myPanel [class*="amount" i] {
      color: var(--nsp-theme-warning-text) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-background,
    html.${ACTIVE_CLASS} .highcharts-plot-background,
    html.${ACTIVE_CLASS} .highcharts-pane,
    html.${ACTIVE_CLASS} .highcharts-scrollbar-track {
      fill: var(--nsp-theme-surface) !important;
      stroke: var(--nsp-theme-border) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-container,
    html.${ACTIVE_CLASS} .highcharts-container text,
    html.${ACTIVE_CLASS} .highcharts-title,
    html.${ACTIVE_CLASS} .highcharts-subtitle,
    html.${ACTIVE_CLASS} .highcharts-axis-labels text,
    html.${ACTIVE_CLASS} .highcharts-axis-title,
    html.${ACTIVE_CLASS} .highcharts-legend-item text,
    html.${ACTIVE_CLASS} .highcharts-data-label text,
    html.${ACTIVE_CLASS} .highcharts-credits {
      color: var(--nsp-theme-text) !important;
      fill: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-label text,
    html.${ACTIVE_CLASS} .highcharts-tooltip text {
      color: var(--nsp-theme-text) !important;
      fill: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-grid-line,
    html.${ACTIVE_CLASS} .highcharts-minor-grid-line {
      stroke: var(--nsp-theme-border) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-axis-line,
    html.${ACTIVE_CLASS} .highcharts-tick,
    html.${ACTIVE_CLASS} .highcharts-scrollbar-button,
    html.${ACTIVE_CLASS} .highcharts-scrollbar-arrow {
      stroke: var(--nsp-theme-border-strong) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-tooltip-box,
    html.${ACTIVE_CLASS} .highcharts-label-box {
      fill: var(--nsp-theme-surface-2) !important;
      stroke: var(--nsp-theme-border-strong) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-root > rect[fill="#ffffff" i],
    html.${ACTIVE_CLASS} .highcharts-root > rect[fill="#fcfcff" i],
    html.${ACTIVE_CLASS} .highcharts-root rect[fill="#ffffff" i],
    html.${ACTIVE_CLASS} .highcharts-root rect[fill="#fcfcff" i] {
      fill: var(--nsp-theme-surface) !important;
      stroke: var(--nsp-theme-border) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-root path[fill="#e4eaf2" i],
    html.${ACTIVE_CLASS} .highcharts-root path[fill="#edf1f5" i],
    html.${ACTIVE_CLASS} .highcharts-root path[fill="#f5f7fa" i],
    html.${ACTIVE_CLASS} .highcharts-root path[stroke="#e4eaf2" i],
    html.${ACTIVE_CLASS} .highcharts-root path[stroke="#edf1f5" i],
    html.${ACTIVE_CLASS} .highcharts-root path[stroke="#f5f7fa" i] {
      fill: rgba(78, 89, 101, .58) !important;
      stroke: rgba(78, 89, 101, .7) !important;
    }

    html.${ACTIVE_CLASS} .highcharts-root [fill="#ffffff" i],
    html.${ACTIVE_CLASS} .highcharts-root [fill="#fff" i],
    html.${ACTIVE_CLASS} .highcharts-root [fill="#fcfcff" i],
    html.${ACTIVE_CLASS} .highcharts-root [fill="white" i] {
      fill: var(--nsp-theme-surface) !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header,
    html.${ACTIVE_CLASS} .uir-form-header > table,
    html.${ACTIVE_CLASS} .uir-form-header > div,
    html.${ACTIVE_CLASS} .uir-form-header .uir-page-title,
    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu,
    html.${ACTIVE_CLASS} .uir-form-header .uir-additional-links,
    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu-additional {
      background: transparent !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-page-title-record,
    html.${ACTIVE_CLASS} .uir-page-title-secondline,
    html.${ACTIVE_CLASS} .uir-page-title-secondline-record {
      background: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header,
    html.${ACTIVE_CLASS} .uir-form-header .uir-page-title {
      overflow: visible !important;
      position: relative !important;
      z-index: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header .uir-page-title-secondline,
    html.${ACTIVE_CLASS} .uir-form-header .uir-record-name,
    html.${ACTIVE_CLASS} .uir-form-header .uir-record-type {
      position: relative !important;
      z-index: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu,
    html.${ACTIVE_CLASS} .uir-form-header .uir-additional-links,
    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu-additional,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu,
    html.${ACTIVE_CLASS} body #body .uir-page-title .uir-additional-links,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional {
      isolation: isolate !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 8 !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} .uir-form-header .page-title-menu-additional ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional ul.ns-menu > li.ns-menuitem {
      overflow: visible !important;
      position: relative !important;
      z-index: 9 !important;
    }

    html.${ACTIVE_CLASS} .uir-form-header .uir-button-row,
    html.${ACTIVE_CLASS} .uir-form-header .uir-header-buttons,
    html.${ACTIVE_CLASS} .uir-form-header [class*="button-row" i],
    html.${ACTIVE_CLASS} .uir-form-header [class*="buttonbar" i] {
      background: transparent !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-summarybox,
    html.${ACTIVE_CLASS} .uir-summarybox table,
    html.${ACTIVE_CLASS} .uir-summarybox tbody,
    html.${ACTIVE_CLASS} .uir-summarybox tr,
    html.${ACTIVE_CLASS} .uir-summarybox td {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-summarybox-wrapper {
      background: transparent !important;
      background-image: none !important;
      box-shadow: none !important;
    }

    html.${ACTIVE_CLASS} .uir-summarybox {
      border: 1px solid var(--nsp-theme-border) !important;
      box-shadow: 0 14px 32px rgba(0, 0, 0, .18), inset 0 1px 0 rgba(255, 255, 255, .035) !important;
      position: relative !important;
      z-index: 1 !important;
    }
${summaryFloatingCss}

    html.${ACTIVE_CLASS} .uir-page-title,
    html.${ACTIVE_CLASS} .uir-page-title-secondline,
    html.${ACTIVE_CLASS} .uir-record-name,
    html.${ACTIVE_CLASS} .uir-record-type,
    html.${ACTIVE_CLASS} .fgroup_title,
    html.${ACTIVE_CLASS} .uir-field-group-title,
    html.${ACTIVE_CLASS} .uir-field-wrapper,
    html.${ACTIVE_CLASS} .uir-field,
    html.${ACTIVE_CLASS} #main_form .text,
    html.${ACTIVE_CLASS} #main_form span.text,
    html.${ACTIVE_CLASS} #main_form span[id$="_fs"],
    html.${ACTIVE_CLASS} #main_form span[id$="_val"],
    html.${ACTIVE_CLASS} .field_widget,
    html.${ACTIVE_CLASS} .uir-field-input,
    html.${ACTIVE_CLASS} .uir-field-label,
    html.${ACTIVE_CLASS} .inputreadonly,
    html.${ACTIVE_CLASS} .uir-label,
    html.${ACTIVE_CLASS} .labelSpanEdit,
    html.${ACTIVE_CLASS} td.labelSpanEdit,
    html.${ACTIVE_CLASS} span.labelSpanEdit,
    html.${ACTIVE_CLASS} .uir-summarybox-title {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #main_form .uir-field-wrapper,
    html.${ACTIVE_CLASS} #main_form .uir-field,
    html.${ACTIVE_CLASS} #main_form .field_widget,
    html.${ACTIVE_CLASS} #main_form .uir-field-input,
    html.${ACTIVE_CLASS} #main_form .uir-field-label,
    html.${ACTIVE_CLASS} #main_form td.labelSpanEdit,
    html.${ACTIVE_CLASS} #main_form span.labelSpanEdit,
    html.${ACTIVE_CLASS} #main_form span[id$="_fs"],
    html.${ACTIVE_CLASS} #main_form span[id$="_val"] {
      line-height: 1.28 !important;
      margin-bottom: 2px !important;
      margin-top: 2px !important;
      padding-bottom: 1px !important;
      padding-top: 1px !important;
    }

    html.${ACTIVE_CLASS} #main_form td.labelSpanEdit,
    html.${ACTIVE_CLASS} #main_form .uir-field-label,
    html.${ACTIVE_CLASS} #main_form .uir-label {
      color: var(--nsp-theme-muted) !important;
      font-size: 12px !important;
      font-weight: 650 !important;
    }

    html.${ACTIVE_CLASS} #main_form .fgroup_title,
    html.${ACTIVE_CLASS} #main_form .uir-field-group-title {
      background: transparent !important;
      border-bottom: 1px solid var(--nsp-theme-border) !important;
      border-left: 0 !important;
      border-radius: 0 !important;
      color: var(--nsp-theme-text) !important;
      font-weight: 760 !important;
      margin: 10px 0 4px !important;
      padding: 0 !important;
      position: relative !important;
    }

    html.${ACTIVE_CLASS} #main_form td.fgroup_title.uir-field-group {
      height: auto !important;
      background: transparent !important;
      border: 0 !important;
      border-bottom: 1px solid var(--nsp-theme-border) !important;
      border-radius: 0 !important;
      margin: 10px 0 4px !important;
      padding: 0 14px 0 0 !important;
    }

    html.${ACTIVE_CLASS} #main_form td.fgroup_title.uir-field-group > .uir-field-group-title {
      background: transparent !important;
      border-bottom: 0 !important;
      box-shadow: none !important;
      display: flex !important;
      gap: 8px !important;
      align-items: center !important;
      margin: 0 !important;
      min-height: 0 !important;
      padding: 8px 0 !important;
      width: 100% !important;
    }

    html.${ACTIVE_CLASS} #main_form .uir-field-group-title {
      box-shadow: none !important;
      padding-left: 14px !important;
    }

    html.${ACTIVE_CLASS} #main_form tr.uir-fieldgroup-content > td,
    html.${ACTIVE_CLASS} #main_form tr.uir-field-group-content > td {
      background: transparent !important;
      border: 0 !important;
      border-bottom: 1px solid color-mix(in srgb, var(--nsp-theme-border) 58%, transparent) !important;
      padding: 8px 14px 12px !important;
    }

    html.${ACTIVE_CLASS} #main_form tr.uir-field-group-row > td,
    html.${ACTIVE_CLASS} #main_form td[id^="fg_fieldGroup_"],
    html.${ACTIVE_CLASS} #main_form td[id*="_fieldgroup" i] {
      border-top: 0 !important;
      padding-top: 0 !important;
    }

    html.${ACTIVE_CLASS} input:not([type="image"]),
    html.${ACTIVE_CLASS} select,
    html.${ACTIVE_CLASS} textarea,
    html.${ACTIVE_CLASS} .uir-field-input input,
    html.${ACTIVE_CLASS} .uir-field-input select,
    html.${ACTIVE_CLASS} .uir-field-input textarea {
      background: var(--nsp-theme-field) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} option,
    html.${ACTIVE_CLASS} optgroup,
    html.${ACTIVE_CLASS} select option,
    html.${ACTIVE_CLASS} select optgroup {
      background: var(--nsp-theme-surface-2) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} option:checked,
    html.${ACTIVE_CLASS} option:hover,
    html.${ACTIVE_CLASS} select option:checked,
    html.${ACTIVE_CLASS} select option:hover {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} input::placeholder,
    html.${ACTIVE_CLASS} textarea::placeholder,
    html.${ACTIVE_CLASS} .uir-field-help,
    html.${ACTIVE_CLASS} .uir-record-id,
    html.${ACTIVE_CLASS} .uir-secondary-info,
    html.${ACTIVE_CLASS} .smalltext,
    html.${ACTIVE_CLASS} .smalltextnolink,
    html.${ACTIVE_CLASS} .uir-no-link,
    html.${ACTIVE_CLASS} .textSmall {
      color: var(--nsp-theme-muted) !important;
    }

    html.${ACTIVE_CLASS} button:not(.nsp-color-theme-switcher-trigger),
    html.${ACTIVE_CLASS} input[type="button"],
    html.${ACTIVE_CLASS} input[type="submit"],
    html.${ACTIVE_CLASS} .rndbuttoninpt {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      border-style: solid !important;
      border-width: 1px !important;
      border-radius: 3px !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: ${buttonShadow} !important;
      position: relative !important;
      text-shadow: none !important;
      z-index: 2 !important;
    }

    html.${ACTIVE_CLASS} button:not(.nsp-color-theme-switcher-trigger):hover,
    html.${ACTIVE_CLASS} input[type="button"]:hover,
    html.${ACTIVE_CLASS} input[type="submit"]:hover,
    html.${ACTIVE_CLASS} .rndbuttoninpt:hover {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: ${buttonHoverShadow} !important;
    }

    html.${ACTIVE_CLASS} .uir-button .pgBntG,
    html.${ACTIVE_CLASS} .uir-button .pgBntB,
    html.${ACTIVE_CLASS} .uir-button .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .bntBgT,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgT,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgT {
      background: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
      color: inherit !important;
      fill: currentColor !important;
      text-shadow: none !important;
    }

    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="submit"] {
      background: var(--nsp-theme-border-strong) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      border-radius: 3px !important;
      color: var(--nsp-theme-text) !important;
      fill: var(--nsp-theme-text) !important;
      box-shadow: ${buttonShadow} !important;
      position: relative !important;
      text-shadow: none !important;
      z-index: 2 !important;
    }

    html.${ACTIVE_CLASS} input[value="Edit"],
    html.${ACTIVE_CLASS} input[value="Save"],
    html.${ACTIVE_CLASS} input[value="Submit"],
    html.${ACTIVE_CLASS} input[value="Done"],
    html.${ACTIVE_CLASS} input[value="Approve"],
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Edit"],
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Save"],
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Submit"],
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Done"],
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Approve"],
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Edit"],
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Save"],
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Submit"],
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Done"],
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Approve"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Edit"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Save"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Submit"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Done"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Approve"],
    html.${ACTIVE_CLASS} button[aria-label="Edit"],
    html.${ACTIVE_CLASS} button[aria-label="Save"],
    html.${ACTIVE_CLASS} button[aria-label="Submit"],
    html.${ACTIVE_CLASS} button.uir-button[data-button-type="primary"],
    html.${ACTIVE_CLASS} button.uir-button-primary,
    html.${ACTIVE_CLASS} button.uir-primary,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="submit"] {
      background: ${primaryButtonBackground} !important;
      background-image: none !important;
      border-color: var(--nsp-theme-link) !important;
      color: ${primaryButtonText} !important;
      fill: ${primaryButtonText} !important;
      box-shadow: ${primaryButtonShadow} !important;
      font-weight: 750 !important;
      text-shadow: none !important;
    }

    html.${ACTIVE_CLASS} input[value="Edit"]:hover,
    html.${ACTIVE_CLASS} input[value="Save"]:hover,
    html.${ACTIVE_CLASS} input[value="Submit"]:hover,
    html.${ACTIVE_CLASS} input[value="Done"]:hover,
    html.${ACTIVE_CLASS} input[value="Approve"]:hover,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Edit"]:hover,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Save"]:hover,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Submit"]:hover,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Done"]:hover,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt[value="Approve"]:hover,
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Edit"]:hover,
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Save"]:hover,
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Submit"]:hover,
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Done"]:hover,
    html.${ACTIVE_CLASS} .uir-button .bntBgB input[value="Approve"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Edit"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Save"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Submit"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Done"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[value="Approve"]:hover,
    html.${ACTIVE_CLASS} button[aria-label="Edit"]:hover,
    html.${ACTIVE_CLASS} button[aria-label="Save"]:hover,
    html.${ACTIVE_CLASS} button[aria-label="Submit"]:hover,
    html.${ACTIVE_CLASS} button.uir-button[data-button-type="primary"]:hover,
    html.${ACTIVE_CLASS} button.uir-button-primary:hover,
    html.${ACTIVE_CLASS} button.uir-primary:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="button"]:hover,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="submit"]:hover,
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="button"]:hover,
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="submit"]:hover {
      background: ${primaryButtonHoverBackground} !important;
      color: ${primaryButtonText} !important;
      box-shadow: ${primaryButtonShadow} !important;
    }
${actionBarFloatingCss}

    html.${ACTIVE_CLASS} .uir-print-button-icon {
      filter: ${printIconFilter} !important;
      opacity: 0.96 !important;
    }

    html.${ACTIVE_CLASS} .uir-button .pgBntG,
    html.${ACTIVE_CLASS} .uir-button .pgBntB,
    html.${ACTIVE_CLASS} .uir-button .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .bntBgT,
    html.${ACTIVE_CLASS} .uir-button input.rndbuttoninpt,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgT,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB,
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgT,
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-button .pgBntG .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-button .pgBntB .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="submit"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="button"],
    html.${ACTIVE_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="submit"] {
      background: var(--nsp-theme-border-strong) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      fill: var(--nsp-theme-text) !important;
      text-shadow: none !important;
    }

    html.${ACTIVE_CLASS} .uir-print-button-icon {
      filter: brightness(0) invert(86%) !important;
      opacity: 0.96 !important;
    }

    html.${ACTIVE_CLASS} table,
    html.${ACTIVE_CLASS} .uir-list-table,
    html.${ACTIVE_CLASS} .uir-machine-table,
    html.${ACTIVE_CLASS} .uir-list,
    html.${ACTIVE_CLASS} .listtable,
    html.${ACTIVE_CLASS} .uir-list-body-wrapper,
    html.${ACTIVE_CLASS} .scrollarea,
    html.${ACTIVE_CLASS} .bgsubtabbar,
    html.${ACTIVE_CLASS} .uir-subtab-panel-tabs,
    html.${ACTIVE_CLASS} .nltabcontent,
    html.${ACTIVE_CLASS} .subtabblock,
    html.${ACTIVE_CLASS} .bdtabblock,
    html.${ACTIVE_CLASS} .uir-select-input-container,
    html.${ACTIVE_CLASS} .uir-select-input-container.uir-field--auto-size,
    html.${ACTIVE_CLASS} .uir-machine-block,
    html.${ACTIVE_CLASS} .uir-machine-content,
    html.${ACTIVE_CLASS} .uir-machine-table-container,
    html.${ACTIVE_CLASS} .uir-machine-table-wrapper,
    html.${ACTIVE_CLASS} .uir-machine {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    @layer nsp-color-theme-column-surfaces {
      html.${ACTIVE_CLASS} table col,
      html.${ACTIVE_CLASS} table colgroup {
        background-color: var(--nsp-theme-surface) !important;
      }
    }

    html.${ACTIVE_CLASS} td,
    html.${ACTIVE_CLASS} th,
    html.${ACTIVE_CLASS} .listtext,
    html.${ACTIVE_CLASS} .listtexthl,
    html.${ACTIVE_CLASS} .uir-list-row-cell,
    html.${ACTIVE_CLASS} .uir-machine-row-cell {
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable .uir-list-row-tr > td,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable td.listtext,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable td.listtexthl,
    html.${ACTIVE_CLASS} .listtable .uir-list-row-tr > td.listtext,
    html.${ACTIVE_CLASS} .listtable .uir-list-row-tr > td.listtexthl {
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable > tbody > tr:not(.uir-machine-row-last):not(.uir-machine-row-focused) > td,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable td.listtext,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable td.listtexthl,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable .uir-list-row-tr > td,
    html.${ACTIVE_CLASS} .uir-machine-row > td,
    html.${ACTIVE_CLASS} .uir-machine-totals-row > td {
      border-top-color: var(--nsp-theme-border) !important;
      border-right-color: var(--nsp-theme-border) !important;
      border-bottom-color: var(--nsp-theme-border) !important;
      border-left-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable tr:nth-child(odd) > td.listtext,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable tr:nth-child(odd) > td.listtexthl {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
    }

    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable tr:nth-child(even) > td.listtext,
    html.${ACTIVE_CLASS} .uir-machine-table-container .listtable tr:nth-child(even) > td.listtexthl {
      background: var(--nsp-theme-row-alt) !important;
      background-image: none !important;
    }

    html.${ACTIVE_CLASS} .uir-list-headerrow,
    html.${ACTIVE_CLASS} .uir-machine-headerrow,
    html.${ACTIVE_CLASS} thead.header,
    html.${ACTIVE_CLASS} tr.header,
    html.${ACTIVE_CLASS} thead.header th,
    html.${ACTIVE_CLASS} thead.header td,
    html.${ACTIVE_CLASS} tr.header th,
    html.${ACTIVE_CLASS} tr.header td,
    html.${ACTIVE_CLASS} td.listheadertd,
    html.${ACTIVE_CLASS} td.listheader,
    html.${ACTIVE_CLASS} th.listheader,
    html.${ACTIVE_CLASS} .listheader,
    html.${ACTIVE_CLASS} .uir-list-header-button {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} tr.uir-list-row-tr:nth-child(even),
    html.${ACTIVE_CLASS} tr.uir-machine-row:nth-child(even),
    html.${ACTIVE_CLASS} .uir-list-row-even,
    html.${ACTIVE_CLASS} .uir-machine-row-even {
      background: var(--nsp-theme-row-alt) !important;
    }

    html.${ACTIVE_CLASS} tr.uir-list-row-tr:nth-child(odd) > td,
    html.${ACTIVE_CLASS} tr.uir-machine-row:nth-child(odd) > td,
    html.${ACTIVE_CLASS} .uir-list-row-odd > td,
    html.${ACTIVE_CLASS} .uir-machine-row-odd > td {
      background: var(--nsp-theme-surface) !important;
      background-image: none !important;
    }

    html.${ACTIVE_CLASS} tr.uir-list-row-tr:nth-child(even) > td,
    html.${ACTIVE_CLASS} tr.uir-machine-row:nth-child(even) > td,
    html.${ACTIVE_CLASS} .uir-list-row-even > td,
    html.${ACTIVE_CLASS} .uir-machine-row-even > td {
      background: var(--nsp-theme-row-alt) !important;
      background-image: none !important;
    }

    html.${ACTIVE_CLASS} tr.uir-list-row-tr:hover,
    html.${ACTIVE_CLASS} tr.uir-machine-row:hover,
    html.${ACTIVE_CLASS} .uir-list-row-hover,
    html.${ACTIVE_CLASS} .uir-machine-row-hover {
      background: var(--nsp-theme-row-hover) !important;
    }

    html.${ACTIVE_CLASS} .uir-tab,
    html.${ACTIVE_CLASS} .uir-tabbar,
    html.${ACTIVE_CLASS} .uir-tabbar-panel,
    html.${ACTIVE_CLASS} .uir-tab-selected,
    html.${ACTIVE_CLASS} .uir-tab-anchor,
    html.${ACTIVE_CLASS} .uir-subtab,
    html.${ACTIVE_CLASS} .uir-subtab-anchor {
      background: var(--nsp-theme-surface) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-tab-selected,
    html.${ACTIVE_CLASS} .uir-tab-selected .uir-tab-anchor,
    html.${ACTIVE_CLASS} .uir-subtab-selected,
    html.${ACTIVE_CLASS} .uir-subtab-selected .uir-subtab-anchor {
      background: var(--nsp-theme-surface-2) !important;
      box-shadow: inset 0 -2px 0 var(--nsp-theme-focus) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-filters,
    html.${ACTIVE_CLASS} .uir-filters-header,
    html.${ACTIVE_CLASS} .uir-filter-panel,
    html.${ACTIVE_CLASS} .uir-filter-row,
    html.${ACTIVE_CLASS} .uir-search-form,
    html.${ACTIVE_CLASS} .uir-search-results,
    html.${ACTIVE_CLASS} .uir-list-controls,
    html.${ACTIVE_CLASS} .uir-pagination {
      background: var(--nsp-theme-bg-elevated) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-filters-header,
    html.${ACTIVE_CLASS} .uir-filters-header *,
    html.${ACTIVE_CLASS} #div__body .ns-menuitem,
    html.${ACTIVE_CLASS} #div__body .ns-menuitem > a,
    html.${ACTIVE_CLASS} [id^="list-cross-link"],
    html.${ACTIVE_CLASS} [id^="list-cross-link"] *,
    html.${ACTIVE_CLASS} [id*="list-cross-link"],
    html.${ACTIVE_CLASS} [id*="list-cross-link"] * {
      background: var(--nsp-theme-bg-elevated) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} [id^="list-cross-link"],
    html.${ACTIVE_CLASS} [id*="list-cross-link"] {
      color: var(--nsp-theme-link) !important;
    }

    html.${ACTIVE_CLASS} #div__body .ns-menuitem:hover,
    html.${ACTIVE_CLASS} #div__body .ns-menuitem:hover > a,
    html.${ACTIVE_CLASS} [id^="list-cross-link"]:hover,
    html.${ACTIVE_CLASS} [id*="list-cross-link"]:hover {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} .uir-message,
    html.${ACTIVE_CLASS} .uir-alert,
    html.${ACTIVE_CLASS} .uir-warning,
    html.${ACTIVE_CLASS} .uir-confirm,
    html.${ACTIVE_CLASS} .uir-message-box,
    html.${ACTIVE_CLASS} .uir-alert-box,
    html.${ACTIVE_CLASS} .uir-warning-message,
    html.${ACTIVE_CLASS} [class*="warning" i][class*="panel" i],
    html.${ACTIVE_CLASS} [class*="message" i][class*="panel" i] {
      background: var(--nsp-theme-warning-bg) !important;
      border-color: var(--nsp-theme-accent-strong) !important;
      color: var(--nsp-theme-warning-text) !important;
    }

    html.${ACTIVE_CLASS} [id*="template" i] .CodeMirror,
    html.${ACTIVE_CLASS} [id*="template" i] .CodeMirror-scroll,
    html.${ACTIVE_CLASS} [id*="freemarker" i] .CodeMirror,
    html.${ACTIVE_CLASS} [id*="freemarker" i] .CodeMirror-scroll,
    html.${ACTIVE_CLASS} .CodeMirror,
    html.${ACTIVE_CLASS} .CodeMirror-scroll,
    html.${ACTIVE_CLASS} .ace_editor,
    html.${ACTIVE_CLASS} .ace_scroller,
    html.${ACTIVE_CLASS} textarea[name*="template" i],
    html.${ACTIVE_CLASS} textarea[id*="template" i],
    html.${ACTIVE_CLASS} textarea[id*="freemarker" i] {
      background: var(--nsp-theme-field) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .CodeMirror-gutters,
    html.${ACTIVE_CLASS} .CodeMirror-linenumber,
    html.${ACTIVE_CLASS} .ace_gutter,
    html.${ACTIVE_CLASS} .ace_gutter-cell {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-muted) !important;
    }

    html.${ACTIVE_CLASS} .CodeMirror-cursor,
    html.${ACTIVE_CLASS} .ace_cursor {
      border-left-color: var(--nsp-theme-focus) !important;
      color: var(--nsp-theme-focus) !important;
    }

    html.${ACTIVE_CLASS} [id*="export" i][role="menu"],
    html.${ACTIVE_CLASS} [id*="export" i][role="listbox"],
    html.${ACTIVE_CLASS} [class*="export" i][class*="menu" i],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [id*="export" i],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [class*="export" i] {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-error,
    html.${ACTIVE_CLASS} .uir-error-message,
    html.${ACTIVE_CLASS} .error {
      background: var(--nsp-theme-danger-bg) !important;
      border-color: var(--nsp-theme-danger-text) !important;
      color: var(--nsp-theme-danger-text) !important;
    }

    html.${ACTIVE_CLASS} :focus-visible {
      outline: 2px solid var(--nsp-theme-focus) !important;
      outline-offset: 2px !important;
    }

    html.${ACTIVE_CLASS} #nsp-command-center,
    html.${ACTIVE_CLASS} #nsp-dashboard-portlet-refresher,
    html.${ACTIVE_CLASS} [id^="nsp-"],
    html.${ACTIVE_CLASS} [data-nsp-color-theme-native] {
      filter: none !important;
    }

    html.${ACTIVE_CLASS} #nsp-dashboard-portlet-refresher {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #nsp-dashboard-portlet-refresher code {
      background: var(--nsp-theme-field) !important;
      border: 1px solid var(--nsp-theme-border) !important;
      color: var(--nsp-theme-accent-strong) !important;
    }

    html.${ACTIVE_CLASS} #timeoutblocker {
      background: rgba(16, 18, 20, .72) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #ns-header img[src*="help"],
    html.${ACTIVE_CLASS} #ns-header img[src*="feedback"],
    html.${ACTIVE_CLASS} #ns-header img[src*="question"],
    html.${ACTIVE_CLASS} #ns-header img[src*="icon"],
    html.${ACTIVE_CLASS} #ns-header img[alt*="Help" i],
    html.${ACTIVE_CLASS} #ns-header img[alt*="Feedback" i],
    html.${ACTIVE_CLASS} #ns-header img[alt*="NetSuite" i],
    html.${ACTIVE_CLASS} td.uir-button-menu li.ns-menuitem--icon-only > a > img,
    html.${ACTIVE_CLASS} .ns-image-action-icon img,
    html.${ACTIVE_CLASS} img.i_dropdownarrow,
    html.${ACTIVE_CLASS} img.ns-icon,
    html.${ACTIVE_CLASS} img[src*="/images/nav/ns_x.gif"],
    html.${ACTIVE_CLASS} img[src*="/uirefresh/img/field/dropdown.png"],
    html.${ACTIVE_CLASS} img.record-icon,
    html.${ACTIVE_CLASS} .uir-header-button img,
    html.${ACTIVE_CLASS} .uir-icon img {
      filter: ${imageIconFilter} !important;
      opacity: .92 !important;
    }

    html.${ACTIVE_CLASS} #ns-header svg,
    html.${ACTIVE_CLASS} .ns-header svg,
    html.${ACTIVE_CLASS} #div__header svg,
    html.${ACTIVE_CLASS} .uir-header-button svg,
    html.${ACTIVE_CLASS} .uir-icon svg {
      color: var(--nsp-theme-text) !important;
      filter: ${headerSvgFilter} !important;
      opacity: .92 !important;
    }

    html.${ACTIVE_CLASS} #ns-header svg[aria-label="logo"],
    html.${ACTIVE_CLASS} .ns-header svg[aria-label="logo"],
    html.${ACTIVE_CLASS} #div__header svg[aria-label="logo"] {
      filter: ${logoSvgFilter} !important;
      height: 28px !important;
      min-height: 28px !important;
      min-width: 80px !important;
      opacity: .96 !important;
      width: 80px !important;
    }

    html.${ACTIVE_CLASS} .uir-tooltip,
    html.${ACTIVE_CLASS} .uir-popup,
    html.${ACTIVE_CLASS} .uir-popup-body,
    html.${ACTIVE_CLASS} .uir-popup-body > td,
    html.${ACTIVE_CLASS} .uir-popup-body td,
    html.${ACTIVE_CLASS} .uir-popup-body th,
    html.${ACTIVE_CLASS} .uir-popup-body tr,
    html.${ACTIVE_CLASS} .dropdownDiv,
    html.${ACTIVE_CLASS} .dropdown,
    html.${ACTIVE_CLASS} .ns-dropdown,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"],
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] table,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] tbody,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] tr,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] td,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"],
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] table,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] tbody,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] tr,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] td,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i],
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] table,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] tbody,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] tr,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] td,
    html.${ACTIVE_CLASS} [role="menu"],
    html.${ACTIVE_CLASS} [role="listbox"],
    html.${ACTIVE_CLASS} [class*="popover" i],
    html.${ACTIVE_CLASS} .ns-menu,
    html.${ACTIVE_CLASS} .ns-menuitem,
    html.${ACTIVE_CLASS} .ns-submenu,
    html.${ACTIVE_CLASS} .ns-menucontainer,
    html.${ACTIVE_CLASS} .uir-dropdown-menu,
    html.${ACTIVE_CLASS} .uir-menu,
    html.${ACTIVE_CLASS} .uir-menu-item,
    html.${ACTIVE_CLASS} .oj-popup,
    html.${ACTIVE_CLASS} .oj-popup-content,
    html.${ACTIVE_CLASS} .oj-menu,
    html.${ACTIVE_CLASS} .oj-menu-item,
    html.${ACTIVE_CLASS} .oj-listbox-drop,
    html.${ACTIVE_CLASS} .oj-listbox-results,
    html.${ACTIVE_CLASS} .oj-listbox-result,
    html.${ACTIVE_CLASS} .oj-listbox-result-label,
    html.${ACTIVE_CLASS} .oj-select-drop,
    html.${ACTIVE_CLASS} .oj-select-results,
    html.${ACTIVE_CLASS} .oj-select-result,
    html.${ACTIVE_CLASS} .oj-select-choice,
    html.${ACTIVE_CLASS} .oj-combobox-drop,
    html.${ACTIVE_CLASS} .oj-combobox-results,
    html.${ACTIVE_CLASS} .oj-combobox-result,
    html.${ACTIVE_CLASS} body > div[id^="uif"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] > div,
    html.${ACTIVE_CLASS} body > div[id^="uif"] [class^="uif"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [class*=" uif"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="position"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="z-index"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="transform"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][data-widget*="popup" i],
    html.${ACTIVE_CLASS} body > div[id^="uif"][class*="popup" i],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [role="menu"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [role="listbox"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [role="option"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [role="menuitem"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] ul,
    html.${ACTIVE_CLASS} body > div[id^="uif"] li,
    html.${ACTIVE_CLASS} body > div[id^="uif"] table,
    html.${ACTIVE_CLASS} body > div[id^="uif"] tbody,
    html.${ACTIVE_CLASS} body > div[id^="uif"] tr,
    html.${ACTIVE_CLASS} body > div[id^="uif"] td,
    html.${ACTIVE_CLASS} [class*="menu" i][class*="panel" i] {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-popup,
    html.${ACTIVE_CLASS} .dropdownDiv,
    html.${ACTIVE_CLASS} .dropdown,
    html.${ACTIVE_CLASS} .ns-dropdown,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"],
    html.${ACTIVE_CLASS} [id*="ns-header-menu"],
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i],
    html.${ACTIVE_CLASS} [role="menu"],
    html.${ACTIVE_CLASS} [role="listbox"],
    html.${ACTIVE_CLASS} [class*="popover" i],
    html.${ACTIVE_CLASS} .ns-menu,
    html.${ACTIVE_CLASS} .ns-menuitem,
    html.${ACTIVE_CLASS} .ns-submenu,
    html.${ACTIVE_CLASS} .ns-menucontainer,
    html.${ACTIVE_CLASS} .uir-dropdown-menu,
    html.${ACTIVE_CLASS} .uir-menu,
    html.${ACTIVE_CLASS} .oj-popup,
    html.${ACTIVE_CLASS} .oj-menu,
    html.${ACTIVE_CLASS} .oj-listbox-drop,
    html.${ACTIVE_CLASS} .oj-select-drop,
    html.${ACTIVE_CLASS} .oj-combobox-drop,
    html.${ACTIVE_CLASS} body > div[id^="uif"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="position"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="z-index"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="transform"],
    html.${ACTIVE_CLASS} body > div[id^="uif"][data-widget*="popup" i],
    html.${ACTIVE_CLASS} body > div[id^="uif"][class*="popup" i],
    html.${ACTIVE_CLASS} [class*="menu" i][class*="panel" i] {
      box-shadow: 0 18px 42px rgba(0, 0, 0, .32), 0 0 0 1px rgba(255, 255, 255, .035) !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-popup *,
    html.${ACTIVE_CLASS} .uir-popup-body *,
    html.${ACTIVE_CLASS} .dropdownDiv *,
    html.${ACTIVE_CLASS} .dropdown *,
    html.${ACTIVE_CLASS} .ns-dropdown *,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] *,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] *,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] *,
    html.${ACTIVE_CLASS} [role="menu"] *,
    html.${ACTIVE_CLASS} [role="listbox"] *,
    html.${ACTIVE_CLASS} [role="option"],
    html.${ACTIVE_CLASS} [class*="popover" i] *,
    html.${ACTIVE_CLASS} .ns-menu *,
    html.${ACTIVE_CLASS} .ns-menuitem *,
    html.${ACTIVE_CLASS} .ns-submenu *,
    html.${ACTIVE_CLASS} .ns-menucontainer *,
    html.${ACTIVE_CLASS} .uir-dropdown-menu *,
    html.${ACTIVE_CLASS} .uir-menu *,
    html.${ACTIVE_CLASS} .oj-popup *,
    html.${ACTIVE_CLASS} .oj-popup-content *,
    html.${ACTIVE_CLASS} .oj-menu *,
    html.${ACTIVE_CLASS} .oj-menu-item *,
    html.${ACTIVE_CLASS} .oj-listbox-drop *,
    html.${ACTIVE_CLASS} .oj-listbox-results *,
    html.${ACTIVE_CLASS} .oj-listbox-result *,
    html.${ACTIVE_CLASS} .oj-listbox-result-label *,
    html.${ACTIVE_CLASS} .oj-select-drop *,
    html.${ACTIVE_CLASS} .oj-select-results *,
    html.${ACTIVE_CLASS} .oj-select-result *,
    html.${ACTIVE_CLASS} .oj-combobox-drop *,
    html.${ACTIVE_CLASS} .oj-combobox-results *,
    html.${ACTIVE_CLASS} .oj-combobox-result *,
    html.${ACTIVE_CLASS} body > div[id^="uif"] *,
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="position"] *,
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="z-index"] *,
    html.${ACTIVE_CLASS} body > div[id^="uif"][style*="transform"] *,
    html.${ACTIVE_CLASS} body > div[id^="uif"][data-widget*="popup" i] *,
    html.${ACTIVE_CLASS} body > div[id^="uif"][class*="popup" i] *,
    html.${ACTIVE_CLASS} [class*="menu" i][class*="panel" i] * {
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .uir-popup-body,
    html.${ACTIVE_CLASS} .uir-popup-body *,
    html.${ACTIVE_CLASS} .dropdownDiv,
    html.${ACTIVE_CLASS} .dropdownDiv *,
    html.${ACTIVE_CLASS} [id^="ns-header-menu"],
    html.${ACTIVE_CLASS} [id^="ns-header-menu"] *,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"],
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] *,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i],
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] *,
    html.${ACTIVE_CLASS} [role="menuitem"],
    html.${ACTIVE_CLASS} [role="option"] {
      background-image: none !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} .dropdownDiv,
    html.${ACTIVE_CLASS} .dropdownDiv table,
    html.${ACTIVE_CLASS} .dropdownDiv tbody,
    html.${ACTIVE_CLASS} .dropdownDiv tr,
    html.${ACTIVE_CLASS} .dropdownDiv td,
    html.${ACTIVE_CLASS} [nlmultidropdown],
    html.${ACTIVE_CLASS} [nlmultidropdown] table,
    html.${ACTIVE_CLASS} [nlmultidropdown] tbody,
    html.${ACTIVE_CLASS} [nlmultidropdown] tr,
    html.${ACTIVE_CLASS} [nlmultidropdown] td {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
    }

    html.${ACTIVE_CLASS} .dropdownSelected,
    html.${ACTIVE_CLASS} .dropdownSelectedOvr,
    html.${ACTIVE_CLASS} .dropdownNotSelected,
    html.${ACTIVE_CLASS} .dropdownNotSelectedOvr,
    html.${ACTIVE_CLASS} .dropdownDisabled,
    html.${ACTIVE_CLASS} .dropdownSelectedDisabled,
    html.${ACTIVE_CLASS} .dropdownNotSelectedDisabled,
    html.${ACTIVE_CLASS} [nlmultidropdown] [role="option"],
    html.${ACTIVE_CLASS} [nlmultidropdown] td[role="option"] {
      background: var(--nsp-theme-surface-2) !important;
      background-image: none !important;
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
      text-shadow: none !important;
    }

    html.${ACTIVE_CLASS} .dropdownSelected,
    html.${ACTIVE_CLASS} .dropdownSelectedOvr,
    html.${ACTIVE_CLASS} .dropdownNotSelectedOvr,
    html.${ACTIVE_CLASS} [nlmultidropdown] [aria-selected="true"],
    html.${ACTIVE_CLASS} [nlmultidropdown] [role="option"]:hover,
    html.${ACTIVE_CLASS} [nlmultidropdown] td[role="option"]:hover {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} .dropdownDisabled,
    html.${ACTIVE_CLASS} .dropdownSelectedDisabled,
    html.${ACTIVE_CLASS} .dropdownNotSelectedDisabled {
      color: var(--nsp-theme-muted) !important;
      opacity: .88 !important;
    }

    html.${ACTIVE_CLASS} [id^="ns-header-menu"],
    html.${ACTIVE_CLASS} [id*="ns-header-menu"],
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i],
    html.${ACTIVE_CLASS} .ns-menucontainer,
    html.${ACTIVE_CLASS} .ns-submenu {
      background: var(--nsp-theme-bg-elevated) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} [id^="ns-header-menu"] a,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] a,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] a,
    html.${ACTIVE_CLASS} .ns-menucontainer a,
    html.${ACTIVE_CLASS} .ns-submenu a {
      color: var(--nsp-theme-text) !important;
      opacity: 1 !important;
      text-shadow: none !important;
    }

    html.${ACTIVE_CLASS} [id^="ns-header-menu"] a:hover,
    html.${ACTIVE_CLASS} [id*="ns-header-menu"] a:hover,
    html.${ACTIVE_CLASS} [class*="ns-header-menu" i] a:hover,
    html.${ACTIVE_CLASS} .ns-menucontainer a:hover,
    html.${ACTIVE_CLASS} .ns-submenu a:hover,
    html.${ACTIVE_CLASS} .ns-menuitem:hover,
    html.${ACTIVE_CLASS} .ns-menuitem:hover > a {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} .oj-listbox-result.oj-hover,
    html.${ACTIVE_CLASS} .oj-listbox-result.oj-selected,
    html.${ACTIVE_CLASS} .oj-select-result.oj-hover,
    html.${ACTIVE_CLASS} .oj-select-result.oj-selected,
    html.${ACTIVE_CLASS} .oj-menu-item.oj-focus,
    html.${ACTIVE_CLASS} body > div[id^="uif"] tr:hover,
    html.${ACTIVE_CLASS} body > div[id^="uif"] li:hover,
    html.${ACTIVE_CLASS} body > div[id^="uif"] [aria-selected="true"] {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} [role="menuitem"]:hover,
    html.${ACTIVE_CLASS} [role="option"]:hover,
    html.${ACTIVE_CLASS} [role="option"][aria-selected="true"],
    html.${ACTIVE_CLASS} [role="menuitem"][aria-current="page"] {
      background: var(--nsp-theme-row-hover) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} [role="option"][aria-disabled="true"],
    html.${ACTIVE_CLASS} [role="menuitem"][aria-disabled="true"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [aria-disabled="true"],
    html.${ACTIVE_CLASS} body > div[id^="uif"] [disabled] {
      color: var(--nsp-theme-muted) !important;
      opacity: .82 !important;
    }

    html.${ACTIVE_CLASS} .uir-page-title,
    html.${ACTIVE_CLASS} .uir-page-title-record,
    html.${ACTIVE_CLASS} #div__title {
      isolation: isolate !important;
      position: relative !important;
    }

    html.${ACTIVE_CLASS} .uir-page-title .uir-record-name,
    html.${ACTIVE_CLASS} .uir-page-title-record .uir-record-name,
    html.${ACTIVE_CLASS} .uir-page-title-firstline,
    html.${ACTIVE_CLASS} #div__title .uir-record-name {
      position: relative !important;
      z-index: 1 !important;
    }

    html.${ACTIVE_CLASS} .uir-page-title .page-title-menu,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu,
    html.${ACTIVE_CLASS} .uir-page-title .page-title-menu-additional,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu-additional {
      background: transparent !important;
      background-image: none !important;
      position: relative !important;
      z-index: 12 !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} .page-title-menu ul.ns-menu > li.ns-menuitem {
      background: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 9 !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem > a,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem > a[id^="list-cross-link"],
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem > a[id*="list-cross-link"],
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu ul.ns-menu > li.ns-menuitem > a,
    html.${ACTIVE_CLASS} .page-title-menu ul.ns-menu > li.ns-menuitem > a {
      background: var(--nsp-theme-bg-elevated) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      box-shadow: ${buttonShadow} !important;
      color: var(--nsp-theme-link) !important;
      opacity: 1 !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 9 !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem:hover,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu ul.ns-menu > li.ns-menuitem:hover,
    html.${ACTIVE_CLASS} .page-title-menu ul.ns-menu > li.ns-menuitem:hover {
      background: transparent !important;
      box-shadow: none !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu ul.ns-menu > li.ns-menuitem:hover > a,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu ul.ns-menu > li.ns-menuitem:hover > a,
    html.${ACTIVE_CLASS} .page-title-menu ul.ns-menu > li.ns-menuitem:hover > a {
      background: var(--nsp-theme-row-hover) !important;
      box-shadow: ${buttonHoverShadow} !important;
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .uir-additional-links,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional,
    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional ul.ns-menu {
      background: transparent !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 8 !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu-additional ul.ns-menu > li.ns-menuitem,
    html.${ACTIVE_CLASS} .page-title-menu-additional ul.ns-menu > li.ns-menuitem {
      background: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      box-shadow: none !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 9 !important;
    }

    html.${ACTIVE_CLASS} body #body .uir-page-title .page-title-menu-additional ul.ns-menu > li.ns-menuitem > a,
    html.${ACTIVE_CLASS} .uir-page-title-record .page-title-menu-additional ul.ns-menu > li.ns-menuitem > a,
    html.${ACTIVE_CLASS} .page-title-menu-additional ul.ns-menu > li.ns-menuitem > a {
      box-shadow: ${buttonShadow} !important;
      overflow: visible !important;
      position: relative !important;
      z-index: 9 !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-header,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-stages,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-status,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map-details {
      background: var(--nsp-theme-surface) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-title,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-stage-label,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map-details h2,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map-details h3 {
      color: var(--nsp-theme-text) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-summary,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-stage-meta,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map-details .nsp-tjm-muted {
      color: var(--nsp-theme-muted) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-stage {
      background: var(--nsp-theme-bg-elevated) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .02), 0 0 14px rgba(142, 167, 175, .035) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-current {
      background: var(--nsp-theme-row-hover) !important;
      border-color: var(--nsp-theme-focus) !important;
      box-shadow: inset 0 0 0 1px rgba(192, 162, 96, .65), 0 0 20px rgba(192, 162, 96, .10) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-observed {
      background: rgba(77, 99, 76, .22) !important;
      border-color: rgba(126, 176, 130, .62) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-missing,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-na {
      background: var(--nsp-theme-surface-2) !important;
      color: var(--nsp-theme-muted) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-current::before {
      background: var(--nsp-theme-focus) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-observed::before {
      background: #7eb082 !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-missing::before,
    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-na::before {
      background: var(--nsp-theme-border-strong) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-chip {
      background: var(--nsp-theme-row-hover) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-link-hover) !important;
    }

    html.${ACTIVE_CLASS} #nsp-transaction-journey-map .nsp-tjm-chip-warning {
      background: var(--nsp-theme-warning-bg) !important;
      border-color: var(--nsp-theme-accent-strong) !important;
      color: var(--nsp-theme-warning-text) !important;
    }
  `;
}

function cleanupFrameThemes(rootDocument: Document): void {
  const visit = (targetDoc: Document) => {
    clearColorThemeDocumentArtifacts(targetDoc);
    for (const frame of Array.from(targetDoc.querySelectorAll<HTMLIFrameElement>('iframe'))) {
      try {
        const frameDocument = frame.contentDocument;
        if (!frameDocument) continue;
        visit(frameDocument);
      } catch {
        // Cross-origin frames are intentionally ignored.
      }
    }
  };
  visit(rootDocument);
}

function clearColorThemeDocumentArtifacts(targetDocument: Document): void {
  try {
    for (const style of Array.from(targetDocument.querySelectorAll<HTMLStyleElement>(
      `#${STYLE_ID}, #${COLOR_THEME_EARLY_STYLE_ID}, style[id*="nsp-color-theme"]`,
    ))) {
      style.remove();
    }
    targetDocument.documentElement.classList.remove(ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS);
    targetDocument.documentElement.removeAttribute('data-nsp-color-theme');
    targetDocument.documentElement.removeAttribute('data-nsp-color-theme-palette');
    delete targetDocument.documentElement.dataset.nspColorTheme;
    delete targetDocument.documentElement.dataset.nspColorThemePalette;
  } catch {
    // Cross-origin or detached documents are safely ignored.
  }
}

function collectCurrentColorThemeDocuments(
  rootDocuments: readonly Document[],
  fallbackUrl: string,
): Set<Document> {
  const current = new Set<Document>();
  const visit = (targetDocument: Document): void => {
    if (current.has(targetDocument)) return;
    current.add(targetDocument);
    for (const frame of Array.from(targetDocument.querySelectorAll<HTMLIFrameElement>('iframe'))) {
      try {
        const frameDocument = frame.contentDocument;
        if (!frameDocument || isColorThemeIncompatiblePage(frame.src || fallbackUrl)) continue;
        visit(frameDocument);
      } catch {
        // Cross-origin frames are intentionally ignored.
      }
    }
  };
  rootDocuments.forEach(visit);
  return current;
}

function pruneDetachedColorThemeDocuments(
  targetDocuments: readonly Document[],
  fallbackUrl: string,
): void {
  const currentDocuments = collectCurrentColorThemeDocuments(targetDocuments, fallbackUrl);
  for (const targetDocument of colorThemeDocuments) {
    if (currentDocuments.has(targetDocument)) continue;
    clearColorThemeDocumentArtifacts(targetDocument);
    colorThemeDocuments.delete(targetDocument);
  }
}

function applyColorThemeToDocument(
  targetDocument: Document,
  resolvedTheme: ResolvedColorTheme,
  cssText: string,
): void {
  let style = targetDocument.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = targetDocument.createElement('style');
    style.id = STYLE_ID;
    (targetDocument.head ?? targetDocument.documentElement).append(style);
  }

  targetDocument.documentElement.classList.add(ACTIVE_CLASS);
  targetDocument.documentElement.classList.remove(COLOR_THEME_EARLY_CLASS);
  targetDocument.documentElement.dataset.nspColorTheme = resolvedTheme.id;
  targetDocument.documentElement.dataset.nspColorThemePalette = resolvedTheme.id;
  // Replacing a style node's text creates a child-list mutation. The theme
  // observer watches for new frames and style removal, so an unconditional
  // write here would make it observe its own work forever.
  if (style.textContent !== cssText) {
    style.textContent = cssText;
  }
  targetDocument.getElementById(COLOR_THEME_EARLY_STYLE_ID)?.remove();
  colorThemeDocuments.add(targetDocument);
}

function needsColorThemeRefresh(
  _records: readonly MutationRecord[],
  targetDocuments: readonly Document[],
): boolean {
  return targetDocuments.some((targetDocument) => !targetDocument.getElementById(STYLE_ID));
}

function applyColorThemeToSameOriginFrames(
  rootDocument: Document,
  resolvedTheme: ResolvedColorTheme,
  cssText: string,
  fallbackUrl: string,
): void {
  for (const frame of Array.from(rootDocument.querySelectorAll<HTMLIFrameElement>('iframe'))) {
    try {
      const frameDocument = frame.contentDocument;
      if (!frameDocument || isColorThemeIncompatiblePage(frame.src || fallbackUrl)) continue;
      applyColorThemeToDocument(frameDocument, resolvedTheme, cssText);
    } catch {
      // Cross-origin frames are intentionally ignored.
    }
  }
}

function runColorThemeCleanupSteps(steps: readonly (() => void)[]): void {
  let failed = false;
  let firstError: unknown;
  for (const step of steps) {
    try { step(); } catch (error) {
      if (!failed) firstError = error;
      failed = true;
    }
  }
  if (failed) throw firstError;
}

function startColorThemeObserver(
  targetDocuments: readonly Document[],
  resolvedTheme: ResolvedColorTheme,
  cssText: string,
  fallbackUrl: string,
): void {
  colorThemeObserverCleanup?.();
  const colorThemeObserverWindow = targetDocuments[0]?.defaultView ?? null;
  let observerRefreshTimer: number | undefined;
  let colorThemeFrameLoadCleanup: (() => void) | undefined;
  let colorThemeObserver: MutationObserver | undefined;
  let active = true;
  const current = () => active && colorThemeObserverCleanup === dispose;
  const dispose = () => {
    if (!active) return;
    // Revoke every callback and detach this owner's timer before attempting
    // native removal. A failed remover must never revive or clean a successor.
    active = false;
    if (colorThemeObserverCleanup === dispose) colorThemeObserverCleanup = undefined;
    const timer = observerRefreshTimer;
    observerRefreshTimer = undefined;
    const removeFrameLoad = colorThemeFrameLoadCleanup;
    colorThemeFrameLoadCleanup = undefined;
    runColorThemeCleanupSteps([
      () => colorThemeObserver?.disconnect(),
      () => removeFrameLoad?.(),
      () => { if (timer !== undefined) colorThemeObserverWindow?.clearTimeout(timer); },
    ]);
  };
  colorThemeObserverCleanup = dispose;

  const refresh = () => {
    if (!current()) return;
    observerRefreshTimer = undefined;
    pruneDetachedColorThemeDocuments(targetDocuments, fallbackUrl);
    for (const targetDocument of targetDocuments) {
      applyColorThemeToDocument(targetDocument, resolvedTheme, cssText);
      applyColorThemeToSameOriginFrames(targetDocument, resolvedTheme, cssText, fallbackUrl);
    }
  };

  refresh();
  const observerDocument = targetDocuments[0];
  const Observer = observerDocument?.defaultView?.MutationObserver ?? MutationObserver;
  colorThemeObserver = new Observer((records) => {
    if (!current()) return;
    if (!needsColorThemeRefresh(records, targetDocuments)) return;
    if (observerRefreshTimer !== undefined) {
      colorThemeObserverWindow?.clearTimeout(observerRefreshTimer);
    }
    observerRefreshTimer = colorThemeObserverWindow?.setTimeout(refresh, 40);
  });
  if (observerDocument) {
    colorThemeObserver.observe(observerDocument.head ?? observerDocument.documentElement, {
      childList: true,
    });
    const onFrameLoad = (event: Event) => {
      if (!current() || !(event.target instanceof HTMLIFrameElement)) return;
      refresh();
    };
    observerDocument.addEventListener('load', onFrameLoad, true);
    colorThemeFrameLoadCleanup = () => observerDocument.removeEventListener('load', onFrameLoad, true);
  }
}


function bindColorThemeSystemMode(context: FeatureContext | undefined, customThemes: readonly CustomColorTheme[]): void {
  colorThemeSystemCleanup?.();
  colorThemeSystemCleanup = undefined;
  if (getThemeMode(context) !== 'system' || context?.scope?.signal.aborted) return;
  const documents = getColorThemeTargetDocuments(context);
  const snapshots = documents.map(doc => ({ doc, root: doc.documentElement, body: doc.body, url: doc.location?.href }));
  const media = getColorThemeHostDocument(context).defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
  if (!media) return;
  let disposed = false;
  const current = () => {
    try {
      const latest = getColorThemeTargetDocuments(context);
      return !disposed && !context?.scope?.signal.aborted && colorThemeSystemCleanup === dispose
        && latest.length === snapshots.length
        && snapshots.every((item, index) => latest[index] === item.doc && item.doc.documentElement === item.root
          && item.doc.body === item.body && item.doc.location?.href === item.url);
    } catch { return false; }
  };
  const change = () => {
    if (!current()) { dispose(); return; }
    applyColorTheme(context, customThemes);
    for (const refresh of [...colorThemeSystemPresentations]) refresh();
  };
  const dispose = () => {
    if (disposed) return; disposed = true;
    media.removeEventListener('change', change);
    context?.scope?.signal.removeEventListener('abort', dispose);
    if (colorThemeSystemCleanup === dispose) colorThemeSystemCleanup = undefined;
  };
  colorThemeSystemCleanup = dispose;
  media.addEventListener('change', change);
  context?.scope?.signal.addEventListener('abort', dispose, { once: true });
}

export function applyColorTheme(context?: FeatureContext, customThemes: readonly CustomColorTheme[] = []): boolean {
  const url = context?.url ?? location.href;
  if (isColorThemeIncompatiblePage(url)) {
    cleanupColorThemeStyles();
    return false;
  }

  const resolvedTheme = resolveColorThemeForSettings(context?.settings, customThemes);
  const cssText = getColorThemeStyleText(resolvedTheme, customThemes, context);
  const targetDocuments = getColorThemeTargetDocuments(context);
  startColorThemeObserver(targetDocuments, resolvedTheme, cssText, url);
  bindColorThemeSystemMode(context, customThemes);
  return true;
}

function cleanupColorThemeStyles(context?: FeatureContext): void {
  const stopObserver = colorThemeObserverCleanup;
  // Equality guards become terminal before any potentially throwing resource.
  colorThemeObserverCleanup = undefined;
  const stopSystem = colorThemeSystemCleanup;
  colorThemeSystemCleanup = undefined;
  const targetDocuments = new Set<Document>([document, ...colorThemeDocuments]);
  colorThemeDocuments.clear();
  runColorThemeCleanupSteps([
    () => stopObserver?.(),
    () => stopSystem?.(),
    () => {
      try { const doc = context?.uiAdapter?.hostDocument; if (doc) targetDocuments.add(doc); }
      catch { /* Additional live target is unknown; captured documents remain owned. */ }
    },
    () => {
      try { const doc = context?.uiAdapter?.contentDocument; if (doc) targetDocuments.add(doc); }
      catch { /* Additional live target is unknown; captured documents remain owned. */ }
    },
    () => runColorThemeCleanupSteps([...targetDocuments].flatMap(targetDocument => [
      () => clearColorThemeDocumentArtifacts(targetDocument),
      () => cleanupFrameThemes(targetDocument),
    ])),
  ]);
}

let colorThemeInitialization: FeatureInitializationLifetime | undefined;
let colorThemeInitializationContext: FeatureContext | undefined;
const colorThemeInitializationRequests = new WeakMap<FeatureContext, FeatureInitializationLifetime>();

function cleanupOwnedColorTheme(context?: FeatureContext): void {
  runColorThemeCleanupSteps([
    () => cleanupColorThemeStyles(context),
    () => unmountColorThemeHeaderSwitcher(),
  ]);
}

export function cleanupColorTheme(context?: FeatureContext): void {
  const owner = colorThemeInitialization;
  colorThemeInitialization = undefined;
  colorThemeInitializationContext = undefined;
  owner?.retire();
  // No compound retry: the captured resources were attempted independently,
  // and an inaccessible native removal remains a failure for this caller.
  cleanupOwnedColorTheme(context);
}

async function initializeColorTheme(context: FeatureContext): Promise<void> {
  const lifetime = new FeatureInitializationLifetime(context);
  colorThemeInitialization?.retire();
  colorThemeInitialization = lifetime;
  colorThemeInitializationContext = context;
  colorThemeInitializationRequests.set(context, lifetime);
  lifetime.onRetire(() => {
    if (colorThemeInitialization !== lifetime) return;
    colorThemeInitialization = undefined;
    colorThemeInitializationContext = undefined;
    context.reportState?.('blocked', 'runtime-disposed');
    cleanupOwnedColorTheme();
  });
  if (!lifetime.current()) return;
  try {
    const library = await lifetime.wait(getColorThemeLibrary());
    if (colorThemeInitialization !== lifetime || !lifetime.current()) return;
    applyColorTheme(context, library.customThemes);
    if (!lifetime.current()) return;
    mountColorThemeHeaderSwitcher(context, library.customThemes);
    if (lifetime.current()) context.reportState?.('running');
  } catch (error) {
    const cancelled = !lifetime.current();
    lifetime.retire();
    if (cancelled) return;
    throw error;
  }
}

const entry: FeatureEntry = {
  onEnable: initializeColorTheme,
  onDisable(context) {
    const requested = colorThemeInitializationRequests.get(context);
    if (requested && requested !== colorThemeInitialization) { requested.retire(); return; }
    if (context.scope && colorThemeInitializationContext?.scope !== context.scope) return;
    cleanupColorTheme(context);
  },
  onPageLoad: initializeColorTheme,
};

export default entry;
