import { browser } from 'wxt/browser';
import { fsmMutationPayloadHash, validateFsmMutationOperation, type FsmMutationOperation } from './fsm-mutation-contract';
export const FSM_RECOVERY_ACK_PREFIX = 'fsmMutationAcknowledgementV1:';
/** Call after the host durably clears its recovered draft. This contains no
 * source and grants no write: background consumes it only for resolved receipts. */
export async function acknowledgeFsmMutationRecovery(operation: FsmMutationOperation): Promise<void> {
  if (!validateFsmMutationOperation(operation) || operation.audit.payloadHash !== fsmMutationPayloadHash(operation)) throw new Error('Invalid FSM recovery acknowledgement.');
  const accountId = operation.context.accountId.toLowerCase();
  const receiptKey = `fsmMutationReceiptsV1:${accountId}`;
  const receipts: unknown = (await browser.storage.local.get(receiptKey))[receiptKey];
  if (!Array.isArray(receipts) || !receipts.some((receipt) => receipt && receipt.operationId === operation.operationId
    && receipt.auditId === operation.audit.intentId && receipt.payloadHash === operation.audit.payloadHash && receipt.accountId === accountId && receipt.executionFinished === true)) return;
  await browser.storage.local.set({ [`${FSM_RECOVERY_ACK_PREFIX}${operation.operationId}`]: {
    operationId: operation.operationId, intentId: operation.audit.intentId,
    payloadHash: fsmMutationPayloadHash(operation), accountId,
  } });
}
