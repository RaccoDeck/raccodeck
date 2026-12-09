import { browser } from 'wxt/browser';
import {
  RECORD_EDIT_SAVE_CONTINUATION, RECORD_EDIT_SAVE_OWNER,
  isRecordEditSaveContinuationRequest, type RecordEditSaveContinuationResponse,
  isRecordEditSaveRuntimeRegistration,
} from '../messaging/record-edit-save-continuation';
import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../storage/write-power-mode';
import { isHighRiskAuditEntryV2 } from '../storage/high-risk-audit';
import { RecordEditSaveContinuationBroker, type RecordEditSaveContinuationInput } from './record-edit-save-continuation';
import type { RecordEditSaveNativeOperation } from '../page-bridge/record-edit-save-contract';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { getBrowserSupport } from '../browser/capabilities';
import { evaluateFeatureExclusion, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID, FEATURE_EXCLUSION_POLICY_SETTING_KEY } from '../storage/feature-exclusions';

export interface RecordEditSaveSender {
  id?: string; url?: string; frameId?: number; tab?: { id?: number }; documentId?: string;
}
const runtimes = new Map<string, { runtimeId: string; documentId?: string; privateIdentity: boolean }>();
const attempts = new Map<string, { input: RecordEditSaveContinuationInput; expiresAt: number }>();
type NativeTarget = { tabId: number; frameId: number; pageUrl: URL; documentId?: string };
function nativeInput(operation: RecordEditSaveNativeOperation, target: NativeTarget): RecordEditSaveContinuationInput {
  const runtime = runtimes.get(`${target.tabId}:${target.frameId}`);
  const registered = Boolean(runtime && runtime.documentId === target.documentId && (target.documentId || runtime.privateIdentity));
  const { contentUrl, ...binding } = operation.binding;
  // These are the URLs of THIS final Save, serialized unchanged to MAIN. Its
  // existing exact href checks preserve the known-EDIT predicate until click.
  return { tabId: target.tabId, frameId: target.frameId, pageUrl: target.pageUrl.href, auditId: operation.auditId, binding,
    contentUrl, dispatchExpiresAt: operation.expiresAt, documentId: target.documentId, runtimeId: registered ? runtime!.runtimeId : undefined, registered };
}
let defaultBroker: RecordEditSaveContinuationBroker | undefined;
function getBroker(): RecordEditSaveContinuationBroker {
  if (defaultBroker) return defaultBroker;
  const broker = new RecordEditSaveContinuationBroker({ readAuthority: async (auditId) => {
    const stored = await browser.storage.local.get(['featureToggles', 'featureSettings', HIGH_RISK_AUDIT_LOG_STORAGE_KEY]);
    const toggles = stored.featureToggles as Record<string, unknown> | undefined;
    const entries = stored[HIGH_RISK_AUDIT_LOG_STORAGE_KEY];
    const matching = Array.isArray(entries) ? entries.filter(entry => isHighRiskAuditEntryV2(entry) && entry.id === auditId) : [];
    const intent = matching.length === 1 ? matching[0] : undefined;
    let enabled = toggles?.[RECORD_EDIT_SAVE_OWNER] === true;
    if (enabled && toggles?.[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] === true) {
      const settings = stored.featureSettings as Record<string, Record<string, unknown>> | undefined;
      const raw = settings?.[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]?.[FEATURE_EXCLUSION_POLICY_SETTING_KEY];
      if (raw !== undefined && typeof raw !== 'string') enabled = false;
      else {
        const parsed = parseFeatureExclusionPolicyJson(raw as string | undefined);
        if (parsed.errors.length || (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length)) enabled = false;
        else if (intent) {
          const context = { ...getNetSuiteUrlContext(intent.pageUrl), role: undefined };
          // A runtime role ID cannot authenticate a human-readable role rule.
          // URL values in audits are sanitized; neither unknown may grant an exception.
          if (parsed.policy.rules.some(rule => evaluateFeatureExclusion(RECORD_EDIT_SAVE_OWNER,
            { rules: [{ ...rule, roles: undefined, urlIncludes: undefined }] }, context).excluded)) enabled = false;
        }
      }
    }
    return { enabled, intent };
  } });
  // Observe departures even when the destination cannot load the write feature.
  // Both supported browsers expose this event under the existing host grant.
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (typeof change.url === 'string') broker.observeNavigation(tabId, change.url);
  });
  // Install revocation before admitting any flow. A restarted worker has an
  // empty broker; permissions are never recovered from a host-page marker.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.featureSettings) {
      const setting = (v: unknown) => (v as Record<string, unknown> | undefined)?.[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID];
      if (JSON.stringify(setting(changes.featureSettings.oldValue)) !== JSON.stringify(setting(changes.featureSettings.newValue))) broker.revoke();
    }
    if (changes.featureToggles) {
      const next = changes.featureToggles.newValue as Record<string, unknown> | undefined;
      const previous = changes.featureToggles.oldValue as Record<string, unknown> | undefined;
      if (next?.[RECORD_EDIT_SAVE_OWNER] !== true || next?.[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] !== previous?.[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]) broker.revoke();
    }
  });
  defaultBroker = broker;
  return broker;
}

/** Called only after the typed write handler has authenticated sender/target. */
export async function authorizeRecordEditSaveNative(operation: RecordEditSaveNativeOperation,
  target: NativeTarget): Promise<boolean> {
  if (Date.now() >= operation.expiresAt || operation.expiresAt > Date.now() + (operation.mode === 'api' ? 30_000 : 10_000)) return false;
  const input = nativeInput(operation, target);
  if (operation.mode === 'api' && operation.phase === 'release') return true;
  if (operation.mode === 'api' && operation.phase === 'prepare') return getBroker().verify(operation.token, input);
  const authorized = await getBroker().authorizeNative(operation.token, operation.step, input);
  if (authorized && operation.step === 'edit') {
    for (const [token, attempt] of attempts) if (attempt.expiresAt <= Date.now()) attempts.delete(token);
    if (attempts.size >= 64) attempts.delete(attempts.keys().next().value!);
    attempts.set(operation.token, { input, expiresAt: operation.expiresAt });
  }
  return authorized;
}
export function engageRecordEditSaveNative(operation: RecordEditSaveNativeOperation): boolean {
  const attempt = attempts.get(operation.token);
  return Boolean(attempt && attempt.expiresAt > Date.now() && getBroker().engageEdit(operation.token, attempt.input));
}
export function finishRecordEditSaveTransport(operation: RecordEditSaveNativeOperation, outcome: 'lost' | 'closed'): void {
  if (operation.step !== 'edit') return;
  if (outcome === 'lost') getBroker().loseEditTransport(operation.token); else getBroker().closeEdit(operation.token);
  attempts.delete(operation.token);
}
export async function acknowledgeRecordEditSaveNative(operation: RecordEditSaveNativeOperation,
  target: { tabId: number; frameId: number; pageUrl: URL }): Promise<boolean> {
  const { contentUrl: _url, ...binding } = operation.binding;
  return getBroker().acknowledgeEdit(operation.token,
    { tabId: target.tabId, frameId: target.frameId, pageUrl: target.pageUrl.href, auditId: operation.auditId, binding });
}

export async function runRecordEditSaveContinuationInBackground(
  message: unknown, sender: RecordEditSaveSender,
  broker?: RecordEditSaveContinuationBroker,
): Promise<RecordEditSaveContinuationResponse> {
  const correlationId = message && typeof message === 'object' && typeof (message as { correlationId?: unknown }).correlationId === 'string'
    ? (message as { correlationId: string }).correlationId.slice(0, 128) : 'invalid';
  const envelope = { type: RECORD_EDIT_SAVE_CONTINUATION as typeof RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1 as const, correlationId };
  const fail = (error: string): RecordEditSaveContinuationResponse => ({ ...envelope, ok: false, error });
  if (!isRecordEditSaveContinuationRequest(message) && !isRecordEditSaveRuntimeRegistration(message)) return fail('Invalid Edit/Save continuation request.');
  try {
    const senderUrl = sender.url && resolveSameOriginNetSuiteHttpsUrl(sender.url, sender.url);
    const target = senderUrl && resolveSameOriginNetSuiteHttpsUrl(message.pageUrl, senderUrl.href);
    if (sender.id !== browser.runtime.id || !senderUrl || !target || target.href !== senderUrl.href
      || !Number.isSafeInteger(sender.tab?.id) || Number(sender.tab?.id) < 0
      || !Number.isSafeInteger(sender.frameId) || Number(sender.frameId) < 0) return fail('Edit/Save continuation sender or target is invalid.');
    const scope = { tabId: sender.tab!.id!, frameId: sender.frameId! };
    const key = `${scope.tabId}:${scope.frameId}`;
    if (isRecordEditSaveRuntimeRegistration(message)) {
      const privateIdentity = !sender.documentId && (await getBrowserSupport()).firefox;
      if (runtimes.size >= 128 && !runtimes.has(key)) runtimes.delete(runtimes.keys().next().value!);
      runtimes.set(key, { runtimeId: message.runtimeId, documentId: sender.documentId, privateIdentity });
      return { ...envelope, ok: true, claimed: true };
    }
    const runtime = runtimes.get(key);
    const registered = Boolean(runtime && runtime.runtimeId === message.runtimeId && runtime.documentId === sender.documentId
      && (sender.documentId || runtime.privateIdentity));
    const input = { ...scope, auditId: message.auditId, binding: message.binding, pageUrl: message.pageUrl,
      contentUrl: message.pageUrl, documentId: sender.documentId, runtimeId: message.runtimeId, registered };
    const executor = broker ?? getBroker();
    if ((message.operation === 'edited' || message.operation.startsWith('fallback-')) && !(await getBrowserSupport()).firefox) return fail('Fallback transport requires detected Firefox.');
    if (message.operation === 'prepare') {
      const grant = await executor.prepare(input);
      return grant ? { ...envelope, ok: true, ...grant } : fail('Edit/Save continuation authority is unavailable.');
    }
    if (message.operation === 'status') return { ...envelope, ok: true, claimed: false, status: await executor.status(message.token!, input) };
    if (message.operation.startsWith('fallback-')) {
      const attempt = attempts.get(message.token!);
      const original = attempt?.input;
      if (!original?.registered || original.runtimeId !== message.runtimeId || original.documentId !== sender.documentId
        || original.tabId !== scope.tabId || original.frameId !== scope.frameId || original.auditId !== message.auditId
        || original.pageUrl !== message.pageUrl || JSON.stringify(original.binding) !== JSON.stringify(message.binding)) return fail('Fallback owner changed.');
      if (message.operation === 'fallback-engage') return { ...envelope, ok: true,
        claimed: attempt!.expiresAt > Date.now() && executor.engageEdit(message.token!, original) };
      if (message.operation === 'fallback-lost') executor.loseEditTransport(message.token!); else executor.closeEdit(message.token!);
      attempts.delete(message.token!);
      return { ...envelope, ok: true, claimed: true };
    }
    const claimed = message.operation === 'claim' ? await executor.claim(message.token!, input)
      : message.operation === 'verify' ? await executor.verify(message.token!, input)
      : message.operation === 'ready' ? await executor.ready(message.token!, input)
      : message.operation === 'edited' ? await executor.acknowledgeEdit(message.token!, input)
      : executor.cancel(message.token!, scope);
    return { ...envelope, ok: true, claimed, ...(message.operation === 'ready' ? { status: await executor.status(message.token!, input) } : {}) };
  } catch { return fail('Edit/Save continuation could not be verified.'); }
}
