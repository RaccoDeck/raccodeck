import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { t } from '../../ui/i18n';

export const BADGE_CLASS = 'nsp-bundle-folder-badge';
export const APPLIED_ATTR = 'data-nsp-bundle-folder-applied';
export const STORAGE_KEY_CACHE = 'nsp_bundle_name_cache';
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const BRIDGE_URL = '/app/common/scripting/PlatformClientScriptHandler.nl';

export const BUNDLE_FOLDER_REGEX =
  /^(?:Bundle|Paquet|Paquete|Pacote|Pakete|Lote)\s+(\d+)(?:[\s\-(]|$)/i;
export const PURE_BUNDLE_ID_REGEX = /^(\d{3,})$/;

export interface BundleCacheEntry {
  name: string;
  timestamp: number;
}

let activeBundleMap: Record<string, string> = {};
let unsubscribeMutations: (() => void) | undefined;

export function isFileCabinetPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      /\/app\/common\/media\/(?:mediaitemfolders|mediaitemfolder|filecabinet)\.nl/i.test(
        parsed.pathname,
      ) || /mediaitemfolders|mediaitemfolder|filecabinet/i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function extractBundleId(text: string, knownIds?: ReadonlySet<string>): string | null {
  const trimmed = text.trim();
  const match = BUNDLE_FOLDER_REGEX.exec(trimmed);
  if (match) return match[1];
  if (PURE_BUNDLE_ID_REGEX.test(trimmed)) {
    if (!knownIds || knownIds.has(trimmed)) return trimmed;
  }
  return null;
}

export function parseInstalledBundlesResponse(data: unknown): Record<string, string> {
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

export async function fetchInstalledBundlesFromBridge(
  fetchFn: typeof fetch = fetch,
  bridgeUrl = BRIDGE_URL,
): Promise<Record<string, string>> {
  try {
    const body = {
      method: 'remoteObject.bridgeCall',
      params: ['suiteAppInfoBridge', 'listInstalledBundles', '[null]'],
    };
    const res = await fetchFn(bridgeUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: '*/*',
        'content-type': 'application/json',
        nsxmlhttprequest: 'NSXMLHttpRequest',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return {};
    const data = await res.json();
    return parseInstalledBundlesResponse(data);
  } catch {
    return {};
  }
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

export function createBundleBadge(doc: Document, bundleId: string, bundleName: string): HTMLElement {
  const badge = doc.createElement('span');
  badge.className = BADGE_CLASS;
  badge.setAttribute(APPLIED_ATTR, 'true');
  badge.style.cssText =
    'display:inline-flex;align-items:center;gap:3px;margin-left:6px;padding:1px 6px;' +
    'font-size:11px;line-height:1.2;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
    'background:#eff6ff;color:#1e40af;border:1px solid #bfdbfe;border-radius:4px;' +
    'font-weight:500;vertical-align:middle;';
  badge.title = t('bundleFolderNamesBadgeTitle', `Installed Bundle: ${bundleName} (ID: ${bundleId})`);

  const icon = createSvgIcon(doc, 'package', { size: 12 });
  icon.style.color = '#3b82f6';

  const label = doc.createElement('span');
  label.textContent = bundleName;

  badge.append(icon, label);
  return badge;
}

export function enrichBundleFolders(
  doc: Document,
  bundleMap: Readonly<Record<string, string>>,
): number {
  const keys = Object.keys(bundleMap);
  if (keys.length === 0) return 0;
  const knownIds = new Set(keys);
  let enrichedCount = 0;

  // 1. Scan candidate folder elements in the tree and sublist
  const candidates = Array.from(
    doc.querySelectorAll<HTMLElement>(
      'span.uir-tree-node-label, a.uir-tree-node, td.listcell a, a[href*="mediaitemfolder"], span[id^="folder_"], span.ns-folder-name',
    ),
  );

  for (const el of candidates) {
    if (el.getAttribute(APPLIED_ATTR) === 'true' || el.querySelector(`.${BADGE_CLASS}`)) {
      continue;
    }
    const text = el.textContent?.trim() ?? '';
    const bundleId = extractBundleId(text, knownIds);
    if (!bundleId) continue;
    const name = bundleMap[bundleId];
    if (!name) continue;

    const badge = createBundleBadge(doc, bundleId, name);
    el.setAttribute(APPLIED_ATTR, 'true');
    el.append(badge);
    enrichedCount++;
  }

  // 2. TreeWalker fallback for plain text nodes in the File Cabinet view
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (
        !parent ||
        parent.closest(`.${BADGE_CLASS}`) ||
        parent.getAttribute(APPLIED_ATTR) === 'true'
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      const val = node.nodeValue?.trim() ?? '';
      if (!val) return NodeFilter.FILTER_REJECT;
      const id = extractBundleId(val, knownIds);
      return id && bundleMap[id] ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const textNodes: Text[] = [];
  let curr = walker.nextNode();
  while (curr) {
    textNodes.push(curr as Text);
    curr = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const parent = textNode.parentElement;
    if (!parent || parent.getAttribute(APPLIED_ATTR) === 'true') continue;
    const id = extractBundleId(textNode.nodeValue ?? '', knownIds);
    if (!id || !bundleMap[id]) continue;

    parent.setAttribute(APPLIED_ATTR, 'true');
    const badge = createBundleBadge(doc, id, bundleMap[id]);
    if (textNode.nextSibling) {
      parent.insertBefore(badge, textNode.nextSibling);
    } else {
      parent.append(badge);
    }
    enrichedCount++;
  }

  return enrichedCount;
}

export function cleanupBundleFolderNames(doc: Document): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  doc.querySelectorAll(`.${BADGE_CLASS}`).forEach((b) => b.remove());
  doc.querySelectorAll(`[${APPLIED_ATTR}]`).forEach((el) => el.removeAttribute(APPLIED_ATTR));
}

export async function initializeBundleFolderNames(
  context?: FeatureContext,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const targetDoc = context?.uiAdapter?.contentDocument ?? document;
  const url = context?.url ?? targetDoc.defaultView?.location.href ?? '';

  cleanupBundleFolderNames(targetDoc);

  if (url && !isFileCabinetPage(url)) {
    return;
  }

  let bundleMap = readBundleCache();
  if (Object.keys(bundleMap).length === 0) {
    const fetched = await fetchInstalledBundlesFromBridge(fetchFn);
    if (Object.keys(fetched).length > 0) {
      writeBundleCache(fetched);
      bundleMap = fetched;
    }
  }

  activeBundleMap = bundleMap;
  enrichBundleFolders(targetDoc, activeBundleMap);

  unsubscribeMutations = subscribeDomMutations(
    'bundle-folder-names',
    () => {
      enrichBundleFolders(targetDoc, activeBundleMap);
    },
    targetDoc.body,
  );
}

const entry: FeatureEntry = {
  async onEnable(context) {
    await initializeBundleFolderNames(context);
    context.scope?.add(() =>
      cleanupBundleFolderNames(context.uiAdapter?.contentDocument ?? document),
    );
  },
  onDisable(context) {
    cleanupBundleFolderNames(context?.uiAdapter?.contentDocument ?? document);
  },
  async onPageLoad(context) {
    await initializeBundleFolderNames(context);
    context.scope?.add(() =>
      cleanupBundleFolderNames(context.uiAdapter?.contentDocument ?? document),
    );
  },
};

export default entry;
