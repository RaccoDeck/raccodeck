import type { FeatureSettingValue } from '../../../core/storage/feature-toggles';
import { isRecord as isPlainObject } from '../../../core/utils/types';
import { parseAccountEnvironment, type GroupInfo } from './account-switcher-domain';

export const ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA = 1;
export const ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY = 'configJson';
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY = 'nsp.accountSwitcherGrouping.detectedConfig';
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_BUCKET_MAX_LENGTH = 128;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_BYTES = 500_000;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS = 2_000;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_ID_MAX_LENGTH = 256;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_LABEL_MAX_LENGTH = 500;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX = 2_000;
export const ACCOUNT_SWITCHER_GROUPING_DETECTED_PRIORITY_MAX = 1_000_000;

export type AccountSwitcherGroupingBucketDisplayMode = 'flat' | 'grouped';

export type AccountSwitcherGroupingConfigV1 = {
  accountAliases: Record<string, string>;
  accountFamilyAliases: Record<string, string>;
  bucketAssignments: Record<string, string>;
  bucketDisplayModes: Record<string, AccountSwitcherGroupingBucketDisplayMode>;
  bucketOrder: string[];
  favorites: string[];
  hiddenBuckets: string[];
  labels: Record<string, string>;
  order: string[];
  rootLabelPriorities: Record<string, number>;
  roots: Record<string, string>;
  schemaVersion: typeof ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA;
  singletonAsHeader: boolean;
  sortAsc: boolean;
};

export type AccountSwitcherGroupingDetectedGroup = {
  bucket?: string;
  id: string;
  label: string;
  labelPriority?: number;
};

export type AccountSwitcherGroupingResolvedGroup = {
  bucketKey: string;
  bucketLabel: string;
  groupKey: string;
  label: string;
  orderIndex: number;
};

const DEFAULT_LABELS: Record<string, string> = {
  acs: 'ACS',
  current: 'Current account',
  default: 'Default',
  demo: 'Demo / sandbox',
  'nscs-next': 'NSCS NEXT',
  oci: 'OCI / APM',
  other: 'Other accounts',
  tstdrv: 'TSTDRV',
};

const SPECIAL_BUCKET_ORDER = ['current', 'tstdrv', 'nscs-next', 'acs', 'demo', 'oci', 'other'];

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isSafeDetectedKey(value: string, maxLength: number): boolean {
  return value.length > 0 &&
    value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/.test(value) &&
    value !== '__proto__' &&
    value !== 'constructor' &&
    value !== 'prototype';
}

function normalizeDetectedLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_LABEL_MAX_LENGTH)
    .trim();
}

export function normalizeAccountSwitcherGroupingDetectedGroup(
  value: unknown,
): AccountSwitcherGroupingDetectedGroup | null {
  if (!isPlainObject(value)) return null;

  const id = normalizeString(value.id);
  if (!isSafeDetectedKey(
    id,
    ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_ID_MAX_LENGTH,
  )) {
    return null;
  }

  const label = normalizeDetectedLabel(value.label);
  if (!label) return null;

  const bucketCandidate = normalizeString(value.bucket);
  const bucket = bucketCandidate &&
    isSafeDetectedKey(
      bucketCandidate,
      ACCOUNT_SWITCHER_GROUPING_DETECTED_BUCKET_MAX_LENGTH,
    )
    ? bucketCandidate
    : undefined;
  const priority = typeof value.labelPriority === 'number' &&
    Number.isFinite(value.labelPriority) &&
    value.labelPriority >= 0 &&
    value.labelPriority <= ACCOUNT_SWITCHER_GROUPING_DETECTED_PRIORITY_MAX
    ? value.labelPriority
    : undefined;

  return {
    ...(bucket ? { bucket } : {}),
    id,
    label,
    ...(priority === undefined ? {} : { labelPriority: priority }),
  };
}

export function isCanonicalAccountSwitcherGroupingDetectedGroup(
  value: unknown,
): value is AccountSwitcherGroupingDetectedGroup {
  if (!isPlainObject(value)) return false;
  const normalized = normalizeAccountSwitcherGroupingDetectedGroup(value);
  if (!normalized) return false;
  const hasBucket = Object.prototype.hasOwnProperty.call(value, 'bucket');
  const hasNormalizedBucket = Object.prototype.hasOwnProperty.call(normalized, 'bucket');
  const hasLabelPriority = Object.prototype.hasOwnProperty.call(value, 'labelPriority');
  const hasNormalizedLabelPriority = Object.prototype.hasOwnProperty.call(
    normalized,
    'labelPriority',
  );
  return value.id === normalized.id &&
    value.label === normalized.label &&
    hasBucket === hasNormalizedBucket &&
    value.bucket === normalized.bucket &&
    hasLabelPriority === hasNormalizedLabelPriority &&
    value.labelPriority === normalized.labelPriority;
}

function normalizeBucketKey(value: unknown): string {
  return normalizeString(value).toLowerCase();
}

function sanitizeStringRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};

  const result: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeString(key);
    const safeValue = normalizeString(rawValue);
    if (safeKey && safeValue) result[safeKey] = safeValue;
  }
  return result;
}

function normalizeAccountAliasValue(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500).trim()
    : '';
}

export function normalizeAccountAliasKey(value: string | null | undefined): string {
  return normalizeString(value).replace(/-/g, '_').replace(/\s+/g, '').toUpperCase().slice(0, 256);
}

function sanitizeAccountAliasRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeAccountAliasKey(key);
    const safeValue = normalizeAccountAliasValue(rawValue);
    if (safeKey && safeValue) result[safeKey] = safeValue;
  }
  return result;
}

function sanitizeAccountFamilyAliasRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeString(key).slice(0, 256);
    const safeValue = normalizeAccountAliasValue(rawValue);
    if (safeKey && safeValue) result[safeKey] = safeValue;
  }
  return result;
}

export function resolveAccountDisplayLabel(
  config: AccountSwitcherGroupingConfigV1 | null,
  groupKey: string,
  accountId: string | null | undefined,
  originalLabel: string,
): string {
  const normalizedAccountId = normalizeAccountAliasKey(accountId);
  const exactAlias = normalizedAccountId ? config?.accountAliases[normalizedAccountId] : '';
  if (exactAlias) return exactAlias;

  const familyAlias = config?.accountFamilyAliases[groupKey];
  if (!familyAlias) return originalLabel;
  const environment = parseAccountEnvironment(accountId ?? null).label;
  return `${familyAlias}_${environment}`;
}

function sanitizeBucketAssignmentRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};

  const result: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeString(key);
    const safeValue = normalizeBucketKey(rawValue);
    if (safeKey && safeValue) result[safeKey] = safeValue;
  }
  return result;
}

function sanitizeNumberRecord(value: unknown): Record<string, number> {
  if (!isPlainObject(value)) return {};

  const result: Record<string, number> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeString(key);
    const safeValue = typeof rawValue === 'number' ? rawValue : Number(rawValue);
    if (safeKey && Number.isFinite(safeValue)) result[safeKey] = safeValue;
  }
  return result;
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawEntry of value) {
    const entry = normalizeString(rawEntry);
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    result.push(entry);
  }
  return result;
}

function sanitizeBucketKeyArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawEntry of value) {
    const entry = normalizeBucketKey(rawEntry);
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    result.push(entry);
  }
  return result;
}

function getDefaultBucketDisplayMode(bucketKey: string): AccountSwitcherGroupingBucketDisplayMode {
  return bucketKey === 'default' ? 'grouped' : 'flat';
}

function sanitizeBucketDisplayModes(value: unknown): Record<string, AccountSwitcherGroupingBucketDisplayMode> {
  if (!isPlainObject(value)) return {};

  const result: Record<string, AccountSwitcherGroupingBucketDisplayMode> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const safeKey = normalizeBucketKey(key);
    if (!safeKey || (rawValue !== 'flat' && rawValue !== 'grouped')) continue;
    result[safeKey] = rawValue;
  }
  return result;
}

export function createDefaultAccountSwitcherGroupingConfig(): AccountSwitcherGroupingConfigV1 {
  return {
    accountAliases: {},
    accountFamilyAliases: {},
    bucketAssignments: {},
    bucketDisplayModes: { default: 'grouped' },
    bucketOrder: [],
    favorites: [],
    hiddenBuckets: [],
    labels: { ...DEFAULT_LABELS },
    order: [],
    rootLabelPriorities: {},
    roots: {},
    schemaVersion: ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA,
    singletonAsHeader: true,
    sortAsc: true,
  };
}

export function normalizeAccountSwitcherGroupingConfig(
  value: unknown,
): AccountSwitcherGroupingConfigV1 | null {
  if (!isPlainObject(value)) return null;

  const schemaVersion =
    value.schemaVersion === undefined
      ? ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA
      : Number(value.schemaVersion);
  if (schemaVersion !== ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA) return null;

  const defaults = createDefaultAccountSwitcherGroupingConfig();
  const labels = {
    ...defaults.labels,
    ...sanitizeStringRecord(value.labels),
  };

  return {
    accountAliases: sanitizeAccountAliasRecord(value.accountAliases),
    accountFamilyAliases: sanitizeAccountFamilyAliasRecord(value.accountFamilyAliases),
    bucketAssignments: sanitizeBucketAssignmentRecord(value.bucketAssignments),
    bucketDisplayModes: {
      ...defaults.bucketDisplayModes,
      ...sanitizeBucketDisplayModes(value.bucketDisplayModes),
    },
    bucketOrder: sanitizeBucketKeyArray(value.bucketOrder),
    favorites: sanitizeStringArray(value.favorites),
    hiddenBuckets: sanitizeBucketKeyArray(value.hiddenBuckets),
    labels,
    order: sanitizeStringArray(value.order),
    rootLabelPriorities: sanitizeNumberRecord(value.rootLabelPriorities),
    roots: sanitizeStringRecord(value.roots),
    schemaVersion: ACCOUNT_SWITCHER_GROUPING_CONFIG_SCHEMA,
    singletonAsHeader:
      typeof value.singletonAsHeader === 'boolean' ? value.singletonAsHeader : defaults.singletonAsHeader,
    sortAsc: typeof value.sortAsc === 'boolean' ? value.sortAsc : defaults.sortAsc,
  };
}

export function parseAccountSwitcherGroupingConfigJson(
  value: FeatureSettingValue | unknown,
): AccountSwitcherGroupingConfigV1 | null {
  if (!value) return null;
  if (isPlainObject(value)) return normalizeAccountSwitcherGroupingConfig(value);
  if (typeof value !== 'string' || !value.trim()) return null;

  try {
    return normalizeAccountSwitcherGroupingConfig(JSON.parse(value));
  } catch {
    return null;
  }
}

export function getAccountSwitcherGroupingConfigFromSettings(
  settings: Record<string, FeatureSettingValue> | undefined,
): AccountSwitcherGroupingConfigV1 | null {
  return parseAccountSwitcherGroupingConfigJson(settings?.[ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]);
}

export function serializeAccountSwitcherGroupingConfig(config: AccountSwitcherGroupingConfigV1): string {
  return JSON.stringify(config, null, 2);
}

export function hasCustomAccountSwitcherGroupingConfig(
  config: AccountSwitcherGroupingConfigV1 | null,
): config is AccountSwitcherGroupingConfigV1 {
  if (!config) return false;
  if (Object.keys(config.accountAliases).length > 0) return true;
  if (Object.keys(config.accountFamilyAliases).length > 0) return true;
  if (Object.keys(config.roots).length > 0) return true;
  if (Object.keys(config.bucketAssignments).length > 0) return true;
  if (
    Object.entries(config.bucketDisplayModes).some(
      ([key, mode]) => mode !== getDefaultBucketDisplayMode(key),
    )
  ) {
    return true;
  }
  if (config.bucketOrder.length > 0) return true;
  if (config.favorites.length > 0) return true;
  if (config.hiddenBuckets.length > 0) return true;
  if (config.order.length > 0) return true;
  if (config.singletonAsHeader !== true) return true;
  if (config.sortAsc !== true) return true;

  return Object.entries(config.labels).some(([key, label]) => {
    return DEFAULT_LABELS[key] ? label !== DEFAULT_LABELS[key] : true;
  });
}

export function getBucketDisplayMode(
  config: AccountSwitcherGroupingConfigV1,
  bucketKey: string,
): AccountSwitcherGroupingBucketDisplayMode {
  const normalizedBucketKey = normalizeBucketKey(bucketKey);
  return config.bucketDisplayModes[normalizedBucketKey] ?? getDefaultBucketDisplayMode(normalizedBucketKey);
}

function getRecordValueForGroup(record: Record<string, string>, group: GroupInfo): string | undefined {
  return record[group.key] ?? record[group.label];
}

function getDetectedLabelPriority(value: string | null | undefined): number {
  const normalized = normalizeString(value).replace(/-/g, '_').toUpperCase();
  if (!normalized) return Number.POSITIVE_INFINITY;
  if (/^(?:TD|TSTDRV)\d+\b/.test(normalized) || /\bTSTDRV\b/.test(normalized)) return 10000;

  const companyMatch = normalized.match(/^(?:\d+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*?)(?:_SB(\d+))?(_RP)?$/);
  if (companyMatch) {
    const sbIndex = companyMatch[1] ? Number.parseInt(companyMatch[1], 10) : 0;
    const isReleasePreview = Boolean(companyMatch[2]);
    if (!sbIndex && !isReleasePreview) return 0;
    if (!sbIndex && isReleasePreview) return 1;
    return 2 + (sbIndex - 1) * 2 + (isReleasePreview ? 1 : 0);
  }

  const releasePreviewSandboxMatch = normalized.match(/\bRP[\s_]*SB[\s_]*(\d+)\b|\bSB[\s_]*(\d+)[\s_]*RP\b/);
  if (releasePreviewSandboxMatch) {
    const sbIndex = Number.parseInt(releasePreviewSandboxMatch[1] ?? releasePreviewSandboxMatch[2], 10);
    return 2 + (sbIndex - 1) * 2 + 1;
  }

  const sandboxMatch = normalized.match(/\bSB[\s_]*(\d+)\b|\bSANDBOX[\s_]*(\d+)\b/);
  if (sandboxMatch) {
    const sbIndex = Number.parseInt(sandboxMatch[1] ?? sandboxMatch[2] ?? '1', 10);
    return 2 + (sbIndex - 1) * 2;
  }

  if (/\bRP\b|\bRELEASE\s+PREVIEW\b/.test(normalized)) return 1;
  if (/\bPROD(?:UCTION)?\b/.test(normalized)) return 0;
  return Number.POSITIVE_INFINITY;
}

function getDefaultBucketForGroup(group: GroupInfo): string {
  const label = group.label.toUpperCase();
  if (group.key.startsWith('tstdrv-') || label.includes('TSTDRV')) return 'tstdrv';
  if (/\bNSCS\s+NEXT\b/.test(label)) return 'nscs-next';
  if (/\b(DEMO|DM|QA)\b/.test(label)) return 'demo';
  if (/\bACS\b/.test(label)) return 'acs';
  if (/\bOCI\b|\bAPM\b/.test(label)) return 'oci';
  return 'default';
}

function getBucketLabel(bucketKey: string, config: AccountSwitcherGroupingConfigV1 | null): string {
  if (bucketKey === 'default') return 'Default';
  return config?.labels[bucketKey] ?? DEFAULT_LABELS[bucketKey] ?? bucketKey.toUpperCase();
}

export function resolveConfiguredGroup(
  group: GroupInfo,
  config: AccountSwitcherGroupingConfigV1 | null,
): AccountSwitcherGroupingResolvedGroup {
  const candidateBucketKey = getRecordValueForGroup(config?.bucketAssignments ?? {}, group) ?? getDefaultBucketForGroup(group);
  const bucketKey = config?.hiddenBuckets.includes(candidateBucketKey) ? 'default' : candidateBucketKey;
  const orderIndex = config?.order.findIndex((entry) => entry === group.key || entry === group.label) ?? -1;

  return {
    bucketKey,
    bucketLabel: getBucketLabel(bucketKey, config),
    groupKey: group.key,
    label: getRecordValueForGroup(config?.roots ?? {}, group) ?? group.label,
    orderIndex: orderIndex >= 0 ? orderIndex : Number.POSITIVE_INFINITY,
  };
}

export function compareResolvedGroups(
  a: AccountSwitcherGroupingResolvedGroup,
  b: AccountSwitcherGroupingResolvedGroup,
  config: AccountSwitcherGroupingConfigV1,
): number {
  const favorites = new Set(config.favorites);
  const favoriteDiff = Number(favorites.has(b.groupKey)) - Number(favorites.has(a.groupKey));
  if (favoriteDiff !== 0) return favoriteDiff;

  if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
  if (!config.sortAsc) return 0;

  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
}

export function orderBucketKeys(
  bucketKeys: Iterable<string>,
  config: AccountSwitcherGroupingConfigV1,
): string[] {
  const keys = Array.from(new Set(bucketKeys)).filter((key) => key);
  const normalBuckets = keys.filter((key) => key !== 'default' && !SPECIAL_BUCKET_ORDER.includes(key));
  const ordered: string[] = [];
  const configuredBucketOrder = config.bucketOrder.filter((key) => keys.includes(key));

  for (const configuredBucket of configuredBucketOrder) {
    if (!ordered.includes(configuredBucket)) ordered.push(configuredBucket);
  }

  if (keys.includes('default') && !ordered.includes('default')) ordered.push('default');
  for (const specialBucket of SPECIAL_BUCKET_ORDER) {
    if (keys.includes(specialBucket) && !ordered.includes(specialBucket)) ordered.push(specialBucket);
  }
  if (config.sortAsc) {
    normalBuckets.sort((a, b) =>
      getBucketLabel(a, config).localeCompare(getBucketLabel(b, config), undefined, {
        numeric: true,
        sensitivity: 'base',
      }),
    );
  }
  for (const normalBucket of normalBuckets) {
    if (!ordered.includes(normalBucket)) ordered.push(normalBucket);
  }

  return ordered;
}

function normalizeDetectedGroups(
  groups: Iterable<AccountSwitcherGroupingDetectedGroup>,
): AccountSwitcherGroupingDetectedGroup[] {
  const byId = new Map<string, AccountSwitcherGroupingDetectedGroup>();

  for (const rawGroup of groups) {
    const normalized = normalizeAccountSwitcherGroupingDetectedGroup(rawGroup);
    if (!normalized) continue;
    const detectedPriority = normalized.labelPriority ?? getDetectedLabelPriority(normalized.label);
    const next: AccountSwitcherGroupingDetectedGroup = {
      ...normalized,
      ...(Number.isFinite(detectedPriority) &&
        detectedPriority >= 0 &&
        detectedPriority <= ACCOUNT_SWITCHER_GROUPING_DETECTED_PRIORITY_MAX
        ? { labelPriority: detectedPriority }
        : {}),
    };
    const current = byId.get(next.id);
    if (!current ||
      (next.labelPriority ?? Number.POSITIVE_INFINITY) <
        (current.labelPriority ?? Number.POSITIVE_INFINITY)) {
      byId.set(next.id, next);
    }
  }

  return Array.from(byId.values());
}

export function mergeDetectedAccountSwitcherGroupingConfig(
  existingValue: unknown,
  groups: Iterable<AccountSwitcherGroupingDetectedGroup>,
): AccountSwitcherGroupingConfigV1 {
  const existing =
    parseAccountSwitcherGroupingConfigJson(existingValue) ?? createDefaultAccountSwitcherGroupingConfig();
  const next: AccountSwitcherGroupingConfigV1 = {
    ...existing,
    accountAliases: { ...existing.accountAliases },
    accountFamilyAliases: { ...existing.accountFamilyAliases },
    bucketAssignments: { ...existing.bucketAssignments },
    bucketDisplayModes: { ...existing.bucketDisplayModes },
    bucketOrder: [...existing.bucketOrder],
    favorites: [...existing.favorites],
    hiddenBuckets: [...existing.hiddenBuckets],
    labels: { ...DEFAULT_LABELS, ...existing.labels },
    order: [...existing.order],
    rootLabelPriorities: { ...existing.rootLabelPriorities },
    roots: { ...existing.roots },
  };

  const orderedIds = new Set(next.order);
  for (const group of normalizeDetectedGroups(groups)) {
    const nextPriority = group.labelPriority ?? Number.POSITIVE_INFINITY;
    const currentPriority = next.rootLabelPriorities[group.id] ?? Number.POSITIVE_INFINITY;
    if (!next.roots[group.id] || nextPriority < currentPriority) {
      next.roots[group.id] = group.label;
      if (Number.isFinite(nextPriority)) {
        next.rootLabelPriorities[group.id] = nextPriority;
      } else {
        delete next.rootLabelPriorities[group.id];
      }
    }
    if (group.bucket && group.bucket !== 'default' && !next.bucketAssignments[group.id]) {
      next.bucketAssignments[group.id] = group.bucket;
    }
    if (!orderedIds.has(group.id)) {
      orderedIds.add(group.id);
      next.order.push(group.id);
    }
  }

  return next;
}

function cloneAccountSwitcherGroupingConfig(
  config: AccountSwitcherGroupingConfigV1,
): AccountSwitcherGroupingConfigV1 {
  return {
    ...config,
    accountAliases: { ...config.accountAliases },
    accountFamilyAliases: { ...config.accountFamilyAliases },
    bucketAssignments: { ...config.bucketAssignments },
    bucketDisplayModes: { ...config.bucketDisplayModes },
    bucketOrder: [...config.bucketOrder],
    favorites: [...config.favorites],
    hiddenBuckets: [...config.hiddenBuckets],
    labels: { ...config.labels },
    order: [...config.order],
    rootLabelPriorities: { ...config.rootLabelPriorities },
    roots: { ...config.roots },
  };
}

function serializedConfigByteLength(config: AccountSwitcherGroupingConfigV1): number {
  return new TextEncoder().encode(JSON.stringify(config)).byteLength;
}

export function fitDetectedAccountSwitcherGroupingConfigToBudget(
  config: AccountSwitcherGroupingConfigV1,
  protectedIds: Iterable<string> = [],
): AccountSwitcherGroupingConfigV1 | null {
  const next = cloneAccountSwitcherGroupingConfig(config);
  const protectedRootIds = new Set<string>([
    ...next.favorites,
    ...Object.keys(next.bucketAssignments),
    ...Array.from(protectedIds, normalizeString),
  ].filter(Boolean));
  const seenCandidates = new Set<string>();
  const evictionCandidates = [...next.order, ...Object.keys(next.roots).sort()]
    .filter((id) => {
      if (!Object.prototype.hasOwnProperty.call(next.roots, id) ||
        protectedRootIds.has(id) ||
        seenCandidates.has(id)) {
        return false;
      }
      seenCandidates.add(id);
      return true;
    });
  let candidateIndex = 0;
  let rootCount = Object.keys(next.roots).length;

  const evictNext = (): boolean => {
    const id = evictionCandidates[candidateIndex];
    candidateIndex += 1;
    if (!id) return false;
    delete next.roots[id];
    delete next.rootLabelPriorities[id];
    next.order = next.order.filter((entry) => entry !== id);
    rootCount -= 1;
    return true;
  };

  while (rootCount > ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS) {
    if (!evictNext()) return null;
  }

  let byteLength = serializedConfigByteLength(next);
  while (byteLength > ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_BYTES) {
    let evicted = 0;
    while (evicted < 16 && evictNext()) evicted += 1;
    if (!evicted) return null;
    byteLength = serializedConfigByteLength(next);
  }

  return next;
}

export function toDetectedAccountSwitcherGroup(
  group: GroupInfo,
  labelPrioritySource?: string | null,
): AccountSwitcherGroupingDetectedGroup {
  const labelPriority = getDetectedLabelPriority(labelPrioritySource ?? group.label);
  const candidate: AccountSwitcherGroupingDetectedGroup = {
    bucket: getDefaultBucketForGroup(group),
    id: group.key,
    label: group.label,
    ...(Number.isFinite(labelPriority) ? { labelPriority } : {}),
  };
  return normalizeAccountSwitcherGroupingDetectedGroup(candidate) ?? candidate;
}
