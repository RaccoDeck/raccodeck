import type { NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

let sequence = 0;

/** Attribute/CSS ownership never changes another feature's saved inline styles. */
export function createFieldOptionHighlights(doc: Document) {
  const owner = `field-option-highlight-${++sequence}`;
  let bridge: NativeStyleBridge | undefined;
  const clear = (): void => {
    bridge?.destroy();
    bridge = undefined;
  };
  return {
    clear,
    apply(fields: readonly NetSuiteFieldReference[]): void {
      clear();
      if (!fields.length) return;
      bridge = createNativeStyleBridge({ document: doc, moduleId: owner,
        css: `[data-nsp-${owner}] { outline: 2px solid var(--nsp-rds-border-focus, #447a88); outline-offset: 2px; }` });
      for (const field of fields) {
        for (const element of [field.labelElement, field.valueElement]) {
          if (!element || element.ownerDocument !== doc || !element.isConnected) continue;
          bridge.mark(element);
        }
      }
    },
    dispose: clear,
  };
}
