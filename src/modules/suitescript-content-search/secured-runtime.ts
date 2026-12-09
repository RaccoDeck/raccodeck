import type { LifecycleScope } from '../../core/lifecycle-scope';
import {
  SUITESCRIPT_CONTENT_SEARCH_FETCH_TIMEOUT_MS,
  SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES,
  SUITESCRIPT_CONTENT_SEARCH_MAX_MATCH_LENGTH,
  SUITESCRIPT_CONTENT_SEARCH_MAX_RESULTS,
  SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE,
  SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
  SUITESCRIPT_CONTENT_SEARCH_START,
  SUITESCRIPT_CONTENT_SEARCH_STATUS,
  SUITESCRIPT_CONTENT_SEARCH_STOP,
  getStrictNetSuiteOrigin,
  isSuiteScriptContentSearchCorrelationId,
  isSuiteScriptContentSearchRequest,
  type SuiteScriptContentFileReference,
  type SuiteScriptContentSearchRequest,
  type SuiteScriptContentSearchResponse,
  type SuiteScriptContentSearchResult,
  type SuiteScriptContentSearchStartRequest,
  type SuiteScriptContentSearchState,
} from '../../core/messaging/suitescript-content-search';

export interface SuiteScriptContentSearchMessageSender {
  frameId?: number;
  id?: string;
  tab?: {
    id?: number;
    url?: string;
  };
  url?: string;
}

interface SearchOwner {
  frameId: number;
  origin: string;
  tabId: number;
}

interface SearchJob extends SuiteScriptContentSearchState {
  baseOrigin: string;
  controller: AbortController;
  correlationId: string;
  owner: SearchOwner;
  queryLowerCase: string;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const INVALID_CORRELATION_ID = 'nsp_ss_search_invalid_request_0000';
const SEARCH_DELAY_MS = 50;

function safeCorrelationId(message: unknown): string {
  if (
    message &&
    typeof message === 'object' &&
    isSuiteScriptContentSearchCorrelationId(
      (message as { correlationId?: unknown }).correlationId,
    )
  ) {
    return (message as { correlationId: string }).correlationId;
  }
  return INVALID_CORRELATION_ID;
}

function failure(correlationId: string, error: string): SuiteScriptContentSearchResponse {
  return {
    correlationId,
    error: error.slice(0, 240),
    ok: false,
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE,
  };
}

function success(
  correlationId: string,
  state?: SuiteScriptContentSearchState,
): SuiteScriptContentSearchResponse {
  return {
    correlationId,
    ok: true,
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE,
    ...(state ? { state } : {}),
  };
}

function getSenderOwner(
  sender: SuiteScriptContentSearchMessageSender,
  extensionId: string | undefined,
): SearchOwner | undefined {
  if (!extensionId || sender.id !== extensionId) return undefined;
  if (!Number.isInteger(sender.tab?.id) || Number(sender.frameId ?? 0) !== 0) return undefined;

  const origin = getStrictNetSuiteOrigin(sender.url ?? sender.tab?.url);
  if (!origin) return undefined;

  return {
    frameId: 0,
    origin,
    tabId: Number(sender.tab?.id),
  };
}

function sameOwner(left: SearchOwner, right: SearchOwner): boolean {
  return (
    left.frameId === right.frameId &&
    left.origin === right.origin &&
    left.tabId === right.tabId
  );
}

export function validateSuiteScriptContentSearchSender(
  request: SuiteScriptContentSearchRequest,
  sender: SuiteScriptContentSearchMessageSender,
  extensionId: string | undefined,
  currentOwner?: SearchOwner,
): SearchOwner | undefined {
  const senderOwner = getSenderOwner(sender, extensionId);
  if (!senderOwner) return undefined;
  if (
    request.type === SUITESCRIPT_CONTENT_SEARCH_START &&
    getStrictNetSuiteOrigin(request.baseUrl) !== senderOwner.origin
  ) {
    return undefined;
  }
  if (currentOwner && !sameOwner(senderOwner, currentOwner)) return undefined;
  return senderOwner;
}

export function buildSuiteScriptMediaUrl(
  baseOrigin: string,
  fileId: string,
): URL | undefined {
  const strictOrigin = getStrictNetSuiteOrigin(baseOrigin);
  if (!strictOrigin || !/^[1-9]\d{0,19}$/.test(fileId)) return undefined;

  const url = new URL('/core/media/media.nl', strictOrigin);
  url.searchParams.set('id', fileId);
  url.searchParams.set('_xt', '.js');
  return (
    url.protocol === 'https:' &&
    url.origin === strictOrigin &&
    url.pathname === '/core/media/media.nl'
  )
    ? url
    : undefined;
}

async function readBoundedResponseText(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES
  ) {
    throw new Error('SuiteScript file exceeds the search size limit.');
  }

  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let text = '';
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        totalBytes += chunk.value.byteLength;
        if (totalBytes > SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES) {
          await reader.cancel();
          throw new Error('SuiteScript file exceeds the search size limit.');
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text + decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }

  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES) {
    throw new Error('SuiteScript file exceeds the search size limit.');
  }
  return text;
}

export class SuiteScriptContentSearchRuntime {
  readonly #extensionId: string | undefined;
  readonly #fetcher: FetchLike;
  readonly #scope: LifecycleScope;
  #activeJob: SearchJob | undefined;
  #scheduledTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
  #disposed = false;

  constructor(
    scope: LifecycleScope,
    extensionId: string | undefined,
    fetcher: FetchLike = globalThis.fetch.bind(globalThis),
  ) {
    this.#scope = scope;
    this.#extensionId = extensionId;
    this.#fetcher = fetcher;
    scope.add(() => this.dispose());
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  async handleMessage(
    message: unknown,
    sender: SuiteScriptContentSearchMessageSender,
  ): Promise<SuiteScriptContentSearchResponse> {
    const correlationId = safeCorrelationId(message);
    if (!isSuiteScriptContentSearchRequest(message)) {
      return failure(correlationId, 'Invalid SuiteScript content search request schema.');
    }
    if (this.#disposed || this.#scope.signal.aborted) {
      return failure(message.correlationId, 'SuiteScript content search is disabled.');
    }

    if (message.type === SUITESCRIPT_CONTENT_SEARCH_START) {
      const owner = validateSuiteScriptContentSearchSender(
        message,
        sender,
        this.#extensionId,
      );
      if (!owner) {
        return failure(
          message.correlationId,
          'SuiteScript content search requires its originating top-level NetSuite HTTPS tab.',
        );
      }
      this.#start(message, owner);
      return success(message.correlationId);
    }

    const activeJob = this.#activeJob;
    if (!activeJob || activeJob.correlationId !== message.correlationId) {
      return failure(message.correlationId, 'Unknown or expired search correlation.');
    }
    const owner = validateSuiteScriptContentSearchSender(
      message,
      sender,
      this.#extensionId,
      activeJob.owner,
    );
    if (!owner) {
      return failure(
        message.correlationId,
        'SuiteScript content search sender no longer matches the originating NetSuite tab.',
      );
    }

    if (message.type === SUITESCRIPT_CONTENT_SEARCH_STOP) {
      this.#cancelJob(activeJob, false);
      return success(message.correlationId);
    }
    if (message.type === SUITESCRIPT_CONTENT_SEARCH_STATUS) {
      return success(message.correlationId, this.#snapshot(activeJob));
    }
    return failure(message.correlationId, 'Unknown SuiteScript content search operation.');
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#activeJob) this.#cancelJob(this.#activeJob, false);
    this.#activeJob = undefined;
    this.#clearScheduledTimer();
  }

  #start(request: SuiteScriptContentSearchStartRequest, owner: SearchOwner): void {
    if (this.#activeJob) this.#cancelJob(this.#activeJob, false);
    const job: SearchJob = {
      baseOrigin: owner.origin,
      controller: new AbortController(),
      correlationId: request.correlationId,
      currentIndex: 0,
      files: request.files.map((file) => ({ ...file })),
      isComplete: false,
      isSearching: true,
      owner,
      queryLowerCase: request.query.toLocaleLowerCase(),
      results: [],
    };
    this.#activeJob = job;
    void this.#processNextFile(job);
  }

  #snapshot(job: SearchJob): SuiteScriptContentSearchState {
    return {
      currentIndex: job.currentIndex,
      files: job.files.map((file) => ({ ...file })),
      isComplete: job.isComplete,
      isSearching: job.isSearching,
      results: job.results.map((result) => ({
        file: { ...result.file },
        line: result.line,
        matchText: result.matchText,
      })),
    };
  }

  #cancelJob(job: SearchJob, complete: boolean): void {
    job.controller.abort();
    job.isSearching = false;
    job.isComplete = complete;
    this.#clearScheduledTimer();
  }

  #clearScheduledTimer(): void {
    if (this.#scheduledTimer === undefined) return;
    globalThis.clearTimeout(this.#scheduledTimer);
    this.#scheduledTimer = undefined;
  }

  #scheduleNext(job: SearchJob): void {
    this.#clearScheduledTimer();
    this.#scheduledTimer = globalThis.setTimeout(() => {
      this.#scheduledTimer = undefined;
      void this.#processNextFile(job);
    }, SEARCH_DELAY_MS);
  }

  async #processNextFile(job: SearchJob): Promise<void> {
    if (
      this.#disposed ||
      this.#activeJob !== job ||
      job.controller.signal.aborted ||
      !job.isSearching
    ) {
      return;
    }
    if (job.currentIndex >= job.files.length) {
      job.isSearching = false;
      job.isComplete = true;
      return;
    }

    const file = job.files[job.currentIndex];
    job.currentIndex += 1;
    await this.#searchFile(job, file);

    if (
      this.#activeJob === job &&
      !job.controller.signal.aborted &&
      job.isSearching
    ) {
      this.#scheduleNext(job);
    }
  }

  async #searchFile(job: SearchJob, file: SuiteScriptContentFileReference): Promise<void> {
    const url = buildSuiteScriptMediaUrl(job.baseOrigin, file.id);
    if (!url) return;

    const requestController = new AbortController();
    const abortRequest = () => requestController.abort();
    job.controller.signal.addEventListener('abort', abortRequest, { once: true });
    const timeoutId = globalThis.setTimeout(
      () => requestController.abort(),
      SUITESCRIPT_CONTENT_SEARCH_FETCH_TIMEOUT_MS,
    );

    try {
      const response = await this.#fetcher(url, {
        cache: 'no-store',
        credentials: 'include',
        redirect: 'error',
        signal: requestController.signal,
      });
      if (
        !response.ok ||
        requestController.signal.aborted ||
        this.#activeJob !== job ||
        getStrictNetSuiteOrigin(response.url) !== job.baseOrigin
      ) {
        return;
      }

      const responseUrl = new URL(response.url);
      if (
        responseUrl.pathname !== '/core/media/media.nl' ||
        responseUrl.searchParams.get('id') !== file.id
      ) {
        return;
      }

      const text = await readBoundedResponseText(response);
      if (
        requestController.signal.aborted ||
        this.#activeJob !== job ||
        job.controller.signal.aborted
      ) {
        return;
      }

      const lines = text.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        if (job.results.length >= SUITESCRIPT_CONTENT_SEARCH_MAX_RESULTS) break;
        if (!lines[index].toLocaleLowerCase().includes(job.queryLowerCase)) continue;
        const result: SuiteScriptContentSearchResult = {
          file: { ...file },
          line: index + 1,
          matchText: lines[index].trim().slice(0, SUITESCRIPT_CONTENT_SEARCH_MAX_MATCH_LENGTH),
        };
        job.results.push(result);
      }
    } catch {
      // Individual inaccessible, oversized, timed-out, or navigated files do not stop the batch.
    } finally {
      globalThis.clearTimeout(timeoutId);
      job.controller.signal.removeEventListener('abort', abortRequest);
    }
  }
}
