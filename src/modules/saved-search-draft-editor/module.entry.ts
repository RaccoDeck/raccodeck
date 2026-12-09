import { defineLifecycle } from '../../platform/contracts';
import type { FeatureContext } from '../../core/feature-contract';
import { registerSavedSearchDraftRuntime } from '../../core/write/saved-search-draft-authorization';

function activate(context: FeatureContext): void {
  if (context.scope) registerSavedSearchDraftRuntime(document, context.url, context.scope);
}

// This feature owns permission to edit; Field Option Inspector owns its UI.
// Activation itself never selects a field, edits a draft, or starts a request.
export default defineLifecycle({ enable: activate, page: activate });
