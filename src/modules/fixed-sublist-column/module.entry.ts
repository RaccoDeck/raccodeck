import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

class FixedSublistColumnEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private resizeListener: (() => void) | null = null;
  private targetDocument: Document | null = null;
  private targetWindow: Window | null = null;

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    const targetWindow = targetDocument.defaultView ?? window;
    this.targetDocument = targetDocument;
    this.targetWindow = targetWindow;
    const NS_HEADER_HEIGHT = 96;
    const NS_TABS_HEIGHT = 33;
    const PADDING_HEIGHT = 170;

    const applyMaxHeight = () => {
      const els = targetDocument.querySelectorAll('.uir-machine-table-container');
      for (let i = 0; i < els.length; i++) {
        const element = els[i] as HTMLElement;
        this.bridge?.mark(element);
        this.bridge?.setInlineStyle(element, 'max-height', `${targetWindow.innerHeight - NS_HEADER_HEIGHT - NS_TABS_HEIGHT - PADDING_HEIGHT}px`);
      }
    };

    applyMaxHeight();
    this.resizeListener = applyMaxHeight;
    targetWindow.addEventListener('resize', this.resizeListener);

    const css = `
      body:not([data-page-theme="redwood"]) .uir-machine-table-container[data-nsp-fixed-sublist-column] > table:not(.openList) .listtable>tbody>tr:first-child:not(.uir-machine-row-last):not(.uir-machine-row-focused)>td:first-child,
      body:not([data-page-theme="redwood"]) .uir-machine-table-container[data-nsp-fixed-sublist-column] > table:not(.openList) tbody>tr:first-child>td:first-child {
          z-index: 3;
      } 
      body:not([data-page-theme="redwood"]) .uir-machine-table-container[data-nsp-fixed-sublist-column] > table:not(.openList) .listtable>tbody>tr:not(.uir-machine-row-last):not(.uir-machine-row-focused)>td:first-child,
      body:not([data-page-theme="redwood"]) .uir-machine-table-container[data-nsp-fixed-sublist-column] > table:not(.openList) tbody>tr>td:first-child {
          position: sticky;
          left: 0;
          z-index: 2;
          border-right: 1px solid #e3e3e2 !important;
      } 
      body[data-page-theme="redwood"] .uir-machine-table-container[data-nsp-fixed-sublist-column] > table tr.uir-list-headerrow:first-child > td:first-child,
      body[data-page-theme="redwood"] .uir-machine-table-container[data-nsp-fixed-sublist-column] > table tr.uir-machine-headerrow:first-child > td:first-child {
          top: 0;
          z-index: 3;
      } 
      body[data-page-theme="redwood"] .uir-machine-table-container[data-nsp-fixed-sublist-column] > table tr > td:first-child {
          background-color: white !important;
          position: sticky;
          left: 0;
          z-index: 0;
          border-right: 1px solid #e3e3e2;
      }
      .uir-machine-table-container[data-nsp-fixed-sublist-column]>div:last-child {
          visibility: hidden;
      }
    `;

    this.bridge = createNativeStyleBridge({ moduleId: 'fixed-sublist-column', document: targetDocument, css });
    applyMaxHeight();
  }

  async onDisable(): Promise<void> {
    if (this.resizeListener) {
      this.targetWindow?.removeEventListener('resize', this.resizeListener);
      this.resizeListener = null;
    }

    this.bridge?.destroy();
    this.bridge = null;
    this.targetDocument = null;
    this.targetWindow = null;
  }
}

export default new FixedSublistColumnEntry();
