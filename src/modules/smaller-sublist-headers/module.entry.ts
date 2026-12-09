import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const HEADER_SELECTOR = 'tr.uir-machine-headerrow, tr.uir-list-headerrow';

class SmallerSublistHeadersEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private observer: MutationObserver | null = null;

  private markHeaders(root: Document): void {
    for (const header of root.querySelectorAll<HTMLElement>(HEADER_SELECTOR)) this.bridge?.mark(header);
  }

  private markAddedHeaders(mutations: readonly MutationRecord[]): void {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches(HEADER_SELECTOR)) this.bridge?.mark(element);
        for (const header of element.querySelectorAll<HTMLElement>(HEADER_SELECTOR)) {
          this.bridge?.mark(header);
        }
      }
    }
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    const css = `
        tr[data-nsp-smaller-sublist-headers] {
            white-space: nowrap !important;
        }
    `;

    this.bridge = createNativeStyleBridge({ moduleId: 'smaller-sublist-headers', document: targetDocument, css });
    this.markHeaders(targetDocument);
    const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.observer = new Observer((mutations) => this.markAddedHeaders(mutations));
    this.observer.observe(targetDocument.documentElement, { childList: true, subtree: true });
  }

  async onDisable(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
    this.bridge?.destroy();
    this.bridge = null;
  }
}

export default new SmallerSublistHeadersEntry();
