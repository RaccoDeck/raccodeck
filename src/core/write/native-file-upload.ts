import { isNetSuiteHostname } from '../netsuite/hosts';
import { sha256Hex } from '../security/hash';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  HIGH_RISK_AUDIT_NOT_APPLICABLE,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
} from '../storage/write-power-mode';
import {
  hashOpaqueFileAuditTarget,
  sanitizeFileAuditUrl,
} from './file-write-audit';

export interface NativeFileUploadTarget {
  actionUrl: string;
  fileId: string;
  fileInput: HTMLInputElement;
  fileName: string;
  mode: 'create' | 'replace';
  saveControl: HTMLElement;
}

export interface NativeUploadProgress {
  current?: number;
  label: string;
  maximum?: number;
}

export interface NativeSelectedFile {
  name: string;
  size: number;
  type: string;
}

export interface NativeUploadAuditContext {
  actionId: string;
  getCurrentRole?: () => string | undefined;
  allowedExtensions?: readonly string[];
  expectedFileInput?: HTMLInputElement;
  getCurrentPageUrl?: () => string;
  featureId: string;
  maximumBytes?: number;
  minimumBytes?: number;
  role?: string;
  signal?: AbortSignal;
}

export interface NativeUploadAssistantLabels {
  auditPending?: string;
  cancel: string;
  cancelled: string;
  delegate: string;
  delegating: string;
  dropMultiple: string;
  dropPrompt: string;
  dropSelected: (file: NativeSelectedFile) => string;
  dropUnavailable: string;
  fileSelected: (file: NativeSelectedFile) => string;
  noFileSelected: string;
  progress: (progress: NativeUploadProgress) => string;
  recordFailed: string;
  retry: string;
  selectionChanged: string;
  selectionRejected?: (reason: string) => string;
  targetChanged: string;
  summary: string;
  title: string;
  visibleCollision: (fileName: string) => string;
}

function isHtmlElement(element: unknown): element is HTMLElement {
  return Boolean(
    element
    && typeof element === 'object'
    && (element as Node).nodeType === 1
    && typeof (element as Element).tagName === 'string'
    && 'style' in element,
  );
}

function hasHtmlTag<K extends keyof HTMLElementTagNameMap>(
  element: unknown,
  tagName: K,
): element is HTMLElementTagNameMap[K] {
  return isHtmlElement(element) && element.tagName.toLocaleLowerCase() === tagName;
}

function ownerComputedStyle(element: Element): CSSStyleDeclaration {
  return element.ownerDocument.defaultView?.getComputedStyle(element) ?? getComputedStyle(element);
}

function isVisible(element: Element): element is HTMLElement {
  if (!isHtmlElement(element)) return false;
  if (element.closest('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]')) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.hasAttribute('inert') || current.getAttribute('aria-hidden') === 'true') return false;
    const style = ownerComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
  }
  return true;
}

function isEnabled(element: Element): element is HTMLElement {
  if (!isVisible(element) || element.getAttribute('aria-disabled') === 'true') return false;
  if (hasHtmlTag(element, 'button') || hasHtmlTag(element, 'input')) return !element.disabled;
  return true;
}

function controlText(element: Element): string {
  const value = hasHtmlTag(element, 'input') ? element.value : '';
  return [element.textContent, value, element.getAttribute('aria-label'), element.getAttribute('title'), element.getAttribute('name'), element.id]
    .filter(Boolean)
    .join(' ');
}

export interface NativeUploadAncestorState {
  ariaDisabled: string | null;
  ariaHidden: string | null;
  display: string;
  element: HTMLElement;
  hidden: boolean;
  disabled: boolean;
  inert: boolean;
  pointerEvents: string;
  visibility: string;
}

export interface NativeUploadFunctionalSnapshot {
  actionUrl: string;
  baseElements: readonly NativeUploadBaseState[];
  fileInput: HTMLInputElement;
  fileInputAttributes: readonly (string | null)[];
  fileInputChain: readonly NativeUploadAncestorState[];
  fileInputOnChange: HTMLInputElement['onchange'];
  fileInputOnInput: HTMLInputElement['oninput'];
  form: HTMLFormElement;
  formAttributes: readonly (string | null)[];
  formControls: readonly NativeUploadFormControlState[];
  saveControl: HTMLElement;
  formOnSubmit: HTMLFormElement['onsubmit'];
  saveControlAttributes: readonly (string | null)[];
  saveControlChain: readonly NativeUploadAncestorState[];
  saveControlOnClick: HTMLElement['onclick'];
  saveControlClick: HTMLElement['click'];
}

export interface NativeUploadBaseState {
  element: HTMLBaseElement;
  href: string | null;
  target: string | null;
}

export interface NativeUploadFormControlState {
  checked: boolean | undefined;
  dirname: string | null;
  disabled: boolean;
  effectivelyDisabled: boolean;
  element: HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  fileCount: number | undefined;
  formAttribute: string | null;
  formOwner: HTMLFormElement | null;
  name: string;
  selectedIndex: number | undefined;
  selectedOptions: readonly NativeUploadSelectedOptionState[];
  type: string;
  values: readonly string[];
}

export interface NativeUploadSelectedOptionState {
  disabled: boolean;
  element: HTMLOptionElement;
  parentDisabled: boolean;
  value: string;
}

const MAX_NATIVE_UPLOAD_FORM_CONTROLS = 200;
const MAX_NATIVE_UPLOAD_CONTROL_VALUE_LENGTH = 4_096;

const FILE_INPUT_FUNCTIONAL_ATTRIBUTES = [
  'accept',
  'aria-disabled',
  'disabled',
  'form',
  'hidden',
  'inert',
  'multiple',
  'name',
  'onchange',
  'oninput',
  'required',
  'type',
] as const;

const FORM_FUNCTIONAL_ATTRIBUTES = [
  'action',
  'enctype',
  'method',
  'novalidate',
  'onsubmit',
  'target',
] as const;

const SAVE_CONTROL_FUNCTIONAL_ATTRIBUTES = [
  'aria-disabled',
  'command',
  'commandfor',
  'data-command',
  'disabled',
  'formaction',
  'formenctype',
  'formnovalidate',
  'formmethod',
  'formtarget',
  'hidden',
  'href',
  'inert',
  'name',
  'onclick',
  'oncommand',
  'type',
  'value',
] as const;

function captureAttributeValues(
  element: Element,
  names: readonly string[],
): readonly (string | null)[] {
  return names.map((name) => element.getAttribute(name));
}

function captureNativeUploadAncestorChain(element: HTMLElement): readonly NativeUploadAncestorState[] {
  const chain: NativeUploadAncestorState[] = [];
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const style = ownerComputedStyle(current);
    chain.push({
      ariaDisabled: current.getAttribute('aria-disabled'),
      ariaHidden: current.getAttribute('aria-hidden'),
      display: style.display,
      element: current,
      hidden: current.hidden,
      disabled: 'disabled' in current && Boolean((current as HTMLInputElement).disabled),
      inert: current.hasAttribute('inert'),
      pointerEvents: style.pointerEvents,
      visibility: style.visibility,
    });
  }
  return chain;
}

function captureNativeUploadBaseElements(ownerDocument: Document): readonly NativeUploadBaseState[] | undefined {
  const elements = Array.from(ownerDocument.querySelectorAll<HTMLBaseElement>('base'));
  if (elements.length > 10) return undefined;
  return elements.map((element) => ({
    element,
    href: element.getAttribute('href'),
    target: element.getAttribute('target'),
  }));
}

function sameNativeUploadBaseElements(
  left: readonly NativeUploadBaseState[],
  right: readonly NativeUploadBaseState[],
): boolean {
  return left.length === right.length && left.every((state, index) => {
    const current = right[index];
    return state.element === current.element
      && state.href === current.href
      && state.target === current.target;
  });
}

function sameAttributeValues(
  left: readonly (string | null)[],
  right: readonly (string | null)[],
): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameNativeUploadAncestorChain(
  left: readonly NativeUploadAncestorState[],
  right: readonly NativeUploadAncestorState[],
): boolean {
  return left.length === right.length && left.every((state, index) => {
    const current = right[index];
    return state.element === current.element
      && state.hidden === current.hidden
      && state.disabled === current.disabled
      && state.inert === current.inert
      && state.ariaHidden === current.ariaHidden
      && state.ariaDisabled === current.ariaDisabled
      && state.display === current.display
      && state.visibility === current.visibility
      && state.pointerEvents === current.pointerEvents;
  });
}

function captureNativeUploadFormControls(
  form: HTMLFormElement,
  fileInput: HTMLInputElement,
): readonly NativeUploadFormControlState[] | undefined {
  const controls = Array.from(form.elements).filter((control): control is
    HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    hasHtmlTag(control, 'button')
      || hasHtmlTag(control, 'input')
      || hasHtmlTag(control, 'select')
      || hasHtmlTag(control, 'textarea'),
  );
  if (controls.length > MAX_NATIVE_UPLOAD_FORM_CONTROLS) return undefined;
  const states: NativeUploadFormControlState[] = [];
  for (const control of controls) {
    if (control === fileInput) continue;
    const values = hasHtmlTag(control, 'select') && control.multiple
      ? Array.from(control.selectedOptions, (option) => option.value)
      : [control.value];
    if (values.some((value) => value.length > MAX_NATIVE_UPLOAD_CONTROL_VALUE_LENGTH)) return undefined;
    const fileCount = hasHtmlTag(control, 'input') && control.type === 'file'
      ? (control.files?.length ?? 0)
      : undefined;
    if (fileCount && fileCount > 0) return undefined;
    states.push({
      checked: hasHtmlTag(control, 'input')
        && (control.type === 'checkbox' || control.type === 'radio')
        ? control.checked
        : undefined,
      dirname: control.getAttribute('dirname'),
      disabled: control.disabled,
      effectivelyDisabled: isNativeUploadControlEffectivelyDisabled(control),
      element: control,
      fileCount,
      formAttribute: control.getAttribute('form'),
      formOwner: control.form,
      name: control.name,
      selectedIndex: hasHtmlTag(control, 'select') ? control.selectedIndex : undefined,
      selectedOptions: hasHtmlTag(control, 'select')
        ? Array.from(control.selectedOptions, (option) => ({
            disabled: option.disabled,
            element: option,
            parentDisabled: option.parentElement?.tagName.toLocaleLowerCase() === 'optgroup'
              && (option.parentElement as HTMLOptGroupElement).disabled,
            value: option.value,
          }))
        : [],
      type: hasHtmlTag(control, 'input') || hasHtmlTag(control, 'button')
        ? control.type
        : control.tagName.toLocaleLowerCase(),
      values,
    });
  }
  return states;
}

function isNativeUploadControlEffectivelyDisabled(
  control: HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
): boolean {
  if (control.disabled) return true;
  for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.tagName.toLocaleLowerCase() !== 'fieldset' || !(ancestor as HTMLFieldSetElement).disabled) continue;
    const firstLegend = Array.from(ancestor.children)
      .find((child) => child.tagName.toLocaleLowerCase() === 'legend');
    if (!firstLegend?.contains(control)) return true;
  }
  return false;
}

function sameNativeUploadFormControls(
  left: readonly NativeUploadFormControlState[],
  right: readonly NativeUploadFormControlState[],
): boolean {
  return left.length === right.length && left.every((state, index) => {
    const current = right[index];
    return state.element === current.element
      && state.name === current.name
      && state.type === current.type
      && state.values.length === current.values.length
      && state.values.every((value, valueIndex) => value === current.values[valueIndex])
      && state.checked === current.checked
      && state.dirname === current.dirname
      && state.disabled === current.disabled
      && state.effectivelyDisabled === current.effectivelyDisabled
      && state.fileCount === current.fileCount
      && state.formAttribute === current.formAttribute
      && state.formOwner === current.formOwner
      && state.selectedIndex === current.selectedIndex
      && state.selectedOptions.length === current.selectedOptions.length
      && state.selectedOptions.every((option, optionIndex) => {
        const currentOption = current.selectedOptions[optionIndex];
        return option.element === currentOption.element
          && option.value === currentOption.value
          && option.disabled === currentOption.disabled
          && option.parentDisabled === currentOption.parentDisabled;
      });
  });
}

export function getSuccessfulNativeUploadTargetValues(
  form: HTMLFormElement,
  names: readonly string[],
): string[] | undefined {
  const allowed = new Set(names);
  const foldedAllowed = new Set(names.map((name) => name.toLocaleLowerCase()));
  const values: string[] = [];
  let matchedControls = 0;
  for (const control of Array.from(form.elements)) {
    if (!(
      hasHtmlTag(control, 'button')
      || hasHtmlTag(control, 'input')
      || hasHtmlTag(control, 'select')
      || hasHtmlTag(control, 'textarea')
    )) continue;
    if (control.form !== form) return undefined;
    if (isNativeUploadControlEffectivelyDisabled(control)) continue;
    const dirname = control.getAttribute('dirname');
    if (dirname && foldedAllowed.has(dirname.toLocaleLowerCase())) return undefined;
    const controlName = typeof control.name === 'string'
      ? control.name
      : '';
    if (!foldedAllowed.has(controlName.toLocaleLowerCase())) continue;
    if (!allowed.has(controlName)) return undefined;
    if (!(hasHtmlTag(control, 'input') || hasHtmlTag(control, 'select'))) return undefined;
    matchedControls += 1;
    if (matchedControls > 10) return undefined;

    let controlValues: string[];
    if (hasHtmlTag(control, 'select')) {
      controlValues = Array.from(control.selectedOptions)
        .filter((option) =>
          !option.disabled
          && !(
            option.parentElement?.tagName.toLocaleLowerCase() === 'optgroup'
            && (option.parentElement as HTMLOptGroupElement).disabled
          ),
        )
        .map((option) => option.value);
      if (controlValues.length === 0) continue;
    } else {
      const type = control.type.toLocaleLowerCase();
      if ((type === 'checkbox' || type === 'radio') && !control.checked) continue;
      if (['button', 'file', 'image', 'reset', 'submit'].includes(type)) return undefined;
      controlValues = [control.value];
    }

    for (const value of controlValues) {
      const normalized = value.trim();
      if (!normalized || normalized.length > MAX_NATIVE_UPLOAD_CONTROL_VALUE_LENGTH) return undefined;
      values.push(normalized);
      if (values.length > 10) return undefined;
    }
  }
  return values;
}

function hasConsistentNativeUploadTarget(
  form: HTMLFormElement,
  pageUrl: URL,
  actionUrl: URL,
): boolean {
  if (
    pageUrl.searchParams.getAll('id').length > 1
    || pageUrl.searchParams.getAll('folder').length > 1
    || actionUrl.searchParams.getAll('id').length > 1
    || actionUrl.searchParams.getAll('folder').length > 1
  ) return false;
  const pageFileId = pageUrl.searchParams.get('id');
  const actionFileId = actionUrl.searchParams.get('id');
  const formFileIds = getSuccessfulNativeUploadTargetValues(form, ['id', 'fileid']);
  if (!formFileIds) return false;
  const fileIds = [actionFileId, ...formFileIds].filter(Boolean) as string[];
  if (pageFileId !== null && (fileIds.length === 0 || fileIds.some((value) => value !== pageFileId))) return false;
  if (pageFileId === null && fileIds.length > 0) return false;

  const pagePath = pageUrl.pathname.toLocaleLowerCase();
  const expectedFolder = pageUrl.searchParams.get('folder')
    ?? (pagePath === '/app/common/media/mediaitemfolders.nl' ? '0' : undefined);
  const actionFolder = actionUrl.searchParams.get('folder');
  const formFolderIds = getSuccessfulNativeUploadTargetValues(form, ['folder', 'folderid']);
  if (!formFolderIds) return false;
  const folderIds = [actionFolder, ...formFolderIds].filter(Boolean) as string[];
  if (pageFileId === null && expectedFolder === undefined && folderIds.length === 0) return false;
  return expectedFolder === undefined
    ? folderIds.length > 0
      && folderIds.every((value) => /^-?\d+$/.test(value) && value === folderIds[0])
    : /^-?\d+$/.test(expectedFolder)
      && folderIds.length > 0
      && folderIds.every((value) => value === expectedFolder);
}

function effectiveNativeUploadFolderId(
  form: HTMLFormElement,
  pageUrl: URL,
  actionUrl: URL,
): string | undefined {
  if (!hasConsistentNativeUploadTarget(form, pageUrl, actionUrl)) return undefined;
  const pagePath = pageUrl.pathname.toLocaleLowerCase();
  const expectedFolder = pageUrl.searchParams.get('folder')
    ?? (pagePath === '/app/common/media/mediaitemfolders.nl' ? '0' : undefined);
  const actionFolder = actionUrl.searchParams.get('folder');
  const formFolderIds = getSuccessfulNativeUploadTargetValues(form, ['folder', 'folderid']);
  return expectedFolder
    ?? actionFolder
    ?? formFolderIds?.[0];
}

type NativeUploadSaveControl = HTMLButtonElement | HTMLInputElement;

function isNativeUploadSubmitter(control: unknown): control is NativeUploadSaveControl {
  return hasHtmlTag(control, 'button')
    ? control.type === 'submit'
    : hasHtmlTag(control, 'input') && (control.type === 'submit' || control.type === 'image');
}

interface NativeUploadSubmitSemantics {
  actionUrl: URL;
  enctype: string;
  method: string;
  target: string;
}

function sameNativeUploadSubmitSemantics(
  left: NativeUploadSubmitSemantics,
  right: NativeUploadSubmitSemantics,
): boolean {
  return left.actionUrl.href === right.actionUrl.href
    && left.enctype === right.enctype
    && left.method === right.method
    && left.target === right.target;
}

function nativeUploadSaveControlRank(control: NativeUploadSaveControl): number | undefined {
  const id = control.id.toLocaleLowerCase();
  const name = control.name.toLocaleLowerCase();
  if (
    id === 'submitter'
    || name === 'submitter'
    || id === 'btn_multibutton_submitter'
  ) return 0;
  if (
    id === 'secondarysubmitter'
    || name === 'secondarysubmitter'
    || id === 'btn_secondarymultibutton_submitter'
  ) return 1;
  return undefined;
}

function isSafeNativeUploadBrowsingTarget(target: string, ownerDocument: Document): boolean {
  if (target !== target.trim()) return false;
  const normalized = target;
  if (!normalized || normalized.toLocaleLowerCase() === '_self') return true;
  if (normalized.startsWith('_')) return false;
  return Array.from(ownerDocument.querySelectorAll<HTMLIFrameElement>('iframe'))
    .some((frame) => frame.isConnected && frame.name === normalized);
}

function nativeUploadSubmitSemantics(
  form: HTMLFormElement,
  saveControl: HTMLElement,
  pageUrl: URL,
): NativeUploadSubmitSemantics | undefined {
  if (
    !isNativeUploadSubmitter(saveControl)
    || saveControl.form !== form
  ) return undefined;
  try {
    const actionOverride = saveControl.getAttribute('formaction');
    const formAction = form.getAttribute('action');
    const methodOverride = saveControl.getAttribute('formmethod');
    const formMethod = form.getAttribute('method');
    const enctypeOverride = saveControl.getAttribute('formenctype');
    const formEnctype = form.getAttribute('enctype');
    const submitterTarget = saveControl.getAttribute('formtarget');
    const formTarget = form.getAttribute('target');
    const baseTarget = form.ownerDocument.querySelector<HTMLBaseElement>('base[target]')?.getAttribute('target');
    const rawAttributes = [
      actionOverride,
      formAction,
      methodOverride,
      formMethod,
      enctypeOverride,
      formEnctype,
      submitterTarget,
      formTarget,
      baseTarget,
    ].filter((value): value is string => value !== null && value !== undefined);
    if (rawAttributes.some((value) => value !== value.trim())) return undefined;
    const rawAction = actionOverride !== null ? actionOverride : formAction;
    const actionUrl = new URL(
      rawAction?.trim() || pageUrl.href,
      form.ownerDocument.baseURI || pageUrl.href,
    );
    const method = (
      methodOverride !== null ? saveControl.formMethod : form.method
    ).toLocaleLowerCase();
    const enctype = (
      enctypeOverride !== null ? saveControl.formEnctype : form.enctype
    ).toLocaleLowerCase();
    const target = (submitterTarget !== null
      ? submitterTarget
      : formTarget !== null
        ? formTarget
        : baseTarget ?? '');
    if (
      actionUrl.protocol !== 'https:'
      || Boolean(actionUrl.username || actionUrl.password || actionUrl.port)
      || !isNetSuiteHostname(actionUrl.hostname)
      || actionUrl.origin !== pageUrl.origin
      || actionUrl.pathname.toLocaleLowerCase() !== '/app/common/media/mediaitem.nl'
      || method !== 'post'
      || enctype !== 'multipart/form-data'
      || !isSafeNativeUploadBrowsingTarget(target, form.ownerDocument)
    ) return undefined;
    return { actionUrl, enctype, method, target };
  } catch {
    return undefined;
  }
}

export function captureNativeUploadFunctionalSnapshot(
  target: NativeFileUploadTarget,
  urlText: string,
): NativeUploadFunctionalSnapshot | undefined {
  try {
    const pageUrl = new URL(urlText, location.href);
    const form = target.fileInput.form ?? target.fileInput.closest('form');
    const submitSemantics = hasHtmlTag(form, 'form')
      ? nativeUploadSubmitSemantics(form, target.saveControl, pageUrl)
      : undefined;
    const actionUrl = submitSemantics?.actionUrl;
    const declaredActionUrl = actionUrl
      ? new URL(target.actionUrl, hasHtmlTag(form, 'form') ? form.ownerDocument.baseURI : pageUrl.href).href
      : undefined;
    const formControls = hasHtmlTag(form, 'form')
      ? captureNativeUploadFormControls(form, target.fileInput)
      : undefined;
    const baseElements = hasHtmlTag(form, 'form')
      ? captureNativeUploadBaseElements(form.ownerDocument)
      : undefined;
    if (
      !hasHtmlTag(form, 'form')
      || !target.fileInput.isConnected
      || !target.saveControl.isConnected
      || !form.isConnected
      || hasHtmlTag(target.saveControl, 'button') && target.saveControl.form !== form
      || hasHtmlTag(target.saveControl, 'input') && target.saveControl.form !== form
      || target.fileInput.type !== 'file'
      || !isEnabled(target.fileInput)
      || !isEnabled(target.saveControl)
      || pageUrl.protocol !== 'https:'
      || !actionUrl
      || declaredActionUrl !== actionUrl.href
      || actionUrl.protocol !== 'https:'
      || !isNativeFileCabinetPageUrl(pageUrl.href)
      || !isNetSuiteHostname(pageUrl.hostname)
      || !isNetSuiteHostname(actionUrl.hostname)
      || actionUrl.origin !== pageUrl.origin
      || actionUrl.pathname.toLocaleLowerCase() !== '/app/common/media/mediaitem.nl'
      || !formControls
      || !baseElements
      || !hasConsistentNativeUploadTarget(form, pageUrl, actionUrl)
    ) {
      return undefined;
    }
    return {
      actionUrl: actionUrl.href,
      baseElements,
      fileInput: target.fileInput,
      fileInputAttributes: captureAttributeValues(target.fileInput, FILE_INPUT_FUNCTIONAL_ATTRIBUTES),
      fileInputChain: captureNativeUploadAncestorChain(target.fileInput),
      fileInputOnChange: target.fileInput.onchange,
      fileInputOnInput: target.fileInput.oninput,
      form,
      formAttributes: captureAttributeValues(form, FORM_FUNCTIONAL_ATTRIBUTES),
      formControls,
      saveControl: target.saveControl,
      formOnSubmit: form.onsubmit,
      saveControlAttributes: captureAttributeValues(target.saveControl, SAVE_CONTROL_FUNCTIONAL_ATTRIBUTES),
      saveControlChain: captureNativeUploadAncestorChain(target.saveControl),
      saveControlOnClick: target.saveControl.onclick,
      saveControlClick: target.saveControl.click,
    };
  } catch {
    return undefined;
  }
}

export function isSameNativeUploadFunctionalSnapshot(
  expected: NativeUploadFunctionalSnapshot,
  target: NativeFileUploadTarget,
  urlText: string,
): boolean {
  const current = captureNativeUploadFunctionalSnapshot(target, urlText);
  return Boolean(
    current
    && current.actionUrl === expected.actionUrl
    && sameNativeUploadBaseElements(current.baseElements, expected.baseElements)
    && current.fileInput === expected.fileInput
    && current.form === expected.form
    && current.saveControl === expected.saveControl
    && sameAttributeValues(current.fileInputAttributes, expected.fileInputAttributes)
    && current.fileInputOnChange === expected.fileInputOnChange
    && current.fileInputOnInput === expected.fileInputOnInput
    && sameAttributeValues(current.formAttributes, expected.formAttributes)
    && sameNativeUploadFormControls(current.formControls, expected.formControls)
    && sameAttributeValues(current.saveControlAttributes, expected.saveControlAttributes)
    && current.formOnSubmit === expected.formOnSubmit
    && sameNativeUploadAncestorChain(current.fileInputChain, expected.fileInputChain)
    && current.saveControlOnClick === expected.saveControlOnClick
    && current.saveControlClick === expected.saveControlClick
    && sameNativeUploadAncestorChain(current.saveControlChain, expected.saveControlChain)
  );
}

function currentFileId(urlText: string): string {
  try {
    const url = new URL(urlText, location.href);
    const fileId = /\/app\/common\/media\/mediaitem\.nl$/i.test(url.pathname) ? (url.searchParams.get('id') || '') : '';
    return /^[1-9]\d*$/.test(fileId) ? fileId : '';
  } catch {
    return '';
  }
}

const FILE_CABINET_PAGE_PATHS = new Set([
  '/app/common/media/mediaitem.nl',
  '/app/common/media/mediaitemfolders.nl',
]);

export function isNativeFileCabinetPageUrl(urlText: string): boolean {
  try {
    const url = new URL(urlText, location.href);
    const fileId = url.searchParams.get('id');
    if (
      url.username
      || url.password
      || url.port
      || url.searchParams.getAll('id').length > 1
      || url.searchParams.getAll('folder').length > 1
      || (
        url.pathname.toLocaleLowerCase() === '/app/common/media/mediaitem.nl'
        && fileId !== null
        && !/^[1-9]\d*$/.test(fileId)
      )
    ) return false;
    return (
      url.protocol === 'https:'
      && isNetSuiteHostname(url.hostname)
      && FILE_CABINET_PAGE_PATHS.has(url.pathname.toLocaleLowerCase())
    );
  } catch {
    return false;
  }
}
function isNativeUploadSaveControl(element: Element): boolean {
  const inputValue = hasHtmlTag(element, 'input') ? element.value : '';
  const label = [element.textContent, inputValue, element.getAttribute('aria-label'), element.getAttribute('title')]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /^(?:save|submit|add(?: file)?|upload(?: file)?|save & new)$/i.test(label);
}

function visibleFileName(root: ParentNode): string {
  const candidates = hasHtmlTag(root, 'form')
    ? Array.from(root.elements).filter((element): element is HTMLInputElement | HTMLTextAreaElement =>
      hasHtmlTag(element, 'input') || hasHtmlTag(element, 'textarea'),
    )
    : Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type="hidden"]), textarea'));
  const field = candidates
    .find((element) => isVisible(element) && /\b(file\s*name|filename|name)\b/i.test(controlText(element)));
  return hasHtmlTag(field, 'input') || hasHtmlTag(field, 'textarea') ? field.value.trim() : '';
}

export function findNativeFileUploadTarget(
  root: ParentNode = document,
  urlText = location.href,
  expectedFileInput?: HTMLInputElement,
): NativeFileUploadTarget | undefined {
  if (!isNativeFileCabinetPageUrl(urlText)) return undefined;
  let pageUrl: URL;
  try {
    pageUrl = new URL(urlText, location.href);
  } catch {
    return undefined;
  }
  const candidates: NativeFileUploadTarget[] = [];
  const fileInputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((input) => isEnabled(input) && (!expectedFileInput || input === expectedFileInput));
  for (const fileInput of fileInputs) {
    const controlsRoot = fileInput.form;
    if (!hasHtmlTag(controlsRoot, 'form')) continue;
    const saveControls = Array.from(controlsRoot.elements)
      .filter((element): element is NativeUploadSaveControl =>
        isNativeUploadSubmitter(element)
          && element.form === controlsRoot
          && isEnabled(element)
          && isNativeUploadSaveControl(element),
      );
    if (!saveControls.length) continue;
    const fileId = currentFileId(urlText);
    const eligibleControls = saveControls
      .map((saveControl) => ({
        saveControl,
        submitSemantics: nativeUploadSubmitSemantics(controlsRoot, saveControl, pageUrl),
      }))
      .filter((candidate): candidate is {
        saveControl: NativeUploadSaveControl;
        submitSemantics: NativeUploadSubmitSemantics;
      } => Boolean(
        candidate.submitSemantics
        && hasConsistentNativeUploadTarget(controlsRoot, pageUrl, candidate.submitSemantics.actionUrl),
      ));
    if (!eligibleControls.length) continue;

    let selected = eligibleControls[0];
    if (eligibleControls.length > 1) {
      const ranked = eligibleControls.map((candidate) => ({
        ...candidate,
        rank: nativeUploadSaveControlRank(candidate.saveControl),
      }));
      if (
        ranked.some((candidate) => candidate.rank === undefined)
        || ranked.some((candidate) => !sameNativeUploadSubmitSemantics(
          candidate.submitSemantics,
          ranked[0].submitSemantics,
        ))
      ) continue;
      const lowestRank = Math.min(...ranked.map((candidate) => candidate.rank as number));
      const preferred = ranked.filter((candidate) => candidate.rank === lowestRank);
      if (preferred.length !== 1) continue;
      selected = preferred[0];
    }

    candidates.push({
      actionUrl: selected.submitSemantics.actionUrl.href,
      fileId,
      fileInput,
      fileName: visibleFileName(controlsRoot),
      mode: fileId ? 'replace' : 'create',
      saveControl: selected.saveControl,
    });
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function selectedNativeFile(input: HTMLInputElement): NativeSelectedFile | undefined {
  const files = input.files;
  if (!files || files.length !== 1) return undefined;
  const file = files.item(0);
  return file ? { name: file.name, size: file.size, type: file.type || 'application/octet-stream' } : undefined;
}

export function hashNativeSelectedFile(file: NativeSelectedFile): `sha256:${string}` {
  return `sha256:${sha256Hex([
    file.name,
    String(file.size),
    file.type,
  ].join('\u0000'))}`;
}

function nativeUploadTargetUrl(target: NativeFileUploadTarget, pageUrl: string): string {
  return new URL(target.actionUrl, pageUrl).toString();
}

function nativeUploadAuditTarget(
  target: NativeFileUploadTarget,
  pageUrl: string,
  payloadHash: `sha256:${string}`,
): string {
  if (target.fileId) return hashOpaqueFileAuditTarget('file-id', target.fileId);
  const currentPage = new URL(pageUrl, location.href);
  const action = new URL(nativeUploadTargetUrl(target, pageUrl));
  const form = target.fileInput.form;
  const folderId = form
    ? effectiveNativeUploadFolderId(form, currentPage, action)
    : undefined;
  if (!folderId || !/^-?\d+$/.test(folderId)) {
    throw new Error('The validated native upload target no longer has one folder id.');
  }
  return [
    hashOpaqueFileAuditTarget('folder-id', folderId),
    'selected-file-' + payloadHash,
  ].join(':');
}

function nativeSelectionRejection(
  file: NativeSelectedFile,
  auditContext: NativeUploadAuditContext,
): string | undefined {
  if (auditContext.minimumBytes !== undefined && file.size < auditContext.minimumBytes) {
    return `Choose a file of at least ${auditContext.minimumBytes} bytes.`;
  }
  if (auditContext.maximumBytes !== undefined && file.size > auditContext.maximumBytes) {
    return `Choose a file no larger than ${auditContext.maximumBytes} bytes.`;
  }
  if (auditContext.allowedExtensions?.length) {
    const normalizedName = file.name.toLocaleLowerCase();
    const extensions = auditContext.allowedExtensions.map((extension) => extension.toLocaleLowerCase());
    if (!extensions.some((extension) => normalizedName.endsWith(extension))) {
      return `Choose a file ending in ${auditContext.allowedExtensions.join(', ')}.`;
    }
  }
  return undefined;
}

function currentNativeUploadPageUrl(
  root: ParentNode,
  auditContext: NativeUploadAuditContext,
): string | undefined {
  try {
    const provided = auditContext.getCurrentPageUrl?.();
    if (provided) return provided;
    const ownerDocument = (root as Node).nodeType === 9 ? root as Document : root.ownerDocument;
    return ownerDocument?.defaultView?.location.href || ownerDocument?.URL || undefined;
  } catch {
    return undefined;
  }
}

function isSameNativeUploadPage(
  root: ParentNode,
  expectedUrlText: string,
  auditContext: NativeUploadAuditContext,
): boolean {
  try {
    const expected = new URL(expectedUrlText, location.href);
    const actual = new URL(currentNativeUploadPageUrl(root, auditContext) || '', expected);
    expected.hash = '';
    actual.hash = '';
    return expected.protocol === 'https:'
      && actual.protocol === 'https:'
      && isNetSuiteHostname(expected.hostname)
      && isNetSuiteHostname(actual.hostname)
      && actual.href === expected.href;
  } catch {
    return false;
  }
}

function isExpectedNativeUploadTarget(
  target: NativeFileUploadTarget | undefined,
  expected: NativeFileUploadTarget,
  root: ParentNode,
  urlText: string,
  auditContext: NativeUploadAuditContext,
): boolean {
  return isSameNativeUploadTarget(target, expected)
    && expected.fileInput.isConnected
    && expected.saveControl.isConnected
    && isSameNativeUploadPage(root, urlText, auditContext)
    && (!auditContext.expectedFileInput || target?.fileInput === auditContext.expectedFileInput);
}

async function completeNativeUploadIntentBestEffort(
  intent: HighRiskAuditEntryV2,
  status: HighRiskAuditFinalStatusV2,
  result: string,
): Promise<void> {
  try {
    await completeHighRiskAction(intent, { result, status });
  } catch {
    // The durable intent remains explicit when a best-effort terminal transition fails.
  }
}

export function isSameNativeSelectedFile(left: NativeSelectedFile | undefined, right: NativeSelectedFile): boolean {
  return Boolean(left && left.name === right.name && left.size === right.size && left.type === right.type);
}

function isSameNativeFileSelection(
  input: HTMLInputElement,
  expectedFileObject: File,
  expectedMetadata: NativeSelectedFile,
): boolean {
  const files = input.files;
  return Boolean(
    files
    && files.length === 1
    && files.item(0) === expectedFileObject
    && isSameNativeSelectedFile(selectedNativeFile(input), expectedMetadata),
  );
}

export function isSameNativeUploadTarget(
  left: NativeFileUploadTarget | undefined,
  right: NativeFileUploadTarget,
): boolean {
  return Boolean(
    left
    && left.actionUrl === right.actionUrl
    && left.fileId === right.fileId
    && left.mode === right.mode
    && left.fileInput === right.fileInput
    && left.saveControl === right.saveControl,
  );
}

export function hasVisibleFileNameCollision(root: ParentNode, fileName: string): boolean {
  const expected = fileName.trim().toLocaleLowerCase();
  if (!expected) return false;
  return Array.from(root.querySelectorAll('a, td, [role="gridcell"]')).some((element) =>
    isVisible(element) && (element.textContent || '').trim().toLocaleLowerCase() === expected,
  );
}

function finiteNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function findVisibleNativeUploadProgress(root: ParentNode): NativeUploadProgress | undefined {
  for (const element of Array.from(root.querySelectorAll('progress,[role="progressbar"]')).filter(isVisible)) {
    const nativeProgress = hasHtmlTag(element, 'progress') ? element : undefined;
    const current = finiteNumber(element.getAttribute('aria-valuenow')) ?? finiteNumber(element.getAttribute('value')) ?? nativeProgress?.value;
    const maximum = finiteNumber(element.getAttribute('aria-valuemax')) ?? finiteNumber(element.getAttribute('max')) ?? nativeProgress?.max;
    const label = [element.getAttribute('aria-label'), element.textContent]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (current !== undefined || maximum !== undefined || label) return { current, label, maximum };
  }
  return undefined;
}

export function observeVisibleNativeUploadProgress(
  root: Node,
  onProgress: (progress: NativeUploadProgress) => void,
): () => void {
  let previous = '';
  const report = (): void => {
    const progress = findVisibleNativeUploadProgress(root as ParentNode);
    if (!progress) return;
    const signature = JSON.stringify(progress);
    if (signature === previous) return;
    previous = signature;
    onProgress(progress);
  };
  const observer = new MutationObserver(report);
  observer.observe(root, { attributes: true, childList: true, characterData: true, subtree: true });
  report();
  return () => observer.disconnect();
}
export interface NativeFileTransfer {
  files: FileList;
  items: { add(file: File): unknown };
}

interface NativeUploadAssistantOwnership {
  controller: AbortController;
  section?: HTMLElement;
}

const NATIVE_UPLOAD_ASSISTANT_OWNERS = new WeakMap<HTMLInputElement, NativeUploadAssistantOwnership>();
const MAX_NATIVE_UPLOAD_DELEGATED_FINGERPRINTS = 100;
const NATIVE_UPLOAD_DELEGATED_FINGERPRINTS = new WeakMap<Document, Set<string>>();

export function resetNativeUploadDelegationGuardsForTests(ownerDocument: Document): void {
  NATIVE_UPLOAD_DELEGATED_FINGERPRINTS.delete(ownerDocument);
}

export function getNativeUploadDelegationFingerprint(
  target: NativeFileUploadTarget,
  pageUrl: string,
  file: NativeSelectedFile,
): string | undefined {
  try {
    const currentPage = new URL(pageUrl, target.fileInput.ownerDocument.baseURI);
    const action = new URL(target.actionUrl, currentPage);
    const form = target.fileInput.form;
    if (!form) return undefined;
    const targetIdentity = target.mode === 'replace'
      ? /^[1-9]\d*$/.test(target.fileId) ? `file:${target.fileId}` : undefined
      : (() => {
          const folderId = effectiveNativeUploadFolderId(form, currentPage, action);
          return folderId && /^-?\d+$/.test(folderId) ? `folder:${folderId}` : undefined;
        })();
    if (!targetIdentity) return undefined;
    return `sha256:${sha256Hex([
      action.origin.toLocaleLowerCase(),
      action.pathname.toLocaleLowerCase(),
      target.mode,
      targetIdentity,
      hashNativeSelectedFile(file),
    ].join('\u0000'))}`;
  } catch {
    return undefined;
  }
}

function rememberNativeUploadDelegation(
  ownerDocument: Document,
  fingerprint: string | undefined,
): 'duplicate' | 'full' | 'invalid' | 'stored' {
  if (!fingerprint || !/^sha256:[a-f0-9]{64}$/i.test(fingerprint)) return 'invalid';
  const fingerprints = NATIVE_UPLOAD_DELEGATED_FINGERPRINTS.get(ownerDocument) ?? new Set<string>();
  if (
    fingerprints.size > MAX_NATIVE_UPLOAD_DELEGATED_FINGERPRINTS
    || [...fingerprints].some((value) => !/^sha256:[a-f0-9]{64}$/i.test(value))
  ) return 'invalid';
  if (fingerprints.has(fingerprint)) return 'duplicate';
  if (fingerprints.size >= MAX_NATIVE_UPLOAD_DELEGATED_FINGERPRINTS) return 'full';
  fingerprints.add(fingerprint);
  NATIVE_UPLOAD_DELEGATED_FINGERPRINTS.set(ownerDocument, fingerprints);
  return 'stored';
}

export function assignNativeUploadFile(
  input: HTMLInputElement,
  file: File,
  createTransfer: () => NativeFileTransfer = () => new DataTransfer(),
): boolean {
  try {
    const transfer = createTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    const EventConstructor = input.ownerDocument.defaultView?.Event ?? Event;
    input.dispatchEvent(new EventConstructor('input', { bubbles: true }));
    input.dispatchEvent(new EventConstructor('change', { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

export function appendNativeFileUploadAssistant(
  parent: HTMLElement,
  root: ParentNode,
  urlText: string,
  labels: NativeUploadAssistantLabels,
  auditContext: NativeUploadAuditContext,
): boolean {
  if (auditContext.signal?.aborted) return false;
  const target = findNativeFileUploadTarget(root, urlText, auditContext.expectedFileInput);
  if (!target || (auditContext.expectedFileInput && target.fileInput !== auditContext.expectedFileInput)) {
    return false;
  }

  const previousOwnership = NATIVE_UPLOAD_ASSISTANT_OWNERS.get(target.fileInput);
  previousOwnership?.controller.abort();
  previousOwnership?.section?.remove();
  const assistantController = new AbortController();
  const ownership: NativeUploadAssistantOwnership = {
    controller: assistantController,
  };
  NATIVE_UPLOAD_ASSISTANT_OWNERS.set(target.fileInput, ownership);
  const signal = assistantController.signal;
  const abortFromLifecycle = (): void => assistantController.abort();
  auditContext.signal?.addEventListener('abort', abortFromLifecycle, { once: true });

  const document = parent.ownerDocument;
  const section = document.createElement('section');
  ownership.section = section;
  section.dataset.testid = 'native-file-upload-assistant';
  section.style.border = '1px solid var(--nsp-border, rgba(148, 163, 184, 0.35))';
  section.style.borderRadius = '6px';
  section.style.padding = '8px';
  const title = document.createElement('h4');
  title.textContent = labels.title;
  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = labels.summary;
  const selected = document.createElement('p');
  selected.dataset.testid = 'native-file-upload-selection';
  const dropZone = document.createElement('div');
  dropZone.dataset.testid = 'native-file-upload-drop-zone';
  dropZone.tabIndex = 0;
  dropZone.setAttribute('role', 'button');
  dropZone.style.border = '1px dashed var(--nsp-border, rgba(148, 163, 184, 0.7))';
  dropZone.style.borderRadius = '6px';
  dropZone.style.padding = '8px';
  dropZone.textContent = labels.dropPrompt;
  const status = document.createElement('p');
  status.className = 'muted';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const delegate = document.createElement('button');
  delegate.type = 'button';
  delegate.dataset.testid = 'native-file-upload-delegate';
  delegate.textContent = labels.delegate;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.dataset.testid = 'native-file-upload-cancel';
  cancel.textContent = labels.cancel;
  cancel.hidden = true;
  let pendingAttempt = 0;
  let attemptSequence = 0;
  const ownerDocument = target.fileInput.ownerDocument;
  const selectionFingerprint = (file: NativeSelectedFile): string | undefined =>
    getNativeUploadDelegationFingerprint(target, urlText, file);
  let stopProgressObservation: (() => void) | undefined;
  const stopProgress = (): void => {
    stopProgressObservation?.();
    stopProgressObservation = undefined;
  };

  const refresh = (): NativeSelectedFile | undefined => {
    if (signal.aborted) return undefined;
    const fileCount = target.fileInput.files?.length ?? 0;
    if (fileCount > 1) {
      selected.textContent = labels.dropMultiple;
      delegate.disabled = true;
      return undefined;
    }
    const file = selectedNativeFile(target.fileInput);
    if (!file) {
      selected.textContent = labels.noFileSelected;
      delegate.disabled = true;
      return undefined;
    }
    const rejection = nativeSelectionRejection(file, auditContext);
    if (rejection) {
      selected.textContent = labels.selectionRejected?.(rejection) ?? rejection;
      delegate.disabled = true;
      return undefined;
    }
    selected.textContent = labels.fileSelected(file);
    if (hasVisibleFileNameCollision(root, file.name)) {
      selected.textContent += ' ' + labels.visibleCollision(file.name);
    }
    const fingerprint = selectionFingerprint(file);
    const delegatedFingerprints = NATIVE_UPLOAD_DELEGATED_FINGERPRINTS.get(ownerDocument);
    if (!fingerprint) {
      selected.textContent += ' The validated native upload target is incomplete. Review the NetSuite target before continuing.';
      delegate.disabled = true;
      return undefined;
    }
    if (delegatedFingerprints?.has(fingerprint)) {
      selected.textContent += ' This exact target and file selection already has an unobservable delegated outcome. Verify NetSuite or reload the page before any retry.';
      delegate.disabled = true;
      return undefined;
    }
    if ((delegatedFingerprints?.size ?? 0) >= MAX_NATIVE_UPLOAD_DELEGATED_FINGERPRINTS) {
      selected.textContent += ' The unresolved native-upload guard is full. Verify NetSuite and reload the page before any further upload.';
      delegate.disabled = true;
      return undefined;
    }
    delegate.disabled = false;
    return file;
  };

  const selectNativeFile = (): void => {
    if (!signal.aborted) target.fileInput.click();
  };
  dropZone.addEventListener('click', selectNativeFile, { signal });
  dropZone.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    selectNativeFile();
  }, { signal });
  dropZone.addEventListener('dragover', (event) => event.preventDefault(), { signal });
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length !== 1) {
      delegate.disabled = true;
      status.className = 'warning';
      status.textContent = labels.dropMultiple;
      return;
    }
    const droppedFile = {
      name: files[0].name,
      size: files[0].size,
      type: files[0].type || 'application/octet-stream',
    };
    const rejection = nativeSelectionRejection(droppedFile, auditContext);
    if (rejection) {
      delegate.disabled = true;
      status.className = 'warning';
      status.textContent = labels.selectionRejected?.(rejection) ?? rejection;
      return;
    }
    if (!assignNativeUploadFile(target.fileInput, files[0])) {
      delegate.disabled = true;
      status.className = 'warning';
      status.textContent = labels.dropUnavailable;
      return;
    }
    refresh();
    status.className = 'muted';
    status.textContent = labels.dropSelected(droppedFile);
  }, { signal });

  target.fileInput.addEventListener('change', () => {
    stopProgress();
    delegate.textContent = labels.delegate;
    refresh();
  }, { signal });
  refresh();
  cancel.addEventListener('click', () => {
    if (!pendingAttempt) return;
    pendingAttempt = 0;
    stopProgress();
    cancel.hidden = true;
    delegate.disabled = false;
    status.className = 'muted';
    status.textContent = labels.cancelled;
  }, { signal });

  delegate.addEventListener('click', async () => {
    if (signal.aborted) return;
    const file = refresh();
    const fileObject = target.fileInput.files?.item(0);
    if (!file || !fileObject) return;
    const functionalSnapshot = captureNativeUploadFunctionalSnapshot(target, urlText);
    if (!functionalSnapshot) {
      status.className = 'warning';
      status.textContent = labels.targetChanged;
      delegate.disabled = false;
      return;
    }
    const readCurrentRole = (): string | undefined => {
      try {
        return auditContext.getCurrentRole?.();
      } catch {
        return undefined;
      }
    };
    const expectedRole = auditContext.role ?? readCurrentRole();
    const roleIsCurrent = (): boolean => !auditContext.getCurrentRole || readCurrentRole() === expectedRole;
    const hasSameFunctionalTarget = (): boolean => {
      const current = findNativeFileUploadTarget(root, urlText, auditContext.expectedFileInput);
      return isExpectedNativeUploadTarget(current, target, root, urlText, auditContext)
        && isSameNativeUploadFunctionalSnapshot(functionalSnapshot, target, urlText);
    };
    const hasSameSelection = (): boolean =>
      isSameNativeFileSelection(target.fileInput, fileObject, file);
    const showTerminalState = (
      message: string,
      warning = true,
    ): void => {
      if (signal.aborted || !section.isConnected) return;
      stopProgress();
      cancel.hidden = true;
      delegate.disabled = false;
      status.className = warning ? 'warning' : 'muted';
      status.textContent = message;
    };
    stopProgress();
    const attempt = ++attemptSequence;
    pendingAttempt = attempt;
    delegate.disabled = true;
    cancel.hidden = false;
    let intent: HighRiskAuditEntryV2;
    try {
      const payloadHash = hashNativeSelectedFile(file);
      intent = await beginHighRiskAction({
        actionId: auditContext.actionId + '-' + target.mode,
        featureId: auditContext.featureId,
        operation: target.mode === 'replace' ? 'fileUpdate' : 'fileCreate',
        pageUrl: sanitizeFileAuditUrl(urlText),
        result: 'Native upload intent recorded; target continuity is pending.',
        riskLevel: 'write',
        role: expectedRole,
        safeguards: {
          backup: target.mode === 'replace'
            ? { hash: HIGH_RISK_AUDIT_NOT_APPLICABLE, state: 'not-created' }
            : { hash: HIGH_RISK_AUDIT_NOT_APPLICABLE, state: HIGH_RISK_AUDIT_NOT_APPLICABLE },
          dryRun: false,
          payload: {
            hash: payloadHash,
            marker: 'native-file-selection',
          },
        },
        target: nativeUploadAuditTarget(target, urlText, payloadHash),
        targetUrl: sanitizeFileAuditUrl(nativeUploadTargetUrl(target, urlText)),
      });
    } catch {
      if (pendingAttempt !== attempt || signal.aborted) return;
      pendingAttempt = 0;
      showTerminalState(labels.recordFailed);
      return;
    }

    if (signal.aborted) {
      await completeNativeUploadIntentBestEffort(
        intent,
        'cancelled',
        'Native upload delegation was cancelled because the feature lifecycle ended.',
      );
      return;
    }
    if (pendingAttempt !== attempt) {
      await completeNativeUploadIntentBestEffort(
        intent,
        'cancelled',
        'Native upload delegation was cancelled before the NetSuite control was clicked.',
      );
      return;
    }
    if (!hasSameSelection()) {
      pendingAttempt = 0;
      await completeNativeUploadIntentBestEffort(
        intent,
        'blocked',
        'Native upload was blocked because the selected file changed after intent storage.',
      );
      showTerminalState(labels.selectionChanged);
      return;
    }
    if (!roleIsCurrent() || !hasSameFunctionalTarget()) {
      pendingAttempt = 0;
      await completeNativeUploadIntentBestEffort(
        intent,
        'blocked',
        'Native upload was blocked because the live role or functional target changed after intent storage.',
      );
      showTerminalState(labels.targetChanged);
      return;
    }

    let authorizedIntent: HighRiskAuditEntryV2;
    try {
      authorizedIntent = await authorizeHighRiskDelegation(intent, {
        result: 'Native upload delegation authorized; final target continuity is pending.',
      });
    } catch {
      await completeNativeUploadIntentBestEffort(
        intent,
        'error',
        'Native upload was not delegated because authorization could not be persisted.',
      );
      showTerminalState(labels.recordFailed);
      return;
    }

    if (signal.aborted) {
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'cancelled',
        'Native upload delegation was cancelled after authorization and before the NetSuite control was clicked.',
      );
      return;
    }
    if (pendingAttempt !== attempt) {
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'cancelled',
        'Native upload delegation was cancelled after authorization and before the NetSuite control was clicked.',
      );
      return;
    }
    if (!hasSameSelection()) {
      pendingAttempt = 0;
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'blocked',
        'Native upload was blocked because the selected file changed after authorization.',
      );
      showTerminalState(labels.selectionChanged);
      return;
    }
    if (!roleIsCurrent() || !hasSameFunctionalTarget()) {
      pendingAttempt = 0;
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'blocked',
        'Native upload was blocked because the live role or functional target changed after authorization.',
      );
      showTerminalState(labels.targetChanged);
      return;
    }

    pendingAttempt = 0;
    cancel.hidden = true;
    status.className = 'muted';
    status.textContent = labels.delegating;
    delegate.disabled = true;
    delegate.textContent = labels.retry;

    const finalSelectionIsCurrent = !signal.aborted && hasSameSelection();
    const finalTargetIsCurrent = finalSelectionIsCurrent
      && hasSameFunctionalTarget()
      && roleIsCurrent();
    if (!finalTargetIsCurrent) {
      const cancelled = signal.aborted;
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        cancelled ? 'cancelled' : 'blocked',
        cancelled
          ? 'Native upload delegation was cancelled before its final effect.'
          : 'Native upload was blocked by its final synchronous role, selection, and target revalidation.',
      );
      showTerminalState(cancelled
        ? labels.cancelled
        : finalSelectionIsCurrent ? labels.targetChanged : labels.selectionChanged);
      return;
    }
    const delegationGuard = rememberNativeUploadDelegation(
      ownerDocument,
      selectionFingerprint(file),
    );
    if (delegationGuard !== 'stored') {
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'blocked',
        'Native upload was blocked because its document-scoped delegated-outcome guard rejected the final target and selection.',
      );
      showTerminalState(
        delegationGuard === 'duplicate'
          ? 'This exact target and file selection already has an unobservable delegated outcome. Verify NetSuite or reload before retrying.'
          : 'The unresolved native-upload guard is unavailable or full. Verify NetSuite and reload before another upload.',
      );
      return;
    }
    try {
      target.saveControl.click();
    } catch {
      await completeNativeUploadIntentBestEffort(
        authorizedIntent,
        'delegated-unobservable',
        'The visible NetSuite upload control was invoked after authorization, then threw; a page handler may have started the upload and the outcome is unknown.',
      );
      stopProgress();
      cancel.hidden = true;
      delegate.disabled = true;
      status.className = 'warning';
      status.textContent = labels.auditPending
        ?? 'The native upload control was invoked; the outcome is unknown. Verify NetSuite before retrying.';
      return;
    }
    try {
      let completedBeforeObservationAssigned = false;
      const stopObserver = observeVisibleNativeUploadProgress(target.fileInput.form ?? root, (progress) => {
        if (signal.aborted) return;
        status.className = 'muted';
        status.textContent = labels.progress(progress);
        if (progress.current !== undefined && progress.maximum !== undefined && progress.current >= progress.maximum) {
          if (stopProgressObservation) stopProgress();
          else completedBeforeObservationAssigned = true;
        }
      });
      const observationTimeout = window.setTimeout(stopProgress, 30_000);
      stopProgressObservation = () => {
        window.clearTimeout(observationTimeout);
        stopObserver();
      };
      if (completedBeforeObservationAssigned) stopProgress();
    } catch {
      stopProgress();
    }
    try {
      await completeHighRiskAction(authorizedIntent, {
        result: 'Native upload delegated to the visible NetSuite control; completion is not observable after navigation.',
        status: 'delegated-unobservable',
      });
    } catch {
      if (!signal.aborted && section.isConnected) {
        stopProgress();
        cancel.hidden = true;
        delegate.disabled = true;
        status.className = 'warning';
        status.textContent = labels.auditPending
          ?? 'Native upload was delegated; its durable audit outcome remains pending. Do not retry this selection.';
      }
      return;
    }
  }, { signal });

  signal.addEventListener('abort', () => {
    auditContext.signal?.removeEventListener('abort', abortFromLifecycle);
    pendingAttempt = 0;
    stopProgress();
    section.remove();
  }, { once: true });

  section.append(title, summary, selected, dropZone, delegate, cancel, status);
  parent.append(section);
  return true;
}
