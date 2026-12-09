import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import {
  OVERLAY_LANE,
  OVERLAY_LAYER,
} from '../../core/ui-kit/overlay-layer-manager';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import { findSavedSearchNativePreviewControl, submitSavedSearchPreviewForm } from './preview-request';
import {
  createSavedSearchWorkspaceIdentity,
  createSavedSearchWorkspaceInstanceToken,
  getSavedSearchWorkspaceFrameName,
  isSavedSearchWorkspaceCurrent,
  resolveRuntimeSavedSearchUrl,
} from './workspace-state';

const CONTAINER_ID = 'nsp-isp-container';
const ENVIRONMENT_CONTEXT_BANNER_SELECTOR = '[data-nsp-environment-context-banner="1"]';
const ENVIRONMENT_CONTEXT_GAP_PX = 12;

function nodeMayContainEnvironmentContextBanner(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(ENVIRONMENT_CONTEXT_BANNER_SELECTOR)
    || element.querySelector(ENVIRONMENT_CONTEXT_BANNER_SELECTOR) !== null;
}

export function mutationMayAffectEnvironmentContextBanner(record: MutationRecord): boolean {
  const target = record.target.nodeType === 1
    ? record.target as Element
    : record.target.parentElement;
  return Boolean(target?.closest(ENVIRONMENT_CONTEXT_BANNER_SELECTOR))
    || Array.from(record.addedNodes).some(nodeMayContainEnvironmentContextBanner)
    || Array.from(record.removedNodes).some(nodeMayContainEnvironmentContextBanner);
}
const CSS = `
:host { display: contents; }
#nsp-isp-surface{position:fixed;bottom:0;left:0;width:100%}
#nsp-isp-surface[data-open="true"]{height:40%}
#nsp-isp-surface[data-open="false"]{max-height:35px}
.nsp-isp-button-container{background:#ccc;border:1px solid #bbb;border-bottom:0;border-radius:12px 12px 0 0;display:flex;align-items:center;justify-content:center;gap:4px;height:34px;width:220px}
.nsp-isp-button{background:#f2f2f2;color:#333;border:1px solid #b2b2b2;padding:0 12px;font-size:13px;font-weight:600;border-radius:4px;height:26px;cursor:pointer}
#nsp-isp-surface iframe{background:#ccc;position:absolute;top:39px;width:100%;border:0}
#nsp-isp-dragbar{height:5px;background:#c1c1c2;cursor:row-resize}
#nsp-isp-loading{position:absolute;z-index:1;top:39px;left:0;width:100%;height:calc(100% - 39px);background:#ccc;display:flex;align-items:center;justify-content:center}
.nsp-lds-ring{display:inline-block;position:relative;width:80px;height:80px}
.nsp-lds-ring div{box-sizing:border-box;display:block;position:absolute;width:64px;height:64px;margin:8px;border:8px solid #fff;border-radius:50%;animation:nsp-lds-ring 1.2s cubic-bezier(.5,0,.5,1) infinite;border-color:#fff transparent transparent transparent}
.nsp-lds-ring div:nth-child(1){animation-delay:-.45s}.nsp-lds-ring div:nth-child(2){animation-delay:-.3s}.nsp-lds-ring div:nth-child(3){animation-delay:-.15s}
@keyframes nsp-lds-ring{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}
`;

let directScope: LifecycleScope | undefined;
let activeDocument: Document | undefined;

const FRAME_NATIVE_CSS = `
[data-nsp-in-search-preview] { display: none !important; }
`;

function lifecycle(context: FeatureContext): LifecycleScope {
  if (context.scope) return context.scope;
  void directScope?.dispose();
  directScope = new LifecycleScope();
  return directScope;
}

function previewButton(root: Document): HTMLElement | null {
  return findSavedSearchNativePreviewControl(undefined, root);
}

function mountSearchPreviewWorkspace(context: FeatureContext): void {
  const root = context.uiAdapter?.contentDocument ?? document;
  const contentWindow = root.defaultView ?? window;
  if (!previewButton(root)) return;
  const workspace = createSavedSearchWorkspaceIdentity(context.url);
  if (!workspace) return;
  const workspaceInstance = createSavedSearchWorkspaceInstanceToken();
  const scope = lifecycle(context);
  activeDocument = root;

  const nativeScrollContainer = root.getElementById('body');
  const scrollSpacer = root.getElementById('div__body') ?? root.body;
  const scrollSpacerPadding = scrollSpacer.style.getPropertyValue('padding-bottom');
  const scrollSpacerPaddingPriority = scrollSpacer.style.getPropertyPriority('padding-bottom');
  const bodyMargin = root.body.style.getPropertyValue('margin-bottom');
  const bodyMarginPriority = root.body.style.getPropertyPriority('margin-bottom');
  const form = previewButton(root)?.closest<HTMLFormElement>('form');
  const formTarget = form?.getAttribute('target');
  const formAction = form?.getAttribute('action');
  let firstExpand = true;
  const frameNativeBridges = new Map<Document, NativeStyleBridge>();
  let dragging = false;
  let draggingPointerId: number | undefined;
  let contextBannerClearance = 0;

  const shadowSurface = createShadowSurface({
    document: root,
    owner: 'in-search-preview',
    slot: 'docked-preview',
    css: CSS,
    layer: OVERLAY_LAYER.panel,
    depth: 2,
    lane: OVERLAY_LANE.free,
  });
  shadowSurface.host.id = CONTAINER_ID;
  scope.add(() => shadowSurface.destroy());

  const container = root.createElement('div');
  container.id = 'nsp-isp-surface';
  container.dataset.open = 'false';
  container.dataset.nspSavedSearchWorkspace = workspace.token;
  const controls = root.createElement('div');
  controls.className = 'nsp-isp-button-container';
  const expand = root.createElement('button');
  expand.id = 'nsp-isp-expand';
  expand.className = 'nsp-isp-button';
  expand.type = 'button';
  expand.textContent = 'Expand';
  const collapse = root.createElement('button');
  collapse.id = 'nsp-isp-collapse';
  collapse.className = 'nsp-isp-button';
  collapse.type = 'button';
  collapse.textContent = 'Collapse';
  collapse.style.display = 'none';
  const refresh = root.createElement('button');
  refresh.id = 'nsp-isp-preview';
  refresh.className = 'nsp-isp-button';
  refresh.type = 'button';
  refresh.textContent = 'Preview';
  const status = root.createElement('span');
  status.id = 'nsp-isp-workspace-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  Object.assign(status.style, {
    background: '#fff4ce',
    border: '1px solid #c8a54b',
    borderRadius: '4px',
    color: '#3b2f00',
    maxWidth: '420px',
    padding: '6px 8px',
    position: 'absolute',
    right: '8px',
    top: '39px',
    zIndex: '2',
  });
  controls.append(expand, collapse, refresh);
  const dragbar = root.createElement('div');
  dragbar.id = 'nsp-isp-dragbar';
  const loading = root.createElement('div');
  loading.id = 'nsp-isp-loading';
  loading.style.display = 'none';
  const ring = root.createElement('div');
  ring.className = 'nsp-lds-ring';
  ring.append(
    root.createElement('div'),
    root.createElement('div'),
    root.createElement('div'),
    root.createElement('div'),
  );
  loading.append(ring);
  const iframe = root.createElement('iframe');
  iframe.name = getSavedSearchWorkspaceFrameName(workspace, 'docked', workspaceInstance);
  iframe.dataset.nspSavedSearchWorkspace = workspace.token;
  iframe.src = 'about:blank';
  iframe.style.display = 'none';
  container.append(controls, status, dragbar, loading, iframe);
  shadowSurface.root.append(container);
  scope.trackNode(container);

  const restoreForm = (): void => {
    if (!form) return;
    if (formTarget === null || formTarget === undefined) form.removeAttribute('target');
    else form.setAttribute('target', formTarget);
    if (formAction === null || formAction === undefined) form.removeAttribute('action');
    else form.setAttribute('action', formAction);
  };
  const setBodySpacing = (value: string): void => {
    scrollSpacer.style.setProperty('padding-bottom', value, 'important');
  };
  const updateContextBannerClearance = (): void => {
    const banner = root.querySelector<HTMLElement>(ENVIRONMENT_CONTEXT_BANNER_SELECTOR);
    if (!banner) {
      contextBannerClearance = 0;
      container.style.bottom = '0px';
      calculateBodySpacing();
      return;
    }
    const bounds = banner.getBoundingClientRect();
    contextBannerClearance = Math.max(
      0,
      Math.ceil(contentWindow.innerHeight - bounds.top + ENVIRONMENT_CONTEXT_GAP_PX),
    );
    container.style.bottom = `${contextBannerClearance}px`;
    calculateBodySpacing();
  };
  let contextBannerClearanceFrame: number | undefined;
  let contextBannerClearanceFallback: number | undefined;
  const flushContextBannerClearance = (): void => {
    if (contextBannerClearanceFrame !== undefined) {
      contentWindow.cancelAnimationFrame(contextBannerClearanceFrame);
      contextBannerClearanceFrame = undefined;
    }
    if (contextBannerClearanceFallback !== undefined) {
      contentWindow.clearTimeout(contextBannerClearanceFallback);
      contextBannerClearanceFallback = undefined;
    }
    if (!scope.signal.aborted) updateContextBannerClearance();
  };
  const scheduleContextBannerClearance = (): void => {
    if (contextBannerClearanceFrame !== undefined) return;
    contextBannerClearanceFrame = contentWindow.requestAnimationFrame(flushContextBannerClearance);
    // Hidden tabs can indefinitely defer animation frames; retain a bounded fallback.
    contextBannerClearanceFallback = contentWindow.setTimeout(flushContextBannerClearance, 32);
  };
  const calculateBodySpacing = (): void => {
    const panelHeight = container.dataset.open === 'true'
      ? (container.style.height || '40%')
      : '34px';
    setBodySpacing(
      contextBannerClearance > 0
        ? `calc(${panelHeight} + ${contextBannerClearance}px)`
        : panelHeight,
    );
  };
  const syncPreviewSurfaceHeight = (): void => {
    const previewHeight = Math.max(0, container.offsetHeight - 39);
    iframe.style.height = `${previewHeight}px`;
    loading.style.height = `${previewHeight}px`;
  };
  const alignSearchTabsWithViewport = (): void => {
    const searchTabs = root.querySelector<HTMLElement>('.uir-tab-list-tabs');
    if (!searchTabs) return;
    if (nativeScrollContainer) {
      const top = Math.max(
        0,
        Math.round(
          nativeScrollContainer.scrollTop
          + searchTabs.getBoundingClientRect().top
          - nativeScrollContainer.getBoundingClientRect().top,
        ),
      );
      nativeScrollContainer.scrollTo({ top, behavior: 'auto' });
      return;
    }
    const top = Math.max(0, Math.round(contentWindow.scrollY + searchTabs.getBoundingClientRect().top));
    contentWindow.scrollTo({ top, behavior: 'auto' });
  };
  const expandPreview = (): void => {
    const wasOpen = container.dataset.open === 'true';
    container.dataset.open = 'true';
    expand.style.display = 'none';
    collapse.style.display = 'inline';
    iframe.style.display = 'block';
    if (!wasOpen && firstExpand) loading.style.display = 'flex';
    updateContextBannerClearance();
    syncPreviewSurfaceHeight();
    calculateBodySpacing();
    if (!wasOpen) alignSearchTabsWithViewport();
    if (firstExpand) {
      firstExpand = false;
      void runPreview();
    }
  };
  const collapsePreview = (): void => {
    container.dataset.open = 'false';
    expand.style.display = 'inline';
    collapse.style.display = 'none';
    loading.style.display = 'none';
    iframe.style.display = 'none';
    restoreForm();
    calculateBodySpacing();
  };
  const runPreview = async (): Promise<void> => {
    firstExpand = false;
    expandPreview();
    iframe.style.opacity = '0';
    loading.style.display = 'flex';
    await new Promise<void>((resolve) => {
      scope.timeout(resolve, 100);
      scope.listen(scope.signal, 'abort', () => resolve(), { once: true });
    });
    if (scope.signal.aborted) return;
    if (!form) return;
    const runtimeUrl = resolveRuntimeSavedSearchUrl(context.url, root.location?.href ?? context.url);
    if (!isSavedSearchWorkspaceCurrent(workspace, runtimeUrl)) {
      loading.style.display = 'none';
      iframe.style.opacity = '1';
      status.textContent = 'Preview stopped: this tab no longer shows the same Saved Search.';
      status.hidden = false;
      return;
    }
    status.textContent = '';
    status.hidden = true;
    const submitted = submitSavedSearchPreviewForm(form, iframe.name, runtimeUrl, previewButton(root));
    if (!submitted) {
      loading.style.display = 'none';
      iframe.style.opacity = '1';
      status.textContent = 'Preview could not reach NetSuite’s native Preview control. The saved version was not loaded.';
      status.hidden = false;
    }
    calculateBodySpacing();
  };
  const resize = (clientY: number): void => {
    if (!dragging) return;
    const height = Math.max(120, contentWindow.innerHeight - contextBannerClearance - clientY);
    container.style.height = `${height + 34}px`;
    iframe.style.height = `${height - 5}px`;
    loading.style.height = `${height - 5}px`;
    calculateBodySpacing();
  };
  const finishResize = (): void => {
    if (!dragging) return;
    dragging = false;
    draggingPointerId = undefined;
    loading.style.display = 'none';
    calculateBodySpacing();
  };

  scope.listen(expand, 'click', expandPreview);
  scope.listen(collapse, 'click', collapsePreview);
  scope.listen(refresh, 'click', () => { void runPreview(); });
  if (typeof contentWindow.PointerEvent === 'function') {
    scope.listen(dragbar, 'pointerdown', (event) => {
      const pointerEvent = event as PointerEvent;
      pointerEvent.preventDefault();
      dragging = true;
      draggingPointerId = pointerEvent.pointerId;
      loading.style.display = 'flex';
      dragbar.setPointerCapture?.(pointerEvent.pointerId);
      calculateBodySpacing();
    });
    scope.listen(dragbar, 'pointermove', (event) => {
      const pointerEvent = event as PointerEvent;
      if (pointerEvent.pointerId === draggingPointerId) resize(pointerEvent.clientY);
    });
    scope.listen(dragbar, 'pointerup', (event) => {
      const pointerEvent = event as PointerEvent;
      if (pointerEvent.pointerId === draggingPointerId) finishResize();
    });
    scope.listen(dragbar, 'pointercancel', finishResize);
  }
  scope.listen(dragbar, 'mousedown', (event) => {
    event.preventDefault();
    dragging = true;
    loading.style.display = 'flex';
    calculateBodySpacing();
  });
  scope.listen(root, 'mousemove', (event) => resize((event as MouseEvent).clientY));
  scope.listen(root, 'mouseup', () => {
    if (!dragging) return;
    dragging = false;
    loading.style.display = 'none';
    calculateBodySpacing();
  });
  scope.listen(contentWindow, 'resize', updateContextBannerClearance);
  const MutationObserverConstructor = contentWindow.MutationObserver;
  if (root.documentElement && MutationObserverConstructor) {
    const bannerObserver = new MutationObserverConstructor((records) => {
      if (records.some(mutationMayAffectEnvironmentContextBanner)) {
        scheduleContextBannerClearance();
      }
    });
    scope.observe(bannerObserver, root.documentElement, { childList: true, subtree: true });
  }
  scope.listen(root, 'keydown', (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.ctrlKey && keyEvent.shiftKey && keyEvent.key.toLowerCase() === 'p') {
      keyEvent.preventDefault();
      if (container.dataset.open === 'true') collapsePreview();
      else expandPreview();
    } else if (keyEvent.ctrlKey && !keyEvent.shiftKey && keyEvent.key.toLowerCase() === 'p') {
      keyEvent.preventDefault();
      void runPreview();
    }
  });
  scope.listen(iframe, 'load', () => {
    if (scope.signal.aborted) return;
    try {
      const frameDocument = iframe.contentDocument;
      if (frameDocument?.body) {
        const previousBridge = frameNativeBridges.get(frameDocument);
        previousBridge?.destroy();
        const bridge = createNativeStyleBridge({
          moduleId: 'in-search-preview',
          document: frameDocument,
          css: FRAME_NATIVE_CSS,
        });
        for (const target of frameDocument.querySelectorAll<HTMLElement>('#div__header,#div__alert,#footer_actions_form>.uir_control_bar,#body>.uir-page-title,#body>.uir-list-title,.uir_filters,.uir-control-bar')) {
          bridge.mark(target);
        }
        frameNativeBridges.set(frameDocument, bridge);
      }
    } catch {
      // A cross-origin preview remains usable without cosmetic frame changes.
    }
    loading.style.display = 'none';
    iframe.style.opacity = '1';
    syncPreviewSurfaceHeight();
    calculateBodySpacing();
  });
  scope.add(() => {
    if (contextBannerClearanceFrame !== undefined || contextBannerClearanceFallback !== undefined) {
      flushContextBannerClearance();
    }
    for (const bridge of frameNativeBridges.values()) bridge.destroy();
    frameNativeBridges.clear();
    restoreForm();
    if (scrollSpacerPadding) {
      scrollSpacer.style.setProperty('padding-bottom', scrollSpacerPadding, scrollSpacerPaddingPriority);
    } else {
      scrollSpacer.style.removeProperty('padding-bottom');
    }
    if (bodyMargin) root.body.style.setProperty('margin-bottom', bodyMargin, bodyMarginPriority);
    else root.body.style.removeProperty('margin-bottom');
  });
  updateContextBannerClearance();
}

const entry: FeatureEntry = {
  onPageLoad: mountSearchPreviewWorkspace,
  async onDisable(context) {
    await directScope?.dispose();
    directScope = undefined;
    const contextDocument = context.uiAdapter?.contentDocument ?? document;
    activeDocument?.getElementById(CONTAINER_ID)?.remove();
    if (contextDocument !== activeDocument) {
      contextDocument.getElementById(CONTAINER_ID)?.remove();
    }
    activeDocument = undefined;
  },
};

export default entry;
