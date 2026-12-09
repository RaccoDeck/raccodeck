import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const ACCOUNT_TARGET_SELECTOR = '[data-header="user-account"], button[data-testid="omni-box-role-avatar-button"], button[telemetryid="role-avatar-button"]';
let activeBridge: NativeStyleBridge | null = null;
let activeObserver: MutationObserver | null = null;

function markAccountTargets(root: Document): void {
  for (const target of root.querySelectorAll<HTMLElement>(ACCOUNT_TARGET_SELECTOR)) activeBridge?.mark(target);
}

function markAddedAccountTargets(mutations: readonly MutationRecord[]): void {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== 1) continue;
      const element = node as HTMLElement;
      if (element.matches(ACCOUNT_TARGET_SELECTOR)) activeBridge?.mark(element);
      for (const target of element.querySelectorAll<HTMLElement>(ACCOUNT_TARGET_SELECTOR)) {
        activeBridge?.mark(target);
      }
    }
  }
}

function mountAccountInfoHiding(context: FeatureContext): void {
  activeObserver?.disconnect();
  activeBridge?.destroy();
  const targetDocument = context.uiAdapter?.hostDocument ?? document;
  activeBridge = createNativeStyleBridge({
    moduleId: 'hide-account-info',
    document: targetDocument,
    css: `
    [data-nsp-hide-account-info][data-header="user-account"] {
      display: none !important;
    }
    [data-nsp-hide-account-info][data-testid="omni-box-role-avatar-button"]
      .ns-ui-host-omni-box-role-avatar-button__company,
    [data-nsp-hide-account-info][telemetryid="role-avatar-button"]
      .ns-ui-host-omni-box-role-avatar-button__company {
      display: none !important;
    }
  `,
  });
  markAccountTargets(targetDocument);
  const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
  activeObserver = new Observer((mutations) => markAddedAccountTargets(mutations));
  activeObserver.observe(targetDocument.documentElement, { childList: true, subtree: true });
}

const entry: FeatureEntry = {
  onEnable: mountAccountInfoHiding,
  onPageLoad: mountAccountInfoHiding,

  onDisable: () => {
    activeObserver?.disconnect();
    activeObserver = null;
    activeBridge?.destroy();
    activeBridge = null;
  },
};

export default entry;
