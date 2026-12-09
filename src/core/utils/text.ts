export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizeUpperText(value: string | null | undefined): string {
  return normalizeText(value).toUpperCase();
}

/** Normalizes whitespace and bounds the resulting text length. */
export function normalizeTextLimited(value: string | null | undefined, limit = Number.POSITIVE_INFINITY): string {
  return normalizeText(value).slice(0, limit);
}

/** Normalizes text and truncates it with an explicit display ellipsis. */
export function normalizeTextEllipsized(
  value: string | null | undefined,
  limit: number,
  ellipsis = '...',
): string {
  const text = normalizeText(value);
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - ellipsis.length))}${ellipsis}`;
}

/** Preserves visible line breaks while normalizing Windows line endings. */
export function normalizeMultilineText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\r\n/g, '\n');
}

/** Normalizes a label for case-insensitive token matching. */
export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Escapes a value for a single Markdown-table cell. */
export function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Quotes a scalar according to RFC 4180-compatible CSV conventions. */
export function escapeCsv(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Escapes a CSV scalar after neutralizing spreadsheet formula prefixes. */
export function escapeFormulaSafeCsv(value: string | number): string {
  const text = String(value);
  const safe = hasSpreadsheetFormulaPrefix(text) ? `'${text}` : text;
  return escapeCsv(safe);
}

/** Detects text that spreadsheet imports can interpret as a formula. */
export function hasSpreadsheetFormulaPrefix(value: string): boolean {
  return /^[\t\r\n ]*[=+\-@]/.test(value);
}
