export type VisibleTextNormalizer = (value: string | null | undefined) => string;

/** Tests visibility in the element's owning document, with optional owned UI exclusion. */
export function isVisibleElement(element: HTMLElement, excludedSelector?: string): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (
      current.hidden ||
      current.getAttribute('aria-hidden') === 'true' ||
      (excludedSelector !== undefined && current.matches(excludedSelector))
    ) return false;
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(current.getAttribute('style') ?? '')) return false;
    if (current.id || current.classList.length > 0) {
      const style = current.ownerDocument.defaultView?.getComputedStyle(current);
      if (style?.display === 'none' || style?.visibility === 'hidden') return false;
    }
  }
  return true;
}

/** Tests computed visibility through ancestors, including collapsed table rows. */
export function isComputedVisible(element: HTMLElement, excludedSelector?: string): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (
      current.hidden ||
      current.getAttribute('aria-hidden') === 'true' ||
      (excludedSelector !== undefined && current.matches(excludedSelector))
    ) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

/** Nullable variant for optional query results. */
export function isComputedVisibleElement(
  element: HTMLElement | undefined,
  excludedSelector?: string,
): boolean {
  return element !== undefined && isComputedVisible(element, excludedSelector);
}

/** Returns rendered source text after excluding executable and extension-owned nodes. */
export function getVisibleText(
  element: HTMLElement | null | undefined,
  normalize: VisibleTextNormalizer,
  excludedSelector?: string,
): string {
  if (!element) return '';
  const clone = element.cloneNode(true) as HTMLElement;
  const selector = excludedSelector
    ? `script, style, noscript, template, ${excludedSelector}`
    : 'script, style, noscript, template';
  clone.querySelectorAll(selector).forEach((node) => node.remove());
  return normalize(clone.textContent);
}

/** Reads the first visible matching element using caller-provided visibility and text policies. */
export function getFirstVisibleText(
  root: ParentNode,
  selector: string,
  isVisible: (element: HTMLElement) => boolean,
  visibleText: (element: HTMLElement | null | undefined) => string,
): string {
  const element = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(isVisible);
  return visibleText(element);
}
