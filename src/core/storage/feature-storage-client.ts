import { browser } from 'wxt/browser';
import {
  createFeatureStorageMutationRequest,
  isFeatureStorageMutationResponse,
  type FeatureStorageMutation,
  isFeaturePresetResult, type FeaturePresetMutation, type FeaturePresetResult,
  isPreferencesImportResult, type PreferencesImportMutation, type PreferencesImportResult,
} from '../messaging/feature-storage-mutations';

const FEATURE_STORAGE_MUTATION_TIMEOUT_MS = 10_000;

type LocalFeatureStorageMutationExecutor = (
  mutation: FeatureStorageMutation,
) => Promise<unknown>;

let localExecutor: LocalFeatureStorageMutationExecutor | undefined;

export function installLocalFeatureStorageMutationExecutor(
  executor: LocalFeatureStorageMutationExecutor,
): () => void {
  localExecutor = executor;
  return () => {
    if (localExecutor === executor) localExecutor = undefined;
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Feature storage mutation timed out.'));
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

export class FeatureMigrationReplyLost extends Error {}

export async function runFeatureStorageMutation(
  mutation: FeatureStorageMutation,
): Promise<void> {
  if (localExecutor) {
    await localExecutor(mutation);
    return;
  }

  if (typeof browser.runtime?.sendMessage !== 'function') {
    throw new Error('Feature storage mutation background service is unavailable.');
  }

  const request = createFeatureStorageMutationRequest(mutation);
  let response: unknown;
  try {
    response = await withTimeout(Promise.resolve(browser.runtime.sendMessage(request)), FEATURE_STORAGE_MUTATION_TIMEOUT_MS);
  } catch (error) {
    if (mutation.type === 'feature.migrate' && error instanceof Error
      && /message (?:port|channel) closed before a response was received/i.test(error.message)) {
      throw new FeatureMigrationReplyLost(error.message);
    }
    throw error;
  }

  if (!isFeatureStorageMutationResponse(response) || response.correlationId !== request.correlationId) {
    throw new Error('Feature storage mutation returned an invalid response.');
  }
  if (!response.ok) throw new Error(response.error);
}

/** A lost/malformed reply is ambiguous: its queued write may still finish. */
export class FeaturePresetTransportError extends Error {}

export class PreferencesImportTransportError extends Error {}
export async function runPreferencesImportTransaction(mutation: PreferencesImportMutation): Promise<PreferencesImportResult> {
  const request = createFeatureStorageMutationRequest(mutation);
  let result: unknown;
  if (localExecutor) {
    // A locally dispatched operation can also outlive its requesting UI.
    try { result = await withTimeout(Promise.resolve(localExecutor(structuredClone(mutation))), FEATURE_STORAGE_MUTATION_TIMEOUT_MS); }
    catch (error) {
      if (error instanceof Error && error.message === 'Feature storage mutation timed out.') {
        throw new PreferencesImportTransportError('Import outcome unconfirmed.');
      }
      throw error;
    }
  } else {
    let response: unknown;
    try { response = await withTimeout(Promise.resolve(browser.runtime.sendMessage(request)), FEATURE_STORAGE_MUTATION_TIMEOUT_MS); }
    catch { throw new PreferencesImportTransportError('Import outcome unconfirmed.'); }
    if (!isFeatureStorageMutationResponse(response) || response.correlationId !== request.correlationId) {
      throw new PreferencesImportTransportError('Import response unconfirmed.');
    }
    if (!response.ok) throw new Error(response.error);
    result = response.importResult;
  }
  if (!isPreferencesImportResult(result)
    || (mutation.type === 'feature.preferences-import-apply' ? result.kind !== 'import-commit' : result.kind !== 'import-preview')) {
    throw new PreferencesImportTransportError('Import result unconfirmed.');
  }
  return result;
}
export async function runFeaturePresetTransaction(mutation: FeaturePresetMutation): Promise<FeaturePresetResult> {
  const request = createFeatureStorageMutationRequest(mutation);
  let result: unknown;
  if (localExecutor) {
    result = await localExecutor(mutation);
  } else {
    let response: unknown;
    try {
      response = await withTimeout(Promise.resolve(browser.runtime.sendMessage(request)), FEATURE_STORAGE_MUTATION_TIMEOUT_MS);
    } catch { throw new FeaturePresetTransportError('Preset outcome unconfirmed; refresh before retry.'); }
    if (!isFeatureStorageMutationResponse(response) || response.correlationId !== request.correlationId) {
      throw new FeaturePresetTransportError('Preset returned an unconfirmed response.');
    }
    if (!response.ok) throw new Error(response.error);
    result = response.presetResult;
  }
  if (!isFeaturePresetResult(result)
    || (mutation.type === 'feature.preset-apply' ? result.kind !== 'commit' : result.kind !== 'preview')) {
    throw new FeaturePresetTransportError('Preset returned an unconfirmed result.');
  }
  return result;
}
