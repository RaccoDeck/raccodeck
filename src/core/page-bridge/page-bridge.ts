import { browser } from 'wxt/browser';
import {
  PAGE_READ_MAIN_WORLD_SOURCE,
  PAGE_READ_OPERATION_REQUEST,
  PAGE_READ_OPERATION_SOURCE,
  clampPageReadTimeout,
  isPageReadMainWorldResult,
  isPageReadOperationResponse,
  validatePageReadBridgeResult,
  validatePageReadPayload,
  type PageReadCommand,
  type PageReadOperationRequest,
} from '../messaging/page-read-operations';
import { buildPageReadMainWorldSource } from './page-read-main-world';
import {
  advancedPdfTemplateUrlMatches,
  isAdvancedPdfTemplateId,
  type AdvancedPdfEditorSnapshotResult,
} from './advanced-pdf-editor';
import { isReadOnlySuiteQl } from './suiteql-readonly';
import type {
  FsmConfigurationListOptions, FsmConfigurationListResult,
  FsmConfigurationReadOptions, FsmConfigurationReadResult,
} from './fsm-configuration-contract';

export { isReadOnlySuiteQl } from './suiteql-readonly';

export interface BridgeSuccess<T> {
  ok: true;
  data: T;
}

export interface BridgeFailure {
  ok: false;
  error: string;
}

export type BridgeResult<T> = BridgeSuccess<T> | BridgeFailure;

export interface SuiteQlResult {
  columns: string[];
  rows: Record<string, unknown>[];
}

export interface CurrentRecordFieldSnapshot {
  id: string;
  text: string;
  value: string;
}

export interface CurrentRecordSublistSnapshot {
  fieldLimit?: number;
  fields: string[];
  id: string;
  lineCount: number;
  lineLimit?: number;
  rows: Array<{
    line: number;
    values: Record<string, { text: string; value: string }>;
  }>;
  source?: string;
  truncated: boolean;
  warnings?: string[];
}

export interface CurrentRecordSnapshot {
  id?: string;
  type?: string;
  fields: CurrentRecordFieldSnapshot[];
  sublists: CurrentRecordSublistSnapshot[];
}

export interface CurrentRecordSnapshotOptions {
  fieldIds?: string[];
  fieldLimit?: number;
  sublistFieldLimit?: number;
  sublistLineLimit?: number;
}

export interface RecordObjectSnapshotMetadata {
  source: 'xml';
  suiteScript1Enriched: boolean;
  url?: string;
  usedEditMode: boolean;
}

export interface RecordObjectSnapshot {
  id?: string;
  type?: string;
  fields: CurrentRecordFieldSnapshot[];
  metadata: RecordObjectSnapshotMetadata;
  sublists: CurrentRecordSublistSnapshot[];
  warnings: string[];
}

export interface RecordObjectSnapshotOptions {
  fieldLimit?: number;
  sublistFieldLimit?: number;
  sublistLineLimit?: number;
}

export interface TransactionJourneySearchRecord {
  amount?: string;
  date?: string;
  /** A typed source Sales Order independently linked to this fulfillment. */
  parentSalesOrderId?: string;
  /** The admitted transaction on the other end of this verified relationship. */
  viaRecordId?: string;
  viaRecordType?: 'opportunity' | 'estimate' | 'salesorder' | 'itemfulfillment' | 'invoice' | 'customerpayment' | 'returnauthorization' | 'itemreceipt' | 'creditmemo';
  recordId?: string;
  recordType?: string;
  relationship:
    | 'applied-to-current'
    | 'created-from'
    | 'created-from-current'
    | 'created-from-source'
    | 'line-link-next'
    | 'line-link-previous'
    | 'journey-edge'
    | 'payment-applied-invoice'
    | 'payment-chain-source'
    | 'current';
  source?: 'N/query' | 'N/search';
  statusText?: string;
  text?: string;
  title?: string;
  tranId?: string;
  url?: string;
}

export interface TransactionJourneySearchResult {
  current?: TransactionJourneySearchRecord;
  relatedTransactions: TransactionJourneySearchRecord[];
  warnings: string[];
}

export interface SuiteletContextResolution {
  deploymentInternalId?: string;
  scriptInternalId?: string;
}

export interface SavedSearchDefinitionSnapshot {
  columns: Array<Record<string, string>>;
  filterExpression: unknown[];
  id: string;
  searchType: string;
  settings: Array<{ name: string; value: string }>;
}

function createBridgeId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `nsp_read_${globalThis.crypto.randomUUID()}`;
  }
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return `nsp_read_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
  }
  throw new Error('Secure page read correlation is unavailable.');
}

interface FirefoxMainWindow extends Window {
  wrappedJSObject?: {
    Function?: FunctionConstructor;
  };
}

function withPageReadTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(new Error('Page read timed out.')),
      timeoutMs,
    );
    promise.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

async function runFirefoxMainWorldFallback<T>(
  command: PageReadCommand,
  payload: Record<string, unknown>,
  correlationId: string,
  pageUrl: string,
  timeoutMs: number,
  expiresAt: number,
  pageDocument: Document,
): Promise<BridgeResult<T>> {
  const current = () => window.document === pageDocument
    && window.location.href === pageUrl
    && Date.now() < expiresAt;
  if (!current()) {
    return { ok: false, error: 'Page read target changed or request expired before fallback.' };
  }
  const pageWindow = (window as FirefoxMainWindow).wrappedJSObject;
  if (!pageWindow || typeof pageWindow.Function !== 'function') {
    return { ok: false, error: 'Firefox MAIN-world AsyncFunction fallback is unavailable.' };
  }

  const source = buildPageReadMainWorldSource({
    command,
    correlationId,
    expiresAt,
    pageUrl,
    payload,
    source: PAGE_READ_MAIN_WORLD_SOURCE,
  });

  try {
    const getAsyncFunction = pageWindow.Function(
      'return Object.getPrototypeOf(async function () {}).constructor;',
    );
    const AsyncFunction = getAsyncFunction() as new (body: string) => () => Promise<unknown>;
    const execute = new AsyncFunction(`return ${source};`);
    if (!current()) {
      return { ok: false, error: 'Page read target changed or request expired before fallback.' };
    }
    const pageResult = await withPageReadTimeout(
      Promise.resolve(execute()),
      Math.min(timeoutMs, Math.max(1, expiresAt - Date.now())),
    );
    const clonedResult = JSON.parse(JSON.stringify(pageResult)) as unknown;
    if (
      !isPageReadMainWorldResult(clonedResult, payload) ||
      clonedResult.command !== command ||
      clonedResult.correlationId !== correlationId ||
      !validatePageReadBridgeResult(command, clonedResult.result, payload)
    ) {
      return {
        ok: false,
        error: 'Firefox MAIN-world read returned an invalid source, correlation, or result envelope.',
      };
    }
    if (!current()) {
      return { ok: false, error: 'Page read target changed before completion.' };
    }
    return clonedResult.result as BridgeResult<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Firefox MAIN-world read failed.',
    };
  }
}

export async function runPageBridgeCommand<T>(
  command: PageReadCommand,
  payload: Record<string, unknown> = {},
  timeoutMs = 20000,
): Promise<BridgeResult<T>> {
  if (!validatePageReadPayload(command, payload)) {
    return { ok: false, error: 'Page read payload failed schema validation.' };
  }

  let correlationId: string;
  try {
    correlationId = createBridgeId();
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const boundedTimeout = clampPageReadTimeout(timeoutMs);
  const pageUrl = window.location.href;
  const pageDocument = window.document;
  const expiresAt = Date.now() + boundedTimeout;
  const request: PageReadOperationRequest = {
    command,
    correlationId,
    pageUrl,
    payload,
    source: PAGE_READ_OPERATION_SOURCE,
    timeoutMs: boundedTimeout,
    type: PAGE_READ_OPERATION_REQUEST,
  };

  try {
    const response = await withPageReadTimeout(
      browser.runtime.sendMessage(request) as Promise<unknown>,
      boundedTimeout + 500,
    );
    if (
      !isPageReadOperationResponse(response, payload) ||
      response.command !== command ||
      response.correlationId !== correlationId ||
      !validatePageReadBridgeResult(command, response.result, payload)
    ) {
      return {
        ok: false,
        error: 'Page read response failed source, correlation, or schema validation.',
      };
    }
    if (response.fallback === 'firefox-main') {
      if (response.result.ok) {
        return { ok: false, error: 'Page read fallback did not identify executor unavailability.' };
      }
      return runFirefoxMainWorldFallback<T>(
        command,
        payload,
        correlationId,
        pageUrl,
        boundedTimeout,
        expiresAt,
        pageDocument,
      );
    }
    if (window.document !== pageDocument || window.location.href !== pageUrl) {
      return { ok: false, error: 'Page read target changed before completion.' };
    }
    return response.result as BridgeResult<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Page read request failed.',
    };
  }
}

export async function readAdvancedPdfEditorSnapshots(
  templateId: string,
  timeoutMs = 8_000,
): Promise<BridgeResult<AdvancedPdfEditorSnapshotResult>> {
  if (
    !isAdvancedPdfTemplateId(templateId)
    || !advancedPdfTemplateUrlMatches(window.location.href, templateId)
  ) {
    return { ok: false, error: 'Advanced PDF editor snapshots require the exact correlated template page.' };
  }
  return runPageBridgeCommand<AdvancedPdfEditorSnapshotResult>(
    'advancedPdfEditorSnapshot',
    { templateId },
    timeoutMs,
  );
}

export type {
  AdvancedPdfEditorAdapter,
  AdvancedPdfEditorSnapshot,
  AdvancedPdfEditorSnapshotResult,
} from './advanced-pdf-editor';

export async function readCurrentRecordSnapshot(
  optionsOrFieldLimit: CurrentRecordSnapshotOptions | number = 250,
  timeoutMs = 15000,
  fieldIds?: string[],
): Promise<BridgeResult<CurrentRecordSnapshot>> {
  const payload = typeof optionsOrFieldLimit === 'number'
    ? {
        fieldIds,
        fieldLimit: optionsOrFieldLimit,
        sublistFieldLimit: 0,
        sublistLineLimit: 0,
      }
    : {
        fieldIds: optionsOrFieldLimit.fieldIds,
        fieldLimit: optionsOrFieldLimit.fieldLimit ?? 250,
        sublistFieldLimit: optionsOrFieldLimit.sublistFieldLimit ?? 40,
        sublistLineLimit: optionsOrFieldLimit.sublistLineLimit ?? 100,
      };

  return runPageBridgeCommand<CurrentRecordSnapshot>('currentRecordSnapshot', payload, timeoutMs);
}

export async function listFsmConfigurations(
  options: FsmConfigurationListOptions = {},
  timeoutMs = 15_000,
): Promise<BridgeResult<FsmConfigurationListResult>> {
  return runPageBridgeCommand('listFsmConfigurations', { ...options }, timeoutMs);
}

export async function readFsmConfiguration(
  options: FsmConfigurationReadOptions,
  timeoutMs = 20_000,
): Promise<BridgeResult<FsmConfigurationReadResult>> {
  return runPageBridgeCommand('readFsmConfiguration', { ...options }, timeoutMs);
}

export async function readRecordObjectSnapshot(
  options: RecordObjectSnapshotOptions = {},
  timeoutMs = 12000,
): Promise<BridgeResult<RecordObjectSnapshot>> {
  return runPageBridgeCommand<RecordObjectSnapshot>(
    'recordObjectSnapshot',
    {
      fieldLimit: options.fieldLimit ?? 250,
      sublistFieldLimit: options.sublistFieldLimit ?? 40,
      sublistLineLimit: options.sublistLineLimit ?? 100,
    },
    timeoutMs,
  );
}

export async function runReadOnlySuiteQl(query: string, pageSize = 100): Promise<BridgeResult<SuiteQlResult>> {
  if (!isReadOnlySuiteQl(query)) {
    return { ok: false, error: 'Only a single read-only SELECT/WITH SuiteQL statement is allowed.' };
  }

  return runPageBridgeCommand<SuiteQlResult>('suiteql', { pageSize, query });
}

export async function readSavedSearchDefinition(
  id: string,
  searchType?: string,
  timeoutMs = 12_000,
): Promise<BridgeResult<SavedSearchDefinitionSnapshot>> {
  return runPageBridgeCommand<SavedSearchDefinitionSnapshot>(
    'savedSearchDefinition',
    searchType ? { id, searchType } : { id },
    timeoutMs,
  );
}

export async function runTransactionJourneySearch(
  payload: { recordId?: string; recordType?: string; url?: string; documentTimeOrigin?: number },
  timeoutMs = 12000,
): Promise<BridgeResult<TransactionJourneySearchResult>> {
  return runPageBridgeCommand<TransactionJourneySearchResult>('transactionJourneySearch', payload, timeoutMs);
}

export async function exposeConsoleModules(): Promise<BridgeResult<boolean>> {
  return runPageBridgeCommand<boolean>('exposeConsoleModules', {}, 15000);
}

export async function resetFormSubmitState(): Promise<BridgeResult<boolean>> {
  return runPageBridgeCommand<boolean>('resetFormSubmitState', {}, 4000);
}

export async function getLineIds(sublists: string[]): Promise<BridgeResult<Record<string, string[]>>> {
  return runPageBridgeCommand<Record<string, string[]>>('getLineIds', { sublists }, 4000);
}

export async function resolveSuiteletContext(
  scriptId: string,
  deployId?: string,
  timeoutMs = 8_000,
): Promise<BridgeResult<SuiteletContextResolution>> {
  return runPageBridgeCommand<SuiteletContextResolution>(
    'resolveSuiteletContext',
    deployId ? { deployId, scriptId } : { scriptId },
    timeoutMs,
  );
}
