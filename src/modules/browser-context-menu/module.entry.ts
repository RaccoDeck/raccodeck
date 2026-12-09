import { browser } from 'wxt/browser';
import type { FeatureEntry } from '../../core/feature-contract';
import { runFeatureActionInTarget } from '../../core/messaging/feature-actions';
import { runDirectPageActionInTarget, type DirectPageActionKind } from '../../core/messaging/direct-page-actions';
import { isNetSuiteHostname, NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

const ROOT_MENU_ID = 'nsp-browser-context-menu';

export interface BrowserContextMenuAction {
  featureId?: string;
  id: string;
  title: string;
  directAction?: DirectPageActionKind;
}

export interface BrowserContextMenuItem {
  contexts: string[];
  documentUrlPatterns?: string[];
  id: string;
  parentId?: string;
  title: string;
  visible?: boolean;
}

interface ContextMenusApi {
  create?: (item: BrowserContextMenuItem, callback?: () => void) => unknown;
  onClicked?: {
    addListener?: (listener: (info: { menuItemId: string | number; pageUrl?: string }, tab?: { id?: number }) => void) => unknown;
    removeListener?: (listener: (info: { menuItemId: string | number; pageUrl?: string }, tab?: { id?: number }) => void) => unknown;
  };
  onShown?: {
    addListener?: (listener: (info: { pageUrl?: string }, tab?: { id?: number }) => void) => unknown;
    removeListener?: (listener: (info: { pageUrl?: string }, tab?: { id?: number }) => void) => unknown;
  };
  refresh?: () => void;
  remove?: (id: string, callback?: () => void) => Promise<void> | void;
  update?: (id: string, properties: Pick<BrowserContextMenuItem, 'visible'>, callback?: () => void) => Promise<void> | void;
}

type ContextMenuClickListener = (
  info: { menuItemId: string | number; pageUrl?: string },
  tab?: { id?: number },
) => void;

interface AvailableContextMenusApi extends ContextMenusApi {
  create: (item: BrowserContextMenuItem, callback?: () => void) => unknown;
  onClicked: {
    addListener: (listener: ContextMenuClickListener) => unknown;
    removeListener: (listener: ContextMenuClickListener) => unknown;
  };
  remove: (id: string, callback?: () => void) => Promise<void> | void;
}

export const browserContextMenuActions: readonly BrowserContextMenuAction[] = [
  { directAction: 'copy-menu-path', id: 'nsp-copy-menu-path', title: 'Copy path' },
  { directAction: 'copy-record-id', id: 'nsp-copy-record-id', title: 'Copy ID' },
  {
    featureId: 'command-palette',
    id: 'nsp-open-command-center',
    title: 'Open Command Center',
  },
  {
    featureId: 'url-context-tools',
    id: 'nsp-open-url-context-tools',
    title: 'URL Context Tools',
  },
  {
    featureId: 'page-local-index',
    id: 'nsp-open-page-local-index',
    title: 'Page Local Index',
  },
  {
    featureId: 'field-id-overlay',
    id: 'nsp-open-field-id-overlay',
    title: 'Field ID Overlay',
  },
  {
    featureId: 'record-inspector',
    id: 'nsp-open-record-inspector',
    title: 'Record Inspector',
  },
  {
    featureId: 'record-exporter',
    id: 'nsp-open-record-exporter',
    title: 'Record Exporter',
  },
  {
    featureId: 'quick-search-palette',
    id: 'nsp-open-quick-search-palette',
    title: 'Quick Search Palette',
  },
  {
    featureId: 'split-view-shell',
    id: 'nsp-open-split-view-shell',
    title: 'Open in Split View',
  },
];

const actionByMenuId = new Map(browserContextMenuActions.map((action) => [action.id, action]));
let contextMenuLifecycleQueue: Promise<void> = Promise.resolve();
let isClickListenerRegistered = false;
let isShownListenerRegistered = false;
let registeredContextMenusApi: ContextMenusApi | undefined;

export function buildBrowserContextMenuItems(): BrowserContextMenuItem[] {
  return [
    {
      contexts: ['page', 'selection', 'link'],
      documentUrlPatterns: [...NETSUITE_MATCH_PATTERNS],
      id: ROOT_MENU_ID,
      title: 'RaccoDeck',
    },
    ...browserContextMenuActions.map((action) => ({
      contexts: ['page', 'selection', 'link'],
      documentUrlPatterns: [...NETSUITE_MATCH_PATTERNS],
      id: action.id,
      parentId: ROOT_MENU_ID,
      title: action.title,
      ...(action.directAction === 'copy-record-id' ? { visible: false } : {}),
    })),
  ];
}

function isPersistentRecordUrl(pageUrl: string | undefined): boolean {
  if (!isAllowedContextMenuPageUrl(pageUrl)) return false;
  try {
    const url = new URL(pageUrl!);
    return /^[1-9]\d*$/.test(url.searchParams.get('id') ?? '') && !url.pathname.startsWith('/next/');
  } catch { return false; }
}

function handleMenuShown(info: { pageUrl?: string }): void {
  const api = getContextMenusApi();
  if (!api?.update) return;
  try {
    const result = api.update('nsp-copy-record-id', { visible: isPersistentRecordUrl(info.pageUrl) });
    if (result && typeof (result as Promise<void>).then === 'function') void result.catch(() => undefined);
    api.refresh?.();
  } catch { /* Menu visibility is opportunistic on browsers without onShown/update support. */ }
}

export function isAllowedContextMenuPageUrl(pageUrl: string | undefined): boolean {
  if (!pageUrl) return false;
  try {
    return isNetSuiteHostname(new URL(pageUrl).hostname);
  } catch {
    return false;
  }
}

export async function runBrowserContextMenuAction(menuItemId: string | number, tabId: number | undefined, pageUrl: string | undefined): Promise<boolean> {
  const action = actionByMenuId.get(String(menuItemId));
  if (!action || tabId === undefined || !isAllowedContextMenuPageUrl(pageUrl)) return false;

  if (action.directAction) return runDirectPageActionInTarget(tabId, pageUrl!, action.directAction);
  if (!action.featureId) return false;
  const response = await runFeatureActionInTarget(
    { tabId, url: pageUrl! },
    action.featureId,
    { activateIfDisabled: true, source: 'context-menu' },
  );
  return response.ok;
}

function getContextMenusApi(): ContextMenusApi | undefined {
  return (browser as unknown as { contextMenus?: ContextMenusApi } | undefined)?.contextMenus;
}

async function isContextMenuPermissionConfirmedAbsent(
  options: { attempts?: number } = {},
): Promise<boolean> {
  const permissionsApi = (browser as unknown as {
    permissions?: {
      contains?: (query: { permissions: string[] }) => Promise<boolean>;
    };
  } | undefined)?.permissions;
  const contains = permissionsApi?.contains;
  if (!contains) return false;

  const attempts = Math.max(1, options.attempts ?? 1);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      if (!(await contains.call(permissionsApi, { permissions: ['contextMenus'] }))) {
        return true;
      }
    } catch {
      return false;
    }
    if (attempt + 1 < attempts) {
      // permissions.onRemoved may run before Chrome's contains() view catches
      // up with the already-removed permission-owned API. Yield to the next
      // browser task before retrying that authoritative check.
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
    }
  }
  return false;
}

function getContextMenuLastErrorMessage(): string {
  return String(
    (browser as unknown as { runtime?: { lastError?: { message?: string } } } | undefined)
      ?.runtime?.lastError?.message ?? '',
  );
}

function isMissingContextMenuError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /cannot find|does not exist|not found|no menu item/i.test(message);
}

async function runContextMenuOperation(
  operation: (callback: () => void) => Promise<void> | unknown,
  options: { ignoreMissing?: boolean } = {},
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
      const runtimeError = getContextMenuLastErrorMessage();
      const failure = error ?? (runtimeError ? new Error(runtimeError) : undefined);
      if (!failure || (options.ignoreMissing && isMissingContextMenuError(failure))) {
        resolve();
        return;
      }
      reject(failure instanceof Error ? failure : new Error(String(failure)));
    };

    try {
      const result = operation(() => finish());
      if (result && typeof (result as Promise<void>).then === 'function') {
        void (result as Promise<void>).then(() => finish(), (error) => finish(error));
        return;
      }
      if (!settled) {
        timeoutId = globalThis.setTimeout(
          () => finish(new Error('Context menu operation timed out.')),
          1_000,
        );
      }
    } catch (error) {
      finish(error);
    }
  });
}

async function removeKnownMenus(
  api: ContextMenusApi | undefined = getContextMenusApi(),
): Promise<void> {
  const remove = api?.remove;
  if (!remove) return;
  for (const item of [...buildBrowserContextMenuItems()].reverse()) {
    await runContextMenuOperation(
      (callback) => remove.call(api, item.id, callback),
      { ignoreMissing: true },
    );
  }
}

async function createMenus(api: AvailableContextMenusApi): Promise<void> {
  const create = api.create;
  for (const item of buildBrowserContextMenuItems()) {
    await runContextMenuOperation((callback) => create.call(api, item, callback));
  }
}

function isContextMenusCapabilityAvailable(
  api: ContextMenusApi | undefined,
): api is AvailableContextMenusApi {
  return Boolean(
    api?.create
    && api.remove
    && api.onClicked?.addListener
    && api.onClicked.removeListener,
  );
}

function requireCurrentContextMenusApi(
  capturedApi: ContextMenusApi | undefined,
): AvailableContextMenusApi {
  if (
    getContextMenusApi() !== capturedApi
    || !isContextMenusCapabilityAvailable(capturedApi)
  ) {
    throw new Error('Context Menus API is unavailable after permission grant.');
  }
  return capturedApi;
}

function handleMenuClick(info: { menuItemId: string | number; pageUrl?: string }, tab?: { id?: number }): void {
  runBrowserContextMenuAction(info.menuItemId, tab?.id, info.pageUrl).catch(() => undefined);
}

async function queueContextMenuLifecycle(operation: () => Promise<void>): Promise<void> {
  const lifecycleOperation = contextMenuLifecycleQueue.then(operation, operation);
  contextMenuLifecycleQueue = lifecycleOperation.catch(() => undefined);
  await lifecycleOperation;
}

async function cleanupContextMenuLifecycle(
  currentApi: ContextMenusApi | undefined = getContextMenusApi(),
  options: { nativePermissionRevoked?: boolean; requireMenuRemoval?: boolean } = {},
): Promise<void> {
  if (options.nativePermissionRevoked || await isContextMenuPermissionConfirmedAbsent()) {
    // Chrome removes every permission-owned menu and event endpoint before
    // permissions.onRemoved fires. Calling methods captured before revocation
    // then throws "'contextMenus.*' is not available in this context". An
    // authoritative negative permissions.contains result is therefore the
    // native cleanup proof; discard only RaccoDeck' now-stale ownership state.
    isClickListenerRegistered = false;
    registeredContextMenusApi = undefined;
    return;
  }

  // A disabled optional permission exposes no contextMenus endpoint and no
  // RaccoDeck listener can have been registered. Disabling must remain safe
  // in that state (including after a browser has discarded the endpoint).
  if (!currentApi && !registeredContextMenusApi && !isClickListenerRegistered && !isShownListenerRegistered) {
    return;
  }

  let listenerError: unknown;
  const listenerApi = registeredContextMenusApi;
  if (isClickListenerRegistered) {
    const removeListener = listenerApi?.onClicked?.removeListener;
    if (!removeListener) {
      listenerError = new Error('Context menu click listener removal is unavailable.');
    } else {
      try {
        const result = removeListener.call(listenerApi.onClicked, handleMenuClick);
        if (result && typeof (result as Promise<void>).then === 'function') {
          await result;
        }
        isClickListenerRegistered = false;
        registeredContextMenusApi = undefined;
      } catch (error) {
        listenerError = error;
      }
    }
  }
  if (isShownListenerRegistered) {
    try { listenerApi?.onShown?.removeListener?.(handleMenuShown); } catch (error) { listenerError ??= error; }
    if (!listenerError) isShownListenerRegistered = false;
  }
  const cleanupApis = new Set(
    [listenerApi, currentApi, getContextMenusApi()].filter(
      (api): api is ContextMenusApi => api !== undefined,
    ),
  );
  let menuError: unknown;
  let menuRemovalAvailable = false;
  for (const api of cleanupApis) {
    if (!api.remove) continue;
    menuRemovalAvailable = true;
    try {
      await removeKnownMenus(api);
    } catch (error) {
      menuError ??= error;
    }
  }
  if (!menuRemovalAvailable && options.requireMenuRemoval !== false) {
    menuError = new Error('Context menu removal is unavailable.');
  }
  if (listenerError || menuError) {
    if (await isContextMenuPermissionConfirmedAbsent({ attempts: 3 })) {
      // The native endpoint can disappear one task before permissions.contains
      // reports the revocation. At this point Chrome owns the cleanup proof.
      isClickListenerRegistered = false;
      registeredContextMenusApi = undefined;
      return;
    }
    if (listenerError) throw listenerError;
    throw menuError;
  }
}

const entry: FeatureEntry = {
  async onEnable() {
    await queueContextMenuLifecycle(async () => {
      const capturedApi = getContextMenusApi();
      try {
        const lifecycleApi = requireCurrentContextMenusApi(capturedApi);
        const listenerAlreadyRegistered =
          isClickListenerRegistered && registeredContextMenusApi === lifecycleApi;
        if (listenerAlreadyRegistered) {
          await removeKnownMenus(lifecycleApi);
        } else {
          await cleanupContextMenuLifecycle(lifecycleApi);
        }

        const creationApi = requireCurrentContextMenusApi(capturedApi);
        await createMenus(creationApi);

        const listenerApi = requireCurrentContextMenusApi(capturedApi);
        if (!listenerAlreadyRegistered) {
          // Capture the exact removal handle before registration. A browser
          // shim can throw after adding the listener, and cleanup must still
          // be able to remove that partial installation.
          isClickListenerRegistered = true;
          registeredContextMenusApi = listenerApi;
          listenerApi.onClicked.addListener(handleMenuClick);
          if (listenerApi.onShown?.addListener) {
            listenerApi.onShown.addListener(handleMenuShown);
            isShownListenerRegistered = true;
          }
        }
      } catch (error) {
        await cleanupContextMenuLifecycle(capturedApi, {
          // Preserve the primary activation error when the API disappeared
          // before any native operation. Compensating disable remains strict
          // and reports unavailable cleanup instead of claiming success.
          requireMenuRemoval: false,
        });
        throw error;
      }
    });
  },
  async onDisable(context) {
    const api = getContextMenusApi();
    await queueContextMenuLifecycle(() => cleanupContextMenuLifecycle(api, {
      nativePermissionRevoked: context.revokedPermissions?.includes('contextMenus'),
    }));
  },
};

export default entry;
