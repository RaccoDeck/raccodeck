import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../src/core/netsuite/hosts';
import { NETSUITE_HELP_PATH_PATTERNS, ORACLE_NETSUITE_HELP_PATTERN } from '../src/core/netsuite/help-routes';
import { startHelpDocumentRuntime } from '../src/modules/help-center-enhancer/help-document-runtime';

export default defineContentScript({
  allFrames: true,
  matches: [...NETSUITE_HELP_PATH_PATTERNS.flatMap(path => getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, path)), ORACLE_NETSUITE_HELP_PATTERN],
  runAt: 'document_idle',
  main(ctx) {
    const dispose = startHelpDocumentRuntime(document);
    ctx.onInvalidated(dispose);
  },
});
