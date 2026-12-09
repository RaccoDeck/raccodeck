import { isNetSuiteHostname } from '../netsuite/hosts';

export const SUITESCRIPT_CONTENT_SEARCH_SOURCE = 'netsuite-powertoys-suitescript-content-search';
export const SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE =
  'netsuite-powertoys-suitescript-content-search-response';
export const SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION = 1;
export const SUITESCRIPT_CONTENT_SEARCH_START = 'nsp:suitescript-content-search:start';
export const SUITESCRIPT_CONTENT_SEARCH_STATUS = 'nsp:suitescript-content-search:status';
export const SUITESCRIPT_CONTENT_SEARCH_STOP = 'nsp:suitescript-content-search:stop';

export const SUITESCRIPT_CONTENT_SEARCH_MAX_FILES = 1_000;
export const SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH = 500;
export const SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_NAME_LENGTH = 200;
export const SUITESCRIPT_CONTENT_SEARCH_MAX_MATCH_LENGTH = 200;
export const SUITESCRIPT_CONTENT_SEARCH_MAX_RESULTS = 5_000;
export const SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const SUITESCRIPT_CONTENT_SEARCH_FETCH_TIMEOUT_MS = 15_000;

export interface SuiteScriptContentFileReference {
  id: string;
  name: string;
}

export interface SuiteScriptContentSearchResult {
  file: SuiteScriptContentFileReference;
  line: number;
  matchText: string;
}

export interface SuiteScriptContentSearchState {
  currentIndex: number;
  files: SuiteScriptContentFileReference[];
  isComplete: boolean;
  isSearching: boolean;
  results: SuiteScriptContentSearchResult[];
}

interface SuiteScriptContentSearchRequestBase {
  correlationId: string;
  schemaVersion: typeof SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION;
  source: typeof SUITESCRIPT_CONTENT_SEARCH_SOURCE;
}

export interface SuiteScriptContentSearchStartRequest extends SuiteScriptContentSearchRequestBase {
  baseUrl: string;
  files: SuiteScriptContentFileReference[];
  query: string;
  type: typeof SUITESCRIPT_CONTENT_SEARCH_START;
}

export interface SuiteScriptContentSearchStatusRequest extends SuiteScriptContentSearchRequestBase {
  type: typeof SUITESCRIPT_CONTENT_SEARCH_STATUS;
}

export interface SuiteScriptContentSearchStopRequest extends SuiteScriptContentSearchRequestBase {
  type: typeof SUITESCRIPT_CONTENT_SEARCH_STOP;
}

export type SuiteScriptContentSearchRequest =
  | SuiteScriptContentSearchStartRequest
  | SuiteScriptContentSearchStatusRequest
  | SuiteScriptContentSearchStopRequest;

interface SuiteScriptContentSearchResponseBase {
  correlationId: string;
  ok: boolean;
  schemaVersion: typeof SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION;
  source: typeof SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE;
}

export interface SuiteScriptContentSearchSuccessResponse extends SuiteScriptContentSearchResponseBase {
  ok: true;
  state?: SuiteScriptContentSearchState;
}

export interface SuiteScriptContentSearchFailureResponse extends SuiteScriptContentSearchResponseBase {
  error: string;
  ok: false;
}

export type SuiteScriptContentSearchResponse =
  | SuiteScriptContentSearchSuccessResponse
  | SuiteScriptContentSearchFailureResponse;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return (
    actual.length === sortedExpected.length &&
    actual.every((key, index) => key === sortedExpected[index])
  );
}

export function isSuiteScriptContentSearchCorrelationId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^nsp_ss_search_[a-z0-9_-]{16,96}$/i.test(value)
  );
}

export function getStrictNetSuiteOrigin(urlLike: unknown): string | undefined {
  if (typeof urlLike !== 'string' || urlLike.length > 2_048) return undefined;
  try {
    const parsed = new URL(urlLike);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

export function isSuiteScriptContentFileReference(
  value: unknown,
): value is SuiteScriptContentFileReference {
  if (!isRecord(value) || !hasExactKeys(value, ['id', 'name'])) return false;
  return (
    typeof value.id === 'string' &&
    /^[1-9]\d{0,19}$/.test(value.id) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    value.name.length <= SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_NAME_LENGTH
  );
}

function isRequestBase(value: Record<string, unknown>): boolean {
  return (
    value.schemaVersion === SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION &&
    value.source === SUITESCRIPT_CONTENT_SEARCH_SOURCE &&
    isSuiteScriptContentSearchCorrelationId(value.correlationId)
  );
}

export function isSuiteScriptContentSearchStartRequest(
  value: unknown,
): value is SuiteScriptContentSearchStartRequest {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'baseUrl',
      'correlationId',
      'files',
      'query',
      'schemaVersion',
      'source',
      'type',
    ]) ||
    !isRequestBase(value) ||
    value.type !== SUITESCRIPT_CONTENT_SEARCH_START ||
    typeof value.query !== 'string' ||
    value.query.trim().length === 0 ||
    value.query.length > SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH ||
    !Array.isArray(value.files) ||
    value.files.length === 0 ||
    value.files.length > SUITESCRIPT_CONTENT_SEARCH_MAX_FILES ||
    !value.files.every(isSuiteScriptContentFileReference)
  ) {
    return false;
  }
  const origin = getStrictNetSuiteOrigin(value.baseUrl);
  if (!origin) return false;
  try {
    const parsed = new URL(value.baseUrl as string);
    return (
      parsed.origin === origin &&
      (parsed.pathname === '' || parsed.pathname === '/') &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

export function isSuiteScriptContentSearchStatusRequest(
  value: unknown,
): value is SuiteScriptContentSearchStatusRequest {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['correlationId', 'schemaVersion', 'source', 'type']) &&
    isRequestBase(value) &&
    value.type === SUITESCRIPT_CONTENT_SEARCH_STATUS
  );
}

export function isSuiteScriptContentSearchStopRequest(
  value: unknown,
): value is SuiteScriptContentSearchStopRequest {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['correlationId', 'schemaVersion', 'source', 'type']) &&
    isRequestBase(value) &&
    value.type === SUITESCRIPT_CONTENT_SEARCH_STOP
  );
}

export function isSuiteScriptContentSearchRequest(
  value: unknown,
): value is SuiteScriptContentSearchRequest {
  return (
    isSuiteScriptContentSearchStartRequest(value) ||
    isSuiteScriptContentSearchStatusRequest(value) ||
    isSuiteScriptContentSearchStopRequest(value)
  );
}

function isSearchResult(value: unknown): value is SuiteScriptContentSearchResult {
  if (!isRecord(value) || !hasExactKeys(value, ['file', 'line', 'matchText'])) return false;
  return (
    isSuiteScriptContentFileReference(value.file) &&
    Number.isSafeInteger(value.line) &&
    Number(value.line) > 0 &&
    typeof value.matchText === 'string' &&
    value.matchText.length <= SUITESCRIPT_CONTENT_SEARCH_MAX_MATCH_LENGTH
  );
}

function isSearchState(value: unknown): value is SuiteScriptContentSearchState {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['currentIndex', 'files', 'isComplete', 'isSearching', 'results']) ||
    !Number.isSafeInteger(value.currentIndex) ||
    Number(value.currentIndex) < 0 ||
    !Array.isArray(value.files) ||
    value.files.length > SUITESCRIPT_CONTENT_SEARCH_MAX_FILES ||
    !value.files.every(isSuiteScriptContentFileReference) ||
    Number(value.currentIndex) > value.files.length ||
    typeof value.isComplete !== 'boolean' ||
    typeof value.isSearching !== 'boolean' ||
    !Array.isArray(value.results) ||
    value.results.length > SUITESCRIPT_CONTENT_SEARCH_MAX_RESULTS ||
    !value.results.every(isSearchResult)
  ) {
    return false;
  }
  return !(value.isComplete && value.isSearching);
}

export function isSuiteScriptContentSearchResponse(
  value: unknown,
  expectedCorrelationId?: string,
): value is SuiteScriptContentSearchResponse {
  if (!isRecord(value)) return false;
  if (
    value.source !== SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE ||
    value.schemaVersion !== SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION ||
    !isSuiteScriptContentSearchCorrelationId(value.correlationId) ||
    (expectedCorrelationId !== undefined && value.correlationId !== expectedCorrelationId)
  ) {
    return false;
  }
  if (value.ok === false) {
    return (
      hasExactKeys(value, ['correlationId', 'error', 'ok', 'schemaVersion', 'source']) &&
      typeof value.error === 'string' &&
      value.error.length > 0 &&
      value.error.length <= 240
    );
  }
  if (value.ok !== true) return false;
  if (hasExactKeys(value, ['correlationId', 'ok', 'schemaVersion', 'source'])) return true;
  return (
    hasExactKeys(value, ['correlationId', 'ok', 'schemaVersion', 'source', 'state']) &&
    isSearchState(value.state)
  );
}
