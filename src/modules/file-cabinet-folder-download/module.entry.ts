import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import JSZip from 'jszip';
import {
  collectDownloadableFileCabinetLinks,
  inspectDownloadFolderLocation,
} from './file-cabinet-dom';
import {
  getFileCabinetSiblingHost,
  releaseFileCabinetSiblingHost,
  readFileCabinetView,
} from '../../core/netsuite/file-cabinet-view-session';

const BUTTON_ID = 'nsp-file-cabinet-folder-download';
const STYLE_ID = 'nsp-file-cabinet-folder-download-style';
const OVERLAY_ID = 'nsp-file-cabinet-folder-download-progress';
const FOLDER_PATH = '/app/common/media/mediaitemfolders.nl';
const BATCH_SIZE = 5;

const DOWNLOAD_BTN_CSS = `
.nsp-fc-download-zip-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  margin-left: 12px;
  background-color: #ffffff;
  color: #174253;
  border: 1px solid #a9afb6;
  border-radius: 5px;
  font-family: "Open Sans", Arial, Helvetica, sans-serif;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  vertical-align: middle;
  transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  box-sizing: border-box;
  text-decoration: none;
  user-select: none;
  white-space: nowrap;
}
.nsp-fc-download-zip-btn:hover {
  background-color: #f6f5f3;
  border-color: #4d5663;
  color: #111827;
}
.nsp-fc-download-zip-btn:active {
  background-color: #edece8;
  transform: translateY(1px);
}
.nsp-fc-download-zip-btn:focus-visible {
  outline: 2px solid #087994;
  outline-offset: 1px;
}
.nsp-fc-download-zip-btn svg {
  color: #2f6678;
  flex-shrink: 0;
}
.nsp-fc-download-zip-btn.is-loading {
  cursor: wait;
  opacity: 0.8;
  pointer-events: none;
}
.nsp-fc-download-zip-btn.is-loading svg {
  animation: nsp-fc-spin 1s linear infinite;
}
@keyframes nsp-fc-spin {
  to { transform: rotate(360deg); }
}
.nsp-fc-download-zip-btn.is-redwood {
  font-family: "Oracle Sans", "Open Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  margin-left: 16px;
}
@media (prefers-color-scheme: dark) {
  body[data-page-theme="dark"] .nsp-fc-download-zip-btn,
  body.dark-mode .nsp-fc-download-zip-btn {
    background-color: #1e293b;
    color: #f8fafc;
    border-color: #475569;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
  }
  body[data-page-theme="dark"] .nsp-fc-download-zip-btn:hover,
  body.dark-mode .nsp-fc-download-zip-btn:hover {
    background-color: #334155;
    border-color: #94a3b8;
  }
  body[data-page-theme="dark"] .nsp-fc-download-zip-btn:active,
  body.dark-mode .nsp-fc-download-zip-btn:active {
    background-color: #0f172a;
  }
  body[data-page-theme="dark"] .nsp-fc-download-zip-btn svg,
  body.dark-mode .nsp-fc-download-zip-btn svg {
    color: #7fb7c5;
  }
}
`;

interface DownloadFile {
  path: string;
  url: string;
}

function normalizeFolderId(value: string | null | undefined): string | undefined {
  const normalized = value?.trim() ?? '';
  return /^-?\d{1,20}$/.test(normalized) ? normalized : undefined;
}

function safeZipSegment(value: string, fallback: string): string {
  const safe = value
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 180);
  return safe || fallback;
}

function safeZipRootPath(value: string): string {
  return value
    .split(/\s*\/\s*/)
    .map((segment, index) => safeZipSegment(segment, `folder_${index + 1}`))
    .join('/');
}

function abortError(): DOMException {
  return new DOMException('Folder download was cancelled.', 'AbortError');
}

export class FileCabinetFolderDownloadEntry implements FeatureEntry {
  private activeDownloadAbort?: AbortController;
  private activeContentDocument: Document = document;
  private activeHostDocument: Document = document;
  private activeHostWindow: Window = window;
  private directScope?: LifecycleScope;
  private hideTimer?: number;
  private progressOverlay?: HTMLDivElement;
  private progressOverlayLease?: OverlayLease;

  async onPageLoad(context: FeatureContext): Promise<void> {
    if (!context.scope) {
      await this.directScope?.dispose();
      this.directScope = new LifecycleScope();
    }
    const scope = context.scope ?? this.directScope;
    if (!scope) return;

    this.activeDownloadAbort?.abort();
    this.activeContentDocument.getElementById(BUTTON_ID)?.remove();
    releaseFileCabinetSiblingHost(this.activeContentDocument);
    this.releaseProgressOverlay();
    this.activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    this.activeHostDocument = context.uiAdapter?.hostDocument ?? document;
    this.activeHostWindow = this.activeHostDocument.defaultView ?? window;

    const pageUrl = resolveSameOriginNetSuiteHttpsUrl(context.url, context.url);
    if (!pageUrl || pageUrl.pathname.toLowerCase() !== FOLDER_PATH) return;

    const isRedwood = this.activeContentDocument.body.dataset.pageTheme === 'redwood';
    const listNameHeader = this.activeContentDocument.querySelector<HTMLElement>('.uir-list-name');
    const pageTitle = this.activeContentDocument.querySelector<HTMLElement>('.uir-page-title');
    if (!listNameHeader && !pageTitle) return;

    let folderId = readFileCabinetView(this.activeContentDocument, pageUrl.href).folderId;
    if (!folderId) {
      const addFileButton = this.activeContentDocument.querySelector<HTMLElement>('input#addfile[onclick]');
      const match = addFileButton?.getAttribute('onclick')?.match(/[?&]folder=([^&'")]+)/i);
      folderId = normalizeFolderId(match?.[1]);
    }
    if (!folderId) return;

    this.injectStyles();

    const button = this.activeContentDocument.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.className = isRedwood ? 'nsp-fc-download-zip-btn is-redwood' : 'nsp-fc-download-zip-btn';
    button.title = 'Download current folder as a ZIP archive';

    const icon = createSvgIcon(this.activeContentDocument, 'download', { size: 14 });
    const label = this.activeContentDocument.createElement('span');
    label.textContent = 'Download as ZIP';
    button.append(icon, label);

    getFileCabinetSiblingHost(this.activeContentDocument).appendChild(button);
    scope.trackNode(button);
    scope.listen(button, 'click', () => {
      const view = readFileCabinetView(this.activeContentDocument, pageUrl.href);
      if (!view.folderId) {
        this.showProgress(scope, view.unavailableReason ?? 'The current File Cabinet folder is unavailable.');
        return;
      }
      void this.startDownload(
        view.folderId,
        view.pageUrl,
        scope,
        () => {
          const current = readFileCabinetView(this.activeContentDocument, pageUrl.href);
          return current.document === view.document
            && current.folderId === view.folderId
            && current.revision === view.revision;
        },
      );
    });
  }

  async onDisable(): Promise<void> {
    this.activeDownloadAbort?.abort();
    this.activeDownloadAbort = undefined;
    if (this.hideTimer !== undefined) this.activeHostWindow.clearTimeout(this.hideTimer);
    this.hideTimer = undefined;
    await this.directScope?.dispose();
    this.directScope = undefined;
    this.activeContentDocument.getElementById(BUTTON_ID)?.remove();
    this.activeContentDocument.getElementById(STYLE_ID)?.remove();
    this.releaseProgressOverlay();
  }

  private injectStyles(): void {
    if (!this.activeContentDocument.getElementById(STYLE_ID)) {
      const style = this.activeContentDocument.createElement('style');
      style.id = STYLE_ID;
      style.textContent = DOWNLOAD_BTN_CSS;
      (this.activeContentDocument.head ?? this.activeContentDocument.documentElement).appendChild(style);
    }
  }

  private async startDownload(
    rootFolderId: string,
    pageUrl: string,
    scope: LifecycleScope,
    isCurrent: () => boolean,
  ): Promise<void> {
    this.activeDownloadAbort?.abort();
    const controller = new AbortController();
    this.activeDownloadAbort = controller;
    const abort = (): void => controller.abort();
    if (scope.signal.aborted) abort();
    else scope.signal.addEventListener('abort', abort, { once: true });
    scope.add(() => {
      scope.signal.removeEventListener('abort', abort);
      controller.abort();
    });

    const button = this.activeContentDocument.getElementById(BUTTON_ID) as HTMLButtonElement | null;
    if (button) {
      button.classList.add('is-loading');
      button.disabled = true;
    }

    this.showProgress(scope, 'Starting download...');
    try {
      if (controller.signal.aborted || !isCurrent()) throw abortError();
      const files: DownloadFile[] = [];
      const currentLocation = inspectDownloadFolderLocation(this.activeContentDocument);
      const visibleRootPath = currentLocation.path ?? currentLocation.title ?? 'Root';
      const rootPath = safeZipRootPath(visibleRootPath);

      // 1. Try NetSuite's native folder ZIP endpoint (/core/media/downloadfolder.nl)
      if (rootFolderId && rootFolderId !== '0') {
        const nativeDownloadUrl = new URL('/core/media/downloadfolder.nl', pageUrl);
        nativeDownloadUrl.searchParams.set('id', rootFolderId);
        nativeDownloadUrl.searchParams.set('_xt', '');
        nativeDownloadUrl.searchParams.set('_xd', 'T');
        nativeDownloadUrl.searchParams.set('e', 'T');

        this.updateProgress('Requesting folder archive from NetSuite...');
        try {
          const resp = await fetch(nativeDownloadUrl.href, {
            credentials: 'include',
            redirect: 'follow',
            signal: controller.signal,
          });
          if (resp.ok) {
            const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
            if (!contentType.includes('text/html')) {
              const blob = await resp.blob();
              if (blob.size > 0) {
                let downloadName = `${rootPath}.zip`;
                const disposition = resp.headers.get('content-disposition');
                const match = disposition?.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
                if (match?.[1]) {
                  downloadName = decodeURIComponent(match[1].trim());
                }
                const blobUrl = URL.createObjectURL(blob);
                const anchor = this.activeHostDocument.createElement('a');
                anchor.href = blobUrl;
                anchor.download = downloadName;
                anchor.style.display = 'none';
                (this.activeHostDocument.body ?? this.activeHostDocument.documentElement).appendChild(anchor);
                anchor.click();
                anchor.remove();
                URL.revokeObjectURL(blobUrl);

                this.updateProgress('Download complete.');
                this.scheduleHide(scope, 2500);
                return;
              }
            }
          }
        } catch (nativeErr) {
          if (controller.signal.aborted) throw nativeErr;
          // Fall through to client crawler
        }
      }

      this.updateProgress('Scanning folder structure... 0 files found');
      await this.crawlFolder(rootFolderId, rootPath, files, pageUrl, controller.signal, new Set(), this.activeContentDocument);
      if (controller.signal.aborted || !isCurrent()) throw abortError();

      if (files.length === 0) {
        this.updateProgress('No files found.');
        this.scheduleHide(scope, 3000);
        return;
      }

      const zip = new JSZip();
      let downloadedCount = 0;
      const tasks = files.map((file) => async (): Promise<void> => {
        if (controller.signal.aborted) throw abortError();
        if (!isCurrent()) throw abortError();
        const safeUrl = resolveSameOriginNetSuiteHttpsUrl(file.url, pageUrl);
        if (!safeUrl) throw new Error('A File Cabinet download URL failed validation.');
        const response = await fetch(safeUrl.href, {
          credentials: 'include',
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`File download failed (${response.status}).`);
        const blob = await response.blob();
        if (controller.signal.aborted || !isCurrent()) throw abortError();

        let finalPath = file.path;
        if (!/\.[a-zA-Z0-9]{1,10}$/.test(finalPath)) {
          const disposition = response.headers.get('content-disposition');
          const match = disposition?.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
          if (match?.[1]) {
            const serverName = safeZipSegment(decodeURIComponent(match[1].trim()), '');
            if (serverName && /\.[a-zA-Z0-9]{1,10}$/.test(serverName)) {
              const lastSlash = finalPath.lastIndexOf('/');
              finalPath = lastSlash >= 0 ? `${finalPath.slice(0, lastSlash + 1)}${serverName}` : serverName;
            }
          }
        }
        zip.file(finalPath, blob);
        downloadedCount += 1;
        this.updateProgress(`Downloading files (${downloadedCount}/${files.length})...`);
      });

      for (let index = 0; index < tasks.length; index += BATCH_SIZE) {
        if (controller.signal.aborted) throw abortError();
        await Promise.all(tasks.slice(index, index + BATCH_SIZE).map((task) => task()));
      }

      this.updateProgress('Creating ZIP archive...');
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      if (controller.signal.aborted || !isCurrent()) throw abortError();

      const objectUrl = URL.createObjectURL(zipBlob);
      try {
        const download = this.activeContentDocument.createElement('a');
        download.href = objectUrl;
        download.download = `${safeZipSegment(visibleRootPath, 'folder').toLowerCase()}.zip`;
        download.hidden = true;
        this.activeContentDocument.body.appendChild(download);
        download.click();
        download.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }

      this.updateProgress('Done!');
      this.scheduleHide(scope, 2000);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        this.hideProgress();
        return;
      }
      console.error(error);
      this.updateProgress(`Error: ${error instanceof Error ? error.message : String(error)}`);
      this.scheduleHide(scope, 5000);
    } finally {
      if (button) {
        button.classList.remove('is-loading');
        button.disabled = false;
      }
      scope.signal.removeEventListener('abort', abort);
      if (this.activeDownloadAbort === controller) this.activeDownloadAbort = undefined;
    }
  }

  private async crawlFolder(
    folderId: string,
    currentPath: string,
    files: DownloadFile[],
    pageUrl: string,
    signal: AbortSignal,
    visited: Set<string>,
    initialDoc?: Document | ParentNode,
  ): Promise<void> {
    if (signal.aborted) throw abortError();
    if (visited.has(folderId)) return;
    visited.add(folderId);

    let doc: ParentNode;
    let safeFolderUrlHref: string;

    if (initialDoc) {
      doc = initialDoc;
      safeFolderUrlHref = pageUrl;
    } else {
      const folderUrl = new URL(FOLDER_PATH, pageUrl);
      folderUrl.searchParams.set('folder', folderId);
      folderUrl.searchParams.set('frame', 'B');
      const safeFolderUrl = resolveSameOriginNetSuiteHttpsUrl(folderUrl.href, pageUrl);
      if (!safeFolderUrl) throw new Error('A File Cabinet folder URL failed validation.');
      safeFolderUrlHref = safeFolderUrl.href;
      const response = await fetch(safeFolderUrl.href, {
        credentials: 'include',
        redirect: 'follow',
        signal,
      });
      if (!response.ok) throw new Error(`Folder scan failed (${response.status}).`);
      const html = await response.text();
      if (signal.aborted) throw abortError();

      const Parser = this.activeContentDocument.defaultView?.DOMParser ?? DOMParser;
      doc = new Parser().parseFromString(html, 'text/html');
    }

    const mainBody = (doc as Document).querySelector?.('#div__body, #tbl_medialist') ?? doc;
    if (!mainBody) return;

    const processed = new Set<string>();
    for (const link of collectDownloadableFileCabinetLinks(mainBody, safeFolderUrlHref)) {
      if (signal.aborted) throw abortError();
      const safeLink = resolveSameOriginNetSuiteHttpsUrl(link.url, safeFolderUrlHref);
      if (!safeLink || processed.has(safeLink.href)) continue;
      processed.add(safeLink.href);

      if (link.kind === 'file' || link.kind === 'media') {
        const fileName = safeZipSegment(link.text, `file_${files.length + 1}`);
        let targetPath = `${currentPath}/${fileName}`;
        let counter = 2;
        while (files.some((f) => f.path.toLowerCase() === targetPath.toLowerCase())) {
          const extIndex = fileName.lastIndexOf('.');
          const base = extIndex > 0 ? fileName.slice(0, extIndex) : fileName;
          const ext = extIndex > 0 ? fileName.slice(extIndex) : '';
          targetPath = `${currentPath}/${base}_${counter}${ext}`;
          counter += 1;
        }
        files.push({
          url: safeLink.href,
          path: targetPath,
        });
        this.updateProgress(`Scanning folder structure... ${files.length} files found`);
        continue;
      }

      const childFolderId = normalizeFolderId(
        safeLink.searchParams.get('folder') ?? safeLink.searchParams.get('id') ?? link.id,
      );
      const isFolderLink = link.kind === 'folder' || safeLink.pathname.toLowerCase() === FOLDER_PATH;
      if (isFolderLink && childFolderId) {
        await this.crawlFolder(
          childFolderId,
          `${currentPath}/${safeZipSegment(link.text, `folder_${childFolderId}`)}`,
          files,
          pageUrl,
          signal,
          visited,
        );
      }
    }
  }

  private showProgress(scope: LifecycleScope, text: string): void {
    if (this.hideTimer !== undefined) this.activeHostWindow.clearTimeout(this.hideTimer);
    this.hideTimer = undefined;
    if (!this.progressOverlay?.isConnected) {
      this.releaseProgressOverlay();
      const lease = claimOverlay({
        document: this.activeHostDocument,
        owner: 'file-cabinet-folder-download',
        slot: 'progress',
        layer: OVERLAY_LAYER.panel,
        lane: OVERLAY_LANE.bottomEnd,
      });
      const overlay = this.activeHostDocument.createElement('div');
      overlay.id = OVERLAY_ID;

      overlay.style.backgroundColor = '#1e293b';
      overlay.style.color = '#fff';
      overlay.style.padding = '12px 20px';
      overlay.style.borderRadius = '8px';
      overlay.style.boxShadow = '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)';
      overlay.style.fontFamily = 'system-ui, sans-serif';
      overlay.style.fontSize = '14px';
      lease.host.appendChild(overlay);
      this.progressOverlayLease = lease;
      this.progressOverlay = overlay;
      scope.add(() => {
        if (this.progressOverlay === overlay) this.progressOverlay = undefined;
        if (this.progressOverlayLease === lease) this.progressOverlayLease = undefined;
        lease.release();
      });
    }
    this.progressOverlay.textContent = text;
    this.progressOverlay.hidden = false;
  }

  private updateProgress(text: string): void {
    if (this.progressOverlay?.isConnected) this.progressOverlay.textContent = text;
  }

  private hideProgress(): void {
    this.releaseProgressOverlay();
  }

  private releaseProgressOverlay(): void {
    const lease = this.progressOverlayLease;
    this.progressOverlayLease = undefined;
    this.progressOverlay = undefined;
    lease?.release();
    this.activeHostDocument.getElementById(OVERLAY_ID)?.remove();
  }

  private scheduleHide(scope: LifecycleScope, delay: number): void {
    if (this.hideTimer !== undefined) this.activeHostWindow.clearTimeout(this.hideTimer);
    this.hideTimer = scope.timeout(() => {
      this.hideTimer = undefined;
      this.hideProgress();
    }, delay);
  }
}

export default new FileCabinetFolderDownloadEntry();
