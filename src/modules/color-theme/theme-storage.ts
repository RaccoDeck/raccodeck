import { browser } from 'wxt/browser';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import {
  COLOR_THEME_LIBRARY_STORAGE_KEY,
  createCustomColorThemeId,
  normalizeColorThemeLibrary,
  normalizeCustomColorTheme,
  type ColorThemeLibrary,
  type CustomColorTheme,
} from './theme-library-schema';

export {
  COLOR_THEME_LIBRARY_STORAGE_KEY,
  normalizeColorThemeLibrary,
  normalizeCustomColorTheme,
  type ColorThemeLibrary,
  type CustomColorTheme,
} from './theme-library-schema';

async function readColorThemeLibrary(): Promise<ColorThemeLibrary> {
  const result = await browser.storage.local.get(COLOR_THEME_LIBRARY_STORAGE_KEY as any);
  return normalizeColorThemeLibrary((result as any)?.[COLOR_THEME_LIBRARY_STORAGE_KEY]);
}

export async function getColorThemeLibrary(): Promise<ColorThemeLibrary> {
  try {
    return await readColorThemeLibrary();
  } catch {
    return { customThemes: [] };
  }
}


export async function saveCustomColorTheme(theme: CustomColorTheme): Promise<CustomColorTheme> {
  const now = new Date().toISOString();
  const sanitized = normalizeCustomColorTheme(
    {
      ...theme,
      createdAt: theme.createdAt || now,
      id: theme.id || createCustomColorThemeId(theme.name),
      updatedAt: now,
    },
    theme.id,
  );
  if (!sanitized) {
    throw new Error('Theme does not contain valid color tokens.');
  }

  await runCollectionStorageMutation({
    theme: sanitized,
    type: 'color-theme.theme-upsert',
  });
  return sanitized;
}

export async function deleteCustomColorTheme(id: string): Promise<ColorThemeLibrary> {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) return getColorThemeLibrary();
  await runCollectionStorageMutation({
    id: normalizedId,
    type: 'color-theme.theme-remove',
  });
  return readColorThemeLibrary();
}

export async function importColorThemes(json: string): Promise<ColorThemeLibrary> {
  const parsed = JSON.parse(json) as unknown;
  const incoming = normalizeColorThemeLibrary(parsed);
  await runCollectionStorageMutation({
    themes: incoming.customThemes,
    type: 'color-theme.themes-merge',
  });
  return readColorThemeLibrary();
}

export async function exportColorThemes(ids?: readonly string[]): Promise<string> {
  const library = await getColorThemeLibrary();
  const selected = ids?.length
    ? library.customThemes.filter((theme) => ids.includes(theme.id))
    : library.customThemes;
  return JSON.stringify({ customThemes: selected }, null, 2);
}
