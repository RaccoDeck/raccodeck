import { getSavedSearchNativeAuthorizationError, getSavedSearchNativeRuntimeSignal } from '../../core/write/saved-search-native-authorization';
import { authorizeHighRiskDelegation, beginHighRiskAction, completeHighRiskAction, type HighRiskAuditEntryV2 } from '../../core/storage/write-power-mode';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { sha256Hex } from '../../core/security/hash';
import type { NativeSavedSearchActionKind } from './native-saved-search-actions';

type NativeAction = NativeSavedSearchActionKind | 'results';
export interface NativeActionResult {
  state: 'blocked' | 'delegated' | 'unknown';
  auditPending?: boolean;
}
interface NativeActionRequest {
  kind: NativeAction;
  document: Document;
  pageUrl: string;
  signal: AbortSignal;
  isCurrent: () => boolean;
  /** Supplemental DOM evidence, not a complete native-machine draft snapshot. */
  controlHash: string;
  dispatch: () => void;
}
interface DocumentState { signal: AbortSignal; busy: boolean; attempted: boolean }
const states = new WeakMap<Document, DocumentState>();
// A new grant/panel is not a new Document and cannot prove the old dispatch did not act.
const uncertainDocuments = new WeakMap<Document, { auditPending: boolean }>();

function currentState(doc: Document, url: string): DocumentState | undefined {
  const signal = getSavedSearchNativeRuntimeSignal(url, doc);
  if (!signal) return undefined;
  let state = states.get(doc);
  if (state?.signal !== signal) {
    state = { signal, busy: false, attempted: uncertainDocuments.has(doc) };
    states.set(doc, state);
    const own = state;
    signal.addEventListener('abort', () => { if (states.get(doc) === own) states.delete(doc); }, { once: true });
  }
  return state;
}

/** Shared by every mounted panel for this document; opening another panel cannot retry an uncertain action. */
export function canDelegateSavedSearchNativeAction(doc: Document, url: string): boolean {
  const state = currentState(doc, url);
  return Boolean(state && !state.busy && !state.attempted);
}

/** Read-only explanation survives panel reopen and feature off/on without granting authority. */
export function getSavedSearchNativeActionBlockReason(doc: Document, url: string): 'audit-unresolved' | 'attempted' | 'inactive' | 'busy' | undefined {
  const uncertainty = uncertainDocuments.get(doc);
  if (uncertainty) return uncertainty.auditPending ? 'audit-unresolved' : 'attempted';
  const state = currentState(doc, url);
  return !state ? 'inactive' : state.busy ? 'busy' : undefined;
}

/** Retains the existing Save & Preview audit while adding independent activation and lifetime checks.
 * Native completion is never inferred from .click(). No polling, automatic retry or new page runner.
 */
export async function runSavedSearchNativeAction(input: NativeActionRequest): Promise<NativeActionResult> {
  const state = currentState(input.document, input.pageUrl);
  const blocked: NativeActionResult = { state: 'blocked' };
  const inputCurrent = () => { try { return input.isCurrent(); } catch { return false; } };
  if (!state || state.busy || state.attempted || input.signal.aborted || !inputCurrent()) return blocked;
  state.busy = true;
  let intent: HighRiskAuditEntryV2 | undefined;
  let intentAcknowledgementPending = false;
  const latch = (auditPending = false) => {
    state.attempted = true;
    uncertainDocuments.set(input.document, { auditPending: auditPending || uncertainDocuments.get(input.document)?.auditPending === true });
  };
  const current = () => !state.signal.aborted && !input.signal.aborted
    && getSavedSearchNativeRuntimeSignal(input.pageUrl, input.document) === state.signal && inputCurrent();
  const authorized = async () => {
    if (!current()) return false;
    const error = await getSavedSearchNativeAuthorizationError(input.pageUrl);
    return !error && current();
  };
  const complete = async (result: NativeActionResult): Promise<NativeActionResult> => {
    if (!intent) return result;
    try {
      await completeHighRiskAction(intent, {
        status: result.state === 'blocked' ? 'cancelled' : 'delegated-unobservable',
        result: result.state === 'blocked'
          ? 'Native Save & Preview was not delegated; activation or control continuity was unavailable.'
          : 'Native Save & Preview dispatch attempted; native completion is unobserved.',
      });
      return result;
    } catch {
      latch(true); // An unresolved audit is not an invitation to retry.
      return { ...result, auditPending: true };
    }
  };
  try {
    if (!await authorized()) return blocked;
    if (input.kind === 'savePreview') {
      const auditUrl = new URL(input.pageUrl);
      auditUrl.search = '';
      auditUrl.hash = '';
      intentAcknowledgementPending = true;
      intent = await beginHighRiskAction({
        actionId: 'save-preview.delegate', featureId: 'saved-search-native-actions',
        operation: 'savedSearchSavePreview', riskLevel: 'write',
        pageUrl: auditUrl.href, targetUrl: auditUrl.href,
        role: buildFeatureExclusionContext(input.pageUrl, input.document).role,
        target: `saved-search:${sha256Hex(input.pageUrl).slice(0, 32)}`,
        safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
          payload: { hash: `sha256:${input.controlHash}`, marker: 'saved-search-native:control-evidence' } },
      });
      intentAcknowledgementPending = false;
      if (!await authorized()) return await complete(blocked);
      intent = await authorizeHighRiskDelegation(intent, {
        result: 'Native Save & Preview delegation authorized; final control continuity is pending.',
      });
      if (!await authorized()) return await complete(blocked);
    }
    // No await between final continuity and dispatch. A thrown handler may already have acted.
    if (!current()) return await complete(blocked);
    latch();
    try { input.dispatch(); }
    catch { return await complete({ state: 'unknown' }); }
    return await complete({ state: 'delegated' });
  } catch {
    if (intentAcknowledgementPending) {
      latch(true);
      return { state: 'blocked', auditPending: true };
    }
    return await complete({ state: state.attempted ? 'unknown' : 'blocked' });
  } finally {
    state.busy = false;
  }
}
