import { isReadOnlySuiteQl } from '../../../core/page-bridge/suiteql-readonly';
import { isRecord } from '../../../core/utils/types';

export const SUITEQL_HISTORY_STORAGE_KEY = 'suiteQlScratchpadHistory';
export const SUITEQL_HISTORY_LIMIT = 20;
export const SUITEQL_SNIPPETS_STORAGE_KEY = 'suiteQlScratchpadSnippets';
export const SUITEQL_SNIPPET_LIMIT = 30;
export const SUITEQL_VARIABLES_STORAGE_KEY = 'suiteQlScratchpadVariables';
export const SUITEQL_VARIABLE_LIMIT = 20;
export const SUITEQL_QUERY_MAX_LENGTH = 1_000_000;
export const SUITEQL_HISTORY_STORAGE_MAX_BYTES = 2_000_000;
export const SUITEQL_SNIPPETS_STORAGE_MAX_BYTES = 3_000_000;
export const SUITEQL_VARIABLES_STORAGE_MAX_BYTES = 64_000;

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}
export interface SuiteQlHistoryEntry {
  createdAt: string;
  id: string;
  query: string;
  rowCount: number;
}

export interface SuiteQlSnippetEntry {
  createdAt: string;
  id: string;
  name: string;
  query: string;
}

export interface SuiteQlVariableEntry {
  name: string;
  updatedAt: string;
  value: string;
}

export function hashSuiteQlQuery(query: string): string {
  let hash = 0;
  for (let index = 0; index < query.length; index += 1) {
    hash = (hash * 31 + query.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

export function createSuiteQlHistoryEntry(
  query: string,
  rowCount: number,
  createdAt = new Date(),
): SuiteQlHistoryEntry {
  const normalizedQuery = query.trim();

  return {
    createdAt: createdAt.toISOString(),
    id: `${createdAt.getTime().toString(36)}-${hashSuiteQlQuery(normalizedQuery)}`,
    query: normalizedQuery,
    rowCount,
  };
}

export function normalizeSuiteQlHistory(
  entries: readonly Partial<SuiteQlHistoryEntry>[],
  limit = SUITEQL_HISTORY_LIMIT,
): SuiteQlHistoryEntry[] {
  const seenQueries = new Set<string>();
  const normalized: SuiteQlHistoryEntry[] = [];

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const query = typeof entry.query === 'string' ? entry.query.trim() : '';
    if (!query) continue;

    const queryKey = query.replace(/\s+/g, ' ').toLowerCase();
    if (seenQueries.has(queryKey)) continue;
    seenQueries.add(queryKey);

    normalized.push({
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date(0).toISOString(),
      id: typeof entry.id === 'string' ? entry.id : hashSuiteQlQuery(query),
      query,
      rowCount: typeof entry.rowCount === 'number' ? entry.rowCount : 0,
    });

    if (normalized.length >= limit) break;
  }

  return normalized;
}

function deriveSuiteQlSnippetName(query: string, name?: string): string {
  const explicitName = name?.trim().replace(/\s+/g, ' ');
  if (explicitName) return explicitName.slice(0, 80);
  const fallback = query.trim().replace(/\s+/g, ' ');
  return (fallback || 'Untitled SuiteQL snippet').slice(0, 80);
}

export function createSuiteQlSnippetEntry(
  query: string,
  name?: string,
  createdAt = new Date(),
): SuiteQlSnippetEntry {
  const normalizedQuery = query.trim();

  return {
    createdAt: createdAt.toISOString(),
    id: `${createdAt.getTime().toString(36)}-${hashSuiteQlQuery(normalizedQuery)}`,
    name: deriveSuiteQlSnippetName(normalizedQuery, name),
    query: normalizedQuery,
  };
}

export function normalizeSuiteQlSnippets(
  entries: readonly Partial<SuiteQlSnippetEntry>[],
  limit = SUITEQL_SNIPPET_LIMIT,
): SuiteQlSnippetEntry[] {
  const seenQueries = new Set<string>();
  const normalized: SuiteQlSnippetEntry[] = [];

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const query = typeof entry.query === 'string' ? entry.query.trim() : '';
    if (!query || !isReadOnlySuiteQl(query)) continue;

    const queryKey = query.replace(/\s+/g, ' ').toLowerCase();
    if (seenQueries.has(queryKey)) continue;
    seenQueries.add(queryKey);

    normalized.push({
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date(0).toISOString(),
      id: typeof entry.id === 'string' ? entry.id : hashSuiteQlQuery(query),
      name: deriveSuiteQlSnippetName(query, typeof entry.name === 'string' ? entry.name : undefined),
      query,
    });

    if (normalized.length >= limit) break;
  }

  return normalized;
}

export function normalizeSuiteQlVariableName(name: string | undefined): string | undefined {
  const normalized = name?.trim().replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '').toLowerCase();
  if (!normalized || !/^[a-z_][a-z0-9_]{0,31}$/.test(normalized)) return undefined;
  return normalized;
}

export function createSuiteQlVariableEntry(
  name: string,
  value: string,
  updatedAt = new Date(),
): SuiteQlVariableEntry {
  const normalizedName = normalizeSuiteQlVariableName(name);
  if (!normalizedName) throw new Error('SuiteQL variable names may use letters, numbers, and underscores only.');

  return {
    name: normalizedName,
    updatedAt: updatedAt.toISOString(),
    value: value.trim().slice(0, 200),
  };
}

export function normalizeSuiteQlVariables(
  entries: readonly Partial<SuiteQlVariableEntry>[],
  limit = SUITEQL_VARIABLE_LIMIT,
): SuiteQlVariableEntry[] {
  const seenNames = new Set<string>();
  const normalized: SuiteQlVariableEntry[] = [];

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const name = normalizeSuiteQlVariableName(entry.name);
    if (!name || seenNames.has(name)) continue;
    seenNames.add(name);

    normalized.push({
      name,
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date(0).toISOString(),
      value: typeof entry.value === 'string' ? entry.value.trim().slice(0, 200) : '',
    });

    if (normalized.length >= limit) break;
  }

  return normalized;
}

export function fitSuiteQlHistoryToStorageBudget(
  entries: readonly Partial<SuiteQlHistoryEntry>[],
  maxBytes = SUITEQL_HISTORY_STORAGE_MAX_BYTES,
): SuiteQlHistoryEntry[] {
  const fitted = normalizeSuiteQlHistory(entries);
  while (fitted.length && byteLength(fitted) > maxBytes) fitted.pop();
  return fitted;
}

export function isSuiteQlCollectionWithinStorageBudget(
  value: unknown,
  maxBytes: number,
): boolean {
  try {
    return byteLength(value) <= maxBytes;
  } catch {
    return false;
  }
}
export function normalizeStoredSuiteQlHistory(value: unknown): SuiteQlHistoryEntry[] {
  return Array.isArray(value) ? normalizeSuiteQlHistory(value) : [];
}

export function normalizeStoredSuiteQlSnippets(value: unknown): SuiteQlSnippetEntry[] {
  return Array.isArray(value) ? normalizeSuiteQlSnippets(value) : [];
}

export function normalizeStoredSuiteQlVariables(value: unknown): SuiteQlVariableEntry[] {
  return Array.isArray(value) ? normalizeSuiteQlVariables(value) : [];
}

