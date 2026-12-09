import type { FeatureContext } from '../../core/feature-contract';
import { defineLifecycle } from '../../platform/contracts';

export type NavigationPresetKey = 'custom' | 'developer' | 'finance' | 'minimal';

export const NAVIGATION_PRESETS: Record<NavigationPresetKey, readonly string[]> = {
  custom: [],
  developer: ['marketing', 'commerce', 'support', 'leads'],
  finance: ['customization', 'marketing', 'support', 'leads'],
  minimal: ['activities', 'documents', 'customization', 'marketing', 'commerce', 'support'],
};

export interface NavManagerSettings {
  compactMode?: boolean;
  hiddenTabsList?: string;
  preset?: NavigationPresetKey | string;
  [key: string]: unknown;
}

export interface NavigationTabInfo {
  id: string;
  label: string;
  element: HTMLElement;
  isHidden: boolean;
}

/**
 * Robustly inspects header navigation tabs across NetSuite Classic,
 * Redwood (Horizon), and Next navigation layouts.
 */
export function scanNavigationTabs(doc: Document = document): NavigationTabInfo[] {
  const tabs: NavigationTabInfo[] = [];
  const seenIds = new Set<string>();

  const primaryContainerSelectors = [
    '#ns-header-menu-main > ul > li',
    '#ns-header-menu > ul > li',
    '.ns-header-menu-main > ul > li',
    '[data-widget="Navigation"] [role="tab"]',
    '[data-widget="Navigation"] button',
    'nav[role="navigation"] ul > li',
    '#ns_navigation > ul > li',
    '.uir-global-header-menu > ul > li',
    'div.ns-menu-main > ul > li',
  ];

  for (const selector of primaryContainerSelectors) {
    const elements = Array.from(doc.querySelectorAll<HTMLElement>(selector));
    if (elements.length > 0) {
      for (const el of elements) {
        // Skip utility elements (search bar, profile/account widgets)
        if (
          el.classList.contains('ns-search') ||
          el.id === 'ns-search' ||
          el.getAttribute('data-widget') === 'Search' ||
          el.querySelector('input[type="search"], input.uir-search-input')
        ) {
          continue;
        }

        const anchor = el.querySelector<HTMLAnchorElement>('a') ?? el;
        const rawText = (anchor.textContent || el.textContent || '').trim().replace(/\s+/g, ' ');
        if (!rawText || rawText.length < 2 || rawText.length > 60) continue;

        const normalizedId = rawText.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (!normalizedId || seenIds.has(normalizedId)) continue;
        seenIds.add(normalizedId);

        tabs.push({
          id: normalizedId,
          label: rawText,
          element: el,
          isHidden: el.dataset.nspNavHidden === 'true' || el.style.display === 'none',
        });
      }
      if (tabs.length > 0) break;
    }
  }

  return tabs;
}

export function parseHiddenTabPatterns(hiddenList?: string): string[] {
  if (!hiddenList || typeof hiddenList !== 'string') return [];
  return hiddenList
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export interface NavigationFilterResult {
  dispose: () => void;
  hiddenCount: number;
  compactApplied: boolean;
}

/**
 * Applies reversible non-destructive CSS/style filtering to header menu tabs.
 */
export function applyNavigationFilter(
  doc: Document = document,
  settings: NavManagerSettings = {},
): NavigationFilterResult {
  const presetKey = ((settings.preset as NavigationPresetKey) || 'custom');
  const presetPatterns = NAVIGATION_PRESETS[presetKey] ?? [];
  const manualPatterns = parseHiddenTabPatterns(settings.hiddenTabsList);
  const hiddenPatterns = [...new Set([...presetPatterns, ...manualPatterns])];
  const isCompact = settings.compactMode === true;
  const tabs = scanNavigationTabs(doc);

  const restoredStyles: Array<() => void> = [];
  let hiddenCount = 0;

  for (const tab of tabs) {
    const shouldHide = hiddenPatterns.some((pattern) => {
      const lowerLabel = tab.label.toLowerCase();
      const lowerId = tab.id.toLowerCase();
      return (
        lowerId === pattern ||
        lowerLabel === pattern ||
        lowerLabel.includes(pattern) ||
        lowerId.includes(pattern)
      );
    });

    if (shouldHide) {
      const prevDisplay = tab.element.style.display;
      tab.element.style.display = 'none';
      tab.element.dataset.nspNavHidden = 'true';
      hiddenCount++;

      restoredStyles.push(() => {
        tab.element.style.display = prevDisplay;
        delete tab.element.dataset.nspNavHidden;
      });
    }

    if (isCompact) {
      const target = tab.element.querySelector<HTMLElement>('a') ?? tab.element;
      const prevPadL = target.style.paddingLeft;
      const prevPadR = target.style.paddingRight;
      target.style.paddingLeft = '6px';
      target.style.paddingRight = '6px';

      restoredStyles.push(() => {
        target.style.paddingLeft = prevPadL;
        target.style.paddingRight = prevPadR;
      });
    }
  }

  return {
    dispose: () => {
      for (const restore of restoredStyles) {
        restore();
      }
    },
    hiddenCount,
    compactApplied: isCompact && tabs.length > 0,
  };
}

/**
 * Interactive inspection and management panel for Command Center / Workbench.
 */
export function renderNavManagerPanel(
  container: HTMLElement,
  doc: Document = container.ownerDocument,
  settings: NavManagerSettings = {},
): void {
  const panelDoc = container.ownerDocument;
  const root = panelDoc.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;gap:12px;padding:8px;font-family:sans-serif;font-size:13px;color:#1e293b;';

  const title = panelDoc.createElement('div');
  title.style.cssText = 'font-weight:600;font-size:14px;color:#0f172a;';
  title.textContent = 'Navigation Manager (Header Menu Tabs)';
  root.appendChild(title);

  const tabs = scanNavigationTabs(doc);
  if (tabs.length === 0) {
    const empty = panelDoc.createElement('div');
    empty.style.cssText = 'color:#64748b;font-style:italic;';
    empty.textContent = 'No standard NetSuite navigation tabs detected on this page.';
    root.appendChild(empty);
    container.replaceChildren(root);
    return;
  }

  const desc = panelDoc.createElement('div');
  desc.style.cssText = 'color:#64748b;font-size:12px;';
  desc.textContent = `Found ${tabs.length} navigation tabs. Tabs matching hidden list will be hidden cleanly without modifying native scripts.`;
  root.appendChild(desc);

  const list = panelDoc.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:6px;padding:8px;background:#f8fafc;';

  for (const tab of tabs) {
    const item = panelDoc.createElement('div');
    item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:4px 8px;background:#ffffff;border:1px solid #e2e8f0;border-radius:4px;';

    const labelWrap = panelDoc.createElement('div');
    labelWrap.style.cssText = 'display:flex;align-items:center;gap:8px;';

    const tabLabel = panelDoc.createElement('span');
    tabLabel.style.fontWeight = '500';
    tabLabel.textContent = tab.label;

    const tabId = panelDoc.createElement('span');
    tabId.style.cssText = 'color:#94a3b8;font-size:11px;font-family:monospace;';
    tabId.textContent = `[${tab.id}]`;

    labelWrap.append(tabLabel, tabId);

    const statusBadge = panelDoc.createElement('span');
    statusBadge.style.cssText = 'font-size:11px;padding:2px 6px;border-radius:3px;';
    if (tab.isHidden) {
      statusBadge.style.cssText += 'background:#fee2e2;color:#991b1b;';
      statusBadge.textContent = 'Hidden';
    } else {
      statusBadge.style.cssText += 'background:#dcfce7;color:#166534;';
      statusBadge.textContent = 'Visible';
    }

    item.append(labelWrap, statusBadge);
    list.appendChild(item);
  }

  root.appendChild(list);
  container.replaceChildren(root);
}

export function injectNavManager(
  doc: Document = document,
  settings?: Record<string, unknown>,
): { dispose: () => void } | undefined {
  const filter = applyNavigationFilter(doc, settings as NavManagerSettings);
  return {
    dispose: () => filter.dispose(),
  };
}

export default defineLifecycle({
  page(context: FeatureContext) {
    if (!context.uiAdapter?.supports('content-document')) return;
    const doc = context.uiAdapter.contentDocument ?? document;
    const controller = injectNavManager(doc, context.settings);
    return controller ? () => controller.dispose() : undefined;
  },
});
