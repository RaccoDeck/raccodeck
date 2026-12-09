import { browser } from 'wxt/browser';
import type { FeatureContext } from '../feature-contract';
import { resolveNativeControlPage, watchNativeControlPage } from './native-control-page';
import { sameRecordActionRoute as sameRecordUrl, isKnownRecordEditRoute } from './record-action-route';
import { runPageBridgeCommand } from '../page-bridge/page-bridge';
import { isRecordActionIdentity, type RecordActionIdentity } from '../page-bridge/record-action-identity';
import { runRecordWriteOperation } from '../page-bridge/page-write-runner';
import { sha256Hex } from '../security/hash';
import { RECORD_EDIT_SAVE_CONTINUATION, isRecordEditSaveContinuationResponse, type RecordEditSaveContinuationRequest } from '../messaging/record-edit-save-continuation';
import { recordEditSaveBindingHash } from '../write/record-edit-save-continuation';
import { authorizeHighRiskDelegation, beginHighRiskAction, completeHighRiskAction, getHighRiskAuditLog, isHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../storage/write-power-mode';
import { EDIT_AND_SAVE_STORAGE_KEY, findNativeEditButton, findNativeSaveButton, isNetSuiteRecordInEditMode, type ExecuteEditAndSaveResult } from './record-edit-and-save';
import { t } from '../../ui/i18n';
import { getRecordEditSaveRuntimeSignal, getRecordEditSaveDocumentGeneration, registerRecordEditSaveDocument } from '../write/record-edit-save-lifetime';
import { resolveNetSuiteUiAdapter } from './ui-adapter';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';

const OWNER = 'save-and-edit-button';
type Step = 'edit' | 'save';
interface Pending { schemaVersion: 2; token: string; auditId: string; binding: RecordActionIdentity; pageUrl: string; expiresAt: number; editRouteEntered?: boolean; }
const active = new WeakMap<Document, object>();
const failed = (): ExecuteEditAndSaveResult => ({ ok: false, phase: 'error', message: t('recordEditSaveUnavailable', 'Edit and Save could not verify the current record, activation or audit. No save is confirmed.') });
const unconfirmed = (): ExecuteEditAndSaveResult => ({ ok: true, phase: 'navigating-to-edit', message: t('recordEditSaveTransitionPending',
  'Edit dispatch is unobservable. A conditional Save may resume on the same record within the original permission; saving is unconfirmed.') });
const editDelegated = (): ExecuteEditAndSaveResult => ({ ok: true, phase: 'navigating-to-edit', message: t('recordEditSaveEditDelegated',
  'Edit requested. Automatic Save requires the same verified record and an active permission; saving is not confirmed.') });
function captureSnapshot(context: FeatureContext) {
  if (context.manifest?.id !== OWNER || !context.scope || context.scope.signal.aborted) return;
  const runtimeSignal = getRecordEditSaveRuntimeSignal(context);
  if (!runtimeSignal) return;
  const host = context.uiAdapter?.hostDocument ?? document, hostWindow = host.defaultView;
  const page = resolveNativeControlPage(context);
  if (!page || !hostWindow || hostWindow.location.href !== context.url) return;
  const doc = page.document, owner = doc.defaultView;
  if (!owner || owner.location.href !== page.url) return;
  const step: Step = isNetSuiteRecordInEditMode(page.url, doc) ? 'save' : 'edit';
  const find = () => step === 'save' ? findNativeSaveButton(doc) : findNativeEditButton(doc);
  const control = find();
  if (!control || control.ownerDocument !== doc) return;
  const hostRoot = host.documentElement, hostBody = host.body, root = doc.documentElement, body = doc.body;
  const frame = doc === host ? null : host.querySelector<HTMLIFrameElement>('iframe#classicIframe');
  const form = (control as HTMLInputElement).form ?? null, onclick = control.onclick, onsubmit = form?.onsubmit;
  const label = () => (control.getAttribute('aria-label') || (control.tagName === 'INPUT' ? (control as HTMLInputElement).value : control.textContent) || control.title || '').trim();
  const hash = () => sha256Hex(JSON.stringify([step, control.tagName, control.id, control.getAttribute('name'), control.getAttribute('type'), label(),
    control.getAttribute('onclick'), form && form.id, form && form.getAttribute('action'), form && form.getAttribute('method'), form && form.getAttribute('onsubmit')]));
  const controlHash = hash();
  const current = () => {
    try { return !context.scope!.signal.aborted && !runtimeSignal.aborted && hostWindow.document === host && hostWindow.location.href === context.url
      && host.documentElement === hostRoot && host.body === hostBody && owner.document === doc && owner.location.href === page.url
      && doc.documentElement === root && doc.body === body && body?.isConnected && control.isConnected && find() === control
      && (control as HTMLInputElement).form == form && control.onclick === onclick && form?.onsubmit === onsubmit && hash() === controlHash
      && (!frame || (frame.isConnected && frame.contentDocument === doc && frame.contentWindow === owner
        && new URL(frame.getAttribute('src') || '', context.url).href === page.url)); } catch { return false; }
  };
  return { host, doc, page, step, control, controlHash, runtimeSignal, runtimeId: getRecordEditSaveDocumentGeneration(host), current };
}
function snapshot(context: FeatureContext) {
  try { return captureSnapshot(context); } catch { return undefined; }
}
function discardMarker(host: Document, expectedToken?: string): void {
  try {
    const raw = host.defaultView?.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
    if (expectedToken !== undefined && (!raw || JSON.parse(raw)?.token !== expectedToken)) return;
    host.defaultView?.sessionStorage.removeItem(EDIT_AND_SAVE_STORAGE_KEY);
  } catch { /* An unreadable marker cannot establish ownership. */ }
}
async function rpc(operation: RecordEditSaveContinuationRequest['operation'], binding: RecordActionIdentity,
  pageUrl: string, auditId: string, token?: string, runtimeId?: string) {
  const { contentUrl: _contentUrl, ...identity } = binding;
  const request: RecordEditSaveContinuationRequest = { type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1,
    correlationId: crypto.randomUUID(), operation, pageUrl, auditId, binding: identity, ...(token ? { token } : {}), ...(runtimeId ? { runtimeId } : {}) };
  const response: unknown = await new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Record action authority timed out.')), 3000);
    try {
      Promise.resolve(browser.runtime.sendMessage(request)).then(value => { window.clearTimeout(timer); resolve(value); },
        error => { window.clearTimeout(timer); reject(error); });
    } catch (error) { window.clearTimeout(timer); reject(error); }
  });
  if (!isRecordEditSaveContinuationResponse(response) || response.correlationId !== request.correlationId || !response.ok) throw new Error('Record action authority is unavailable.');
  return response;
}
async function readIdentity(contentUrl: string): Promise<RecordActionIdentity> {
  const result = await runPageBridgeCommand<RecordActionIdentity>('recordActionIdentity', { contentUrl }, 3000);
  if (!result.ok || !isRecordActionIdentity(result.data) || result.data.contentUrl !== contentUrl) throw new Error('Record identity is unavailable.');
  return result.data;
}

/** The current launcher uses API mode; native mode remains for bounded legacy flows.
 * Both modes require the same live write owner and one-shot audited authority. */
export async function performRecordEditAndSave(context: FeatureContext, pending?: Pending, mode: 'native' | 'api' = 'native'): Promise<ExecuteEditAndSaveResult> {
  const apiMode = mode === 'api';
  const target = snapshot(context);
  if (apiMode && (pending || target?.step !== 'edit')) return failed();
  if (!target || active.has(target.host) || (pending && target.step !== 'save')) return failed();
  const operationOwner = {};
  active.set(target.host, operationOwner);
  const retire = () => { if (active.get(target.host) === operationOwner) active.delete(target.host); };
  target.runtimeSignal.addEventListener('abort', retire, { once: true });
  context.scope!.signal.addEventListener('abort', retire, { once: true });
  let audit: HighRiskAuditEntryV2 | undefined, token = pending?.token, dispatched = false;
  let observedBinding: RecordActionIdentity | undefined;
  let leaseId: string | undefined;
  let recoveryAttempt = false, backendSaved = false, backendExecuteDispatched = false;
  let flowExpiresAt = pending?.expiresAt;
  try {
    if (!pending) discardMarker(target.host);
    if (!await registerRecordEditSaveDocument(target.host) || !target.current()) throw new Error('Record runtime registration changed.');
    const binding = await readIdentity(target.page.url);
    observedBinding = binding;
    if (!target.current()) throw new Error('Record lifetime changed.');
    if (pending) {
      if (Date.now() >= pending.expiresAt || !sameRecordUrl(pending.pageUrl, context.url, binding) || !sameRecordUrl(pending.binding.contentUrl, binding.contentUrl, binding)
        || recordEditSaveBindingHash(binding, context.url) !== recordEditSaveBindingHash(pending.binding, pending.pageUrl)) throw new Error('Continuation target changed.');
      const records = (await getHighRiskAuditLog()).filter(entry => entry.id === pending.auditId);
      if (!target.current() || records.length !== 1 || !isHighRiskAuditEntryV2(records[0])) throw new Error('Continuation audit is unavailable.');
      audit = records[0];
    } else {
      audit = await beginHighRiskAction({ actionId: 'record-edit-and-save', featureId: OWNER, operation: 'recordEditAndSave',
        pageUrl: context.url, targetUrl: target.page.url, target: 'current-record', role: binding.roleId, riskLevel: 'write',
        safeguards: { backup: { state: 'not-created', hash: 'not-applicable' }, dryRun: false,
          payload: { marker: 'record-edit-and-save', hash: recordEditSaveBindingHash(binding, context.url) } } });
      if (!target.current()) throw new Error('Record lifetime changed.');
      audit = await authorizeHighRiskDelegation(audit, { result: apiMode ? 'API resave authorized; server save is unconfirmed.' : 'Native delegation authorized; server save is unconfirmed.' });
      if (!target.current()) throw new Error('Record lifetime changed.');
      const prepared = await rpc('prepare', binding, context.url, audit.id, undefined, target.runtimeId);
      token = prepared.token;
      flowExpiresAt = prepared.expiresAt;
      if (!target.current() || !token || !prepared.expiresAt) throw new Error('Record permission is unavailable.');
      if (!apiMode && target.step === 'edit') {
        const marker: Pending = { schemaVersion: 2, token, auditId: audit.id, binding, pageUrl: context.url, expiresAt: prepared.expiresAt };
        target.host.defaultView!.sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify(marker));
      }
    }
    if (pending) {
      const status = await rpc('status', binding, context.url, audit.id, token, target.runtimeId);
      recoveryAttempt = status.status === 'recovery-eligible';
      if (recoveryAttempt && target.doc !== target.host) throw new Error('Embedded Document recovery is unproved.');
    }
    const verified = await rpc('verify', binding, context.url, audit.id, token, target.runtimeId);
    if (!verified.claimed || !target.current()) throw new Error('Record permission changed.');
    leaseId = crypto.randomUUID();
    target.control.setAttribute('data-nsp-record-action-lease', leaseId);
    const revokeLease = () => {
      for (const control of [target.control, ...target.doc.querySelectorAll(`[data-nsp-record-action-lease="${leaseId}"]`)]) {
        if (control.getAttribute('data-nsp-record-action-lease') === leaseId) control.removeAttribute('data-nsp-record-action-lease');
      }
    };
    context.scope!.signal.addEventListener('abort', revokeLease, { once: true });
    target.runtimeSignal.addEventListener('abort', revokeLease, { once: true });
    try {
      if (!target.current()) throw new Error('Record lifetime changed.');
      dispatched = true;
      const operation = { kind: 'recordEditSaveNative' as const, step: apiMode ? 'save' as const : target.step,
        ...(apiMode ? { mode: 'api' as const, phase: 'execute' as const } : {}), binding,
        token: token!, auditId: audit.id, leaseId, controlHash: target.controlHash,
        expiresAt: Math.min(Date.now() + (apiMode ? 30_000 : 5000), flowExpiresAt ?? Date.now()), url: context.url };
      let result;
      if (apiMode) {
        try {
          const prepared = await runRecordWriteOperation({ ...operation, phase: 'prepare' }, 30_000);
          if (!prepared.ok || !('kind' in prepared.data) || prepared.data.kind !== 'recordEditSaveNative' || prepared.data.outcome !== 'prepared' || !target.current()) throw new Error('API preparation is unavailable or stale.');
          backendExecuteDispatched = true;
          result = await runRecordWriteOperation(operation, 30_000);
        } finally { await runRecordWriteOperation({ ...operation, phase: 'release' }, 1000).catch(() => undefined); }
      } else result = await runRecordWriteOperation(operation, 5000);
      if (!result.ok) throw new Error('Record save could not be confirmed.');
      if (apiMode) {
        if (!('kind' in result.data) || result.data.kind !== 'recordEditSaveNative' || result.data.outcome !== 'saved' || result.data.recordId !== binding.recordId) throw new Error('API save acknowledgement is unavailable.');
        backendSaved = true;
      }
    } finally { context.scope!.signal.removeEventListener('abort', revokeLease); target.runtimeSignal.removeEventListener('abort', revokeLease); revokeLease(); }
    if (apiMode && backendSaved) {
      await completeHighRiskAction(audit, { status: 'success', result: 'API save returned the matching record ID. Server automation depends on its context filters; form Client Scripts were not invoked.' });
      const message = t('recordEditSaveBackendSaved', 'Record saved through the API. Client Scripts were not run.');
      if (target.current()) target.host.defaultView!.location.reload();
      return { ok: true, phase: 'saved', message };
    }
    if (target.step === 'save') {
      discardMarker(target.host, token);
      await completeHighRiskAction(audit, { status: 'delegated-unobservable', result: recoveryAttempt
        ? 'Edit dispatch unobservable; native Save delegated after verified same-record EDIT state; validation and server save outcome are unconfirmed.'
        : 'Native Save dispatched; validation and server save outcome are unconfirmed.' });
      return { ok: true, phase: 'save-delegated', message: t('recordEditSaveDelegated', 'Save requested. Verify NetSuite validation and the saved record; saving is not confirmed.') };
    }
    installRecordEditSaveContinuation(context);
    return editDelegated();
  } catch {
    if (apiMode && backendSaved) return { ok: false, phase: 'error', message: t('recordEditSaveBackendAuditUnconfirmed',
      'Record saved, but audit completion could not be confirmed. The page was not refreshed.') };
    if (!apiMode && target.step === 'edit' && dispatched && token && audit && observedBinding) {
      try {
        const status = await rpc('status', observedBinding, context.url, audit.id, token, target.runtimeId);
        if (status.status === 'edit-acknowledged') return editDelegated();
        if (!['closed', 'edit-not-engaged'].includes(status.status ?? '')) {
          // The old Document owns neither cancellation nor terminal effect
          // truth without an explicit closed/unengaged status. Acknowledged,
          // live, consumed and missing status all preserve unconfirmed truth.
          return unconfirmed();
        }
      } catch {
        // A failed status channel proves neither worker restart nor revocation.
        // The original grant/deadline still bounds any continuation. This old
        // callback must not cancel or win audit CAS against a live native Save.
        return unconfirmed();
      }
    }
    if (token) discardMarker(target.host, token);
    if (token && audit && observedBinding) { try { await rpc('cancel', observedBinding, context.url, audit.id, token, target.runtimeId); } catch { /* Worker restart and expiry both revoke. */ } }
    if (audit && ['intent-recorded', 'delegation-authorized'].includes(audit.status)) {
      try { await completeHighRiskAction(audit, { status: (apiMode ? backendExecuteDispatched : dispatched || pending) ? 'delegated-unobservable' : 'blocked',
        result: apiMode ? (backendSaved ? 'API save acknowledged; audit finalization was not confirmed. No retry is authorized.' : backendExecuteDispatched ? 'API save attempted; outcome unconfirmed. No retry is authorized.' : 'Blocked before API Save dispatch.') : pending && !dispatched ? 'Continuation blocked before native Save; original Edit dispatch and server save outcome are unconfirmed.'
          : dispatched ? recoveryAttempt
          ? 'Edit dispatch unobservable; conditional native Save attempted; effect and server save outcome are unconfirmed.'
          : 'Native dispatch attempted; effect and server save outcome are unconfirmed.' : 'Blocked before native dispatch.' }); } catch { /* Durable nonterminal intent retains an unknown outcome. */ }
    }
    return failed();
  } finally {
    target.runtimeSignal.removeEventListener('abort', retire);
    context.scope!.signal.removeEventListener('abort', retire);
    retire();
  }
}

const continuations = new WeakMap<Document, () => void>();
export function installRecordEditSaveContinuation(context: FeatureContext): () => void {
  const host = context.uiAdapter?.hostDocument ?? document, owner = host.defaultView;
  if (!owner || context.manifest?.id !== OWNER || !context.scope || context.scope.signal.aborted) return () => undefined;
  continuations.get(host)?.();
  let stopped = false, stopping = false, busy = false, timer: number | undefined, removeRouteWatch: (() => void) | undefined;
  const stop = () => {
    if (stopped || stopping) return;
    stopping = true;
    // A scope can retire before its queued route observer sees the destination.
    // Preserve the expected view-to-edit handoff; reject an observed departure.
    try { readPendingRoute(); } catch { /* Unknown route cannot dispatch from this retired owner. */ }
    stopped = true; if (timer !== undefined) owner.clearTimeout(timer); context.scope?.signal.removeEventListener('abort', stop);
    const remove = removeRouteWatch; removeRouteWatch = undefined; try { remove?.(); } catch { /* Retire the remaining owner even if a document has closed. */ }
    if (continuations.get(host) === stop) continuations.delete(host); };
  const retire = (pending: Pending, pageUrl: string) => {
    discardMarker(host, pending.token); stop();
    void rpc('cancel', pending.binding, pageUrl, pending.auditId, pending.token, getRecordEditSaveDocumentGeneration(host)).catch(() => undefined);
  };
  const readPendingRoute = () => {
    if (stopped) return;
    let pending: Pending;
    try {
      const raw = owner.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
      if (!raw) return;
      pending = JSON.parse(raw);
      if (pending.schemaVersion !== 2 || !isRecordActionIdentity(pending.binding) || !Number.isSafeInteger(pending.expiresAt)
        || Date.now() >= pending.expiresAt || !pending.token || !pending.auditId || typeof pending.pageUrl !== 'string') {
        owner.sessionStorage.removeItem(EDIT_AND_SAVE_STORAGE_KEY); return;
      }
    } catch { try { owner.sessionStorage.removeItem(EDIT_AND_SAVE_STORAGE_KEY); } catch {} return; }
    const url = owner.location.href, pageContext = resolveNetSuitePageContext(host, { hostUrl: url });
    const fresh = { ...context, url, pageContext, uiAdapter: resolveNetSuiteUiAdapter(host, pageContext) };
    // Direct Classic/Redwood documents have no frame transport URL. Their own
    // observed URL still establishes entry into, and departure from, edit mode.
    const contentUrl = pageContext.transport.contentUrl
      ?? (pageContext.transport.relationship === 'same-document' ? url : undefined);
    // Marker identity can select only a candidate route. The worker's private
    // grant and the fresh native identity below still authorize the operation.
    if (!sameRecordUrl(pending.pageUrl, url, pending.binding) || (contentUrl && !sameRecordUrl(pending.binding.contentUrl, contentUrl, pending.binding))) {
      retire(pending, url); return;
    }
    if (pageContext.contentAvailability === 'ready' && contentUrl) {
      const editing = isKnownRecordEditRoute(contentUrl);
      if (pending.editRouteEntered && !editing) { retire(pending, url); return; }
      if (editing && !pending.editRouteEntered) {
        pending.editRouteEntered = true;
        try { owner.sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify(pending)); }
        catch { retire(pending, url); return; }
      }
    }
    return { pending, fresh };
  };
  const attempt = async () => {
    const route = readPendingRoute();
    if (!route || stopped || busy) return;
    if (active.has(host)) { timer = owner.setTimeout(() => { void attempt(); }, 200); return; }
    const { pending, fresh } = route;
    const target = snapshot(fresh);
    if (!target || target.step !== 'save') { timer = owner.setTimeout(() => { void attempt(); }, 200); return; }
    busy = true;
    try {
      if (!await registerRecordEditSaveDocument(host)) { retire(pending, owner.location.href); return; }
      const readiness = await rpc('ready', pending.binding, fresh.url, pending.auditId, pending.token, getRecordEditSaveDocumentGeneration(host));
      if (stopped || context.scope?.signal.aborted) return;
      if (!readiness.claimed) {
        const authority = await rpc('verify', pending.binding, fresh.url, pending.auditId, pending.token, getRecordEditSaveDocumentGeneration(host));
        if (stopped || context.scope?.signal.aborted) return;
        if (!authority.claimed) { retire(pending, owner.location.href); return; }
        timer = owner.setTimeout(() => { void attempt(); }, 200); return;
      }
      if (!readPendingRoute() || stopped) return;
      // A mounted Save does not establish that the fresh Document's native
      // runtime can identify its record yet. Wait using read-only probes before
      // handing the one-shot flow to the writer; never retry a Save dispatch.
      let binding: RecordActionIdentity;
      try { binding = await readIdentity(target.page.url); }
      catch {
        if (!stopped && !context.scope?.signal.aborted) timer = owner.setTimeout(() => { void attempt(); }, 200);
        return;
      }
      if (!readPendingRoute() || stopped) return;
      if (!target.current()) { retire(pending, owner.location.href); return; }
      if (!sameRecordUrl(pending.binding.contentUrl, binding.contentUrl, binding)
        || recordEditSaveBindingHash(binding, fresh.url) !== recordEditSaveBindingHash(pending.binding, pending.pageUrl)) {
        retire(pending, owner.location.href); return;
      }
      if (JSON.parse(owner.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY) || 'null')?.token !== pending.token) return;
      discardMarker(host, pending.token);
      await performRecordEditAndSave(fresh, pending);
    } catch { if (!stopped) discardMarker(host, pending.token); }
    finally { busy = false; }
  };
  context.scope.signal.addEventListener('abort', stop, { once: true });
  context.scope.add(stop);
  continuations.set(host, stop);
  try { removeRouteWatch = watchNativeControlPage(context, 'record-edit-save-continuation', () => { readPendingRoute(); }); }
  catch {
    const route = readPendingRoute(); if (route) retire(route.pending, owner.location.href); else stop();
    return stop;
  }
  if (stopped) { try { removeRouteWatch?.(); } catch {} removeRouteWatch = undefined; return stop; }
  void attempt();
  return stop;
}
