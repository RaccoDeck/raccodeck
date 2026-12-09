export const UI_THEME_PREFERENCE_STORAGE_KEY = 'uiThemePreference';

export const UI_THEME_PREFERENCES = ['system', 'light', 'dark'] as const;

export type UiThemePreference = (typeof UI_THEME_PREFERENCES)[number];
export type ResolvedUiTheme = 'light' | 'dark';

export function isUiThemePreference(value: unknown): value is UiThemePreference {
  return typeof value === 'string'
    && (UI_THEME_PREFERENCES as readonly string[]).includes(value);
}
