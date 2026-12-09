import { isNetSuiteHostname } from '../../core/netsuite/hosts';

const SEARCH_EDITOR_PATH = '/app/common/search/search.nl';
const STORAGE_PREFIX = 'nsp.savedSearchWorkspace.v1';
const DEFAULT_SPLIT_RATIO = 50;

export interface SavedSearchWorkspaceIdentity {
  key: string;
  searchId: string;
  storageKey: string;
  token: string;
}

interface WorkspaceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function stableToken(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function createSavedSearchWorkspaceIdentity(
  urlLike: string,
): SavedSearchWorkspaceIdentity | undefined {
  try {
    const url = new URL(urlLike);
    if (
      url.protocol !== 'https:'
      || !isNetSuiteHostname(url.hostname)
      || url.pathname.toLowerCase() !== SEARCH_EDITOR_PATH
    ) {
      return undefined;
    }
    const rawId = url.searchParams.get('id');
    const searchId = rawId && /^\d+$/.test(rawId) ? rawId : 'new';
    const searchType = (url.searchParams.get('type') || url.searchParams.get('searchtype') || 'unknown')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 40) || 'unknown';
    const key = `${url.origin}${SEARCH_EDITOR_PATH}:${searchId}:${searchType}`;
    const token = stableToken(key);
    return {
      key,
      searchId,
      storageKey: `${STORAGE_PREFIX}:${token}`,
      token,
    };
  } catch {
    return undefined;
  }
}

export function getSavedSearchWorkspaceFrameName(
  workspace: SavedSearchWorkspaceIdentity,
  surface: 'docked' | 'split',
  instanceToken: string,
): string {
  const safeInstance = instanceToken.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
  if (!safeInstance) throw new Error('Saved Search workspace instance token is required.');
  return `nsp-saved-search-${surface}-${workspace.token}-${safeInstance}`;
}

export function createSavedSearchWorkspaceInstanceToken(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID().replaceAll('-', '');
    }
    const bytes = new Uint32Array(4);
    globalThis.crypto?.getRandomValues?.(bytes);
    if (bytes.some((value) => value !== 0)) {
      return [...bytes].map((value) => value.toString(36)).join('');
    }
  } catch {
    // The time/random fallback remains document-local and does not identify a user.
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export function isSavedSearchWorkspaceCurrent(
  workspace: SavedSearchWorkspaceIdentity,
  currentUrl: string,
): boolean {
  return createSavedSearchWorkspaceIdentity(currentUrl)?.key === workspace.key;
}

export function resolveRuntimeSavedSearchUrl(initialUrl: string, runtimeUrl: string): string {
  try {
    const runtime = new URL(runtimeUrl);
    if (runtime.protocol === 'https:' && isNetSuiteHostname(runtime.hostname)) return runtime.href;
  } catch {
    // Unit-test and detached-document environments fall back to the mounted URL.
  }
  return initialUrl;
}

export function readSavedSearchSplitRatio(
  storage: WorkspaceStorage | undefined,
  workspace: SavedSearchWorkspaceIdentity,
): number {
  if (!storage) return DEFAULT_SPLIT_RATIO;
  try {
    const parsed = Number(storage.getItem(workspace.storageKey));
    return Number.isFinite(parsed) && parsed >= 10 && parsed <= 90
      ? parsed
      : DEFAULT_SPLIT_RATIO;
  } catch {
    return DEFAULT_SPLIT_RATIO;
  }
}

export function writeSavedSearchSplitRatio(
  storage: WorkspaceStorage | undefined,
  workspace: SavedSearchWorkspaceIdentity,
  ratio: number,
): void {
  if (!storage || !Number.isFinite(ratio)) return;
  const bounded = Math.max(10, Math.min(90, ratio));
  try {
    storage.setItem(workspace.storageKey, String(bounded));
  } catch {
    // Preview remains usable when session storage is unavailable.
  }
}
