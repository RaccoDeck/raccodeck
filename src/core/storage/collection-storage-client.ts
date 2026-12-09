import { browser } from 'wxt/browser';
import {
  createCollectionStorageMutationRequest,
  isCollectionStorageMutationResponse,
  type CollectionStorageMutation,
} from '../messaging/collection-storage-mutations';

const COLLECTION_STORAGE_MUTATION_TIMEOUT_MS = 10_000;

type LocalCollectionStorageMutationExecutor = (
  mutation: CollectionStorageMutation,
) => Promise<unknown>;

let localExecutor: LocalCollectionStorageMutationExecutor | undefined;

export function installLocalCollectionStorageMutationExecutor(
  executor: LocalCollectionStorageMutationExecutor,
): () => void {
  localExecutor = executor;
  return () => {
    if (localExecutor === executor) localExecutor = undefined;
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Collection storage mutation timed out.'));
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

export async function runCollectionStorageMutation(
  mutation: CollectionStorageMutation,
): Promise<void> {
  const request = createCollectionStorageMutationRequest(mutation);

  if (localExecutor) {
    await localExecutor(request.mutation);
    return;
  }

  if (typeof browser.runtime?.sendMessage !== 'function') {
    throw new Error('Collection storage mutation background service is unavailable.');
  }

  const response = await withTimeout(
    Promise.resolve(browser.runtime.sendMessage(request)),
    COLLECTION_STORAGE_MUTATION_TIMEOUT_MS,
  );

  if (!isCollectionStorageMutationResponse(response) ||
    response.correlationId !== request.correlationId) {
    throw new Error('Collection storage mutation returned an invalid response.');
  }
  if (!response.ok) throw new Error(response.error);
}