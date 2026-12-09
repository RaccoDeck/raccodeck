import { browser } from 'wxt/browser';
import type { FeatureContext, FeaturePanelHelpers } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import {
  SUITESCRIPT_CONTENT_SEARCH_MAX_FILES,
  SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH,
  SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
  SUITESCRIPT_CONTENT_SEARCH_SOURCE,
  SUITESCRIPT_CONTENT_SEARCH_START,
  SUITESCRIPT_CONTENT_SEARCH_STATUS,
  SUITESCRIPT_CONTENT_SEARCH_STOP,
  getStrictNetSuiteOrigin,
  isSuiteScriptContentSearchResponse,
  type SuiteScriptContentFileReference,
  type SuiteScriptContentSearchRequest,
  type SuiteScriptContentSearchResponse,
  type SuiteScriptContentSearchState,
} from '../../core/messaging/suitescript-content-search';

const MESSAGE_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 500;

let activePanelScope: LifecycleScope | undefined;

export function createSuiteScriptContentSearchCorrelationId(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new Error('Secure browser randomness is unavailable.');
  }
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  const suffix = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `nsp_ss_search_${suffix}`;
}

function makeRequest(
  type: SuiteScriptContentSearchRequest['type'],
  correlationId: string,
  details?: {
    baseUrl: string;
    files: SuiteScriptContentFileReference[];
    query: string;
  },
): SuiteScriptContentSearchRequest {
  const base = {
    correlationId,
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_SOURCE,
    type,
  } as const;
  if (type === SUITESCRIPT_CONTENT_SEARCH_START && details) {
    return {
      ...base,
      baseUrl: details.baseUrl,
      files: details.files,
      query: details.query,
      type,
    };
  }
  if (type === SUITESCRIPT_CONTENT_SEARCH_STATUS) return { ...base, type };
  return { ...base, type: SUITESCRIPT_CONTENT_SEARCH_STOP };
}

async function sendBoundedMessage(
  scope: LifecycleScope,
  request: SuiteScriptContentSearchRequest,
  timerWindow: Window,
): Promise<SuiteScriptContentSearchResponse> {
  if (scope.signal.aborted) throw new Error('Search panel is closed.');

  let timeoutId: number | undefined;
  let abortListener: (() => void) | undefined;
  try {
    const response = await Promise.race([
      browser.runtime.sendMessage(request),
      new Promise<never>((_, reject) => {
        timeoutId = timerWindow.setTimeout(
          () => reject(new Error('SuiteScript content search message timed out.')),
          MESSAGE_TIMEOUT_MS,
        );
        abortListener = () => reject(new Error('Search panel is closed.'));
        scope.signal.addEventListener('abort', abortListener, { once: true });
      }),
    ]);
    if (!isSuiteScriptContentSearchResponse(response, request.correlationId)) {
      throw new Error('SuiteScript content search returned an invalid response.');
    }
    return response;
  } finally {
    if (timeoutId !== undefined) timerWindow.clearTimeout(timeoutId);
    if (abortListener) scope.signal.removeEventListener('abort', abortListener);
  }
}

function parseFileReferences(raw: string): SuiteScriptContentFileReference[] | undefined {
  const ids = raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (ids.length === 0 || ids.length > SUITESCRIPT_CONTENT_SEARCH_MAX_FILES) return undefined;
  if (ids.some((id) => !/^[1-9]\d{0,19}$/.test(id))) return undefined;
  const uniqueIds = [...new Set(ids)];
  return uniqueIds.map((id) => ({ id, name: `File ${id}` }));
}

function renderResults(container: HTMLElement, state: SuiteScriptContentSearchState): void {
  const ownerDocument = container.ownerDocument;
  container.textContent = '';
  for (const result of state.results) {
    const row = ownerDocument.createElement('div');
    row.style.marginBottom = '4px';
    row.style.borderBottom = '1px solid #eee';
    row.style.paddingBottom = '4px';

    const heading = ownerDocument.createElement('strong');
    heading.textContent = `File ID: ${result.file.id} (Line ${result.line})`;
    const separator = ownerDocument.createTextNode(': ');
    const match = ownerDocument.createElement('code');
    match.textContent = result.matchText;
    row.append(heading, separator, match);
    container.appendChild(row);
  }
}

function updateUi(
  state: SuiteScriptContentSearchState,
  statusElement: HTMLElement,
  resultsContainer: HTMLElement,
  searchButton: HTMLButtonElement,
  stopButton: HTMLButtonElement,
): void {
  if (state.isSearching) {
    statusElement.textContent =
      `Searching... ${state.currentIndex} / ${state.files.length} files processed. ` +
      `Found ${state.results.length} matches.`;
    searchButton.disabled = true;
    stopButton.disabled = false;
  } else if (state.isComplete) {
    statusElement.textContent =
      `Completed! Processed ${state.files.length} files. ` +
      `Found ${state.results.length} matches.`;
    searchButton.disabled = false;
    stopButton.disabled = true;
  } else {
    statusElement.textContent = `Stopped. Found ${state.results.length} matches.`;
    searchButton.disabled = false;
    stopButton.disabled = true;
  }
  renderResults(resultsContainer, state);
}

async function replacePanelScope(parentScope?: LifecycleScope): Promise<LifecycleScope> {
  await activePanelScope?.dispose();
  const scope = new LifecycleScope();
  activePanelScope = scope;
  parentScope?.add(() => scope.dispose());
  scope.add(() => {
    if (activePanelScope === scope) activePanelScope = undefined;
  });
  return scope;
}

export async function disposeSuiteScriptContentSearchPanel(): Promise<void> {
  await activePanelScope?.dispose();
  activePanelScope = undefined;
}

export async function renderSuiteScriptContentSearchPanel(
  container: HTMLElement,
  context?: FeatureContext,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const activeContext = context ?? { url: ownerDocument.location?.href ?? 'about:blank' };
  const scope = await replacePanelScope(activeContext.scope);
  const baseOrigin = getStrictNetSuiteOrigin(activeContext.url);
  const currentOrigin = [
    activeContext.uiAdapter?.contentDocument.location?.href,
    activeContext.uiAdapter?.hostDocument.location?.href,
    ownerDocument.location?.href,
    typeof location !== 'undefined' ? location.href : undefined,
  ].map(getStrictNetSuiteOrigin).find(Boolean);

  container.textContent = '';
  if (!baseOrigin || baseOrigin !== currentOrigin) {
    const unavailable = ownerDocument.createElement('p');
    unavailable.textContent =
      'SuiteScript Content Search is available only on the current NetSuite HTTPS origin.';
    container.append(unavailable);
    helpers?.setStatus({
      text: 'Current page is not an eligible NetSuite HTTPS page.',
      tone: 'error',
    });
    return;
  }

  const root = scope.trackNode(ownerDocument.createElement('div'));
  root.dataset.nspSuitescriptContentSearch = '1';

  const title = ownerDocument.createElement('h3');
  title.textContent = 'Global SuiteScript Text Search';
  title.style.marginTop = '0';

  const description = ownerDocument.createElement('p');
  description.className = 'muted';
  description.textContent =
    'Searches the selected SuiteScript file IDs through the current authenticated NetSuite origin.';

  const toolbar = ownerDocument.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '16px';

  const queryInput = ownerDocument.createElement('input');
  queryInput.type = 'text';
  queryInput.placeholder = 'Search text...';
  queryInput.maxLength = SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH;
  queryInput.style.flex = '1';

  const fileIdsInput = ownerDocument.createElement('input');
  fileIdsInput.type = 'text';
  fileIdsInput.placeholder = 'File IDs (comma separated)';
  fileIdsInput.style.flex = '1';

  const searchButton = ownerDocument.createElement('button');
  searchButton.type = 'button';
  searchButton.textContent = 'Start Search';

  const stopButton = ownerDocument.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = 'Stop';
  stopButton.disabled = true;

  toolbar.append(queryInput, fileIdsInput, searchButton, stopButton);

  const statusElement = ownerDocument.createElement('div');
  statusElement.style.marginBottom = '16px';
  statusElement.style.fontFamily = 'monospace';
  statusElement.textContent = 'Ready.';

  const resultsContainer = ownerDocument.createElement('div');
  resultsContainer.style.maxHeight = '400px';
  resultsContainer.style.overflowY = 'auto';
  resultsContainer.style.border = '1px solid #ccc';
  resultsContainer.style.padding = '8px';

  root.append(title, description, toolbar, statusElement, resultsContainer);
  container.append(root);
  if (root.isConnected && ownerDocument.documentElement) {
    scope.observe(
      new ownerWindow.MutationObserver(() => {
        if (!root.isConnected) {
          void scope.dispose();
        }
      }),
      ownerDocument.documentElement,
      { childList: true, subtree: true },
    );
  }

  let correlationId: string | undefined;
  let pollInterval: number | undefined;
  let pollPending = false;

  const clearPoll = () => {
    if (pollInterval === undefined) return;
    ownerWindow.clearInterval(pollInterval);
    pollInterval = undefined;
  };
  scope.add(clearPoll);
  scope.add(() => {
    if (!correlationId) return;
    void browser.runtime.sendMessage(
      makeRequest(SUITESCRIPT_CONTENT_SEARCH_STOP, correlationId),
    ).catch(() => undefined);
  });

  const pollStatus = async (): Promise<boolean> => {
    if (!correlationId || pollPending || scope.signal.aborted) return false;
    pollPending = true;
    try {
      const response = await sendBoundedMessage(
        scope,
        makeRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS, correlationId),
        ownerWindow,
      );
      if (!response.ok) throw new Error(response.error);
      if (!response.state) throw new Error('SuiteScript content search status is missing.');
      updateUi(
        response.state,
        statusElement,
        resultsContainer,
        searchButton,
        stopButton,
      );
      if (!response.state.isSearching) clearPoll();
      return response.state.isSearching;
    } catch (error) {
      if (!scope.signal.aborted) {
        statusElement.textContent =
          error instanceof Error ? error.message : 'Unable to read search status.';
        clearPoll();
        searchButton.disabled = false;
        stopButton.disabled = true;
      }
      return false;
    } finally {
      pollPending = false;
    }
  };

  scope.listen(searchButton, 'click', () => {
    void (async () => {
      const query = queryInput.value;
      const files = parseFileReferences(fileIdsInput.value);
      if (!query.trim() || query.length > SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH) {
        statusElement.textContent =
          `Enter search text up to ${SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH} characters.`;
        return;
      }
      if (!files) {
        statusElement.textContent =
          `Provide 1-${SUITESCRIPT_CONTENT_SEARCH_MAX_FILES} positive numeric File IDs.`;
        return;
      }

      clearPoll();
      searchButton.disabled = true;
      stopButton.disabled = true;
      statusElement.textContent = 'Starting search...';
      const nextCorrelationId = createSuiteScriptContentSearchCorrelationId();
      correlationId = nextCorrelationId;
      try {
        const response = await sendBoundedMessage(
          scope,
          makeRequest(SUITESCRIPT_CONTENT_SEARCH_START, nextCorrelationId, {
            baseUrl: baseOrigin,
            files,
            query,
          }),
          ownerWindow,
        );
        if (!response.ok) throw new Error(response.error);
        stopButton.disabled = false;
        const keepPolling = await pollStatus();
        if (keepPolling && !scope.signal.aborted && correlationId === nextCorrelationId) {
          clearPoll();
          const nextPollInterval = ownerWindow.setInterval(() => {
            void pollStatus();
          }, POLL_INTERVAL_MS);
          pollInterval = nextPollInterval;
          scope.add(() => ownerWindow.clearInterval(nextPollInterval));
        }
      } catch (error) {
        if (!scope.signal.aborted) {
          statusElement.textContent =
            error instanceof Error ? error.message : 'Unable to start search.';
          searchButton.disabled = false;
          stopButton.disabled = true;
        }
      }
    })();
  });

  scope.listen(stopButton, 'click', () => {
    void (async () => {
      if (!correlationId) return;
      clearPoll();
      try {
        const response = await sendBoundedMessage(
          scope,
          makeRequest(SUITESCRIPT_CONTENT_SEARCH_STOP, correlationId),
          ownerWindow,
        );
        if (!response.ok) throw new Error(response.error);
        statusElement.textContent = 'Stopped.';
      } catch (error) {
        if (!scope.signal.aborted) {
          statusElement.textContent =
            error instanceof Error ? error.message : 'Unable to stop search.';
        }
      } finally {
        searchButton.disabled = false;
        stopButton.disabled = true;
      }
    })();
  });
}
