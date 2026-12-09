import { browser } from 'wxt/browser';
import { LifecycleScope } from '../lifecycle-scope';
import { buildFeatureExclusionContext } from '../storage/feature-exclusions';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import { fsmNativeLifetimeCurrent, type FsmNativeLifetime } from './fsm-mutation-contract';

/** Actual panel ownership, never a replacement for broker authorization. */
export interface FsmNativeOwner { root: HTMLElement; signal: AbortSignal; issuedAt?: number; isCurrent(): boolean; }
const owners = new Map<string, () => boolean>();
export function getFsmNativeLifetimeError(native: FsmNativeLifetime | undefined): string | undefined {
  return native && owners.get(native.leaseId)?.() ? undefined : 'FSM owning panel or native document lifetime is unavailable.';
}
export function registerFsmNativeLifetime(owner: FsmNativeOwner, timeoutMs = 30_000) {
  if (typeof browser.storage.onChanged?.addListener !== 'function' || typeof browser.storage.onChanged?.removeListener !== 'function') return undefined;
  const dom = owner.root.ownerDocument, nativeDom = document, nativeRoot = nativeDom.documentElement;
  if (dom !== nativeDom) return undefined;
  const ownerTree = owner.root.getRootNode();
  const shadowHost = ownerTree instanceof ShadowRoot ? ownerTree.host : undefined;
  const shadowRoot = shadowHost ? ownerTree as ShadowRoot : undefined;
  const hostParent = shadowHost?.parentNode;
  // Only the actual Workbench's one known open root is a supported shadow
  // mount. Never search arbitrary roots or substitute a later host.
  if (ownerTree !== dom && (!shadowHost || shadowHost.id !== 'nsp-command-center'
    || dom.getElementById('nsp-command-center') !== shadowHost || dom.querySelectorAll('#nsp-command-center').length !== 1
    || shadowHost.shadowRoot !== shadowRoot || shadowRoot?.mode !== 'open' || !hostParent)) return undefined;
  const ownerRoot = dom.documentElement, ownerParent = owner.root.parentNode, url = window.location.href;
  const role = buildFeatureExclusionContext(url, nativeDom).role;
  let frame: Element | null;
  try { frame = window.frameElement; } catch { return undefined; }
  const leaseId = `nsp_fsm_${crypto.randomUUID().replace(/-/g, '')}`;
  const marker = dom.createElement('span'); marker.id = leaseId; marker.hidden = true;
  marker.setAttribute('data-nsp-fsm-owner', leaseId);
  const attribute = `data-nsp-fsm-owner-${leaseId}`;
  const issuedAt = owner.issuedAt === undefined ? Date.now() : owner.issuedAt;
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0 || issuedAt > Date.now()) return undefined;
  const native: FsmNativeLifetime = { phase: 'execute', leaseId, issuedAt, expiresAt: issuedAt + Math.max(1, Math.min(30_000, Math.floor(timeoutMs) || 30_000)), ...(shadowHost ? { ownerHostId: 'nsp-command-center' as const } : {}) };
  const scope = new LifecycleScope();
  let revoked = false;
  const current = () => {
    try { return !revoked && !owner.signal.aborted && owner.isCurrent() && owner.root.isConnected && owner.root.ownerDocument === dom && dom.documentElement === ownerRoot
      && !!ownerParent && ownerParent.isConnected && owner.root.parentNode === ownerParent
      && owner.root.getRootNode() === ownerTree
      && (!shadowHost || shadowHost.isConnected && dom.getElementById('nsp-command-center') === shadowHost
        && dom.querySelectorAll('#nsp-command-center').length === 1 && shadowHost.shadowRoot === shadowRoot
        && shadowHost.parentNode === hostParent && !!hostParent?.isConnected)
      && nativeDom.documentElement === nativeRoot && nativeRoot.isConnected && window.location.href === url
      && window.frameElement === frame && (!frame || frame.isConnected && 'contentDocument' in frame && frame.contentDocument === nativeDom)
      && buildFeatureExclusionContext(url, nativeDom).role === role && fsmNativeLifetimeCurrent(native); } catch { return false; }
  };
  if (!current()) return undefined;
  const revoke = () => {
    if (revoked) return;
    revoked = true;
    owners.delete(leaseId);
    // DOM attributes cross worlds. Never inspect/remove a MAIN expando here.
    if (nativeRoot.getAttribute(attribute) === leaseId) nativeRoot.removeAttribute(attribute);
    if (marker.getAttribute('data-nsp-fsm-owner') === leaseId) marker.remove();
    void scope.dispose();
  };
  const check = () => {
    if (!current() || !marker.isConnected || marker.parentNode !== owner.root || (shadowRoot ?? dom).getElementById(leaseId) !== marker
      || marker.getAttribute('data-nsp-fsm-owner') !== leaseId || nativeRoot.getAttribute(attribute) !== leaseId) revoke();
  };
  const storageChanged = (changes: Record<string, unknown>, area: string) => {
    // Any policy/toggle change revokes the pending review synchronously; fresh
    // authorization is required for a later action, even when still permitted.
    if (area === 'local' && (FEATURE_TOGGLES_STORAGE_KEY in changes || FEATURE_SETTINGS_STORAGE_KEY in changes)) revoke();
  };
  owner.root.append(marker);
  nativeRoot.setAttribute(attribute, leaseId);
  const observer = new MutationObserver(check);
  scope.observe(observer, nativeDom, { childList: true, subtree: true, attributes: true });
  if (shadowRoot) observer.observe(shadowRoot, { childList: true, subtree: true, attributes: true });
  scope.listen(owner.signal, 'abort', revoke, { once: true });
  browser.storage.onChanged?.addListener(storageChanged);
  scope.add(() => browser.storage.onChanged?.removeListener(storageChanged));
  scope.listen(window, 'popstate', check); scope.listen(window, 'hashchange', check);
  const owned = () => { check(); return !revoked; };
  owners.set(leaseId, owned);
  return { native, revoke, current: owned };
}
