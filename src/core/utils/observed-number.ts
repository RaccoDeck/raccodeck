/** Parse a complete observed scalar without inventing values or guessing a locale. */
export function parseObservedNumber(
  raw: string | number | null | undefined,
  locale?: string,
): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const text = raw.trim();
  const language = locale?.toLowerCase().split(/[-_]/)[0];
  let normalized: string;

  if (language === 'en') {
    if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(text)) return undefined;
    normalized = text.replace(/,/g, '');
  } else if (language === 'fr') {
    if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:,\d+)?|,\d+)$/.test(text)) return undefined;
    normalized = text.replace(/[ \u00a0\u202f]/g, '').replace(',', '.');
  } else {
    // A single separator followed by three digits can be a decimal or a group.
    if (/^[+-]?\d{1,3}[.,]\d{3}$/.test(text)) return undefined;
    if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) return undefined;
    normalized = text.replace(',', '.');
  }

  const value = Number(normalized);
  return Number.isFinite(value) ? value : undefined;
}

/** Monetary display syntax only; currency adornments never establish account currency. */
export function parseObservedMoney(
  raw: string | number | null | undefined,
  locale?: string,
): number | undefined {
  if (typeof raw !== 'string') return parseObservedNumber(raw, locale);
  let scalar = raw.trim();
  if (!scalar) return undefined;
  const parenthesized = scalar.startsWith('(') && scalar.endsWith(')');
  if (parenthesized) scalar = scalar.slice(1, -1).trim();
  else if (scalar.includes('(') || scalar.includes(')')) return undefined;

  // Exactly one recognized adornment, at either end; do not strip arbitrary text.
  const prefix = /^(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|CNY|[$€£¥])\s*/i;
  const suffix = /\s*(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|CNY|[$€£¥])$/i;
  const signedPrefix = /^([+-])\s*(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|CNY|[$€£¥])\s*/i;
  if (signedPrefix.test(scalar)) scalar = scalar.replace(signedPrefix, '$1');
  else if (prefix.test(scalar)) scalar = scalar.replace(prefix, '');
  else if (suffix.test(scalar)) scalar = scalar.replace(suffix, '');
  if (parenthesized && /^[+-]/.test(scalar)) return undefined;
  const value = parseObservedNumber(scalar, locale);
  return value === undefined ? undefined : parenthesized ? -value : value;
}
