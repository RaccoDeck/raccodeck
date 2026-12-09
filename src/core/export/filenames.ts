const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeFilenamePart(value: string | number | undefined, fallback = 'export'): string {
  const normalized = String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+-\s+NetSuite(?:\s*\([^)]*\))?$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/[^a-z0-9._ -]+/gi, ' ')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .toLowerCase();

  if (!normalized || RESERVED_WINDOWS_NAMES.test(normalized)) return fallback;
  return normalized.slice(0, 80).replace(/[.-]+$/g, '') || fallback;
}

export function buildExportFilename(
  parts: ReadonlyArray<string | number | undefined>,
  extension: string,
  fallbackStem = 'netsuite-export',
): string {
  const stem = parts
    .map((part) => sanitizeFilenamePart(part, ''))
    .filter(Boolean)
    .join('-')
    .replace(/-+/g, '-')
    .slice(0, 140)
    .replace(/[.-]+$/g, '') || fallbackStem;
  const cleanExtension = extension.replace(/^\.+/, '').toLowerCase() || 'txt';
  return `${stem}.${cleanExtension}`;
}
