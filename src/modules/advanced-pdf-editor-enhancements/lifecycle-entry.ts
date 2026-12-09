import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { installAdvancedPdfRaccoDeck } from '../advanced-pdf-template-documenter/advanced-pdf-power-tools';

let directScope: LifecycleScope | undefined;

function mountAdvancedPdfEditorEnhancements(context: FeatureContext): void {
  let scope = context.scope;
  if (!scope) {
    void directScope?.dispose();
    directScope = new LifecycleScope();
    scope = directScope;
  }
  installAdvancedPdfRaccoDeck(context.uiAdapter?.contentDocument ?? document, context.url, {
    scope,
    settings: context.settings,
  });
}

const entry: FeatureEntry = {
  onEnable() {},
  async onDisable(context) {
    if (context.scope) return;
    await directScope?.dispose();
    directScope = undefined;
  },
  onPageLoad: mountAdvancedPdfEditorEnhancements,
};

export default entry;
