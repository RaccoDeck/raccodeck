import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import {
  disposeSuiteScriptContentSearchPanel,
  renderSuiteScriptContentSearchPanel,
} from './secured-panel';
export { setupSuiteScriptContentSearchBackground } from './background.entry';

export async function renderSearchPanel(
  container: HTMLElement,
  context?: FeatureContext,
): Promise<void> {
  await renderSuiteScriptContentSearchPanel(
    container,
    context ?? { url: container.ownerDocument.location?.href ?? 'about:blank' },
  );
}

const entry: FeatureEntry = {
  async onDisable() {
    await disposeSuiteScriptContentSearchPanel();
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suitescript-content-search', context });
  },
  renderPanel(container, context, helpers) {
    return renderSuiteScriptContentSearchPanel(container, context, helpers);
  },
};

export default entry;
