import { browser } from 'wxt/browser';
import type { LifecycleScope } from '../lifecycle-scope';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import { evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../storage/write-power-mode';

export const SAVED_SEARCH_DRAFT_EDITOR_ID = 'saved-search-draft-editor';
const INSPECTOR_ID = 'field-option-inspector';
const owners = [SAVED_SEARCH_DRAFT_EDITOR_ID, INSPECTOR_ID] as const;
type RuntimeGrant = { scope: LifecycleScope; pageUrl: string; root: Element; frame: Element | null };
const runtimeGrants = new WeakMap<Document, RuntimeGrant>();

export function isSavedSearchDraftOperation(operation: { kind: string }): boolean {
  return operation.kind === 'savedSearchDraftSnapshot' || operation.kind === 'savedSearchDraftApply';
}

function isDraftPage(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl);
    return matchesNetSuiteMatchPatterns(pageUrl) && url.protocol === 'https:' && !url.username && !url.password && !url.port
      && url.pathname === '/app/common/search/search.nl';
  } catch { return false; }
}

/** Session authority is local extension state, never a DOM-carried credential.
 * Pausing the content runtime disposes this feature's scope without changing
 * persistent preferences. Repeated enable/page hooks on one scope are idempotent. */
export function registerSavedSearchDraftRuntime(doc: Document, pageUrl: string, scope: LifecycleScope): void {
  if (scope.signal.aborted || !isDraftPage(pageUrl) || doc.location?.href !== pageUrl) return;
  const existing = runtimeGrants.get(doc);
  if (existing?.scope === scope && existing.pageUrl === pageUrl && existing.root === doc.documentElement) return;
  let frame: Element | null;
  try { frame = doc.defaultView?.frameElement ?? null; } catch { return; }
  const grant = { scope, pageUrl, root: doc.documentElement, frame };
  runtimeGrants.set(doc, grant);
  scope.add(() => { if (runtimeGrants.get(doc) === grant) runtimeGrants.delete(doc); });
}

export function getSavedSearchDraftRuntimeError(pageUrl: string, doc: Document = document): string | undefined {
  const grant = runtimeGrants.get(doc);
  try {
    if (grant && !grant.scope.signal.aborted && isDraftPage(pageUrl) && grant.pageUrl === pageUrl
      && doc.location?.href === pageUrl && grant.root === doc.documentElement && grant.root.isConnected
      && (!grant.frame || (grant.frame.isConnected && 'contentDocument' in grant.frame && grant.frame.contentDocument === doc))) return undefined;
  } catch { /* Replaced or inaccessible documents cannot retain authority. */ }
  return 'Saved Search draft editing is inactive, paused, or belongs to an outdated page.';
}

/** Exposes only the owning lifetime for cancellation, never a new grant. */
export function getSavedSearchDraftRuntimeSignal(pageUrl: string, doc: Document = document): AbortSignal | undefined {
  return getSavedSearchDraftRuntimeError(pageUrl, doc) === undefined
    ? runtimeGrants.get(doc)?.scope.signal
    : undefined;
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

interface AuthorizationOperation {
  kind: string;
  action?: unknown;
  auditId?: unknown;
  expectedHash?: unknown;
}

function hasDraftIntent(entries: unknown, pageUrl: string, operation: AuthorizationOperation): boolean {
  if (!Array.isArray(entries) || typeof operation.auditId !== 'string'
    || typeof operation.expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(operation.expectedHash)
    || !['select', 'selectMany', 'add', 'remove', 'removeBelow'].includes(String(operation.action))) return false;
  const matching = entries.filter((entry) => object(entry) && entry.id === operation.auditId);
  if (matching.length !== 1 || !isHighRiskAuditEntryV2(matching[0])) return false;
  const intent = matching[0];
  const age = Date.now() - Date.parse(intent.timestamp);
  const targetUrl = sanitizeHighRiskAuditUrl(pageUrl);
  return intent.featureId === SAVED_SEARCH_DRAFT_EDITOR_ID && intent.actionId === 'edit-current-draft'
    && intent.operation === 'savedSearchDraftEdit' && intent.status === 'intent-recorded' && intent.riskLevel === 'write'
    && intent.safeguards.payload.hash === `sha256:${operation.expectedHash}`
    && intent.safeguards.payload.marker === `saved-search-draft:${operation.action}`
    && intent.pageUrl === targetUrl && intent.targetUrl === targetUrl && age >= 0 && age < 30_000;
}

/** Reads actual storage for every authorization. A legacy inspector true is not
 * consent to the new writer; both canonical toggles must be explicitly true.
 * No module implementation or manifest default enters this privileged boundary. */
export async function getSavedSearchDraftAuthorizationError(pageUrl: string, operation?: AuthorizationOperation): Promise<string | undefined> {
  if (!isDraftPage(pageUrl)) return 'Saved Search draft editing requires the recognized NetSuite search editor.';
  try {
    const state = await browser.storage.local.get([
      FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY,
      ...(operation?.kind === 'savedSearchDraftApply' ? [HIGH_RISK_AUDIT_LOG_STORAGE_KEY] : []),
    ]);
    const toggles: unknown = state[FEATURE_TOGGLES_STORAGE_KEY];
    if (!object(toggles) || owners.some((id) => toggles[id] !== true)) {
      return 'Enable Saved Search Draft Editor and Field Option Inspector before editing the native draft.';
    }
    if (operation?.kind === 'savedSearchDraftApply' && !hasDraftIntent(state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY], pageUrl, operation)) {
      return 'Saved Search draft editing requires a matching, recent and unresolved durable audit intent.';
    }
    if (toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] !== true) return undefined;
    const settings: unknown = state[FEATURE_SETTINGS_STORAGE_KEY];
    const exclusionSettings = object(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
    const raw = object(exclusionSettings) ? exclusionSettings[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
    if (raw !== undefined && typeof raw !== 'string') return 'The active feature exclusion policy is invalid.';
    const parsed = parseFeatureExclusionPolicyJson(raw);
    if (parsed.errors.length) return 'The active feature exclusion policy is invalid.';
    if (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length) {
      return 'The active feature exclusion policy contains an unsupported rule.';
    }
    const context = { ...getNetSuiteUrlContext(pageUrl), role: undefined };
    for (const id of owners) {
      for (const rule of parsed.policy.rules) {
        // Background cannot authenticate a DOM role label. Refuse a potentially
        // matching role rule rather than treating unknown as an allowed role.
        const withoutRole = { ...rule, roles: undefined };
        if (!evaluateFeatureExclusion(id, { rules: [withoutRole] }, context).excluded) continue;
        return rule.roles?.length
          ? 'Saved Search draft editing cannot verify an applicable role exclusion in this context.'
          : 'Saved Search draft editing is excluded by the active feature policy.';
      }
    }
    return undefined;
  } catch {
    return 'Saved Search draft editing authorization could not be verified.';
  }
}
