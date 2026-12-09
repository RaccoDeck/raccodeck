import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { isRecord } from '../../core/utils/types';
import type { ExplorerFile, ExplorerFolder } from './types';

export function escapeSuiteQLString(value: string): string {
  return String(value).replace(/'/g, "''");
}

export function escapeSuiteQLLike(value: string): string {
  return escapeSuiteQLString(value).replace(/([\\%_])/g, '\\$1');
}

export interface SuiteQLQueryParams {
  limit?: number;
  offset?: number;
}

export class SuiteQLPermissionError extends Error {
  readonly status = 403;
  readonly code = 'INSUFFICIENT_PERMISSION';
  constructor(message = 'NetSuite REST Web Services permission denied.') {
    super(message);
    this.name = 'SuiteQLPermissionError';
  }
}

export function isSuiteQLPermissionError(err: unknown): boolean {
  if (err instanceof SuiteQLPermissionError) return true;
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('403') ||
    msg.includes('INSUFFICIENT_PERMISSION') ||
    msg.includes('REST Web Services')
  );
}

export const FILE_CABINET_REST_DENIED_STORAGE_KEY = 'pt-fc-rest-permission-denied';

export function isFileCabinetRestAccessDenied(): boolean {
  try {
    return typeof sessionStorage !== 'undefined'
      && sessionStorage.getItem(FILE_CABINET_REST_DENIED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setFileCabinetRestAccessDenied(denied = true): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (denied) {
        sessionStorage.setItem(FILE_CABINET_REST_DENIED_STORAGE_KEY, 'true');
      } else {
        sessionStorage.removeItem(FILE_CABINET_REST_DENIED_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore in restricted environments
  }
}

export async function runSuiteQLQuery(
  query: string,
  signal?: AbortSignal,
  params?: SuiteQLQueryParams,
): Promise<unknown> {
  let endpoint = '/services/rest/query/v1/suiteql';
  if (params?.limit !== undefined || params?.offset !== undefined) {
    const searchParams = new URLSearchParams();
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    endpoint = `${endpoint}?${searchParams.toString()}`;
  }

  const target = resolveSameOriginNetSuiteHttpsUrl(endpoint, window.location.href);
  if (!target) throw new Error('The current NetSuite query origin is unavailable.');

  const response = await fetch(target.href, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Prefer: 'transient',
    },
    body: JSON.stringify({ q: query }),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const message = `SuiteQL HTTP ${response.status}: ${errorText || response.statusText}`;
    if (
      response.status === 403
      || errorText.includes('INSUFFICIENT_PERMISSION')
      || errorText.includes('REST Web Services')
    ) {
      throw new SuiteQLPermissionError(message);
    }
    throw new Error(message);
  }

  return response.json();
}

export async function runSuiteQLQueryAll(
  query: string,
  signal?: AbortSignal,
  maxItems = 10000,
): Promise<Record<string, unknown>[]> {
  const PAGE_SIZE = 1000;
  let offset = 0;
  const allItems: Record<string, unknown>[] = [];

  while (allItems.length < maxItems) {
    const raw = await runSuiteQLQuery(query, signal, { limit: PAGE_SIZE, offset });
    const items = isRecord(raw) && Array.isArray(raw.items) ? raw.items.filter(isRecord) : [];
    allItems.push(...items);

    const hasMore = isRecord(raw) && (raw.hasMore === true || raw.hasMore === 'true');
    if (!hasMore || items.length === 0 || items.length < PAGE_SIZE) {
      break;
    }
    offset += items.length;
  }

  return allItems;
}

function parseFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

let cachedParentFolderIds: Set<string> | null = null;

export function clearParentFolderCache(): void {
  cachedParentFolderIds = null;
}

export async function fetchFoldersViaSuiteQL(signal?: AbortSignal): Promise<ExplorerFolder[]> {
  // Query ONLY root/top-level folders (where parent is NULL or 0 or istoplevel = 'T')
  const query = `
    SELECT id, name, parent, isprivate, lastmodifieddate
    FROM MediaItemFolder
    WHERE isinactive = 'F' AND (parent IS NULL OR parent = 0 OR istoplevel = 'T')
    ORDER BY name ASC
  `;
  const items = await runSuiteQLQueryAll(query, signal);

  let parentIds = new Set<string>();
  try {
    const parentQuery = `
      SELECT DISTINCT parent
      FROM MediaItemFolder
      WHERE isinactive = 'F' AND parent IS NOT NULL AND parent != 0
    `;
    const parentItems = await runSuiteQLQueryAll(parentQuery, signal);
    parentIds = new Set(parentItems.map((p) => String(p.parent ?? '')).filter((p) => p && p !== '0'));
    cachedParentFolderIds = parentIds;
  } catch {
    // Graceful fallback if distinct parent query is restricted
  }

  return items.map((item) => {
    const id = String(item.id ?? '');
    const name = String(item.name ?? '');
    const parentVal = item.parent ? String(item.parent) : undefined;
    return {
      id,
      name,
      parent: parentVal && parentVal !== id && parentVal !== '0' ? parentVal : undefined,
      isPrivate: item.isprivate === 'T' || item.isprivate === true,
      lastModified: String(item.lastmodifieddate ?? ''),
      hasChildren: parentIds.has(id),
    };
  }).filter((f) => Boolean(f.id && f.name));
}

export async function fetchSubfoldersViaSuiteQL(
  parentFolderId: string,
  signal?: AbortSignal,
): Promise<ExplorerFolder[]> {
  const safeParent = escapeSuiteQLString(parentFolderId);
  const query = `
    SELECT id, name, parent, isprivate, lastmodifieddate
    FROM MediaItemFolder
    WHERE isinactive = 'F' AND parent = '${safeParent}'
    ORDER BY name ASC
  `;
  const items = await runSuiteQLQueryAll(query, signal);

  return items.map((item) => {
    const id = String(item.id ?? '');
    const name = String(item.name ?? '');
    const parentVal = item.parent ? String(item.parent) : undefined;
    return {
      id,
      name,
      parent: parentVal && parentVal !== id && parentVal !== '0' ? parentVal : undefined,
      isPrivate: item.isprivate === 'T' || item.isprivate === true,
      lastModified: String(item.lastmodifieddate ?? ''),
      hasChildren: cachedParentFolderIds ? cachedParentFolderIds.has(id) : undefined,
    };
  }).filter((f) => Boolean(f.id && f.name));
}

export async function fetchFolderByIdViaSuiteQL(
  folderId: string,
  signal?: AbortSignal,
): Promise<ExplorerFolder | undefined> {
  const safeId = escapeSuiteQLString(folderId);
  const query = `
    SELECT id, name, parent, isprivate, lastmodifieddate
    FROM MediaItemFolder
    WHERE id = '${safeId}' AND isinactive = 'F'
  `;
  const raw = await runSuiteQLQuery(query, signal);
  const items = isRecord(raw) && Array.isArray(raw.items) ? raw.items.filter(isRecord) : [];
  const item = items[0];
  if (!item) return undefined;

  const id = String(item.id ?? '');
  const name = String(item.name ?? '');
  const parentVal = item.parent ? String(item.parent) : undefined;
  return {
    id,
    name,
    parent: parentVal && parentVal !== id && parentVal !== '0' ? parentVal : undefined,
    isPrivate: item.isprivate === 'T' || item.isprivate === true,
    lastModified: String(item.lastmodifieddate ?? ''),
    hasChildren: cachedParentFolderIds ? cachedParentFolderIds.has(id) : undefined,
  };
}

export async function fetchFilesInFolderViaSuiteQL(
  folderId: string,
  signal?: AbortSignal,
): Promise<ExplorerFile[]> {
  const safeId = escapeSuiteQLString(folderId);
  const query = `
    SELECT id, name, folder, filesize, filetype, islink, isonline, lastmodifieddate, url
    FROM file
    WHERE folder = '${safeId}' AND isinactive = 'F'
    ORDER BY name ASC
  `;
  const items = await runSuiteQLQueryAll(query, signal);

  return items.map((item) => {
    const id = String(item.id ?? '');
    const name = String(item.name ?? '');
    const rawSize = Number(item.filesize ?? 0);
    const size = Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0;
    const type = String(item.filetype ?? '');
    const url = String(item.url ?? `/app/common/media/mediaitem.nl?id=${encodeURIComponent(id)}`);
    const lastModified = String(item.lastmodifieddate ?? '');
    const isOnline = item.isonline === 'T' || item.isonline === true;

    return {
      id,
      name,
      folderId,
      size,
      type,
      extension: parseFileExtension(name),
      url,
      lastModified,
      isOnline,
    };
  }).filter((f) => Boolean(f.id && f.name));
}

export async function searchFilesViaSuiteQL(
  queryText: string,
  signal?: AbortSignal,
): Promise<ExplorerFile[]> {
  const pattern = escapeSuiteQLLike(queryText.trim().toLowerCase());
  const query = `
    SELECT id, name, folder, filesize, filetype, islink, isonline, lastmodifieddate, url
    FROM file
    WHERE LOWER(name) LIKE '%${pattern}%' ESCAPE '\\' AND isinactive = 'F'
    ORDER BY name ASC
  `;
  const items = await runSuiteQLQueryAll(query, signal);

  return items.map((item) => {
    const id = String(item.id ?? '');
    const name = String(item.name ?? '');
    const folderId = String(item.folder ?? '');
    const rawSize = Number(item.filesize ?? 0);
    const size = Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0;
    const type = String(item.filetype ?? '');
    const url = String(item.url ?? `/app/common/media/mediaitem.nl?id=${encodeURIComponent(id)}`);
    const lastModified = String(item.lastmodifieddate ?? '');
    const isOnline = item.isonline === 'T' || item.isonline === true;

    return {
      id,
      name,
      folderId,
      size,
      type,
      extension: parseFileExtension(name),
      url,
      lastModified,
      isOnline,
    };
  }).filter((f) => Boolean(f.id && f.name));
}
