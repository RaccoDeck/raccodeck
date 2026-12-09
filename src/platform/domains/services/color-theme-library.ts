import { isRecord } from '../../../core/utils/types';

export type ColorThemeTokens = {
  accent: string;
  accentStrong: string;
  bg: string;
  bgElevated: string;
  border: string;
  borderStrong: string;
  dangerBg: string;
  dangerText: string;
  field: string;
  focus: string;
  link: string;
  linkHover: string;
  muted: string;
  rowAlt: string;
  rowHover: string;
  surface: string;
  surface2: string;
  text: string;
  warningBg: string;
  warningText: string;
};

export const COLOR_THEME_SURFACE_KEYS = [
  'pageBackground',
  'header',
  'portlets',
  'cards',
  'menus',
  'forms',
  'tables',
  'links',
  'focus',
  'warnings',
  'errors',
  'charts',
  'icons',
] as const;

export type ColorThemeSurfaceKey = typeof COLOR_THEME_SURFACE_KEYS[number];
export type ColorThemeSurfaceMappings = Partial<Record<ColorThemeSurfaceKey, string>>;

export type CustomColorTheme = {
  baseThemeId?: string;
  createdAt: string;
  id: string;
  name: string;
  surfaceMappings?: ColorThemeSurfaceMappings;
  tokens: Partial<ColorThemeTokens>;
  updatedAt: string;
};

export type ColorThemeLibrary = {
  customThemes: CustomColorTheme[];
};

export const COLOR_THEME_LIBRARY_STORAGE_KEY = 'colorThemeLibrary';

export const COLOR_THEME_TOKEN_KEYS = [
  'accent',
  'accentStrong',
  'bg',
  'bgElevated',
  'border',
  'borderStrong',
  'dangerBg',
  'dangerText',
  'field',
  'focus',
  'link',
  'linkHover',
  'muted',
  'rowAlt',
  'rowHover',
  'surface',
  'surface2',
  'text',
  'warningBg',
  'warningText',
] as const satisfies readonly (keyof ColorThemeTokens)[];

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function sanitizeThemeTokens(tokens: unknown): Partial<ColorThemeTokens> {
  if (!isRecord(tokens)) return {};
  const sanitized: Partial<ColorThemeTokens> = {};

  for (const key of COLOR_THEME_TOKEN_KEYS) {
    if (isHexColor(tokens[key])) {
      sanitized[key] = tokens[key].toLowerCase();
    }
  }

  return sanitized;
}

export function createCustomColorThemeId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `custom-${slug || 'theme'}-${Date.now().toString(36)}`;
}

/**
 * Compatibility normalizer for persisted libraries. Metadata that was valid
 * under the historical schema is preserved instead of silently truncated.
 * New writes are bounded separately by the strict mutation contract.
 */
export function normalizeCustomColorTheme(
  theme: unknown,
  fallbackId = '',
): CustomColorTheme | null {
  if (!isRecord(theme)) return null;
  const tokens = sanitizeThemeTokens(theme.tokens);
  if (!Object.keys(tokens).length) return null;

  const now = new Date().toISOString();
  const id = typeof theme.id === 'string' && theme.id.trim()
    ? theme.id.trim()
    : fallbackId;
  const name = typeof theme.name === 'string' && theme.name.trim()
    ? theme.name.trim().slice(0, 80)
    : 'Custom theme';
  const baseThemeId = typeof theme.baseThemeId === 'string' && theme.baseThemeId.trim()
    ? theme.baseThemeId.trim()
    : 'graphite';

  return {
    baseThemeId,
    createdAt: typeof theme.createdAt === 'string' ? theme.createdAt : now,
    id: id || createCustomColorThemeId(name),
    name,
    surfaceMappings: isRecord(theme.surfaceMappings)
      ? (theme.surfaceMappings as ColorThemeSurfaceMappings)
      : undefined,
    tokens,
    updatedAt: typeof theme.updatedAt === 'string' ? theme.updatedAt : now,
  };
}

export { normalizeCustomColorTheme as sanitizeCustomColorTheme };

/**
 * Normalizes both the persisted library envelope and the array-only import
 * format without depending on extension runtime APIs or built-in palettes.
 */
export function normalizeColorThemeLibrary(value: unknown): ColorThemeLibrary {
  const rawThemes = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.customThemes)
      ? value.customThemes
      : [];
  const customThemes = rawThemes
    .map((theme, index) => normalizeCustomColorTheme(theme, `custom-theme-${index + 1}`))
    .filter((theme): theme is CustomColorTheme => Boolean(theme));

  return { customThemes };
}
