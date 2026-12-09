export type NativeSavedSearchActionKind = 'create' | 'preview' | 'savePreview';

export function isVisibleNativeSavedSearchAction(element: Element): element is HTMLElement {
  if (!('hidden' in element)) return false;
  if (element.closest('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]')) return false;
  for (let current: HTMLElement | null = element as HTMLElement; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.hasAttribute('inert')) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.pointerEvents === 'none') return false;
  }
  return true;
}

function isEnabled(element: Element): element is HTMLElement {
  if (!isVisibleNativeSavedSearchAction(element) || element.getAttribute('aria-disabled') === 'true') return false;
  if (element.tagName === 'BUTTON' || element.tagName === 'INPUT') {
    return !(element as HTMLButtonElement | HTMLInputElement).disabled && !element.matches(':disabled');
  }
  return true;
}

function controlText(element: Element): string {
  const value = element.tagName === 'INPUT' ? (element as HTMLInputElement).value : '';
  return [element.textContent, value, element.getAttribute('aria-label'), element.getAttribute('title'), element.getAttribute('name'), element.id]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function actionLabel(element: Element): string {
  const value = element.tagName === 'INPUT' ? (element as HTMLInputElement).value : '';
  return [element.getAttribute('aria-label'), element.getAttribute('title'), value, element.textContent]
    .find((candidate) => Boolean(candidate?.trim()))
    ?.replace(/\s+/g, ' ')
    .trim() ?? '';
}
function isSavedSearchPage(urlText: string): boolean {
  try {
    const pathname = new URL(urlText, location.href).pathname;
    return /\/app\/common\/search\/(?:savedsearch|search)\w*\.nl$/i.test(pathname);
  } catch {
    return false;
  }
}

function isCreateControl(element: Element, pageUrl: string): boolean {
  const text = controlText(element);
  if (/\bsave\b/i.test(text)) return false;
  if (/\b(?:new|create)\s+(?:saved\s+)?search\b/i.test(text)) return true;
  if (!/\bnew\b/i.test(text) || element.tagName !== 'A') return false;
  try {
    return /\/app\/common\/search\/search\.nl$/i.test(new URL(element.getAttribute('href') ?? '', pageUrl).pathname);
  } catch {
    return false;
  }
}

function isSavePreviewControl(element: Element): boolean {
  return /^(?:save\s*(?:&|and)\s*(?:preview|run))$/i.test(actionLabel(element));
}

function isPreviewControl(element: Element): boolean {
  return /^(?:preview|run)(?:\s+(?:search|results))?$/i.test(actionLabel(element));
}

export function findNativeSavedSearchAction(
  kind: NativeSavedSearchActionKind,
  root: ParentNode = document,
  urlText = location.href,
): HTMLElement | undefined {
  if (!isSavedSearchPage(urlText)) return undefined;
  const controls = Array.from(root.querySelectorAll('a, button, input[type="button"], input[type="submit"]')).filter(isEnabled).filter((element) => {
    if (element.tagName !== 'A') return true;
    const target = resolveSameOriginNetSuiteHttpsUrl(element.getAttribute('href'), urlText);
    return Boolean(target && (element as HTMLAnchorElement).href === target.href
      && /^\/app\/common\/search\/(?:savedsearch|search)[a-z0-9_-]*\.nl$/i.test(target.pathname)
      && !element.hasAttribute('download'));
  });
  const matches = kind === 'create' ? (element: Element) => isCreateControl(element, urlText) : kind === 'savePreview' ? isSavePreviewControl : isPreviewControl;
  const matchingControls = controls.filter(matches) as HTMLElement[];
  return matchingControls.length === 1 ? matchingControls[0] : undefined;
}

export function delegateNativeSavedSearchAction(
  _kind: NativeSavedSearchActionKind,
  control: HTMLElement,
): void {
  clickNativeSavedSearchAction(control);
}

export function clickNativeSavedSearchAction(control: HTMLElement): void {
  control.click();
}
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
