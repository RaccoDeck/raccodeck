export const GLOBAL_SHORTCUTS_MANAGER_ID = 'global-shortcuts-manager';
export const GLOBAL_SHORTCUTS_SETTING_KEY = 'shortcutsJson';
export const DEFAULT_GLOBAL_SHORTCUTS_JSON = '{\n  "shortcuts": []\n}';

const VOLATILE_PARAMS = new Set(['whence', 'ns-at', 'csrf', 'csrf_token', '_']);
const EDIT_MODE_PARAMS = new Set(['e', 'edit']);
const SAFE_NETSUITE_PATH_PREFIXES = ['/app/', '/core/', '/pages/', '/suiteapp/'];

export interface GlobalShortcutSource {
  description?: unknown;
  id?: unknown;
  keywords?: unknown;
  label?: unknown;
  url?: unknown;
}

export interface SanitizedGlobalShortcut {
  description?: string;
  id: string;
  keywords: readonly string[];
  label: string;
  url: string;
}

export interface GlobalShortcutParseResult {
  errors: readonly string[];
  shortcuts: readonly SanitizedGlobalShortcut[];
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

function slugify(value: string, fallback: string): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || fallback;
}

function readKeywords(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(cleanText).filter(Boolean).slice(0, 12);
}

function currentOrigin(currentUrl: string): string | undefined {
  try {
    return new URL(currentUrl).origin;
  } catch {
    return undefined;
  }
}

function isAllowedNetSuitePath(pathname: string): boolean {
  return SAFE_NETSUITE_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function sanitizeShortcutUrl(rawUrl: string, currentUrl: string): { error?: string; url?: string } {
  const origin = currentOrigin(currentUrl);
  if (!origin) return { error: 'Current NetSuite host is not available.' };

  let parsed: URL;
  try {
    parsed = new URL(rawUrl, origin);
  } catch {
    return { error: 'Shortcut URL is not valid.' };
  }

  if (parsed.protocol !== 'https:') return { error: 'Shortcut URL must use HTTPS.' };
  if (parsed.origin !== origin) return { error: 'Shortcut URL must stay on the current NetSuite host.' };
  if (!isAllowedNetSuitePath(parsed.pathname)) {
    return { error: 'Shortcut URL must target a safe NetSuite app, suiteapp, core, or pages path.' };
  }

  for (const [key, value] of Array.from(parsed.searchParams.entries())) {
    const normalizedKey = key.toLowerCase();
    const normalizedValue = value.toLowerCase();
    if (EDIT_MODE_PARAMS.has(normalizedKey) && (normalizedValue === 't' || normalizedValue === 'true' || normalizedValue === '1')) {
      return { error: 'Edit-mode shortcuts are not allowed.' };
    }
    if (VOLATILE_PARAMS.has(normalizedKey)) parsed.searchParams.delete(key);
  }

  parsed.hash = '';
  return { url: parsed.toString() };
}

function sanitizeShortcut(source: GlobalShortcutSource, index: number, currentUrl: string): { error?: string; shortcut?: SanitizedGlobalShortcut } {
  const label = cleanText(source.label);
  const rawUrl = cleanText(source.url);
  if (!label || !rawUrl) return { error: `Shortcut ${index + 1} must include label and url.` };

  const sanitizedUrl = sanitizeShortcutUrl(rawUrl, currentUrl);
  if (sanitizedUrl.error || !sanitizedUrl.url) return { error: `${label}: ${sanitizedUrl.error}` };

  return {
    shortcut: {
      description: cleanText(source.description) || undefined,
      id: slugify(cleanText(source.id) || label, `shortcut-${index + 1}`),
      keywords: readKeywords(source.keywords),
      label,
      url: sanitizedUrl.url,
    },
  };
}

export function parseGlobalShortcutsJson(value: unknown, currentUrl: string): GlobalShortcutParseResult {
  if (typeof value !== 'string' || !value.trim()) {
    return { errors: [], shortcuts: [] };
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { errors: ['Global shortcuts config must be a JSON object.'], shortcuts: [] };
    }

    const rawShortcuts = (parsed as Record<string, unknown>).shortcuts;
    if (!Array.isArray(rawShortcuts)) {
      return { errors: ['Global shortcuts config must include a shortcuts array.'], shortcuts: [] };
    }

    const shortcuts: SanitizedGlobalShortcut[] = [];
    const errors: string[] = [];
    rawShortcuts.forEach((rawShortcut, index) => {
      if (!rawShortcut || typeof rawShortcut !== 'object') {
        errors.push(`Shortcut ${index + 1} must be an object.`);
        return;
      }
      const result = sanitizeShortcut(rawShortcut as GlobalShortcutSource, index, currentUrl);
      if (result.shortcut) shortcuts.push(result.shortcut);
      if (result.error) errors.push(result.error);
    });

    return { errors, shortcuts };
  } catch (error) {
    return {
      errors: [error instanceof Error ? error.message : 'Unable to parse global shortcuts JSON.'],
      shortcuts: [],
    };
  }
}
