import type { FeatureContext } from '../feature-contract';
import { runPageBridgeCommand } from '../page-bridge/page-bridge';
import type { SummaryDocumentMarker } from '../write/saved-search-summary-public-witness';
import type { OwnedAppearanceDiagnostic, OwnedAppearanceReport } from '../ui-kit/owned-appearance-coordination';
import {
  NATIVE_POPUP_ATTRIBUTE, NATIVE_POPUP_DOCUMENT_ATTRIBUTE, NATIVE_POPUP_EVIDENCE_SOURCE,
  isNativePopupContentUrl, isNativePopupEvidenceResult,
  type NativePopupEvidencePayload, type NativePopupEvidenceResult,
  type NativePopupEvidenceStatus, type NativePopupTarget,
} from '../page-bridge/native-popup-evidence-contract';

export interface NativePopupEvidenceOptions {
  context: FeatureContext;
  signal: AbortSignal;
  /** Caller owns feature activation and its current page/session identity. */
  isCurrent: () => boolean;
  timeoutMs?: number;
}
export interface NativePopupAppearanceSnapshot {
  status: NativePopupEvidenceStatus;
  source: typeof NATIVE_POPUP_EVIDENCE_SOURCE;
  capturedAt: number | null;
  contentUrl: string | null;
  target: NativePopupTarget | null;
  popups: HTMLElement[];
  message?: string;
}
function freshToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Two-phase, bounded appearance capture through the existing sender-local read.
 * Paths are hints only. Exact retained Nodes and temporary owned metadata bind
 * the second read. A JS-only controller change after capture remains unproven;
 * this snapshot must never be used as authority for a native write.
 */
export async function readNativePopupEvidence(options: NativePopupEvidenceOptions): Promise<NativePopupAppearanceSnapshot> {
  return readEvidence(options);
}
export async function readNativePopupEvidenceSettled(options: NativePopupEvidenceOptions): Promise<{ snapshot: NativePopupAppearanceSnapshot; cleanup: 'verified' | 'uncertain' }> {
  const state: AdmissionReadState = { cleanup: 'verified', outcome: 'unavailable' };
  const snapshot = await readEvidence(options, state);
  return { snapshot, cleanup: state.cleanup };
}
interface AdmissionReadState { cleanup: 'verified' | 'uncertain'; outcome: 'empty' | 'blocked' | 'unavailable' }
interface AdmissionDiagnostic { category?: OwnedAppearanceDiagnostic['category']; budget: OwnedAppearanceDiagnostic['budget'] }
export async function readNativePopupAdmission(options: Omit<NativePopupEvidenceOptions, 'timeoutMs'> & { deadline: number; marker: SummaryDocumentMarker; onDiagnostic?: OwnedAppearanceReport }): Promise<AdmissionReadState> {
  const state: AdmissionReadState = { cleanup: 'verified', outcome: 'unavailable' };
  const remaining = options.deadline - performance.now();
  // Empty until an actual refusal is observed; unavailable is only a fallback.
  const diagnostic: AdmissionDiagnostic = { budget: remaining < 1500 ? 'lt1500' : 'ge1500' };
  const publish = () => { try { options.onDiagnostic?.(diagnostic.category ?? 'reader-unavailable', diagnostic.budget); } catch { /* Diagnostic failure never changes the read result. */ } };
  if (remaining < 1500 || options.signal.aborted) {
    diagnostic.category ??= remaining < 1500 ? 'budget-insufficient' : 'local-not-current'; publish(); return state;
  }
  await readEvidence(options, state, options, diagnostic);
  if (performance.now() >= options.deadline) { state.outcome = 'unavailable'; diagnostic.category ??= 'deadline'; }
  else if (options.signal.aborted || !options.isCurrent()) { state.outcome = 'unavailable'; diagnostic.category ??= 'local-not-current'; }
  else if (state.cleanup !== 'verified') state.outcome = 'unavailable';
  if (state.cleanup !== 'verified') diagnostic.category ??= 'cleanup-unverified';
  if (state.outcome !== 'empty') publish();
  return state;
}
async function readEvidence(options: NativePopupEvidenceOptions, report?: AdmissionReadState,
  admission?: { deadline: number; marker: SummaryDocumentMarker }, admissionDiagnostic?: AdmissionDiagnostic): Promise<NativePopupAppearanceSnapshot> {
  const { context, signal, isCurrent } = options;
  const featureScope = context.scope;
  let contentUrl: string | null = null, target: NativePopupTarget | null = null;
  const unavailable = (message: string): NativePopupAppearanceSnapshot => ({
    status: 'unavailable', source: NATIVE_POPUP_EVIDENCE_SOURCE, capturedAt: null,
    contentUrl, target, popups: [], message,
  });
  const owned: Array<{ node: Element; attribute: string; token: string }> = [];
  const documents = new Set<Document>();
  let knownHost: Document | undefined, knownHostOrigin: string | undefined;
  let retired = false, cleanupVerified = true;
  let admissionRoot: Element | undefined;
  const cleanup = () => {
    retired = true;
    // Retired wrappers may throw on any DOM access. Assemble the exact owned
    // values first so one inaccessible original cannot hide another's authority.
    const values = new Map<string, Set<string>>();
    for (const entry of owned) {
      if (!values.has(entry.attribute)) values.set(entry.attribute, new Set());
      values.get(entry.attribute)!.add(entry.token);
    }
    // A known classicIframe can have been replaced while the read was pending.
    // Inspect only that unique, readable same-origin target for copied tokens.
    // No cleanup guarantee is made for generic or inaccessible subdocuments.
    try {
      const frames = knownHost?.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
      if (frames?.length === 1) {
        const nextDocument = frames[0].contentDocument;
        const href = nextDocument?.defaultView?.location.href;
        if (nextDocument && href && (href === 'about:blank' || new URL(href).origin === knownHostOrigin)) documents.add(nextDocument);
      }
    } catch { cleanupVerified = false; }
    // Retained originals can be detached. The same Documents can have replaced
    // roots or connected clones. Remove only our exact values, never a foreign one.
    for (const entry of owned) {
      try {
        if (entry.node.getAttribute(entry.attribute) === entry.token) {
          if (admission && entry.node === admissionRoot && entry.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE) {
            if (!admission.marker.remove()) cleanupVerified = false;
          } else entry.node.removeAttribute(entry.attribute);
        }
      } catch { cleanupVerified = false; }
    }
    for (const doc of documents) {
      for (const [attribute, tokens] of values) {
        try {
          for (const clone of doc.querySelectorAll(`[${attribute}]`)) {
            try {
              const value = clone.getAttribute(attribute);
              if (value !== null && tokens.has(value)) clone.removeAttribute(attribute);
            } catch { cleanupVerified = false; }
          }
        } catch { cleanupVerified = false; }
      }
    }
  };
  const signals = [...new Set([signal, featureScope?.signal].filter((value): value is AbortSignal => Boolean(value)))];
  for (const activity of signals) activity.addEventListener('abort', cleanup, { once: true });
  try {
    const adapter = context.uiAdapter;
    const host = window.document;
    const hostRoot = host.documentElement;
    const hostUrl = window.location.href;
    if (!adapter || adapter.hostDocument !== host || !hostRoot
      || context.url !== hostUrl || !isNativePopupContentUrl(hostUrl) || hostUrl === 'about:blank') return unavailable('The host or adapter is unavailable.');
    knownHost = host; knownHostOrigin = new URL(hostUrl).origin;
    const doc = adapter.contentDocument, root = doc.documentElement;
    admissionRoot = root;
    documents.add(host); documents.add(doc);
    if (!root || !doc.defaultView) return unavailable('The content document is unavailable.');
    contentUrl = doc.defaultView.location.href;
    if (!isNativePopupContentUrl(contentUrl)) return unavailable('The content URL is unsupported.');
    let frame: HTMLIFrameElement | null = null;
    if (doc === host) target = 'host';
    else {
      const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
      if (frames.length !== 1 || frames[0].contentDocument !== doc || frames[0].contentWindow !== doc.defaultView) return unavailable('The adapter target is not the unique readable embedded document.');
      frame = frames[0]; target = 'classicIframe';
      if (contentUrl !== 'about:blank' && new URL(contentUrl).origin !== new URL(hostUrl).origin) return unavailable('The embedded document is not same-origin.');
      const src = frame.getAttribute('src');
      if (contentUrl === 'about:blank' && src && src !== 'about:blank'
        && new URL(src, hostUrl).origin !== new URL(hostUrl).origin) return unavailable('The inherited blank document has an unverified source.');
    }
    const frameSource = frame?.getAttribute('src');
    const current = () => {
      try {
        return !retired && signals.every(activity => !activity.aborted) && !featureScope?.disposed
          && context.scope === featureScope && context.uiAdapter === adapter && isCurrent() === true
          && window.document === host && window.location.href === hostUrl
          && context.url === hostUrl && adapter.hostDocument === host && adapter.contentDocument === doc
          && host.documentElement === hostRoot && doc.documentElement === root
          && hostRoot.isConnected && root.isConnected && doc.defaultView?.location.href === contentUrl
          && (!frame || (frame.isConnected && frame.ownerDocument === host
            && host.querySelectorAll('iframe#classicIframe').length === 1
            && host.querySelector('iframe#classicIframe') === frame
            && frame.contentDocument === doc && frame.contentWindow === doc.defaultView
            && frame.getAttribute('src') === frameSource));
      } catch { return false; }
    };
    const mark = (node: Element, attribute: string, token: string) => {
      if (!current() || node.hasAttribute(attribute)) return false;
      owned.push({ node, attribute, token });
      if (admission && node === root && attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE) {
        if (!admission.marker.set()) return false;
      } else node.setAttribute(attribute, token);
      if (!current()) { cleanup(); return false; }
      return node.getAttribute(attribute) === token;
    };
    const documentToken = admission?.marker.token ?? freshToken();
    if (!mark(root, NATIVE_POPUP_DOCUMENT_ATTRIBUTE, documentToken)) return unavailable('The document is retired or carries foreign evidence.');
    const uniqueDocument = () => {
      const nodes = doc.querySelectorAll(`[${NATIVE_POPUP_DOCUMENT_ATTRIBUTE}="${documentToken}"]`);
      return nodes.length === 1 && nodes[0] === root && root.getAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE) === documentToken;
    };
    const locate: NativePopupEvidencePayload = { phase: 'locate', target, contentUrl, documentToken };
    if (!current() || !uniqueDocument()) return unavailable('The document changed before capture.');
    const remaining = admission ? admission.deadline - performance.now() : undefined;
    if (remaining !== undefined) {
      if (admissionDiagnostic) admissionDiagnostic.budget = remaining < 1500 ? 'lt1500' : 'ge1500';
      if (remaining < 1500) { if (admissionDiagnostic) admissionDiagnostic.category ??= 'budget-insufficient'; return unavailable('The admission budget cannot contain the reader.'); }
    }
    const located = await runPageBridgeCommand<NativePopupEvidenceResult>('nativePopupEvidence', { ...locate },
      remaining === undefined ? options.timeoutMs : Math.floor(remaining - 500));
    if (admission && performance.now() >= admission.deadline) { if (admissionDiagnostic) admissionDiagnostic.category ??= 'deadline'; return unavailable('The admission deadline elapsed.'); }
    if (!current() || !uniqueDocument()) return unavailable('The document changed during capture.');
    if (!located.ok || !isNativePopupEvidenceResult(located.data, locate) || located.data.phase !== 'locate') return unavailable('The popup locator response is unavailable or invalid.');
    const first = located.data;
    if (admission) {
      if (report) {
        report.outcome = first.status === 'complete' && first.items.length === 0 ? 'empty' : first.items.length > 0 ? 'blocked' : 'unavailable';
        if (report.outcome === 'blocked' && admissionDiagnostic) admissionDiagnostic.category ??= 'reader-blocked';
      }
      return { status: first.status, source: first.source, capturedAt: first.capturedAt, contentUrl, target, popups: [] };
    }
    const snapshot = (data: NativePopupEvidenceResult, status = data.status, popups: HTMLElement[] = []): NativePopupAppearanceSnapshot => ({
      status, source: data.source, capturedAt: data.capturedAt, contentUrl, target, popups,
      ...(data.message ? { message: data.message } : {}),
    });
    if (first.status === 'unavailable' || !first.items.length) return snapshot(first);
    const candidates: Array<{ token: string; node: HTMLElement }> = [];
    let incomplete = first.status !== 'complete';
    for (const item of first.items) {
      let node: Element | undefined = root;
      for (const index of item.path) node = node?.children[index];
      if (!current() || !uniqueDocument()) return unavailable('The document changed while binding candidates.');
      if (!node || !(node instanceof doc.defaultView.HTMLElement) || node.ownerDocument !== doc
        || !node.isConnected || candidates.some(candidate => candidate.node === node)) { incomplete = true; continue; }
      const token = freshToken();
      if (!mark(node, NATIVE_POPUP_ATTRIBUTE, token)) { incomplete = true; continue; }
      candidates.push({ token, node });
    }
    if (!candidates.length) return snapshot(first, 'incomplete');
    const confirm: NativePopupEvidencePayload = { phase: 'confirm', target, contentUrl, documentToken,
      candidates: candidates.map(({ token }) => ({ token })) };
    if (!current() || !uniqueDocument()) return unavailable('The document changed before confirmation.');
    const confirmed = await runPageBridgeCommand<NativePopupEvidenceResult>('nativePopupEvidence', { ...confirm }, options.timeoutMs);
    if (!current() || !uniqueDocument()) return unavailable('The document changed during confirmation.');
    if (!confirmed.ok || !isNativePopupEvidenceResult(confirmed.data, confirm) || confirmed.data.phase !== 'confirm') return unavailable('The popup confirmation response is unavailable or invalid.');
    const second = confirmed.data;
    if (second.status === 'unavailable') return snapshot(second);
    const popups: HTMLElement[] = [];
    for (const item of second.items) {
      const candidate = candidates.find(candidate => candidate.token === item.token)!;
      const matches = doc.querySelectorAll(`[${NATIVE_POPUP_ATTRIBUTE}="${item.token}"]`);
      if (candidate.node.isConnected && candidate.node.ownerDocument === doc && matches.length === 1
        && matches[0] === candidate.node && candidate.node.getAttribute(NATIVE_POPUP_ATTRIBUTE) === item.token) popups.push(candidate.node);
      else incomplete = true;
    }
    if (!current() || !uniqueDocument()) return unavailable('The document changed before completion.');
    if (popups.length !== candidates.length || second.status !== 'complete') incomplete = true;
    return snapshot(second, incomplete ? 'incomplete' : 'complete', popups);
  } catch { return unavailable('The native popup evidence could not be captured.'); }
  finally {
    cleanup();
    for (const activity of signals) {
      try { activity.removeEventListener('abort', cleanup); }
      catch { cleanupVerified = false; }
    }
    if (report) report.cleanup = cleanupVerified ? 'verified' : 'uncertain';
    if (!cleanupVerified) {
      if (admissionDiagnostic) admissionDiagnostic.category ??= 'cleanup-unverified';
      return unavailable('The native popup evidence cleanup could not be verified.');
    }
  }
}
