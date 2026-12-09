/**
 * Gets or installs an idempotent style element in its explicit owner document.
 * CSS ownership stays with the feature; this only centralizes safe insertion.
 */
export function ensureDocumentStyle(
  ownerDocument: Document,
  id: string,
  cssText: string,
): HTMLStyleElement {
  const existing = ownerDocument.getElementById(id);
  if (existing instanceof HTMLStyleElement) return existing;

  const style = ownerDocument.createElement('style');
  style.id = id;
  style.textContent = cssText;
  (ownerDocument.head ?? ownerDocument.documentElement).append(style);
  return style;
}
