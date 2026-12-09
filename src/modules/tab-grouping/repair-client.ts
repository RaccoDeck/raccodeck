import { browser } from 'wxt/browser';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../../core/storage/feature-storage-keys';
import { isTabGroupingRepairRequest, isTabGroupingRepairResponse, type TabGroupingRepairResponse } from './repair-contract';

export const TAB_GROUPING_REPAIR_TIMEOUT_MS = 30_000;

export interface TabGroupingRepairContext {
  enabled: boolean;
  detach: boolean;
}

export class TabGroupingRepairClientError extends Error {
  constructor(readonly code: 'invalid-context' | 'invalid-request' | 'invalid-response' | 'aborted' | 'timeout' | 'unavailable') {
    super(`Tab Grouping repair client: ${code}`);
    this.name = 'TabGroupingRepairClientError';
  }
}

/** Public diagnostics never display raw browser or background error messages. */
export function tabGroupingRepairFailureMessageKey(error: unknown):
  'tabRepairResponseInvalid' | 'tabRepairBackgroundUnavailable' | 'tabRepairTimedOut' | 'tabRepairEngineRejected' | null {
  if (!(error instanceof TabGroupingRepairClientError)) return null;
  switch (error.code) {
    case 'invalid-response': return 'tabRepairResponseInvalid';
    case 'unavailable': return 'tabRepairBackgroundUnavailable';
    case 'timeout': return 'tabRepairTimedOut';
    default: return null;
  }
}

function isTabGroupingRepairRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** One strict snapshot; absence is opt-in/off, never an inferred activation. */
export async function readTabGroupingRepairContext(): Promise<TabGroupingRepairContext> {
  const raw: unknown = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY]);
  if (!isTabGroupingRepairRecord(raw)) throw new TabGroupingRepairClientError('invalid-context');
  const toggles = raw[FEATURE_TOGGLES_STORAGE_KEY];
  const settings = raw[FEATURE_SETTINGS_STORAGE_KEY];
  if ((toggles !== undefined && !isTabGroupingRepairRecord(toggles)) || (settings !== undefined && !isTabGroupingRepairRecord(settings))) {
    throw new TabGroupingRepairClientError('invalid-context');
  }
  const enabled = toggles?.['tab-grouping'];
  const moduleSettings = settings?.['tab-grouping'];
  if ((enabled !== undefined && typeof enabled !== 'boolean')
    || (moduleSettings !== undefined && !isTabGroupingRepairRecord(moduleSettings))) {
    throw new TabGroupingRepairClientError('invalid-context');
  }
  if (moduleSettings?.detachNonNetSuiteTabs !== undefined && typeof moduleSettings.detachNonNetSuiteTabs !== 'boolean') {
    throw new TabGroupingRepairClientError('invalid-context');
  }
  return { enabled: enabled === true, detach: moduleSettings?.detachNonNetSuiteTabs === true };
}

/** Stops waiting only: timeout/abort cannot undo a native operation already sent. */
export function requestTabGroupingRepair(
  request: unknown,
  options: { signal?: AbortSignal } = {},
): Promise<TabGroupingRepairResponse> {
  if (!isTabGroupingRepairRequest(request)) return Promise.reject(new TabGroupingRepairClientError('invalid-request'));
  if (options.signal?.aborted) return Promise.reject(new TabGroupingRepairClientError('aborted'));
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (response?: TabGroupingRepairResponse, error?: TabGroupingRepairClientError) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else if (response) resolve(response);
    };
    const onAbort = () => finish(undefined, new TabGroupingRepairClientError('aborted'));
    options.signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => finish(undefined, new TabGroupingRepairClientError('timeout')), TAB_GROUPING_REPAIR_TIMEOUT_MS);
    try {
      Promise.resolve(browser.runtime.sendMessage(request)).then((response: unknown) => {
        if (settled) return;
        if (!isTabGroupingRepairResponse(response, request)) {
          finish(undefined, new TabGroupingRepairClientError('invalid-response'));
        } else finish(response);
      }, () => finish(undefined, new TabGroupingRepairClientError('unavailable')));
    } catch {
      finish(undefined, new TabGroupingRepairClientError('unavailable'));
    }
  });
}
