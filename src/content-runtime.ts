import { JOURNEY_HOST_CHANNEL, JOURNEY_SHELL_AVAILABLE } from './core/messaging/journey-frame';
import { browser } from 'wxt/browser';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { handleCommandCenterShortcut } from '../src/core/command-center-shortcut';
import {
  CONTENT_SCRIPT_RUNTIME_ATTRIBUTE,
  CONTENT_SCRIPT_RUNTIME_PROBE_EVENT,
  CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE,
  CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION,
  buildContentScriptHealthResponse,
  isContentScriptHealthRequest,
} from '../src/core/browser/content-script-reinjection';
import { executeDashboardRefreshRequest, isDashboardRefreshRequest } from '../src/core/messaging/dashboard-refresh';
import {
  createCommandCenterShortcutRelayRequest,
  isCommandCenterShortcutRelayRequest,
  isCommandCenterShortcutRelayWindowTarget,
  isNextEmbeddedClassicChildUrl,
} from '../src/core/messaging/command-center-shortcut-relay';
import { isFeatureActionRequest, type FeatureActionResponse } from '../src/core/messaging/feature-actions';
import { isDirectPageActionRequest } from '../src/core/messaging/direct-page-actions';
import { writeClipboardText } from '../src/core/clipboard';
import { extractMenuPath } from '../src/core/netsuite/menu-path';
import { getRecordIdFromUrl } from '../src/core/quick-actions';
import { executeTemporaryPageBypassRequest, isTemporaryPageBypassRequest } from '../src/core/messaging/page-bypass';
import {
  SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
  SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
  getSessionBrowserDocumentNonce,
  isSessionBrowserSourceChallengeRequest,
} from '../src/core/messaging/session-browser-actions';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { discoverAndCacheNativeIcons, preloadNativeIconCatalog } from '../src/core/icons/native-icon-catalog';
import { observeRaccoDeckUnicodeIcons } from '../src/core/icons/unicode-icon-normalizer';
import {
  disableActiveContentFeatures,
  disposeActiveContentFeaturesForInvalidation,
  handlePageLoad,
  handleFeatureTogglesChanged,
  launchFeature,
  suspendContentFeaturesForPageHide,
  resumeContentFeaturesAfterPageShow,
} from '../src/core/content-orchestrator';
import {
  getFeaturePreferencesSnapshot,
  getFeatureToggles,
} from '../src/core/storage/feature-toggles';
import { buildFeatureExclusionContext } from '../src/core/storage/feature-exclusions';
import {
  disposeOverlayRuntime,
  prepareOverlayRuntime,
} from '../src/core/ui-kit/overlay-layer-manager';
import {
  COLOR_THEME_EARLY_CLASS,
  COLOR_THEME_EARLY_STYLE_ID,
  getEarlyColorThemeStyleText,
  isColorThemeIncompatiblePage,
  resolveColorThemeForSettings,
} from '../src/modules/color-theme/early-theme';
import { COLOR_THEME_LIBRARY_STORAGE_KEY, type ColorThemeLibrary } from '../src/modules/color-theme/theme-storage';
import { initializeLocale } from '../src/ui/i18n';

function shouldBypassOnCurrentPath(pathname: string): boolean {
  const path = pathname.toLowerCase();

  if (path === '/pages/customerlogin.jsp') return true;

  if (path.startsWith('/app/login/secure/myroles/')) {
    return false;
  }

  if (path.startsWith('/app/login/secure/')) return true;

  return false;
}


function cleanupEarlyColorTheme(): void {
  document.getElementById(COLOR_THEME_EARLY_STYLE_ID)?.remove();
  document.documentElement.classList.remove(COLOR_THEME_EARLY_CLASS);
}

function collectChangedFeatureIds(
  previous: unknown,
  next: unknown,
): string[] | undefined {
  if (!previous || typeof previous !== 'object' || !next || typeof next !== 'object') {
    return undefined;
  }
  const previousRecord = previous as Record<string, unknown>;
  const nextRecord = next as Record<string, unknown>;
  return Array.from(new Set([...Object.keys(previousRecord), ...Object.keys(nextRecord)]))
    .filter((featureId) => JSON.stringify(previousRecord[featureId]) !== JSON.stringify(nextRecord[featureId]));
}

async function applyEarlyColorThemeFromStorage(
  isCurrent: () => boolean,
  preferences: Awaited<ReturnType<typeof getFeaturePreferencesSnapshot>>,
): Promise<void> {
  if (!isCurrent()) return;
  if (shouldBypassOnCurrentPath(location.pathname) || isColorThemeIncompatiblePage(location.href)) {
    cleanupEarlyColorTheme();
    return;
  }

  try {
    const result = await browser.storage.local.get([COLOR_THEME_LIBRARY_STORAGE_KEY] as any);
    if (!isCurrent()) return;
    if (shouldBypassOnCurrentPath(location.pathname) || isColorThemeIncompatiblePage(location.href)) {
      cleanupEarlyColorTheme();
      return;
    }
    const toggles = preferences.toggles;
    if (toggles['color-theme'] !== true) {
      cleanupEarlyColorTheme();
      return;
    }

    const settingsByFeature = preferences.settings;
    const colorThemeSettings = settingsByFeature['color-theme'] ?? {};
    const themeLibrary = ((result as any)?.[COLOR_THEME_LIBRARY_STORAGE_KEY] ?? {}) as ColorThemeLibrary;
    const resolvedTheme = resolveColorThemeForSettings(colorThemeSettings, themeLibrary.customThemes ?? []);
    let style = document.getElementById(COLOR_THEME_EARLY_STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = COLOR_THEME_EARLY_STYLE_ID;
      (document.head ?? document.documentElement).prepend(style);
    }

    document.documentElement.classList.add(COLOR_THEME_EARLY_CLASS);
    style.textContent = getEarlyColorThemeStyleText(resolvedTheme, themeLibrary.customThemes ?? []);
  } catch {
    if (isCurrent()) cleanupEarlyColorTheme();
  }
}

function scheduleAfterDomReady(
  ctx: ContentScriptContext,
  callback: () => void,
): void {
  let called = false;
  const run = () => {
    if (called || ctx.isInvalid) return;
    if (!document.body) {
      ctx.setTimeout(run, 50);
      return;
    }
    called = true;
    callback();
  };

  if (document.readyState === 'loading') {
    ctx.addEventListener(document, 'DOMContentLoaded', run, { once: true });
    ctx.setTimeout(run, 1500);
    return;
  }

  run();
}

export async function runContentRuntime(ctx: ContentScriptContext): Promise<void> {
    // Content modules share the locale service, but the host NetSuite document is never registered.
    void initializeLocale().catch(() => undefined);
    const contentRuntimeRoot = document.documentElement;
    const contentRuntimeToken = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    contentRuntimeRoot?.setAttribute(
      CONTENT_SCRIPT_RUNTIME_ATTRIBUTE,
      contentRuntimeToken,
    );
    let contentRuntimeProbeReceived = false;
    ctx.addEventListener(document, CONTENT_SCRIPT_RUNTIME_PROBE_EVENT, () => {
      contentRuntimeProbeReceived = true;
    });
    const isContentRuntimeActive = (): boolean => {
      if (
        document.documentElement !== contentRuntimeRoot
        || contentRuntimeRoot?.isConnected !== true
        || contentRuntimeRoot.getAttribute(CONTENT_SCRIPT_RUNTIME_ATTRIBUTE)
          !== contentRuntimeToken
      ) {
        return false;
      }
      contentRuntimeProbeReceived = false;
      document.dispatchEvent(new Event(CONTENT_SCRIPT_RUNTIME_PROBE_EVENT));
      return contentRuntimeProbeReceived;
    };
    prepareOverlayRuntime(document);
    void preloadNativeIconCatalog();
    const frame = { isTopFrame: window.top === window };
    let signalJourneyShell: ((loadedFrame?: EventTarget | null) => void) | undefined;
    if (frame.isTopFrame && browser.runtime.onConnect) {
      const hostLeases = new Set<() => void>();
      const connect = (port: ReturnType<typeof browser.runtime.connect>) => {
        if (port.name !== JOURNEY_HOST_CHANNEL) return;
        let closed = false;
        let release: (() => void) | undefined;
        port.onDisconnect.addListener(() => { closed = true; if (release) hostLeases.delete(release); });
        void import('./modules/transaction-journey-map/next-frame-channel').then(({ serveJourneyHost }) => {
          if (closed || ctx.isInvalid) return;
          release = serveJourneyHost(port, window);
          if (!closed) hostLeases.add(release);
        }).catch(() => port.disconnect());
      };
      browser.runtime.onConnect.addListener(connect);
      let announcer: Promise<(loadedFrame?: EventTarget | null) => void> | undefined;
      signalJourneyShell = loadedFrame => {
        if (!location.pathname.startsWith('/next/')) return;
        announcer ??= import('./modules/transaction-journey-map/next-frame-channel')
          .then(({ createJourneyShellAnnouncer }) => createJourneyShellAnnouncer(window, () => {
            void browser.runtime.sendMessage(JOURNEY_SHELL_AVAILABLE).catch(() => undefined);
          }));
        void announcer.then(notify => { if (!ctx.isInvalid) notify(loadedFrame); }).catch(() => undefined);
      };
      signalJourneyShell();
      ctx.addEventListener(document, 'load', event => {
        if (event.isTrusted && (event.target as Element | null)?.localName === 'iframe') signalJourneyShell?.(event.target);
      }, { capture: true });
      ctx.onInvalidated(() => {
        browser.runtime.onConnect.removeListener(connect);
        for (const release of hostLeases) release();
      });
    }
    if (!frame.isTopFrame) {
      void browser.runtime.sendMessage({
        type: CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE,
        version: CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION,
      }).catch(() => undefined);
    }
    const sessionDocumentNonce = getSessionBrowserDocumentNonce();
    let temporaryPageBypass = false;
    let pageSuspended = false;
    let runtimeGeneration = 0;
    let bootstrapReady = false;
    let domReady = false;
    let pendingPageResume = false;
    const isRuntimeCurrent = (generation = runtimeGeneration): boolean =>
      !ctx.isInvalid && !pageSuspended && generation === runtimeGeneration;
    let commandCenterToggleEnabled = false;
    let commandCenterShortcutSettingEnabled = true;
    const featureActionResponses = new Map<
      string,
      Promise<FeatureActionResponse>
    >();
    let stopWatchingLocation: (() => void) | undefined;
    let stopUnicodeIconNormalization: (() => void) | undefined;
    let runtimeMessageListener:
      | Parameters<typeof browser.runtime.onMessage.addListener>[0]
      | undefined;
    const healthMessageListener: Parameters<typeof browser.runtime.onMessage.addListener>[0] =
      (message, sender) => {
        if (
          sender?.id !== browser.runtime.id
          || !frame.isTopFrame
          || !isContentScriptHealthRequest(message)
        ) {
          return undefined;
        }
        return buildContentScriptHealthResponse(
          message,
          location.href,
          isContentRuntimeActive(),
        );
      };
    let storageChangedListener:
      | Parameters<typeof browser.storage.onChanged.addListener>[0]
      | undefined;
    const relayedCommandCenterShortcutIds = new Set<string>();
    const commandCenterShortcutRelayListener = (event: MessageEvent): void => {
      if (
        !frame.isTopFrame
        || !isRuntimeCurrent() || !bootstrapReady
        || temporaryPageBypass
        || shouldBypassOnCurrentPath(location.pathname)
        || !commandCenterToggleEnabled
        || !commandCenterShortcutSettingEnabled
        || !isCommandCenterShortcutRelayRequest(event.data)
        || relayedCommandCenterShortcutIds.has(event.data.correlationId)
      ) return;

      const sourceFrame = Array.from(document.querySelectorAll('iframe'))
        .find((candidate) => candidate.contentWindow === event.source);
      if (!sourceFrame || !isCommandCenterShortcutRelayWindowTarget(
        event.data,
        {
          currentTopUrl: location.href,
          eventOrigin: event.origin,
          frameUrl: sourceFrame.src,
          sourceMatchesFrame: sourceFrame.contentWindow === event.source,
        },
      )) return;

      relayedCommandCenterShortcutIds.add(event.data.correlationId);
      ctx.setTimeout(() => {
        relayedCommandCenterShortcutIds.delete(event.data.correlationId);
      }, Math.max(0, event.data.expiresAt - Date.now()));
      void launchFeature('command-palette', location.href, frame).catch((error) => {
        console.error('[content] relayed command center shortcut failed', error);
      });
    };
    ctx.addEventListener(
      window,
      'message',
      commandCenterShortcutRelayListener,
      { capture: true },
    );
    const commandCenterKeydownListener = (event: KeyboardEvent): void => {
      const canRelayFromChild = !frame.isTopFrame
        && isNextEmbeddedClassicChildUrl(location.href, document.referrer);
      handleCommandCenterShortcut(event, {
        blocked:
          !isRuntimeCurrent() || !bootstrapReady ||
          temporaryPageBypass ||
          shouldBypassOnCurrentPath(location.pathname),
        enabled:
          commandCenterToggleEnabled &&
          commandCenterShortcutSettingEnabled &&
          (frame.isTopFrame || canRelayFromChild),
        launch: () => {
          if (frame.isTopFrame) {
            return launchFeature('command-palette', location.href, frame);
          }
          const request = createCommandCenterShortcutRelayRequest(
            location.href,
            document.referrer,
          );
          window.parent.postMessage(
            request,
            new URL(request.expectedTopUrl).origin,
          );
          return Promise.resolve(request);
        },
        onError(error) {
          console.error('[content] command center shortcut failed', error);
        },
      });
    };
    const installCommandCenterShortcut = (): void => {
      if (
        !frame.isTopFrame
        && !isNextEmbeddedClassicChildUrl(location.href, document.referrer)
      ) return;
      ctx.addEventListener(
        window,
        'keydown',
        commandCenterKeydownListener,
        { capture: true },
      );
    };

    ctx.onInvalidated(() => {
      temporaryPageBypass = true;
      pageSuspended = true;
      runtimeGeneration += 1;
      bootstrapReady = false;
      let featureCleanup: Promise<void> | undefined;
      try {
        // Abort feature scopes before tombstoning the overlay runtime. This
        // closes the narrow reload window where a late interaction could try
        // to claim a new overlay from the expiring content-script realm.
        featureCleanup = disposeActiveContentFeaturesForInvalidation();
      } catch {
        // Overlay teardown below remains mandatory even if feature cleanup
        // cannot be started.
      }
      disposeOverlayRuntime(document);
      cleanupEarlyColorTheme();
      if (
        contentRuntimeRoot?.getAttribute(CONTENT_SCRIPT_RUNTIME_ATTRIBUTE)
          === contentRuntimeToken
      ) {
        contentRuntimeRoot.removeAttribute(CONTENT_SCRIPT_RUNTIME_ATTRIBUTE);
      }
      stopWatchingLocation?.();
      stopWatchingLocation = undefined;
      stopUnicodeIconNormalization?.();
      stopUnicodeIconNormalization = undefined;
      if (runtimeMessageListener) {
        try {
          browser.runtime.onMessage.removeListener(runtimeMessageListener);
        } catch {
          // The browser API may already reject calls from the expired realm.
        }
        runtimeMessageListener = undefined;
      }
      try {
        browser.runtime.onMessage.removeListener(healthMessageListener);
      } catch {
        // The browser API may already reject calls from the expired realm.
      }
      if (storageChangedListener) {
        try {
          browser.storage.onChanged.removeListener(storageChangedListener);
        } catch {
          // The browser API may already reject calls from the expired realm.
        }
        storageChangedListener = undefined;
      }
      void featureCleanup?.catch(() => undefined);
    });

    browser.runtime.onMessage.addListener(healthMessageListener);

    const refreshCommandCenterShortcutState = async (generation: number) => {
      const preferences = await getFeaturePreferencesSnapshot(() => isRuntimeCurrent(generation) && isContentRuntimeActive());
      if (!isRuntimeCurrent(generation)) return preferences;
      const { settings, toggles } = preferences;
      commandCenterToggleEnabled = toggles['command-palette'] === true;
      commandCenterShortcutSettingEnabled =
        settings['command-palette']?.keyboardShortcut !== false;
      return preferences;
    };

    if (shouldBypassOnCurrentPath(location.pathname)) {
      return;
    }

    const rejectUnavailableAction = (message: unknown, error: string) => {
      if (isFeatureActionRequest(message)) {
        const response = Promise.resolve<FeatureActionResponse>({ ok: false, error, requestId: message.requestId });
        // A request rejected while cached cannot become a fresh gesture merely
        // because the same URL/DOM returned before its expiry.
        featureActionResponses.set(message.requestId, response);
        ctx.setTimeout(() => {
          if (featureActionResponses.get(message.requestId) === response) featureActionResponses.delete(message.requestId);
        }, Math.max(0, message.expiresAt - Date.now()));
        return response;
      }
      if (isDirectPageActionRequest(message)) return { ok: false, requestId: message.requestId };
      if (isTemporaryPageBypassRequest(message)) return {
        ok: false, error, correlationId: message.correlationId, operation: message.operation,
        frameScope: message.frameScope, schemaVersion: message.schemaVersion, source: message.source,
      };
      if (isDashboardRefreshRequest(message)) return {
        ok: false, error, correlationId: message.correlationId,
        frameScope: message.frameScope, schemaVersion: message.schemaVersion, source: message.source,
      };
      if (isSessionBrowserSourceChallengeRequest(message)) return {
        ok: false, correlationId: message.correlationId, documentNonce: sessionDocumentNonce,
        pageUrl: location.href, schemaVersion: SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
        source: SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
      };
      // Health probes have a separate listener. Unknown messages must not claim
      // its response channel while this runtime is bootstrapping or suspended.
      return undefined;
    };
    runtimeMessageListener = (message, sender) => {
      if (sender?.id !== browser.runtime.id) return undefined;
      if (!isRuntimeCurrent() || !bootstrapReady) {
        return rejectUnavailableAction(message, 'RaccoDeck is suspended on this page.');
      }
      if (isSessionBrowserSourceChallengeRequest(message)) {
        const generation = runtimeGeneration;
        return (async () => {
          const toggles: Record<string, boolean> = await getFeatureToggles().catch(() => ({}));
          const pageUrl = location.href;
          const role = buildFeatureExclusionContext(pageUrl, document).role;
          return {
            correlationId: message.correlationId,
            documentNonce: sessionDocumentNonce,
            ok: frame.isTopFrame &&
              isRuntimeCurrent(generation) &&
              !temporaryPageBypass &&
              toggles['session-browser-studio'] === true &&
              message.documentNonce === sessionDocumentNonce &&
              message.expectedPageUrl === pageUrl &&
              message.expectedRole === role,
            pageUrl,
            ...(role ? { role } : {}),
            schemaVersion: SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
            source: SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
          };
        })();
      }
      if (isTemporaryPageBypassRequest(message)) {
        return executeTemporaryPageBypassRequest(message, {
          disable: async (url) => {
            cleanupEarlyColorTheme();
            return disableActiveContentFeatures(url, frame);
          },
          getCurrentUrl: () => location.href,
          isTopFrame: frame.isTopFrame,
          resume: (url) => handlePageLoad(url, frame),
          setBypassEnabled(enabled) {
            temporaryPageBypass = enabled;
          },
        });
      }

      if (temporaryPageBypass) {
        return rejectUnavailableAction(message, 'RaccoDeck is paused on this page until reload.');
      }

      if (isDashboardRefreshRequest(message)) {
        return executeDashboardRefreshRequest(message, {
          getCurrentUrl: () => location.href,
          isTopFrame: frame.isTopFrame,
          root: document,
        });
      }

      if (isDirectPageActionRequest(message)) {
        if (!frame.isTopFrame || message.expectedUrl !== location.href) return { ok: false, requestId: message.requestId };
        const text = message.action === 'copy-menu-path' ? extractMenuPath(document) : getRecordIdFromUrl(location.href);
        if (!text) return { ok: false, requestId: message.requestId };
        return writeClipboardText(text, document).then(() => ({ ok: true, requestId: message.requestId }), () => ({ ok: false, requestId: message.requestId }));
      }

      if (!isFeatureActionRequest(message)) return undefined;
      if (message.expiresAt <= Date.now()) {
        return {
          ok: false,
          error: 'The feature launch request expired before execution.',
          requestId: message.requestId,
        };
      }
      if (message.expectedUrl !== location.href) {
        return {
          ok: false,
          error: 'The captured NetSuite page changed before the feature could launch.',
          requestId: message.requestId,
        };
      }

      const existingResponse = featureActionResponses.get(message.requestId);
      if (existingResponse) return existingResponse;

      const response = launchFeature(message.featureId, location.href, frame, {
        activateIfDisabled: message.activateIfDisabled,
        expiresAt: message.expiresAt,
        confirmActivation: (consentMessage) =>
          typeof window.confirm === 'function' && window.confirm(consentMessage),
      })
        .then((result): FeatureActionResponse => ({
          ...result,
          requestId: message.requestId,
        }))
        .catch((error): FeatureActionResponse => ({
          ok: false,
          error: error instanceof Error ? error.message : 'Feature action failed.',
          requestId: message.requestId,
        }));
      featureActionResponses.set(message.requestId, response);
      ctx.setTimeout(() => {
        if (featureActionResponses.get(message.requestId) === response) {
          featureActionResponses.delete(message.requestId);
        }
      }, Math.max(0, message.expiresAt - Date.now()));
      return response;
    };
    browser.runtime.onMessage.addListener(runtimeMessageListener);

    const run = (url = location.href) => {
        if (!isRuntimeCurrent() || !bootstrapReady || temporaryPageBypass) return;
        prepareOverlayRuntime(document);
        void discoverAndCacheNativeIcons(document, location);
        if (shouldBypassOnCurrentPath(location.pathname)) {
          cleanupEarlyColorTheme();
          disableActiveContentFeatures(url, frame).catch((error) => {
            console.error('[content] bypass cleanup failed', error);
          });
          return;
        }

        signalJourneyShell?.();
        const generation = runtimeGeneration;
        handlePageLoad(url, frame).catch((error) => {
          if (isRuntimeCurrent(generation) && isContentRuntimeActive() && url === location.href) {
            console.error('[content] page load orchestration failed', error);
          }
        });
    };
    const startPage = (reconcile = true): void => {
      if (!domReady || !bootstrapReady || !isRuntimeCurrent()) return;
      if (!stopUnicodeIconNormalization && !temporaryPageBypass) {
        stopUnicodeIconNormalization = observeRaccoDeckUnicodeIcons(document);
      }
      if (!stopWatchingLocation) {
        installCommandCenterShortcut();
        stopWatchingLocation = watchLocationChanges((url, details) => {
          if (!isRuntimeCurrent() || !bootstrapReady) return;
          if (details.documentChanged) installCommandCenterShortcut();
          run(url);
        });
      }
      if (pendingPageResume) {
        pendingPageResume = false;
        prepareOverlayRuntime(document);
        void resumeContentFeaturesAfterPageShow(location.href, frame, {
          reconcile: !temporaryPageBypass && !shouldBypassOnCurrentPath(location.pathname),
        }).catch((error) => console.error('[content] page resume orchestration failed', error));
      } else if (reconcile) {
        run();
      }
    };
    const bootstrapPage = async (generation: number, reconcile = true): Promise<void> => {
      try {
        if (!temporaryPageBypass) {
          const preferences = await refreshCommandCenterShortcutState(generation);
          if (!isRuntimeCurrent(generation) || !isContentRuntimeActive()) return;
          await applyEarlyColorThemeFromStorage(() => isRuntimeCurrent(generation) && isContentRuntimeActive() && !temporaryPageBypass, preferences);
          if (!isRuntimeCurrent(generation) || !isContentRuntimeActive()) return;
        }
        if (!isRuntimeCurrent(generation)) return;
        bootstrapReady = true;
        startPage(reconcile);
      } catch (error) {
        if (!isRuntimeCurrent(generation) || !isContentRuntimeActive()) return;
        bootstrapReady = false;
        commandCenterToggleEnabled = false;
        cleanupEarlyColorTheme();
        // Retirement starts synchronously before its queued cleanup reads.
        void disableActiveContentFeatures(location.href, frame).catch(() => undefined);
        console.error('[content] preferences unavailable', error);
      }
    };
    ctx.addEventListener(window, 'pagehide', () => {
      if (ctx.isInvalid || pageSuspended) return;
      pageSuspended = true;
      runtimeGeneration += 1;
      bootstrapReady = false;
      commandCenterToggleEnabled = false;
      // Shared authorization must retire before any ancillary cleanup or await.
      suspendContentFeaturesForPageHide();
      const stopLocation = stopWatchingLocation;
      stopWatchingLocation = undefined;
      const stopIcons = stopUnicodeIconNormalization;
      stopUnicodeIconNormalization = undefined;
      try { stopLocation?.(); } catch { /* Remaining teardown is independent. */ }
      try { stopIcons?.(); } catch { /* Feature authorization is already revoked. */ }
    });
    ctx.addEventListener(window, 'pageshow', (event: PageTransitionEvent) => {
      if (!event.persisted || !pageSuspended || ctx.isInvalid || !isContentRuntimeActive()) return;
      pageSuspended = false;
      pendingPageResume = true;
      const generation = ++runtimeGeneration;
      void bootstrapPage(generation).catch((error) => console.error('[content] page resume bootstrap failed', error));
    });
    scheduleAfterDomReady(ctx, () => {
      domReady = true;
      startPage();
    });
      storageChangedListener = (changes, area) => {
        if (area !== 'local') return;
        if (!ctx.isInvalid && !pageSuspended && !bootstrapReady
          && (changes.featureToggles || changes.featureSettings || changes[COLOR_THEME_LIBRARY_STORAGE_KEY])) {
          const generation = ++runtimeGeneration;
          void bootstrapPage(generation).catch((error) => console.error('[content] preference bootstrap failed', error));
          return;
        }

        if (!isRuntimeCurrent() || !bootstrapReady || temporaryPageBypass || shouldBypassOnCurrentPath(location.pathname)) {
          return;
        }
        if (changes.featureToggles || changes.featureSettings || changes[COLOR_THEME_LIBRARY_STORAGE_KEY]) {
          const generation = ++runtimeGeneration;
          bootstrapReady = false;
          commandCenterToggleEnabled = false;
          const changedFeatureIds = [
            ...(
              collectChangedFeatureIds(
                (changes.featureToggles as { oldValue?: unknown } | undefined)?.oldValue,
                (changes.featureToggles as { newValue?: unknown } | undefined)?.newValue,
              ) ?? []
            ),
            ...(
              collectChangedFeatureIds(
                (changes.featureSettings as { oldValue?: unknown } | undefined)?.oldValue,
                (changes.featureSettings as { newValue?: unknown } | undefined)?.newValue,
              ) ?? []
            ),
          ];
          if (changes.featureToggles || changes.featureSettings) handleFeatureTogglesChanged(location.href, frame, changedFeatureIds).catch((error) => {
            console.error('[content] toggles orchestration failed', error);
          });
          void bootstrapPage(generation, false);
        }
      };
      browser.storage.onChanged.addListener(storageChangedListener);
    await bootstrapPage(runtimeGeneration);
}
