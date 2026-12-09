import type { FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const TOOLBAR_ATTR = 'data-nsp-text-enhance-toolbar-detacher';
const HOST_ATTR = 'data-nsp-text-enhance-toolbar-detacher-host';
const ICON_ATTR = 'data-nsp-text-enhance-toolbar-detacher-icon';

interface OriginalStyle {
  display: string;
  margin: string;
  verticalAlign: string;
}

interface DetachedToolbar {
  host: HTMLElement;
  originalNextSibling: ChildNode | null;
  originalParent: Node;
  toolbarStyle: OriginalStyle;
  wrapper: HTMLElement;
  wrapperStyle: Pick<CSSStyleDeclaration, 'overflow' | 'position'>;
}

const detachedToolbars = new Map<HTMLElement, DetachedToolbar>();
let unsubscribeMutations: (() => void) | undefined;
let activeContentDocument: Document = document;
let activeBridge: NativeStyleBridge | null = null;

function ensureTextEnhanceToolbarStyle(): void {
  if (activeBridge) return;
  activeBridge = createNativeStyleBridge({
    moduleId: 'text-enhance-toolbar-detacher',
    document: activeContentDocument,
    css: `
    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] {
      align-items: flex-start !important;
      display: inline-flex !important;
      left: calc(100% + 6px) !important;
      min-height: 24px !important;
      position: absolute !important;
      top: 0 !important;
      z-index: 20 !important;
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] .uir-text-area-toolbar {
      display: inline-flex !important;
      align-items: flex-start !important;
      margin: 0 !important;
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] [data-widget="SplitButton"] {
      display: inline-flex !important;
      align-items: center !important;
      min-height: 24px !important;
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] button[aria-label="Clean up"] {
      align-items: center !important;
      display: inline-flex !important;
      justify-content: center !important;
      width: 28px !important;
      min-width: 28px !important;
      max-width: 28px !important;
      padding-left: 2px !important;
      padding-right: 2px !important;
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] button[aria-label="Clean up"] label {
      display: none !important;
    }

    [data-nsp-text-enhance-toolbar-detacher] [${ICON_ATTR}="1"] {
      display: block !important;
      flex: 0 0 24px;
      height: 24px;
      opacity: 1 !important;
      width: 24px;
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] button[aria-label="Clean up"]:active [${ICON_ATTR}="1"],
    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] button[aria-label="Clean up"]:focus-visible [${ICON_ATTR}="1"] {
      filter: brightness(0.9);
    }

    [data-nsp-text-enhance-toolbar-detacher][${HOST_ATTR}="1"] [data-widget="MenuButton"] {
      width: 24px !important;
      min-width: 24px !important;
      max-width: 24px !important;
      padding-left: 0 !important;
      padding-right: 0 !important;
    }
  `,
  });
}

function findDirectToolbar(wrapper: HTMLElement): HTMLElement | undefined {
  return Array.from(wrapper.children).find(
    (child): child is HTMLElement =>
      child.nodeType === 1 && (child as HTMLElement).classList.contains('uir-text-area-toolbar'),
  );
}

function isTextEnhanceToolbar(toolbar: HTMLElement): boolean {
  return Boolean(
    toolbar.querySelector(
      '[data-automation-id^="ToolBarPanelButton_"], [data-widget="SplitButton"], button[aria-label="Clean up"]',
    ),
  );
}

function remember(toolbar: HTMLElement, state: DetachedToolbar): void {
  if (!detachedToolbars.has(toolbar)) {
    detachedToolbars.set(toolbar, state);
  }
}

function createHost(ownerDocument: Document): HTMLElement {
  const host = ownerDocument.createElement('span');
  host.className = 'nsp-text-enhance-toolbar-detacher-host';
  host.setAttribute(HOST_ATTR, '1');
  return host;
}

function createSparkleIcon(ownerDocument: Document): SVGSVGElement {
  const icon = createSvgIcon(ownerDocument, 'sparkles', { size: 24 });
  icon.setAttribute(ICON_ATTR, '1');
  return icon;
}

function ensureCompactIcon(toolbar: HTMLElement): void {
  const cleanButton = toolbar.querySelector<HTMLElement>('button[aria-label="Clean up"]');
  if (!cleanButton || cleanButton.querySelector(`[${ICON_ATTR}="1"]`)) return;

  cleanButton.append(createSparkleIcon(toolbar.ownerDocument));
}

function detachToolbar(wrapper: HTMLElement, toolbar: HTMLElement): boolean {
  if (toolbar.getAttribute(TOOLBAR_ATTR) === '1') return false;
  if (!isTextEnhanceToolbar(toolbar)) return false;
  if (!wrapper.querySelector('textarea')) return false;
  if (wrapper.querySelector('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]')) return false;

  const originalParent = toolbar.parentNode;
  if (!originalParent || !wrapper.parentNode) return false;

  const host = createHost(wrapper.ownerDocument);
  ensureTextEnhanceToolbarStyle();
  activeBridge?.mark(host);
  ensureCompactIcon(toolbar);
  remember(toolbar, {
    host,
    originalNextSibling: toolbar.nextSibling,
    originalParent,
    toolbarStyle: {
      display: toolbar.style.display,
      margin: toolbar.style.margin,
      verticalAlign: toolbar.style.verticalAlign,
    },
    wrapper,
    wrapperStyle: {
      overflow: wrapper.style.overflow,
      position: wrapper.style.position,
    },
  });

  const wrapperPosition = (wrapper.ownerDocument.defaultView ?? window).getComputedStyle(wrapper).position;
  if (!wrapperPosition || wrapperPosition === 'static') {
    wrapper.style.position = 'relative';
  }
  wrapper.style.overflow = 'visible';
  toolbar.style.display = 'inline-block';
  toolbar.style.margin = '0';
  toolbar.style.verticalAlign = 'top';
  toolbar.setAttribute(TOOLBAR_ATTR, '1');

  wrapper.append(host);
  host.append(toolbar);
  return true;
}

export function detachTextEnhanceToolbars(root: ParentNode = document): number {
  let detached = 0;

  root.querySelectorAll<HTMLElement>('.uir-text-area-wrapper').forEach((wrapper) => {
    const toolbar = findDirectToolbar(wrapper);
    if (!toolbar) return;
    if (detachToolbar(wrapper, toolbar)) detached += 1;
  });

  return detached;
}

function refresh(): void {
  detachTextEnhanceToolbars(activeContentDocument);
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  activeBridge?.destroy();
  activeBridge = null;

  for (const [toolbar, state] of detachedToolbars.entries()) {
    if (state.originalParent.isConnected) {
      if (state.originalNextSibling?.parentNode === state.originalParent) {
        state.originalParent.insertBefore(toolbar, state.originalNextSibling);
      } else {
        state.originalParent.appendChild(toolbar);
      }
    }

    state.wrapper.style.overflow = state.wrapperStyle.overflow;
    state.wrapper.style.position = state.wrapperStyle.position;
    toolbar.style.display = state.toolbarStyle.display;
    toolbar.style.margin = state.toolbarStyle.margin;
    toolbar.style.verticalAlign = state.toolbarStyle.verticalAlign;
    toolbar.removeAttribute(TOOLBAR_ATTR);
    toolbar.querySelectorAll(`[${ICON_ATTR}="1"]`).forEach((icon) => icon.remove());
    state.host.remove();
  }

  detachedToolbars.clear();
}

const entry: FeatureEntry = {
  onEnable(context) {
    cleanup();
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    refresh();
    unsubscribeMutations = subscribeDomMutations(
      'text-enhance-toolbar-detacher',
      refresh,
      activeContentDocument.documentElement,
    );
  },
  onDisable() {
    cleanup();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.contentDocument ?? document;
    if (nextDocument !== activeContentDocument) {
      cleanup();
      activeContentDocument = nextDocument;
      unsubscribeMutations = subscribeDomMutations(
        'text-enhance-toolbar-detacher',
        refresh,
        activeContentDocument.documentElement,
      );
    }
    refresh();
  },
};

export default entry;
