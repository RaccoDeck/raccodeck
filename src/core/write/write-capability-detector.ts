import { detectFileCabinetUiWorkflow } from './file-cabinet-ui-workflow';

export type WriteCapabilityPath = '2.x' | '1.0' | 'dom-assisted' | 'none';

export interface SuiteScript2Capability {
  hasRequire: boolean;
  modules: {
    currentRecord?: boolean;
    file?: boolean;
    query?: boolean;
    record?: boolean;
  };
  errors: Record<string, string>;
}

export interface SuiteScript1Capability {
  deleteRecord: boolean;
  getRecordId: boolean;
  getRecordType: boolean;
  loadRecord: boolean;
  lookupField: boolean;
  submitField: boolean;
  submitRecord: boolean;
}

export interface DomNativeWriteCapability {
  deleteControl: boolean;
  editForm: boolean;
  fileCabinetPage: boolean;
  fileInput: boolean;
  saveControl: boolean;
  textEditor: boolean;
}

export interface WriteCapabilityReport {
  domNative: DomNativeWriteCapability;
  recommendedFilePath: WriteCapabilityPath;
  recommendedRecordPath: WriteCapabilityPath;
  suiteScript1: SuiteScript1Capability;
  suiteScript2: SuiteScript2Capability;
}

function hasFunction(source: Record<string, unknown>, key: string): boolean {
  return typeof source[key] === 'function';
}

function isVisibleElement(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.closest('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]')) return false;
  let current: HTMLElement | null = element;
  while (current) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    current = current.parentElement;
  }
  return true;
}

function isEnabledControl(element: Element): boolean {
  if (!isVisibleElement(element)) return false;
  if (element.getAttribute('aria-disabled') === 'true') return false;
  if (
    element instanceof HTMLButtonElement ||
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return !element.disabled;
  }
  return true;
}

function hasVisibleControl(root: ParentNode, selector: string, labelPattern?: RegExp): boolean {
  return Array.from(root.querySelectorAll(selector)).some((element) => {
    if (!isEnabledControl(element)) return false;
    if (!labelPattern) return true;
    const value = element instanceof HTMLInputElement ? element.value : '';
    const text = `${element.textContent || ''} ${value} ${element.getAttribute('aria-label') || ''} ${element.getAttribute('title') || ''}`;
    return labelPattern.test(text);
  });
}

export function detectDomNativeWriteCapabilities(root: ParentNode = document, urlText = location.href): DomNativeWriteCapability {
  const workflow = detectFileCabinetUiWorkflow(root, urlText);
  return {
    deleteControl: hasVisibleControl(root, 'button,input[type="button"],input[type="submit"],a', /\bdelete\b/i),
    editForm: hasVisibleControl(root, 'form input:not([type="hidden"]),form textarea,form select'),
    fileCabinetPage: workflow.fileCabinetPage,
    fileInput: workflow.hasFileInput,
    saveControl: hasVisibleControl(root, 'button,input[type="button"],input[type="submit"],a', /\b(save|submit|add)\b/i),
    textEditor: workflow.hasTextEditor,
  };
}

export function detectStaticWriteCapabilities(
  source: Record<string, unknown> = globalThis as Record<string, unknown>,
  root: ParentNode = document,
  urlText = location.href,
): WriteCapabilityReport {
  const suiteScript1: SuiteScript1Capability = {
    deleteRecord: hasFunction(source, 'nlapiDeleteRecord'),
    getRecordId: hasFunction(source, 'nlapiGetRecordId'),
    getRecordType: hasFunction(source, 'nlapiGetRecordType'),
    loadRecord: hasFunction(source, 'nlapiLoadRecord'),
    lookupField: hasFunction(source, 'nlapiLookupField'),
    submitField: hasFunction(source, 'nlapiSubmitField'),
    submitRecord: hasFunction(source, 'nlapiSubmitRecord'),
  };
  const domNative = detectDomNativeWriteCapabilities(root, urlText);
  const hasRecord1 = suiteScript1.getRecordId && suiteScript1.getRecordType && (suiteScript1.submitField || (suiteScript1.loadRecord && suiteScript1.submitRecord));

  return {
    domNative,
    recommendedFilePath: domNative.fileCabinetPage && (domNative.fileInput || domNative.textEditor) && domNative.saveControl
      ? 'dom-assisted'
      : 'none',
    recommendedRecordPath: (typeof source.require === 'function' || typeof (source as Record<string, unknown>).__nspRequire === 'function')
      ? '2.x'
      : hasRecord1
        ? '1.0'
        : domNative.saveControl
          ? 'dom-assisted'
          : 'none',
    suiteScript1,
    suiteScript2: {
      errors: {},
      hasRequire: typeof source.require === 'function' || typeof (source as Record<string, unknown>).__nspRequire === 'function',
      modules: {},
    },
  };
}
