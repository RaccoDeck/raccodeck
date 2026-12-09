import { browser } from 'wxt/browser';
import {
  createAuditStorageMutationRequest,
  isAuditStorageMutationResponse,
  type AuditStorageMutation,
} from '../messaging/audit-storage-mutations';
const AUDIT_STORAGE_MUTATION_TIMEOUT_MS = 10_000;

type LocalAuditStorageMutationExecutor = (
  mutation: AuditStorageMutation,
) => Promise<unknown>;

let localExecutor: LocalAuditStorageMutationExecutor | undefined;

export function installLocalAuditStorageMutationExecutor(
  executor: LocalAuditStorageMutationExecutor,
): () => void {
  localExecutor = executor;
  return () => {
    if (localExecutor === executor) localExecutor = undefined;
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Audit storage mutation timed out.'));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function runAuditStorageMutation(
  mutation: AuditStorageMutation,
): Promise<void> {
  const request = createAuditStorageMutationRequest(mutation);

  if (localExecutor) {
    await localExecutor(mutation);
    return;
  }

  if (typeof browser.runtime?.sendMessage !== 'function') {
    throw new Error('Audit storage mutation background service is unavailable.');
  }

  const response = await withTimeout(
    Promise.resolve(browser.runtime.sendMessage(request)),
    AUDIT_STORAGE_MUTATION_TIMEOUT_MS,
  );

  if (!isAuditStorageMutationResponse(response) || response.correlationId !== request.correlationId) {
    throw new Error('Audit storage mutation returned an invalid response.');
  }
  if (!response.ok) throw new Error(response.error);

}
