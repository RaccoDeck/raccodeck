import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const DROPDOWN_TARGET_SELECTOR = '.dropdownDiv, div[role="listbox"], div[data-widget="ListBox"], .popupouter';

class SmallerDropdownOptionsEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private observer: MutationObserver | null = null;

  private markDropdowns(root: Document): void {
    for (const target of root.querySelectorAll<HTMLElement>(DROPDOWN_TARGET_SELECTOR)) this.bridge?.mark(target);
  }

  private markAddedDropdowns(mutations: readonly MutationRecord[]): void {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches(DROPDOWN_TARGET_SELECTOR)) this.bridge?.mark(element);
        for (const target of element.querySelectorAll<HTMLElement>(DROPDOWN_TARGET_SELECTOR)) {
          this.bridge?.mark(target);
        }
      }
    }
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    const requestedPadding = Number(context.settings?.['dropdown-pixel-height'] ?? 0);
    const padding = Number.isFinite(requestedPadding) ? Math.min(30, Math.max(0, requestedPadding)) : 0;
    let css = `
        [data-nsp-smaller-dropdown-options] .dropdownNotSelected,
        [data-nsp-smaller-dropdown-options] .dropdownSelected {
            padding: ${padding}px 3px !important;
        }
    `;

    if (targetDocument.body.dataset.pageTheme === 'redwood') {
        css += `
            [data-nsp-smaller-dropdown-options].dropdownDiv > div {
                min-height: 20px !important;
                height: 20px !important;
                padding-top: 0 !important;
                padding-bottom: 0 !important;
            }
            [data-nsp-smaller-dropdown-options][role="listbox"]>table>tbody>tr>td>.uir-multiselect-option {
                padding-top:  0 !important;
                padding-bottom: 0 !important;
            }
            [data-nsp-smaller-dropdown-options][data-widget="ListBox"] li[data-widget="ListItem"],
            [data-nsp-smaller-dropdown-options][data-widget="ListBox"] li[data-widget="ListItem"] > span {
                min-height: 1px;
            }
            [data-nsp-smaller-dropdown-options].popupouter #inner_popup_div[data-multiple="false"] tr {
                height: 20px;   
            }
        `;
    }

    this.bridge = createNativeStyleBridge({ moduleId: 'smaller-dropdown-options', document: targetDocument, css });
    this.markDropdowns(targetDocument);
    const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.observer = new Observer((mutations) => this.markAddedDropdowns(mutations));
    this.observer.observe(targetDocument.documentElement, { childList: true, subtree: true });
  }

  async onDisable(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
    this.bridge?.destroy();
    this.bridge = null;
  }
}

export default new SmallerDropdownOptionsEntry();
