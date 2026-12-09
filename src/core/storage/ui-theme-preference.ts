import { browser } from 'wxt/browser';
import { runFeatureStorageMutation } from './feature-storage-client';
import {
  isUiThemePreference,
  UI_THEME_PREFERENCE_STORAGE_KEY,
  type UiThemePreference,
} from './ui-theme-preference-schema';

export interface UiThemePreferenceReadResult {
  error?: string;
  preference: UiThemePreference;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Theme preference storage is unavailable.';
}

export async function readUiThemePreference(): Promise<UiThemePreferenceReadResult> {
  try {
    const stored = await browser.storage.local.get(UI_THEME_PREFERENCE_STORAGE_KEY);
    const value = (stored as Record<string, unknown>)[UI_THEME_PREFERENCE_STORAGE_KEY];
    if (value === undefined || isUiThemePreference(value)) {
      return { preference: value ?? 'system' };
    }
    return {
      error: 'Stored theme preference is invalid; system theme is being used.',
      preference: 'system',
    };
  } catch (error) {
    return { error: errorMessage(error), preference: 'system' };
  }
}

export async function setUiThemePreference(value: UiThemePreference): Promise<void> {
  if (!isUiThemePreference(value)) {
    throw new TypeError('Theme preference must be system, light, or dark.');
  }
  await runFeatureStorageMutation({ type: 'ui.theme-set', value });
}

export function subscribeToUiThemePreference(
  callback: (result: UiThemePreferenceReadResult) => void,
): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    const change = changes[UI_THEME_PREFERENCE_STORAGE_KEY];
    if (!change) return;

    if (change.newValue === undefined || isUiThemePreference(change.newValue)) {
      callback({ preference: change.newValue ?? 'system' });
      return;
    }
    callback({
      error: 'Stored theme preference is invalid; system theme is being used.',
      preference: 'system',
    });
  };

  browser.storage.onChanged.addListener(listener as never);
  return () => browser.storage.onChanged.removeListener(listener as never);
}
