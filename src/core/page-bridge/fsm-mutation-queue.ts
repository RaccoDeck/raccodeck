import { browser } from 'wxt/browser';
import type { PageWriteOperationResponse } from '../messaging/page-write-operations';
import { fsmMutationPayloadHash, validateFsmMutationResult, type FsmMutationOperation } from './fsm-mutation-contract';
import { getFsmMutationAuthorizationError } from './fsm-mutation-authorization';
import { FSM_RECOVERY_ACK_PREFIX } from './fsm-mutation-recovery';
const queues = new Map<string, Promise<unknown>>();
type PageWriteBridgeResult = PageWriteOperationResponse['result'];
interface AccountLock { operationId: string; payloadHash: string; auditId: string; accountId: string; startedAt: number; executionFinished: boolean; }
const RECEIPT_LIMIT = 128;
function sameLock(value: unknown, expected: AccountLock): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const lock = value as AccountLock;
  return Number.isFinite(lock.startedAt) && typeof lock.executionFinished === 'boolean'
    && lock.operationId === expected.operationId && lock.payloadHash === expected.payloadHash && lock.auditId === expected.auditId && lock.accountId === expected.accountId;
}
const blocked = (error: string): PageWriteBridgeResult => ({ ok: false, error });
/** Used only when this reviewed mutation has never been dispatched. Failed
 * read-only recovery cannot establish the earlier mutation's outcome. */
export function fsmMutationNotDispatched(operation: FsmMutationOperation, message: string): PageWriteBridgeResult {
  if (operation.recoverOnly) return blocked(message);
  return { ok: true, data: { kind: operation.kind, operationId: operation.operationId, recordId: operation.expected.id,
    status: 'blocked', outcome: 'unchanged', observed: [], message: message.slice(0, 1000) || 'FSM operation was not dispatched.' } };
}
/** A late, validated receiver response proves execution ended even when its
 * caller already timed out. It only records completion; recovery still rereads. */
export function noteFsmMutationCompletion(operation: FsmMutationOperation, result: PageWriteBridgeResult): Promise<void> {
  if (operation.recoverOnly || !result.ok || !validateFsmMutationResult(operation, result.data)) return Promise.resolve();
  const account = operation.context.accountId.toLowerCase(); const previous = queues.get(account) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(async () => {
    const key = `fsmMutationLockV1:${account}`;
    try {
      const stored: unknown = (await browser.storage.local.get(key))[key];
      const expected: AccountLock = { accountId: account, auditId: operation.audit.intentId, operationId: operation.operationId, payloadHash: fsmMutationPayloadHash(operation), startedAt: 0, executionFinished: false };
      if (sameLock(stored, expected)) await browser.storage.local.set({ [key]: { ...(stored as AccountLock), executionFinished: true } });
    } catch { /* Retaining an unknown lock is safer than assuming completion. */ }
  });
  queues.set(account, current);
  void current.finally(() => { if (queues.get(account) === current) queues.delete(account); });
  return current;
}
/** One background service worker owns execution across every tab. Durable local
 * metadata survives browser restarts alongside the host recovery draft and audit.
 * No imported source is stored here; only verified completion releases a lock. */
export function runSerializedFsmMutation(operation: FsmMutationOperation, execute: () => Promise<PageWriteBridgeResult>): Promise<PageWriteBridgeResult> {
  const account = operation.context.accountId.toLowerCase(); const previous = queues.get(account) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(async (): Promise<PageWriteBridgeResult> => {
    const key = `fsmMutationLockV1:${account}`;
    const receiptKey = `fsmMutationReceiptsV1:${account}`;
    const lock: AccountLock = { accountId: account, auditId: operation.audit.intentId, operationId: operation.operationId, payloadHash: fsmMutationPayloadHash(operation), startedAt: Date.now(), executionFinished: false };
    try {
      const stored: unknown = (await browser.storage.local.get(key))[key];
      const rawReceipts: unknown = (await browser.storage.local.get(receiptKey))[receiptKey];
      if (rawReceipts !== undefined && (!Array.isArray(rawReceipts) || rawReceipts.length > RECEIPT_LIMIT)) return blocked('The FSM recovery receipt journal is invalid.');
      let receipts = (rawReceipts ?? []) as AccountLock[];
      if (receipts.some((entry) => !entry || entry.accountId !== account || entry.executionFinished !== true || !Number.isFinite(entry.startedAt)
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.operationId)
        || !/^sha256:[a-f0-9]{64}$/.test(entry.payloadHash) || typeof entry.auditId !== 'string' || entry.auditId.length > 160)
        || new Set(receipts.map((entry) => entry.operationId)).size !== receipts.length) return blocked('The FSM recovery receipt journal is invalid.');
      if (!operation.recoverOnly && receipts.length) {
        const ackKeys = receipts.map((entry) => `${FSM_RECOVERY_ACK_PREFIX}${entry.operationId}`);
        const acknowledgements = await browser.storage.local.get(ackKeys); const consumed: string[] = [];
        receipts = receipts.filter((entry) => {
          const ackKey = `${FSM_RECOVERY_ACK_PREFIX}${entry.operationId}`; const ack = acknowledgements[ackKey] as { operationId?: string; payloadHash?: string; intentId?: string; accountId?: string } | undefined;
          if (ack?.operationId === entry.operationId && ack.payloadHash === entry.payloadHash && ack.intentId === entry.auditId && ack.accountId === account) { consumed.push(ackKey); return false; }
          return true;
        });
        if (consumed.length) { await browser.storage.local.set({ [receiptKey]: receipts }); await browser.storage.local.remove(consumed); }
      }
      const receipt = receipts.find((entry) => sameLock(entry, lock));
      const matching = sameLock(stored, lock) || sameLock(receipt, lock);
      if (stored !== undefined && (!operation.recoverOnly || !sameLock(stored, lock))) {
        const message = 'An FSM operation for this account requires recovery before another update.';
        return !operation.recoverOnly && stored && typeof stored === 'object' && typeof (stored as AccountLock).operationId === 'string' && (stored as AccountLock).operationId !== operation.operationId
          ? fsmMutationNotDispatched(operation, message) : blocked(message);
      }
      if (operation.recoverOnly && !matching) return blocked('No matching retained FSM operation is available for recovery.');
      if (!operation.recoverOnly && receipts.some((entry) => entry.operationId === operation.operationId)) return blocked('This FSM operation already completed. Use read-only recovery instead of retrying it.');
      if (!operation.recoverOnly && receipts.length >= RECEIPT_LIMIT) return fsmMutationNotDispatched(operation, 'Complete the pending FSM recovery reviews before starting another operation.');
      const authorization = await getFsmMutationAuthorizationError(operation, matching);
      if (authorization) return fsmMutationNotDispatched(operation, authorization);
      // Capture is authorized/serialized but cannot start a business operation.
      if (operation.native?.phase === 'capture') return execute();
      if (!operation.recoverOnly) {
        await browser.storage.local.set({ [key]: lock });
        if (!sameLock((await browser.storage.local.get(key))[key], lock)) return blocked('The FSM account lock could not be verified.');
      }
      const result = await execute();
      if (result.ok && validateFsmMutationResult(operation, result.data)) {
        if (operation.recoverOnly && ['unchanged', 'compensated'].includes(result.data.outcome) && !((stored ?? receipt) as AccountLock).executionFinished) {
          return { ok: true, data: { ...result.data, status: 'unknown', outcome: 'unknown', message: 'The previous transport outcome remains uncertain. Current unchanged values do not prove the earlier operation has finished.' } };
        }
        const final = ['success', 'recovered'].includes(result.data.status)
          || (result.data.status === 'collision' && result.data.outcome === 'version-created')
          || (!operation.recoverOnly && ['blocked', 'collision'].includes(result.data.status));
        if (final && sameLock((await browser.storage.local.get(key))[key], lock)) {
          // Receipts remain per operation until its host acknowledges durable
          // cleanup; another tab cannot evict an unresolved recovery.
          const receipt = { ...lock, executionFinished: true };
          await browser.storage.local.set({ [receiptKey]: [...receipts.filter((entry) => entry.operationId !== lock.operationId), receipt] });
          await browser.storage.local.remove(key);
        }
        else if (!operation.recoverOnly) await browser.storage.local.set({ [key]: { ...lock, executionFinished: true } });
      }
      return result;
    } catch { return blocked('FSM execution or account-lock storage could not be verified. Preserve the proposal and use recovery.'); }
  });
  queues.set(account, current);
  void current.finally(() => { if (queues.get(account) === current) queues.delete(account); });
  return current;
}
