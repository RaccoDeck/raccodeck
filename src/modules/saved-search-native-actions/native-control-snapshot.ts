import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { findNativeSavedSearchAction, type NativeSavedSearchActionKind } from './native-saved-search-actions';
import { sha256Hex } from '../../core/security/hash';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';

// Control/form continuity only. This is not a complete MAIN-world search-draft snapshot.
export function captureNativeSavedSearchFormEvidence(form: HTMLFormElement | null): { hash: string; isCurrent: () => boolean } | undefined {
  const read = () => {
    if (form && !form.isConnected) return undefined;
    const controls = form ? Array.from(form.elements).filter((node): node is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      ['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName)
      && !/^(password|file|button|submit|reset|image)$/i.test((node as HTMLInputElement).type)
      && !/(csrf|token|session|nonce|password|credential|secret)/i.test(`${node.id} ${node.getAttribute('name')}`)) : [];
    if (controls.length > 1000) return undefined;
    const values: unknown[] = [];
    for (const node of controls) {
      if (node.tagName === 'SELECT' && (node as HTMLSelectElement).options.length > 5000) return undefined;
      values.push([node.id, node.name, node.type, node.value, node.disabled, node.getAttribute('readonly'),
        node.tagName === 'INPUT' ? (node as HTMLInputElement).checked : null,
        node.tagName === 'SELECT' ? Array.from((node as HTMLSelectElement).options).map((option) => [option.value, option.selected]) : null]);
    }
    const serialized = JSON.stringify(values);
    return serialized.length <= 1_000_000 ? { controls, hash: sha256Hex(serialized) } : undefined;
  };
  const initial = read();
  if (!initial) return undefined;
  return { hash: initial.hash, isCurrent: () => {
    const next = read();
    return Boolean(next && initial.hash === next.hash && initial.controls.length === next.controls.length
      && initial.controls.every((control, index) => control === next.controls[index]));
  } };
}

interface NativeControlElementState {
  ariaDisabled: string | null;
  ariaHidden: string | null;
  attributes: string;
  disabled: boolean;
  display: string;
  element: HTMLElement;
  hidden: boolean;
  inert: boolean;
  pointerEvents: string;
  visibility: string;
}

interface NativeSavedSearchControlSnapshot {
  ancestors: NativeControlElementState[];
  click: HTMLElement['click'];
  control: HTMLElement;
  form: HTMLFormElement | null;
  formAction: string;
  formAttributes: string;
  formMethod: string;
  formOnSubmit: GlobalEventHandlers['onsubmit'];
  formTarget: string;
  href: string;
  onClick: GlobalEventHandlers['onclick'];
  text: string;
  type: string;
  value: string;
}

function serializeElementAttributes(element: Element): string {
  return JSON.stringify(Array.from(element.attributes)
    .map((attribute) => [attribute.name, attribute.value] as const)
    .sort(([left], [right]) => left.localeCompare(right)));
}

function captureNativeControlElementState(element: HTMLElement): NativeControlElementState {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  const disableable = element as HTMLElement & { disabled?: boolean; inert?: boolean };
  return {
    ariaDisabled: element.getAttribute('aria-disabled'),
    ariaHidden: element.getAttribute('aria-hidden'),
    attributes: serializeElementAttributes(element),
    disabled: disableable.disabled === true || element.matches(':disabled'),
    display: style.display,
    element,
    hidden: element.hidden,
    inert: disableable.inert === true || element.hasAttribute('inert'),
    pointerEvents: style.pointerEvents,
    visibility: style.visibility,
  };
}

function isButtonOrInput(
  control: HTMLElement,
): control is HTMLButtonElement | HTMLInputElement {
  return control.tagName === 'BUTTON' || control.tagName === 'INPUT';
}

function associatedNativeControlForm(control: HTMLElement): HTMLFormElement | null {
  if (isButtonOrInput(control)) return control.form;
  return control.closest('form');
}

const NATIVE_SAVED_SEARCH_IDENTIFIER = /^[A-Za-z][A-Za-z0-9_:$.-]{0,127}$/;

export function isTrustedNativeSavePreviewForm(
  control: HTMLElement,
  form: HTMLFormElement | null,
  sourcePageUrl: string,
  pageDocument: Document = document,
): form is HTMLFormElement {
  if (!form || !form.isConnected || form.ownerDocument !== pageDocument || !control.isConnected) return false;
  if (!isButtonOrInput(control) || control.form !== form) return false;
  if (!['button', 'submit'].includes(control.type.toLowerCase())) return false;
  const controlId = control.id;
  const controlName = control.getAttribute('name') ?? '';
  if (
    (!controlId && !controlName) ||
    (controlId && !NATIVE_SAVED_SEARCH_IDENTIFIER.test(controlId)) ||
    (controlName && !NATIVE_SAVED_SEARCH_IDENTIFIER.test(controlName))
  ) return false;
  const formId = form.id;
  const formName = form.getAttribute('name') ?? '';
  if (!NATIVE_SAVED_SEARCH_IDENTIFIER.test(formId) || !NATIVE_SAVED_SEARCH_IDENTIFIER.test(formName)) return false;
  const forms = Array.from(pageDocument.forms);
  if (
    forms.filter((candidate) => candidate.id === formId).length !== 1 ||
    forms.filter((candidate) => candidate.getAttribute('name') === formName).length !== 1
  ) return false;
  const rawAction = form.getAttribute('action');
  if (!rawAction || form.method.toLowerCase() !== 'post' || !['', '_self'].includes(form.target.toLowerCase())) return false;
  try {
    const action = resolveSameOriginNetSuiteHttpsUrl(form.action, sourcePageUrl);
    if (!action || new URL(rawAction, sourcePageUrl).href !== action.href) return false;
    const overrideAction = control.getAttribute('formaction');
    const overrideMethod = control.getAttribute('formmethod');
    const overrideTarget = control.getAttribute('formtarget');
    if (
      !/\/app\/common\/search\/(?:savedsearch|search)[a-z0-9_-]*\.nl$/i.test(action.pathname) ||
      (overrideAction && (new URL(overrideAction, sourcePageUrl).href !== action.href || control.formAction !== action.href)) ||
      (overrideMethod && overrideMethod.toLowerCase() !== 'post') ||
      (overrideTarget && overrideTarget.toLowerCase() !== '_self')
    ) return false;
  } catch {
    return false;
  }
  return true;
}

export function captureNativeSavedSearchControl(control: HTMLElement): NativeSavedSearchControlSnapshot {
  const form = associatedNativeControlForm(control);
  const commandControl = control as HTMLElement & {
    href?: string;
    type?: string;
    value?: string;
  };
  const ancestors: NativeControlElementState[] = [];
  for (let current: HTMLElement | null = control; current; current = current.parentElement) {
    ancestors.push(captureNativeControlElementState(current));
  }
  return {
    ancestors,
    click: control.click,
    control,
    form,
    formAction: form?.action ?? '',
    formAttributes: form ? serializeElementAttributes(form) : '',
    formMethod: form?.method ?? '',
    formOnSubmit: form?.onsubmit ?? null,
    formTarget: form?.target ?? '',
    href: commandControl.href ?? '',
    onClick: control.onclick,
    text: control.textContent ?? '',
    type: commandControl.type ?? '',
    value: commandControl.value ?? '',
  };
}

function sameNativeControlElementState(
  expected: NativeControlElementState,
  actual: NativeControlElementState,
): boolean {
  return expected.element === actual.element &&
    expected.attributes === actual.attributes &&
    expected.ariaDisabled === actual.ariaDisabled &&
    expected.ariaHidden === actual.ariaHidden &&
    expected.disabled === actual.disabled &&
    expected.display === actual.display &&
    expected.hidden === actual.hidden &&
    expected.inert === actual.inert &&
    expected.pointerEvents === actual.pointerEvents &&
    expected.visibility === actual.visibility;
}

export function isNativeSavedSearchControlSnapshotCurrent(
  snapshot: NativeSavedSearchControlSnapshot,
  kind: NativeSavedSearchActionKind,
  sourcePageUrl: string,
  sourceRole: string | undefined,
  pageDocument: Document = document,
  getCurrentPageUrl: () => string = () => location.href,
): boolean {
  const livePageUrl = getCurrentPageUrl();
  if (livePageUrl !== sourcePageUrl || !snapshot.control.isConnected) return false;
  if (buildFeatureExclusionContext(livePageUrl, pageDocument).role !== sourceRole) return false;
  if (findNativeSavedSearchAction(kind, pageDocument, livePageUrl) !== snapshot.control) return false;
  const current = captureNativeSavedSearchControl(snapshot.control);
  if (kind === 'savePreview' && !isTrustedNativeSavePreviewForm(
    current.control,
    current.form,
    sourcePageUrl,
    pageDocument,
  )) return false;
  if (
    current.control !== snapshot.control ||
    current.click !== snapshot.click ||
    current.form !== snapshot.form ||
    current.formAction !== snapshot.formAction ||
    current.formAttributes !== snapshot.formAttributes ||
    current.formMethod !== snapshot.formMethod ||
    current.formOnSubmit !== snapshot.formOnSubmit ||
    current.formTarget !== snapshot.formTarget ||
    current.href !== snapshot.href ||
    current.onClick !== snapshot.onClick ||
    current.text !== snapshot.text ||
    current.type !== snapshot.type ||
    current.value !== snapshot.value ||
    current.ancestors.length !== snapshot.ancestors.length
  ) return false;
  return snapshot.ancestors.every((expected, index) =>
    sameNativeControlElementState(expected, current.ancestors[index]!),
  );
}
