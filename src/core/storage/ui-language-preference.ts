import { browser } from 'wxt/browser';
import { runFeatureStorageMutation } from './feature-storage-client';
import {
  isUiLanguagePreference,
  UI_LANGUAGE_PREFERENCE_STORAGE_KEY,
  type UiLanguagePreference,
} from './ui-language-preference-schema';

export interface UiLanguagePreferenceReadResult {
  error?: string;
  preference: UiLanguagePreference;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Language preference storage is unavailable.';
}

export async function readUiLanguagePreference(): Promise<UiLanguagePreferenceReadResult> {
  try {
    const stored = await browser.storage.local.get(UI_LANGUAGE_PREFERENCE_STORAGE_KEY);
    const value = (stored as Record<string, unknown>)[UI_LANGUAGE_PREFERENCE_STORAGE_KEY];
    if (value === undefined || isUiLanguagePreference(value)) {
      return { preference: value ?? 'auto' };
    }
    return {
      error: 'Stored language preference is invalid; browser language is being used.',
      preference: 'auto',
    };
  } catch (error) {
    return { error: errorMessage(error), preference: 'auto' };
  }
}

export async function setUiLanguagePreference(value: UiLanguagePreference): Promise<void> {
  if (!isUiLanguagePreference(value)) {
    throw new TypeError('Language preference must be auto, en, or fr.');
  }
  await runFeatureStorageMutation({ type: 'ui.language-set', value });
}

export function subscribeToUiLanguagePreference(
  callback: (result: UiLanguagePreferenceReadResult) => void,
): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    const change = changes[UI_LANGUAGE_PREFERENCE_STORAGE_KEY];
    if (!change) return;

    if (change.newValue === undefined || isUiLanguagePreference(change.newValue)) {
      callback({ preference: change.newValue ?? 'auto' });
      return;
    }
    callback({
      error: 'Stored language preference is invalid; browser language is being used.',
      preference: 'auto',
    });
  };

  browser.storage.onChanged.addListener(listener as never);
  return () => browser.storage.onChanged.removeListener(listener as never);
}
