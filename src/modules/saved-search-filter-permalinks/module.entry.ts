import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { LifecycleScope } from '../../core/lifecycle-scope';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { OVERLAY_LANE, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import {
  SHARE_FILTER_BUTTON_SHADOW_CSS,
  ShareFilterButton,
} from './components/ShareFilterButton';
import {
  SHARE_FILTER_TOAST_SHADOW_CSS,
  ShareFilterToast,
} from './components/ShareFilterToast';

export const OWNER = 'saved-search-filter-permalinks';
export const CONTAINER_ID = 'nsp-ssfp-container';
export const QUERY_PARAM_NAME = 'rd_filter';

export interface SavedSearchFilterPayload {
  v: 1;
  searchId?: string;
  filters: Record<string, string | string[] | boolean>;
}

export const EXCLUDED_INPUT_NAMES = new Set([
  'whence',
  'e',
  'selectedtab',
  'cf',
  'siat',
  'siawhc',
  'sianv',
  'cmid',
  'scrollid',
  '_cl',
  '_c',
  'nlreqid',
  'refresh',
  '_ss',
  'session',
  'ts',
  't',
  'redirect',
  'origin',
  'form_key',
  'submitted',
  'itemtype',
  'style',
  'searchid',
]);

/**
 * Check if the provided URL represents a NetSuite saved search results page.
 */
export function isSavedSearchResultsPage(url: string): boolean {
  try {
    const parsed = new URL(url, location.href);
    if (/^\/app\/common\/search\/(?:savedsearchresults|adhocsearchresults)\.nl$/i.test(parsed.pathname)) {
      return true;
    }
    if (/^\/next\/search\//i.test(parsed.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates the structure and types of an unknown object as SavedSearchFilterPayload.
 * Prevents prototype pollution, oversized keys/values, and unsafe input.
 */
export function validateFilterPayload(data: unknown): data is SavedSearchFilterPayload {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return false;
  }

  const candidate = data as Record<string, unknown>;
  if (candidate.v !== 1) {
    return false;
  }

  if (candidate.searchId !== undefined) {
    if (typeof candidate.searchId !== 'string' || !/^[a-zA-Z0-9_\-.:]{1,64}$/.test(candidate.searchId)) {
      return false;
    }
  }

  if (typeof candidate.filters !== 'object' || candidate.filters === null || Array.isArray(candidate.filters)) {
    return false;
  }

  // Prevent prototype pollution or non-plain objects
  if (Object.getPrototypeOf(candidate.filters) !== Object.prototype && Object.getPrototypeOf(candidate.filters) !== null) {
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(candidate.filters, '__proto__')) {
    return false;
  }

  const entries = Object.entries(candidate.filters);
  if (entries.length > 200) {
    return false;
  }

  const safeKeyRegex = /^[a-zA-Z0-9_\-.:]{1,128}$/;
  for (const [key, val] of entries) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return false;
    }
    if (!safeKeyRegex.test(key)) {
      return false;
    }

    if (typeof val === 'string') {
      if (val.length > 4096) return false;
    } else if (typeof val === 'boolean') {
      // boolean is safe
    } else if (Array.isArray(val)) {
      if (val.length > 100) return false;
      for (const item of val) {
        if (typeof item !== 'string' || item.length > 1024) return false;
      }
    } else {
      return false;
    }
  }

  return true;
}

/**
 * Encode filter payload to Base64URL string.
 */
export function encodeFilterPayload(payload: SavedSearchFilterPayload): string {
  const json = JSON.stringify(payload);
  const utf8Bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < utf8Bytes.length; i++) {
    binary += String.fromCharCode(utf8Bytes[i]);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decode Base64URL string to SavedSearchFilterPayload with strict validation.
 */
export function decodeFilterPayload(raw: string): SavedSearchFilterPayload | null {
  try {
    if (!raw || typeof raw !== 'string' || raw.length > 65536) return null;
    let base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!validateFilterPayload(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Extract active filter values from the NetSuite saved search DOM.
 */
export function extractSearchFilterState(
  targetDoc: Document = document,
  currentUrl: string = location.href,
): SavedSearchFilterPayload {
  let searchId: string | undefined;
  try {
    const parsed = new URL(currentUrl, targetDoc.location?.href ?? location.href);
    const idParam = parsed.searchParams.get('searchid') || parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
      searchId = idParam;
    }
  } catch {
    // ignore
  }

  if (!searchId) {
    const idInput = targetDoc.querySelector<HTMLInputElement>('input[name="searchid"]');
    if (idInput?.value && /^[a-zA-Z0-9_-]+$/.test(idInput.value)) {
      searchId = idInput.value;
    }
  }

  const filters: Record<string, string | string[] | boolean> = {};

  const filterContainer =
    targetDoc.querySelector<HTMLElement>('.uir-filters-body') ||
    targetDoc.querySelector<HTMLFormElement>('form#searchfilters') ||
    targetDoc.querySelector<HTMLFormElement>('form#filterform');

  if (filterContainer) {
    const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
    const elements = filterContainer.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'select, input, textarea',
    );

    for (const el of Array.from(elements)) {
      if (el.closest(OWNED)) continue;
      const name = el.name || el.id;
      if (!name) continue;
      const lower = name.toLowerCase();
      if (EXCLUDED_INPUT_NAMES.has(lower) || lower.startsWith('inpt_')) continue;

      if (el instanceof (targetDoc.defaultView?.HTMLSelectElement ?? HTMLSelectElement)) {
        if (el.multiple) {
          const selected = Array.from(el.selectedOptions)
            .map((opt) => opt.value)
            .filter((v) => v && v !== '@NONE@');
          if (selected.length > 0) {
            filters[name] = selected;
          }
        } else if (el.value && el.value !== '@NONE@' && el.value.trim() !== '') {
          filters[name] = el.value;
        }
      } else if (el instanceof (targetDoc.defaultView?.HTMLInputElement ?? HTMLInputElement)) {
        const type = (el.type || 'text').toLowerCase();
        if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset' || type === 'file') {
          continue;
        }
        if (type === 'checkbox') {
          if (el.checked) {
            filters[name] = true;
          }
        } else if (type === 'radio') {
          if (el.checked && el.value) {
            filters[name] = el.value;
          }
        } else if (el.value && el.value.trim() !== '') {
          filters[name] = el.value.trim();
        }
      } else if (el instanceof (targetDoc.defaultView?.HTMLTextAreaElement ?? HTMLTextAreaElement)) {
        if (el.value && el.value.trim() !== '') {
          filters[name] = el.value.trim();
        }
      }
    }
  }

  return {
    v: 1,
    searchId,
    filters,
  };
}

/**
 * Reapply filter state values to NetSuite filter form elements with native event dispatch.
 */
export function applySearchFilterState(
  targetDoc: Document = document,
  payload: SavedSearchFilterPayload,
): number {
  if (!validateFilterPayload(payload)) {
    return 0;
  }

  let appliedCount = 0;
  const filterContainer =
    targetDoc.querySelector<HTMLElement>('.uir-filters-body') ||
    targetDoc.querySelector<HTMLFormElement>('form#searchfilters') ||
    targetDoc.querySelector<HTMLFormElement>('form#filterform') ||
    targetDoc;

  for (const [key, value] of Object.entries(payload.filters)) {
    let selector = `[name="${CSS.escape(key)}"], [id="${CSS.escape(key)}"]`;
    const elements = Array.from(filterContainer.querySelectorAll<HTMLElement>(selector));

    if (elements.length === 0) continue;

    for (const el of elements) {
      if (el instanceof HTMLSelectElement) {
        if (el.multiple && Array.isArray(value)) {
          let changed = false;
          for (const opt of Array.from(el.options)) {
            const shouldSelect = value.includes(opt.value);
            if (opt.selected !== shouldSelect) {
              opt.selected = shouldSelect;
              changed = true;
            }
          }
          if (changed) {
            dispatchChangeEvents(el);
            appliedCount++;
          }
        } else if (!Array.isArray(value) && typeof value !== 'boolean') {
          if (el.value !== String(value)) {
            el.value = String(value);
            dispatchChangeEvents(el);
            appliedCount++;
          }
        }

        // Check if there is an inpt_ companion input for NetSuite dropdowns
        const inptCompanion = targetDoc.querySelector<HTMLInputElement>(
          `input#inpt_${CSS.escape(key)}, input[name="inpt_${CSS.escape(key)}"]`,
        );
        if (inptCompanion && el.selectedOptions[0]) {
          inptCompanion.value = el.selectedOptions[0].text;
          dispatchChangeEvents(inptCompanion);
        }
      } else if (el instanceof HTMLInputElement) {
        const type = (el.type || 'text').toLowerCase();
        if (type === 'checkbox') {
          const targetChecked = Boolean(value);
          if (el.checked !== targetChecked) {
            el.checked = targetChecked;
            dispatchChangeEvents(el);
            appliedCount++;
          }
        } else if (type === 'radio') {
          if (el.value === String(value) && !el.checked) {
            el.checked = true;
            dispatchChangeEvents(el);
            appliedCount++;
          }
        } else {
          const strVal = String(value);
          if (el.value !== strVal) {
            el.value = strVal;
            dispatchChangeEvents(el);
            appliedCount++;
          }
        }
      } else if (el instanceof HTMLTextAreaElement) {
        const strVal = String(value);
        if (el.value !== strVal) {
          el.value = strVal;
          dispatchChangeEvents(el);
          appliedCount++;
        }
      }
    }
  }

  return appliedCount;
}

function dispatchChangeEvents(element: HTMLElement): void {
  const win = element.ownerDocument.defaultView || window;
  const EventCtor = win.Event;
  if (!EventCtor) return;

  element.dispatchEvent(new EventCtor('input', { bubbles: true }));
  element.dispatchEvent(new EventCtor('change', { bubbles: true }));
}

/**
 * Generate a permalink URL with the encoded filter payload.
 */
export function generateFilterPermalink(
  currentUrl: string,
  payload: SavedSearchFilterPayload,
): string {
  try {
    const url = new URL(currentUrl, location.href);
    const encoded = encodeFilterPayload(payload);
    url.searchParams.set(QUERY_PARAM_NAME, encoded);
    return url.toString();
  } catch {
    return currentUrl;
  }
}

/**
 * Extract filter payload from URL parameters or hash.
 */
export function extractFilterPayloadFromUrl(url: string): SavedSearchFilterPayload | null {
  try {
    const parsed = new URL(url, location.href);
    const queryParam = parsed.searchParams.get(QUERY_PARAM_NAME);
    if (queryParam) {
      return decodeFilterPayload(queryParam);
    }

    // Check hash (e.g. #rd_filter=... or #...&rd_filter=...)
    if (parsed.hash) {
      const hashStr = parsed.hash.replace(/^#/, '');
      const hashParams = new URLSearchParams(hashStr);
      const hashParam = hashParams.get(QUERY_PARAM_NAME);
      if (hashParam) {
        return decodeFilterPayload(hashParam);
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Copy permalink URL to the clipboard with fallback.
 */
export async function copyFilterPermalink(
  url: string,
  targetDoc: Document = document,
  signal?: AbortSignal,
  isCurrent: () => boolean = () => true,
): Promise<boolean> {
  if (signal?.aborted || !isCurrent()) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      // Fall back to execCommand
    }
  }

  if (signal?.aborted || !isCurrent()) return false;
  let textarea: HTMLTextAreaElement | undefined;
  const previousFocus = targetDoc.activeElement as HTMLElement | null;
  try {
    textarea = targetDoc.createElement('textarea');
    textarea.value = url;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    targetDoc.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    if (signal?.aborted || !isCurrent()) return false;
    return targetDoc.execCommand('copy');
  } catch {
    return false;
  } finally {
    const restoreFocus = textarea && targetDoc.activeElement === textarea;
    textarea?.remove();
    if (restoreFocus && previousFocus?.isConnected) {
      try { previousFocus.focus({ preventScroll: true }); } catch { /* Focus restoration must not turn a copy failure into an exception. */ }
    }
  }
}

// Active UI runtime state
let activeLease: NetSuitePlacementLease | undefined;
let activeToastSurface: ShadowSurface | undefined;
let activeToastRoot: Root | undefined;
let toastTimeout: ReturnType<typeof setTimeout> | undefined;
const copyScopes = new Set<LifecycleScope>();
let placementCopyScope: LifecycleScope | undefined;

function createFilterCopyScope(context: FeatureContext): LifecycleScope {
  const scope = new LifecycleScope();
  copyScopes.add(scope);
  scope.add(() => { copyScopes.delete(scope); });
  context.scope?.add(() => scope.dispose());
  return scope;
}

/** A copy owner never adopts a different search or replacement frame/document. */
function createFilterCopyCurrent(context: FeatureContext, owner: HTMLElement, targetDoc: Document, hostDoc: Document, scope: LifecycleScope): () => boolean {
  const ownerDocument = owner.ownerDocument;
  const documents = [...new Set([hostDoc, targetDoc, ownerDocument])];
  const roots = documents.map((doc) => doc.documentElement);
  const frames = new Map<Document, { element: Element; owner: Document; src: string | null; srcdoc: string | null }>();
  let invalid = false;
  try {
    for (const doc of documents) {
      let current = doc;
      const visited = new Set<Document>();
      while (current.defaultView?.frameElement) {
        if (visited.has(current)) throw new Error('Cyclic frame ownership');
        visited.add(current);
        const frame = current.defaultView.frameElement;
        frames.set(current, { element: frame, owner: frame.ownerDocument, src: frame.getAttribute('src'), srcdoc: frame.getAttribute('srcdoc') }); current = frame.ownerDocument;
      }
    }
  } catch { invalid = true; }
  const readUrl = (doc: Document): string | undefined => {
    try { const href = doc.location?.href; return href && href !== 'about:blank' ? new URL(href).href : undefined; }
    catch {
      // A protected content Location may use only its actual, still-owned frame.
      const frame = frames.get(doc)?.element;
      if (!frame || !('contentDocument' in frame) || frame.contentDocument !== doc) return undefined;
      const src = frame.getAttribute('src');
      return src ? new URL(src, frame.ownerDocument.location.href).href : undefined;
    }
  };
  let urls: (string | undefined)[] = [];
  let nativeIdentity: HTMLInputElement | null = null;
  let nativeIdentityValue: string | undefined;
  let nativeIdentityType: string | undefined;
  let trackNativeIdentity = false;
  const queryIdentities = (href: string): string[] => {
    const parsed = new URL(href);
    const values = [...parsed.searchParams.getAll('searchid'), ...parsed.searchParams.getAll('id')];
    if (values.some((value) => value !== '' && !/^[a-zA-Z0-9_-]+$/.test(value))) throw new Error('Invalid declared search identity');
    return values.filter((value) => value !== '');
  };
  const readNativeIdentity = (control: HTMLInputElement | null): string | undefined => {
    if (!control || /^(password|file|button|submit|reset|image)$/i.test(control.type)) return undefined;
    const value = control.value;
    return /^[a-zA-Z0-9_-]+$/.test(value) ? value : undefined;
  };
  try {
    urls = documents.map(readUrl);
    if (urls.some((value) => !value) || urls[documents.indexOf(hostDoc)] !== new URL(context.url).href
      || !isSavedSearchResultsPage(urls[documents.indexOf(targetDoc)]!)) invalid = true;
    if (!invalid) {
      const contentIdentities = queryIdentities(urls[documents.indexOf(targetDoc)]!);
      const contentUrl = new URL(urls[documents.indexOf(targetDoc)]!);
      // Match the extractor's first-value preference, including an empty first
      // duplicate. All declared nonempty identities still participate above.
      const effectiveIdentity = contentUrl.searchParams.get('searchid') || contentUrl.searchParams.get('id');
      const hostUrl = new URL(context.url);
      const effectiveHostIdentity = hostUrl.searchParams.get('searchid') || hostUrl.searchParams.get('id');
      if (!effectiveIdentity || !effectiveHostIdentity) {
        trackNativeIdentity = true;
        nativeIdentity = targetDoc.querySelector<HTMLInputElement>('input[name="searchid"]');
        nativeIdentityType = nativeIdentity?.type;
        if (nativeIdentity && /^(password|file|button|submit|reset|image)$/i.test(nativeIdentity.type)) invalid = true;
        nativeIdentityValue = readNativeIdentity(nativeIdentity);
      }
      const identities = [...queryIdentities(context.url), ...contentIdentities, ...(nativeIdentityValue ? [nativeIdentityValue] : [])];
      if (new Set(identities).size > 1) invalid = true;
    }
  } catch { invalid = true; }
  return () => {
    if (invalid || scope.signal.aborted || !owner.isConnected) return false;
    try {
      if (owner.ownerDocument !== ownerDocument) invalid = true;
      if (trackNativeIdentity && (targetDoc.querySelector('input[name="searchid"]') !== nativeIdentity
        || (nativeIdentity && (!nativeIdentity.isConnected || nativeIdentity.ownerDocument !== targetDoc || nativeIdentity.type !== nativeIdentityType))
        || readNativeIdentity(nativeIdentity) !== nativeIdentityValue)) invalid = true;
      if (context.uiAdapter && (context.uiAdapter.hostDocument !== hostDoc || context.uiAdapter.contentDocument !== targetDoc)) invalid = true;
      if (documents.some((doc, index) => doc.documentElement !== roots[index] || (doc.defaultView && doc.defaultView.document !== doc) || readUrl(doc) !== urls[index])) invalid = true;
      for (const [doc, original] of frames) {
        const frame = original.element;
        if (!frame.isConnected || frame.ownerDocument !== original.owner || frame.getAttribute('src') !== original.src
          || frame.getAttribute('srcdoc') !== original.srcdoc || !('contentDocument' in frame) || frame.contentDocument !== doc) invalid = true;
      }
    } catch { invalid = true; }
    return !invalid;
  };
}

function mountFilterCopyButton(root: Root, owner: HTMLElement, context: FeatureContext, scope: LifecycleScope,
  targetDoc: Document, hostDoc: Document, currentUrl: string, copied: (count: number) => void): void {
  const isCurrent = createFilterCopyCurrent(context, owner, targetDoc, hostDoc, scope);
  let filterCount = Object.keys(extractSearchFilterState(targetDoc, currentUrl).filters).length;
  let disabled = false;
  const render = () => root.render(React.createElement(ShareFilterButton, { onShare: share, signal: scope.signal, filterCount, disabled }));
  const refresh = () => {
    if (scope.signal.aborted) return;
    const valid = isCurrent();
    const nextCount = valid ? Object.keys(extractSearchFilterState(targetDoc, currentUrl).filters).length : filterCount;
    if (nextCount !== filterCount || disabled !== !valid) { filterCount = nextCount; disabled = !valid; render(); }
  };
  async function share(): Promise<boolean> {
    if (!isCurrent()) { refresh(); return false; }
    const payload = extractSearchFilterState(targetDoc, currentUrl);
    refresh();
    const permalink = generateFilterPermalink(currentUrl, payload);
    const success = await copyFilterPermalink(permalink, hostDoc, scope.signal, isCurrent);
    if (!success || !isCurrent()) return false;
    copied(Object.keys(payload.filters).length);
    return true;
  }
  const nativeEvent = (event: Event) => {
    const element = event.target as Element | null;
    if (!element?.closest || element.closest('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]')) return;
    if (event.type === 'reset') {
      const body = targetDoc.querySelector('.uir-filters-body, form#searchfilters, form#filterform');
      if (element.tagName !== 'FORM' || !body || !(element === body || element.contains(body))) return;
      scope.timeout(() => { if (!event.defaultPrevented) refresh(); }, 0);
    } else {
      if (!element.closest('.uir-filters-body, form#searchfilters, form#filterform')) return;
      refresh();
    }
  };
  scope.listen(targetDoc, 'input', nativeEvent, true);
  scope.listen(targetDoc, 'change', nativeEvent, true);
  scope.listen(targetDoc, 'reset', nativeEvent, true);
  for (const doc of new Set([targetDoc, hostDoc])) if (doc.defaultView) {
    scope.listen(doc.defaultView, 'popstate', refresh);
    scope.listen(doc.defaultView, 'hashchange', refresh);
  }
  flushSync(render);
}

export function closeActiveToast(): void {
  if (toastTimeout) {
    clearTimeout(toastTimeout);
    toastTimeout = undefined;
  }
  if (activeToastRoot) {
    try {
      activeToastRoot.unmount();
    } catch {
      // ignore
    }
    activeToastRoot = undefined;
  }
  if (activeToastSurface) {
    activeToastSurface.destroy();
    activeToastSurface = undefined;
  }
}

export function showFilterToast(
  options: {
    type: 'copied' | 'applied';
    title: string;
    message: string;
    filterCount?: number;
    hostDoc?: Document;
  },
): void {
  closeActiveToast();

  const hostDoc = options.hostDoc || document;
  const surface = createShadowSurface({
    document: hostDoc,
    owner: OWNER,
    slot: 'filter-toast',
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.bottomEnd,
    css: SHARE_FILTER_TOAST_SHADOW_CSS,
    onRequestClose: closeActiveToast,
  });

  activeToastSurface = surface;
  const root = createRoot(surface.root);
  activeToastRoot = root;

  flushSync(() => {
    root.render(
      React.createElement(ShareFilterToast, {
        type: options.type,
        title: options.title,
        message: options.message,
        filterCount: options.filterCount,
        onClose: closeActiveToast,
      }),
    );
  });

  toastTimeout = setTimeout(() => {
    closeActiveToast();
  }, 3500);
}

function mountPlacement(context: FeatureContext): void {
  void placementCopyScope?.dispose();
  placementCopyScope = undefined;
  closeActiveToast();
  if (activeLease) {
    activeLease.dispose();
    activeLease = undefined;
  }

  const targetDoc = context.uiAdapter?.contentDocument ?? document;
  const hostDoc = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? targetDoc;
  const currentUrl = context.url || location.href;

  if (!isSavedSearchResultsPage(currentUrl)) {
    context.reportState?.('not-applicable');
    return;
  }

  // 1. Auto-apply permalink filters if rd_filter is present in URL
  const incomingPayload = extractFilterPayloadFromUrl(currentUrl);
  if (incomingPayload) {
    const applied = applySearchFilterState(targetDoc, incomingPayload);
    if (applied > 0) {
      showFilterToast({
        type: 'applied',
        title: 'Filtered View Applied',
        message: `${applied} filter${applied > 1 ? 's' : ''} restored from permalink.`,
        filterCount: applied,
        hostDoc,
      });
    }
  }

  // 2. Inject "Share Filtered View" button into search.results (toolbar variant)
  const copyScope = createFilterCopyScope(context);
  placementCopyScope = copyScope;
  activeLease = createNetSuitePlacementLease({
    anchorId: 'search.results',
    variantId: 'toolbar',
    ownerId: 'saved-search-filter-permalinks',
    placement: 'append',
    priority: 15,
    context: () => resolveNetSuitePageContext(targetDoc, { hostUrl: currentUrl }),
    createElement: (doc) => {
      const host = doc.createElement('span');
      host.id = CONTAINER_ID;
      host.setAttribute('data-nsp-injected', OWNER);
      host.style.display = 'inline-block';
      host.style.verticalAlign = 'middle';

      const shadow = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = SHARE_FILTER_BUTTON_SHADOW_CSS;
      shadow.appendChild(style);

      const root = createRoot(shadow);
      copyScope.add(() => { root.unmount(); });

      mountFilterCopyButton(root, host, context, copyScope, targetDoc, hostDoc, currentUrl, (filterCount) => {
        showFilterToast({
          type: 'copied',
          title: 'Permalink Copied!',
          message: filterCount > 0
            ? `Link with ${filterCount} active filter${filterCount > 1 ? 's' : ''} copied to clipboard.`
            : 'Search permalink copied to clipboard.',
          filterCount,
          hostDoc,
        });
      });

      return host;
    },
    signal: context.scope?.signal,
    onAvailability: (availability) => {
      if (availability === 'available') context.reportState?.('running');
      else if (availability === 'unsupported') context.reportState?.('not-applicable');
    },
  });

  context.scope?.add(() => {
    closeActiveToast();
    if (activeLease) {
      activeLease.dispose();
      activeLease = undefined;
    }
  });
}

export const entry: FeatureEntry = {
  onEnable: mountPlacement,
  onPageLoad: mountPlacement,
  onDisable(context?: FeatureContext) {
    for (const scope of copyScopes) void scope.dispose();
    closeActiveToast();
    if (activeLease) {
      activeLease.dispose();
      activeLease = undefined;
    }
  },
  async renderPanel(container: HTMLElement, context: FeatureContext, _helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDoc = container.ownerDocument;
    const targetDoc = context.uiAdapter?.contentDocument ?? ownerDoc;
    const hostDoc = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? ownerDoc;
    const currentUrl = context.url || location.href;

    const root = createRoot(container);
    const copyScope = createFilterCopyScope(context);
    copyScope.add(() => { root.unmount(); });

    mountFilterCopyButton(root, container, context, copyScope, targetDoc, hostDoc, currentUrl, (filterCount) => {
      showFilterToast({
        type: 'copied',
        title: 'Permalink Copied!',
        message: filterCount > 0
          ? `Link with ${filterCount} filter${filterCount > 1 ? 's' : ''} copied.`
          : 'Search permalink copied.',
        filterCount,
        hostDoc,
      });
      _helpers.close?.();
    });
  },
};

export default entry;
