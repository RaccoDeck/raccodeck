import { browser } from 'wxt/browser';
import { validateSavedSearchSummaryPublicRowOperation, type SavedSearchSummaryOperation } from '../page-bridge/saved-search-summary-native-contract';
import type { LifecycleScope } from '../lifecycle-scope';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import {
  buildFeatureExclusionContext,
  evaluateFeatureExclusion,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  parseFeatureExclusionPolicyJson,
  ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID,
} from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../storage/write-power-mode';
import { sha256Hex } from '../security/hash';

export const SAVED_SEARCH_SUMMARY_MASS_SETTER_ID = 'saved-search-summary-mass-setter';

interface RuntimeGrant {
  readonly pageUrl: string;
  readonly role: string | undefined;
  readonly root: Element;
  readonly frame: Element | null;
  readonly scope: LifecycleScope;
  readonly reservedNonces: Set<string>;
}

const runtimeGrants = new WeakMap<Document, RuntimeGrant>();
const CONSUMED_NONCE_RETENTION_MS = 30_000;
const MAX_RETAINED_CONSUMED_NONCES = 512;
const dispatchedNonces = new Map<string, number>();

function pruneDispatchedNonces(now: number): void {
  for (const [nonce, retainedUntil] of dispatchedNonces) {
    if (retainedUntil <= now) dispatchedNonces.delete(nonce);
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isSummaryPage(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl);
    return matchesNetSuiteMatchPatterns(pageUrl) && url.protocol === 'https:' && !url.username && !url.password && !url.port
      && url.pathname === '/app/common/search/search.nl' && Boolean(getNetSuiteUrlContext(pageUrl).accountId);
  } catch { return false; }
}

/** The Summary feature owns this grant; no other Saved Search feature can lend it. */
export function registerSavedSearchSummaryRuntime(doc: Document, pageUrl: string, scope: LifecycleScope): void {
  try {
    if (scope.signal.aborted || !isSummaryPage(pageUrl) || doc.location.href !== pageUrl || !doc.documentElement.isConnected) return;
    const frame = doc.defaultView?.frameElement ?? null;
    if (frame && (!frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== doc)) return;
    const role = buildFeatureExclusionContext(pageUrl, doc).role;
    const existing = runtimeGrants.get(doc);
    if (existing?.scope === scope && existing.pageUrl === pageUrl && existing.root === doc.documentElement && existing.frame === frame && existing.role === role) return;
    const grant: RuntimeGrant = { frame, pageUrl, reservedNonces: new Set(), role, root: doc.documentElement, scope };
    runtimeGrants.set(doc, grant);
    scope.add(() => { if (runtimeGrants.get(doc) === grant) runtimeGrants.delete(doc); });
  } catch { /* A replaced/inaccessible document cannot retain write authority. */ }
}

export function getSavedSearchSummaryRuntimeError(operation: SavedSearchSummaryOperation, doc: Document = document): string | undefined {
  const grant = runtimeGrants.get(doc);
  try {
    if (!grant || grant.scope.signal.aborted || !isSummaryPage(operation.url) || operation.url !== grant.pageUrl
      || doc.location.href !== grant.pageUrl || doc.documentElement !== grant.root || !grant.root.isConnected
      || buildFeatureExclusionContext(operation.url, doc).role !== grant.role
      || (grant.frame && (!grant.frame.isConnected || !('contentDocument' in grant.frame) || grant.frame.contentDocument !== doc))) {
      runtimeGrants.delete(doc);
      return 'Saved Search Summary editing is inactive, paused, or belongs to an outdated page.';
    }
    if (!grant.reservedNonces.has(operation.nonce)) return 'Saved Search Summary operation was not reserved by its owning lifecycle.';
    return undefined;
  } catch { return 'Saved Search Summary editing is inactive, paused, or belongs to an outdated page.'; }
}

/** Reserves exactly one controller operation before it can enter page-write transport. */
export function reserveSavedSearchSummaryOperation(operation: SavedSearchSummaryOperation, doc: Document = document): boolean {
  if (operation.kind === 'savedSearchSummaryPublicRowApply' && !validateSavedSearchSummaryPublicRowOperation(operation)) return false;
  const grant = runtimeGrants.get(doc);
  if (!grant || getSavedSearchSummaryRuntimeError({ ...operation, nonce: operation.nonce }, doc)?.includes('inactive')) return false;
  try {
    if (grant.reservedNonces.has(operation.nonce) || operation.issuedAt > Date.now() || Date.now() >= operation.expiresAt || operation.url !== grant.pageUrl) return false;
    grant.reservedNonces.add(operation.nonce);
    return true;
  } catch { return false; }
}

function hasIntent(entries: unknown, pageUrl: string, operation: SavedSearchSummaryOperation): boolean {
  if (!Array.isArray(entries)) return false;
  const matching = entries.filter(entry => object(entry) && entry.id === operation.auditId);
  if (matching.length !== 1 || !isHighRiskAuditEntryV2(matching[0])) return false;
  const intent = matching[0];
  const age = Date.now() - Date.parse(intent.timestamp);
  const expectedMarker = `summary-controller:${operation.selection}`;
  const targetUrl = sanitizeHighRiskAuditUrl(pageUrl);
  const targetValue = operation.selection === 'group' ? 'GROUP' : '';
  const expectedPayloadHash = sha256Hex(JSON.stringify({
    targetValue, label: operation.selection === 'group' ? 'Group' : '', batchFingerprint: operation.batchFingerprint,
  }));
  return intent.featureId === SAVED_SEARCH_SUMMARY_MASS_SETTER_ID && intent.actionId === 'apply-visible-summary-controller'
    && intent.operation === 'savedSearchSummaryApply' && intent.status === 'intent-recorded' && intent.riskLevel === 'write'
    && operation.auditPayloadHash === expectedPayloadHash && intent.safeguards.payload.marker === expectedMarker
    && intent.safeguards.payload.hash === `sha256:${operation.auditPayloadHash}` && intent.pageUrl === targetUrl && intent.targetUrl === targetUrl
    && age >= 0 && age < 30_000;
}

function exclusionError(state: Record<string, unknown>, pageUrl: string): string | undefined {
  const toggles = state[FEATURE_TOGGLES_STORAGE_KEY];
  if (!object(toggles) || toggles[SAVED_SEARCH_SUMMARY_MASS_SETTER_ID] !== true) return 'Saved Search Summary mass setter is disabled.';
  const exclusionsEnabled = toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID];
  if (exclusionsEnabled !== undefined && typeof exclusionsEnabled !== 'boolean') return 'Saved Search Summary exclusion activation is invalid.';
  if (exclusionsEnabled !== true) return undefined;
  const settings = state[FEATURE_SETTINGS_STORAGE_KEY];
  if (settings !== undefined && !object(settings)) return 'Saved Search Summary exclusion policy is invalid.';
  const configured = object(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
  if (configured !== undefined && !object(configured)) return 'Saved Search Summary exclusion policy is invalid.';
  const raw = object(configured) ? configured[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
  if (raw !== undefined && typeof raw !== 'string') return 'Saved Search Summary exclusion policy is invalid.';
  const parsed = parseFeatureExclusionPolicyJson(raw);
  if (parsed.errors.length || (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length)) return 'Saved Search Summary exclusion policy is invalid.';
  const context = { ...getNetSuiteUrlContext(pageUrl), role: undefined };
  for (const rule of parsed.policy.rules) {
    if (!evaluateFeatureExclusion(SAVED_SEARCH_SUMMARY_MASS_SETTER_ID, { rules: [{ ...rule, roles: undefined }] }, context).excluded) continue;
    return rule.roles?.length
      ? 'Saved Search Summary cannot verify an applicable role exclusion in this context.'
      : 'Saved Search Summary is excluded by the active feature policy.';
  }
  return undefined;
}

/** Fresh preferences and a current durable intent are required on every row dispatch. */
export async function getSavedSearchSummaryAuthorizationError(pageUrl: string, operation: SavedSearchSummaryOperation): Promise<string | undefined> {
  if (operation.kind === 'savedSearchSummaryPublicRowApply' && !validateSavedSearchSummaryPublicRowOperation(operation)) return 'Saved Search Summary public row contract is invalid or expired.';
  if (!isSummaryPage(pageUrl) || operation.url !== pageUrl || operation.issuedAt > Date.now() || Date.now() >= operation.expiresAt) return 'Saved Search Summary request is expired or outside the recognized NetSuite editor.';
  try {
    const state = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY, HIGH_RISK_AUDIT_LOG_STORAGE_KEY]);
    if (operation.issuedAt > Date.now() || Date.now() >= operation.expiresAt) return 'Saved Search Summary request expired while checking authorization.';
    const error = exclusionError(state, pageUrl);
    if (error) return error;
    return hasIntent(state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY], pageUrl, operation)
      ? undefined : 'Saved Search Summary requires a matching, recent and unresolved durable audit intent.';
  } catch { return 'Saved Search Summary authorization could not be verified.'; }
}

/** Background-only final authorization. A timeout or transport loss spends the nonce. */
export async function authorizeSavedSearchSummaryDispatch(pageUrl: string, operation: SavedSearchSummaryOperation): Promise<string | undefined> {
  pruneDispatchedNonces(Date.now());
  const error = await getSavedSearchSummaryAuthorizationError(pageUrl, operation);
  if (error) return error;
  const now = Date.now();
  pruneDispatchedNonces(now);
  if (dispatchedNonces.has(operation.nonce)) return 'Saved Search Summary operation nonce was already consumed.';
  if (dispatchedNonces.size >= MAX_RETAINED_CONSUMED_NONCES) return 'Saved Search Summary nonce capacity is temporarily unavailable.';
  dispatchedNonces.set(operation.nonce, now + CONSUMED_NONCE_RETENTION_MS);
  return undefined;
}
