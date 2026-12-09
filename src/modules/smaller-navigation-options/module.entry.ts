import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const POPOVER_SELECTOR = 'body > div[data-widget="Popover"][data-state="floating"][data-role="popover"][aria-modal="false"][role="dialog"], body[data-page-theme="redwood"] div[data-role="contextmenu"][data-state="floating"][role="dialog"][data-widget="Popover"]';

class SmallerNavigationOptionsEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private observer: MutationObserver | null = null;

  private markPopovers(root: Document): void {
    for (const popover of root.querySelectorAll<HTMLElement>(POPOVER_SELECTOR)) this.bridge?.mark(popover);
  }

  private markAddedPopovers(mutations: readonly MutationRecord[]): void {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches(POPOVER_SELECTOR)) this.bridge?.mark(element);
      }
    }
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    const requestedHeight = Number(context.settings?.['navigation-pixel-height'] ?? 30);
    const height = Number.isFinite(requestedHeight) ? Math.min(80, Math.max(20, requestedHeight)) : 30;

    const css = `
        [data-nsp-smaller-navigation-options] {
            height: initial !important;
            max-height: 600px !important;
        }
        [data-nsp-smaller-navigation-options] div[role="menuitem"][data-widget="MenuItem"] {
            height: ${height}px;
        }
        [data-nsp-smaller-navigation-options] div[role="menuitem"][data-widget="MenuItem"] div[data-widget="MenuItemContent"] {
            height: 28px;
            min-height: 30px;
        }
        body[data-page-theme="redwood"] [data-nsp-smaller-navigation-options] div[data-widget="MenuItem"],
        body[data-page-theme="redwood"] [data-nsp-smaller-navigation-options] div[data-widget="MenuItemContent"] {
            height: 30px;
        }
    `;

    this.bridge = createNativeStyleBridge({ moduleId: 'smaller-navigation-options', document: targetDocument, css });
    this.markPopovers(targetDocument);
    const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.observer = new Observer((mutations) => this.markAddedPopovers(mutations));
    this.observer.observe(targetDocument.documentElement, { childList: true, subtree: true });
  }

  async onDisable(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
    this.bridge?.destroy();
    this.bridge = null;
  }
}

export default new SmallerNavigationOptionsEntry();
