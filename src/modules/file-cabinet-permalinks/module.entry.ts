import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import {
  createRedwoodButton,
  createRedwoodField,
  createRedwoodStatus,
  redwoodPrimitiveCss,
  type RedwoodStatus,
} from '../../core/ui-kit/redwood-primitives';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { applySharedShadowStyles } from '../../core/ui-kit/shared-shadow-styles';
import { OVERLAY_LANE } from '../../core/ui-kit/overlay-layer-manager';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { getLocaleSnapshot, initializeLocale, translate, type MessageKey } from '../../ui/i18n';

const OWNER = 'file-cabinet-permalinks';
const INJECTED_ATTR = 'data-nsp-injected';
const BADGE_ATTR = 'data-nsp-fc-permalink';

const CSS = `${redwoodPrimitiveCss}
  :host { all: initial; display: inline-block; vertical-align: middle; }
  .nsp-fc-btn { min-height: 24px; padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); font: var(--nsp-rds-type-badge); gap: var(--nsp-rds-space-xs); margin-inline-start: var(--nsp-rds-space-xs); }
  .nsp-fc-icon-btn { min-height: 20px; width: 20px; padding: 2px; border-radius: var(--nsp-rds-radius-sm); margin-inline-start: var(--nsp-rds-space-xs); }
  .nsp-fc-panel { display: grid; gap: var(--nsp-rds-space-md); font: var(--nsp-rds-type-body); color: var(--nsp-rds-color-text); }
  .nsp-fc-section { display: grid; gap: var(--nsp-rds-space-xs); padding: var(--nsp-rds-space-sm); border: 1px solid var(--nsp-rds-border-divider); border-radius: var(--nsp-rds-radius-md); background: var(--nsp-rds-color-surface); }
  .nsp-fc-section-title { font: var(--nsp-rds-type-body-strong); }
  .nsp-fc-link-row { display: flex; align-items: center; justify-content: space-between; gap: var(--nsp-rds-space-sm); word-break: break-all; font: var(--nsp-rds-type-code); font-size: 11px; padding: var(--nsp-rds-space-xs); background: var(--nsp-rds-color-surface-hover); border-radius: var(--nsp-rds-radius-sm); }
  .nsp-fc-link-url { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .nsp-fc-lookup-bar { display: flex; gap: var(--nsp-rds-space-sm); align-items: flex-end; }
  .nsp-fc-lookup-input { flex: 1; }
`;

export interface FileCabinetContext {
  type: 'file-record' | 'folder-record' | 'folder-list' | 'unknown';
  fileId?: string;
  folderId?: string;
}

export function getFileDirectPermalink(fileId: string | number, origin: string = (typeof location !== 'undefined' ? location.origin : '')): string {
  const clean = encodeURIComponent(String(fileId).trim());
  return `${origin}/core/media/media.nl?id=${clean}`;
}

export function getFileRecordPermalink(fileId: string | number, origin: string = (typeof location !== 'undefined' ? location.origin : '')): string {
  const clean = encodeURIComponent(String(fileId).trim());
  return `${origin}/app/common/media/mediaitem.nl?id=${clean}`;
}

export function getFolderPermalink(folderId: string | number, origin: string = (typeof location !== 'undefined' ? location.origin : '')): string {
  const clean = encodeURIComponent(String(folderId).trim());
  return `${origin}/app/common/media/mediaitemfolders.nl?folder=${clean}`;
}

export function getFolderRecordPermalink(folderId: string | number, origin: string = (typeof location !== 'undefined' ? location.origin : '')): string {
  const clean = encodeURIComponent(String(folderId).trim());
  return `${origin}/app/common/media/mediaitemfolder.nl?id=${clean}`;
}

export function extractFileCabinetContext(urlStr: string, doc?: Document): FileCabinetContext {
  let parsed: URL;
  try {
    const base = doc?.location?.href ?? (typeof location !== 'undefined' ? location.href : 'https://system.netsuite.com');
    parsed = new URL(urlStr, base);
  } catch {
    return { type: 'unknown' };
  }

  const path = parsed.pathname.toLowerCase();

  // File record page
  if (path.includes('/mediaitem.nl')) {
    const id = parsed.searchParams.get('id')
      || doc?.querySelector<HTMLInputElement>('input#id, input[name="id"]')?.value;
    if (id && /^\d+$/.test(id.trim())) {
      return { type: 'file-record', fileId: id.trim() };
    }
    return { type: 'file-record' };
  }

  // Folder record page
  if (path.includes('/mediaitemfolder.nl')) {
    const id = parsed.searchParams.get('id')
      || doc?.querySelector<HTMLInputElement>('input#id, input[name="id"]')?.value;
    if (id && /^-?\d+$/.test(id.trim())) {
      return { type: 'folder-record', folderId: id.trim() };
    }
    return { type: 'folder-record' };
  }

  // Folder listing page
  if (path.includes('/mediaitemfolders.nl')) {
    const folder = parsed.searchParams.get('folder')
      || doc?.querySelector<HTMLInputElement>('input#folder, input[name="folder"]')?.value;
    if (folder && /^-?\d+$/.test(folder.trim())) {
      return { type: 'folder-list', folderId: folder.trim() };
    }
    return { type: 'folder-list' };
  }

  return { type: 'unknown' };
}

interface ToastSession {
  surface?: ShadowSurface;
  status?: RedwoodStatus;
  timer?: ReturnType<typeof setTimeout>;
}

const activeToasts = new WeakMap<Document, ToastSession>();

async function copyWithToast(
  text: string,
  doc: Document,
  signal?: AbortSignal,
): Promise<void> {
  let toastSession = activeToasts.get(doc);
  if (!toastSession) {
    toastSession = {};
    activeToasts.set(doc, toastSession);
  }

  try {
    await copyTextToClipboard(text, doc, { signal, timeoutMs: 5000, allowFallback: false });
    if (signal?.aborted) return;

    clearTimeout(toastSession.timer);
    toastSession.surface?.destroy();
    toastSession.surface = createShadowSurface({
      document: doc,
      owner: OWNER,
      slot: 'fc-permalink-toast',
      lane: OVERLAY_LANE.bottomCenter,
      css: CSS,
    });
    toastSession.status = createRedwoodStatus(doc);
    toastSession.status.setTone('success');
    toastSession.status.setText(translate('fileCabinetCopiedLink', { params: { url: text } }));
    toastSession.surface.root.append(toastSession.status.element);

    toastSession.timer = setTimeout(() => {
      toastSession?.surface?.destroy();
      if (toastSession) {
        toastSession.surface = undefined;
        toastSession.status = undefined;
      }
    }, 3000);
  } catch {
    if (signal?.aborted) return;
    clearTimeout(toastSession.timer);
    toastSession.surface?.destroy();
    toastSession.surface = createShadowSurface({
      document: doc,
      owner: OWNER,
      slot: 'fc-permalink-toast',
      lane: OVERLAY_LANE.bottomCenter,
      css: CSS,
    });
    toastSession.status = createRedwoodStatus(doc);
    toastSession.status.setTone('danger');
    toastSession.status.setText(translate('fileCabinetCopyFailed'));
    toastSession.surface.root.append(toastSession.status.element);

    toastSession.timer = setTimeout(() => {
      toastSession?.surface?.destroy();
      if (toastSession) {
        toastSession.surface = undefined;
        toastSession.status = undefined;
      }
    }, 3000);
  }
}

function createInjectedHost(doc: Document): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement('span');
  host.setAttribute(INJECTED_ATTR, OWNER);
  host.setAttribute(BADGE_ATTR, '1');
  const root = host.attachShadow({ mode: 'open' });
  applySharedShadowStyles(root, CSS);
  return { host, root };
}

interface RuntimeSession {
  controller: AbortController;
  disposers: (() => void)[];
}

let activeSession: RuntimeSession | undefined;

function injectFileRecordButton(doc: Document, fileId: string, signal: AbortSignal): void {
  const existing = doc.querySelector(`[${BADGE_ATTR}="file-record"]`);
  if (existing) return;

  const target = doc.querySelector('#fileUrl, a[target="fldUrlWindow"], a[href*="/core/media/media.nl"], #name_fs, .uir-page-title');
  if (!target) return;

  const { host, root } = createInjectedHost(doc);
  host.setAttribute(BADGE_ATTR, 'file-record');

  const btn = createRedwoodButton(doc, {
    label: translate('fileCabinetCopyDirectLink'),
    icon: 'link',
    className: 'nsp-fc-btn nsp-rds-scope',
  });
  btn.title = translate('fileCabinetCopyDirectLink');
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const url = getFileDirectPermalink(fileId, doc.location?.origin ?? location.origin);
    void copyWithToast(url, doc, signal);
  });

  root.append(btn);
  target.parentElement?.insertBefore(host, target.nextSibling);
}

function injectFolderRecordButton(doc: Document, folderId: string, signal: AbortSignal): void {
  const existing = doc.querySelector(`[${BADGE_ATTR}="folder-record"]`);
  if (existing) return;

  const target = doc.querySelector('#name_fs, .uir-page-title, #main_form');
  if (!target) return;

  const { host, root } = createInjectedHost(doc);
  host.setAttribute(BADGE_ATTR, 'folder-record');

  const btn = createRedwoodButton(doc, {
    label: translate('fileCabinetCopyFolderLink'),
    icon: 'link',
    className: 'nsp-fc-btn nsp-rds-scope',
  });
  btn.title = translate('fileCabinetCopyFolderLink');
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const url = getFolderPermalink(folderId, doc.location?.origin ?? location.origin);
    void copyWithToast(url, doc, signal);
  });

  root.append(btn);
  target.parentElement?.insertBefore(host, target.nextSibling);
}

function injectFolderListButtons(doc: Document, folderId: string | undefined, signal: AbortSignal): void {
  // 1. Current folder button in header
  if (folderId && !doc.querySelector(`[${BADGE_ATTR}="folder-list-hdr"]`)) {
    const header = doc.getElementById('medialisthdr_t') || doc.querySelector('.uir-page-title');
    if (header) {
      const { host, root } = createInjectedHost(doc);
      host.setAttribute(BADGE_ATTR, 'folder-list-hdr');

      const btn = createRedwoodButton(doc, {
        label: translate('fileCabinetCopyFolderLink'),
        icon: 'link',
        className: 'nsp-fc-btn nsp-rds-scope',
      });
      btn.title = translate('fileCabinetCopyFolderLink');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const url = getFolderPermalink(folderId, doc.location?.origin ?? location.origin);
        void copyWithToast(url, doc, signal);
      });

      root.append(btn);
      header.append(host);
    }
  }

  // 2. Table rows
  const rows = doc.querySelectorAll<HTMLTableRowElement>('tr.uir-list-row-tr, #div__body tr');
  const origin = doc.location?.origin ?? location.origin;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.querySelector(`[${BADGE_ATTR}]`)) continue;

    // Check for folder link
    const folderLink = row.querySelector<HTMLAnchorElement>('a[href*="mediaitemfolders.nl?folder="], a[href*="mediaitemfolder.nl?id="]');
    if (folderLink) {
      const href = folderLink.getAttribute('href') || '';
      const match = /[?&](?:folder|id)=(-?\d+)/.exec(href);
      if (match) {
        const rowFolderId = match[1];
        const { host, root } = createInjectedHost(doc);
        host.setAttribute(BADGE_ATTR, `row-folder-${rowFolderId}`);

        const btn = createRedwoodButton(doc, {
          label: translate('fileCabinetCopyFolderLink'),
          icon: 'link',
          className: 'nsp-fc-icon-btn nsp-rds-scope',
        });
        btn.title = translate('fileCabinetCopyFolderLink');
        btn.setAttribute('aria-label', translate('fileCabinetCopyFolderLink'));
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          void copyWithToast(getFolderPermalink(rowFolderId, origin), doc, signal);
        });

        root.append(btn);
        folderLink.parentElement?.insertBefore(host, folderLink.nextSibling);
        continue;
      }
    }

    // Check for file link
    const fileLink = row.querySelector<HTMLAnchorElement>('a[href*="/core/media/media.nl"], a[href*="/mediaitem.nl?id="]');
    if (fileLink) {
      const href = fileLink.getAttribute('href') || '';
      const match = /[?&]id=(\d+)/.exec(href);
      if (match) {
        const rowFileId = match[1];
        const { host, root } = createInjectedHost(doc);
        host.setAttribute(BADGE_ATTR, `row-file-${rowFileId}`);

        const btn = createRedwoodButton(doc, {
          label: translate('fileCabinetCopyDirectLink'),
          icon: 'link',
          className: 'nsp-fc-icon-btn nsp-rds-scope',
        });
        btn.title = translate('fileCabinetCopyDirectLink');
        btn.setAttribute('aria-label', translate('fileCabinetCopyDirectLink'));
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          void copyWithToast(getFileDirectPermalink(rowFileId, origin), doc, signal);
        });

        root.append(btn);
        fileLink.parentElement?.insertBefore(host, fileLink.nextSibling);
      }
    }
  }
}

function reconcilePage(doc: Document, signal: AbortSignal, urlStr: string): void {
  if (signal.aborted) return;
  const fcContext = extractFileCabinetContext(urlStr, doc);

  switch (fcContext.type) {
    case 'file-record':
      if (fcContext.fileId) injectFileRecordButton(doc, fcContext.fileId, signal);
      break;
    case 'folder-record':
      if (fcContext.folderId) injectFolderRecordButton(doc, fcContext.folderId, signal);
      break;
    case 'folder-list':
      injectFolderListButtons(doc, fcContext.folderId, signal);
      break;
    default:
      break;
  }
}

function startRuntime(context: FeatureContext): void {
  stopRuntime();
  if (context.scope?.signal.aborted) return;

  const doc = context.uiAdapter?.contentDocument ?? context.uiAdapter?.hostDocument ?? document;
  const controller = new AbortController();
  const disposers: (() => void)[] = [];

  activeSession = {
    controller,
    disposers,
  };

  void initializeLocale().catch(() => {});

  const abort = () => stopRuntime();
  context.scope?.signal.addEventListener('abort', abort, { once: true });
  disposers.push(() => context.scope?.signal.removeEventListener('abort', abort));

  reconcilePage(doc, controller.signal, context.url);

  // Subscribe to mutations for pagination or dynamic tree changes
  if (doc.documentElement) {
    const unsub = subscribeDomMutations(
      `${OWNER}:dom-mutations`,
      () => {
        if (!controller.signal.aborted) {
          reconcilePage(doc, controller.signal, context.url);
        }
      },
      doc.documentElement,
    );
    disposers.push(unsub);
  }

  context.reportState?.('running');
}

function stopRuntime(): void {
  if (!activeSession) return;
  const session = activeSession;
  activeSession = undefined;

  session.controller.abort();
  for (const dispose of session.disposers.splice(0).reverse()) {
    dispose();
  }

  // Remove injected DOM elements
  if (typeof document !== 'undefined') {
    const injected = document.querySelectorAll(`[${INJECTED_ATTR}="${OWNER}"]`);
    injected.forEach((el) => el.remove());
  }
}

export function renderFileCabinetPanel(container: HTMLElement, context?: FeatureContext): void {
  const doc = container.ownerDocument;
  const origin = doc.location?.origin ?? (typeof location !== 'undefined' ? location.origin : '');
  const urlStr = context?.url ?? doc.location?.href ?? '';
  const fcContext = extractFileCabinetContext(urlStr, doc);

  container.innerHTML = '';
  const host = doc.createElement('div');
  host.setAttribute(INJECTED_ATTR, OWNER);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = `${CSS}\n:host { display: block; }`;

  const root = doc.createElement('div');
  root.className = 'nsp-fc-panel nsp-rds-scope';
  root.lang = getLocaleSnapshot().language;

  // Header / Title
  const title = doc.createElement('h3');
  title.className = 'nsp-fc-section-title';
  title.textContent = translate('fileCabinetPanelTitle');
  root.append(title);

  // 1. Current Page Section
  if (fcContext.type !== 'unknown') {
    const curSection = doc.createElement('div');
    curSection.className = 'nsp-fc-section';

    const curTitle = doc.createElement('div');
    curTitle.className = 'nsp-fc-section-title';
    curTitle.textContent = translate('fileCabinetPanelCurrentPage');
    curSection.append(curTitle);

    if (fcContext.type === 'file-record' && fcContext.fileId) {
      // Direct download link
      const dlRow = createLinkRow(
        doc,
        translate('fileCabinetPanelDirectDownload'),
        getFileDirectPermalink(fcContext.fileId, origin),
      );
      // File record link
      const recRow = createLinkRow(
        doc,
        translate('fileCabinetPanelRecordUrl'),
        getFileRecordPermalink(fcContext.fileId, origin),
      );
      curSection.append(dlRow, recRow);
    } else if ((fcContext.type === 'folder-list' || fcContext.type === 'folder-record') && fcContext.folderId) {
      // Folder listing link
      const listRow = createLinkRow(
        doc,
        translate('fileCabinetPanelFolderUrl'),
        getFolderPermalink(fcContext.folderId, origin),
      );
      // Folder record link
      const recRow = createLinkRow(
        doc,
        translate('fileCabinetPanelRecordUrl'),
        getFolderRecordPermalink(fcContext.folderId, origin),
      );
      curSection.append(listRow, recRow);
    }

    root.append(curSection);
  }

  // 2. ID Lookup Section
  const lookupSection = doc.createElement('div');
  lookupSection.className = 'nsp-fc-section';

  const lookupTitle = doc.createElement('div');
  lookupTitle.className = 'nsp-fc-section-title';
  lookupTitle.textContent = translate('fileCabinetPanelLookup');

  const input = doc.createElement('input');
  input.type = 'text';
  input.className = 'nsp-fc-lookup-input';
  input.placeholder = 'e.g. 12345';
  input.setAttribute('aria-label', translate('fileCabinetPanelLookup'));

  const field = createRedwoodField(doc, {
    control: input,
    label: translate('fileCabinetPanelLookup'),
  });

  const btnBar = doc.createElement('div');
  btnBar.className = 'nsp-fc-lookup-bar';

  const lookupFileBtn = createRedwoodButton(doc, {
    label: translate('fileCabinetPanelLookupFile'),
    icon: 'link',
  });

  const lookupFolderBtn = createRedwoodButton(doc, {
    label: translate('fileCabinetPanelLookupFolder'),
    icon: 'folder',
  });

  btnBar.append(field.element, lookupFileBtn, lookupFolderBtn);

  const resultsContainer = doc.createElement('div');
  resultsContainer.style.display = 'grid';
  resultsContainer.style.gap = 'var(--nsp-rds-space-xs)';

  lookupFileBtn.addEventListener('click', () => {
    const val = input.value.trim();
    if (!val || !/^\d+$/.test(val)) return;
    resultsContainer.innerHTML = '';
    const dlRow = createLinkRow(doc, translate('fileCabinetPanelDirectDownload'), getFileDirectPermalink(val, origin));
    const recRow = createLinkRow(doc, translate('fileCabinetPanelRecordUrl'), getFileRecordPermalink(val, origin));
    resultsContainer.append(dlRow, recRow);
  });

  lookupFolderBtn.addEventListener('click', () => {
    const val = input.value.trim();
    if (!val || !/^-?\d+$/.test(val)) return;
    resultsContainer.innerHTML = '';
    const listRow = createLinkRow(doc, translate('fileCabinetPanelFolderUrl'), getFolderPermalink(val, origin));
    const recRow = createLinkRow(doc, translate('fileCabinetPanelRecordUrl'), getFolderRecordPermalink(val, origin));
    resultsContainer.append(listRow, recRow);
  });

  lookupSection.append(lookupTitle, btnBar, resultsContainer);
  root.append(lookupSection);

  shadow.append(style, root);
  container.replaceChildren(host);
}

function createLinkRow(doc: Document, label: string, url: string): HTMLElement {
  const row = doc.createElement('div');
  row.className = 'nsp-fc-link-row';

  const labelEl = doc.createElement('strong');
  labelEl.textContent = `${label}: `;

  const urlEl = doc.createElement('span');
  urlEl.className = 'nsp-fc-link-url';
  urlEl.textContent = url;
  urlEl.title = url;

  const copyBtn = createRedwoodButton(doc, {
    label: translate('fileCabinetCopyDirectLink'),
    icon: 'copy',
  });

  copyBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void copyWithToast(url, doc);
  });

  row.append(labelEl, urlEl, copyBtn);
  return row;
}

const entry: FeatureEntry = {
  onEnable: startRuntime,
  onPageLoad: startRuntime,
  onDisable: stopRuntime,
  onAction(context) {
    openWorkbench({ initialFeatureId: OWNER, context });
  },
  renderPanel(container, context) {
    renderFileCabinetPanel(container, context);
  },
};

export default entry;
