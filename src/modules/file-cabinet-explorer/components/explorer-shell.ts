import JSZip from 'jszip';
import type {
  ExplorerFile,
  ExplorerFolder,
  ExplorerState,
  SortField,
  ViewMode,
} from '../types';
import {
  fetchFilesInFolderViaSuiteQL,
  fetchFoldersViaSuiteQL,
  fetchSubfoldersViaSuiteQL,
  fetchFolderByIdViaSuiteQL,
  isSuiteQLPermissionError,
  setFileCabinetRestAccessDenied,
} from '../suiteql-service';
import { parseFilesFromDom, parseFoldersFromDom } from '../dom-fallback';
import { renderFolderTree } from './folder-tree';
import { renderFileGridList } from './file-grid-list';
import { formatFileSize, renderFileInspector } from './file-inspector';
import { createSvgIcon } from '../../../core/icons/svg-icon';
import {
  requestFileCabinetUpload,
  subscribeFileCabinetUpload,
  type UploadResult,
} from '../../../core/write/filing-cabinet-upload-session';
import { subscribeToLocale, t, translate } from '../../../ui/i18n';
import { readFileCabinetView } from '../../../core/netsuite/file-cabinet-view-session';

export interface ExplorerShellOptions {
  initialFolderId: string;
  onSwitchToNative: (currentFolderId?: string) => void;
  pageUrl?: string;
  onFolderChange?: (folderId: string) => void;
  onPermissionDenied?: (reason: string) => void;
}

export class ExplorerShell {
  private container: HTMLElement;
  private options: ExplorerShellOptions;
  private state: ExplorerState;
  private dragCounter = 0;
  private abortController = new AbortController();
  private unsubscribeUpload?: () => void;
  private unsubscribeLocale?: () => void;
  private folderLoadRevision = 0;

  constructor(container: HTMLElement, options: ExplorerShellOptions) {
    this.container = container;
    this.options = options;

    this.state = {
      currentFolderId: options.initialFolderId || '',
      currentFolderPath: [],
      folders: new Map(),
      rootFolders: [],
      files: [],
      searchQuery: '',
      viewMode: 'list',
      sortField: 'name',
      sortDirection: 'asc',
      isInspectorOpen: true,
      isTreeOpen: true,
      isLoading: true,
      isUsingFallback: false,
      uploadQueue: [],
    };
  }

  public async init(): Promise<void> {
    this.renderSkeleton();
    const doc = this.container.ownerDocument;
    this.unsubscribeUpload = subscribeFileCabinetUpload(doc, (available) => {
      const button = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-upload');
      if (button) {
        button.dataset.providerAvailable = String(available);
        this.refreshUploadCopy();
      }
    });
    this.unsubscribeLocale = subscribeToLocale(() => this.refreshUploadCopy());
    await this.loadFolders();
    await this.loadFilesInFolder(this.state.currentFolderId || '');
    this.setupGlobalDragDrop();
  }

  public destroy(): void {
    this.abortController.abort();
    this.unsubscribeUpload?.();
    this.unsubscribeUpload = undefined;
    this.unsubscribeLocale?.();
    this.unsubscribeLocale = undefined;
    this.container.innerHTML = '';
  }

  public getCurrentFolderId(): string {
    return this.state.currentFolderId;
  }

  private renderSkeleton(): void {
    this.container.innerHTML = `
      <div class="nsp-fc-topbar">
        <div class="nsp-fc-breadcrumbs" id="nsp-fc-breadcrumbs"></div>
        <div class="nsp-fc-actions">
          <input type="text" class="nsp-fc-search-input" id="nsp-fc-search" placeholder="Search in folder..." />
          <button class="nsp-fc-btn is-primary" id="nsp-fc-btn-upload"></button>
          <button class="nsp-fc-btn" id="nsp-fc-btn-zip" title="Download folder as ZIP"></button>
          <button class="nsp-fc-btn nsp-fc-btn-icon" id="nsp-fc-btn-refresh" title="Refresh"></button>
          <button class="nsp-fc-btn nsp-fc-btn-icon" id="nsp-fc-btn-view" title="Toggle Grid / List"></button>
          <button class="nsp-fc-btn nsp-fc-btn-icon" id="nsp-fc-btn-inspector" title="Toggle Inspector"></button>
          <button class="nsp-fc-btn" id="nsp-fc-btn-native" style="font-size: 11px; margin-left: 6px;"></button>
        </div>
      </div>
      <div class="nsp-fc-body">
        <div class="nsp-fc-tree" id="nsp-fc-tree"></div>
        <div class="nsp-fc-main">
          <div class="nsp-fc-content-scroll" id="nsp-fc-content"></div>
        </div>
        <div class="nsp-fc-inspector" id="nsp-fc-inspector"></div>
        <div class="nsp-fc-drop-overlay" id="nsp-fc-drop-overlay">
          <div id="nsp-fc-drop-icon" style="display: flex; justify-content: center; margin-bottom: 8px;"></div>
          <div id="nsp-fc-drop-copy"></div>
        </div>
      </div>
      <div class="nsp-fc-statusbar" id="nsp-fc-statusbar">
        <span id="nsp-fc-status-left">Loading File Cabinet...</span>
        <span id="nsp-fc-status-right"></span>
      </div>
      <div class="nsp-fc-upload-progress" id="nsp-fc-upload-progress" style="display: none;">
        <div id="nsp-fc-progress-label" style="font-weight: 600;">Uploading...</div>
        <div class="nsp-fc-progress-bar">
          <div class="nsp-fc-progress-fill" id="nsp-fc-progress-fill" style="width: 0%;"></div>
        </div>
      </div>
      <input type="file" id="nsp-fc-hidden-file-picker" multiple style="display: none;" />
    `;

    const doc = this.container.ownerDocument ?? document;
    const dropIcon = this.container.querySelector<HTMLElement>('#nsp-fc-drop-icon');
    if (dropIcon) {
      dropIcon.append(createSvgIcon(doc, 'folder', { size: 48 }));
    }
    const btnUpload = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-upload');
    if (btnUpload) {
      const icon = createSvgIcon(doc, 'upload', { size: 14 });
      const label = doc.createElement('span');
      label.textContent = t('fileCabinetUploadAction', 'Upload');
      btnUpload.append(icon, label);
    }

    const btnZip = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-zip');
    if (btnZip) {
      const icon = createSvgIcon(doc, 'download', { size: 14 });
      const label = doc.createElement('span');
      label.textContent = 'ZIP';
      btnZip.append(icon, label);
    }

    const btnRefresh = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-refresh');
    if (btnRefresh) {
      btnRefresh.append(createSvgIcon(doc, 'refresh', { size: 14 }));
    }

    const btnView = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-view');
    if (btnView) {
      btnView.append(createSvgIcon(doc, 'columns', { size: 14 }));
    }

    const btnInspector = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-inspector');
    if (btnInspector) {
      btnInspector.append(createSvgIcon(doc, 'eye', { size: 14 }));
    }

    const btnNative = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-native');
    if (btnNative) {
      const icon = createSvgIcon(doc, 'external-link', { size: 14 });
      const label = doc.createElement('span');
      label.textContent = 'Classic View';
      btnNative.append(icon, label);
    }

    // Bind Topbar Actions
    const searchInput = this.container.querySelector<HTMLInputElement>('#nsp-fc-search');
    searchInput?.addEventListener('input', (e) => {
      this.state.searchQuery = (e.target as HTMLInputElement).value;
      this.renderCenterView();
    });

    this.container.querySelector('#nsp-fc-btn-upload')?.addEventListener('click', () => {
      if (!this.state.currentFolderId) {
        alert('Please select a folder before uploading files.');
        return;
      }
      const picker = this.container.querySelector<HTMLInputElement>('#nsp-fc-hidden-file-picker');
      picker?.click();
    });

    const filePicker = this.container.querySelector<HTMLInputElement>('#nsp-fc-hidden-file-picker');
    filePicker?.addEventListener('change', () => {
      if (filePicker.files?.length) {
        const files = Array.from(filePicker.files);
        filePicker.value = '';
        void this.handleUploadFiles(files);
      }
    });

    this.container.querySelector('#nsp-fc-btn-zip')?.addEventListener('click', () => {
      void this.downloadCurrentFolderAsZip();
    });

    this.container.querySelector('#nsp-fc-btn-refresh')?.addEventListener('click', () => {
      void this.loadFilesInFolder(this.state.currentFolderId);
    });

    const viewBtn = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-view');
    viewBtn?.addEventListener('click', () => {
      this.state.viewMode = this.state.viewMode === 'list' ? 'grid' : 'list';
      viewBtn.replaceChildren(createSvgIcon(doc, this.state.viewMode === 'list' ? 'columns' : 'list', { size: 14 }));
      this.renderCenterView();
    });

    const inspBtn = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-inspector');
    inspBtn?.addEventListener('click', () => {
      this.state.isInspectorOpen = !this.state.isInspectorOpen;
      const inspPane = this.container.querySelector('#nsp-fc-inspector');
      inspPane?.classList.toggle('is-closed', !this.state.isInspectorOpen);
    });

    this.container.querySelector('#nsp-fc-btn-native')?.addEventListener('click', () => {
      this.options.onSwitchToNative(this.state.currentFolderId);
    });
    this.refreshUploadCopy();
  }

  private refreshUploadCopy(): void {
    const button = this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-upload');
    const label = button?.querySelector('span');
    if (label) label.textContent = t('fileCabinetUploadAction', 'Upload');
    if (button) {
      button.title = button.dataset.providerAvailable === 'true'
        ? t('fileCabinetUploadAvailableTitle', 'Upload files to the current folder')
        : t('fileCabinetUploadUnavailable', 'Enable Filing Cabinet Upload in Options to upload files.');
    }
    const drop = this.container.querySelector<HTMLElement>('#nsp-fc-drop-copy');
    if (drop) drop.textContent = t('fileCabinetUploadDropInstruction', 'Drop files here to upload them to the current folder');
  }

  private uploadResultText(result: UploadResult): string {
    if (result.state === 'cancelled') return t('fileCabinetUploadCancelled', 'Upload cancelled before delegation completed.');
    if (result.state === 'complete') return result.message;
    if (result.state === 'delegated-unverified') {
      return translate('fileCabinetUploadDelegated', {
        fallback: '{count} file(s) delegated to NetSuite; creation is not verified. Refresh and verify before retrying.',
        params: { count: result.delegatedCount },
      });
    }
    if (result.state === 'partial') {
      const reason = /did not finish loading|timed out/i.test(result.message)
        ? t('fileCabinetUploadNativeTimeout', 'NetSuite did not confirm that the native upload navigation finished.')
        : t('fileCabinetUploadNativeInterrupted', 'NetSuite interrupted the native upload workflow before its outcome could be confirmed.');
      return translate('fileCabinetUploadPartial', {
        fallback: '{count}/{total} delegation(s) were confirmed. A native effect may already have started and its outcome is unknown. {reason} Refresh and verify attempted files before retrying.',
        params: { count: result.delegatedCount, total: result.totalCount, reason },
      });
    }
    if (result.state === 'blocked' && this.container.querySelector<HTMLButtonElement>('#nsp-fc-btn-upload')?.dataset.providerAvailable !== 'true') {
      return t('fileCabinetUploadUnavailable', 'Enable Filing Cabinet Upload in Options to upload files.');
    }
    if (result.state === 'blocked') {
      return t('fileCabinetUploadBlocked', 'NetSuite blocked this batch. Check the current folder, file names, file sizes, and unresolved upload guard before retrying.');
    }
    if (result.state === 'failed') {
      return t('fileCabinetUploadFailed', 'NetSuite could not start the native upload workflow. Verify the current folder and try again.');
    }
    return result.message;
  }

  private async loadFolders(): Promise<void> {
    try {
      const rawFolders = await fetchFoldersViaSuiteQL(this.abortController.signal);
      this.buildFolderHierarchy(rawFolders);
      this.state.isUsingFallback = false;
    } catch (err) {
      if (isSuiteQLPermissionError(err)) {
        setFileCabinetRestAccessDenied();
        this.options.onPermissionDenied?.(err instanceof Error ? err.message : String(err));
        return;
      }
      console.warn('[FileCabinetExplorer] SuiteQL folder load failed, falling back to DOM:', err);
      // Fallback DOM
      const domFolders = parseFoldersFromDom(document);
      this.buildFolderHierarchy(domFolders);
      this.state.isUsingFallback = true;
    }
    this.renderTree();
  }

  private buildFolderHierarchy(rawFolders: ExplorerFolder[]): void {
    for (const f of rawFolders) {
      const existing = this.state.folders.get(f.id);
      if (existing) {
        Object.assign(existing, f, {
          children: existing.children?.length ? existing.children : (f.children ?? []),
          isExpanded: existing.isExpanded ?? f.isExpanded ?? false,
          hasChildren: f.hasChildren !== undefined ? f.hasChildren : existing.hasChildren,
        });
      } else {
        this.state.folders.set(f.id, {
          ...f,
          children: f.children ?? [],
          isExpanded: f.isExpanded ?? false,
          hasChildren: f.hasChildren,
        });
      }
    }

    const roots: ExplorerFolder[] = [];
    for (const folder of this.state.folders.values()) {
      if (!folder.parent) {
        roots.push(folder);
      } else if (this.state.folders.has(folder.parent) && folder.parent !== folder.id) {
        const parent = this.state.folders.get(folder.parent)!;
        parent.children = parent.children ?? [];
        const existingIdx = parent.children.findIndex((c) => c.id === folder.id);
        if (existingIdx >= 0) {
          parent.children[existingIdx] = folder;
        } else {
          parent.children.push(folder);
        }
        parent.hasChildren = true;
        parent.children.sort((a, b) => a.name.localeCompare(b.name));
      }
    }

    // Ensure root folders have children sorted by name
    roots.sort((a, b) => a.name.localeCompare(b.name));
    this.state.rootFolders = roots;
  }

  public async loadFilesInFolder(folderId: string): Promise<void> {
    const loadRevision = ++this.folderLoadRevision;
    const isCurrentLoad = (): boolean => loadRevision === this.folderLoadRevision
      && !this.abortController.signal.aborted
      && this.state.currentFolderId === folderId;
    this.state.currentFolderId = folderId;
    this.options.onFolderChange?.(folderId);
    this.state.selectedFile = undefined;
    this.state.selectedFileId = undefined;
    this.state.isLoading = true;
    this.updateStatus(folderId ? 'Loading files in folder...' : 'Loading File Cabinet root...');

    try {
      if (typeof window !== 'undefined' && window.location?.search !== undefined) {
        const url = new URL(window.location.href);
        if (!folderId || folderId === '-15') {
          if (url.searchParams.has('folder')) {
            url.searchParams.delete('folder');
            window.history.replaceState({}, '', url.toString());
          }
        } else if (url.searchParams.get('folder') !== folderId) {
          url.searchParams.set('folder', folderId);
          window.history.replaceState({}, '', url.toString());
        }
      }
    } catch {
      // Ignore if history API or URL is unavailable in environment
    }

    if (!folderId) {
      // At the root of File Cabinet: in NetSuite files are only inside folders
      this.state.files = [];
      this.updateBreadcrumbs();
      this.state.isLoading = false;
    } else {
      // Ensure folder and its ancestors are registered in state for path/breadcrumbs
      if (!this.state.folders.has(folderId) && !this.state.isUsingFallback) {
        try {
          let curId: string | undefined = folderId;
          while (curId && !this.state.folders.has(curId)) {
            const f = await fetchFolderByIdViaSuiteQL(curId, this.abortController.signal);
            if (!isCurrentLoad()) return;
            if (!f) break;
            if (f.parent) {
              const siblings = await fetchSubfoldersViaSuiteQL(f.parent, this.abortController.signal).catch(() => [] as ExplorerFolder[]);
              if (!isCurrentLoad()) return;
              this.buildFolderHierarchy(siblings.length > 0 ? siblings : [f]);
              curId = f.parent;
            } else {
              this.buildFolderHierarchy([f]);
              break;
            }
          }
        } catch {
          // Ignore if ancestor resolution fails
        }
      }

      if (!isCurrentLoad()) return;
      this.updateBreadcrumbs();

      try {
        if (!this.state.isUsingFallback) {
          const [files, subfolders] = await Promise.all([
            fetchFilesInFolderViaSuiteQL(folderId, this.abortController.signal),
            fetchSubfoldersViaSuiteQL(folderId, this.abortController.signal).catch(() => [] as ExplorerFolder[]),
          ]);
          if (!isCurrentLoad()) return;
          this.state.files = files;
          const curFolder = this.state.folders.get(folderId);
          if (curFolder) {
            curFolder.children = subfolders;
            curFolder.hasChildren = subfolders.length > 0;
          }
          if (subfolders.length > 0) {
            this.buildFolderHierarchy(subfolders);
          }
        } else {
          this.state.files = parseFilesFromDom(folderId, document);
        }
      } catch (err) {
        if (!isCurrentLoad()) return;
        if (isSuiteQLPermissionError(err)) {
          setFileCabinetRestAccessDenied();
          this.options.onPermissionDenied?.(err instanceof Error ? err.message : String(err));
          return;
        }
        console.warn('[FileCabinetExplorer] SuiteQL files load failed for folder', folderId, 'falling back to DOM:', err);
        this.state.files = parseFilesFromDom(folderId, document);
        this.state.isUsingFallback = true;
      }
      this.state.isLoading = false;
    }

    if (!isCurrentLoad()) return;
    this.sortFiles();
    this.renderCenterView();
    this.renderInspector();
    this.renderTree();
    this.updateStatus();
  }

  private sortFiles(): void {
    const field = this.state.sortField;
    const direction = this.state.sortDirection === 'asc' ? 1 : -1;

    this.state.files.sort((a, b) => {
      if (field === 'name') return a.name.localeCompare(b.name) * direction;
      if (field === 'size') return (a.size - b.size) * direction;
      if (field === 'type') return a.type.localeCompare(b.type) * direction;
      if (field === 'lastModified') return a.lastModified.localeCompare(b.lastModified) * direction;
      if (field === 'id') return (parseInt(a.id, 10) - parseInt(b.id, 10)) * direction;
      return 0;
    });
  }

  private updateBreadcrumbs(): void {
    const isRoot = !this.state.currentFolderId;
    const path: ExplorerFolder[] = [];
    let curId: string | undefined = this.state.currentFolderId;

    while (curId && this.state.folders.has(curId)) {
      const f: ExplorerFolder = this.state.folders.get(curId)!;
      path.unshift(f);
      f.isExpanded = true;
      curId = f.parent;
    }

    this.state.currentFolderPath = path;

    const bc = this.container.querySelector('#nsp-fc-breadcrumbs');
    if (!bc) return;
    bc.innerHTML = '';

    const rootBtn = document.createElement('button');
    rootBtn.className = 'nsp-fc-crumb-btn';
    if (isRoot) {
      rootBtn.classList.add('is-active');
    }
    const rootLabel = this.container.ownerDocument.createElement('span');
    rootLabel.textContent = 'File Cabinet';
    rootBtn.replaceChildren(createSvgIcon(this.container.ownerDocument, 'folder', { size: 14 }), rootLabel);
    rootBtn.title = 'Go to File Cabinet root';
    rootBtn.addEventListener('click', () => {
      void this.loadFilesInFolder('');
    });
    bc.appendChild(rootBtn);

    for (let i = 0; i < path.length; i++) {
      const sep = document.createElement('span');
      sep.className = 'nsp-fc-crumb-sep';
      sep.textContent = '>';
      bc.appendChild(sep);

      const item = path[i];
      const btn = document.createElement('button');
      btn.className = 'nsp-fc-crumb-btn';
      if (i === path.length - 1) btn.classList.add('is-active');
      btn.textContent = item.name;
      btn.addEventListener('click', () => {
        void this.loadFilesInFolder(item.id);
      });
      bc.appendChild(btn);
    }
  }

  private renderTree(): void {
    const treeEl = this.container.querySelector<HTMLElement>('#nsp-fc-tree');
    if (!treeEl) return;

    renderFolderTree(treeEl, {
      activeFolderId: this.state.currentFolderId,
      folders: this.state.folders,
      rootFolders: this.state.rootFolders,
      onSelectFolder: (folder) => {
        void this.loadFilesInFolder(folder.id);
      },
      onSelectRoot: () => {
        void this.loadFilesInFolder('');
      },
      onExpandFolder: async (folder) => {
        if (!this.state.isUsingFallback) {
          try {
            const subfolders = await fetchSubfoldersViaSuiteQL(folder.id, this.abortController.signal);
            const targetFolder = this.state.folders.get(folder.id) ?? folder;
            targetFolder.children = subfolders;
            targetFolder.hasChildren = subfolders.length > 0;
            targetFolder.isExpanded = true;
            if (folder !== targetFolder) {
              folder.children = subfolders;
              folder.hasChildren = subfolders.length > 0;
              folder.isExpanded = true;
            }
            if (subfolders.length > 0) {
              this.buildFolderHierarchy(subfolders);
            }
            this.renderTree();
          } catch {
            // Continue if subfolder fetch fails
          }
        }
      },
    });
  }

  private renderCenterView(): void {
    const contentEl = this.container.querySelector<HTMLElement>('#nsp-fc-content');
    if (!contentEl) return;

    const isRoot = !this.state.currentFolderId;
    const currentFolder = isRoot ? undefined : this.state.folders.get(this.state.currentFolderId);
    const subfolders = isRoot ? this.state.rootFolders : (currentFolder?.children ?? []);

    const fullPath = isRoot ? 'File Cabinet' : this.state.currentFolderPath.map((f) => f.name).join('/');

    renderFileGridList(contentEl, {
      files: this.state.files,
      subfolders,
      viewMode: this.state.viewMode,
      sortField: this.state.sortField,
      sortDirection: this.state.sortDirection,
      selectedFileId: this.state.selectedFileId,
      searchQuery: this.state.searchQuery,
      fullFolderPath: fullPath,
      onSelectFile: (file) => {
        this.state.selectedFileId = file.id;
        this.state.selectedFile = file;
        this.renderInspector();
      },
      onOpenFile: (file) => {
        window.open(file.url, '_blank', 'noopener,noreferrer');
      },
      onSelectFolder: (folder) => {
        void this.loadFilesInFolder(folder.id);
      },
      onSortChange: (field: SortField) => {
        if (this.state.sortField === field) {
          this.state.sortDirection = this.state.sortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          this.state.sortField = field;
          this.state.sortDirection = 'asc';
        }
        this.sortFiles();
        this.renderCenterView();
      },
      onEditScript: (file) => {
        const editUrl = `/app/common/scripting/edittextmediaitem.nl?id=${encodeURIComponent(file.id)}&isnewfile=F`;
        window.open(editUrl, '_blank', 'noopener,noreferrer');
      },
      onDownloadFile: (file) => {
        const a = document.createElement('a');
        a.href = file.url;
        a.download = file.name;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
    });
  }

  private renderInspector(): void {
    const inspEl = this.container.querySelector<HTMLElement>('#nsp-fc-inspector');
    if (!inspEl) return;

    const fullPath = this.state.selectedFile && this.state.currentFolderPath.length
      ? `${this.state.currentFolderPath.map((f) => f.name).join('/')}/${this.state.selectedFile.name}`
      : undefined;

    renderFileInspector(inspEl, {
      file: this.state.selectedFile,
      fullPath,
      onClose: () => {
        this.state.isInspectorOpen = false;
        inspEl.classList.add('is-closed');
      },
      onOpenInNewTab: (file) => {
        window.open(file.url, '_blank', 'noopener,noreferrer');
      },
      onEditScript: (file) => {
        const editUrl = `/app/common/scripting/edittextmediaitem.nl?id=${encodeURIComponent(file.id)}&isnewfile=F`;
        window.open(editUrl, '_blank', 'noopener,noreferrer');
      },
      onDownload: (file) => {
        const a = document.createElement('a');
        a.href = file.url;
        a.download = file.name;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
    });
  }

  private updateStatus(customText?: string): void {
    const leftEl = this.container.querySelector('#nsp-fc-status-left');
    const rightEl = this.container.querySelector('#nsp-fc-status-right');
    if (!leftEl || !rightEl) return;

    if (customText) {
      leftEl.textContent = customText;
      return;
    }

    const isRoot = !this.state.currentFolderId;
    const currentFolder = isRoot ? undefined : this.state.folders.get(this.state.currentFolderId);
    const subcount = isRoot ? this.state.rootFolders.length : (currentFolder?.children?.length ?? 0);
    const filecount = this.state.files.length;
    const totalBytes = this.state.files.reduce((acc, f) => acc + f.size, 0);

    if (isRoot) {
      leftEl.textContent = `${subcount} top-level folder(s)`;
    } else {
      leftEl.textContent = `${filecount} file(s), ${subcount} subfolder(s) | Total size: ${formatFileSize(totalBytes)}`;
    }
    rightEl.textContent = this.state.isUsingFallback ? 'DOM Fallback Mode' : 'SuiteQL Engine Active';
  }

  private setupGlobalDragDrop(): void {
    const bodyEl = this.container.querySelector<HTMLElement>('.nsp-fc-body');
    const overlay = this.container.querySelector<HTMLElement>('#nsp-fc-drop-overlay');
    if (!bodyEl || !overlay) return;

    const isFileDrag = (event: DragEvent): boolean => {
      const transfer = event.dataTransfer;
      return Boolean(transfer && (
        Array.from(transfer.types ?? []).includes('Files')
        || Array.from(transfer.items ?? []).some((item) => item.kind === 'file')
        || transfer.files?.length
      ));
    };
    const isExcluded = (event: DragEvent): boolean => event.composedPath().some((node) => {
      if (
        !node
        || !('nodeType' in node)
        || (node as Node).nodeType !== 1
        || node === bodyEl
        || node === this.container
      ) return false;
      return (node as Element).matches(
        'input, textarea, select, button, a, label, [contenteditable]:not([contenteditable="false"]), [ondrop], [ondragover], [dropzone], [data-nsp-overlay-owner], [data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-file-cabinet-shared-actions]',
      );
    });
    const accepts = (event: DragEvent): boolean =>
      !event.defaultPrevented && isFileDrag(event) && !isExcluded(event);

    bodyEl.addEventListener('dragenter', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      this.dragCounter++;
      overlay.classList.add('is-active');
    });

    bodyEl.addEventListener('dragleave', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      this.dragCounter = Math.max(0, this.dragCounter - 1);
      if (this.dragCounter === 0) {
        overlay.classList.remove('is-active');
      }
    });

    bodyEl.addEventListener('dragover', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
    });

    bodyEl.addEventListener('drop', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      this.dragCounter = 0;
      overlay.classList.remove('is-active');

      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        if (!this.state.currentFolderId) {
          alert('Please select a folder before dropping files to upload.');
          return;
        }
        void this.handleUploadFiles(files);
      }
    });
  }

  private async handleUploadFiles(files: File[]): Promise<void> {
    if (!files.length) return;
    if (!this.state.currentFolderId) {
      alert('Please select a folder before uploading files.');
      return;
    }
    const progressBox = this.container.querySelector<HTMLElement>('#nsp-fc-upload-progress');
    const progressLabel = this.container.querySelector<HTMLElement>('#nsp-fc-progress-label');
    const progressFill = this.container.querySelector<HTMLElement>('#nsp-fc-progress-fill');

    if (progressBox) progressBox.style.display = 'block';
    const folderId = this.state.currentFolderId;
    const view = readFileCabinetView(this.container.ownerDocument, this.options.pageUrl ?? location.href);
    const pageUrl = new URL(this.options.pageUrl ?? this.container.ownerDocument.location?.href ?? location.href);
    pageUrl.searchParams.set('folder', folderId);
    const result = await requestFileCabinetUpload({
      document: this.container.ownerDocument,
      pageUrl: pageUrl.href,
      folderId,
      files,
      signal: this.abortController.signal,
      isCurrent: () => {
        const current = readFileCabinetView(this.container.ownerDocument, this.options.pageUrl ?? location.href);
        return !this.abortController.signal.aborted
          && this.state.currentFolderId === folderId
          && current.revision === view.revision
          && current.folderId === view.folderId;
      },
      onProgress: (current, total) => {
        if (progressLabel) progressLabel.textContent = translate('fileCabinetUploadProgress', {
          fallback: 'Delegating {current}/{total}…',
          params: { current, total },
        });
        if (progressFill) progressFill.style.width = `${Math.round((current / total) * 100)}%`;
      },
    });

    if (progressBox) {
      if (progressLabel) progressLabel.textContent = this.uploadResultText(result);
      const hideDelay = result.state === 'delegated-unverified' ? 4000 : 6000;
      setTimeout(() => { if (progressBox.isConnected) progressBox.style.display = 'none'; }, hideDelay);
    }

    if (
      this.state.currentFolderId === folderId
      && (result.state === 'delegated-unverified' || result.state === 'partial')
    ) {
      await this.loadFilesInFolder(folderId);
    }
  }

  private async downloadCurrentFolderAsZip(): Promise<void> {
    if (!this.state.currentFolderId) {
      alert('Please select a specific folder to download as ZIP.');
      return;
    }
    const files = this.state.files;
    if (!files.length) {
      alert('This folder has no files to download.');
      return;
    }

    const currentFolder = this.state.folders.get(this.state.currentFolderId);
    const folderName = currentFolder?.name || `folder_${this.state.currentFolderId}`;

    this.updateStatus(`Preparing ZIP archive for ${files.length} files...`);

    try {
      const zip = new JSZip();
      for (const file of files) {
        try {
          const res = await fetch(file.url, { credentials: 'include' });
          if (res.ok) {
            const blob = await res.blob();
            zip.file(file.name, blob);
          }
        } catch {
          // Continue with next file
        }
      }

      const content = await zip.generateAsync({ type: 'blob' });
      const blobUrl = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${folderName}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
      this.updateStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateStatus(`ZIP download error: ${msg}`);
    }
  }
}
