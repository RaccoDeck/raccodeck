import { browser } from 'wxt/browser';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE, NETSUITE_MATCH_PATTERNS } from '../src/core/netsuite/hosts';
import { NETSUITE_HELP_PATH_PATTERNS } from '../src/core/netsuite/help-routes';

const CONTENT_RUNTIME_PATH = 'content-scripts/esm/content.js';

function isTransientModuleLoadError(error: unknown): boolean {
  const message = String(error);
  return (
    message.includes('Failed to fetch dynamically imported module')
    || message.includes('Unexpected end of input')
    || message.includes('error loading dynamically imported module')
    || message.includes('Extension context invalidated')
    || message.includes('runContentRuntime')
    || message.includes('is not a function')
  );
}

async function loadContentRuntime(ctx: ContentScriptContext, attempt = 1): Promise<void> {
  if (ctx.isInvalid) return;
  try {
    const runtimeUrl = browser.runtime.getURL(CONTENT_RUNTIME_PATH as never);
    const runtime = await import(/* @vite-ignore */ runtimeUrl) as typeof import('../src/content-runtime') & {
      default?: typeof import('../src/content-runtime') | ((ctx: ContentScriptContext) => Promise<void>);
    };
    if (ctx.isInvalid) return;
    const run = (
      typeof runtime?.runContentRuntime === 'function'
        ? runtime.runContentRuntime
        : typeof (runtime?.default as typeof import('../src/content-runtime'))?.runContentRuntime === 'function'
          ? (runtime.default as typeof import('../src/content-runtime')).runContentRuntime
          : typeof runtime?.default === 'function'
            ? runtime.default
            : undefined
    );
    if (typeof run !== 'function') {
      throw new TypeError(`Expected runContentRuntime function, got ${typeof run}`);
    }
    await run(ctx);
  } catch (error) {
    if (ctx.isInvalid) return;
    if (attempt < 3 && isTransientModuleLoadError(error)) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 150));
      if (ctx.isInvalid) return;
      return loadContentRuntime(ctx, attempt + 1);
    }
    throw error;
  }
}

export default defineContentScript({
  allFrames: true,
  matches: [...NETSUITE_MATCH_PATTERNS],
  excludeMatches: NETSUITE_HELP_PATH_PATTERNS.flatMap(path => getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, path)),
  runAt: 'document_start',
  main(ctx) {
    void loadContentRuntime(ctx).catch((error) => {
      if (ctx.isInvalid) return;
      console.error('[content] failed to load ESM runtime', error);
    });
  },
});
