import { markerMatches } from './disposable-uat';

export type FileCabinetUiWorkflowAction = 'create' | 'update' | 'delete';

export type FileCabinetUiPageKind =
  | 'folder-list'
  | 'media-item'
  | 'upload-form'
  | 'text-editor'
  | 'unknown';

export interface DisposableFileUiTarget {
  fileId?: string;
  fileName?: string;
  folderId?: string;
  marker?: string;
}

export interface FileCabinetUiActionReadiness {
  blockers: string[];
  ready: boolean;
}

export interface FileCabinetUiWorkflowReport {
  actions: Record<FileCabinetUiWorkflowAction, FileCabinetUiActionReadiness>;
  fileCabinetPage: boolean;
  fileId: string;
  folderId: string;
  hasDeleteControl: boolean;
  hasEditableNameField: boolean;
  hasFileInput: boolean;
  hasSaveControl: boolean;
  hasTextEditor: boolean;
  markerVisible: boolean;
  pageKind: FileCabinetUiPageKind;
}

export interface FileCabinetUiWorkflowExport {
  capturedAt: string;
  featureId: string;
  page: {
    folderId?: string;
    id?: string;
    origin: string;
    pathname: string;
  };
  report: FileCabinetUiWorkflowReport;
  target: DisposableFileUiTarget;
}

const FILE_CONTENT_EDITOR_SELECTOR = [
  'textarea#mediaitemtxt',
  'textarea[name="mediaitemtxt"]',
  'textarea#filecontent',
  'textarea[name="filecontent"]',
  '.CodeMirror',
  '.ace_editor',
  'pre[contenteditable="true"]',
  'code[contenteditable="true"]',
].join(',');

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

function controlText(element: Element): string {
  const value = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.value
    : '';
  return [
    element.textContent || '',
    value,
    element.getAttribute('aria-label') || '',
    element.getAttribute('title') || '',
    element.getAttribute('name') || '',
    element.id || '',
  ].join(' ');
}

function visibleElements(root: ParentNode, selector: string): Element[] {
  return Array.from(root.querySelectorAll(selector)).filter(isVisibleElement);
}

function hasVisibleControl(root: ParentNode, selector: string, labelPattern?: RegExp): boolean {
  return Array.from(root.querySelectorAll(selector))
    .filter(isEnabledControl)
    .some((element) => !labelPattern || labelPattern.test(controlText(element)));
}

function visiblePageText(root: ParentNode): string {
  const pieces: string[] = [];
  for (const element of visibleElements(root, 'input,textarea,select,button,a,pre,code,[contenteditable="true"]')) {
    pieces.push(controlText(element));
  }
  const base = root instanceof Document ? root.body : root instanceof HTMLElement ? root : undefined;
  if (base) {
    const walker = base.ownerDocument.createTreeWalker(base, 4);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      const text = walker.currentNode.textContent?.trim();
      if (parent && text && isVisibleElement(parent)) pieces.push(text);
    }
  }
  return pieces.join('\n');
}

function readUrlParts(urlText: string): { fileId: string; folderId: string; pathname: string } {
  try {
    const url = new URL(urlText, location.href);
    return {
      fileId: url.searchParams.get('id') || '',
      folderId: url.searchParams.get('folder') || url.searchParams.get('folderid') || '',
      pathname: url.pathname,
    };
  } catch {
    return { fileId: '', folderId: '', pathname: '' };
  }
}

function safePage(urlText: string): FileCabinetUiWorkflowExport['page'] {
  try {
    const url = new URL(urlText, location.href);
    return {
      folderId: url.searchParams.get('folder') || url.searchParams.get('folderid') || undefined,
      id: url.searchParams.get('id') || undefined,
      origin: url.origin,
      pathname: url.pathname,
    };
  } catch {
    return {
      origin: '',
      pathname: '',
    };
  }
}

function safeTarget(target: DisposableFileUiTarget): FileCabinetUiWorkflowExport['target'] {
  return {
    fileId: target.fileId || undefined,
    fileName: target.fileName || undefined,
    folderId: target.folderId || undefined,
    marker: target.marker || undefined,
  };
}

function classifyPageKind(pathname: string, hasFileInput: boolean, hasTextEditor: boolean): FileCabinetUiPageKind {
  if (hasFileInput) return 'upload-form';
  if (hasTextEditor) return 'text-editor';
  if (/\/app\/common\/media\/mediaitemfolders\.nl$/i.test(pathname)) return 'folder-list';
  if (/\/app\/common\/media\/mediaitem\.nl$/i.test(pathname)) return 'media-item';
  return 'unknown';
}


function createReadiness(report: Omit<FileCabinetUiWorkflowReport, 'actions'>, target: DisposableFileUiTarget): FileCabinetUiActionReadiness {
  const blockers: string[] = [];
  if (!report.fileCabinetPage) blockers.push('Open a native File Cabinet page.');
  if (!target.folderId && !report.folderId) blockers.push('A visible or typed target folder id is required.');
  if (report.fileId) blockers.push('Open a File Cabinet folder or new-file form, not an existing item page.');
  if (!report.hasSaveControl) blockers.push('No visible native Save/Add control was found.');
  if (!report.hasTextEditor) {
    blockers.push('No visible native text/source editor was found.');
  }
  return { blockers, ready: blockers.length === 0 };
}

function updateReadiness(report: Omit<FileCabinetUiWorkflowReport, 'actions'>, target: DisposableFileUiTarget): FileCabinetUiActionReadiness {
  const blockers: string[] = [];
  if (!report.fileCabinetPage) blockers.push('Open the disposable File Cabinet item page.');
  if (!target.fileId) blockers.push('Disposable file id is required.');
  if (!report.fileId) blockers.push('Open the disposable File Cabinet item page with its id in the URL.');
  if (target.fileId && report.fileId && target.fileId !== report.fileId) {
    blockers.push('Current File Cabinet item id does not match the disposable file id.');
  }
  if (!report.hasTextEditor) blockers.push('No visible native text/source editor was found.');
  if (!report.hasSaveControl) blockers.push('No visible native Save control was found.');
  return { blockers, ready: blockers.length === 0 };
}

function deleteReadiness(report: Omit<FileCabinetUiWorkflowReport, 'actions'>, target: DisposableFileUiTarget): FileCabinetUiActionReadiness {
  const blockers: string[] = [];
  if (!report.fileCabinetPage) blockers.push('Open the disposable File Cabinet item page.');
  if (!target.fileId) blockers.push('Disposable file id is required.');
  if (!report.fileId) blockers.push('Open the disposable File Cabinet item page with its id in the URL.');
  if (target.fileId && report.fileId && target.fileId !== report.fileId) {
    blockers.push('Current File Cabinet item id does not match the disposable file id.');
  }

  if (!report.hasDeleteControl) blockers.push('No visible native Delete control was found.');
  return { blockers, ready: blockers.length === 0 };
}

export function detectFileCabinetUiWorkflow(
  root: ParentNode = document,
  urlText = location.href,
  target: DisposableFileUiTarget = {},
): FileCabinetUiWorkflowReport {
  const parts = readUrlParts(urlText);
  const fileCabinetPage = /\/app\/common\/media\//i.test(parts.pathname);
  const hasFileInput = hasVisibleControl(root, 'input[type="file"]');
  const hasTextEditor = hasVisibleControl(root, FILE_CONTENT_EDITOR_SELECTOR);
  const base = {
    fileCabinetPage,
    fileId: parts.fileId,
    folderId: target.folderId || parts.folderId,
    hasDeleteControl: hasVisibleControl(root, 'button,input[type="button"],input[type="submit"],a', /\bdelete\b/i),
    hasEditableNameField: hasVisibleControl(root, 'input:not([type="hidden"]),textarea', /\b(name|filename|file)\b/i),
    hasFileInput,
    hasSaveControl: hasVisibleControl(root, 'button,input[type="button"],input[type="submit"],a', /\b(save|submit|add)\b/i),
    hasTextEditor,
    markerVisible: Boolean(target.marker && markerMatches(visiblePageText(root), target.marker)),
    pageKind: classifyPageKind(parts.pathname, hasFileInput, hasTextEditor),
  };

  return {
    ...base,
    actions: {
      create: createReadiness(base, target),
      update: updateReadiness(base, target),
      delete: deleteReadiness(base, target),
    },
  };
}

export function buildFileCabinetUiWorkflowExport(
  featureId: string,
  contextUrl: string,
  target: DisposableFileUiTarget,
  report: FileCabinetUiWorkflowReport,
  capturedAt = new Date().toISOString(),
): FileCabinetUiWorkflowExport {
  return {
    capturedAt,
    featureId,
    page: safePage(contextUrl),
    report,
    target: safeTarget(target),
  };
}

export function formatFileCabinetUiWorkflowSummary(report: FileCabinetUiWorkflowReport): string[] {
  const ready = (Object.entries(report.actions) as [FileCabinetUiWorkflowAction, FileCabinetUiActionReadiness][])
    .filter(([, action]) => action.ready)
    .map(([name]) => name);

  const lines = [
    `UI-assisted page: ${report.fileCabinetPage ? report.pageKind : 'not File Cabinet'}`,
    `Folder id: ${report.folderId || 'not visible'}; file id: ${report.fileId || 'not visible'}`,
    `Native controls: file input=${report.hasFileInput ? 'yes' : 'no'}, text editor=${report.hasTextEditor ? 'yes' : 'no'}, save=${report.hasSaveControl ? 'yes' : 'no'}, delete=${report.hasDeleteControl ? 'yes' : 'no'}`,
    `Disposable marker visible: ${report.markerVisible ? 'yes' : 'no'}`,
    `Ready actions: ${ready.length ? ready.join(', ') : 'none'}`,
  ];

  const blockers = new Set<string>();
  for (const action of Object.values(report.actions)) {
    for (const blocker of action.blockers) blockers.add(blocker);
  }
  if (blockers.size) lines.push(`Blockers: ${Array.from(blockers).join(' ')}`);
  return lines;
}
