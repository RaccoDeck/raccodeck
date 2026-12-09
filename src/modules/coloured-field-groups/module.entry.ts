import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const FIELD_GROUP_TARGET_SELECTOR = '.uir-field-group-title, [data-widget="FieldGroup"] div:first-child:has([data-widget-section="title"])';

class ColouredFieldGroupsEntry implements FeatureEntry {
  private bridge: NativeStyleBridge | null = null;
  private observer: MutationObserver | null = null;

  private markFieldGroups(root: Document): void {
    for (const target of root.querySelectorAll<HTMLElement>(FIELD_GROUP_TARGET_SELECTOR)) this.bridge?.mark(target);
  }

  private markAddedFieldGroups(mutations: readonly MutationRecord[]): void {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches(FIELD_GROUP_TARGET_SELECTOR)) this.bridge?.mark(element);
        for (const target of element.querySelectorAll<HTMLElement>(FIELD_GROUP_TARGET_SELECTOR)) {
          this.bridge?.mark(target);
        }
      }
    }
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    if (targetDocument.body.dataset.pageTheme === 'redwood') {
      const htmlStyles = `
          [data-nsp-coloured-field-groups] {
              background-color: #cddfe4;
              color: #00688c;
              border-radius: 3px;
              padding: 2px 0;
              display: flex;
          }
      `;
      this.bridge = createNativeStyleBridge({ moduleId: 'coloured-field-groups', document: targetDocument, css: htmlStyles });
      this.markFieldGroups(targetDocument);
      const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
      this.observer = new Observer((mutations) => this.markAddedFieldGroups(mutations));
      this.observer.observe(targetDocument.documentElement, { childList: true, subtree: true });
    }
  }

  async onDisable(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
    this.bridge?.destroy();
    this.bridge = null;
  }
}

export default new ColouredFieldGroupsEntry();
