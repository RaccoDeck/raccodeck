import { browser } from 'wxt/browser';
import type { LifecycleScope } from '../lifecycle-scope';
import { subscribeDomMutations } from '../observer/observer-bus';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import { buildFeatureExclusionContext, evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { BUNDLE_DROPDOWN_FEATURE, bundleDeadlineCurrent, type BundleDropdownOperation, type BundleDropdownResult } from '../page-bridge/bundle-dropdown-contract';

type Receipt = { pending: boolean };
type Grant = { scope: LifecycleScope; generation: string; pageUrl: string; root: Element; frame: Element | null; role: string | undefined; revoked?: boolean; restoreUntil: number; receipts: Map<string, Receipt>; expiryTimer?: ReturnType<typeof setTimeout>; abortListener?: () => void };
const grants = new WeakMap<Document, Map<string, Grant>>();
let pendingSequence = 0;
function removeGrant(doc: Document, generation: string, grant: Grant): void {
  if (grant.expiryTimer !== undefined) clearTimeout(grant.expiryTimer);
  grant.expiryTimer = undefined;
  if (grant.abortListener) grant.scope.signal.removeEventListener('abort', grant.abortListener);
  grant.abortListener = undefined;
  if (grants.get(doc)?.get(generation) === grant) grants.get(doc)?.delete(generation);
}
function pruneGrants(doc: Document, generations: Map<string, Grant>): void {
  for (const [id, grant] of generations) {
    if (grant.scope.signal.aborted && (!grant.receipts.size || Date.now() >= grant.restoreUntil)) removeGrant(doc, id, grant);
  }
}
function getGrant(doc: Document, generation: string): Grant | undefined {
  const generations = grants.get(doc);
  if (!generations) return;
  pruneGrants(doc, generations);
  return generations.get(generation);
}
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const cleanup = (operation: BundleDropdownOperation) => operation.phase === 'release';
function validPage(pageUrl: string): boolean { try { const url = new URL(pageUrl); return url.protocol === 'https:' && !url.username && !url.password && !url.port && matchesNetSuiteMatchPatterns(pageUrl); } catch { return false; } }

export function registerBundleDropdownRuntime(doc: Document, pageUrl: string, scope: LifecycleScope, generation: string): boolean {
  // The existing transport addresses its requesting frame, never an adapter's
  // foreign Document. No fabricated sender or allFrames discovery is permitted.
  if (doc !== document || doc.defaultView !== window || scope.signal.aborted || doc.location.href !== pageUrl || !validPage(pageUrl)) return false;
  let frame: Element | null; try { frame = window.frameElement; } catch { return false; }
  const grant: Grant = { scope, generation, pageUrl, root: doc.documentElement, frame,
    role: buildFeatureExclusionContext(pageUrl, doc).role, restoreUntil: 0, receipts: new Map() };
  let generations = grants.get(doc); if (!generations) grants.set(doc, generations = new Map());
  pruneGrants(doc, generations);
  const previous = generations.get(generation);
  if (previous) removeGrant(doc, generation, previous);
  generations.set(generation, grant);
  grant.abortListener = () => {
    grant.restoreUntil = Date.now() + 5000;
    if (!grant.receipts.size) removeGrant(doc, generation, grant);
    else grant.expiryTimer = setTimeout(() => removeGrant(doc, generation, grant), 5000);
  };
  scope.signal.addEventListener('abort', grant.abortListener, { once: true });
  return true;
}
export function getBundleDropdownRuntimeError(operation: BundleDropdownOperation, doc: Document = document): string | undefined {
  const grant = getGrant(doc, operation.generation);
  try {
    if (!bundleDeadlineCurrent(operation) || !grant || grant.generation !== operation.generation
      || doc !== document || doc.location.href !== operation.url || doc.documentElement !== grant.root || !grant.root.isConnected
      || (grant.frame && (!grant.frame.isConnected || !('contentDocument' in grant.frame) || grant.frame.contentDocument !== doc))) return 'Bundle dropdown lifetime or frame is unavailable.';
    if (cleanup(operation)) {
      const receipt = operation.controllerId && grant.receipts.get(operation.controllerId);
      const marker = doc.getElementById(operation.cancelMarkerId);
      if (!receipt || !grant.scope.signal.aborted || Date.now() >= grant.restoreUntil || !validPage(operation.url)
        || new URL(operation.url).origin !== new URL(grant.pageUrl).origin || marker?.getAttribute('data-nsp-bundle-lifetime') !== operation.generation
        || marker.getAttribute('data-nsp-bundle-revoked') !== '1') return 'Bundle dropdown restoration receipt is unavailable.';
    } else if (grant.revoked || grant.scope.signal.aborted || grant.pageUrl !== operation.url || buildFeatureExclusionContext(operation.url, doc).role !== grant.role) return 'Bundle dropdown is inactive or its page changed.';
    if (operation.phase !== 'snapshot' && (!operation.controllerId || !grant.receipts.has(operation.controllerId))) return 'Bundle dropdown instance is not owned by this lifetime.';
    if (operation.phase !== 'snapshot' && operation.phase !== 'release' && operation.controllerId && grant.receipts.get(operation.controllerId)?.pending) return 'Pending bundle snapshot authorizes release only.';
    return undefined;
  } catch { return 'Bundle dropdown lifetime could not be verified.'; }
}

/** Keep the existing receiver's exact lifetime marker current while its client
 * awaits the broker. No observer or cancellation channel enters MAIN world. */
export function watchPendingBundleDropdownOperation(operation: BundleDropdownOperation): () => void {
  if (cleanup(operation) || getBundleDropdownRuntimeError(operation)) return () => undefined;
  const grant = getGrant(document, operation.generation);
  if (!grant) return () => undefined;
  const doc = document, marker = doc.getElementById(operation.cancelMarkerId);
  const disposers: Array<() => void> = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of disposers.splice(0).reverse()) cleanup();
  };
  const revoke = () => {
    // A replacement registration/marker belongs to its new owner.
    const currentGrant = getGrant(doc, operation.generation);
    if (currentGrant === grant || (!currentGrant && grant.scope.signal.aborted)) {
      grant.revoked = true;
      if (marker?.id === operation.cancelMarkerId && marker.getAttribute('data-nsp-bundle-lifetime') === operation.generation) {
        marker.setAttribute('data-nsp-bundle-revoked', '1');
      }
    }
    dispose();
  };
  const check = () => {
    if (disposed) return;
    if (!bundleDeadlineCurrent(operation)) { dispose(); return; }
    if (getGrant(doc, operation.generation) !== grant) { dispose(); return; }
    if (getBundleDropdownRuntimeError(operation, doc)) revoke();
  };
  try {
    const roots = new Set<Document>([doc]);
    if (grant.frame) roots.add(grant.frame.ownerDocument);
    for (const root of roots) disposers.push(subscribeDomMutations(
      `bundle-dropdown-pending:${++pendingSequence}`, check, root,
      { attributeFilter: ['data-role-name', 'data-ns-role', 'aria-label', 'title', 'id'], characterData: true },
    ));
    grant.scope.signal.addEventListener('abort', revoke, { once: true });
    disposers.push(() => grant.scope.signal.removeEventListener('abort', revoke));
    const view = doc.defaultView;
    if (view) {
      view.addEventListener('popstate', check); view.addEventListener('hashchange', check); view.addEventListener('pagehide', revoke);
      disposers.push(() => { view.removeEventListener('popstate', check); view.removeEventListener('hashchange', check); view.removeEventListener('pagehide', revoke); });
    }
    // The absolute operation deadline already gates the receiver; expiry only
    // releases this operation's resources, without disabling a fresh request.
    const timer = setTimeout(dispose, Math.max(1, operation.expiresAt - Date.now()));
    disposers.push(() => clearTimeout(timer));
    check();
  } catch { revoke(); }
  return dispose;
}
export function reserveBundleDropdownSnapshot(operation: BundleDropdownOperation): boolean {
  const grant = getGrant(document, operation.generation);
  if (!grant || grant.scope.signal.aborted || operation.phase !== 'snapshot' || !operation.controllerId || getBundleDropdownRuntimeError(operation)) return false;
  if (grant.receipts.has(operation.controllerId)) return false;
  grant.receipts.set(operation.controllerId, { pending: true }); return true;
}
export function noteBundleDropdownResult(operation: BundleDropdownOperation, result: BundleDropdownResult): void {
  const grant = getGrant(document, operation.generation); if (!grant) return;
  if (operation.phase === 'release') { grant.receipts.delete(result.controllerId); if (grant.scope.signal.aborted && !grant.receipts.size) removeGrant(document, operation.generation, grant); return; }
  if (!grant.scope.signal.aborted) grant.receipts.set(result.controllerId, { pending: false });
}
export async function getBundleDropdownAuthorizationError(pageUrl: string, operation: BundleDropdownOperation): Promise<string | undefined> {
  if (!validPage(pageUrl) || !bundleDeadlineCurrent(operation)) return 'Bundle dropdown request is expired or outside NetSuite.';
  try {
    const state = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY]);
    if (!bundleDeadlineCurrent(operation)) return 'Bundle dropdown expired while waiting for preferences.';
    const toggles: unknown = state[FEATURE_TOGGLES_STORAGE_KEY];
    if (!object(toggles)) return 'Bundle dropdown preferences are unavailable.';
    // Restore/release still require the extension-local receipt and the actual
    // receiver's nonce/binding checks; this is no general off-state write.
    if (cleanup(operation)) return undefined;
    if (toggles[BUNDLE_DROPDOWN_FEATURE] !== true) return 'Bundle dropdown is disabled.';
    if (toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] !== true) return undefined;
    const settings: unknown = state[FEATURE_SETTINGS_STORAGE_KEY];
    const configured = object(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
    const raw = object(configured) ? configured[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
    if (raw !== undefined && typeof raw !== 'string') return 'Bundle dropdown exclusion policy is invalid.';
    const parsed = parseFeatureExclusionPolicyJson(raw);
    if (parsed.errors.length || (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length)) return 'Bundle dropdown exclusion policy is invalid.';
    const context = { ...getNetSuiteUrlContext(pageUrl), role: undefined };
    for (const rule of parsed.policy.rules) if (evaluateFeatureExclusion(BUNDLE_DROPDOWN_FEATURE, { rules: [{ ...rule, roles: undefined }] }, context).excluded) return rule.roles?.length
      ? 'Bundle dropdown cannot verify an applicable role exclusion.' : 'Bundle dropdown is excluded.';
    return undefined;
  } catch { return 'Bundle dropdown preferences could not be verified.'; }
}
