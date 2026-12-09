import { isComputedVisible } from '../dom/visible';

// Created roots/badges have explicit markers or generated IDs. Classes can be
// annotations on native nodes (theme, StockLens, etc.) and prove no ownership.
const OWNED_UI = '[id^="nsp-"], [data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-overlay-owner], [data-nsp-overlay-portal], [data-nsp-field-id-badge="1"]';
const NON_LABEL = 'script, style, noscript, template, button, input, select, textarea, [role="button"], [role="menu"], [role="listbox"], .uir-page-title-firstline a';
const BREADCRUMB_CONTAINERS = '#ns-breadcrumb, .breadcrumb';
const BREADCRUMBS = '#ns-breadcrumb a, .breadcrumb a';
const ACTIVE_NAVIGATION = '#ns-header-menu .active, .ns-menu-item.ns-active, .ns-menuitem-active';
const PAGE_TITLES = '.uir-page-title, h1.title_text, #div__title';

export type MenuPathSource = 'breadcrumb' | 'active-navigation' | 'page-title' | 'document-title' | 'fallback';
export interface MenuPathEvidence {
  text: string;
  source: MenuPathSource;
}

/** Purify a detached clone; qualification always uses the original owning document. */
function labelText(element: HTMLElement, nestedCandidates = ''): string {
  if (!isComputedVisible(element, OWNED_UI) || element.closest(NON_LABEL)) return '';
  const clone = element.cloneNode(true) as HTMLElement;
  const originals = element.querySelectorAll<HTMLElement>('*');
  const copies = clone.querySelectorAll<HTMLElement>('*');
  const excluded = `${NON_LABEL}, [role="menuitem"], ul, ol${nestedCandidates ? `, ${nestedCandidates}` : ''}`;
  originals.forEach((original, index) => {
    if (original.matches(excluded) || !isComputedVisible(original, OWNED_UI)) copies[index]?.remove();
  });
  return clone.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function firstPageTitle(doc: Document): string {
  for (const title of doc.querySelectorAll<HTMLElement>(PAGE_TITLES)) {
    const text = labelText(title, BREADCRUMB_CONTAINERS);
    if (text) return text;
  }
  return '';
}

/** Separate navigation regions cannot establish a joint hierarchy. */
function navigationParts(doc: Document, active: boolean): string[] {
  const selector = active ? ACTIVE_NAVIGATION : BREADCRUMBS;
  const groups = new Map<Element, string[]>();
  for (const element of doc.querySelectorAll<HTMLElement>(selector)) {
    if (!active && element.closest('[role="menuitem"]')) continue;
    const text = labelText(element, active ? ACTIVE_NAVIGATION : '');
    if (!text || text === '>' || text === '/') continue;
    let region: Element = element;
    if (active) {
      while (region.parentElement?.closest(ACTIVE_NAVIGATION)) region = region.parentElement.closest(ACTIVE_NAVIGATION)!;
      region = element.closest('#ns-header-menu') ?? region;
    } else {
      region = element.closest(BREADCRUMB_CONTAINERS)!;
    }
    const parts = groups.get(region) ?? [];
    parts.push(text);
    groups.set(region, parts);
  }
  return groups.size === 1 ? groups.values().next().value ?? [] : [];
}

/**
 * Reads a NetSuite navigation label without loading any feature entrypoint.
 * Shared callers such as the contextual toolbar must remain in the content
 * runtime's small core path even when Menu Path Copier is disabled.
 */
export function readMenuPathEvidence(
  doc: Document = document,
  fallback = 'NetSuite page',
): MenuPathEvidence {
  // Page-title actions are not breadcrumb evidence, even when visible.
  const parts = navigationParts(doc, false);
  if (parts.length > 0) {
    const pageTitle = firstPageTitle(doc);
    if (pageTitle && !parts.includes(pageTitle)) parts.push(pageTitle);
    return { text: parts.join(' > '), source: 'breadcrumb' };
  }

  // Read each active node's own label once; nested active nodes are read separately.
  const activeParts = navigationParts(doc, true);
  if (activeParts.length > 0) return { text: activeParts.join(' > '), source: 'active-navigation' };

  const domTitle = firstPageTitle(doc);
  if (domTitle) return { text: domTitle, source: 'page-title' };

  const cleanTitle = (doc.title || '').replace(/\s*-\s*NetSuite.*$/i, '').trim();
  return cleanTitle ? { text: cleanTitle, source: 'document-title' } : { text: fallback, source: 'fallback' };
}

/** Compatibility payload: no source prefix or reconstructed navigation history. */
export function extractMenuPath(doc: Document = document, fallback = 'NetSuite page'): string {
  return readMenuPathEvidence(doc, fallback).text;
}
