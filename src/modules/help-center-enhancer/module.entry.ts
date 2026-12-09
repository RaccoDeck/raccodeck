import { defineLifecycle } from '../../platform/contracts';
import { startHelpDocumentRuntime } from './help-document-runtime';

export default defineLifecycle({
  page(context) {
    const doc = context.uiAdapter?.contentDocument;
    if (!doc || context.scope?.signal.aborted) return;
    return startHelpDocumentRuntime(doc);
  },
});
