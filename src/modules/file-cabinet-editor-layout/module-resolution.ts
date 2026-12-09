import type { ModuleInfo } from '../suitescript-module-navigator/module.entry';
import { matchesNetSuiteMatchPatterns } from '../../core/netsuite/hosts';
import { isRecord } from '../../core/utils/types';

export function escapeSuiteQLString(value: string): string {
  return String(value).replace(/'/g, "''");
}

export function escapeSuiteQLLike(value: string): string {
  return escapeSuiteQLString(value).replace(/([\\%_])/g, '\\$1');
}

export function buildSuiteQLForModule(moduleInfo: ModuleInfo): string {
  const fileName = escapeSuiteQLString(moduleInfo.fileName);
  const modulePath = escapeSuiteQLLike(moduleInfo.path);
  const fileNamePattern = escapeSuiteQLLike(moduleInfo.fileName);

  return `
      SELECT id, name, url
      FROM file
      WHERE name = '${fileName}'
         OR url LIKE '%${modulePath}%' ESCAPE '\\'
         OR url LIKE '%${fileNamePattern}%' ESCAPE '\\'
      ORDER BY id DESC
  `;
}

export async function runSuiteQL(query: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch('/services/rest/query/v1/suiteql', {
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
    throw new Error(`SuiteQL HTTP ${response.status}: ${errorText || response.statusText}`);
  }

  return response.json();
}

function resolveRelativeFilePath(folder: string[], modulePath: string): string | null {
  const segments = [...folder];
  for (const segment of modulePath.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!segments.length) return null;
      segments.pop();
    } else segments.push(segment);
  }
  const path = segments.join('/');
  return /\.js$/i.test(path) ? path : `${path}.js`;
}

async function readNativeFileFolder(id: string, origin: string, signal: AbortSignal): Promise<string[] | null> {
  const url = new URL('/app/common/media/mediaitem.nl', origin);
  url.searchParams.set('id', id);
  const response = await fetch(url.href, { method: 'GET', credentials: 'same-origin', redirect: 'error', signal });
  if (!response.ok || (response.url && new URL(response.url).href !== url.href)) return null;
  const html = await response.text();
  if (html.length > 2_000_000) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const link = doc.querySelector('[data-field-name="folder"] a[href*="mediaitemfolders.nl?folder="], #folder_fs a[href*="mediaitemfolders.nl?folder="]');
  const text = link?.textContent?.trim();
  if (!text || text.length > 4_096) return null;
  return text.split(/\s+:\s+/).map(part => part.trim());
}

export async function resolveFileWithSuiteQL(
  moduleInfo: ModuleInfo,
  signal?: AbortSignal,
  sourceUrl: string = window.location.href,
): Promise<{ id: string; name: string } | null> {
  const data = await runSuiteQL(buildSuiteQLForModule(moduleInfo), signal);
  const items = isRecord(data) && Array.isArray(data.items)
    ? data.items.filter(isRecord)
    : [];
  const normalized = items
    .map((item) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? ''),
      url: String(item.url ?? ''),
    }))
    .filter((item) => /^[1-9]\d*$/.test(item.id) && item.name);

  if (/^\.{1,2}\//.test(moduleInfo.path)) {
    const source = new URL(sourceUrl);
    const sourceId = source.searchParams.get('id') ?? '';
    if (!matchesNetSuiteMatchPatterns(source.href) || !/^[1-9]\d*$/.test(sourceId) ||
      !/^\/app\/common\/(?:media|record|scripting)\/(?:edittextmediaitem|mediaitem)\.nl$/i.test(source.pathname)) return null;
    const candidates = normalized.filter(item => item.name.toLowerCase() === moduleInfo.fileName.toLowerCase());
    if (!candidates.length || candidates.length > 10) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    const timeout = setTimeout(abort, 8_000);
    try {
      const folder = await readNativeFileFolder(sourceId, source.origin, controller.signal);
      if (!folder) return null;
      const expected = resolveRelativeFilePath(folder, moduleInfo.path)?.toLowerCase();
      if (!expected) return null;
      const matches = await Promise.all(candidates.map(async item => {
        const candidateFolder = await readNativeFileFolder(item.id, source.origin, controller.signal);
        return candidateFolder && `${candidateFolder.join('/')}/${item.name}`.toLowerCase() === expected ? item : null;
      }));
      const exact = matches.filter((item): item is typeof candidates[number] => item !== null);
      return exact.length === 1 ? { id: exact[0].id, name: exact[0].name } : null;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  const normalizedModulePath = moduleInfo.path.replace(/\\/g, '/').toLowerCase();
  const expectedPaths = [
    normalizedModulePath,
    /\.js$/i.test(normalizedModulePath) ? normalizedModulePath : `${normalizedModulePath}.js`,
  ];
  const exactByPath = normalized.filter((item) => {
    let itemUrl = item.url.replace(/\\/g, '/').toLowerCase().replace(/[?#].*$/, '');
    try { itemUrl = decodeURIComponent(itemUrl); } catch { /* Keep the returned URL. */ }
    return expectedPaths.some((path) => itemUrl === path || itemUrl.endsWith(`/${path}`));
  });
  if (exactByPath.length === 1) {
    return { id: exactByPath[0].id, name: exactByPath[0].name };
  }

  const exactByName = normalized.filter(
    (item) => item.name.toLowerCase() === moduleInfo.fileName.toLowerCase(),
  );
  if (exactByName.length === 1) {
    return { id: exactByName[0].id, name: exactByName[0].name };
  }
  return null;
}

export function buildNetSuiteSearchUrls(
  moduleInfo: ModuleInfo,
  origin: string = window.location.origin,
): string[] {
  const byName = new URL('/app/common/search/searchresults.nl', origin);
  byName.searchParams.set('searchtype', 'File');
  byName.searchParams.set('File_NAME', moduleInfo.fileName);
  const byDescription = new URL('/app/common/search/searchresults.nl', origin);
  byDescription.searchParams.set('searchtype', 'File');
  byDescription.searchParams.set('File_DESCRIPTION', moduleInfo.path);
  const search = new URL('/app/common/search/search.nl', origin);
  search.searchParams.set('searchtype', 'File');
  return [byName.toString(), byDescription.toString(), search.toString()];
}
