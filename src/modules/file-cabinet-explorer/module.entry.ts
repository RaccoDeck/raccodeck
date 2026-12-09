import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { EXPLORER_CSS } from './explorer-style';
import { ExplorerShell } from './components/explorer-shell';
import {
  createFileCabinetViewPublisher,
  type FileCabinetViewPublisher,
} from '../../core/netsuite/file-cabinet-view-session';
import {
  isFileCabinetRestAccessDenied,
  setFileCabinetRestAccessDenied,
} from './suiteql-service';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { createRedwoodStatus, redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { OVERLAY_LANE } from '../../core/ui-kit/overlay-layer-manager';
import { Z_INDEX } from '../../core/ui-kit/z-index';
import { t } from '../../ui/i18n';

const FOLDER_PATH = '/app/common/media/mediaitemfolders.nl';
const STYLE_ID = 'nsp-fc-explorer-style';
const TOGGLE_BTN_ID = 'nsp-fc-header-toggle-btn';
const EXPLORER_ROOT_ID = 'nsp-fc-explorer-root';
const STORAGE_KEY = 'pt-file-cabinet-view-mode';
const TOAST_CSS = `${redwoodPrimitiveCss}
:host { all: initial; display: inline-block; vertical-align: middle; z-index: ${Z_INDEX.modal}; }
`;

class FileCabinetExplorerEntry implements FeatureEntry {
  private activeDocument: Document = document;
  private explorerShell: ExplorerShell | null = null;
  private hiddenNativeElements: Array<{
    element: HTMLElement;
    priority: string;
    value: string;
  }> = [];
  private isModernMode = true;
  private viewPublisher?: FileCabinetViewPublisher;
  private toastSurface?: ShadowSurface;
  private toastTimer?: ReturnType<typeof setTimeout>;

  async onPageLoad(context: FeatureContext): Promise<void> {
    const pageUrl = resolveSameOriginNetSuiteHttpsUrl(context.url, context.url);
    if (!pageUrl || pageUrl.pathname.toLowerCase() !== FOLDER_PATH) {
      await this.onDisable();
      return;
    }

    // Auto-heal invalid ?folder=-15 from URL (which breaks NetSuite native view)
    if (pageUrl.searchParams.get('folder') === '-15') {
      pageUrl.searchParams.delete('folder');
      const cleanUrl = pageUrl.pathname + (pageUrl.search ? pageUrl.search : '');
      try {
        window.history.replaceState(null, '', cleanUrl);
      } catch {
        // ignore in test/restricted environments
      }
      const savedMode = localStorage.getItem(STORAGE_KEY);
      if (savedMode === 'native' && typeof window !== 'undefined' && window.location) {
        window.location.replace(cleanUrl);
        return;
      }
    }

    const doc = context.uiAdapter?.contentDocument ?? document;
    if (this.activeDocument !== doc && (this.explorerShell || this.viewPublisher)) {
      await this.onDisable();
    }
    this.activeDocument = doc;
    const folderId = pageUrl.searchParams.get('folder') ?? '0';
    if (!this.viewPublisher) {
      this.viewPublisher = createFileCabinetViewPublisher(doc, pageUrl.href, folderId);
    } else {
      this.viewPublisher.update(pageUrl.href, folderId);
    }

    // Determine initial view mode
    if (isFileCabinetRestAccessDenied()) {
      this.isModernMode = false;
    } else {
      const savedMode = localStorage.getItem(STORAGE_KEY);
      this.isModernMode = savedMode !== 'native';
    }

    this.injectStyles();
    this.mountToggleButton(pageUrl);

    if (this.isModernMode) {
      this.mountModernExplorer(pageUrl);
    }
  }

  private injectStyles(): void {
    if (!this.activeDocument.getElementById(STYLE_ID)) {
      const style = this.activeDocument.createElement('style');
      style.id = STYLE_ID;
      style.textContent = EXPLORER_CSS;
      this.activeDocument.head.appendChild(style);
    }
  }

  private mountToggleButton(pageUrl: URL): void {
    this.activeDocument.getElementById(TOGGLE_BTN_ID)?.remove();

    const headerTarget = this.activeDocument.querySelector<HTMLElement>(
      '.uir-list-name, .uir-page-title, .uir-list-title, #medialisthdr_t, .bgtitle'
    );

    if (!headerTarget) return;

    const btn = this.activeDocument.createElement('button');
    btn.id = TOGGLE_BTN_ID;
    btn.type = 'button';
    btn.className = 'nsp-fc-view-toggle-btn';
    this.updateToggleButton(btn);

    btn.addEventListener('click', () => {
      if (isFileCabinetRestAccessDenied()) {
        this.showPermissionDeniedToast();
        return;
      }

      this.isModernMode = !this.isModernMode;
      localStorage.setItem(STORAGE_KEY, this.isModernMode ? 'modern' : 'native');
      this.updateToggleButton(btn);

      if (this.isModernMode) {
        this.mountModernExplorer(pageUrl);
      } else {
        this.unmountModernExplorer();
      }
    });

    headerTarget.appendChild(btn);
  }

  private updateToggleButton(btn?: HTMLButtonElement | null): void {
    const button = btn ?? this.activeDocument.getElementById(TOGGLE_BTN_ID) as HTMLButtonElement | null;
    if (!button) return;

    button.replaceChildren();

    if (isFileCabinetRestAccessDenied()) {
      button.classList.add('is-native-mode', 'is-disabled');
      button.setAttribute('aria-disabled', 'true');
      const icon = createSvgIcon(this.activeDocument, 'lock', { size: 14 });
      const label = this.activeDocument.createElement('span');
      label.textContent = t('fileCabinetSwitchToModern', 'Modern Explorer');
      button.append(icon, label);
      button.title = t(
        'fileCabinetRestUnavailableTooltip',
        'Modern Explorer is unavailable: your NetSuite role or account does not have permission to access REST Web Services (INSUFFICIENT_PERMISSION).',
      );
      return;
    }

    button.removeAttribute('aria-disabled');
    button.classList.remove('is-disabled');

    if (this.isModernMode) {
      button.classList.remove('is-native-mode');
      const icon = createSvgIcon(this.activeDocument, 'external-link', { size: 14 });
      const label = this.activeDocument.createElement('span');
      label.textContent = t('fileCabinetSwitchToClassic', 'Classic View');
      button.append(icon, label);
      button.title = 'Switch to NetSuite classic File Cabinet';
    } else {
      button.classList.add('is-native-mode');
      const icon = createSvgIcon(this.activeDocument, 'rocket', { size: 14 });
      const label = this.activeDocument.createElement('span');
      label.textContent = t('fileCabinetSwitchToModern', 'Modern Explorer');
      button.append(icon, label);
      button.title = 'Switch to NetSuite Modern File Cabinet Explorer';
    }
  }

  private mountModernExplorer(pageUrl: URL): void {
    // Hide native lists, native tree, action bars, and overlapping modules
    const nativeSelectors = [
      '.uir-nav-tree-wrapper',
      'form.uir-mediaitems-footer',
      'form[name="footer_actions_form"]',
      '#div__nav',
      '#div__maincontent',
      '#div__medialisthdr',
      '.uir-list-body-wrapper',
      '#div__body',
      '#tbl_medialist',
      '.uir-list-control-bar',
      '#medialist_splits',
      'form[name="medialist"] > table',
    ];

    const alreadyHidden = new Set(this.hiddenNativeElements.map(({ element }) => element));
    for (const sel of nativeSelectors) {
      const els = Array.from(this.activeDocument.querySelectorAll<HTMLElement>(sel));
      for (const el of els) {
        if (!alreadyHidden.has(el) && el.style.getPropertyValue('display') !== 'none') {
          this.hiddenNativeElements.push({
            element: el,
            priority: el.style.getPropertyPriority('display'),
            value: el.style.getPropertyValue('display'),
          });
          el.style.setProperty('display', 'none', 'important');
          alreadyHidden.add(el);
        }
      }
    }

    // Mount Root Explorer Container directly into form#body_actions or container
    let root = this.activeDocument.getElementById(EXPLORER_ROOT_ID);
    if (!root) {
      root = this.activeDocument.createElement('div');
      root.id = EXPLORER_ROOT_ID;
      root.className = 'nsp-fc-explorer';
      root.dataset.ptActiveExplorer = 'true';

      const insertionTarget = this.activeDocument.querySelector('form#body_actions')
        || this.activeDocument.querySelector('.uir-mediaitems-body')
        || this.activeDocument.querySelector('.uir-nav-tree-wrapper')?.parentElement
        || this.activeDocument.body;

      insertionTarget.appendChild(root);
    }

    root.style.display = '';

    const rawFolder = pageUrl.searchParams.get('folder');
    const folderParam = (rawFolder && rawFolder !== '-15') ? rawFolder : '';

    if (this.explorerShell) {
      if (this.explorerShell.getCurrentFolderId() !== folderParam) {
        void this.explorerShell.loadFilesInFolder(folderParam);
      }
      return;
    }

    this.explorerShell = new ExplorerShell(root, {
      initialFolderId: folderParam,
      pageUrl: pageUrl.href,
      onFolderChange: (folderId) => {
        const next = new URL(pageUrl.href);
        if (folderId && folderId !== '0') next.searchParams.set('folder', folderId);
        else next.searchParams.delete('folder');
        this.viewPublisher?.update(next.href, folderId || '0');
      },
      onSwitchToNative: () => {
        this.isModernMode = false;
        localStorage.setItem(STORAGE_KEY, 'native');
        this.updateToggleButton();
        this.unmountModernExplorer();
      },
      onPermissionDenied: () => {
        this.handlePermissionDenied();
      },
    });

    void this.explorerShell.init();
  }

  private handlePermissionDenied(): void {
    this.isModernMode = false;
    localStorage.setItem(STORAGE_KEY, 'native');
    this.unmountModernExplorer();
    this.updateToggleButton();
    this.showPermissionDeniedToast();
  }

  private showPermissionDeniedToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.toastSurface?.destroy();

    const doc = this.activeDocument;
    this.toastSurface = createShadowSurface({
      document: doc,
      owner: 'file-cabinet-explorer',
      slot: 'fc-rest-denied-toast',
      lane: OVERLAY_LANE.bottomCenter,
      css: TOAST_CSS,
    });

    const status = createRedwoodStatus(doc);
    status.setTone('warning');
    status.setText(t(
      'fileCabinetRestUnavailableToast',
      'Modern File Cabinet Explorer is unavailable: REST Web Services permission is required for your role. Switched to Classic view.',
    ));
    this.toastSurface.root.append(status.element);

    this.toastTimer = setTimeout(() => {
      this.toastSurface?.destroy();
      this.toastSurface = undefined;
      this.toastTimer = undefined;
    }, 7000);
  }

  private unmountModernExplorer(): void {
    this.explorerShell?.destroy();
    this.explorerShell = null;

    const root = this.activeDocument.getElementById(EXPLORER_ROOT_ID);
    root?.remove();

    // Restore native elements
    for (const owned of this.hiddenNativeElements) {
      if (
        owned.element.style.getPropertyValue('display') === 'none'
        && owned.element.style.getPropertyPriority('display') === 'important'
      ) {
        if (owned.value) owned.element.style.setProperty('display', owned.value, owned.priority);
        else owned.element.style.removeProperty('display');
      }
    }
    this.hiddenNativeElements = [];
  }

  async onDisable(): Promise<void> {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.toastSurface?.destroy();
    this.toastSurface = undefined;

    this.unmountModernExplorer();
    this.activeDocument.getElementById(TOGGLE_BTN_ID)?.remove();
    this.activeDocument.getElementById(STYLE_ID)?.remove();
    this.viewPublisher?.dispose();
    this.viewPublisher = undefined;
  }

  async onEnable(context: FeatureContext): Promise<void> {
    await this.onPageLoad(context);
  }
}

export default new FileCabinetExplorerEntry();
