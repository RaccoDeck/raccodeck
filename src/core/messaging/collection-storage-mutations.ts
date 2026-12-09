import {
  COLOR_THEME_SURFACE_KEYS as COLOR_THEME_SURFACE_KEY_LIST,
  COLOR_THEME_TOKEN_KEYS as COLOR_THEME_TOKEN_KEY_LIST,
  type CustomColorTheme,
} from '../../platform/domains/services/color-theme-library';
import type { SavedSearchTemplate } from '../../platform/domains/services/saved-search-templates';
import type { FormulaLibraryEntry } from '../../platform/domains/services/formula-library-records';
import type {
  ExportAuditEntry,
  TabPreset,
} from '../../platform/domains/services/collection-storage-records';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX,
  isCanonicalAccountSwitcherGroupingDetectedGroup,
  type AccountSwitcherGroupingDetectedGroup,
} from '../../platform/domains/services/account-switcher-grouping';
import {
  isCanonicalRoleAccountSwitcherAccountCatalogEntry,
  ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_LIMIT,
  type RoleAccountSwitcherAccountCatalogEntry,
} from '../../platform/domains/services/role-account-catalog';
import { isReadOnlySuiteQl } from '../page-bridge/suiteql-readonly';
import {
  normalizeRecentNetSuitePageEntry,
  type RecentNetSuitePageEntry,
} from '../../platform/domains/services/recent-net-suite-pages';
import {
  SUITEQL_QUERY_MAX_LENGTH,
  type SuiteQlHistoryEntry,
  type SuiteQlSnippetEntry,
  type SuiteQlVariableEntry,
} from '../../platform/domains/services/suiteql-storage';

export const COLLECTION_STORAGE_MUTATION_SOURCE = 'netsuite-powertoys-collection-storage';
export const COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION = 1;
export const COLLECTION_STORAGE_MUTATION_MAX_BYTES = 1_000_000;
export const COLLECTION_STORAGE_SUITEQL_MUTATION_MAX_BYTES = 1_200_000;

export type CollectionStorageMutation =
  | {
      groups: AccountSwitcherGroupingDetectedGroup[];
      type: 'account-grouping.detected-groups-merge';
    }
  | {
      entries: RoleAccountSwitcherAccountCatalogEntry[];
      type: 'account-grouping.account-catalog-replace';
    }
  | { template: SavedSearchTemplate; type: 'saved-search.template-upsert' }
  | { id: string; type: 'saved-search.template-remove' }
  | { templates: SavedSearchTemplate[]; type: 'saved-search.templates-merge' }
  | { entry: FormulaLibraryEntry; type: 'formula-library.entry-upsert' }
  | { id: string; type: 'formula-library.entry-remove' }
  | { theme: CustomColorTheme; type: 'color-theme.theme-upsert' }
  | { id: string; type: 'color-theme.theme-remove' }
  | { themes: CustomColorTheme[]; type: 'color-theme.themes-merge' }
  | { entry: RecentNetSuitePageEntry; limit: number; type: 'recent-pages.record' }
  | { type: 'recent-pages.clear' }
  | { entry: SuiteQlHistoryEntry; type: 'suiteql.history-upsert' }
  | { type: 'suiteql.history-clear' }
  | { entry: SuiteQlSnippetEntry; type: 'suiteql.snippet-upsert' }
  | { id: string; type: 'suiteql.snippet-remove' }
  | { type: 'suiteql.snippets-clear' }
  | { entry: SuiteQlVariableEntry; type: 'suiteql.variable-upsert' }
  | { name: string; type: 'suiteql.variable-remove' }
  | { type: 'suiteql.variables-clear' }
  | { entries: ExportAuditEntry[]; type: 'export-audit.history-replace' }
  | { presets: TabPreset[]; type: 'record-tab-presets.replace' };

export interface CollectionStorageMutationRequest {
  correlationId: string;
  mutation: CollectionStorageMutation;
  schemaVersion: typeof COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION;
  source: typeof COLLECTION_STORAGE_MUTATION_SOURCE;
}

export type CollectionStorageMutationResponse =
  | {
      correlationId: string;
      ok: true;
      schemaVersion: typeof COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof COLLECTION_STORAGE_MUTATION_SOURCE;
    }
  | {
      correlationId: string;
      error: string;
      ok: false;
      schemaVersion: typeof COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof COLLECTION_STORAGE_MUTATION_SOURCE;
    };

const COLOR_THEME_TOKEN_KEYS = new Set<string>(COLOR_THEME_TOKEN_KEY_LIST);
const COLOR_THEME_SURFACE_KEYS = new Set<string>(COLOR_THEME_SURFACE_KEY_LIST);

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key)) &&
    required.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isBoundedString(
  value: unknown,
  maxLength: number,
  options: { allowEmpty?: boolean } = {},
): value is string {
  return typeof value === 'string' &&
    value.length <= maxLength &&
    (options.allowEmpty || value.trim().length > 0);
}

function isSafeId(value: unknown, maxLength: number): value is string {
  return isBoundedString(value, maxLength) &&
    !/[\u0000-\u001f\u007f]/.test(value) &&
    value !== '__proto__' &&
    value !== 'constructor' &&
    value !== 'prototype';
}

function isAccountSwitcherDetectedGroup(
  value: unknown,
): value is AccountSwitcherGroupingDetectedGroup {
  return isRecord(value) &&
    hasOnlyKeys(value, ['bucket', 'id', 'label', 'labelPriority'], ['id', 'label']) &&
    isCanonicalAccountSwitcherGroupingDetectedGroup(value);
}

function isSavedSearchSection(value: unknown): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, ['title', 'headers', 'rows'])) return false;
  if (!isBoundedString(value.title, 160, { allowEmpty: true }) ||
    !Array.isArray(value.headers) ||
    value.headers.length > 50 ||
    !value.headers.every((header) => isBoundedString(header, 160, { allowEmpty: true })) ||
    !Array.isArray(value.rows) ||
    value.rows.length > 100) {
    return false;
  }

  return value.rows.every((row) =>
    Array.isArray(row) &&
    row.length <= 50 &&
    row.every((cell) => isBoundedString(cell, 500, { allowEmpty: true })),
  );
}

function isSavedSearchModel(value: unknown): boolean {
  return isRecord(value) &&
    hasOnlyKeys(value, ['id', 'searchType', 'criteria', 'columns']) &&
    isSafeId(value.id, 80) &&
    isBoundedString(value.searchType, 80) &&
    Array.isArray(value.criteria) &&
    value.criteria.every(isSavedSearchSection) &&
    Array.isArray(value.columns) &&
    value.columns.every(isSavedSearchSection);
}

function isSavedSearchTemplate(value: unknown): value is SavedSearchTemplate {
  return isRecord(value) &&
    hasOnlyKeys(value, ['createdAt', 'id', 'model', 'name', 'searchType']) &&
    isBoundedString(value.createdAt, 256) &&
    isSafeId(value.id, 80) &&
    isSavedSearchModel(value.model) &&
    isBoundedString(value.name, 120) &&
    isBoundedString(value.searchType, 80, { allowEmpty: true });
}

function isFormulaLibraryEntry(value: unknown): value is FormulaLibraryEntry {
  return isRecord(value) && hasOnlyKeys(value, ['createdAt', 'id', 'name', 'text']) && isBoundedString(value.createdAt, 64) && isSafeId(value.id, 80) && isBoundedString(value.name, 120) && isBoundedString(value.text, 20_000);
}

function isColorThemeTokens(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 &&
    entries.length <= COLOR_THEME_TOKEN_KEYS.size &&
    entries.every(([key, color]) =>
      COLOR_THEME_TOKEN_KEYS.has(key) &&
      typeof color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(color),
    );
}

function isColorThemeSurfaceMappings(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, mapping]) =>
    COLOR_THEME_SURFACE_KEYS.has(key) &&
    isBoundedString(mapping, 128, { allowEmpty: true }),
  );
}

function isCustomColorTheme(value: unknown): value is CustomColorTheme {
  return isRecord(value) &&
    hasOnlyKeys(
      value,
      [
        'baseThemeId',
        'createdAt',
        'id',
        'name',
        'surfaceMappings',
        'tokens',
        'updatedAt',
      ],
      ['createdAt', 'id', 'name', 'tokens', 'updatedAt'],
    ) &&
    (value.baseThemeId === undefined || isSafeId(value.baseThemeId, 128)) &&
    isBoundedString(value.createdAt, 128) &&
    isSafeId(value.id, 128) &&
    isBoundedString(value.name, 80) &&
    isColorThemeSurfaceMappings(value.surfaceMappings) &&
    isColorThemeTokens(value.tokens) &&
    isBoundedString(value.updatedAt, 128);
}

function isCanonicalIsoDate(value: unknown): value is string {
  if (!isBoundedString(value, 128)) return false;
  try {
    return new Date(value).toISOString() === value;
  } catch {
    return false;
  }
}

function isRecentNetSuitePageEntry(value: unknown): value is RecentNetSuitePageEntry {
  return normalizeRecentNetSuitePageEntry(value, { strict: true })?.visits === 1;
}

function isSuiteQlHistoryEntry(value: unknown): value is SuiteQlHistoryEntry {
  return isRecord(value) &&
    hasOnlyKeys(value, ['createdAt', 'id', 'query', 'rowCount']) &&
    isCanonicalIsoDate(value.createdAt) &&
    isSafeId(value.id, 256) &&
    isBoundedString(value.query, SUITEQL_QUERY_MAX_LENGTH) &&
    isReadOnlySuiteQl(value.query) &&
    typeof value.rowCount === 'number' &&
    Number.isSafeInteger(value.rowCount) &&
    value.rowCount >= 0;
}

function isSuiteQlSnippetEntry(value: unknown): value is SuiteQlSnippetEntry {
  return isRecord(value) &&
    hasOnlyKeys(value, ['createdAt', 'id', 'name', 'query']) &&
    isCanonicalIsoDate(value.createdAt) &&
    isSafeId(value.id, 256) &&
    isBoundedString(value.name, 80) &&
    isBoundedString(value.query, SUITEQL_QUERY_MAX_LENGTH) &&
    isReadOnlySuiteQl(value.query);
}

function isSuiteQlVariableEntry(value: unknown): value is SuiteQlVariableEntry {
  return isRecord(value) &&
    hasOnlyKeys(value, ['name', 'updatedAt', 'value']) &&
    typeof value.name === 'string' &&
    /^[a-z_][a-z0-9_]{0,31}$/.test(value.name) &&
    isCanonicalIsoDate(value.updatedAt) &&
    isBoundedString(value.value, 200, { allowEmpty: true });
}

function isExportAuditEntry(value: unknown): value is ExportAuditEntry {
  return isRecord(value) &&
    hasOnlyKeys(value, ['format', 'id', 'recordType', 'rowCount', 'sourceModule', 'timestamp', 'title'], ['format', 'id', 'timestamp', 'title']) &&
    ['CSV', 'XLSX', 'JSON', 'SUITESCRIPT', 'XML', 'TEXT'].includes(String(value.format)) &&
    isSafeId(value.id, 128) &&
    isCanonicalIsoDate(value.timestamp) &&
    isBoundedString(value.title, 300, { allowEmpty: true }) &&
    (value.recordType === undefined || isBoundedString(value.recordType, 160, { allowEmpty: true })) &&
    (value.sourceModule === undefined || isBoundedString(value.sourceModule, 160, { allowEmpty: true })) &&
    (value.rowCount === undefined || (typeof value.rowCount === 'number' && Number.isSafeInteger(value.rowCount) && value.rowCount >= 0));
}

function isTabPresetItem(value: unknown): boolean {
  return isRecord(value) &&
    hasOnlyKeys(value, ['id', 'recordType', 'title', 'url'], ['id', 'title', 'url']) &&
    isSafeId(value.id, 128) &&
    isBoundedString(value.title, 300, { allowEmpty: true }) &&
    isBoundedString(value.url, 2_048) &&
    (value.recordType === undefined || isBoundedString(value.recordType, 160, { allowEmpty: true }));
}

function isTabPreset(value: unknown): value is TabPreset {
  return isRecord(value) &&
    hasOnlyKeys(value, ['color', 'createdAt', 'description', 'id', 'name', 'tabs'], ['createdAt', 'id', 'name', 'tabs']) &&
    isSafeId(value.id, 128) &&
    isCanonicalIsoDate(value.createdAt) &&
    isBoundedString(value.name, 160) &&
    (value.color === undefined || (typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color))) &&
    (value.description === undefined || isBoundedString(value.description, 1_000, { allowEmpty: true })) &&
    Array.isArray(value.tabs) && value.tabs.length <= 50 && value.tabs.every(isTabPresetItem);
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

function isMutation(value: unknown): value is CollectionStorageMutation {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'account-grouping.detected-groups-merge':
      return hasOnlyKeys(value, ['type', 'groups']) &&
        Array.isArray(value.groups) &&
        value.groups.length > 0 &&
        value.groups.length <= ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX &&
        value.groups.every(isAccountSwitcherDetectedGroup);
    case 'account-grouping.account-catalog-replace':
      return hasOnlyKeys(value, ['type', 'entries']) &&
        Array.isArray(value.entries) &&
        value.entries.length <= ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_LIMIT &&
        value.entries.every(isCanonicalRoleAccountSwitcherAccountCatalogEntry);
    case 'saved-search.template-upsert':
      return hasOnlyKeys(value, ['type', 'template']) &&
        isSavedSearchTemplate(value.template);
    case 'saved-search.template-remove':
      return hasOnlyKeys(value, ['type', 'id']) && isSafeId(value.id, 80);
    case 'saved-search.templates-merge':
      return hasOnlyKeys(value, ['type', 'templates']) &&
        Array.isArray(value.templates) &&
        value.templates.length <= 30 &&
        value.templates.every(isSavedSearchTemplate);
    case 'formula-library.entry-upsert':
      return hasOnlyKeys(value, ['type', 'entry']) && isFormulaLibraryEntry(value.entry);
    case 'formula-library.entry-remove':
      return hasOnlyKeys(value, ['type', 'id']) && isSafeId(value.id, 80);
    case 'color-theme.theme-upsert':
      return hasOnlyKeys(value, ['type', 'theme']) && isCustomColorTheme(value.theme);
    case 'color-theme.theme-remove':
      return hasOnlyKeys(value, ['type', 'id']) &&
        isSafeId(value.id, COLLECTION_STORAGE_MUTATION_MAX_BYTES);
    case 'color-theme.themes-merge':
      return hasOnlyKeys(value, ['type', 'themes']) &&
        Array.isArray(value.themes) &&
        value.themes.every(isCustomColorTheme);

    case 'recent-pages.record':
      return hasOnlyKeys(value, ['type', 'entry', 'limit']) &&
        isRecentNetSuitePageEntry(value.entry) &&
        typeof value.limit === 'number' &&
        Number.isInteger(value.limit) &&
        value.limit >= 5 &&
        value.limit <= 100;
    case 'recent-pages.clear':
      return hasOnlyKeys(value, ['type']);
    case 'suiteql.history-upsert':
      return hasOnlyKeys(value, ['type', 'entry']) &&
        isSuiteQlHistoryEntry(value.entry);
    case 'suiteql.history-clear':
    case 'suiteql.snippets-clear':
    case 'suiteql.variables-clear':
      return hasOnlyKeys(value, ['type']);
    case 'suiteql.snippet-upsert':
      return hasOnlyKeys(value, ['type', 'entry']) &&
        isSuiteQlSnippetEntry(value.entry);
    case 'suiteql.snippet-remove':
      return hasOnlyKeys(value, ['type', 'id']) &&
        isSafeId(value.id, COLLECTION_STORAGE_MUTATION_MAX_BYTES);
    case 'suiteql.variable-upsert':
      return hasOnlyKeys(value, ['type', 'entry']) &&
        isSuiteQlVariableEntry(value.entry);
    case 'suiteql.variable-remove':
      return hasOnlyKeys(value, ['type', 'name']) &&
        typeof value.name === 'string' &&
        /^[a-z_][a-z0-9_]{0,31}$/.test(value.name);
    case 'export-audit.history-replace':
      return hasOnlyKeys(value, ['type', 'entries']) &&
        Array.isArray(value.entries) && value.entries.length <= 200 &&
        value.entries.every(isExportAuditEntry);
    case 'record-tab-presets.replace':
      return hasOnlyKeys(value, ['type', 'presets']) &&
        Array.isArray(value.presets) && value.presets.length <= 50 &&
        value.presets.every(isTabPreset);
    default:
      return false;
  }
}

function payloadLimit(value: unknown): number {
  if (isRecord(value) && isRecord(value.mutation)) {
    const type = value.mutation.type;
    if (type === 'suiteql.history-upsert' || type === 'suiteql.snippet-upsert') {
      return COLLECTION_STORAGE_SUITEQL_MUTATION_MAX_BYTES;
    }
  }
  return COLLECTION_STORAGE_MUTATION_MAX_BYTES;
}

function isWithinPayloadLimit(value: unknown): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <=
      payloadLimit(value);
  } catch {
    return false;
  }
}

/**
 * Splits already-normalized detected groups into request-sized batches.
 *
 * The byte budget uses the largest correlation id accepted by the wire schema,
 * so every returned batch remains valid when the client adds its real id.
 */
export function createAccountSwitcherDetectedGroupBatches(
  groups: readonly AccountSwitcherGroupingDetectedGroup[],
): AccountSwitcherGroupingDetectedGroup[][] {
  if (!groups.length) return [];

  const encoder = new TextEncoder();
  const emptyRequest: CollectionStorageMutationRequest = {
    correlationId: 'x'.repeat(128),
    mutation: {
      groups: [],
      type: 'account-grouping.detected-groups-merge',
    },
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  };
  const emptyRequestBytes = encoder.encode(JSON.stringify(emptyRequest)).byteLength;
  const batches: AccountSwitcherGroupingDetectedGroup[][] = [];
  let batch: AccountSwitcherGroupingDetectedGroup[] = [];
  let batchBytes = emptyRequestBytes;

  for (const group of groups) {
    if (!isAccountSwitcherDetectedGroup(group)) {
      throw new Error('Detected account grouping batch contains a non-canonical group.');
    }

    const groupBytes = encoder.encode(JSON.stringify(group)).byteLength;
    const addedBytes = groupBytes + (batch.length ? 1 : 0);
    const exceedsCount =
      batch.length >= ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX;
    const exceedsBytes = batchBytes + addedBytes > COLLECTION_STORAGE_MUTATION_MAX_BYTES;

    if (batch.length && (exceedsCount || exceedsBytes)) {
      batches.push(batch);
      batch = [];
      batchBytes = emptyRequestBytes;
    }

    if (batchBytes + groupBytes > COLLECTION_STORAGE_MUTATION_MAX_BYTES) {
      throw new Error('A detected account grouping entry exceeds the mutation byte budget.');
    }

    batch.push(group);
    batchBytes += groupBytes + (batch.length > 1 ? 1 : 0);
  }

  if (batch.length) batches.push(batch);
  return batches;
}

export function isCollectionStorageMutationEnvelope(value: unknown): value is Record<string, unknown> & {
  source: typeof COLLECTION_STORAGE_MUTATION_SOURCE;
} {
  return isRecord(value) && value.source === COLLECTION_STORAGE_MUTATION_SOURCE;
}

export function isCollectionStorageMutationRequest(
  value: unknown,
): value is CollectionStorageMutationRequest {
  return isCollectionStorageMutationEnvelope(value) &&
    hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'mutation']) &&
    value.schemaVersion === COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION &&
    isCorrelationId(value.correlationId) &&
    isMutation(value.mutation) &&
    isWithinPayloadLimit(value);
}

export function isCollectionStorageMutationResponse(
  value: unknown,
): value is CollectionStorageMutationResponse {
  if (!isRecord(value) ||
    value.source !== COLLECTION_STORAGE_MUTATION_SOURCE ||
    value.schemaVersion !== COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION ||
    !isCorrelationId(value.correlationId) ||
    typeof value.ok !== 'boolean' ||
    !isWithinPayloadLimit(value)) {
    return false;
  }

  if (value.ok) {
    return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok']);
  }

  return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok', 'error']) &&
    isBoundedString(value.error, 500);
}

let correlationSequence = 0;

export function createCollectionStorageMutationRequest(
  mutation: CollectionStorageMutation,
): CollectionStorageMutationRequest {
  correlationSequence += 1;
  const request: CollectionStorageMutationRequest = {
    correlationId: `csm-${Date.now().toString(36)}-${correlationSequence.toString(36)}`,
    mutation,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  };

  if (!isCollectionStorageMutationRequest(request)) {
    throw new Error('Collection storage mutation payload is invalid or too large.');
  }
  return request;
}
