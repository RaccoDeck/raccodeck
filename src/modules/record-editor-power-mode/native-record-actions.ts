export type NativeRecordActionKind = 'copy' | 'delete' | 'edit' | 'print' | 'view';

const NATIVE_RECORD_ACTION_CONTROL_SELECTOR = [
  'a',
  'button',
  'input[type="button"]',
  'input[type="submit"]',
  '[role="button"]',
  '[role="menuitem"]',
].join(', ');

function isVisibleEnabled(element: Element): element is HTMLElement {
  if (!('hidden' in element) || element.closest('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]')) return false;
  for (let current: HTMLElement | null = element as HTMLElement; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  if (element.getAttribute('aria-disabled') === 'true') return false;
  return !['BUTTON', 'INPUT'].includes(element.tagName) || !(element as HTMLButtonElement | HTMLInputElement).disabled;
}

function actionLabel(element: HTMLElement): string {
  const inputValue = element.tagName === 'INPUT' ? (element as HTMLInputElement).value : '';
  return [element.textContent, inputValue, element.getAttribute('aria-label'), element.getAttribute('title')]
    .map((value) => value?.replace(/\s+/g, ' ').trim())
    .find(Boolean) ?? '';
}

function matchesAction(kind: NativeRecordActionKind, label: string): boolean {
  if (kind === 'edit') return /^(?:edit|edit record)$/i.test(label);
  if (kind === 'copy') return /^(?:make copy|copy)(?: record)?$/i.test(label);
  if (kind === 'view') return /^(?:view|view record)$/i.test(label);
  if (kind === 'print') return /^(?:print|print record)$/i.test(label);
  return /^(?:delete|delete record)$/i.test(label);
}

export function findVisibleNativeRecordAction(
  kind: NativeRecordActionKind,
  root: ParentNode = document,
): HTMLElement | undefined {
  const controls = Array.from(root.querySelectorAll(NATIVE_RECORD_ACTION_CONTROL_SELECTOR));
  return controls.find((control) => isVisibleEnabled(control) && matchesAction(kind, actionLabel(control))) as HTMLElement | undefined;
}

export function delegateVisibleNativeRecordAction(kind: NativeRecordActionKind, control: HTMLElement): void {
  const CustomEventConstructor = control.ownerDocument.defaultView?.CustomEvent ?? CustomEvent;
  control.dispatchEvent(new CustomEventConstructor('nsp:native-record-action-intent', { bubbles: true, detail: { kind } }));
  control.click();
}
