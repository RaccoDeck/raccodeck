/**
 * Cross-realm DOM element type guards.
 *
 * In NetSuite environments with multiple frames (such as Next UI with `iframe#classicIframe`
 * or embedded form dialogs), elements created inside an iframe do not pass standard
 * `element instanceof HTML...Element` checks evaluated in the host window realm.
 *
 * These helpers check `nodeType`, `tagName`, the owner window's constructor, and provide
 * duck-typing fallbacks for maximum resilience across realms and mock environments.
 */

export function isHtmlElement(node: unknown): node is HTMLElement {
  if (!node || typeof node !== 'object') return false;
  const element = node as Partial<HTMLElement>;
  if (element.nodeType !== 1) return false;
  const ownerCtor = element.ownerDocument?.defaultView?.HTMLElement;
  if (ownerCtor && node instanceof ownerCtor) return true;
  if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) return true;
  return typeof element.style !== 'undefined';
}

export function isSelectElement(node: unknown): node is HTMLSelectElement {
  if (!node || typeof node !== 'object') return false;
  const element = node as Partial<HTMLSelectElement>;
  if (element.nodeType !== 1) return false;
  if (element.tagName !== 'SELECT') return false;
  const ownerCtor = element.ownerDocument?.defaultView?.HTMLSelectElement;
  if (ownerCtor && node instanceof ownerCtor) return true;
  if (typeof HTMLSelectElement !== 'undefined' && node instanceof HTMLSelectElement) return true;
  return typeof element.options !== 'undefined';
}

export function isInputElement(node: unknown): node is HTMLInputElement {
  if (!node || typeof node !== 'object') return false;
  const element = node as Partial<HTMLInputElement>;
  if (element.nodeType !== 1) return false;
  if (element.tagName !== 'INPUT') return false;
  const ownerCtor = element.ownerDocument?.defaultView?.HTMLInputElement;
  if (ownerCtor && node instanceof ownerCtor) return true;
  if (typeof HTMLInputElement !== 'undefined' && node instanceof HTMLInputElement) return true;
  return typeof element.type === 'string' && typeof element.value === 'string';
}

export function isTextAreaElement(node: unknown): node is HTMLTextAreaElement {
  if (!node || typeof node !== 'object') return false;
  const element = node as Partial<HTMLTextAreaElement>;
  if (element.nodeType !== 1) return false;
  if (element.tagName !== 'TEXTAREA') return false;
  const ownerCtor = element.ownerDocument?.defaultView?.HTMLTextAreaElement;
  if (ownerCtor && node instanceof ownerCtor) return true;
  if (typeof HTMLTextAreaElement !== 'undefined' && node instanceof HTMLTextAreaElement) return true;
  return typeof element.value === 'string';
}

export function isLabelElement(node: unknown): node is HTMLLabelElement {
  if (!node || typeof node !== 'object') return false;
  const element = node as Partial<HTMLLabelElement>;
  if (element.nodeType !== 1) return false;
  if (element.tagName !== 'LABEL') return false;
  const ownerCtor = element.ownerDocument?.defaultView?.HTMLLabelElement;
  if (ownerCtor && node instanceof ownerCtor) return true;
  if (typeof HTMLLabelElement !== 'undefined' && node instanceof HTMLLabelElement) return true;
  return typeof element.htmlFor === 'string' || 'htmlFor' in element;
}
