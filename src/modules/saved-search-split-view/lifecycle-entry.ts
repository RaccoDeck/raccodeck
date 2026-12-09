import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveFeatureLifecycleScope } from '../../core/lifecycle-scope-utils';
import {
  findSavedSearchNativePreviewControl,
  getSavedSearchPreviewUrl,
  submitSavedSearchPreviewForm,
} from '../in-search-preview/preview-request';
import {
  createSavedSearchWorkspaceIdentity,
  createSavedSearchWorkspaceInstanceToken,
  getSavedSearchWorkspaceFrameName,
  isSavedSearchWorkspaceCurrent,
  readSavedSearchSplitRatio,
  resolveRuntimeSavedSearchUrl,
  writeSavedSearchSplitRatio,
} from '../in-search-preview/workspace-state';

const SPLIT_BUTTON_ID = 'nsp-saved-search-split-view-btn';
const PREVIEW_BUTTON_ID = 'nsp-saved-search-live-preview-btn';
const CONTAINER_ID = 'nsp-saved-search-split-container';
const STATUS_ID = 'nsp-saved-search-workspace-status';
let directScope: LifecycleScope | undefined;
let activeDocument: Document | undefined;

function nativePreviewControl(root: Document): HTMLElement | null {
  return findSavedSearchNativePreviewControl(undefined, root);
}

function savedSearchForm(root: Document): HTMLFormElement | undefined {
  const nativeForm = nativePreviewControl(root)?.closest<HTMLFormElement>('form');
  if (nativeForm) return nativeForm;
  return Array.from(root.forms).find((form) => /\/app\/common\/search\/search\.nl/i.test(form.getAttribute('action') ?? ''));
}

function actionButtonHost(root: Document): HTMLElement | null {
  const safeHost = (candidate: HTMLElement | null): HTMLElement | null => {
    let host = candidate;
    while (host?.matches('button, input, a, [role="button"]')) host = host.parentElement;
    return host;
  };
  const modernHost = safeHost(root.querySelector<HTMLElement>('.uir-page-title-buttons'));
  if (modernHost) return modernHost;
  const preview = nativePreviewControl(root);
  return safeHost(preview?.closest<HTMLElement>('.uir-button, .uir-multibutton, td') ?? preview?.parentElement ?? null);
}

export { getSavedSearchPreviewUrl } from '../in-search-preview/preview-request';

const lifecycle = (context: FeatureContext): LifecycleScope =>
  resolveFeatureLifecycleScope(context, directScope, (scope) => { directScope = scope; });

function tabSessionStorage(contentWindow: Window): Storage | undefined {
  try {
    return contentWindow.sessionStorage;
  } catch {
    return undefined;
  }
}

function mountSavedSearchSplitView(context: FeatureContext): void {
  const root = context.uiAdapter?.contentDocument ?? document;
  const contentWindow = root.defaultView ?? window;
  const workspace = createSavedSearchWorkspaceIdentity(context.url);
  if (!workspace) return;
  const workspaceInstance = createSavedSearchWorkspaceInstanceToken();
  const scope = lifecycle(context);
  const buttonRow = actionButtonHost(root);
  if (!buttonRow) return;
  activeDocument = root;
  root.getElementById(SPLIT_BUTTON_ID)?.remove();
  root.getElementById(PREVIEW_BUTTON_ID)?.remove();
  root.getElementById(CONTAINER_ID)?.remove();
  root.getElementById(STATUS_ID)?.remove();

  const mainContent = root.getElementById('div__body') ?? root.querySelector<HTMLElement>('.uir-record-type');
  if (!mainContent) return;
  const originalParent = mainContent.parentNode;
  const originalNextSibling = mainContent.nextSibling;
  const form = savedSearchForm(root);
  const originalFormTarget = form?.getAttribute('target');
  const originalCursor = root.body.style.cursor;
  let container: HTMLDivElement | undefined;
  let iframe: HTMLIFrameElement | undefined;
  let previewButton: HTMLButtonElement;
  let active = false;
  let dragging = false;
  const workspaceStorage = tabSessionStorage(contentWindow);
  let splitViewRatio = readSavedSearchSplitRatio(workspaceStorage, workspace);
  let refreshTimer: number | undefined;
  let previewRequested = false;

  const restoreFormTarget = (): void => {
    if (!form) return;
    if (originalFormTarget === null || originalFormTarget === undefined) form.removeAttribute('target');
    else form.setAttribute('target', originalFormTarget);
  };
  const restoreLayout = (): void => {
    if (active && originalParent) {
      if (originalNextSibling?.parentNode === originalParent) originalParent.insertBefore(mainContent, originalNextSibling);
      else originalParent.appendChild(mainContent);
    }
    active = false;
    dragging = false;
    root.body.style.cursor = originalCursor;
    restoreFormTarget();
    container?.remove();
    container = undefined;
    iframe = undefined;
    splitButton.textContent = 'Split View';
    previewButton.style.display = 'none';
  };
  const triggerPreview = async (): Promise<void> => {
    if (!active || !iframe || !form) return;
    if (scope.signal.aborted || !iframe.isConnected) return;
    const runtimeUrl = resolveRuntimeSavedSearchUrl(context.url, root.location?.href ?? context.url);
    if (!isSavedSearchWorkspaceCurrent(workspace, runtimeUrl)) {
      status.textContent = 'Preview stopped: this tab no longer shows the same Saved Search.';
      status.hidden = false;
      return;
    }
    previewButton.disabled = true;
    previewButton.setAttribute('aria-busy', 'true');
    previewButton.textContent = 'Refreshing…';
    status.textContent = 'Refreshing preview from the current draft…';
    status.hidden = false;
    previewRequested = true;
    const submitted = submitSavedSearchPreviewForm(form, iframe.name, runtimeUrl, nativePreviewControl(root));
    if (!submitted) {
      previewRequested = false;
      previewButton.disabled = false;
      previewButton.removeAttribute('aria-busy');
      previewButton.textContent = 'Refresh preview';
      status.textContent = 'Preview could not reach NetSuite’s native Preview control. The saved version was not loaded.';
      status.hidden = false;
    }
  };
  const enableSplit = (): void => {
    if (active || !originalParent) return;
    active = true;
    const nextContainer = root.createElement('div');
    nextContainer.id = CONTAINER_ID;
    nextContainer.dataset.nspSavedSearchWorkspace = workspace.token;
    nextContainer.style.display = 'grid';
    nextContainer.style.gridTemplateRows = `${splitViewRatio}% 12px 1fr`;
    nextContainer.style.height = 'calc(100vh - 120px)';
    nextContainer.style.position = 'relative';
    const topPane = root.createElement('div');
    topPane.style.overflowY = 'auto';
    topPane.style.position = 'relative';
    topPane.style.zIndex = '0';
    const resizer = root.createElement('div');
    resizer.dataset.testid = 'saved-search-split-resizer';
    resizer.style.alignItems = 'center';
    resizer.style.background = '#e5e7eb';
    resizer.style.cursor = 'row-resize';
    resizer.style.display = 'flex';
    resizer.style.justifyContent = 'center';
    resizer.style.userSelect = 'none';
    const handle = root.createElement('div');
    handle.style.background = '#94a3b8';
    handle.style.borderRadius = '2px';
    handle.style.height = '4px';
    handle.style.width = '40px';
    resizer.append(handle);
    const bottomPane = root.createElement('div');
    bottomPane.style.overflow = 'hidden';
    bottomPane.style.position = 'relative';
    const overlay = root.createElement('div');
    Object.assign(overlay.style, {
      display: 'none',
      height: '100%',
      left: '0',
      position: 'absolute',
      top: '0',
      width: '100%',
      zIndex: '10',
    });
    const nextIframe = root.createElement('iframe');
    nextIframe.src = 'about:blank';
    nextIframe.name = getSavedSearchWorkspaceFrameName(workspace, 'split', workspaceInstance);
    nextIframe.dataset.nspSavedSearchWorkspace = workspace.token;
    nextIframe.style.border = 'none';
    nextIframe.style.height = '100%';
    nextIframe.style.width = '100%';
    bottomPane.append(nextIframe, overlay);
    originalParent.insertBefore(nextContainer, mainContent);
    topPane.append(mainContent);
    nextContainer.append(topPane, resizer, bottomPane);
    container = nextContainer;
    iframe = nextIframe;
    splitButton.textContent = 'Exit Split View';
    previewButton.style.display = 'inline-block';
    scope.listen(nextIframe, 'load', () => {
      if (!active || !previewRequested) return;
      previewRequested = false;
      previewButton.disabled = false;
      previewButton.removeAttribute('aria-busy');
      previewButton.textContent = 'Refresh preview';
      status.textContent = 'Preview reflects the current unsaved draft.';
      status.hidden = false;
    });

    scope.listen(resizer, 'mousedown', (event) => {
      event.preventDefault();
      dragging = true;
      overlay.style.display = 'block';
      root.body.style.cursor = 'row-resize';
    });
    scope.listen(root, 'mousemove', (event) => {
      if (!dragging || !container) return;
      const mouseEvent = event as MouseEvent;
      const rect = container.getBoundingClientRect();
      const percentage = Math.max(10, Math.min(90, ((mouseEvent.clientY - rect.top) / rect.height) * 100));
      splitViewRatio = percentage;
      container.style.gridTemplateRows = `${percentage}% 12px 1fr`;
    });
    scope.listen(root, 'mouseup', () => {
      if (!dragging) return;
      dragging = false;
      overlay.style.display = 'none';
      root.body.style.cursor = originalCursor;
      writeSavedSearchSplitRatio(workspaceStorage, workspace, splitViewRatio);
    });
  };

  const splitButton = root.createElement('button');
  splitButton.id = SPLIT_BUTTON_ID;
  splitButton.type = 'button';
  splitButton.textContent = 'Split View';
  splitButton.className = 'pgBntG pgBntB';
  splitButton.style.marginLeft = '8px';
  previewButton = root.createElement('button');
  previewButton.id = PREVIEW_BUTTON_ID;
  previewButton.type = 'button';
  previewButton.textContent = 'Refresh preview';
  previewButton.className = 'pgBntG pgBntB';
  previewButton.style.display = 'none';
  previewButton.style.marginLeft = '8px';
  const status = root.createElement('span');
  status.id = STATUS_ID;
  status.setAttribute('role', 'status');
  status.hidden = true;
  status.style.marginLeft = '8px';
  buttonRow.append(splitButton, previewButton, status);
  scope.trackNode(splitButton);
  scope.trackNode(previewButton);
  scope.trackNode(status);
  scope.add(restoreLayout);
  scope.listen(splitButton, 'click', (event) => {
    event.preventDefault();
    if (active) restoreLayout();
    else enableSplit();
  });
  scope.listen(previewButton, 'click', (event) => {
    event.preventDefault();
    void triggerPreview();
  });
  if (form) {
    const schedulePreview = (): void => {
      if (!active || !iframe) return;
      if (refreshTimer !== undefined) contentWindow.clearTimeout(refreshTimer);
      status.textContent = 'Changes detected. Refreshing preview…';
      status.hidden = false;
      refreshTimer = contentWindow.setTimeout(() => { refreshTimer = undefined; void triggerPreview(); }, 550);
    };
    scope.listen(form, 'input', schedulePreview);
    scope.listen(form, 'change', schedulePreview);
    scope.add(() => { if (refreshTimer !== undefined) contentWindow.clearTimeout(refreshTimer); });
  }
}

const entry: FeatureEntry = {
  onPageLoad: mountSavedSearchSplitView,
  async onDisable(context) {
    await directScope?.dispose();
    directScope = undefined;
    const contextDocument = context.uiAdapter?.contentDocument ?? document;
    for (const root of new Set([activeDocument, contextDocument])) {
      root?.getElementById(SPLIT_BUTTON_ID)?.remove();
      root?.getElementById(PREVIEW_BUTTON_ID)?.remove();
      root?.getElementById(CONTAINER_ID)?.remove();
      root?.getElementById(STATUS_ID)?.remove();
    }
    activeDocument = undefined;
  },
};

export default entry;
