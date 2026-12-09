import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { openWorkbench } from '../../core/ui-kit/workbench';
import {
  acquireWorkflowExplorerCapabilities,
  collectWorkflowFinderItems,
  isWorkflowPage,
  loadWorkflowExplorerData,
  renderWorkflowExplorerPanel,
  safeWorkflowUrl,
  workflowIdFromUrl,
  type WorkflowExplorerData,
  type WorkflowExplorerLoadOptions,
  type WorkflowFinderFetch,
  type WorkflowFinderFetchResponse,
  type WorkflowFinderItem,
  type WorkflowFinderKind,
} from './workflow-explorer';

export {
  collectWorkflowFinderItems,
  loadWorkflowExplorerData,
  safeWorkflowUrl,
  workflowIdFromUrl,
};
export type {
  WorkflowExplorerData,
  WorkflowExplorerLoadOptions,
  WorkflowFinderFetch,
  WorkflowFinderFetchResponse,
  WorkflowFinderItem,
  WorkflowFinderKind,
};

let directScope: LifecycleScope | undefined;

async function pageScope(context: FeatureContext): Promise<LifecycleScope> {
  if (context.scope) return context.scope;
  await directScope?.dispose();
  directScope = new LifecycleScope();
  return directScope;
}

/**
 * Backward-compatible item loader retained for callers of the original Field
 * Finder API. The returned union now includes complete state, transition and
 * action details gathered by Workflow Explorer.
 */
export async function loadWorkflowFinderItems(
  workflowId: string,
  fetcher: WorkflowFinderFetch = (input, init) => fetch(input, init),
  options: WorkflowExplorerLoadOptions = {},
): Promise<WorkflowFinderItem[]> {
  const currentUrl = typeof location !== 'undefined' ? location.href : '';
  const baseUrl = options.baseUrl
    ?? (isWorkflowPage(currentUrl)
      ? currentUrl
      : `https://system.netsuite.com/app/common/workflow/setup/workflow.nl?id=${encodeURIComponent(workflowId)}`);
  const data = await loadWorkflowExplorerData(workflowId, fetcher, { ...options, baseUrl });
  return data.items;
}

export function renderWorkflowFieldFinderPanel(
  container: HTMLElement,
  context?: FeatureContext,
): void {
  renderWorkflowExplorerPanel(container, context);
}

const entry = {
  async onPageLoad(context) {
    const scope = await pageScope(context);
    await acquireWorkflowExplorerCapabilities(
      { ...context, scope },
      'workflow-field-finder',
      { explorer: true, transitionColours: true },
    );
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'workflow-field-finder', context });
  },
  renderPanel(container, context) {
    renderWorkflowExplorerPanel(container, context);
  },
  async onDisable() {
    await directScope?.dispose();
    directScope = undefined;
  },
} satisfies FeatureEntry;

export default entry;
