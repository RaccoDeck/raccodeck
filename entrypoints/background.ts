import { JOURNEY_CHILD_CHANNEL, JOURNEY_OPEN_SHELL, JOURNEY_SHELL_AVAILABLE } from '../src/core/messaging/journey-frame';
import { browser } from 'wxt/browser';
import type { ManagedOptionalPermission } from '../src/core/feature-contract';
import {
  keepSidePanelUserOpenedOnly,
  syncSidePanelAvailabilityForOpenTabs,
  syncSidePanelAvailabilityForTab,
} from '../src/core/browser/side-panel';
import {
  ensureContentScriptInCompletedNextWrapper,
  isContentScriptWrapperFrameReadyMessage,
  reinjectContentScriptIntoOpenNetSuiteTabs,
} from '../src/core/browser/content-script-reinjection';
import {
  AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
  AUDIT_STORAGE_MUTATION_SOURCE,
  isAuditStorageMutationEnvelope,
  type AuditStorageMutationResponse,
} from '../src/core/messaging/audit-storage-mutations';
import { isRecordEditSaveContinuationEnvelope } from '../src/core/messaging/record-edit-save-continuation';
import {
  FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
  FEATURE_STORAGE_MUTATION_SOURCE,
  isFeatureStorageMutationEnvelope,
  type FeatureStorageMutationResponse,
} from '../src/core/messaging/feature-storage-mutations';
import {
  COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
  COLLECTION_STORAGE_MUTATION_SOURCE,
  isCollectionStorageMutationEnvelope,
  type CollectionStorageMutationResponse,
} from '../src/core/messaging/collection-storage-mutations';
import { isPageReadOperationRequest } from '../src/core/messaging/page-read-operations';
import { isPageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { isSessionBrowserActionRequest } from '../src/core/messaging/session-browser-actions';
import {
  handleBackgroundPermissionsRemoved,
  handleBackgroundStart,
  handleBackgroundTogglesChanged,
} from '../src/core/background-orchestrator';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import {
  installAuditStorageBackgroundExecutor,
  runAuditStorageMutationInBackground,
} from '../src/core/storage/audit-storage-background';
import {
  installFeatureStorageBackgroundExecutor,
  runFeatureStorageMutationInBackground,
} from '../src/core/storage/feature-storage-background';
import {
  installCollectionStorageBackgroundExecutor,
  runCollectionStorageMutationInBackground,
} from '../src/core/storage/collection-storage-background';
import { pruneStaleAuditEntries } from '../src/core/storage/write-power-mode';
import { runSessionBrowserBackgroundAction } from '../src/modules/session-browser-studio/background-actions';
import { shouldResizePopupWindow } from '../src/modules/popup-window-auto-resizer/module.entry';

export default defineBackground(() => {
  browser.runtime.onConnect?.addListener(port => {
    if (port.name === JOURNEY_CHILD_CHANNEL) void import('../src/modules/transaction-journey-map/next-frame-channel')
      .then(({brokerJourneyFrame}) => brokerJourneyFrame(port)).catch(() => port.disconnect());
  });
  const nextWrapperContentRecovery = new Map<number, Promise<void>>();
  const queueNextWrapperContentRecovery = (
    tabId: number,
    expectedUrl: string | undefined,
  ): void => {
    const previous = nextWrapperContentRecovery.get(tabId) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(async () => {
        const currentTab = await browser.tabs.get(tabId);
        if (!expectedUrl || currentTab.url !== expectedUrl) return;
        await ensureContentScriptInCompletedNextWrapper({
          id: currentTab.id ?? tabId,
          url: currentTab.url,
        });
      })
      .catch((error) => {
        console.warn('[background] Next wrapper content recovery failed', error);
      })
      .finally(() => {
        if (nextWrapperContentRecovery.get(tabId) === current) {
          nextWrapperContentRecovery.delete(tabId);
        }
      });
    nextWrapperContentRecovery.set(tabId, current);
  };
  installAuditStorageBackgroundExecutor();
  installFeatureStorageBackgroundExecutor();
  installCollectionStorageBackgroundExecutor();
  console.log('[background] started', { id: browser.runtime.id });

  keepSidePanelUserOpenedOnly().catch((error) => {
    console.warn('[background] side panel behavior setup failed', error);
  });

  syncSidePanelAvailabilityForOpenTabs().catch((error) => {
    console.warn('[background] side panel availability sync failed', error);
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    syncSidePanelAvailabilityForTab({ id: tab.id ?? tabId, url: tab.url, windowId: tab.windowId }).catch((error) => {
      console.warn('[background] side panel tab availability sync failed', error);
    });
    if (changeInfo.status === 'complete') {
      queueNextWrapperContentRecovery(tab.id ?? tabId, tab.url);
    }
    if (typeof changeInfo.title === 'string') {
      queueNextWrapperContentRecovery(tab.id ?? tabId, tab.url);
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    nextWrapperContentRecovery.delete(tabId);
  });

  browser.tabs.onActivated.addListener(({ tabId }) => {
    browser.tabs
      .get(tabId)
      .then((tab) => syncSidePanelAvailabilityForTab({ id: tab.id ?? tabId, url: tab.url, windowId: tab.windowId }))
      .catch((error) => {
        console.warn('[background] side panel active-tab availability sync failed', error);
      });
  });

  browser.runtime.onInstalled.addListener((details) => {
    console.log('[background] installed/updated', details.reason);
    if (details.reason === 'install' || details.reason === 'update') {
      reinjectContentScriptIntoOpenNetSuiteTabs().catch((error) => {
        console.warn('[background] installed content script reinjection failed', error);
      });
    }
    syncSidePanelAvailabilityForOpenTabs().catch((error) => {
      console.warn('[background] side panel installed availability sync failed', error);
    });
    pruneStaleAuditEntries().catch((error) => {
      console.warn('[background] installed audit pruning failed', error);
    });
  });

  function handlePopupWindowResize(
    message: unknown,
    sender: { tab?: { windowId?: number } },
  ): Promise<{ ok: boolean; error?: string }> | undefined {
    if (!message || typeof message !== 'object' || (message as { action?: string }).action !== 'NSP_RESIZE_POPUP_WINDOW') {
      return undefined;
    }
    const tabWindowId = sender.tab?.windowId;
    if (typeof tabWindowId !== 'number') {
      return Promise.resolve({ ok: false, error: 'No tab window ID found.' });
    }

    const req = message as {
      availLeft?: number;
      availTop?: number;
      availWidth?: number;
      availHeight?: number;
      screenWidth?: number;
      screenHeight?: number;
    };

    const windowsApi = browser.windows as unknown as {
      get?: (windowId: number, getInfo?: Record<string, unknown>) => Promise<{
        type?: string;
        tabs?: unknown[];
        state?: string;
        left?: number;
        top?: number;
        width?: number;
        height?: number;
      }>;
      update?: (windowId: number, updateInfo: Record<string, unknown>) => Promise<unknown>;
    };

    if (typeof windowsApi?.get !== 'function' || typeof windowsApi?.update !== 'function') {
      return Promise.resolve({ ok: false, error: 'browser.windows not available in environment' });
    }

    return windowsApi.get(tabWindowId, { populate: true }).then((win) => {
      const decision = shouldResizePopupWindow(win);
      if (!decision.shouldResize) {
        return { ok: false, error: decision.reason ?? 'Skipping resize.' };
      }

      const availLeft = typeof req.availLeft === 'number' ? req.availLeft : (win?.left ?? 0);
      const availTop = typeof req.availTop === 'number' ? req.availTop : (win?.top ?? 0);
      const availWidth = typeof req.availWidth === 'number' && req.availWidth > 0 ? req.availWidth : (req.screenWidth ?? 1600);
      const availHeight = typeof req.availHeight === 'number' && req.availHeight > 0 ? req.availHeight : (req.screenHeight ?? 1000);

      const applyWorkAreaGeometry = () =>
        windowsApi
          .update!(tabWindowId, {
            left: availLeft,
            top: availTop,
            width: availWidth,
            height: availHeight,
            state: 'normal',
          })
          .then(() => ({ ok: true }))
          .catch((err) => ({ ok: false, error: String(err) }));

      // Attempt native maximize first.
      // If the browser/OS restricts or ignores maximizing popup windows (common in Chromium on Windows),
      // fall back to sizing the window to the monitor's full available work area (availLeft/Top/Width/Height).
      return windowsApi
        .update!(tabWindowId, { state: 'maximized' })
        .then((updated) => {
          const updatedWin = updated as { state?: string } | undefined;
          if (updatedWin?.state === 'maximized') {
            return { ok: true };
          }
          return applyWorkAreaGeometry();
        })
        .catch(() => applyWorkAreaGeometry());
    });
  }

  function handlePopupMoveToTab(
    message: unknown,
    sender: { tab?: { id?: number; windowId?: number } },
  ): Promise<{ ok: boolean; error?: string }> | undefined {
    if (!message || typeof message !== 'object' || (message as { action?: string }).action !== 'NSP_MOVE_POPUP_TO_TAB') {
      return undefined;
    }
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number') {
      return Promise.resolve({ ok: false, error: 'No sender tab ID found.' });
    }

    const windowsApi = browser.windows as unknown as {
      getAll?: (getInfo?: Record<string, unknown>) => Promise<Array<{
        id?: number;
        type?: string;
      }>>;
    };
    const tabsApi = browser.tabs as unknown as {
      move?: (tabId: number, moveProperties: Record<string, unknown>) => Promise<unknown>;
      update?: (tabId: number, updateProperties: Record<string, unknown>) => Promise<unknown>;
    };

    if (typeof windowsApi?.getAll !== 'function' || typeof tabsApi?.move !== 'function') {
      return Promise.resolve({ ok: false, error: 'browser.windows or browser.tabs not available' });
    }

    return windowsApi.getAll({ windowTypes: ['normal'] }).then(async (normalWindows) => {
      const targetWindow = normalWindows.find((w) => typeof w.id === 'number' && w.id !== sender.tab?.windowId) ?? normalWindows[0];
      if (!targetWindow || typeof targetWindow.id !== 'number') {
        return { ok: false, error: 'No normal browser window found to move tab into.' };
      }

      await tabsApi.move!(tabId, { windowId: targetWindow.id, index: -1 });
      if (typeof tabsApi.update === 'function') {
        await tabsApi.update(tabId, { active: true });
      }
      return { ok: true };
    }).catch((err) => ({ ok: false, error: String(err) }));
  }

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === JOURNEY_OPEN_SHELL) {
      void import('../src/modules/transaction-journey-map/next-frame-channel')
        .then(({ relayJourneyOpen }) => relayJourneyOpen(message, sender)).then(sendResponse, () => sendResponse(false));
      return true;
    }
    if (message === JOURNEY_SHELL_AVAILABLE) {
      void import('../src/modules/transaction-journey-map/next-frame-channel')
        .then(({ relayJourneyShellAvailable }) => relayJourneyShellAvailable(sender)).catch(() => undefined);
      return undefined;
    }

    if (
      sender.id === browser.runtime.id
      && typeof sender.frameId === 'number'
      && sender.frameId > 0
      && isContentScriptWrapperFrameReadyMessage(message)
      && typeof sender.tab?.id === 'number'
    ) {
      queueNextWrapperContentRecovery(sender.tab.id, sender.tab.url);
      return undefined;
    }
    if (isRecordEditSaveContinuationEnvelope(message)) {
      return import('../src/core/write/record-edit-save-continuation-background')
        .then(({ runRecordEditSaveContinuationInBackground }) => runRecordEditSaveContinuationInBackground(message, sender));
    }
    if (isAuditStorageMutationEnvelope(message)) {
      // WXT exposes the native API; callback-only engines do not await a
      // listener Promise. Acknowledge only the actual executor's result.
      const respond = (response: AuditStorageMutationResponse): void => {
        try {
          sendResponse(response);
        } catch {
          // A closed channel grants no replay and must not cause a second reply.
          console.warn('[background] Audit storage response channel unavailable.');
        }
      };
      void runAuditStorageMutationInBackground(message, sender).then(respond, () => {
        respond({
          correlationId: typeof message.correlationId === 'string' &&
            /^[A-Za-z0-9._:-]{1,128}$/.test(message.correlationId)
            ? message.correlationId : 'invalid',
          error: 'Audit storage mutation failed.',
          ok: false,
          schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
          source: AUDIT_STORAGE_MUTATION_SOURCE,
        });
      });
      return true;
    }
    if (isFeatureStorageMutationEnvelope(message)) {
      // Keep asynchronous replies valid on supported callback-only engines.
      // Only the actual executor's result acknowledges the mutation.
      const respond = (response: FeatureStorageMutationResponse): void => {
        try {
          sendResponse(response);
        } catch {
          // A closed channel grants no replay and must not cause a second reply.
          console.warn('[background] Feature storage response channel unavailable.');
        }
      };
      void runFeatureStorageMutationInBackground(message, sender).then(respond, () => {
        respond({
          correlationId: typeof message.correlationId === 'string' &&
            /^[A-Za-z0-9._:-]{1,128}$/.test(message.correlationId)
            ? message.correlationId : 'invalid',
          error: 'Feature storage mutation failed.',
          ok: false,
          schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
          source: FEATURE_STORAGE_MUTATION_SOURCE,
        });
      });
      return true;
    }
    if (isCollectionStorageMutationEnvelope(message)) {
      // WXT exposes the native API. Literal true keeps callback responses valid
      // on supported Chromium versions without Promise listener responses.
      const respond = (response: CollectionStorageMutationResponse): void => {
        try {
          sendResponse(response);
        } catch {
          // A closed channel does not authorize replay or a second response.
          console.warn('[background] Collection storage response channel unavailable.');
        }
      };
      void runCollectionStorageMutationInBackground(message, sender).then(respond, () => {
        respond({
          correlationId: typeof message.correlationId === 'string' &&
            /^[A-Za-z0-9._:-]{1,128}$/.test(message.correlationId)
            ? message.correlationId : 'invalid',
          error: 'Collection storage mutation failed.',
          ok: false,
          schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
          source: COLLECTION_STORAGE_MUTATION_SOURCE,
        });
      });
      return true;
    }
    if (isPageReadOperationRequest(message)) {
      return runPageReadOperationInBackground(message, sender);
    }
    if (isPageWriteOperationRequest(message)) {
      return runPageWriteOperationInBackground(message, sender);
    }
    const resizePromise = handlePopupWindowResize(message, sender);
    if (resizePromise) {
      return resizePromise;
    }
    const movePopupPromise = handlePopupMoveToTab(message, sender);
    if (movePopupPromise) {
      return movePopupPromise;
    }
    if (!isSessionBrowserActionRequest(message)) return undefined;
    return runSessionBrowserBackgroundAction(message, sender).catch((error) => ({
      ok: false,
      error: error instanceof Error ? error.message : 'Session browser action failed.',
    }));
  });

  pruneStaleAuditEntries().catch((error) => {
    console.warn('[background] audit pruning failed', error);
  });

  handleBackgroundStart().catch((error) => {
    console.error('[background] startup orchestration failed', error);
  });

  const permissionsApi = (browser as unknown as {
    permissions?: {
      onRemoved?: {
        addListener?: (listener: (details: { permissions?: string[] }) => void) => void;
      };
    };
  }).permissions;
  permissionsApi?.onRemoved?.addListener?.((details) => {
    const revokedPermissions = (details.permissions ?? []).filter(
      (permission): permission is ManagedOptionalPermission =>
        permission === 'contextMenus' || permission === 'tabGroups',
    );
    handleBackgroundPermissionsRemoved(revokedPermissions).catch((error) => {
      console.error('[background] permission revocation reconciliation failed', error);
    });
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (
      area === 'local' &&
      (changes.featureToggles || changes.featureSettings)
    ) {
      handleBackgroundTogglesChanged().catch((error) => {
        console.error('[background] toggle orchestration failed', error);
      });
    }
  });
});
