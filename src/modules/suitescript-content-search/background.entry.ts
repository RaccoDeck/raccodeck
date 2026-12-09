import { browser } from 'wxt/browser';
import type { FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import {
  SUITESCRIPT_CONTENT_SEARCH_SOURCE,
  SUITESCRIPT_CONTENT_SEARCH_START,
  SUITESCRIPT_CONTENT_SEARCH_STATUS,
  SUITESCRIPT_CONTENT_SEARCH_STOP,
} from '../../core/messaging/suitescript-content-search';
import {
  SuiteScriptContentSearchRuntime,
  type SuiteScriptContentSearchMessageSender,
} from './secured-runtime';

let backgroundRuntime: SuiteScriptContentSearchRuntime | undefined;
let directBackgroundScope: LifecycleScope | undefined;

function isSuiteScriptContentSearchMessageCandidate(message: unknown): boolean {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
  const candidate = message as { source?: unknown; type?: unknown };
  return candidate.source === SUITESCRIPT_CONTENT_SEARCH_SOURCE
    || candidate.type === SUITESCRIPT_CONTENT_SEARCH_START
    || candidate.type === SUITESCRIPT_CONTENT_SEARCH_STATUS
    || candidate.type === SUITESCRIPT_CONTENT_SEARCH_STOP;
}

export function setupSuiteScriptContentSearchBackground(scope: LifecycleScope): void {
  if (backgroundRuntime && !backgroundRuntime.disposed) return;

  const runtime = new SuiteScriptContentSearchRuntime(scope, browser.runtime.id);
  backgroundRuntime = runtime;
  const listener = (
    message: unknown,
    sender: SuiteScriptContentSearchMessageSender,
    sendResponse: (response: unknown) => void,
  ): true | undefined => {
    if (!isSuiteScriptContentSearchMessageCandidate(message)) return undefined;
    void runtime.handleMessage(message, sender).then(sendResponse);
    return true;
  };

  browser.runtime.onMessage.addListener(listener);
  scope.add(() => {
    browser.runtime.onMessage.removeListener(listener);
    if (backgroundRuntime === runtime) backgroundRuntime = undefined;
  });
}

const entry: FeatureEntry = {
  onEnable(context) {
    const scope = context.scope ?? new LifecycleScope();
    if (!context.scope) directBackgroundScope = scope;
    setupSuiteScriptContentSearchBackground(scope);
  },
  async onDisable() {
    await backgroundRuntime?.dispose();
    await directBackgroundScope?.dispose();
    backgroundRuntime = undefined;
    directBackgroundScope = undefined;
  },
};

export default entry;
