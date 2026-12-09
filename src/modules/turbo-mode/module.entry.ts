import type { FeatureEntry } from '../../core/feature-contract';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

let activeContentDocument: Document = document;
let activeBridge: NativeStyleBridge | null = null;

function mountTurboMode(context: Parameters<NonNullable<FeatureEntry['onEnable']>>[0]): void {
  const nextDocument = context.uiAdapter?.contentDocument ?? document;
  if (nextDocument !== activeContentDocument) {
    activeBridge?.destroy();
    activeBridge = null;
    activeContentDocument = nextDocument;
  }
  if (activeBridge) return;
  activeBridge = createNativeStyleBridge({
    moduleId: 'turbo-mode',
    document: activeContentDocument,
    css: `
    html[data-nsp-turbo-mode] *:not([id^="nsp-"]):not([data-nsp-field-id-badge]):not(.nsp-line-id-badge),
    html[data-nsp-turbo-mode] *:not([id^="nsp-"]):not([data-nsp-field-id-badge]):not(.nsp-line-id-badge)::before,
    html[data-nsp-turbo-mode] *:not([id^="nsp-"]):not([data-nsp-field-id-badge]):not(.nsp-line-id-badge)::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      animation-delay: 0ms !important;
      transition-duration: 0.01ms !important;
      transition-delay: 0ms !important;
    }
    html[data-nsp-turbo-mode] { scroll-behavior: auto !important; }
  `,
  });
  activeBridge.mark(activeContentDocument.documentElement);
}

const entry: FeatureEntry = {
  onEnable(context) {
    mountTurboMode(context);
  },

  onDisable() {
    activeBridge?.destroy();
    activeBridge = null;
  },

  onPageLoad(context) {
    mountTurboMode(context);
  },
};

export default entry;
