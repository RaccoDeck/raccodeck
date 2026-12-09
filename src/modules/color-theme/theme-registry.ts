import {
  COLOR_THEME_TOKEN_KEYS,
  sanitizeThemeTokens,
  type ColorThemeSurfaceKey,
  type ColorThemeTokens,
  type CustomColorTheme,
} from './theme-library-schema';

export {
  COLOR_THEME_TOKEN_KEYS,
  createCustomColorThemeId,
  normalizeCustomColorTheme,
  normalizeCustomColorTheme as sanitizeCustomColorTheme,
  sanitizeThemeTokens,
  type ColorThemeSurfaceKey,
  type ColorThemeSurfaceMappings,
  type ColorThemeTokens,
  type CustomColorTheme,
} from './theme-library-schema';
export type ThemePaletteKey =
  | 'graphite'
  | 'graphiteLight'
  | 'redwoodGraphite'
  | 'redwoodGraphiteLight'
  | 'slateMist'
  | 'slateMistLight'
  | 'amberConsole'
  | 'amberConsoleLight'
  | 'warm'
  | 'warmLight'
  | 'highContrast'
  | 'highContrastLight';

export type BuiltInColorTheme = {
  builtIn: true;
  id: ThemePaletteKey;
  name: string;
  scheme: 'dark' | 'light';
  tokens: ColorThemeTokens;
};

export type ResolvedColorTheme = {
  builtIn: boolean;
  id: string;
  name: string;
  scheme: 'dark' | 'light';
  tokens: ColorThemeTokens;
};

export const COLOR_THEME_SURFACE_GROUPS: Array<{ key: ColorThemeSurfaceKey; label: string; tokenKeys: readonly (keyof ColorThemeTokens)[] }> = [
  { key: 'pageBackground', label: 'Page background', tokenKeys: ['bg', 'bgElevated', 'text', 'muted'] },
  { key: 'header', label: 'Header', tokenKeys: ['surface', 'surface2', 'text', 'border'] },
  { key: 'portlets', label: 'Portlets', tokenKeys: ['surface', 'surface2', 'border', 'text'] },
  { key: 'cards', label: 'Cards', tokenKeys: ['bgElevated', 'surface', 'border', 'rowHover'] },
  { key: 'menus', label: 'Menus/dropdowns', tokenKeys: ['field', 'surface2', 'rowHover', 'text'] },
  { key: 'forms', label: 'Forms', tokenKeys: ['field', 'borderStrong', 'text', 'muted'] },
  { key: 'tables', label: 'Tables', tokenKeys: ['surface', 'rowAlt', 'rowHover', 'border'] },
  { key: 'links', label: 'Links', tokenKeys: ['link', 'linkHover', 'accent'] },
  { key: 'focus', label: 'Focus', tokenKeys: ['focus', 'accentStrong'] },
  { key: 'warnings', label: 'Warnings', tokenKeys: ['warningBg', 'warningText'] },
  { key: 'errors', label: 'Errors', tokenKeys: ['dangerBg', 'dangerText'] },
  { key: 'charts', label: 'Charts', tokenKeys: ['bgElevated', 'surface', 'muted', 'accent'] },
  { key: 'icons', label: 'Icons', tokenKeys: ['text', 'muted', 'link', 'focus'] },
];

export const builtInColorThemes: readonly BuiltInColorTheme[] = [
  {
    builtIn: true,
    id: 'graphite',
    name: 'Graphite',
    scheme: 'dark',
    tokens: {
      accent: '#8fa8b0',
      accentStrong: '#c0a260',
      bg: '#101214',
      bgElevated: '#14171a',
      border: '#22282f',
      borderStrong: '#2d3540',
      dangerBg: '#3f1d22',
      dangerText: '#e7a6ae',
      field: '#12161b',
      focus: '#c0a260',
      link: '#8ea7af',
      linkHover: '#b7c7cc',
      muted: '#939da8',
      rowAlt: '#15191e',
      rowHover: '#20262d',
      surface: '#181b1f',
      surface2: '#1d2228',
      text: '#cdd3d9',
      warningBg: '#3d3218',
      warningText: '#dfc37f',
    },
  },
  {
    builtIn: true,
    id: 'graphiteLight',
    name: 'Graphite Light',
    scheme: 'light',
    tokens: {
      accent: '#60747b',
      accentStrong: '#8a6a28',
      bg: '#f6f5f2',
      bgElevated: '#ffffff',
      border: '#d7d8d6',
      borderStrong: '#aeb5b8',
      dangerBg: '#fdebed',
      dangerText: '#8d2d38',
      field: '#ffffff',
      focus: '#8a6a28',
      link: '#235f71',
      linkHover: '#174352',
      muted: '#5f6972',
      rowAlt: '#edf1f2',
      rowHover: '#e2e9eb',
      surface: '#ffffff',
      surface2: '#eef2f3',
      text: '#182026',
      warningBg: '#fff4d8',
      warningText: '#755313',
    },
  },
  {
    builtIn: true,
    id: 'redwoodGraphite',
    name: 'Redwood Graphite',
    scheme: 'dark',
    tokens: {
      accent: '#8aa6b3',
      accentStrong: '#b6985a',
      bg: '#121416',
      bgElevated: '#171a1d',
      border: '#2a3037',
      borderStrong: '#3d4650',
      dangerBg: '#432126',
      dangerText: '#e5a1a9',
      field: '#15191e',
      focus: '#b6985a',
      link: '#8fb0bc',
      linkHover: '#c2d4da',
      muted: '#9aa3ad',
      rowAlt: '#181c21',
      rowHover: '#242b32',
      surface: '#1b1f23',
      surface2: '#23282e',
      text: '#d1d5db',
      warningBg: '#3b3018',
      warningText: '#dcc17e',
    },
  },
  {
    builtIn: true,
    id: 'redwoodGraphiteLight',
    name: 'Redwood Graphite Light',
    scheme: 'light',
    tokens: {
      accent: '#5f7985',
      accentStrong: '#87652a',
      bg: '#f7f6f3',
      bgElevated: '#ffffff',
      border: '#d8d9d7',
      borderStrong: '#aeb6bb',
      dangerBg: '#fdebed',
      dangerText: '#8b2d38',
      field: '#ffffff',
      focus: '#87652a',
      link: '#256477',
      linkHover: '#163f4f',
      muted: '#606a73',
      rowAlt: '#eef2f3',
      rowHover: '#e1eaed',
      surface: '#ffffff',
      surface2: '#edf1f2',
      text: '#1a2228',
      warningBg: '#fff2d2',
      warningText: '#755111',
    },
  },
  {
    builtIn: true,
    id: 'slateMist',
    name: 'Slate Mist',
    scheme: 'dark',
    tokens: {
      accent: '#98b5c1',
      accentStrong: '#b7a16a',
      bg: '#0f1317',
      bgElevated: '#151a20',
      border: '#27313b',
      borderStrong: '#3c4a56',
      dangerBg: '#3d2027',
      dangerText: '#e4a7b2',
      field: '#121821',
      focus: '#b7a16a',
      link: '#9bb9c5',
      linkHover: '#c8dce3',
      muted: '#9aa8b4',
      rowAlt: '#171e25',
      rowHover: '#24313a',
      surface: '#182027',
      surface2: '#202933',
      text: '#d3dae1',
      warningBg: '#3c321a',
      warningText: '#dfc885',
    },
  },
  {
    builtIn: true,
    id: 'slateMistLight',
    name: 'Slate Mist Light',
    scheme: 'light',
    tokens: {
      accent: '#5e7b87',
      accentStrong: '#80662f',
      bg: '#f4f7f8',
      bgElevated: '#ffffff',
      border: '#d3dde2',
      borderStrong: '#a6b7c0',
      dangerBg: '#fdecef',
      dangerText: '#8b3040',
      field: '#ffffff',
      focus: '#80662f',
      link: '#236173',
      linkHover: '#164654',
      muted: '#5b6b75',
      rowAlt: '#edf4f6',
      rowHover: '#dfebef',
      surface: '#ffffff',
      surface2: '#ebf1f3',
      text: '#17242b',
      warningBg: '#fff4d8',
      warningText: '#735414',
    },
  },
  {
    builtIn: true,
    id: 'amberConsole',
    name: 'Amber Console',
    scheme: 'dark',
    tokens: {
      accent: '#b7aa88',
      accentStrong: '#d0a64f',
      bg: '#11100d',
      bgElevated: '#171510',
      border: '#312b21',
      borderStrong: '#554936',
      dangerBg: '#43211f',
      dangerText: '#efaaa2',
      field: '#15120d',
      focus: '#d0a64f',
      link: '#ccb98b',
      linkHover: '#ead7a7',
      muted: '#aaa090',
      rowAlt: '#1a1711',
      rowHover: '#282318',
      surface: '#1c1912',
      surface2: '#262116',
      text: '#ded8cb',
      warningBg: '#45320f',
      warningText: '#f0cd76',
    },
  },
  {
    builtIn: true,
    id: 'amberConsoleLight',
    name: 'Amber Console Light',
    scheme: 'light',
    tokens: {
      accent: '#766b53',
      accentStrong: '#9a6414',
      bg: '#faf6ed',
      bgElevated: '#ffffff',
      border: '#dfd5c5',
      borderStrong: '#b8a890',
      dangerBg: '#fdebe7',
      dangerText: '#8e2d27',
      field: '#fffdf9',
      focus: '#9a6414',
      link: '#70531e',
      linkHover: '#4f3a14',
      muted: '#6d6558',
      rowAlt: '#f4ecdf',
      rowHover: '#eadfcd',
      surface: '#fffdf9',
      surface2: '#f1e7d8',
      text: '#231d14',
      warningBg: '#fff1cc',
      warningText: '#7a510b',
    },
  },
  {
    builtIn: true,
    id: 'warm',
    name: 'Warm',
    scheme: 'dark',
    tokens: {
      accent: '#b9b0a0',
      accentStrong: '#d4b36a',
      bg: '#12110f',
      bgElevated: '#171512',
      border: '#463f35',
      borderStrong: '#665b4b',
      dangerBg: '#412020',
      dangerText: '#ffb8b8',
      field: '#15130f',
      focus: '#d4b36a',
      link: '#c6b99f',
      linkHover: '#e1d2b3',
      muted: '#b8afa3',
      rowAlt: '#1b1814',
      rowHover: '#2a251e',
      surface: '#1d1a16',
      surface2: '#26221c',
      text: '#ece7df',
      warningBg: '#403115',
      warningText: '#f5d489',
    },
  },
  {
    builtIn: true,
    id: 'warmLight',
    name: 'Warm Light',
    scheme: 'light',
    tokens: {
      accent: '#756b5f',
      accentStrong: '#8c6425',
      bg: '#f8f3eb',
      bgElevated: '#fffdf9',
      border: '#ded2c3',
      borderStrong: '#b5a594',
      dangerBg: '#fdebea',
      dangerText: '#8c2d2d',
      field: '#fffdf9',
      focus: '#8c6425',
      link: '#6b5529',
      linkHover: '#493916',
      muted: '#6c6359',
      rowAlt: '#f2e9dd',
      rowHover: '#eadccb',
      surface: '#fffdf9',
      surface2: '#f0e4d4',
      text: '#241f18',
      warningBg: '#fff1cc',
      warningText: '#755010',
    },
  },
  {
    builtIn: true,
    id: 'highContrast',
    name: 'High contrast',
    scheme: 'dark',
    tokens: {
      accent: '#a7d8e8',
      accentStrong: '#ffd86f',
      bg: '#050607',
      bgElevated: '#0b0d10',
      border: '#6f7a87',
      borderStrong: '#a0a9b4',
      dangerBg: '#4d101a',
      dangerText: '#ffd1d6',
      field: '#07090b',
      focus: '#ffd86f',
      link: '#b9e7f6',
      linkHover: '#e0f8ff',
      muted: '#c8d0d8',
      rowAlt: '#101317',
      rowHover: '#222933',
      surface: '#101317',
      surface2: '#181d23',
      text: '#f8fafc',
      warningBg: '#4a3608',
      warningText: '#ffe6a3',
    },
  },
  {
    builtIn: true,
    id: 'highContrastLight',
    name: 'High contrast Light',
    scheme: 'light',
    tokens: {
      accent: '#005f7a',
      accentStrong: '#7a4f00',
      bg: '#ffffff',
      bgElevated: '#ffffff',
      border: '#7e8792',
      borderStrong: '#4f5965',
      dangerBg: '#fff0f2',
      dangerText: '#6f0010',
      field: '#ffffff',
      focus: '#7a4f00',
      link: '#004f68',
      linkHover: '#003648',
      muted: '#454e58',
      rowAlt: '#eef3f6',
      rowHover: '#dfeaf0',
      surface: '#ffffff',
      surface2: '#edf2f5',
      text: '#050607',
      warningBg: '#fff4d2',
      warningText: '#664100',
    },
  },
];

export function getBuiltInColorTheme(id: string): BuiltInColorTheme | undefined {
  return builtInColorThemes.find((theme) => theme.id === id);
}

export function getPairedBuiltInColorThemeId(themeId: string, scheme: BuiltInColorTheme['scheme']): string {
  const direct = getBuiltInColorTheme(themeId);
  if (direct?.scheme === scheme) return direct.id;

  const pairedId = scheme === 'light'
    ? `${themeId}Light`
    : themeId.replace(/Light$/, '');
  const paired = getBuiltInColorTheme(pairedId);
  if (paired?.scheme === scheme) return paired.id;

  return scheme === 'light' ? 'graphiteLight' : 'graphite';
}

export function normalizeColorThemePalette(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : 'graphite';
}

export function resolveColorTheme(themeId: unknown, customThemes: readonly CustomColorTheme[] = []): ResolvedColorTheme {
  const normalizedId = normalizeColorThemePalette(themeId);
  const customTheme = customThemes.find((theme) => theme.id === normalizedId);
  if (customTheme) {
    const base = getBuiltInColorTheme(customTheme.baseThemeId ?? '') ?? getBuiltInColorTheme('graphite')!;
    return {
      builtIn: false,
      id: customTheme.id,
      name: customTheme.name,
      scheme: base.scheme,
      tokens: { ...base.tokens, ...sanitizeThemeTokens(customTheme.tokens) },
    };
  }

  const builtIn = getBuiltInColorTheme(normalizedId) ?? getBuiltInColorTheme('graphite')!;
  return {
    builtIn: true,
    id: builtIn.id,
    name: builtIn.name,
    scheme: builtIn.scheme,
    tokens: builtIn.tokens,
  };
}

function tokenKeyToCssName(key: keyof ColorThemeTokens): string {
  return key
    .replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`)
    .replace(/([a-z])(\d)/g, '$1-$2');
}

export function tokenBlock(tokens: ColorThemeTokens): string {
  return COLOR_THEME_TOKEN_KEYS.flatMap((key) => {
    const declaration = `      --nsp-theme-${tokenKeyToCssName(key)}: ${tokens[key]};`;
    return key === 'surface2'
      ? [declaration, `      --nsp-theme-surface2: ${tokens[key]};`]
      : [declaration];
  }).join('\n');
}

/**
 * Shared document-theme contract. NetSuite-facing rules consume these semantic
 * aliases rather than hard-coded palette values, while each palette remains a
 * single token source of truth.
 */
export function documentThemeTokenBlock(tokens: ColorThemeTokens): string {
  return `${tokenBlock(tokens)}
      --nsp-theme-page-bg: var(--nsp-theme-bg);
      --nsp-theme-page-fg: var(--nsp-theme-text);
      --nsp-theme-panel-bg: var(--nsp-theme-surface);
      --nsp-theme-panel-bg-strong: var(--nsp-theme-surface-2);
      --nsp-theme-panel-border: var(--nsp-theme-border);
      --nsp-theme-control-bg: var(--nsp-theme-field);
      --nsp-theme-control-border: var(--nsp-theme-border-strong);
      --nsp-theme-interactive: var(--nsp-theme-link);
      --nsp-theme-interactive-hover: var(--nsp-theme-link-hover);`;
}
