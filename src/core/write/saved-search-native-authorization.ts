import { browser } from 'wxt/browser';
import type { LifecycleScope } from '../lifecycle-scope';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import {
  evaluateFeatureExclusion,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  parseFeatureExclusionPolicyJson,
  ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID,
} from '../storage/feature-exclusions';

export const SAVED_SEARCH_NATIVE_ACTIONS_ID = 'saved-search-native-actions';
const owners = [SAVED_SEARCH_NATIVE_ACTIONS_ID, 'command-palette'] as const;
interface RuntimeGrant {
  scope: LifecycleScope;
  pageUrl: string;
  root: Element;
  frame: Element | null;
}
const runtimeGrants = new WeakMap<Document, RuntimeGrant>();

function isNativeSearchPage(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl);
    return matchesNetSuiteMatchPatterns(pageUrl) && url.protocol === 'https:'
      && !url.username && !url.password && !url.port
      && /^\/app\/common\/search\/(?:search|savedsearch)[a-z0-9_-]*\.nl$/.test(url.pathname);
  } catch { return false; }
}

/** Called only by the enabled feature's lifecycle, never by its panel renderer.
 * Local extension state is the grant; page attributes carry no authority. */
export function registerSavedSearchNativeRuntime(doc: Document, pageUrl: string, scope: LifecycleScope): void {
  try {
    if (scope.signal.aborted || !isNativeSearchPage(pageUrl) || doc.location?.href !== pageUrl
      || !doc.defaultView || !doc.documentElement?.isConnected) return;
    const frame = doc.defaultView.frameElement;
    if (frame && (!frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== doc)) return;
    const existing = runtimeGrants.get(doc);
    if (existing?.scope === scope && existing.pageUrl === pageUrl
      && existing.root === doc.documentElement && existing.frame === frame) return;
    const grant = { scope, pageUrl, root: doc.documentElement, frame };
    runtimeGrants.set(doc, grant);
    scope.add(() => { if (runtimeGrants.get(doc) === grant) runtimeGrants.delete(doc); });
  } catch { /* Inaccessible or replaced documents cannot acquire authority. */ }
}

/** Returns the owning lifetime only; callers still recheck fresh preferences and
 * their captured native control before dispatch. Observed stale grants retire. */
export function getSavedSearchNativeRuntimeSignal(pageUrl: string, doc: Document = document): AbortSignal | undefined {
  const grant = runtimeGrants.get(doc);
  if (!grant) return undefined;
  try {
    if (!grant.scope.signal.aborted && isNativeSearchPage(pageUrl) && grant.pageUrl === pageUrl
      && doc.location?.href === pageUrl && grant.root === doc.documentElement && grant.root.isConnected
      && doc.defaultView && doc.defaultView.frameElement === grant.frame
      && (!grant.frame || (grant.frame.isConnected && 'contentDocument' in grant.frame && grant.frame.contentDocument === doc))) {
      return grant.scope.signal;
    }
  } catch { /* Replaced or inaccessible documents fail closed. */ }
  runtimeGrants.delete(doc);
  return undefined;
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

const ruleKeys = new Set(['accountIds', 'enabled', 'environments', 'featureIds', 'id', 'pageTypes', 'reason', 'roles', 'urlIncludes']);
const arrayKeys = ['accountIds', 'environments', 'featureIds', 'pageTypes', 'roles', 'urlIncludes'] as const;
const environments = new Set(['*', 'production', 'sandbox', 'release-preview', 'test-drive', 'unknown']);
const pageTypes = new Set(['*', 'account-switcher', 'dataset', 'home', 'record', 'record-catalog', 'saved-search', 'script', 'suiteql', 'workbook', 'workflow', 'unknown']);

/** The display parser intentionally tolerates malformed fields. Authorization
 * must not silently drop a restriction, misspelled field, or unsupported rule. */
function hasSupportedRules(value: unknown): boolean {
  if (!object(value) || Object.keys(value).some((key) => key !== 'rules') || !Array.isArray(value.rules)) return false;
  return value.rules.every((rule: unknown) => {
    if (!object(rule) || Object.keys(rule).some((key) => !ruleKeys.has(key))) return false;
    if (rule.enabled !== undefined && typeof rule.enabled !== 'boolean') return false;
    if (['id', 'reason'].some((key) => rule[key] !== undefined && typeof rule[key] !== 'string')) return false;
    for (const key of arrayKeys) {
      const entries = rule[key];
      if (entries === undefined) continue;
      if (!Array.isArray(entries) || entries.some((entry) => typeof entry !== 'string' || !entry.trim())) return false;
      if (key === 'environments' && entries.some((entry: string) => !environments.has(entry.trim().toLowerCase()))) return false;
      if (key === 'pageTypes' && entries.some((entry: string) => !pageTypes.has(entry.trim().toLowerCase()))) return false;
    }
    return true;
  });
}

/** Fresh extension preferences, not exporter/draft defaults or a DOM marker,
 * authorize native actions. Diagnostics are mapped to localized panel statuses.
 * This check does not replace runtime ownership, audit or draft continuity. */
export async function getSavedSearchNativeAuthorizationError(pageUrl: string): Promise<string | undefined> {
  if (!isNativeSearchPage(pageUrl)) return 'Saved Search native actions require a recognized NetSuite search page.';
  try {
    const state = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY]);
    const toggles: unknown = state[FEATURE_TOGGLES_STORAGE_KEY];
    if (!object(toggles) || owners.some((id) => toggles[id] !== true)) {
      return 'Enable Saved Search Native Actions and Command Center before using native search actions.';
    }
    const exclusionsEnabled = toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID];
    if (exclusionsEnabled !== undefined && typeof exclusionsEnabled !== 'boolean') {
      return 'The feature exclusion activation state is invalid.';
    }
    if (exclusionsEnabled !== true) return undefined;
    const settings: unknown = state[FEATURE_SETTINGS_STORAGE_KEY];
    if (settings !== undefined && !object(settings)) return 'The active feature exclusion policy is invalid.';
    const exclusionSettings = object(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
    if (exclusionSettings !== undefined && !object(exclusionSettings)) return 'The active feature exclusion policy is invalid.';
    const raw = object(exclusionSettings) ? exclusionSettings[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
    if (raw !== undefined && typeof raw !== 'string') return 'The active feature exclusion policy is invalid.';
    const parsed = parseFeatureExclusionPolicyJson(raw);
    if (parsed.errors.length) return 'The active feature exclusion policy is invalid.';
    if (typeof raw === 'string' && raw.trim()) {
      const source: unknown = JSON.parse(raw);
      if (!hasSupportedRules(source) || !object(source) || !Array.isArray(source.rules)
        || source.rules.length !== parsed.policy.rules.length) {
        return 'The active feature exclusion policy contains an unsupported rule.';
      }
    }
    const context = { ...getNetSuiteUrlContext(pageUrl), role: undefined };
    for (const id of owners) {
      for (const rule of parsed.policy.rules) {
        // DOM role labels do not establish authority. Refuse any potentially
        // applicable role restriction rather than treating unknown as allowed.
        if (!evaluateFeatureExclusion(id, { rules: [{ ...rule, roles: undefined }] }, context).excluded) continue;
        return rule.roles?.length
          ? 'Saved Search native actions cannot verify an applicable role exclusion in this context.'
          : 'Saved Search native actions are excluded by the active feature policy.';
      }
    }
    return undefined;
  } catch {
    return 'Saved Search native action authorization could not be verified.';
  }
}
