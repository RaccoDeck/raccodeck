import { runBundleDropdownOperation } from '../../core/page-bridge/page-write-runner';
import { registerBundleDropdownRuntime, reserveBundleDropdownSnapshot } from '../../core/write/bundle-dropdown-authorization';
import type { BundleDropdownOperation, BundleDropdownStateResult } from '../../core/page-bridge/bundle-dropdown-contract';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { FeatureInitializationLifetime } from '../../core/netsuite/feature-initialization-lifetime';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';

export const TARGET_NAME = 'bundlefilter';
export const SELECT_ATTR = 'data-nsp-bundle-dropdown-enhancer';
export const NL_REBUILT_ATTR = 'data-nsp-rebuilt';
export const ORIG_OPTIONS_ATTR = 'data-nsp-orig-options';
export const SEARCH_BOUND_ATTR = 'data-nsp-search-bound';
export const POPUP_BOUND_ATTR = 'data-nsp-popup-bound';
export const ORIGINAL_TEXT_ATTR = 'data-nsp-orig-text';
export const STYLE_ID = 'nsp-bundle-dropdown-enhancer-style';

export const STORAGE_KEY_CACHE = 'nsp_bundle_name_cache';
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const BRIDGE_URL = '/app/common/scripting/PlatformClientScriptHandler.nl';
export const BUNDLE_LIST_URL =
  '/app/bundler/bundlelist.nl?type=I&sortcol=bundlename&pdf=T&size=2000&showall=T';

export interface BundleCacheEntry {
  name: string;
  timestamp: number;
}

export interface DropdownOption {
  text: string;
  value: string;
  _num?: number;
  [key: string]: unknown;
}

let activeBundleMap: Record<string, string> = {};
let bundleFetchPromise: Promise<Record<string, string>> | null = null;
const originalOptions = new Map<HTMLSelectElement, HTMLOptionElement[]>();
const originalTitles = new Map<HTMLOptionElement, string | null>();
interface DropdownSession {
  scope: LifecycleScope;
  current(): boolean;
  names: Record<string, string>;
  generation: string; marker: HTMLElement; binding?: NativeBinding; busy?: Promise<void>; nativeAvailable: boolean; releaseUrl?: string;
}
const sessions = new Map<Document, DropdownSession>();
interface OwnedStyle { before: string; priority: string; applied: string; appliedPriority: string; previous?: { value: string; priority: string } }
const ownedStyles = new Map<HTMLElement, Map<string, OwnedStyle>>();
const ownedAttributes = new Map<HTMLElement, Map<string, { before: string | null; applied: string | null; previous?: string | null }>>();
const ownedTexts = new Map<HTMLElement, { before: Node[]; applied: Node[]; previous?: Node[] }>();
const rowOrders = new Map<HTMLElement, { before: HTMLElement[]; applied: HTMLElement[] }>();
const popupRows = new Map<HTMLElement, HTMLElement[]>();
const ownedStyleNodes = new Map<Document, { node: HTMLStyleElement; text: string }>();
interface NativeBinding { input: HTMLInputElement; controllerId: string; result?: BundleDropdownStateResult; popup?: HTMLElement; viewRows?: { node: HTMLElement; index: number }[]; viewOrder?: number[]; viewLabels?: string[] }
const ownedValues = new Map<HTMLInputElement, { before: string; applied: string }>();
const barControllers = new Map<HTMLElement, AbortController>();
const ownedBars = new Map<HTMLElement, HTMLElement>();
const ownedNoMatches = new Map<HTMLElement, HTMLElement>();
const ownedActiveClasses = new Map<HTMLElement, { before: boolean; applied: boolean; previous?: boolean }>();
let viewSequence = 0;
const pendingCleanups = new Map<Document, Promise<unknown>>();
const initializationRequests = new Map<Document, FeatureInitializationLifetime>();
const initializationContexts = new WeakMap<FeatureContext, FeatureInitializationLifetime>();
const initializationScopes = new WeakMap<LifecycleScope, FeatureInitializationLifetime>();
const pendingScopeDisposals = new Map<Document, Promise<void>>();
const adapterDocuments = new WeakMap<object, Document>();
const originalOptionTexts = new Map<HTMLOptionElement, { before: string; applied: string }>();
let sessionSequence = 0;

function currentOwnedStyle(element: HTMLElement, property: string, state: OwnedStyle): boolean {
  return [{ value: state.applied, priority: state.appliedPriority }, state.previous].some(value => value
    && element.style.getPropertyValue(property) === value.value && element.style.getPropertyPriority(property) === value.priority);
}

function setOwnedStyle(element: HTMLElement, property: string, value: string): void {
  let styles = ownedStyles.get(element);
  if (!styles) ownedStyles.set(element, styles = new Map());
  const owned = styles.get(property);
  if (owned && (element.style.getPropertyValue(property) !== owned.applied || element.style.getPropertyPriority(property) !== owned.appliedPriority)) return;
  if (!styles.has(property)) styles.set(property, {
    before: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property), applied: value, appliedPriority: '',
  });
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
  styles.get(property)!.applied = element.style.getPropertyValue(property);
  styles.get(property)!.appliedPriority = element.style.getPropertyPriority(property);
}
function setOwnedAttribute(element: HTMLElement, name: string, value: string | null): void {
  let attributes = ownedAttributes.get(element);
  if (!attributes) ownedAttributes.set(element, attributes = new Map());
  const owned = attributes.get(name);
  if (owned && element.getAttribute(name) !== owned.applied) return;
  if (!attributes.has(name)) attributes.set(name, { before: element.getAttribute(name), applied: value });
  if (element.getAttribute(name) !== value) {
    if (value === null) element.removeAttribute(name); else element.setAttribute(name, value);
  }
  attributes.get(name)!.applied = value;
}
function setOwnedNodes(element: HTMLElement, nodes: Node[]): void {
  const state = ownedTexts.get(element);
  if (state && (element.childNodes.length !== state.applied.length || state.applied.some((node, i) => element.childNodes[i] !== node))) return;
  if (!state) ownedTexts.set(element, { before: Array.from(element.childNodes), applied: [] });
  element.replaceChildren(...nodes); ownedTexts.get(element)!.applied = nodes;
}
function setOwnedText(element: HTMLElement, value: string): void {
  if (element.textContent !== value || element.querySelector('mark.nsp-bundle-match')) setOwnedNodes(element, [element.ownerDocument.createTextNode(value)]);
}
function optionRows(popup: HTMLElement): HTMLElement[] {
  return (popupRows.get(popup) ?? Array.from(popup.children).filter((node): node is HTMLElement => node instanceof HTMLElement))
    .filter(node => popup.contains(node) && !node.classList.contains('nsp-dropdown-search-bar') && !node.classList.contains('nsp-no-match-msg'));
}
function setActiveClass(element: HTMLElement, active: boolean): void {
  if (!ownedActiveClasses.has(element)) ownedActiveClasses.set(element, { before: element.classList.contains('nsp-active-option'), applied: active });
  element.classList.toggle('nsp-active-option', active); ownedActiveClasses.get(element)!.applied = active;
}
function schedule(doc: Document, callback: () => void, delay: number, signal?: AbortSignal): void {
  const win = doc.defaultView;
  if (!win) return;
  const current = () => !signal?.aborted && (sessions.get(doc)?.current() ?? true);
  if (!current()) return;
  const timer = win.setTimeout(() => { if (current()) callback(); }, delay);
  const cancel = () => win.clearTimeout(timer);
  signal?.addEventListener('abort', cancel, { once: true });
  sessions.get(doc)?.scope.add(() => { cancel(); signal?.removeEventListener('abort', cancel); });
}

export function parseNumericId(value: string | number | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  if (!str) return null;
  const upper = str.toUpperCase();
  if (upper === 'BLANK' || upper === '-1' || upper === 'NONE' || upper === 'ALL') return null;

  // Pure digits
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }

  // Matches BUNDLE_12345, Bundle 12345, BUNDLE-12345, 12345 – Name, etc.
  const match = /(?:Bundle[_\s-]*)?(\d+)/i.exec(str);
  if (match) {
    const num = Number(match[1]);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

export function readBundleCache(storage: Storage = localStorage): Record<string, string> {
  try {
    const raw = storage.getItem(STORAGE_KEY_CACHE);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BundleCacheEntry>;
    const now = Date.now();
    const valid: Record<string, string> = {};
    for (const [id, entry] of Object.entries(parsed)) {
      if (entry && entry.name && entry.timestamp && now - entry.timestamp < CACHE_TTL_MS) {
        valid[id] = entry.name;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

export function writeBundleCache(
  bundles: Record<string, string>,
  storage: Storage = localStorage,
): void {
  try {
    const existing = readBundleCache(storage);
    const merged = { ...existing, ...bundles };
    const now = Date.now();
    const payload: Record<string, BundleCacheEntry> = {};
    for (const [id, name] of Object.entries(merged)) {
      payload[id] = { name, timestamp: now };
    }
    storage.setItem(STORAGE_KEY_CACHE, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function parseInstalledBundlesBridge(data: unknown): Record<string, string> {
  if (!data || typeof data !== 'object') return {};
  const root = data as Record<string, unknown>;
  if (root.result === 'error') return {};

  const list = Array.isArray(data)
    ? data
    : Array.isArray(root.result)
      ? root.result
      : Array.isArray((root.result as Record<string, unknown> | undefined)?.result)
        ? ((root.result as Record<string, unknown>).result as unknown[])
        : null;

  if (!Array.isArray(list)) return {};

  const map: Record<string, string> = {};
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const id = String(b.id ?? b.bundleId ?? '').trim();
    const name = String(b.name ?? b.bundleName ?? b.displayName ?? '').trim();
    if (id && name && /^\d+$/.test(id)) {
      map[id] = name;
    }
  }
  return map;
}

export function parseBundleListHtml(html: string): Record<string, string> {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const map: Record<string, string> = {};
    doc.querySelectorAll('tr[id^="row"], tr.uir-list-row-tr').forEach((tr) => {
      // Strategy 1: Check link hrefs for id query parameter (NetSuite detail links)
      const links = Array.from(tr.querySelectorAll('a'));
      for (const link of links) {
        const href = link.getAttribute('href') || '';
        const match = /[?&]id=(\d+)/i.exec(href);
        const linkText = link.textContent?.trim() || '';
        if (match && linkText && linkText.toLowerCase() !== 'view' && linkText.toLowerCase() !== 'edit' && linkText.toLowerCase() !== 'update') {
          map[match[1]] = linkText;
          return;
        }
      }

      const children = Array.from(tr.children);
      if (children.length < 2) return;
      const idCol = children[2]?.textContent?.trim() || '';
      const nameCol = children[1]?.textContent?.trim() || '';
      if (/^\d+$/.test(idCol) && nameCol && nameCol.toLowerCase() !== 'view') {
        map[idCol] = nameCol;
        return;
      }
      const idCol3 = children[3]?.textContent?.trim() || '';
      if (/^\d+$/.test(idCol3) && children[2]?.textContent?.trim()) {
        const cand = children[2].textContent!.trim();
        if (cand.toLowerCase() !== 'view') {
          map[idCol3] = cand;
          return;
        }
      }
      const idCandidate = children.find((c) => /^\d{3,}$/.test(c.textContent?.trim() || ''))?.textContent?.trim();
      const linkCandidate = links.find((l) => {
        const t = l.textContent?.trim().toLowerCase() || '';
        return t && t !== 'view' && t !== 'edit' && t !== 'update';
      })?.textContent?.trim();
      if (idCandidate && linkCandidate) {
        map[idCandidate] = linkCandidate;
      }
    });
    return map;
  } catch {
    return {};
  }
}

export async function fetchBundleList(
  fetchFn: typeof fetch = fetch,
  storage: Storage = localStorage,
  lifecycle?: { signal: AbortSignal; current: () => boolean },
): Promise<Record<string, string>> {
  const current = () => !lifecycle || (!lifecycle.signal.aborted && lifecycle.current());
  if (!current()) return {};
  if (!lifecycle && bundleFetchPromise) return bundleFetchPromise;

  const pending = (async () => {
    // 1. Check persistent cache
    const cached = readBundleCache(storage);
    if (Object.keys(cached).length > 0) {
      activeBundleMap = cached;
      return cached;
    }

    // 2. Try JSON RPC bridge (fast & clean)
    try {
      const res = await fetchFn(BRIDGE_URL, {
        signal: lifecycle?.signal,
        method: 'POST',
        credentials: 'include',
        headers: {
          accept: '*/*',
          'content-type': 'application/json',
          nsxmlhttprequest: 'NSXMLHttpRequest',
        },
        body: JSON.stringify({
          method: 'remoteObject.bridgeCall',
          params: ['suiteAppInfoBridge', 'listInstalledBundles', '[null]'],
        }),
      });
      if (!current()) return {};
      if (res.ok) {
        const data = await res.json();
        if (!current()) return {};
        const map = parseInstalledBundlesBridge(data);
        if (Object.keys(map).length > 0) {
          writeBundleCache(map, storage);
          activeBundleMap = map;
          return map;
        }
      }
    } catch {
      // Fallback to HTML scrape
    }

    if (!current()) return {};

    // 3. Fallback to HTML scrape of bundlelist.nl
    try {
      const res = await fetchFn(BUNDLE_LIST_URL, {
        signal: lifecycle?.signal,
        credentials: 'include',
      });
      if (!current()) return {};
      if (res.ok) {
        const html = await res.text();
        if (!current()) return {};
        const map = parseBundleListHtml(html);
        if (Object.keys(map).length > 0) {
          writeBundleCache(map, storage);
          activeBundleMap = map;
          return map;
        }
      }
    } catch {
      // Ignore network errors
    }

    return current() && !lifecycle ? activeBundleMap : {};
  })();

  if (!lifecycle) bundleFetchPromise = pending;
  return pending;
}

export function injectBundleDropdownStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    /* Visible input textbox (inpt_bundlefilter) */
    input[name="inpt_${TARGET_NAME}"],
    input#inpt_${TARGET_NAME},
    [data-name="${TARGET_NAME}"] input.dropdownInput,
    .ns-dropdown[data-name="${TARGET_NAME}"] input {
      min-width: 320px !important;
      width: 340px !important;
      text-align: left !important;
      box-sizing: border-box !important;
    }

    /* Container wrapper */
    [data-name="${TARGET_NAME}"],
    [data-name="${TARGET_NAME}"] .dropdownSpan,
    .ns-dropdown[data-name="${TARGET_NAME}"] {
      min-width: 340px !important;
      display: inline-block !important;
    }

    /* Dropdown popup list */
    [data-nsp-dropdown-popup="${TARGET_NAME}"],
    [data-name="${TARGET_NAME}"] .dropdownDiv,
    .ns-dropdown[data-name="${TARGET_NAME}"] .dropdownDiv,
    div.dropdownDiv[id*="${TARGET_NAME}"] {
      min-width: 360px !important;
      width: max-content !important;
      max-width: 650px !important;
      text-align: left !important;
      box-sizing: border-box !important;
    }

    [data-nsp-dropdown-popup="${TARGET_NAME}"] div:not(.nsp-dropdown-search-bar):not(.nsp-dropdown-search-bar *),
    [data-name="${TARGET_NAME}"] .dropdownDiv div:not(.nsp-dropdown-search-bar):not(.nsp-dropdown-search-bar *),
    .ns-dropdown[data-name="${TARGET_NAME}"] .dropdownDiv div:not(.nsp-dropdown-search-bar):not(.nsp-dropdown-search-bar *),
    div.dropdownDiv[id*="${TARGET_NAME}"] div:not(.nsp-dropdown-search-bar):not(.nsp-dropdown-search-bar *) {
      text-align: left !important;
      padding-right: 10px !important;
      padding-left: 10px !important;
      white-space: nowrap !important;
      box-sizing: border-box !important;
    }

    /* Sticky search bar inside dropdown popup */
    .nsp-dropdown-search-bar {
      position: sticky !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      background: #ffffff !important;
      z-index: 10 !important;
      padding: 6px 8px !important;
      border-bottom: 1px solid #d9d9d9 !important;
      display: flex !important;
      align-items: center !important;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.06) !important;
      box-sizing: border-box !important;
      cursor: default !important;
      user-select: text !important;
      -webkit-user-select: text !important;
    }

    .nsp-dropdown-search-bar * {
      user-select: text !important;
      -webkit-user-select: text !important;
    }

    .nsp-dropdown-search-input {
      flex: 1 !important;
      min-width: 0 !important;
      border: 1px solid #c4cdd5 !important;
      border-radius: 4px !important;
      padding: 4px 8px !important;
      font-size: 12px !important;
      color: #161514 !important;
      outline: none !important;
      box-sizing: border-box !important;
      text-align: left !important;
      background: #ffffff !important;
      cursor: text !important;
      pointer-events: auto !important;
    }

    .nsp-dropdown-search-input:focus {
      border-color: #0263e0 !important;
      box-shadow: 0 0 0 1px #0263e0 !important;
    }

    /* Search match highlighting */
    mark.nsp-bundle-match {
      background-color: rgba(255, 220, 0, 0.45) !important;
      color: inherit !important;
      font-weight: bold !important;
      border-radius: 2px !important;
      pointer-events: none !important;
      padding: 0 1px !important;
    }

    /* Active / highlighted option via keyboard navigation */
    [data-nsp-dropdown-popup="${TARGET_NAME}"] div.nsp-active-option,
    [data-name="${TARGET_NAME}"] .dropdownDiv div.nsp-active-option,
    div.dropdownDiv[id*="${TARGET_NAME}"] div.nsp-active-option {
      background-color: #dceaf7 !important;
      color: #0b3d68 !important;
    }

    /* No match notification message */
    .nsp-no-match-msg {
      padding: 8px 12px !important;
      font-style: italic !important;
      color: #666 !important;
      font-size: 12px !important;
      text-align: left !important;
      pointer-events: none !important;
    }

    /* Native select element */
    select#${TARGET_NAME},
    select[name="${TARGET_NAME}"] {
      min-width: 340px !important;
      width: auto !important;
      text-align: left !important;
    }
  `;
  (doc.head || doc.documentElement).appendChild(style);
  ownedStyleNodes.set(doc, { node: style, text: style.textContent });
}

export function removeBundleDropdownStyles(doc: Document): void {
  const owned = ownedStyleNodes.get(doc);
  if (owned && owned.node.id === STYLE_ID && owned.node.textContent === owned.text) owned.node.remove();
  ownedStyleNodes.delete(doc);
}

function getBundleSelects(root: ParentNode): HTMLSelectElement[] {
  return Array.from(
    root.querySelectorAll<HTMLSelectElement>(
      `select#${TARGET_NAME}, select[name="${TARGET_NAME}"]`,
    ),
  );
}

function getOptionSortKey(option: HTMLOptionElement): string {
  return (option.textContent || option.label || option.value).trim().toLowerCase();
}

function rememberSelect(select: HTMLSelectElement): void {
  const options = originalOptions.get(select) ?? [];
  for (const option of Array.from(select.options)) {
    if (!options.includes(option)) options.push(option);
    if (!originalTitles.has(option)) originalTitles.set(option, option.getAttribute('title'));
  }
  originalOptions.set(select, options);
}

export function enhanceBundleSelects(root: ParentNode = document, bundleMap: Record<string, string> = activeBundleMap): number {
  let enhanced = 0;
  for (const select of getBundleSelects(root)) {
    rememberSelect(select);
    const selected = select.value, options = Array.from(select.options);
    const special = (option: HTMLOptionElement) => ['', 'BLANK', '-1', 'NONE', 'ALL'].includes(option.value.trim().toUpperCase());
    const sorted = [...options.filter(special), ...options.filter(option => !special(option)).sort((left, right) => {
      const a = parseNumericId(left.value) ?? parseNumericId(left.textContent), b = parseNumericId(right.value) ?? parseNumericId(right.textContent);
      return a !== null && b !== null ? a - b : getOptionSortKey(left).localeCompare(getOptionSortKey(right), undefined, { numeric: true });
    })];
    let changed = false;
    for (const option of sorted) {
      const id = parseNumericId(option.value), name = id === null ? undefined : bundleMap[String(id)];
      const label = (option.textContent || '').trim();
      if (name && (/^\d+$/.test(label) || label === `BUNDLE_${id}`)) {
        if (!originalOptionTexts.has(option)) originalOptionTexts.set(option, { before: option.textContent || '', applied: '' });
        const next = `${id} – ${name}`;
        if (option.textContent !== next) { option.textContent = next; changed = true; }
        originalOptionTexts.get(option)!.applied = next;
      }
      const title = option.value ? `${name || option.textContent || ''} (${option.value})` : null;
      if (title !== null && option.title !== title) { setOwnedAttribute(option, 'title', title); changed = true; }
    }
    sorted.forEach((option, index) => { if (select.options[index] !== option) { select.insertBefore(option, select.options[index] ?? null); changed = true; } });
    if (select.value !== selected) select.value = selected;
    if (select.getAttribute(SELECT_ATTR) !== '1') { setOwnedAttribute(select, SELECT_ATTR, '1'); changed = true; }
    if (changed) enhanced++;
  }
  return enhanced;
}

export function cleanSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function findDropdownPopup(_div?: HTMLElement | null, doc: Document = _div?.ownerDocument || document): HTMLElement | null {
  const binding = sessions.get(doc)?.binding;
  return binding?.popup?.isConnected && binding.popup.getAttribute('data-nsp-bundle-controller') === binding.controllerId ? binding.popup : null;
}
export function filterNlDropdownOptions(popup: HTMLElement, query: string): number {
  const normQuery = cleanSearchText(query);
  const divs = optionRows(popup).filter(
    (d) =>
      !d.classList.contains('nsp-dropdown-search-bar') &&
      !d.closest('.nsp-dropdown-search-bar') &&
      !d.classList.contains('nsp-no-match-msg'),
  );

  let matchCount = 0;
  let firstMatch: HTMLElement | null = null;

  divs.forEach((optDiv) => {
    if (!optDiv.getAttribute(ORIGINAL_TEXT_ATTR)) {
      setOwnedAttribute(optDiv, ORIGINAL_TEXT_ATTR, optDiv.textContent || '');
    }
    const rawText = optDiv.getAttribute(ORIGINAL_TEXT_ATTR) || '';

    if (!normQuery) {
      setOwnedStyle(optDiv, 'display', '');
      setOwnedText(optDiv, rawText);
      optDiv.classList.remove('nsp-active-option');
      setOwnedStyle(optDiv, 'background-color', '');
      matchCount++;
      return;
    }

    const normText = cleanSearchText(rawText);
    const matchIndex = normText.indexOf(normQuery);

    if (matchIndex !== -1) {
      setOwnedStyle(optDiv, 'display', '');
      matchCount++;

      if (!firstMatch) {
        firstMatch = optDiv;
        setActiveClass(optDiv, true);
        setOwnedStyle(optDiv, 'background-color', '#dceaf7');
      } else {
        setActiveClass(optDiv, false);
        setOwnedStyle(optDiv, 'background-color', '');
      }

      const start = matchIndex;
      const end = start + normQuery.length;
      const before = rawText.slice(0, start);
      const matched = rawText.slice(start, end);
      const after = rawText.slice(end);

      const mark = popup.ownerDocument.createElement('mark'); mark.className = 'nsp-bundle-match'; mark.textContent = matched;
      setOwnedNodes(optDiv, [popup.ownerDocument.createTextNode(before), mark, popup.ownerDocument.createTextNode(after)]);
    } else {
      setOwnedStyle(optDiv, 'display', 'none');
      setActiveClass(optDiv, false);
      setOwnedStyle(optDiv, 'background-color', '');
    }
  });

  let noMatchEl = ownedNoMatches.get(popup);
  if (normQuery && matchCount === 0) {
    if (!noMatchEl) {
      noMatchEl = popup.ownerDocument.createElement('div');
      noMatchEl.className = 'nsp-no-match-msg';
      noMatchEl.style.cssText =
        'padding:8px 12px;font-style:italic;color:#666;font-size:12px;text-align:left;';
      popup.appendChild(noMatchEl);
      ownedNoMatches.set(popup, noMatchEl);
    }
    noMatchEl.textContent = `Aucun bundle trouvé pour "${query.trim()}"`;
    noMatchEl.style.display = 'block';
  } else if (noMatchEl) {
    noMatchEl.style.display = 'none';
  }

  return matchCount;
}

export function resetNlDropdownFilter(popup: HTMLElement): void {
  const divs = optionRows(popup);
  divs.forEach((optDiv) => {
    if (optDiv.classList.contains('nsp-no-match-msg')) {
      setOwnedStyle(optDiv, 'display', 'none');
      return;
    }
    const rawText = optDiv.getAttribute(ORIGINAL_TEXT_ATTR);
    if (rawText !== null) {
      setOwnedText(optDiv, rawText);
    }
    setOwnedStyle(optDiv, 'display', '');
    setActiveClass(optDiv, false);
    setOwnedStyle(optDiv, 'background-color', '');
  });
}

export function selectDropdownOption(
  optDiv: HTMLElement,
  input?: HTMLInputElement | null,
  popup?: HTMLElement | null,
): void {
  const cleanText = optDiv.getAttribute(ORIGINAL_TEXT_ATTR) || optDiv.textContent || '';
  setOwnedText(optDiv, cleanText);

  if (input) {
    input.value = cleanText;
  }

  optDiv.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  optDiv.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  optDiv.click();

  if (popup) {
    resetNlDropdownFilter(popup);
  }
}

export function ensureDomDropdownSearchBar(
  popup: HTMLElement,
  input?: HTMLInputElement | null,
  name: string = TARGET_NAME,
  onClose?: () => void,
): HTMLElement | null {
  setOwnedAttribute(popup, 'data-nsp-dropdown-popup', name);
  setOwnedStyle(popup, 'min-width', '360px');
  setOwnedStyle(popup, 'max-width', '650px');

  const itemDivs = optionRows(popup).filter(
    (d) =>
      !d.classList.contains('nsp-dropdown-search-bar') &&
      !d.closest('.nsp-dropdown-search-bar') &&
      !d.classList.contains('nsp-no-match-msg'),
  );
  itemDivs.forEach((item) => {
    setOwnedStyle(item, 'text-align', 'left');
    setOwnedStyle(item, 'padding-left', '8px');
    setOwnedStyle(item, 'padding-right', '8px');
    setOwnedStyle(item, 'cursor', 'pointer');
    if (!item.hasAttribute(ORIGINAL_TEXT_ATTR)) {
      setOwnedAttribute(item, ORIGINAL_TEXT_ATTR, item.textContent || '');
    }
  });

  let searchBar = ownedBars.get(popup);
  if (searchBar) return searchBar;

  const doc = popup.ownerDocument || document;
  const ac = new AbortController();
  barControllers.set(popup, ac);
  const listen = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void) => {
    target.addEventListener(type, event => {
      if (!ac.signal.aborted && popup.isConnected && (sessions.get(doc)?.current() ?? true)) listener(event as HTMLElementEventMap[K]);
    }, { signal: ac.signal });
  };
  searchBar = doc.createElement('div');
  searchBar.className = 'nsp-dropdown-search-bar';
  ownedBars.set(popup, searchBar);
  searchBar.style.cssText =
    'position:sticky;top:0;left:0;right:0;background:#ffffff;z-index:10;padding:6px 8px;border-bottom:1px solid #d9d9d9;display:flex;align-items:center;box-shadow:0 2px 4px rgba(0,0,0,0.06);box-sizing:border-box;cursor:default;user-select:text;-webkit-user-select:text;';

  const iconWrapper = doc.createElement('span');
  iconWrapper.style.cssText =
    'display:inline-flex;align-items:center;flex-shrink:0;color:#6b7280;margin-right:6px;';
  iconWrapper.appendChild(createSvgIcon(doc, 'search', { size: 14 }));

  const searchInput = doc.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'nsp-dropdown-search-input';
  searchInput.placeholder = 'Rechercher par nom ou ID...';
  searchInput.style.cssText =
    'flex:1;min-width:0;border:1px solid #c4cdd5;border-radius:4px;padding:4px 8px;font-size:12px;color:#161514;outline:none;box-sizing:border-box;text-align:left;background:#ffffff;user-select:text;-webkit-user-select:text;cursor:text;pointer-events:auto;';
  searchInput.autocomplete = 'off';
  searchInput.spellcheck = false;

  const countSpan = doc.createElement('span');
  countSpan.className = 'nsp-dropdown-count-badge';
  countSpan.style.cssText =
    'margin-left:6px;font-size:11px;color:#666;white-space:nowrap;user-select:none;';

  const clearBtn = doc.createElement('button');
  clearBtn.type = 'button';
  clearBtn.title = 'Effacer la recherche';
  clearBtn.style.cssText =
    'display:none;margin-left:4px;border:none;background:transparent;color:#888;cursor:pointer;padding:2px 4px;line-height:1;border-radius:3px;align-items:center;';
  clearBtn.appendChild(createSvgIcon(doc, 'close', { size: 12 }));

  searchBar.appendChild(iconWrapper);
  searchBar.appendChild(searchInput);
  searchBar.appendChild(countSpan);
  searchBar.appendChild(clearBtn);

  if (popup.firstChild) {
    popup.insertBefore(searchBar, popup.firstChild);
  } else {
    popup.appendChild(searchBar);
  }

  const applyFilter = (query: string) => {
    const matchCount = filterNlDropdownOptions(popup, query);
    const totalCount = optionRows(popup).filter(
      (d) =>
        !d.classList.contains('nsp-dropdown-search-bar') &&
        !d.closest('.nsp-dropdown-search-bar') &&
        !d.classList.contains('nsp-no-match-msg'),
    ).length;
    clearBtn.style.display = query.trim() ? 'inline-flex' : 'none';
    countSpan.textContent = query.trim() ? `${matchCount} / ${totalCount}` : '';
  };

  listen(searchInput, 'input', () => {
    const session = sessions.get(doc);
    if (!session?.binding) { applyFilter(searchInput.value); return; }
    void applyNativeView(session, searchInput.value);
  });

  listen(clearBtn, 'click', (e) => {
    e.stopPropagation();
    searchInput.value = '';
    const session = sessions.get(doc); if (session?.binding) void applyNativeView(session, ''); else applyFilter('');
    searchInput.focus();
  });

  // Prevent selectstart from being blocked by container
  listen(searchBar, 'selectstart', (e) => e.stopPropagation());
  listen(searchInput, 'selectstart', (e) => e.stopPropagation());

  const stopPointer = (e: Event) => {
    e.stopPropagation();
  };
  listen(searchBar, 'mousedown', stopPointer);
  listen(searchBar, 'mouseup', stopPointer);
  listen(searchBar, 'pointerdown', stopPointer);
  listen(searchBar, 'pointerup', stopPointer);
  listen(searchBar, 'click', (e) => {
    e.stopPropagation();
    if (e.target !== clearBtn && !clearBtn.contains(e.target as Node)) {
      searchInput.focus();
    }
  });

  const stopKeyProp = (e: KeyboardEvent) => {
    e.stopPropagation();
  };
  listen(searchInput, 'keypress', stopKeyProp);
  listen(searchInput, 'keyup', stopKeyProp);

  listen(searchInput, 'keydown', (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab') {
      if (onClose) onClose();
      return;
    }

    e.stopPropagation();

    const visibleItems = optionRows(popup).filter(
      (d) =>
        d.style.display !== 'none' &&
        !d.classList.contains('nsp-dropdown-search-bar') &&
        !d.closest('.nsp-dropdown-search-bar') &&
        !d.classList.contains('nsp-no-match-msg'),
    );

    const session = sessions.get(doc);
    if (session?.binding && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Enter') { const row = visibleItems.find(item => item.classList.contains('nsp-active-option')) ?? visibleItems[0]; if (row) void selectNativeRow(session, row); }
      else if (e.key === 'Escape') { searchInput.value = ''; void nativeInteraction(session, 'close'); }
      else if (visibleItems.length) { const at = visibleItems.findIndex(item => item.classList.contains('nsp-active-option'));
        const next = e.key === 'ArrowDown' ? (at + 1) % visibleItems.length : at <= 0 ? visibleItems.length - 1 : at - 1;
        const index = session.binding.viewRows?.find(row => row.node === visibleItems[next])?.index;
        if (index !== undefined) void applyNativeView(session, searchInput.value, index);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (visibleItems.length === 0) return;
      let idx = visibleItems.findIndex((it) => it.classList.contains('nsp-active-option'));
      if (idx >= 0) {
        setActiveClass(visibleItems[idx], false);
        setOwnedStyle(visibleItems[idx], 'background-color', '');
      }
      idx = (idx + 1) % visibleItems.length;
      setActiveClass(visibleItems[idx], true);
      setOwnedStyle(visibleItems[idx], 'background-color', '#dceaf7');
      visibleItems[idx].scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (visibleItems.length === 0) return;
      let idx = visibleItems.findIndex((it) => it.classList.contains('nsp-active-option'));
      if (idx >= 0) {
        setActiveClass(visibleItems[idx], false);
        setOwnedStyle(visibleItems[idx], 'background-color', '');
      }
      idx = idx <= 0 ? visibleItems.length - 1 : idx - 1;
      setActiveClass(visibleItems[idx], true);
      setOwnedStyle(visibleItems[idx], 'background-color', '#dceaf7');
      visibleItems[idx].scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (visibleItems.length === 0) return;
      const targetItem =
        visibleItems.find((it) => it.classList.contains('nsp-active-option')) || visibleItems[0];
      if (targetItem) {
        selectDropdownOption(targetItem, input, popup);
        if (onClose) onClose();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      searchInput.value = '';
      applyFilter('');
      if (onClose) onClose();
      if (input) input.focus();
    }
  });

  return searchBar;
}

function bundleOperation(session: DropdownSession, phase: BundleDropdownOperation['phase']): BundleDropdownOperation {
  // Restoration is bound to the actual current page by the unchanged typed
  // grant and public receiver. A protected Location cannot authorize release.
  let url: string;
  try { url = session.marker.ownerDocument.location.href; } catch (error) {
    if (phase !== 'release' || session.releaseUrl === undefined) throw error;
    // This captured real URL only lets the guard refuse safely while content
    // cleanup completes; it never substitutes authority for unreadable Location.
    url = session.releaseUrl;
  }
  session.releaseUrl ??= url;
  const issuedAt = Date.now(); return { kind: 'bundleDropdown', featureId: 'bundle-dropdown-enhancer', dropdownName: TARGET_NAME,
    phase, generation: session.generation, cancelMarkerId: session.marker.id, issuedAt, expiresAt: issuedAt + 5000,
    url, ...(session.binding ? { controllerId: session.binding.controllerId } : {}) };
}
async function enrichNativeRows(session: DropdownSession, result: BundleDropdownStateResult): Promise<void> {
  if (!session.current()) return;
  const doc = session.marker.ownerDocument, binding = session.binding!; binding.result = result;
  const popups = Array.from(doc.querySelectorAll<HTMLElement>('[data-nsp-bundle-controller]')).filter(node => node.getAttribute('data-nsp-bundle-controller') === binding.controllerId);
  const popup = result.popupToken && result.isOpen && popups.length === 1 ? popups[0] : null;
  if (!popup) return;
  const rows: { node: HTMLElement; index: number }[] = [];
  for (const row of result.rows) {
    const candidates = Array.from(popup.querySelectorAll<HTMLElement>('[data-nsp-bundle-option]')).filter(node => node.getAttribute('data-nsp-bundle-option') === row.token);
    if (candidates.length !== 1) return; rows.push({ node: candidates[0], index: row.index });
  }
  if (rows.length !== result.options.length || !rows.length || !rows.every(row => row.node.parentElement === rows[0].node.parentElement)) return;
  binding.popup = popup; popupRows.set(popup, rows.map(row => row.node)); const parent = rows[0].node.parentElement!;
  let order = rowOrders.get(parent); if (!order) rowOrders.set(parent, order = { before: rows.map(row => row.node), applied: [] });
  for (const row of rows) if (!order.before.includes(row.node)) order.before.push(row.node);
  const sorted = [...rows].sort((a, b) => {
    const x = parseNumericId(result.options[a.index].value), y = parseNumericId(result.options[b.index].value);
    return x === null || y === null ? x === null && y === null ? a.index - b.index : x === null ? -1 : 1 : x - y || a.index - b.index;
  });
  binding.viewRows = rows;
  binding.viewOrder = sorted.map(row => row.index);
  binding.viewLabels = result.options.map(option => { const id = parseNumericId(option.value), name = id === null ? undefined : session.names[String(id)]; return name ? `${id} – ${name}` : option.text; });
  await applyNativeView(session, binding.popup?.querySelector<HTMLInputElement>('.nsp-dropdown-search-input')?.value ?? '');

  if (!session.current()) return;
  const selected = result.options.find(option => option.value === result.selection), id = selected && parseNumericId(selected.value), name = id == null ? undefined : session.names[String(id)];
  if (name && doc.activeElement !== binding.input) {
    const before = ownedValues.get(binding.input); if (!before || binding.input.value === before.applied) {
      if (!before) ownedValues.set(binding.input, { before: binding.input.value, applied: '' });
      binding.input.value = `${id} – ${name}`; ownedValues.get(binding.input)!.applied = binding.input.value;
    }
  }
  ensureDomDropdownSearchBar(popup, binding.input, TARGET_NAME, () => { void nativeInteraction(session, 'close'); });
}
async function applyNativeView(session: DropdownSession, query: string, activeIndex: number | null = null): Promise<void> {
  const binding = session.binding, result = binding?.result, rows = binding?.viewRows, popup = binding?.popup;
  if (!session.current() || !binding || !result || !rows || !popup || !binding.viewLabels || !binding.viewOrder) return;
  for (const { node } of rows) {
    const text = ownedTexts.get(node);
    if (text && ![text.applied, text.previous].some(nodes => nodes && node.childNodes.length === nodes.length && nodes.every((child, i) => node.childNodes[i] === child))) { cleanup(popup.ownerDocument); return; }
    for (const [property, state] of ownedStyles.get(node) ?? []) {
      if (!currentOwnedStyle(node, property, state)
        && (node.style.getPropertyValue(property) !== state.before || node.style.getPropertyPriority(property) !== state.priority)) { cleanup(popup.ownerDocument); return; }
    }
    for (const [name, state] of ownedAttributes.get(node) ?? []) {
      const actual = node.getAttribute(name);
      if (actual !== state.applied && (state.previous === undefined || actual !== state.previous) && actual !== state.before) { cleanup(popup.ownerDocument); return; }
    }
  }
  const viewId = 'nsp_bundle_view_' + (++viewSequence), holder = popup.ownerDocument.createElement('span');
  holder.id = viewId; holder.setAttribute('data-nsp-bundle-view-controller', binding.controllerId); session.marker.setAttribute('data-nsp-bundle-view', viewId); session.marker.append(holder);
  const normQuery = cleanSearchText(query), visible = binding.viewOrder.filter(index => cleanSearchText(binding.viewLabels![index]).includes(normQuery));
  const active = activeIndex ?? (normQuery ? visible[0] : undefined);
  // Pre-register exact prepared object references, not whatever DOM happens to
  // exist when an asynchronous reply is delivered. Original objects remain live.
  for (const { node, index } of rows) {
    const label = binding.viewLabels[index], start = normQuery ? cleanSearchText(label).indexOf(normQuery) : -1;
    const prepared = popup.ownerDocument.createElement('span'); prepared.setAttribute('data-nsp-bundle-view-row', binding.controllerId + '_' + index);
    if (start >= 0) { const mark = popup.ownerDocument.createElement('mark'); mark.className = 'nsp-bundle-match'; mark.textContent = label.slice(start, start + normQuery.length);
      prepared.append(popup.ownerDocument.createTextNode(label.slice(0, start)), mark, popup.ownerDocument.createTextNode(label.slice(start + normQuery.length))); }
    else prepared.append(popup.ownerDocument.createTextNode(label));
    holder.append(prepared);
    if (!ownedTexts.has(node)) ownedTexts.set(node, { before: Array.from(node.childNodes), applied: [] });
    const textState = ownedTexts.get(node)!;
    textState.previous = [textState.applied, textState.previous].find(nodes => nodes && node.childNodes.length === nodes.length && nodes.every((child, i) => node.childNodes[i] === child));
    textState.applied = Array.from(prepared.childNodes);
    let styles = ownedStyles.get(node); if (!styles) ownedStyles.set(node, styles = new Map());
    const probe = popup.ownerDocument.createElement('span'); probe.style.display = normQuery && start < 0 ? 'none' : ''; probe.style.backgroundColor = index === active ? '#dceaf7' : '';
    for (const property of ['display', 'background-color']) {
      if (!styles.has(property)) styles.set(property, { before: node.style.getPropertyValue(property), priority: node.style.getPropertyPriority(property), applied: '', appliedPriority: '' });
      const state = styles.get(property)!;
      state.previous = [{ value: state.applied, priority: state.appliedPriority }, state.previous].find(value => value
        && node.style.getPropertyValue(property) === value.value && node.style.getPropertyPriority(property) === value.priority);
      state.applied = probe.style.getPropertyValue(property); state.appliedPriority = '';
    }
    if (!ownedActiveClasses.has(node)) ownedActiveClasses.set(node, { before: node.classList.contains('nsp-active-option'), applied: false });
    const activeState = ownedActiveClasses.get(node)!;
    activeState.previous = [activeState.applied, activeState.previous].find(value => value !== undefined && node.classList.contains('nsp-active-option') === value);
    activeState.applied = index === active;
    let attributes = ownedAttributes.get(node); if (!attributes) ownedAttributes.set(node, attributes = new Map());
    if (!attributes.has(ORIGINAL_TEXT_ATTR)) attributes.set(ORIGINAL_TEXT_ATTR, { before: node.getAttribute(ORIGINAL_TEXT_ATTR), applied: null });
    const attributeState = attributes.get(ORIGINAL_TEXT_ATTR)!;
    attributeState.previous = [attributeState.applied, attributeState.previous].find(value => value !== undefined && node.getAttribute(ORIGINAL_TEXT_ATTR) === value);
    attributeState.applied = label;
  }
  const order = rowOrders.get(rows[0]?.node.parentElement!); if (order) order.applied = binding.viewOrder.map(index => rows.find(row => row.index === index)!.node);
  const operation: BundleDropdownOperation = { ...bundleOperation(session, 'view'), catalogueHash: result.catalogueHash, selectedValue: result.selection,
    view: { viewId, labels: binding.viewLabels, order: binding.viewOrder, query, activeIndex } };
  let response;
  try { response = await runBundleDropdownOperation(operation); } finally { holder.remove(); }
  if (!session.current() || session.marker.getAttribute('data-nsp-bundle-view') !== viewId) return;
  if (!response.ok) { cleanup(popup.ownerDocument); return; }
  if (!session.current() || popup.querySelector<HTMLInputElement>('.nsp-dropdown-search-input')?.value !== query) return;
  const count = rows.filter(({ node }) => node.style.display !== 'none').length;
  const badge = ownedBars.get(popup)?.querySelector('.nsp-dropdown-count-badge'); if (badge) badge.textContent = query.trim() ? `${count} / ${rows.length}` : '';
  const clear = ownedBars.get(popup)?.querySelector<HTMLButtonElement>('button'); if (clear) clear.style.display = query.trim() ? 'inline-flex' : 'none';
}
async function selectNativeRow(session: DropdownSession, row: HTMLElement): Promise<void> {
  const binding = session.binding, result = binding?.result, target = binding?.viewRows?.find(candidate => candidate.node === row);
  if (!session.current() || !binding || !result || !target) return;
  const response = await runBundleDropdownOperation({ ...bundleOperation(session, 'select'), catalogueHash: result.catalogueHash, selectedValue: result.selection,
    rowToken: binding.controllerId + '_' + target.index, index: target.index, value: result.options[target.index].value });
  if (session.current()) {
    if (response.ok && response.data.phase !== 'release') {
      binding.result = response.data;
      const option = result.options[target.index], id = parseNumericId(option.value), name = id === null ? undefined : session.names[String(id)];
      if (name && binding.input.value === option.text) {
        if (!ownedValues.has(binding.input)) ownedValues.set(binding.input, { before: binding.input.value, applied: '' });
        binding.input.value = `${id} – ${name}`; ownedValues.get(binding.input)!.applied = binding.input.value;
      }
    } else cleanup(row.ownerDocument);
  }
}
async function syncNative(session: DropdownSession, phase: BundleDropdownOperation['phase'] = 'probe'): Promise<void> {
  if (!session.nativeAvailable || !session.current()) return;
  if (session.busy) return session.busy;
  const doc = session.marker.ownerDocument;
  if (!session.binding) {
    const inputs = doc.querySelectorAll<HTMLInputElement>('input[name="inpt_bundlefilter"]'); if (inputs.length !== 1) return;
    session.binding = { input: inputs[0], controllerId: 'nsp_bundle_controller_' + Date.now() + '_' + Math.random().toString(36).slice(2) };
    phase = 'snapshot'; reserveBundleDropdownSnapshot(bundleOperation(session, phase));
  }
  const operation = bundleOperation(session, phase);
  const pending = (async () => {
    try {
      const response = await runBundleDropdownOperation(operation);
      if (response.ok && response.data.phase !== 'release' && session.current()) await enrichNativeRows(session, response.data);
      else if (!response.ok && session.current()) cleanup(doc);
    }
    finally { if (!session.current()) await runBundleDropdownOperation(bundleOperation(session, 'release')); }
  })(); session.busy = pending;
  try { await pending; } finally { if (session.busy === pending) session.busy = undefined; if (!session.current()) session.marker.remove(); }
}
async function nativeInteraction(session: DropdownSession, phase: 'open' | 'close', firstKey?: string): Promise<void> {
  if (!session.current()) return;
  await session.busy; if (!session.current()) return;
  await syncNative(session, phase); if (!session.current()) return;
  if (phase === 'open') {
    const search = session.binding?.popup?.querySelector<HTMLInputElement>('.nsp-dropdown-search-input'); if (!search) return;
    if (firstKey) { search.setRangeText(firstKey, search.selectionStart ?? search.value.length, search.selectionEnd ?? search.value.length, 'end'); search.dispatchEvent(new Event('input', { bubbles: true })); }
    search.focus();
  }
}
function bindNativeContent(session: DropdownSession): void {
  const doc = session.marker.ownerDocument, win = doc.defaultView; if (!win) return;
  session.scope.listen(win, 'mousedown', event => {
    const bar = session.binding?.popup?.querySelector('.nsp-dropdown-search-bar');
    if (!session.current() || !(event.target instanceof Node) || !bar?.contains(event.target)) return;
    // Earlier window capture can still close first; fresh typed open checks the
    // native owner and repairs native state. Foreign/outside events are untouched.
    event.stopImmediatePropagation(); void nativeInteraction(session, 'open');
  }, true);
  session.scope.listen(win, 'blur', event => {
    const related = (event as FocusEvent).relatedTarget;
    if (session.current() && event.target === session.binding?.input && related instanceof Node
      && session.binding?.popup?.querySelector('.nsp-dropdown-search-bar')?.contains(related)) event.stopImmediatePropagation();
  }, true);
  session.scope.listen(doc, 'click', event => { if (session.current() && event.target === session.binding?.input) void syncNative(session); });
  session.scope.listen(doc, 'keydown', event => {
    const key = event as KeyboardEvent;
    if (!session.current() || event.target !== session.binding?.input || key.isComposing || key.keyCode === 229 || key.ctrlKey || key.metaKey || key.altKey) return;
    if (key.key.length === 1 || key.key === 'ArrowDown' || key.key === 'Backspace') { key.preventDefault(); key.stopPropagation(); void nativeInteraction(session, 'open', key.key.length === 1 ? key.key : undefined); }
  }, true);
}
export function enhanceNlDropdowns(root: ParentNode = document, _bundleMap: Record<string, string> = activeBundleMap): number {
  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument;
  const session = doc && sessions.get(doc); if (session) void syncNative(session); return 0;
}
export function enhanceBundleDropdown(
  root: ParentNode = document,
  bundleMap: Record<string, string> = activeBundleMap,
): number {
  const selectsEnhanced = enhanceBundleSelects(root, bundleMap);
  const nlEnhanced = enhanceNlDropdowns(root, bundleMap);
  return selectsEnhanced + nlEnhanced;
}

export function cleanup(doc: Document = document): Promise<void> {
  initializationRequests.get(doc)?.retire();
  return cleanupSession(doc);
}

function cleanupSession(doc: Document): Promise<void> {
  const session = sessions.get(doc);
  if (session) session.marker.setAttribute('data-nsp-bundle-revoked', '1');
  sessions.delete(doc);
  const scopeDisposal = session?.scope.dispose() ?? pendingScopeDisposals.get(doc) ?? Promise.resolve();
  if (session) {
    pendingScopeDisposals.set(doc, scopeDisposal);
    void scopeDisposal.finally(() => { if (pendingScopeDisposals.get(doc) === scopeDisposal) pendingScopeDisposals.delete(doc); });
  }
  for (const [popup, controller] of [...barControllers]) if (popup.ownerDocument === doc) {
    controller.abort(); barControllers.delete(popup);
    ownedBars.get(popup)?.remove(); ownedBars.delete(popup);
  }
  for (const [popup, message] of [...ownedNoMatches]) if (popup.ownerDocument === doc) { message.remove(); ownedNoMatches.delete(popup); }
  for (const [element, before] of [...ownedActiveClasses]) if (element.ownerDocument === doc) {
    if ([before.applied, before.previous].some(value => value !== undefined && element.classList.contains('nsp-active-option') === value)) element.classList.toggle('nsp-active-option', before.before); ownedActiveClasses.delete(element);
  }
  for (const popup of [...popupRows.keys()]) if (popup.ownerDocument === doc) popupRows.delete(popup);
  for (const [select, options] of [...originalOptions]) {
    if (select.ownerDocument !== doc) continue;
    const selected = select.value;
    const current = Array.from(select.options);
    const restored = [...options.filter(option => current.includes(option)), ...current.filter(option => !options.includes(option))];
    restored.forEach((option, index) => { if (select.options[index] !== option) select.insertBefore(option, select.options[index] ?? null); });
    for (const option of current) {
      const text = originalOptionTexts.get(option);
      if (text && option.textContent === text.applied) option.textContent = text.before;
      originalOptionTexts.delete(option); originalTitles.delete(option);
    }
    select.value = selected; originalOptions.delete(select);
  }
  for (const [parent, order] of [...rowOrders]) if (parent.ownerDocument === doc) {
    const current = Array.from(parent.children).filter(node => order.applied.includes(node as HTMLElement));
    if (current.length === order.applied.length && current.every((node, i) => node === order.applied[i])) {
      const restored = order.before.filter(node => node.parentElement === parent);
      restored.forEach((node, i) => { const actual = Array.from(parent.children).filter(child => restored.includes(child as HTMLElement)); if (actual[i] !== node) parent.insertBefore(node, actual[i] ?? null); });
    }
    rowOrders.delete(parent); popupRows.delete(parent);
  }
  for (const [element, styles] of [...ownedStyles]) {
    if (element.ownerDocument !== doc) continue;
    for (const [property, state] of styles) if (currentOwnedStyle(element, property, state)) {
      if (state.before) element.style.setProperty(property, state.before, state.priority); else element.style.removeProperty(property);
    }
    ownedStyles.delete(element);
  }
  for (const [element, attributes] of [...ownedAttributes]) {
    if (element.ownerDocument !== doc) continue;
    for (const [name, state] of attributes) if (element.getAttribute(name) === state.applied || (state.previous !== undefined && element.getAttribute(name) === state.previous)) {
      if (state.before === null) element.removeAttribute(name); else element.setAttribute(name, state.before);
    }
    ownedAttributes.delete(element);
  }
  for (const [element, text] of [...ownedTexts]) if (element.ownerDocument === doc) {
    if ([text.applied, text.previous].some(nodes => nodes && element.childNodes.length === nodes.length && nodes.every((node, i) => element.childNodes[i] === node))) element.replaceChildren(...text.before);
    ownedTexts.delete(element);
  }
  for (const [input, value] of [...ownedValues]) if (input.ownerDocument === doc) {
    if (input.value === value.applied) input.value = value.before;
    ownedValues.delete(input);
  }
  removeBundleDropdownStyles(doc);
  if (session?.binding) {
    const released = runBundleDropdownOperation(bundleOperation(session, 'release')).finally(() => { if (!session.busy) session.marker.remove(); });
    const pending = Promise.allSettled([released, session.busy]); pendingCleanups.set(doc, pending);
    void pending.finally(() => { if (pendingCleanups.get(doc) === pending) pendingCleanups.delete(doc); });
  }
  else session?.marker.remove();
  return scopeDisposal;
}

export async function startBundleDropdownEnhancer(context?: FeatureContext, fetchFn: typeof fetch = fetch): Promise<void> {
  const lifetime = new FeatureInitializationLifetime(context);
  const doc = lifetime.contentDocument;
  initializationRequests.get(doc)?.retire();
  initializationRequests.set(doc, lifetime);
  if (context) initializationContexts.set(context, lifetime);
  if (context?.scope) initializationScopes.set(context.scope, lifetime);
  lifetime.onRetire(() => {
    if (initializationRequests.get(doc) !== lifetime) return;
    initializationRequests.delete(doc);
    context?.reportState?.('blocked', 'runtime-disposed');
    void cleanupSession(doc);
  });
  if (!lifetime.current()) return;
  try {
  if (context?.uiAdapter) {
    const previous = adapterDocuments.get(context.uiAdapter);
    if (previous && previous !== doc) cleanup(previous);
    adapterDocuments.set(context.uiAdapter, doc);
  }
  cleanupSession(doc);
  const pendingCleanup = pendingCleanups.get(doc);
  if (pendingCleanup) await lifetime.wait(pendingCleanup);
  if (initializationRequests.get(doc) !== lifetime || !lifetime.current()) return;
  const scope = new LifecycleScope();
  let url: string | undefined;
  try { url = doc.location?.href; } catch { /* Admitted DOM can have protected Location; native availability remains independently checked. */ }
  const role = buildFeatureExclusionContext(context?.url ?? url ?? '', doc).role;
  if (!lifetime.current()) return;
  const generation = 'nsp_bundle_generation_' + Date.now() + '_' + (++sessionSequence);
  const marker = doc.createElement('span'); marker.id = 'nsp_bundle_marker_' + sessionSequence; marker.hidden = true; marker.setAttribute('data-nsp-bundle-lifetime', generation); doc.documentElement.appendChild(marker);
  const session: DropdownSession = { scope, names: {}, generation, marker, nativeAvailable: false, current: () => {
    try {
      if (scope.signal.aborted || sessions.get(doc) !== session || initializationRequests.get(doc) !== lifetime || !lifetime.current()) return false;
      if (buildFeatureExclusionContext(context?.url ?? url ?? '', doc).role !== role) { lifetime.retire(); return false; }
      return true;
    } catch { lifetime.retire(); return false; }
  } };
  sessions.set(doc, session);
  if (!session.current()) { lifetime.retire(); return; }
  session.nativeAvailable = registerBundleDropdownRuntime(doc, url ?? context?.url ?? '', scope, generation); bindNativeContent(session);
  const dispose = () => initializationRequests.get(doc) === lifetime ? lifetime.retire() : session.scope.dispose();
  context?.scope?.signal.addEventListener('abort', dispose, { once: true });
  scope.add(() => context?.scope?.signal.removeEventListener('abort', dispose));
  context?.scope?.add(dispose);
  if (doc.defaultView) scope.listen(doc.defaultView, 'popstate', () => { if (!session.current()) dispose(); });
  if (!session.current()) { dispose(); return; }
  injectBundleDropdownStyles(doc);
  const storage = doc.defaultView?.localStorage ?? localStorage;
  session.names = readBundleCache(storage);
  if (!Object.keys(session.names).length) session.names = await lifetime.wait(fetchBundleList(fetchFn, storage, { signal: scope.signal, current: session.current }));
  if (!session.current()) { dispose(); return; }
  const refresh = (records: readonly MutationRecord[] = []) => {
    lifetime.observeMutations(records);
    if (!session.current()) { dispose(); return; }
    enhanceBundleDropdown(doc, session.names);
  };
  refresh();
  await lifetime.wait(session.busy); if (!session.current()) return;
  scope.add(subscribeDomMutations(`bundle-dropdown-enhancer:${++sessionSequence}`, refresh, doc, { attributeFilter: ['data-options', 'id', 'src'] }));
  lifetime.releaseMutationSubscription(doc);
  if (session.current()) context?.reportState?.('running');
  } catch (error) {
    const cancelled = !lifetime.current();
    lifetime.retire();
    if (cancelled) return;
    throw error;
  }
}

const entry: FeatureEntry = {
  onEnable: startBundleDropdownEnhancer,
  onPageLoad: startBundleDropdownEnhancer,
  async onDisable(context) {
    const requested = initializationContexts.get(context)
      ?? (context.scope ? initializationScopes.get(context.scope) : undefined);
    if (requested && initializationRequests.get(requested.contentDocument) !== requested) { requested.retire(); return; }
    const adapter = context?.uiAdapter;
    const previous = adapter && adapterDocuments.get(adapter);
    let doc = previous ?? document;
    try { doc = adapter?.contentDocument ?? doc; } catch { /* Retire the captured owner even if the live adapter is no longer readable. */ }
    const previousDisposal = previous && previous !== doc ? cleanup(previous) : undefined;
    await Promise.all([previousDisposal, cleanup(doc)]);
  },
};
export default entry;
