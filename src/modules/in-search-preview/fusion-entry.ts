import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveFeatureLifecycleScope } from '../../core/lifecycle-scope-utils';
import splitPreview from '../saved-search-split-view/lifecycle-entry';
import dockedPreview from './lifecycle-entry';

export type SavedSearchPreviewMode = 'docked' | 'split';

const OWNER_ATTRIBUTE = 'data-nsp-saved-search-preview-owner';
const SPLIT_BUTTON_ID = ['nsp', 'saved', 'search', 'split', 'view', 'btn'].join('-');
const PREVIEW_BUTTON_ID = ['nsp', 'saved', 'search', 'live', 'preview', 'btn'].join('-');
const SPLIT_CONTAINER_ID = ['nsp', 'saved', 'search', 'split', 'container'].join('-');
let directScope: LifecycleScope | undefined;
let activeDocument: Document | undefined;

export function resolveSavedSearchPreviewMode(
  settings: FeatureContext['settings'],
): SavedSearchPreviewMode {
  return settings?.previewMode === 'split' ? 'split' : 'docked';
}

const lifecycle = (context: FeatureContext): LifecycleScope =>
  resolveFeatureLifecycleScope(context, directScope, (scope) => { directScope = scope; });

async function mountSearchPreviewFusion(context: FeatureContext): Promise<void> {
  const root = context.uiAdapter?.contentDocument ?? document;
  activeDocument = root;
  const scope = lifecycle(context);
  const previousOwner = root.documentElement.getAttribute(OWNER_ATTRIBUTE);
  root.documentElement.setAttribute(OWNER_ATTRIBUTE, 'in-search-preview');
  scope.add(() => {
    if (previousOwner === null) root.documentElement.removeAttribute(OWNER_ATTRIBUTE);
    else root.documentElement.setAttribute(OWNER_ATTRIBUTE, previousOwner);
  });

  if (resolveSavedSearchPreviewMode(context.settings) === 'split') {
    await splitPreview.onPageLoad?.({ ...context, scope });
    scope.listen(root, 'keydown', (event) => {
      const keyEvent = event as KeyboardEvent;
      if (!keyEvent.ctrlKey || keyEvent.key.toLowerCase() !== 'p') return;
      const commandId = keyEvent.shiftKey ? SPLIT_BUTTON_ID : PREVIEW_BUTTON_ID;
      const command = root.getElementById(commandId) as HTMLButtonElement | null;
      if (!command || (commandId === PREVIEW_BUTTON_ID && command.style.display === 'none')) return;
      keyEvent.preventDefault();
      command.click();
    });
    return;
  }

  await dockedPreview.onPageLoad?.({ ...context, scope });
}

const entry: FeatureEntry = {
  onPageLoad: mountSearchPreviewFusion,
  async onDisable(context) {
    await directScope?.dispose();
    directScope = undefined;
    await dockedPreview.onDisable?.(context);
    await splitPreview.onDisable?.(context);
    const contextDocument = context.uiAdapter?.contentDocument ?? document;
    for (const root of new Set([activeDocument, contextDocument])) {
      root?.getElementById(SPLIT_BUTTON_ID)?.remove();
      root?.getElementById(PREVIEW_BUTTON_ID)?.remove();
      root?.getElementById(SPLIT_CONTAINER_ID)?.remove();
      root?.documentElement.removeAttribute(OWNER_ATTRIBUTE);
    }
    activeDocument = undefined;
  },
};

export default entry;
