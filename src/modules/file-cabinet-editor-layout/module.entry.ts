import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import {
  resolveFeatureContentTarget,
  type FeatureContentTarget,
} from '../../core/netsuite/feature-content-target';
import {
  createOrUpdatePanel,
  type EditorLayoutMode,
  type EditorPanelState,
} from './editor-panel';
import { FILE_CABINET_EDITOR_WORKSPACE_CSS } from './workspace-style';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const STYLE_ID = 'nsp-file-cabinet-editor-layout-style';
const PANEL_ID = 'nsp-file-cabinet-editor-panel';
const LAYOUT_ATTRIBUTE = 'data-nsp-file-cabinet-layout';
const BRIDGE_ATTRIBUTE = 'data-nsp-file-cabinet-editor-layout';
const RUNTIME_ATTRIBUTE = 'data-nsp-file-cabinet-runtime';
const WORKSPACE_CLASS = 'nsp-file-cabinet-editor-workspace';
const FIELD_CLASS = 'nsp-file-cabinet-editor-field';
const INPUT_CLASS = 'nsp-file-cabinet-editor-input';
const WRAPPER_CLASS = 'nsp-file-cabinet-editor-wrapper';
const HEIGHT_BRIDGE_CLASS = 'nsp-file-cabinet-editor-height-bridge';
const CODE_WIDGET_CLASS = 'nsp-file-cabinet-editor-code-widget';
const SOURCE_CLASS = 'nsp-file-cabinet-editor-source';
const SCRIPT_EDITOR_PATHS = new Set([
  '/app/common/media/mediaitem.nl',
  '/app/common/media/edittextmediaitem.nl',
  '/app/common/record/edittextmediaitem.nl',
  '/app/common/scripting/edittextmediaitem.nl',
]);
const LATE_MOUNT_RETRY_DELAYS = [50, 250, 750, 1_500, 3_000] as const;
const SCRIPT_EDITOR_TEXTAREA_SELECTOR = [
  'textarea#mCharData',
  'textarea#mediaitemtxt',
  'textarea#filecontent',
  'textarea[name="mCharData"]',
  'textarea[name="mediaitemtxt"]',
  'textarea[name="filecontent"]',
].join(', ');

interface DecoratedElement {
  readonly classAttribute: string | null;
  readonly className: string;
  readonly element: HTMLElement;
  readonly hadClass: boolean;
  readonly layoutAttribute: string | null;
  readonly runtimeAttribute: string | null;
}

interface EditorSurface {
  readonly codeWidget: HTMLElement | null;
  readonly editor: HTMLTextAreaElement;
  readonly field: HTMLElement | null;
  readonly fieldInput: HTMLElement | null;
  readonly heightBridges: HTMLElement[];
  readonly host: HTMLElement;
  markers: DecoratedElement[];
  panel: HTMLElement | null;
  readonly wrapper: HTMLElement;
}

const runtimeToken = 'fce-' + Math.random().toString(36).slice(2);
const preparedDocuments = new WeakSet<Document>();
let activeContentDocument: Document = document;
let activeNativeBridge: NativeStyleBridge | null = null;
let activeSurface: EditorSurface | null = null;
let activeUrl = location.href;
let activeSignal: AbortSignal | undefined;
let state: EditorPanelState = {
  dependenciesExpanded: false,
  layout: 'page',
};

export function isFileCabinetScriptEditorPage(urlLike: string): boolean {
  try {
    return isFileCabinetScriptEditorPath(new URL(urlLike, 'https://netsuite.invalid').pathname);
  } catch {
    return false;
  }
}

function isFileCabinetScriptEditorPath(pathname: string): boolean {
  return SCRIPT_EDITOR_PATHS.has(pathname.toLowerCase());
}

export function normalizeEditorLayoutMode(value: unknown): EditorLayoutMode {
  return value === 'native' || value === 'tall' ? value : 'page';
}

function restoreAttribute(element: HTMLElement, name: string, value: string | null): void {
  if (value === null) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value);
  }
}

function clearStaleOwnedUi(doc: Document): void {
  for (const element of doc.querySelectorAll(`#${STYLE_ID}, #${PANEL_ID}`)) element.remove();
  const ownedClasses = [
    WORKSPACE_CLASS,
    FIELD_CLASS,
    INPUT_CLASS,
    WRAPPER_CLASS,
    HEIGHT_BRIDGE_CLASS,
    CODE_WIDGET_CLASS,
    SOURCE_CLASS,
  ];
  for (const className of ownedClasses) {
    for (const element of doc.querySelectorAll<HTMLElement>('.' + className)) {
      element.classList.remove(className);
      element.removeAttribute(LAYOUT_ATTRIBUTE);
      element.removeAttribute(RUNTIME_ATTRIBUTE);
      element.removeAttribute(BRIDGE_ATTRIBUTE);
    }
  }
}

function clearCurrentRuntimeClones(doc: Document): void {
  const ownedClasses = [
    WORKSPACE_CLASS,
    FIELD_CLASS,
    INPUT_CLASS,
    WRAPPER_CLASS,
    HEIGHT_BRIDGE_CLASS,
    CODE_WIDGET_CLASS,
    SOURCE_CLASS,
  ];
  for (const element of doc.querySelectorAll<HTMLElement>(`[${RUNTIME_ATTRIBUTE}]`)) {
    if (element.getAttribute(RUNTIME_ATTRIBUTE) !== runtimeToken) continue;
    if (element.id === PANEL_ID || element.id === STYLE_ID) {
      element.remove();
      continue;
    }
    for (const className of ownedClasses) element.classList.remove(className);
    element.removeAttribute(LAYOUT_ATTRIBUTE);
    element.removeAttribute(RUNTIME_ATTRIBUTE);
    element.removeAttribute(BRIDGE_ATTRIBUTE);
    if (element.getAttribute('class') === '') element.removeAttribute('class');
  }
}

function prepareDocument(doc: Document): void {
  if (preparedDocuments.has(doc)) return;
  preparedDocuments.add(doc);
  clearStaleOwnedUi(doc);
}

function findEditorSurface(doc: Document): EditorSurface | null {
  const editor = doc.querySelector<HTMLTextAreaElement>(SCRIPT_EDITOR_TEXTAREA_SELECTOR);
  if (!editor) return null;

  const labelledHost = editor.id ? doc.getElementById(editor.id + '_fs') : null;
  const wrapper = editor.closest<HTMLElement>('.uir-text-area-wrapper')
    ?? labelledHost?.querySelector<HTMLElement>('.uir-text-area-wrapper')
    ?? editor.parentElement;
  if (!wrapper) return null;

  const host = labelledHost
    ?? editor.closest<HTMLElement>('[data-fieldtype="textarea"], .uir-field-input')
    ?? wrapper;
  const fieldInput = host.parentElement?.matches('.uir-field, [data-nsps-type="field_input"]')
    ? host.parentElement
    : null;
  const field = editor.closest<HTMLElement>('[data-field-name], .uir-field-wrapper');
  const codeWidget = wrapper.querySelector<HTMLElement>('[data-widget="Code"], .CodeMirror')
    ?? (host === wrapper
      ? null
      : host.querySelector<HTMLElement>('[data-widget="Code"], .CodeMirror'));
  const heightBridges: HTMLElement[] = [];
  if (codeWidget && wrapper.contains(codeWidget)) {
    let current = codeWidget.parentElement;
    while (current && current !== wrapper) {
      heightBridges.unshift(current);
      current = current.parentElement;
    }
    if (current !== wrapper) heightBridges.length = 0;
  }

  return {
    codeWidget,
    editor,
    field,
    fieldInput,
    heightBridges,
    host,
    markers: [],
    panel: null,
    wrapper,
  };
}

function rememberAndDecorate(
  markers: DecoratedElement[],
  element: HTMLElement | null,
  className: string,
): void {
  if (
    !element
    || markers.some((marker) => marker.element === element && marker.className === className)
  ) {
    return;
  }
  markers.push({
    classAttribute: element.getAttribute('class'),
    className,
    element,
    hadClass: element.classList.contains(className),
    layoutAttribute: element.getAttribute(LAYOUT_ATTRIBUTE),
    runtimeAttribute: element.getAttribute(RUNTIME_ATTRIBUTE),
  });
  element.classList.add(className);
  element.setAttribute(RUNTIME_ATTRIBUTE, runtimeToken);
}

function decorateSurface(surface: EditorSurface, nativeBridge: NativeStyleBridge): void {
  const markers: DecoratedElement[] = [];
  rememberAndDecorate(markers, surface.field, FIELD_CLASS);
  rememberAndDecorate(markers, surface.fieldInput, INPUT_CLASS);
  rememberAndDecorate(markers, surface.host, WORKSPACE_CLASS);
  rememberAndDecorate(markers, surface.wrapper, WRAPPER_CLASS);
  for (const bridge of surface.heightBridges) {
    rememberAndDecorate(markers, bridge, HEIGHT_BRIDGE_CLASS);
  }
  rememberAndDecorate(markers, surface.codeWidget, CODE_WIDGET_CLASS);
  rememberAndDecorate(markers, surface.editor, SOURCE_CLASS);
  surface.markers = markers;
  for (const marker of markers) nativeBridge.mark(marker.element);
}

function stripClonedRuntimeState(surface: EditorSurface): void {
  const ownedElements: ReadonlyArray<readonly [HTMLElement | null, string]> = [
    [surface.field, FIELD_CLASS],
    [surface.fieldInput, INPUT_CLASS],
    [surface.host, WORKSPACE_CLASS],
    [surface.wrapper, WRAPPER_CLASS],
    ...surface.heightBridges.map((bridge) => [bridge, HEIGHT_BRIDGE_CLASS] as const),
    [surface.codeWidget, CODE_WIDGET_CLASS],
    [surface.editor, SOURCE_CLASS],
  ];
  for (const [element, className] of ownedElements) {
    if (!element || element.getAttribute(RUNTIME_ATTRIBUTE) !== runtimeToken) continue;
    element.classList.remove(className);
    element.removeAttribute(LAYOUT_ATTRIBUTE);
    element.removeAttribute(RUNTIME_ATTRIBUTE);
    element.removeAttribute(BRIDGE_ATTRIBUTE);
    if (element.getAttribute('class') === '') element.removeAttribute('class');
  }
}

function applyLayout(surface: EditorSurface, layout: EditorLayoutMode): void {
  for (const marker of surface.markers) {
    if (marker.element.getAttribute(RUNTIME_ATTRIBUTE) !== runtimeToken) continue;
    marker.element.setAttribute(LAYOUT_ATTRIBUTE, layout);
  }
}

function restoreSurface(surface: EditorSurface): void {
  surface.panel?.remove();
  surface.panel = null;
  for (const marker of [...surface.markers].reverse()) {
    if (marker.element.getAttribute(RUNTIME_ATTRIBUTE) !== runtimeToken) continue;
    marker.element.classList.toggle(marker.className, marker.hadClass);
    if (marker.classAttribute === null && marker.element.getAttribute('class') === '') {
      marker.element.removeAttribute('class');
    }
    restoreAttribute(marker.element, LAYOUT_ATTRIBUTE, marker.layoutAttribute);
    restoreAttribute(marker.element, RUNTIME_ATTRIBUTE, marker.runtimeAttribute);
  }
  surface.markers = [];
}

function scopedWorkspaceCss(): string {
  const marker = '[data-nsp-file-cabinet-editor-layout]';
  return FILE_CABINET_EDITOR_WORKSPACE_CSS.replace(/^(\s*)([.#]nsp-file-cabinet-editor)/gm, `$1${marker}$2`);
}

function ensureFileCabinetEditorBridge(doc: Document): NativeStyleBridge {
  if (activeNativeBridge && activeContentDocument === doc) return activeNativeBridge;
  activeNativeBridge?.destroy();
  activeNativeBridge = createNativeStyleBridge({
    moduleId: 'file-cabinet-editor-layout',
    document: doc,
    css: scopedWorkspaceCss(),
  });
  return activeNativeBridge;
}

function sameSurface(left: EditorSurface, right: EditorSurface): boolean {
  return left.editor === right.editor
    && left.host === right.host
    && left.wrapper === right.wrapper
    && left.heightBridges.length === right.heightBridges.length
    && left.heightBridges.every((bridge, index) => bridge === right.heightBridges[index])
    && left.codeWidget === right.codeWidget;
}

function cleanupRenderedEditorLayout(): void {
  if (activeSurface) restoreSurface(activeSurface);
  activeSurface = null;
  clearCurrentRuntimeClones(activeContentDocument);
  activeNativeBridge?.destroy();
  activeNativeBridge = null;
}

function useContentDocument(nextDocument: Document): void {
  if (activeContentDocument === nextDocument) return;
  cleanupRenderedEditorLayout();
  activeContentDocument = nextDocument;
}

function sourceCode(surface: EditorSurface): string {
  return typeof surface.editor.value === 'string' ? surface.editor.value : '';
}

export function render(currentUrl: string = activeUrl): void {
  if (!isFileCabinetScriptEditorPage(currentUrl)) {
    cleanupRenderedEditorLayout();
    return;
  }

  prepareDocument(activeContentDocument);
  const nextSurface = findEditorSurface(activeContentDocument);
  if (!nextSurface) {
    cleanupRenderedEditorLayout();
    return;
  }

  if (activeSurface && !sameSurface(activeSurface, nextSurface)) {
    restoreSurface(activeSurface);
    activeSurface = null;
    stripClonedRuntimeState(nextSurface);
  }
  if (!activeSurface) {
    stripClonedRuntimeState(nextSurface);
    activeSurface = nextSurface;
    decorateSurface(activeSurface, ensureFileCabinetEditorBridge(activeContentDocument));
  }

  const nativeBridge = ensureFileCabinetEditorBridge(activeContentDocument);
  applyLayout(activeSurface, state.layout);
  activeSurface.panel = createOrUpdatePanel(
    activeSurface.host,
    state,
    {
      onDependenciesExpandedChange(expanded) {
        state.dependenciesExpanded = expanded;
        render(currentUrl);
      },
      onLayoutChange(layout) {
        state.layout = layout;
        render(currentUrl);
      },
    },
    () => sourceCode(activeSurface as EditorSurface),
    activeSignal,
  );
  activeSurface.panel.setAttribute(RUNTIME_ATTRIBUTE, runtimeToken);
  for (const element of [activeSurface.panel, ...activeSurface.panel.querySelectorAll<HTMLElement>('*')]) {
    nativeBridge.mark(element);
  }
}

function resolveEditorContentTarget(context: FeatureContext): FeatureContentTarget {
  const target = resolveFeatureContentTarget(
    context,
    document,
    isFileCabinetScriptEditorPath,
  );
  const hostDocument = context.uiAdapter?.hostDocument;
  const classicFrame = hostDocument?.getElementById('classicIframe') as HTMLIFrameElement | null;
  if (!classicFrame || classicFrame.tagName !== 'IFRAME') return target;
  try {
    const frameUrl = classicFrame.getAttribute('src') || classicFrame.src;
    const frameDocument = classicFrame.contentDocument;
    if (frameDocument && isFileCabinetScriptEditorPage(frameUrl)) {
      return { ...target, contentDocument: frameDocument };
    }
  } catch {
    // A protected frame keeps the adapter-provided content document.
  }
  return target;
}

function mountFromContext(context: FeatureContext, force = false): boolean {
  const target = resolveEditorContentTarget(context);
  const documentChanged = activeContentDocument !== target.contentDocument;
  useContentDocument(target.contentDocument);
  activeUrl = target.expectedUrl;
  activeSignal = context.scope?.signal;

  const candidate = isFileCabinetScriptEditorPage(activeUrl)
    ? findEditorSurface(activeContentDocument)
    : null;
  if (
    force
    || documentChanged
    || !activeSurface
    || !candidate
    || !sameSurface(activeSurface, candidate)
  ) {
    render(activeUrl);
  }
  return Boolean(activeSurface?.codeWidget);
}

function registerScopedCleanup(context: FeatureContext): void {
  const ownedSignal = context.scope?.signal;
  context.scope?.add(() => {
    if (activeSignal === ownedSignal) cleanupRenderedEditorLayout();
  });
}

function scheduleLateMountRetries(context: FeatureContext): void {
  const scope = context.scope;
  if (!scope || scope.signal.aborted) return;
  let complete = false;
  for (const delay of LATE_MOUNT_RETRY_DELAYS) {
    scope.timeout(() => {
      if (complete || scope.signal.aborted) return;
      complete = mountFromContext(context);
    }, delay);
  }
}

const entry: FeatureEntry = {
  onEnable(context) {
    state = { dependenciesExpanded: false, layout: 'page' };
    mountFromContext(context, true);
    registerScopedCleanup(context);
  },
  onPageLoad(context) {
    const complete = mountFromContext(context, true);
    registerScopedCleanup(context);
    if (!complete) scheduleLateMountRetries(context);
  },
  onDisable() {
    activeSignal = undefined;
    cleanupRenderedEditorLayout();
  },
};

export function applyFileCabinetEditorLayout(
  doc: Document = document,
  url: string = location.href,
  layout: EditorLayoutMode = 'page',
): boolean {
  useContentDocument(doc);
  activeUrl = url;
  activeSignal = undefined;
  state = {
    dependenciesExpanded: false,
    layout: normalizeEditorLayoutMode(layout),
  };
  render(url);
  return isFileCabinetScriptEditorPage(url) && activeSurface !== null;
}

export default entry;
