import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { watchLocationChanges } from '../../core/navigation/location-change-watcher';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { OVERLAY_LANE, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus, redwoodPrimitiveCss, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { formatNumber, getLocaleSnapshot, subscribeToLocale, t, translate } from '../../ui/i18n';

const OWNER = 'file-cabinet-drag-drop';
const DROP_ZONE_ID = 'pt-file-cabinet-drop-zone';
const FOLDER_PATH = '/app/common/media/mediaitemfolders.nl';
const OTHER_OWNED = '[data-nsp-overlay-owner], [data-nsp-injected], [data-nsp-shadow-surface], [data-pt-active-explorer="true"]';
const NATIVE_DROP_TARGET = 'input, textarea, select, button, a, label, [contenteditable]:not([contenteditable="false"]), [ondrop], [ondragover], [dropzone]';
export const FILE_CABINET_LOCAL_PREVIEW_LIMIT = 100;

const css = `${redwoodPrimitiveCss}
  :host { position:fixed; right:var(--nsp-rds-space-lg); bottom:var(--nsp-rds-space-lg); width:min(420px, calc(100vw - 32px)); pointer-events:none; }
  .nsp-file-drop { box-sizing:border-box; pointer-events:auto; display:grid; gap:var(--nsp-rds-space-md); padding:var(--nsp-rds-space-lg); max-height:calc(100vh - 144px); overflow:auto; color:var(--nsp-rds-text-primary); background:var(--nsp-rds-surface-base); border:1px solid var(--nsp-rds-border-divider); border-radius:var(--nsp-rds-radius-lg); box-shadow:var(--nsp-rds-shadow-md); font:var(--nsp-rds-type-body); }
  .nsp-file-drop .nsp-file-drop-heading { display:flex; gap:var(--nsp-rds-space-sm); align-items:center; justify-content:space-between; }
  .nsp-file-drop .nsp-file-drop-title { margin:0; font:var(--nsp-rds-type-subsection-title); }
  .nsp-file-drop .nsp-file-drop-instruction { margin:0; padding:var(--nsp-rds-space-lg); border:2px dashed var(--nsp-rds-border-selected); border-radius:var(--nsp-rds-radius-md); background:var(--nsp-rds-surface-info); }
  .nsp-file-drop .nsp-file-drop-actions { display:flex; flex-wrap:wrap; gap:var(--nsp-rds-space-sm); }
  .nsp-file-drop .nsp-file-drop-note { margin:0; color:var(--nsp-rds-text-secondary); font:var(--nsp-rds-type-caption); }
  .nsp-file-drop .nsp-file-drop-table { border-collapse:collapse; width:100%; table-layout:fixed; font:var(--nsp-rds-type-body); }
  .nsp-file-drop .nsp-file-drop-table th, .nsp-file-drop .nsp-file-drop-table td { padding:var(--nsp-rds-space-xs); text-align:left; vertical-align:top; overflow-wrap:anywhere; border-bottom:1px solid var(--nsp-rds-border-divider); }
  .nsp-file-drop .nsp-file-drop-table th { font:var(--nsp-rds-type-body-strong); }
  .nsp-file-drop .nsp-file-drop-table caption { text-align:left; padding-block:var(--nsp-rds-space-xs); font:var(--nsp-rds-type-caption); }
  .nsp-file-drop .nsp-rds-field input { min-width:0; max-width:100%; }
  .nsp-file-drop .nsp-rds-button { min-height:var(--nsp-rds-space-7xl); }
  .nsp-file-drop .nsp-rds-button[data-icon-only="true"] { width:var(--nsp-rds-space-7xl); height:var(--nsp-rds-space-7xl); }
  .nsp-file-drop [hidden] { display:none; }
`;

interface LocalFileMetadata { name: string; size: number }
interface MountedPreview {
  url: string;
  document: Document;
  parentScope: FeatureContext['scope'];
  isCurrent(): boolean;
  show(): void;
  dispose(): void;
}
interface PreviewController {
  readonly hostDocument: Document;
  readonly scope: LifecycleScope;
  reconcile(): MountedPreview | undefined;
  show(): void;
  dispose(): Promise<void>;
}
let active: MountedPreview | undefined;
let controller: PreviewController | undefined;

function isFolderUrl(url: string, base: string): boolean {
  return resolveSameOriginNetSuiteHttpsUrl(url, base)?.pathname.toLowerCase() === FOLDER_PATH;
}

function isVisible(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.hasAttribute('inert')) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function isFileTransfer(event: DragEvent): boolean {
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  // Protected drag mode exposes types/items, not File objects, before drop.
  return Array.from(transfer.types ?? []).includes('Files')
    || Array.from(transfer.items ?? []).some((item) => item.kind === 'file')
    || Boolean(transfer.files?.length);
}

function cleanup(parentScope?: FeatureContext['scope']): void {
  if (parentScope && active?.parentScope !== parentScope) return;
  active?.dispose();
  active = undefined;
}

function mount(context: FeatureContext, onInvalidated: () => void = cleanup): MountedPreview | undefined {
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const target = resolveFeatureContentTarget(context, hostDocument, (path) => path.toLowerCase() === FOLDER_PATH);
  if (context.scope?.signal.aborted || !isFolderUrl(target.expectedUrl, context.url)) { cleanup(); return undefined; }
  if (active?.url === context.url && active.document === target.contentDocument && active.parentScope === context.scope && active.isCurrent()) return active;
  cleanup();

  const surface = createShadowSurface({
    document: hostDocument,
    owner: 'file-cabinet-drag-drop',
    slot: 'drop-zone',
    layer: OVERLAY_LAYER.overlay,
    lane: OVERLAY_LANE.free,
    css,
    onRequestClose: () => clearAndHide(),
  });
  surface.host.hidden = true;
  const root = hostDocument.createElement('section');
  root.className = 'nsp-rds-scope nsp-file-drop';
  root.dataset.testid = 'file-drop-preview';
  root.setAttribute('aria-labelledby', 'nsp-file-drop-title');
  const heading = hostDocument.createElement('header');
  heading.className = 'nsp-file-drop-heading';
  const title = hostDocument.createElement('h2');
  title.id = 'nsp-file-drop-title';
  title.className = 'nsp-file-drop-title';
  const close = createRedwoodButton(hostDocument, { icon: 'close', iconOnly: true, label: '', variant: 'ghost' });
  close.dataset.testid = 'file-drop-close';
  heading.append(title, close);
  const dropZone = hostDocument.createElement('p');
  dropZone.id = DROP_ZONE_ID;
  dropZone.className = 'nsp-file-drop-instruction';
  const localOnly = hostDocument.createElement('p');
  localOnly.className = 'nsp-file-drop-note';
  const chooser = hostDocument.createElement('input');
  chooser.type = 'file';
  chooser.multiple = true;
  chooser.dataset.testid = 'file-drop-choose';
  const chooserField = createRedwoodField(hostDocument, { control: chooser, label: '' });
  const status = createRedwoodStatus(hostDocument);
  status.element.dataset.testid = 'file-drop-status';
  const table = hostDocument.createElement('table');
  table.className = 'nsp-file-drop-table';
  const caption = table.createCaption();
  const head = table.createTHead().insertRow();
  const nameHeader = hostDocument.createElement('th');
  const sizeHeader = hostDocument.createElement('th');
  nameHeader.scope = sizeHeader.scope = 'col';
  head.append(nameHeader, sizeHeader);
  const body = table.createTBody();
  const actions = hostDocument.createElement('div');
  actions.className = 'nsp-file-drop-actions';
  const clear = createRedwoodButton(hostDocument, { icon: 'close', label: '', variant: 'ghost' });
  clear.dataset.testid = 'file-drop-clear';
  const native = createRedwoodButton(hostDocument, { icon: 'search', label: '', variant: 'ghost' });
  native.dataset.testid = 'file-drop-native';
  actions.append(clear, native);
  const nativeNote = hostDocument.createElement('p');
  nativeNote.className = 'nsp-file-drop-note';
  root.append(heading, dropZone, localOnly, chooserField.element, status.element, table, actions, nativeNote);
  surface.root.append(root);
  let files: LocalFileMetadata[] = [];
  let excessCount = 0;
  let disposed = false;
  const session = createInspectionPanelSession(root, context, OWNER, () => {
    dispose();
    onInvalidated();
  });
  const documents = new Set([hostDocument, target.contentDocument]);
  const explorerActive = () => Array.from(documents).some((doc) => Boolean(doc.querySelector(
    '[data-pt-active-explorer="true"], [data-nsp-overlay-owner="file-cabinet-explorer"], [data-nsp-shadow-surface="file-cabinet-explorer"]',
  )));
  const uploadActive = () => Array.from(documents).some((doc) => Boolean(doc.querySelector(
    '#filing-cabinet-drop-zone, [data-nsp-overlay-owner="filing-cabinet-upload"]',
  )));
  const nativeChooser = (): HTMLInputElement | undefined => {
    const candidates = Array.from(target.contentDocument.querySelectorAll<HTMLInputElement>('input[type="file"]'))
      .filter((input) => !input.closest(OTHER_OWNED) && !input.disabled && isVisible(input));
    return candidates.length === 1 ? candidates[0] : undefined;
  };
  function current(): boolean {
    return !disposed
      && session.isCurrent()
      && isFolderUrl(session.target.liveUrl(), context.url);
  }
  function clearAndHide(): void {
    if (!current()) return;
    files = []; excessCount = 0; chooser.value = ''; body.replaceChildren();
    update(); surface.host.hidden = true;
  }
  function update(): void {
    if (disposed) return;
    root.lang = getLocaleSnapshot().language;
    title.textContent = t('fileCabinetDropTitle', 'Local file preview');
    dropZone.textContent = t('fileCabinetDropInstruction', 'Drop files here to preview their names and sizes.');
    localOnly.textContent = t('fileCabinetDropLocalOnly', 'No files are uploaded or sent. Use NetSuite’s native upload workflow to add files.');
    chooserField.element.querySelector('.nsp-rds-field-label')!.textContent = t('fileCabinetDropChoose', 'Choose files locally');
    setRedwoodButtonLabel(close, t('fileCabinetDropClose', 'Close local preview'));
    close.title = close.getAttribute('aria-label') ?? '';
    setRedwoodButtonLabel(clear, t('fileCabinetDropClear', 'Clear preview'));
    setRedwoodButtonLabel(native, t('fileCabinetDropNative', 'Show native file chooser'));
    caption.textContent = t('fileCabinetDropCaption', 'Local file names and sizes');
    nameHeader.textContent = t('fileCabinetDropName', 'File name');
    sizeHeader.textContent = t('fileCabinetDropSize', 'Size');
    status.setText(excessCount > 0
      ? translate('fileCabinetDropLimit', { fallback: 'Preview limited to {limit} files. {excess} additional files are not listed; nothing was sent.', params: { excess: formatNumber(excessCount), limit: FILE_CABINET_LOCAL_PREVIEW_LIMIT } })
      : files.length ? translate('fileCabinetDropCount', { fallback: '{count} local files shown.', params: { count: formatNumber(files.length) } })
        : t('fileCabinetDropEmpty', 'No local files selected.'));
    status.setTone(excessCount > 0 ? 'warning' : 'neutral');
    table.hidden = files.length === 0;
    clear.disabled = files.length === 0;
    native.hidden = !nativeChooser();
    nativeNote.hidden = !native.hidden;
    nativeNote.textContent = t('fileCabinetDropNativeUnavailable', 'No unique visible native file chooser was found on this page.');
    const rows = Array.from(body.querySelectorAll<HTMLTableRowElement>('tr'));
    for (let index = 0; index < files.length; index += 1) {
      const sizeCell = rows[index]?.cells.item(1);
      if (sizeCell) sizeCell.textContent = translate('fileCabinetDropBytes', { fallback: '{size} bytes', params: { size: formatNumber(files[index].size) } });
    }
  }
  function receive(list: FileList): void {
    if (!current() || explorerActive() || !list.length) return;
    // Metadata only: no File retention, directory traversal, native input or request.
    files = [];
    for (let index = 0; index < Math.min(list.length, FILE_CABINET_LOCAL_PREVIEW_LIMIT); index += 1) {
      const file = list.item(index);
      if (file) files.push({ name: file.name, size: file.size });
    }
    excessCount = Math.max(0, list.length - FILE_CABINET_LOCAL_PREVIEW_LIMIT);
    chooser.value = '';
    body.replaceChildren();
    for (const file of files) { const row = body.insertRow(); row.insertCell().textContent = file.name; row.insertCell(); }
    surface.host.hidden = false;
    update();
  }
  function excluded(event: Event): boolean {
    const path = event.composedPath();
    if (path.includes(surface.host) || path.includes(root)) return false;
    return path.some((node) => node && 'nodeType' in node && (node as Node).nodeType === 1 && (
      (node as Element).matches(`${OTHER_OWNED}, ${NATIVE_DROP_TARGET}, #filing-cabinet-drop-zone`)
      || Boolean((node as Element).closest('form')?.querySelector('input[type="file"]'))
    ));
  }
  const onDragEnter = (event: Event) => {
    if (!current() || event.defaultPrevented || !isFileTransfer(event as DragEvent) || explorerActive() || uploadActive() || excluded(event)) return;
    surface.host.hidden = false;
    update();
  };
  const onDragOver = (event: Event) => {
    // Only the explicit owned zone accepts files; no document/window cancellation.
    if (!current() || explorerActive() || event.defaultPrevented || !isFileTransfer(event as DragEvent)) return;
    event.preventDefault();
  };
  const onDrop = (event: Event) => {
    if (!current() || explorerActive() || event.defaultPrevented) return;
    const transfer = (event as DragEvent).dataTransfer;
    if (!transfer?.files.length) return;
    event.preventDefault();
    receive(transfer.files);
  };
  session.scope.listen(dropZone, 'dragover', onDragOver);
  session.scope.listen(dropZone, 'drop', onDrop);
  session.scope.listen(chooser, 'change', () => { if (chooser.files) receive(chooser.files); });
  session.scope.listen(clear, 'click', () => { if (current()) { files = []; excessCount = 0; body.replaceChildren(); chooser.value = ''; update(); } });
  session.scope.listen(close, 'click', clearAndHide);
  session.scope.listen(native, 'click', () => {
    if (!current() || explorerActive()) return;
    const input = nativeChooser();
    if (!input) { update(); return; }
    input.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    input.focus({ preventScroll: true });
    surface.host.hidden = true;
  });
  for (const doc of documents) {
    if (doc.defaultView) {
      session.scope.listen(doc.defaultView, 'dragenter', onDragEnter);
      session.scope.listen(doc.defaultView, 'dragend', () => { if (!files.length) surface.host.hidden = true; });
      session.scope.listen(doc.defaultView, 'dragleave', (event) => {
        if (!(event as DragEvent).relatedTarget && event.target === doc.documentElement && !files.length) surface.host.hidden = true;
      });
    }
  }
  session.scope.add(subscribeToLocale(() => { if (current()) update(); }));
  session.scope.add(() => {
    disposed = true; files = []; excessCount = 0; chooser.value = ''; body.replaceChildren();
    chooser.disabled = clear.disabled = close.disabled = native.disabled = true;
    surface.destroy();
  });
  function dispose(): void {
    if (disposed) return;
    session.dispose();
    surface.destroy();
  }
  const mounted: MountedPreview = {
    url: context.url, document: target.contentDocument, parentScope: context.scope,
    isCurrent: current, dispose,
    show() { if (current() && !explorerActive()) { update(); surface.host.hidden = false; chooser.focus({ preventScroll: true }); } },
  };
  active = mounted;
  update();
  if (!current()) dispose();
  return disposed ? undefined : mounted;
}

function readObservableUrl(hostDocument: Document): string | undefined {
  try {
    const href = hostDocument.location?.href;
    return href && href !== 'about:blank' ? href : undefined;
  } catch {
    return undefined;
  }
}

function startController(context: FeatureContext): PreviewController | undefined {
  const hostDocument = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
  if (context.scope?.signal.aborted) return undefined;
  if (controller?.hostDocument === hostDocument && !controller.scope.signal.aborted) {
    controller.reconcile();
    return controller;
  }
  void controller?.dispose();

  const enabledScope = new LifecycleScope();
  const hostWindow = hostDocument.defaultView;
  let scheduled = false;
  let watchedContentDocument: Document | undefined;
  let watchedContentWindow: Window | undefined;
  let unwatchContent: (() => void) | undefined;
  let created!: PreviewController;
  const schedule = (): void => {
    if (scheduled || enabledScope.signal.aborted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!enabledScope.signal.aborted) created.reconcile();
    });
  };
  created = {
    hostDocument,
    scope: enabledScope,
    reconcile(): MountedPreview | undefined {
      if (enabledScope.signal.aborted) return undefined;
      const hostUrl = readObservableUrl(hostDocument);
      if (!hostUrl || !resolveSameOriginNetSuiteHttpsUrl(hostUrl, hostUrl)) {
        cleanup(enabledScope);
        return undefined;
      }
      const pageContext = resolveNetSuitePageContext(hostDocument, { hostUrl });
      const uiAdapter = resolveNetSuiteUiAdapter(hostDocument, pageContext);
      const contentDocument = uiAdapter.contentDocument;
      const nextContentWindow = contentDocument.defaultView ?? undefined;
      if (contentDocument !== watchedContentDocument || nextContentWindow !== watchedContentWindow) {
        unwatchContent?.();
        watchedContentDocument = contentDocument;
        watchedContentWindow = nextContentWindow;
        unwatchContent = nextContentWindow && nextContentWindow !== hostWindow
          ? watchLocationChanges(schedule, {
              target: nextContentWindow,
              readUrl: () => readObservableUrl(contentDocument) ?? '',
            })
          : undefined;
      }
      return mount({ ...context, url: hostUrl, pageContext, uiAdapter, scope: enabledScope }, schedule);
    },
    show(): void {
      created.reconcile()?.show();
    },
    async dispose(): Promise<void> {
      if (!enabledScope.signal.aborted) await enabledScope.dispose();
      if (controller === created) controller = undefined;
    },
  };
  controller = created;
  enabledScope.add(() => cleanup(enabledScope));
  enabledScope.add(() => {
    unwatchContent?.();
    unwatchContent = undefined;
    watchedContentDocument = undefined;
    watchedContentWindow = undefined;
  });
  context.scope?.add(() => created.dispose());
  if (hostWindow) {
    enabledScope.add(watchLocationChanges(schedule, {
      target: hostWindow,
      readUrl: () => readObservableUrl(hostDocument) ?? '',
    }));
  }
  enabledScope.listen(hostDocument, 'load', (event) => {
    if ((event.target as Element | null)?.tagName === 'IFRAME') schedule();
  }, true);
  created.reconcile();
  return created;
}

const entry: FeatureEntry = {
  onEnable(context) { startController(context); },
  onPageLoad(context) { startController(context)?.reconcile(); },
  onAction(context) { startController(context)?.show(); },
  async onDisable() {
    const current = controller;
    controller = undefined;
    await current?.dispose();
    cleanup();
  },
};
export default entry;
