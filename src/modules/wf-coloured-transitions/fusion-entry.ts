import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveFeatureLifecycleScopeAsync } from '../../core/lifecycle-scope-utils';
import { acquireWorkflowExplorerCapabilities } from '../workflow-field-finder/workflow-explorer';

let directScope: LifecycleScope | undefined;

const effectiveScope = (context: FeatureContext): Promise<LifecycleScope> =>
  resolveFeatureLifecycleScopeAsync(context, directScope, (scope) => { directScope = scope; });

const entry = {
  async onPageLoad(context) {
    const scope = await effectiveScope(context);
    await acquireWorkflowExplorerCapabilities(
      { ...context, scope },
      'wf-coloured-transitions',
      { explorer: false, transitionColours: true },
    );
  },
  async onDisable() {
    await directScope?.dispose();
    directScope = undefined;
  },
} satisfies FeatureEntry;

export default entry;
