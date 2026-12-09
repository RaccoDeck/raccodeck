export const UI_LANGUAGE_PREFERENCE_STORAGE_KEY = 'uiLanguagePreference';

export const UI_LANGUAGE_PREFERENCES = ['auto', 'en', 'fr'] as const;

export type UiLanguagePreference = (typeof UI_LANGUAGE_PREFERENCES)[number];
export type UiLanguage = Exclude<UiLanguagePreference, 'auto'>;

export function isUiLanguagePreference(value: unknown): value is UiLanguagePreference {
  return typeof value === 'string'
    && (UI_LANGUAGE_PREFERENCES as readonly string[]).includes(value);
}
