import { describe, expect, it } from 'vitest';
import {
  COLOR_THEME_LIBRARY_STORAGE_KEY,
  normalizeColorThemeLibrary,
} from '../src/modules/color-theme/theme-library-schema';

describe('Color Theme library schema', () => {
  it('normalizes both array imports and the persisted envelope', () => {
    const rawTheme = {
      createdAt: '2026-07-01T00:00:00.000Z',
      id: 'custom-array',
      name: 'Array theme',
      surfaceMappings: { cards: 'surface', menus: 'surface2' },
      tokens: { bg: '#AABBCC', text: '#112233', invalid: 'red' },
      updatedAt: '2026-07-02T00:00:00.000Z',
    };

    expect(COLOR_THEME_LIBRARY_STORAGE_KEY).toBe('colorThemeLibrary');
    expect(normalizeColorThemeLibrary([rawTheme])).toEqual(
      normalizeColorThemeLibrary({ customThemes: [rawTheme] }),
    );
    expect(normalizeColorThemeLibrary([rawTheme]).customThemes[0]).toMatchObject({
      createdAt: rawTheme.createdAt,
      id: rawTheme.id,
      surfaceMappings: rawTheme.surfaceMappings,
      tokens: { bg: '#aabbcc', text: '#112233' },
      updatedAt: rawTheme.updatedAt,
    });
  });

  it('keeps themes with missing identifiers and timestamps while rejecting invalid tokens', () => {
    const library = normalizeColorThemeLibrary({
      customThemes: [
        {
          name: 'Generated metadata',
          surfaceMappings: { forms: 'field' },
          tokens: { field: '#ABCDEF' },
        },
        { name: 'Invalid', tokens: { field: 'white' } },
      ],
    });

    expect(library.customThemes).toHaveLength(1);
    expect(library.customThemes[0]).toMatchObject({
      id: 'custom-theme-1',
      name: 'Generated metadata',
      surfaceMappings: { forms: 'field' },
      tokens: { field: '#abcdef' },
    });
    expect(Date.parse(library.customThemes[0].createdAt)).not.toBeNaN();
    expect(Date.parse(library.customThemes[0].updatedAt)).not.toBeNaN();
  });

  it('preserves legacy metadata without truncating identifiers or mappings', () => {
    const legacyId = `custom-${'x'.repeat(200)}`;
    const legacyBaseThemeId = `graphite-${'x'.repeat(200)}`;
    const legacyCreatedAt = `2026-${'x'.repeat(200)}`;
    const theme = normalizeColorThemeLibrary({
      customThemes: [{
        baseThemeId: legacyBaseThemeId,
        createdAt: legacyCreatedAt,
        id: legacyId,
        name: 'Legacy metadata',
        surfaceMappings: {
          cards: 'surface',
          unknownSurface: 'legacy-token',
        },
        tokens: { bg: '#123456' },
        updatedAt: legacyCreatedAt,
      }],
    }).customThemes[0];

    expect(theme.id).toBe(legacyId);
    expect(theme.baseThemeId).toBe(legacyBaseThemeId);
    expect(theme.createdAt).toBe(legacyCreatedAt);
    expect(theme.updatedAt).toBe(legacyCreatedAt);
    expect(theme.surfaceMappings).toEqual({
      cards: 'surface',
      unknownSurface: 'legacy-token',
    });
  });
});
