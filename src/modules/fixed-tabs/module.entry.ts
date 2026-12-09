import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const TAB_ROW_SELECTOR = '#div__body > table.uir-table-block.uir_form_tab_container > tbody > tr:nth-child(1), #results_tab_div > div > table > tbody > tr:nth-child(1), .nltabcontent > .uir-table-block > tbody > tr:nth-child(1)';

class FixedTabsEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private observer: MutationObserver | null = null;

  private markTabs(root: Document): void {
    for (const tabRow of root.querySelectorAll<HTMLElement>(TAB_ROW_SELECTOR)) this.bridge?.mark(tabRow);
  }

  private markAddedTabs(mutations: readonly MutationRecord[]): void {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches(TAB_ROW_SELECTOR)) this.bridge?.mark(element);
        for (const tabRow of element.querySelectorAll<HTMLElement>(TAB_ROW_SELECTOR)) {
          this.bridge?.mark(tabRow);
        }
      }
    }
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    if (context.url.includes('&l=T')) return;
    const targetDocument = context.uiAdapter?.contentDocument ?? document;

    let level1Styles = '';
    let level2Styles = '';

    if (targetDocument.body.dataset.pageTheme === 'redwood') {
        level1Styles = `
            background-color: white !important;
            top: 0px !important;
        `;
        level2Styles = `
            background-color: rgb(251 249 248) !important;
            top: 49px !important;
        `;
    }

    const css = `
    #div__body > table.uir-table-block.uir_form_tab_container > tbody > tr[data-nsp-fixed-tabs] {
        position: sticky;
        top: 2px;
        z-index: 9;
        ${level1Styles}
    }
    #results_tab_div > div > table > tbody > tr[data-nsp-fixed-tabs],
    .nltabcontent > .uir-table-block > tbody > tr[data-nsp-fixed-tabs] {
        position: sticky;
        top: 32px;
        z-index: 9;
        ${level2Styles}
    }`;

    this.bridge = createNativeStyleBridge({ moduleId: 'fixed-tabs', document: targetDocument, css });
    this.markTabs(targetDocument);
    const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.observer = new Observer((mutations) => this.markAddedTabs(mutations));
    this.observer.observe(targetDocument.documentElement, { childList: true, subtree: true });
  }

  async onDisable(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
    this.bridge?.destroy();
    this.bridge = null;
  }
}

export default new FixedTabsEntry();
