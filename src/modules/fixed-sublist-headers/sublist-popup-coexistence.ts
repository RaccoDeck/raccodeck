import type { FeatureContext } from '../../core/feature-contract';
import { readNativePopupEvidenceSettled, readNativePopupAdmission } from '../../core/netsuite/native-popup-evidence';
import type { NativeStyleBridge, NativePropertyLease } from '../../core/ui-kit/native-style-bridge';
import { OVERLAY_LAYER, resolveOverlayLayer } from '../../core/ui-kit/overlay-layer-manager';
import { registerOwnedAppearance } from '../../core/ui-kit/owned-appearance-coordination';
import { NATIVE_POPUP_DOCUMENT_ATTRIBUTE, NATIVE_POPUP_ATTRIBUTE } from '../../core/page-bridge/native-popup-evidence-contract';

interface PopupOptions {
  context: FeatureContext;
  document: Document;
  bridge: NativeStyleBridge;
  isCurrent: () => boolean;
  ownsLayer: (element: HTMLElement) => boolean;
  remember: (element: HTMLElement) => void;
}
export interface SublistPopupCoexistence {
  readonly status: 'unavailable' | 'incomplete' | 'complete';
  /** Appearance is historical; silent controller changes are not observed. */
  readonly continuity: 'point-in-time-only';
  invalidate: () => void;
  destroy: () => void;
}
/** No native action and no popup identity guess. Only a typed passive appearance receipt. */
export function installSublistPopupCoexistence(options: PopupOptions): SublistPopupCoexistence {
  const { context, document: doc, bridge } = options;
  const scope = context.scope, adapter = context.uiAdapter;
  let host: Document | undefined, hostRoot: HTMLElement | undefined, hostBody: HTMLElement | undefined;
  let root: HTMLElement | undefined, body: HTMLElement | undefined, frame: HTMLIFrameElement | undefined;
  let hostUrl: string | undefined, contentUrl: string | undefined, frameSource: string | null | undefined;
  let validMount = false;
  try {
    host = adapter?.hostDocument; hostRoot = host?.documentElement; hostBody = host?.body;
    root = doc.documentElement; body = doc.body; hostUrl = host?.defaultView?.location.href; contentUrl = doc.defaultView?.location.href;
    if (host && doc !== host) {
      const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
      if (frames.length === 1 && frames[0].contentDocument === doc && frames[0].contentWindow === doc.defaultView) { frame = frames[0]; frameSource = frame.getAttribute('src'); }
      else throw new Error('Unaccepted content document.');
    }
    validMount = Boolean(scope && adapter && host && hostUrl === context.url && root && body);
  } catch { /* Unknown documents have no appearance ownership. */ }
  let disposed = false, generation = 0, pending = false, dirty = false, retiring = 0, queued: number | undefined;
  let status: SublistPopupCoexistence['status'] = 'unavailable', capture: AbortController | undefined;
  let readerJob: Promise<void> | undefined, cleanupVerified = true;
  type AppearanceLease = { node: HTMLElement; lease: NativePropertyLease };
  const owners = new Map<HTMLElement, AppearanceLease[]>();
  const current = () => {
    try {
      return Boolean(validMount && !disposed && !scope?.signal.aborted && !scope?.disposed && context.scope === scope
        && context.uiAdapter === adapter && context.url === hostUrl && options.isCurrent()
        && adapter?.hostDocument === host && adapter?.contentDocument === doc
        && host?.documentElement === hostRoot && host?.body === hostBody && hostRoot?.isConnected
        && host?.defaultView?.location.href === hostUrl && doc.defaultView?.location.href === contentUrl
        && doc.documentElement === root && doc.body === body && root?.isConnected
        && (!frame || (frame.isConnected && frame.ownerDocument === host && frame.getAttribute('src') === frameSource
          && host.querySelectorAll('iframe#classicIframe').length === 1 && host.querySelector('iframe#classicIframe') === frame
          && frame.contentDocument === doc && frame.contentWindow === doc.defaultView)));
    } catch { return false; }
  };
  const releaseRecords = (retained: AppearanceLease[]) => {
    retiring++;
    try {
      if (retained.length) coordination.invalidate();
      const failures: unknown[] = [];
      for (const { node, lease } of retained) {
        try { lease.release(); } catch (error) { failures.push(error); }
        try { options.remember(node); } catch (error) { failures.push(error); }
      }
      if (failures.length) { cleanupVerified = false; throw new AggregateError(failures, 'Popup appearance cleanup was incomplete.'); }
    } finally { retiring--; }
  };
  const release = () => {
    const retained = [...owners.values()].flat(); owners.clear(); releaseRecords(retained);
  };
  const visible = (popup: HTMLElement) => {
    if (popup.ownerDocument !== doc || !popup.isConnected
      || !Array.from(popup.getClientRects()).some(rect => Number.isFinite(rect.width) && Number.isFinite(rect.height) && rect.width > 0 && rect.height > 0)) return false;
    for (let node: HTMLElement | null = popup; node; node = node.parentElement) {
      const style = doc.defaultView!.getComputedStyle(node);
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse'
        || (style.opacity && Number(style.opacity) === 0) || style.contentVisibility === 'hidden') return false;
    }
    return true;
  };
  const retireInvalidOwners = () => {
    if (!current()) { release(); return; }
    const retired: AppearanceLease[] = [];
    for (const [popup, retained] of owners) {
      if (!visible(popup) || retained.some(({ node, lease }) => lease.released || !node.contains(popup)
        || !options.ownsLayer(node) || node.style.getPropertyValue('z-index') !== String(resolveOverlayLayer(OVERLAY_LAYER.panel).zIndex)
        || node.style.getPropertyPriority('z-index') !== 'important')) {
        owners.delete(popup); retired.push(...retained);
      }
    }
    releaseRecords(retired);
  };
  const run = async () => {
    queued = undefined;
    if (!current() || pending) return;
    if (coordination.suspended()) { dirty = true; return; }
    pending = true; dirty = false; const version = generation, controller = new AbortController(); capture = controller;
    const staged = new Map<HTMLElement, AppearanceLease[]>();
    const captureCurrent = () => current() && version === generation && !controller.signal.aborted;
    try {
      const settled = await readNativePopupEvidenceSettled({ context, signal: controller.signal, isCurrent: captureCurrent, timeoutMs: 2000 });
      if (settled.cleanup !== 'verified') cleanupVerified = false;
      const snapshot = settled.snapshot;
      if (!captureCurrent()) return;
      status = snapshot.status;
      if (snapshot.status !== 'complete') { release(); return; }
      for (const popup of snapshot.popups) {
        if (!captureCurrent() || !visible(popup)) { status = 'incomplete'; continue; }
        const path: HTMLElement[] = [];
        for (let node = popup.parentElement; node; node = node.parentElement) if (options.ownsLayer(node)) path.push(node);
        const acquired: AppearanceLease[] = [];
        try {
          for (const node of path) {
            if (!captureCurrent() || !popup.isConnected || !node.contains(popup) || !options.ownsLayer(node)) throw new Error('Changed popup ancestry.');
            const panel = resolveOverlayLayer(OVERLAY_LAYER.panel).zIndex;
            const inline = node.style.getPropertyValue('z-index'), computed = doc.defaultView!.getComputedStyle(node).zIndex;
            if ((inline && !Number.isFinite(Number(inline))) || (computed && computed !== 'auto' && !Number.isFinite(Number(computed)))) throw new Error('Unknown native ancestor stacking.');
            // A native higher winner already has precedence; do not lower it,
            // including author stylesheet winners with no inline declaration.
            if (computed && computed !== 'auto' && Number(computed) > panel) continue;
            const lease = bridge.acquireInlineProperty(node, 'z-index', {
              owner: Symbol('native-popup-appearance'), merge: 'max-z', value: String(panel), priority: 'important',
            });
            if (!lease) throw new Error('Foreign popup ancestor ownership.');
            acquired.push({ node, lease }); options.remember(node);
          }
          if (!captureCurrent() || !visible(popup) || acquired.some(({ node }) => !node.contains(popup))) throw new Error('Retired popup transaction.');
          staged.set(popup, acquired);
        } catch {
          status = 'incomplete';
          for (const { node, lease } of acquired) { try { lease.release(); } catch { cleanupVerified = false; status = 'unavailable'; } try { options.remember(node); } catch { cleanupVerified = false; status = 'unavailable'; } }
        }
      }
      if (captureCurrent() && status === 'complete') {
        // Acquire the complete replacement before releasing earlier verified
        // paths, so native event handlers never see an artificial stacking gap.
        const previous = [...owners.values()].flat(); owners.clear();
        for (const [popup, retained] of staged) owners.set(popup, retained);
        staged.clear(); releaseRecords(previous);
      } else release();
    } catch {
      status = 'unavailable';
      // A later native getter can fail after an earlier sibling committed.
      // Independently retire every committed lease before exposing failure.
      try { release(); } catch { /* release already attempted every owner */ }
    }
    finally {
      try { releaseRecords([...staged.values()].flat()); } catch { status = 'unavailable'; try { release(); } catch { /* every sibling attempted */ } }
      if (!current()) { try { release(); } catch { status = 'unavailable'; } }
      if (capture === controller) capture = undefined; pending = false;
      if (dirty && current()) enqueue();
    }
  };
  const enqueue = () => {
    if (!current() || pending || queued !== undefined || coordination.suspended()) return;
    // Native handlers finish the event turn before the passive capture.
    queued = doc.defaultView!.setTimeout(() => {
      const job = run(); readerJob = job;
      void job.finally(() => { if (readerJob === job) readerJob = undefined; }).catch(() => { cleanupVerified = false; });
    }, 0);
  };
  const invalidate = () => {
    if (disposed) return; generation++; dirty = true; capture?.abort(); status = 'unavailable';
    // Pointer/focus invalidation requests a new receipt without withdrawing
    // still-visible, current ancestry. Hidden, detached or ceded paths retire now.
    try { retireInvalidOwners(); } catch { status = 'unavailable'; try { release(); } catch { /* all retained owners attempted */ } }
    enqueue();
  };
  const destroy = () => {
    if (disposed) return; disposed = true; generation++;
    coordination.dispose();
    const timer = queued; queued = undefined;
    const failures: unknown[] = [];
    try { capture?.abort(); } catch (error) { failures.push(error); }
    try { if (timer !== undefined) doc.defaultView?.clearTimeout(timer); } catch (error) { failures.push(error); }
    try { release(); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, 'Popup appearance teardown was incomplete.');
  };
  const coordination = registerOwnedAppearance(doc, {
    kind: 'popup',
    // An outstanding reader may still own cleanup: decline synchronously rather
    // than guessing that abort made its finally/metadata retirement complete.
    prepare: report => {
      if (pending || retiring) { report?.('local-not-settled'); return 'busy'; }
      if (!cleanupVerified) { report?.('cleanup-unverified'); return false; }
      if (doc.querySelector(`[${NATIVE_POPUP_DOCUMENT_ATTRIBUTE}],[${NATIVE_POPUP_ATTRIBUTE}]`)) return 'ownership';
      return true;
    },
    async admitEmpty(admission) {
      const timer = queued; queued = undefined;
      if (timer !== undefined) doc.defaultView?.clearTimeout(timer);
      const previous = readerJob;
      capture?.abort();
      await previous; // The local job includes its real finally; also drain the activation turn when idle.
      if (!current() || admission.signal.aborted) { admission.report?.('local-not-current'); return false; }
      if (pending || retiring) { admission.report?.('local-not-settled'); return false; }
      if (!cleanupVerified) { admission.report?.('cleanup-unverified'); return false; }
      if (performance.now() >= admission.deadline) { admission.report?.('deadline'); return false; }
      if (doc.querySelector(`[${NATIVE_POPUP_DOCUMENT_ATTRIBUTE}],[${NATIVE_POPUP_ATTRIBUTE}]`)) return 'ownership';
      const version = generation;
      let empty = false;
      pending = true;
      const job = (async () => {
        try {
          const result = await readNativePopupAdmission({ context, signal: admission.signal,
            isCurrent: () => current() && generation === version && !admission.signal.aborted, deadline: admission.deadline, marker: admission.marker,
            onDiagnostic: admission.report });
          if (result.cleanup !== 'verified') cleanupVerified = false;
          empty = result.outcome === 'empty';
        } catch { cleanupVerified = false; admission.report?.('cleanup-unverified'); }
        finally {
          pending = false;
          if (dirty && current()) enqueue();
        }
      })();
      readerJob = job;
      try { await job; }
      finally { if (readerJob === job) readerJob = undefined; }
      if (!current() || generation !== version || admission.signal.aborted) { admission.report?.('local-not-current'); return false; }
      if (!cleanupVerified) { admission.report?.('cleanup-unverified'); return false; }
      if (!empty) return false;
      if (!(performance.now() < admission.deadline)) { admission.report?.('deadline'); return false; }
      return true;
    },
    isCurrent: current,
    resume: () => { if (dirty && current()) enqueue(); },
  });
  scope?.add(destroy); enqueue();
  return { get status() { return status; }, continuity: 'point-in-time-only', invalidate, destroy };
}
