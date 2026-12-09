import type { LifecycleScope } from '../lifecycle-scope';
import { isNetSuiteHostname } from '../netsuite/hosts';
import { assignNativeUploadFile } from './native-file-upload';

export const SCRIPT_RECORD_PATH = '/app/common/scripting/script.nl';
export const SCRIPT_FILE_UPLOAD_PATH = '/app/common/media/mediaitem.nl';
export const SCRIPT_DROP_ZONE_ID = 'nsp-script-file-drop-zone';
export const MAX_SCRIPT_UPLOAD_BYTES = 10 * 1024 * 1024;

const SCRIPT_DROP_ZONE_OWNERS = new WeakMap<object, () => void>();

export interface ScriptDropLabels {
  empty: string;
  invalidType: string;
  mismatch: (actual: string, expected: string) => string;
  multiple: string;
  prompt: string;
  selected: (file: File) => string;
  tooLarge: (maximumBytes: number) => string;
  unavailable: string;
}

export const defaultScriptDropLabels: ScriptDropLabels = {
  empty: 'The script file is empty.',
  invalidType: 'Choose a JavaScript (.js) file.',
  mismatch: (actual, expected) => `${actual} does not match the script record file ${expected}.`,
  multiple: 'Drop exactly one script file.',
  prompt: 'Drop Script here.',
  selected: (file) => `${file.name} selected in the native NetSuite file field.`,
  tooLarge: (maximumBytes) => `The script file exceeds the ${maximumBytes} byte limit.`,
  unavailable: 'NetSuite did not accept this file. Use its visible file picker.',
};

function isVisible(element: Element): boolean {
  if (!('hidden' in element)) return false;
  for (let current: HTMLElement | null = element as HTMLElement; current; current = current.parentElement) {
    if (current.hidden || current.hasAttribute('inert') || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.pointerEvents === 'none') return false;
  }
  return true;
}

function basename(value: string): string {
  return value.trim().split(/[\\/]/).pop() ?? '';
}

export function isScriptRecordUrl(urlText: string): boolean {
  try {
    const url = new URL(urlText, location.href);
    const scriptId = url.searchParams.get('id');
    if (
      url.username
      || url.password
      || url.port
      || url.searchParams.getAll('id').length > 1
      || scriptId !== null && !/^[1-9]\d*$/.test(scriptId)
    ) return false;
    return (
      url.protocol === 'https:' &&
      isNetSuiteHostname(url.hostname) &&
      url.pathname.toLowerCase() === SCRIPT_RECORD_PATH
    );
  } catch {
    return false;
  }
}

export function isScriptFileUploadUrl(urlText: string): boolean {
  try {
    const url = new URL(urlText, location.href);
    const folder = url.searchParams.get('folder') || '';
    const restrictedFolders = (url.searchParams.get('restrictfolder') || '').split(',');
    if (
      url.username
      || url.password
      || url.port
      || url.searchParams.has('id')
      || ['id', 'folder', 'restrictfolder', 'uploadrectype', 'target', 'restricttype']
        .some((name) => url.searchParams.getAll(name).length > 1)
      || !/^-?\d+$/.test(folder)
      || restrictedFolders.length === 0
      || restrictedFolders.some((candidate) => !/^-?\d+$/.test(candidate))
    ) return false;
    return (
      url.protocol === 'https:'
      && isNetSuiteHostname(url.hostname)
      && url.pathname.toLowerCase() === SCRIPT_FILE_UPLOAD_PATH
      && url.searchParams.get('uploadrectype') === 'script'
      && url.searchParams.get('target') === 'scripts:scriptfile'
      && url.searchParams.get('restricttype')?.toUpperCase() === 'JAVASCRIPT'
      && Boolean(folder)
      && restrictedFolders.includes(folder)
    );
  } catch {
    return false;
  }
}

function scriptFileControlText(input: HTMLInputElement): string {
  const label = input.id
    ? input.ownerDocument.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(input.id)}"]`)?.textContent
    : '';
  return [
    input.id,
    input.name,
    input.getAttribute('aria-label'),
    input.getAttribute('title'),
    label,
    input.closest('tr, [role="row"], .uir-field-wrapper')?.textContent,
  ].filter(Boolean).join(' ');
}

export function findVisibleNativeScriptFileInput(root: ParentNode = document): HTMLInputElement | undefined {
  const candidates = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((input) => !input.disabled && isVisible(input) && /\bscript\s*file\b|\bscriptfile\b/i.test(scriptFileControlText(input)));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function findNativeScriptFileUploadInput(root: ParentNode): HTMLInputElement | undefined {
  const candidates = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((input) => !input.disabled);
  if (candidates.length !== 1) return undefined;
  const input = candidates[0];
  if (isVisible(input)) return input;
  const form = input.form ?? input.ownerDocument;
  const choosers = Array.from(form.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="file"]'))
    .filter((control) => control !== input && isVisible(control) && /\bchoose\s*file\b/i.test(
      `${control.textContent || ''} ${(control as HTMLInputElement).value || ''}`,
    ));
  return choosers.length === 1 ? input : undefined;
}

export function findNativeScriptFileInputForUrl(
  root: ParentNode,
  urlText: string,
): HTMLInputElement | undefined {
  if (isScriptFileUploadUrl(urlText)) return findNativeScriptFileUploadInput(root);
  if (isScriptRecordUrl(urlText)) return findVisibleNativeScriptFileInput(root);
  return undefined;
}

function nativeScriptFileInsertionTarget(input: HTMLInputElement, uploadPage: boolean): HTMLElement | null {
  if (uploadPage) {
    const form = input.form ?? input.ownerDocument;
    const choosers = Array.from(form.querySelectorAll<HTMLElement>('button, input[type="button"]'))
      .filter((control) => isVisible(control) && /\bchoose\s*file\b/i.test(
        `${control.textContent || ''} ${(control as HTMLInputElement).value || ''}`,
      ));
    if (choosers.length === 1) return choosers[0].closest('td, [role="cell"], .uir-field-wrapper') ?? choosers[0].parentElement;
  }
  return input.closest('td, [role="cell"], .uir-field-wrapper') ?? input.parentElement;
}

export function expectedScriptFileName(root: ParentNode = document): string {
  const display = root.querySelector<HTMLInputElement>('#scriptfile_display');
  if (display?.value.trim()) return basename(display.value);

  const select = root.querySelector<HTMLSelectElement>('select#scriptfile, select[name="scriptfile"]');
  const selected = select?.selectedOptions.item(0);
  return basename(selected?.textContent || selected?.getAttribute('value') || '');
}

export function validateDroppedScriptFile(
  file: File,
  expectedName = '',
  maximumBytes = MAX_SCRIPT_UPLOAD_BYTES,
): 'empty' | 'invalidType' | 'mismatch' | 'tooLarge' | undefined {
  if (file.size <= 0) return 'empty';
  if (file.size > maximumBytes) return 'tooLarge';
  if (!/\.js$/i.test(file.name)) return 'invalidType';
  if (expectedName && basename(file.name) !== basename(expectedName)) return 'mismatch';
  return undefined;
}

export function mountNativeScriptFileDropZone(
  root: ParentNode,
  urlText: string,
  scope?: LifecycleScope,
  labels: ScriptDropLabels = defaultScriptDropLabels,
  getCurrentPageUrl?: () => string,
): boolean {
  const ownerKey = root as object;
  SCRIPT_DROP_ZONE_OWNERS.get(ownerKey)?.();
  const scriptRecordPage = isScriptRecordUrl(urlText);
  const scriptUploadPage = isScriptFileUploadUrl(urlText);
  if (!scriptRecordPage && !scriptUploadPage) return false;
  const input = findNativeScriptFileInputForUrl(root, urlText);
  if (!input) return false;

  const ownerDocument = input.ownerDocument;
  const expectedUrl = new URL(urlText, ownerDocument.defaultView?.location.href ?? location.href).href;
  const findCurrentInput = (): HTMLInputElement | undefined => {
    try {
      const liveUrl = getCurrentPageUrl?.() ?? ownerDocument.defaultView?.location.href ?? '';
      if (new URL(liveUrl, expectedUrl).href !== expectedUrl) return undefined;
      const rediscovered = findNativeScriptFileInputForUrl(root, liveUrl);
      return rediscovered === input && input.isConnected ? input : undefined;
    } catch {
      return undefined;
    }
  };
  const zone = ownerDocument.createElement('div');
  zone.id = SCRIPT_DROP_ZONE_ID;
  zone.dataset.testid = 'script-file-native-drop-zone';
  zone.tabIndex = 0;
  zone.setAttribute('role', 'button');
  zone.style.border = '2px dashed currentColor';
  zone.style.borderRadius = '6px';
  zone.style.color = '#6b7280';
  zone.style.cursor = 'pointer';
  zone.style.fontSize = '12px';
  zone.style.margin = '6px 0';
  zone.style.padding = '10px';
  zone.style.textAlign = 'center';

  const prompt = ownerDocument.createElement('span');
  prompt.textContent = labels.prompt;
  const status = ownerDocument.createElement('p');
  status.dataset.testid = 'script-file-native-drop-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.style.margin = '4px 0 0';
  zone.append(prompt, status);

  const setStatus = (message: string, warning = false): void => {
    status.textContent = message;
    status.style.color = warning ? '#b45309' : 'inherit';
  };
  const chooseNativeFile = (): void => findCurrentInput()?.click();
  const onKeydown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== 'Enter' && keyEvent.key !== ' ') return;
    keyEvent.preventDefault();
    chooseNativeFile();
  };
  const onDragOver = (event: Event): void => {
    event.preventDefault();
    zone.dataset.dragging = 'true';
  };
  const onDragLeave = (): void => {
    delete zone.dataset.dragging;
  };
  const onDrop = (event: Event): void => {
    event.preventDefault();
    delete zone.dataset.dragging;
    const dropEvent = event as DragEvent;
    if (!findCurrentInput()) {
      setStatus(labels.unavailable, true);
      return;
    }
    const files = Array.from(dropEvent.dataTransfer?.files ?? []);
    if (files.length !== 1) {
      setStatus(labels.multiple, true);
      return;
    }
    const file = files[0];
    const expectedName = expectedScriptFileName(root);
    const error = validateDroppedScriptFile(file, expectedName);
    if (error === 'empty') setStatus(labels.empty, true);
    else if (error === 'invalidType') setStatus(labels.invalidType, true);
    else if (error === 'tooLarge') setStatus(labels.tooLarge(MAX_SCRIPT_UPLOAD_BYTES), true);
    else if (error === 'mismatch') setStatus(labels.mismatch(file.name, expectedName), true);
    else if (!findCurrentInput()) setStatus(labels.unavailable, true);
    else if (!assignNativeUploadFile(input, file)) setStatus(labels.unavailable, true);
    else setStatus(labels.selected(file));
  };

  zone.addEventListener('click', chooseNativeFile);
  zone.addEventListener('keydown', onKeydown);
  zone.addEventListener('dragover', onDragOver);
  zone.addEventListener('dragleave', onDragLeave);
  zone.addEventListener('drop', onDrop);
  const insertionTarget = nativeScriptFileInsertionTarget(input, scriptUploadPage);
  insertionTarget?.append(zone);

  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    zone.removeEventListener('click', chooseNativeFile);
    zone.removeEventListener('keydown', onKeydown);
    zone.removeEventListener('dragover', onDragOver);
    zone.removeEventListener('dragleave', onDragLeave);
    zone.removeEventListener('drop', onDrop);
    zone.remove();
    if (SCRIPT_DROP_ZONE_OWNERS.get(ownerKey) === cleanup) {
      SCRIPT_DROP_ZONE_OWNERS.delete(ownerKey);
    }
  };
  SCRIPT_DROP_ZONE_OWNERS.set(ownerKey, cleanup);
  scope?.add(cleanup);
  return zone.isConnected;
}
