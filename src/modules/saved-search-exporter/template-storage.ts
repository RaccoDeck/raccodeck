import { browser } from 'wxt/browser';
import {
  createCollectionStorageMutationRequest,
  type CollectionStorageMutation,
} from '../../core/messaging/collection-storage-mutations';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import {
  extractSavedSearchTemplateImport,
  normalizeSavedSearchTemplate,
  normalizeSavedSearchTemplates,
  normalizeStoredSavedSearchTemplates,
  SAVED_SEARCH_TEMPLATES_STORAGE_KEY,
  type SavedSearchTemplate,
} from './template-schema';

export {
  extractSavedSearchTemplateImport,
  normalizeSavedSearchTemplate,
  normalizeSavedSearchTemplates,
  type SavedSearchExportModel,
  type SavedSearchTemplate,
} from './template-schema';

export type SavedSearchTemplateStorageFailureCode =
  | 'aborted'
  | 'invalid-input'
  | 'mutation-unconfirmed'
  | 'read-failed';

export type SavedSearchTemplateMutationStatus = 'not-attempted' | 'confirmed' | 'unknown';

/** Callers translate the code/status; never render the original storage cause. */
export class SavedSearchTemplateStorageError extends Error {
  readonly cause?: unknown;

  constructor(
    readonly code: SavedSearchTemplateStorageFailureCode,
    readonly mutationStatus: SavedSearchTemplateMutationStatus,
    cause?: unknown,
  ) {
    const messages: Record<SavedSearchTemplateStorageFailureCode, string> = {
      aborted: 'Saved Search template storage operation was cancelled before dispatch.',
      'invalid-input': 'Saved Search template input is invalid or too large.',
      'mutation-unconfirmed': 'Saved Search template storage mutation was not confirmed.',
      'read-failed': 'Saved Search template storage could not be read.',
    };
    super(messages[code]);
    this.name = 'SavedSearchTemplateStorageError';
    this.cause = cause;
  }
}

async function mutateSavedSearchTemplates(
  mutation: CollectionStorageMutation,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    throw new SavedSearchTemplateStorageError('aborted', 'not-attempted');
  }
  try {
    // Reuse the wire validator before dispatch so invalid/oversized input is
    // distinguishable from a request whose acknowledgement may have been lost.
    createCollectionStorageMutationRequest(mutation);
  } catch (cause) {
    throw new SavedSearchTemplateStorageError('invalid-input', 'not-attempted', cause);
  }
  try {
    await runCollectionStorageMutation(mutation);
  } catch (cause) {
    // The shared client exposes plain errors for transport, timeout and receiver
    // failures. None proves that retrying a mutation is safe.
    throw new SavedSearchTemplateStorageError('mutation-unconfirmed', 'unknown', cause);
  }
}

export async function importSavedSearchTemplates(value: unknown): Promise<SavedSearchTemplate[]> {
  const imported = extractSavedSearchTemplateImport(value);
  if (!imported.length) return [];
  await mutateSavedSearchTemplates({
    templates: imported,
    type: 'saved-search.templates-merge',
  });
  return imported;
}

async function readSavedSearchTemplates(
  mutationStatus: 'not-attempted' | 'confirmed',
  signal?: AbortSignal,
): Promise<SavedSearchTemplate[]> {
  return new Promise<SavedSearchTemplate[]>((resolve, reject) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cleanup = (): void => {
      if (timeout !== undefined) clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (cause: unknown): void => {
      if (settled) return;
      settled = true; cleanup();
      reject(new SavedSearchTemplateStorageError('read-failed', mutationStatus, cause));
    };
    const onAbort = (): void => fail(new DOMException('Template read cancelled.', 'AbortError'));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    timeout = setTimeout(() => fail(new Error('Template read timed out.')), 8_000);
    try {
      // A timeout or cancellation ends this caller's wait, not browser storage
      // work already in progress. Ignore late completion and never retry it.
      Promise.resolve(browser.storage.local.get(SAVED_SEARCH_TEMPLATES_STORAGE_KEY as any)).then(
        (result) => {
          if (settled) return;
          try {
            const templates = normalizeStoredSavedSearchTemplates(
              (result as Record<string, unknown>)[SAVED_SEARCH_TEMPLATES_STORAGE_KEY],
            );
            settled = true; cleanup(); resolve(templates);
          } catch (cause) { fail(cause); }
        },
        fail,
      );
    } catch (cause) { fail(cause); }
  });
}

export async function getSavedSearchTemplates(signal?: AbortSignal): Promise<SavedSearchTemplate[]> {
  return readSavedSearchTemplates('not-attempted', signal);
}

export async function saveSavedSearchTemplate(
  template: SavedSearchTemplate,
  signal?: AbortSignal,
): Promise<SavedSearchTemplate[]> {
  const normalized = normalizeSavedSearchTemplate(template);
  if (!normalized) {
    throw new SavedSearchTemplateStorageError('invalid-input', 'not-attempted');
  }
  await mutateSavedSearchTemplates({
    template: normalized,
    type: 'saved-search.template-upsert',
  }, signal);
  return readSavedSearchTemplates('confirmed', signal);
}

export async function removeSavedSearchTemplate(id: string, signal?: AbortSignal): Promise<SavedSearchTemplate[]> {
  const normalizedId = String(id ?? '').trim().slice(0, 80);
  if (!normalizedId) {
    throw new SavedSearchTemplateStorageError('invalid-input', 'not-attempted');
  }
  await mutateSavedSearchTemplates({
    id: normalizedId,
    type: 'saved-search.template-remove',
  }, signal);
  return readSavedSearchTemplates('confirmed', signal);
}
