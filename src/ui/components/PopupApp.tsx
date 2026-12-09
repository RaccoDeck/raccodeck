import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import './PopupApp.css';
import { ExternalLink, PanelsTopLeft, RefreshCw, Settings, ShieldCheck, X } from '../icons';
import { getBrowserSupport, hasSidePanelCloseApi, hasSidePanelOpenApi, isFeatureSupported } from '../../core/browser/capabilities';
import { closeSidePanelForTab, isNetSuiteLoggedInUrl, openSidePanelForTab } from '../../core/browser/side-panel';
import { featureRegistry } from '../../core/feature-registry';
import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { setFeatureEnabledFromUserGesture } from '../../core/feature-activation-service';
import { runFeatureActionInTarget } from '../../core/messaging/feature-actions';
import { setTemporaryPageBypassInActiveTab } from '../../core/messaging/page-bypass';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { matchesWebExtensionMatchPattern } from '../../core/netsuite/hosts';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import {
  getFeaturePreferencesSnapshot,
  isFeatureEnabled,
  setFeatureSetting,
  subscribeToFeatureStorage,
} from '../../core/storage/feature-toggles';
import {
  hasTabGroupingRepairChanges,
  TAB_GROUPING_REPAIR_MESSAGE,
  TAB_GROUPING_REPAIR_SOURCE,
  type TabGroupingRepairPreview,
  type TabGroupingRepairResponse,
} from '../../modules/tab-grouping/repair-contract';
import { readTabGroupingRepairContext, requestTabGroupingRepair, tabGroupingRepairFailureMessageKey, type TabGroupingRepairContext } from '../../modules/tab-grouping/repair-client';
import { FeatureIcon } from '../feature-icons';
import { featureGroupLabel, featureRiskLabel, knownContextValue } from '../feature-labels';
import { t, translate, translatePlural, type MessageKey, type MessageParameters, type PluralMessageKeys } from '../i18n';
import { useLocale } from '../locale-react';
import { RedwoodButton, RedwoodStatus } from './RedwoodPrimitives';
import { Theme3WaySwitch } from './Theme3WaySwitch';

type PopupStatus = string
  | { key: MessageKey; params?: MessageParameters; featureId?: string; labelKey?: MessageKey }
  | { keys: PluralMessageKeys; count: number };

const POPUP_ERROR_STATUS_KEYS = new Set<MessageKey>([
  'shellPopupRefreshFailed',
  'shellPopupUpdateFailed',
  'shellPopupActionFailed',
  'shellPopupCommandFailed',
  'shellPopupGenericActionFailed',
  'shellPopupGuideFailed',
  'shellPopupOptionsFailed',
  'shellPopupSidePanelFailed',
  'shellPopupPauseFailed',
  'shellPopupRecordViewFailed',
  'shellPopupRecordEditFailed',
  'shellPopupRecordCopyFailed',
  'shellPopupRecordInspectorFailed',
  'shellPopupRecordEditorFailed',
  'sidePanelCloseFailed',
]);

function popupStatusIsError(status: PopupStatus): boolean {
  if (typeof status === 'string') return /failed|unable|error/i.test(status);
  return 'key' in status && POPUP_ERROR_STATUS_KEYS.has(status.key);
}

function popupStatusText(status: PopupStatus): string {
  if (typeof status === 'string') return status;
  if ('keys' in status) return translatePlural(status.keys, status.count);
  const feature = status.featureId ? featureRegistry.find((candidate) => candidate.id === status.featureId) : undefined;
  return translate(status.key, { params: {
    ...status.params,
    ...(status.labelKey ? { label: t(status.labelKey) } : {}),
    ...(feature ? { label: t(feature.nameKey, feature.id) } : {}),
  } });
}

interface ActiveTabState {
  id?: number;
  title: string;
  url: string;
  windowId?: number;
}

interface PopupAppProps {
  surface?: 'popup' | 'sidepanel';
}

const POPUP_LOADING_ROW_COUNT = 5;
const POPUP_MODULE_ROW_LIMIT = 5;
const SIDE_PANEL_MODULE_ROW_LIMIT = 40;
const RECORD_EDITOR_FEATURE_ID = 'record-editor-power-mode';
const RECORD_INSPECTOR_FEATURE_ID = 'record-inspector';

function featureMatchesUrl(feature: { matchPatterns?: readonly string[] }, url: string): boolean {
  if (!feature.matchPatterns?.length) return true;
  return feature.matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(pattern, url));
}

function makeRecordUrl(url: string, updates: Record<string, string | undefined>): string {
  const target = new URL(url);
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) {
      target.searchParams.delete(key);
    } else {
      target.searchParams.set(key, value);
    }
  }
  return target.toString();
}

export function PopupApp({ surface = 'popup' }: PopupAppProps = {}) {
  useLocale();
  const isSidePanel = surface === 'sidepanel';
  const [toggles, setToggles] = useState<Record<string, boolean>>({});
  const [preferencePhase, setPreferencePhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [preferenceVerified, setPreferenceVerified] = useState(false);
  const preferencesReadyRef = useRef(false);
  const [targetReady, setTargetReady] = useState(false);
  const targetReadyRef = useRef(false);
  const [activeTab, setActiveTab] = useState<ActiveTabState>({ title: '', url: '' });
  const [isHydrated, setIsHydrated] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [status, setStatus] = useState<PopupStatus>('');
  const [detachNonNetSuiteTabs, setDetachNonNetSuiteTabs] = useState(false);
  const [repairPreview, setRepairPreview] = useState<TabGroupingRepairPreview | null>(null);
  const [repairPanelOpen, setRepairPanelOpen] = useState(false);
  const [repairBusy, setRepairBusy] = useState<'scan' | 'repair' | 'setting' | ''>('');
  const [repairResult, setRepairResult] = useState<TabGroupingRepairResponse | null>(null);
  const [repairErrorKey, setRepairErrorKey] = useState<ReturnType<typeof tabGroupingRepairFailureMessageKey>>(null);
  const [repairPhase, setRepairPhase] = useState<'idle' | 'stale' | 'disabled' | 'error' | 'uncertain' | 'policy-updated' | 'policy-error' | 'context-error'>('idle');
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const repairBusyRef = useRef(false);
  const repairGenerationRef = useRef(0);
  const repairRequestAbortRef = useRef<AbortController | null>(null);
  const repairVerifiedContextRef = useRef<TabGroupingRepairContext | null>(null);
  const repairContextReadVersionRef = useRef(0);
  const repairContextReadyRef = useRef(false);
  const [repairContextReady, setRepairContextReady] = useState(false);
  const [tabGroupingSupported, setTabGroupingSupported] = useState<boolean | null>(null);
  const [pageBrowserSupport, setPageBrowserSupport] = useState<Awaited<ReturnType<typeof getBrowserSupport>> | null>(null);
  const repairBrowserSupportedRef = useRef(false);
  repairBrowserSupportedRef.current = tabGroupingSupported === true;
  const tabGroupingEnabled = toggles['tab-grouping'] === true;
  const repairContextKey = `${tabGroupingSupported}:${tabGroupingEnabled}:${detachNonNetSuiteTabs}`;
  const repairContextRef = useRef(repairContextKey);
  repairContextRef.current = repairContextKey;
  const previousRepairContextRef = useRef(repairContextKey);
  const [busyAction, setBusyAction] = useState<'bypass' | 'command' | 'guide' | 'options' | 'sidepanel' | 'sidepanel-close' | ''>('');
  const [busyFeatureId, setBusyFeatureId] = useState('');
  const mountedRef = useRef(true);
  const hydrationVersionRef = useRef(0);
  const toggleReadVersionRef = useRef(0);

  useEffect(() => {
    let active = true;
    const definition = featureRegistry.find((feature) => feature.id === 'tab-grouping');
    void getBrowserSupport().then((support) => {
      if (!active) return;
      setPageBrowserSupport(support);
      setTabGroupingSupported(Boolean(definition && Object.values(support).some(Boolean)
        && isFeatureSupported(definition.browserSupport, support)));
    }).catch(() => {
      if (active) setTabGroupingSupported(false);
    });
    return () => { active = false; repairBrowserSupportedRef.current = false; };
  }, []);

  useEffect(() => {
    if (previousRepairContextRef.current === repairContextKey) return;
    previousRepairContextRef.current = repairContextKey;
    repairGenerationRef.current += 1;
    setRepairPreview(null);
    setRepairResult(null);
    setRepairPhase(!repairContextReadyRef.current ? 'context-error' : tabGroupingEnabled ? 'stale' : 'disabled');
  }, [repairContextKey, tabGroupingEnabled]);

  const hydratePopupContext = useCallback(async (): Promise<{ error?: string; ok: boolean; stale?: boolean }> => {
    const hydrationVersion = ++hydrationVersionRef.current;
    const toggleReadVersion = ++toggleReadVersionRef.current;
    const contextReadVersion = ++repairContextReadVersionRef.current;
    repairGenerationRef.current += 1;
    repairContextReadyRef.current = false;
    repairVerifiedContextRef.current = null;
    setRepairContextReady(false);
    setRepairPreview(null);
    setRepairResult(null);
    setIsRefreshing(true);
    preferencesReadyRef.current = false;
    setPreferencePhase('loading');
    targetReadyRef.current = false;
    setTargetReady(false);
    const [toggleResult, tabResult, repairContextResult] = await Promise.allSettled([
      getFeaturePreferencesSnapshot(),
      browser.tabs.query({ active: true, currentWindow: true }),
      readTabGroupingRepairContext(),
    ]);

    if (!mountedRef.current || hydrationVersion !== hydrationVersionRef.current) {
      return { ok: false, stale: true };
    }

    const tab = tabResult.status === 'fulfilled' ? tabResult.value[0] : undefined;
    const error =
      tabResult.status === 'rejected'
        ? t('catalogueTargetUnknown', 'Active tab unavailable')
        : undefined;

    if (toggleReadVersion === toggleReadVersionRef.current) {
      preferencesReadyRef.current = toggleResult.status === 'fulfilled';
      setPreferencePhase(toggleResult.status === 'fulfilled' ? 'ready' : 'error');
      if (toggleResult.status === 'fulfilled') {
        setToggles(toggleResult.value.toggles);
        setPreferenceVerified(true);
      }
    }
    if (contextReadVersion === repairContextReadVersionRef.current) {
      const ready = repairContextResult.status === 'fulfilled';
      repairContextReadyRef.current = ready;
      setRepairContextReady(ready);
      if (repairContextResult.status === 'fulfilled') {
        repairVerifiedContextRef.current = repairContextResult.value;
        setDetachNonNetSuiteTabs(repairContextResult.value.detach);
        setToggles((current) => ({ ...current, 'tab-grouping': repairContextResult.value.enabled }));
      }
      if (!ready) setRepairPhase('context-error');
    }
    targetReadyRef.current = typeof tab?.id === 'number' && typeof tab?.url === 'string';
    setTargetReady(targetReadyRef.current);
    if (tab) setActiveTab({ id: tab.id, title: tab.title ?? '', url: tab.url ?? '', windowId: tab.windowId });
    setIsHydrated(true);
    setIsRefreshing(false);

    return { error, ok: !error };
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      hydrationVersionRef.current += 1;
      repairGenerationRef.current += 1;
      repairContextReadVersionRef.current += 1;
      repairRequestAbortRef.current?.abort();
      preferencesReadyRef.current = false;
      targetReadyRef.current = false;
    };
  }, [hydratePopupContext]);

  useEffect(() => {
    const unsubscribe = subscribeToFeatureStorage(({ settingsChanged, togglesChanged }) => {
      if (!settingsChanged && !togglesChanged) return;
      // Revoke preview authority before any await or render. Read both settings
      // and activation together; an older read must never reinstate either.
      const readVersion = ++repairContextReadVersionRef.current;
      const toggleReadVersion = ++toggleReadVersionRef.current;
      preferencesReadyRef.current = false;
      setPreferencePhase('loading');
      repairGenerationRef.current += 1;
      repairContextReadyRef.current = false;
      repairVerifiedContextRef.current = null;
      setRepairContextReady(false);
      setRepairPreview(null);
      setRepairResult(null);
      setRepairPhase('stale');
      void Promise.allSettled([readTabGroupingRepairContext(), getFeaturePreferencesSnapshot()])
        .then(([contextResult, snapshotResult]) => {
          if (!mountedRef.current || readVersion !== repairContextReadVersionRef.current) return;
          if (toggleReadVersion === toggleReadVersionRef.current) {
            preferencesReadyRef.current = snapshotResult.status === 'fulfilled';
            setPreferencePhase(snapshotResult.status === 'fulfilled' ? 'ready' : 'error');
            if (snapshotResult.status === 'fulfilled') {
              setToggles(snapshotResult.value.toggles);
              setPreferenceVerified(true);
            }
          }
          if (contextResult.status !== 'fulfilled') { setRepairPhase('context-error'); return; }
          const verifiedContext = contextResult.value;
          repairVerifiedContextRef.current = verifiedContext;
          setDetachNonNetSuiteTabs(verifiedContext.detach);
          repairContextReadyRef.current = true;
          setRepairContextReady(true);
        })
        .catch(() => {
          if (mountedRef.current && readVersion === repairContextReadVersionRef.current) {
            setRepairPhase('context-error');
            setPreferencePhase('error');
          }
        });
    });
    // Subscribe before starting the first read so a concurrent change revokes it.
    void hydratePopupContext();

    return () => {
      toggleReadVersionRef.current += 1;
      repairContextReadVersionRef.current += 1;
      repairContextReadyRef.current = false;
      unsubscribe();
    };
  }, [hydratePopupContext]);

  useEffect(() => {
    if (!isSidePanel) {
      return undefined;
    }

    const refreshFromBrowserEvent = () => {
      void hydratePopupContext();
    };
    const tabsApi = browser.tabs as unknown as {
      onActivated?: {
        addListener: (callback: () => void) => void;
        removeListener: (callback: () => void) => void;
      };
      onUpdated?: {
        addListener: (callback: (tabId: number, changeInfo: { status?: string; title?: string; url?: string }) => void) => void;
        removeListener: (callback: (tabId: number, changeInfo: { status?: string; title?: string; url?: string }) => void) => void;
      };
    };
    const handleTabUpdated = (_tabId: number, changeInfo: { status?: string; title?: string; url?: string }) => {
      if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.url) {
        refreshFromBrowserEvent();
      }
    };

    tabsApi.onActivated?.addListener(refreshFromBrowserEvent);
    tabsApi.onUpdated?.addListener(handleTabUpdated);

    return () => {
      tabsApi.onActivated?.removeListener(refreshFromBrowserEvent);
      tabsApi.onUpdated?.removeListener(handleTabUpdated);
    };
  }, [hydratePopupContext, isSidePanel]);

  const context = useMemo(() => getNetSuiteUrlContext(activeTab.url || 'about:blank', document), [activeTab.url]);
  const recordContext = useMemo(
    () => getNetSuiteRecordActionContext(activeTab.url || 'about:blank', document),
    [activeTab.url],
  );
  const enabledPageFeatures = useMemo(
    () =>
      featureRegistry.filter(
        (feature) =>
          isFeatureEnabled(feature, toggles) &&
          feature.runtime !== 'background' &&
          featureMatchesUrl(feature, activeTab.url || ''),
      ),
    [activeTab.url, toggles],
  );
  const applicablePageFeatures = useMemo(
    () =>
      featureRegistry
        .filter((feature) => feature.runtime !== 'background' && featureMatchesUrl(feature, activeTab.url || ''))
        .sort((a, b) => {
          const enabledDelta = Number(isFeatureEnabled(b, toggles)) - Number(isFeatureEnabled(a, toggles));
          if (enabledDelta) return enabledDelta;
          const recommendedDelta = Number(b.recommended) - Number(a.recommended);
          if (recommendedDelta) return recommendedDelta;
          return t(a.nameKey, a.id).localeCompare(t(b.nameKey, b.id));
        }),
    [activeTab.url, toggles],
  );
  const launchableCount = featureRegistry.filter((feature) => feature.surface === 'launcher').length;
  const moduleRowLimit = isSidePanel ? SIDE_PANEL_MODULE_ROW_LIMIT : POPUP_MODULE_ROW_LIMIT;
  const pageFeatureRows = isSidePanel ? applicablePageFeatures : enabledPageFeatures;
  const visiblePageFeatures = pageFeatureRows.slice(0, moduleRowLimit);
  const hiddenPageFeatureCount = Math.max(0, pageFeatureRows.length - visiblePageFeatures.length);
  const moduleCountLabel = isSidePanel
    ? `${enabledPageFeatures.length}/${applicablePageFeatures.length}`
    : String(enabledPageFeatures.length);
  const hasRecordAdminContext = Boolean(
    isSidePanel &&
    targetReady &&
    context.isNetSuite &&
    recordContext.recordId &&
    recordContext.recordFamily !== 'unknown',
  );
  const recordAdminUrls = useMemo(() => {
    if (!hasRecordAdminContext) {
      return undefined;
    }
    return {
      copy: makeRecordUrl(recordContext.url, { cp: 'T', e: 'T' }),
      edit: makeRecordUrl(recordContext.url, { e: 'T' }),
      view: makeRecordUrl(recordContext.url, { cp: undefined, e: undefined }),
    };
  }, [hasRecordAdminContext, recordContext.url]);

  const refreshContext = async () => {
    setStatus({ key: 'shellPopupRefreshing' });
    const result = await hydratePopupContext();
    if (result.stale) return;
    setStatus(result.ok ? { key: 'shellPopupRefreshed' } : result.error ?? { key: 'shellPopupRefreshFailed' });
  };

  const togglePageFeature = async (featureId: string, nextEnabled: boolean) => {
    if (!preferencesReadyRef.current || !targetReadyRef.current) return;
    const version = toggleReadVersionRef.current;
    const feature = featureRegistry.find((candidate) => candidate.id === featureId);
    const label = feature ? t(feature.nameKey, feature.id) : featureId;
    setBusyFeatureId(featureId);
    setStatus({ key: nextEnabled ? 'shellPopupEnabling' : 'shellPopupDisabling', featureId, params: { label } });
    try {
      const result = await setFeatureEnabledFromUserGesture(featureId, nextEnabled, toggles, {
        confirmActivation: (message) => window.confirm(message),
        beforeCommit: () => { if (!preferencesReadyRef.current || !targetReadyRef.current || version !== toggleReadVersionRef.current) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.')); },
      });
      if (result.status === 'cancelled') {
        setStatus({ key: 'shellPopupUnchanged', featureId, params: { label } });
        return;
      }
      if (version === toggleReadVersionRef.current && preferencesReadyRef.current) setToggles(result.toggles);
      setStatus({ key: nextEnabled ? 'shellPopupSavedEnabled' : 'shellPopupSavedDisabled', featureId, params: { label } });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : { key: 'shellPopupUpdateFailed', featureId, params: { label } });
    } finally {
      setBusyFeatureId('');
    }
  };

  const openRecordUrl = async (url: string, labelKey: MessageKey) => {
    setStatus({ key: 'shellPopupOpening', labelKey });
    await browser.tabs.create({ url });
    setStatus({ key: 'shellPopupOpened', labelKey });
  };

  const openRecordWorkbenchFeature = async (featureId: string, label: string) => {
    if (!preferencesReadyRef.current || !targetReadyRef.current) return;
    const target = { tabId: activeTab.id ?? -1, url: activeTab.url };
    setBusyFeatureId(featureId);
    setStatus({ key: 'shellPopupOpening', featureId, params: { label } });
    try {
      const response = await runFeatureActionInTarget(target, featureId, {
        activateIfDisabled: true,
        source: isSidePanel ? 'sidepanel' : 'popup',
      });
      setStatus(response.ok ? { key: 'shellPopupOpenedOnTab', featureId, params: { label } } : response.error ?? { key: 'shellPopupActionFailed', featureId, params: { label } });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : { key: 'shellPopupActionFailed', featureId, params: { label } });
    } finally {
      setBusyFeatureId('');
    }
  };

  const openCommandCenter = async () => {
    if (!preferencesReadyRef.current || !targetReadyRef.current) return;
    const target = { tabId: activeTab.id ?? -1, url: activeTab.url };
    setBusyAction('command');
    setStatus({ key: 'popupOpeningCommandCenter' });
    try {
      const response = await runFeatureActionInTarget(target, 'command-palette', {
        activateIfDisabled: true,
        source: isSidePanel ? 'sidepanel' : 'popup',
      });
      setStatus(response.ok ? { key: 'featureActionOpened' } : (response.error ?? { key: 'shellPopupGenericActionFailed' }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : { key: 'shellPopupCommandFailed' });
    } finally {
      setBusyAction('');
    }
  };

  const openOptionsSection = async (section: 'overview' | 'guide' | 'modules' = 'overview') => {
    setBusyAction(section === 'guide' ? 'guide' : 'options');
    setStatus({ key: section === 'guide' ? 'shellPopupOpeningGuide' : 'shellPopupOpeningOptions' });
    try {
      await browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${section}`) });
      setStatus({ key: section === 'guide' ? 'shellPopupOpenedGuide' : 'shellPopupOpenedOptions' });
    } finally {
      setBusyAction('');
    }
  };

  const openPersistentSidePanel = async () => {
    setBusyAction('sidepanel');
    setStatus({ key: 'popupOpeningSidePanel' });
    try {
      await openSidePanelForTab(activeTab);
      setStatus({ key: 'shellPopupSidePanelOpened' });
      if (!isSidePanel) window.close();
    } finally {
      setBusyAction('');
    }
  };

  const closePersistentSidePanel = async () => {
    setBusyAction('sidepanel-close');
    setStatus({ key: 'sidePanelClosing' });
    try {
      const didClose = await closeSidePanelForTab(activeTab);
      setStatus(
        didClose
          ? { key: 'sidePanelClosed' }
          : { key: 'sidePanelCloseUnavailable' },
      );
    } finally {
      setBusyAction('');
    }
  };

  const pauseRaccoDeckOnPage = async () => {
    setBusyAction('bypass');
    setStatus({ key: 'shellPopupPausing' });
    try {
      const response = await setTemporaryPageBypassInActiveTab(true);
      const count = response.ok ? response.disabledCount : 0;
      setStatus(
        response.ok
          ? { keys: { zero: 'shellPopupPausedOther', one: 'shellPopupPausedOne', other: 'shellPopupPausedOther' }, count }
          : response.error ?? { key: 'shellPopupPauseFailed' },
      );
    } finally {
      setBusyAction('');
    }
  };

  const runTabGroupRepair = async (action: 'scan' | 'repair') => {
    if (!repairBrowserSupportedRef.current || repairBusyRef.current || !repairContextReadyRef.current || !tabGroupingEnabled
      || !repairVerifiedContextRef.current?.enabled || repairVerifiedContextRef.current.detach !== detachNonNetSuiteTabs
      || (action === 'repair' && (recoveryBlocked || !hasTabGroupingRepairChanges(repairPreview)))) return;
    repairBusyRef.current = true;
    const controller = new AbortController();
    repairRequestAbortRef.current = controller;
    const generation = ++repairGenerationRef.current;
    const isCurrent = () => mountedRef.current && generation === repairGenerationRef.current && repairContextRef.current === repairContextKey;
    setRepairBusy(action);
    setRepairErrorKey(null);
    setRepairPanelOpen(true);
    setRepairResult(null);
    setRepairPreview(null);
    setStatus('');
    try {
      const correlationId = `nsp_tab_repair_${crypto.randomUUID().replace(/-/g, '')}`;
      const response = await requestTabGroupingRepair({
        action, correlationId, detachNonNetSuiteTabs,
        ...(action === 'repair' && repairPreview ? { expectedDigest: repairPreview.digest } : {}),
        source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
      }, { signal: controller.signal });
      if (!isCurrent()) return;
      setRepairResult(response);
      setRepairErrorKey(response.ok ? null : 'tabRepairEngineRejected');
      setRecoveryBlocked(response.recoveryBlocked);
      setRepairPreview(response.ok ? response.preview : null);
      setRepairPhase('idle');
    } catch (error) {
      if (!isCurrent()) return;
      setRepairErrorKey(tabGroupingRepairFailureMessageKey(error));
      setRepairPreview(null);
      setRepairPhase(action === 'repair' ? 'uncertain' : 'error');
      if (action === 'repair') setRecoveryBlocked(true);
    } finally {
      if (repairRequestAbortRef.current === controller) repairRequestAbortRef.current = null;
      repairBusyRef.current = false;
      if (mountedRef.current) setRepairBusy('');
    }
  };

  const updateExternalTabPolicy = async () => {
    if (!repairBrowserSupportedRef.current || repairBusyRef.current || !repairContextReadyRef.current || !tabGroupingEnabled
      || !repairVerifiedContextRef.current?.enabled || repairVerifiedContextRef.current.detach !== detachNonNetSuiteTabs) return;
    repairBusyRef.current = true;
    const generation = ++repairGenerationRef.current;
    const isCurrent = () => mountedRef.current && generation === repairGenerationRef.current && repairContextRef.current === repairContextKey;
    const nextValue = !detachNonNetSuiteTabs;
    setRepairBusy('setting');
    setRepairPreview(null);
    setRepairResult(null);
    setStatus('');
    try {
      await setFeatureSetting('tab-grouping', 'detachNonNetSuiteTabs', nextValue);
      if (!isCurrent()) return;
      setDetachNonNetSuiteTabs(nextValue);
      setRepairPhase('policy-updated');
    } catch {
      if (isCurrent()) setRepairPhase('policy-error');
    } finally {
      repairBusyRef.current = false;
      if (mountedRef.current) setRepairBusy('');
    }
  };
  const repairOutcomeKeys = {
    complete: 'tabRepairComplete', partial: 'tabRepairPartial', uncertain: 'tabRepairUncertain', refused: 'tabRepairRefused',
  } as const;
  const repairPhaseKeys = {
    idle: 'tabRepairInitial', stale: 'tabRepairStale', disabled: 'tabRepairDisabled', error: 'tabRepairError',
    uncertain: 'tabRepairUncertain', 'policy-updated': 'tabRepairPolicyUpdated', 'policy-error': 'tabRepairPolicyError',
    'context-error': 'tabRepairContextUnavailable',
  } as const;
  const repairBrowserReason = tabGroupingSupported === true ? null
    : translate(tabGroupingSupported === null ? 'tabRepairBrowserPending' : 'tabRepairUnsupported');
  const repairStatusBase = repairBrowserReason ?? (repairBusy
    ? translate(repairBusy === 'scan' ? 'tabRepairScanning' : repairBusy === 'repair' ? 'tabRepairRepairing' : 'tabRepairPolicyUpdating')
    : repairResult?.action === 'repair'
      ? `${translate(repairOutcomeKeys[repairResult.outcome])} ${translate('tabRepairConfirmed', { params: {
        tabs: repairResult.confirmed.repairedTabs, normalized: repairResult.confirmed.normalizedGroups, outdated: repairResult.confirmed.outdatedGroups,
      } })}`
      : repairResult?.ok ? translate('tabRepairScanSummary', { params: { groups: repairResult.preview.candidateGroups, tabs: repairResult.preview.scannedTabs } })
        : translate(repairResult ? 'tabRepairError' : repairPhaseKeys[repairPhase]));
  const repairStatus = `${repairStatusBase}${!repairBrowserReason && !repairBusy && repairErrorKey && (repairResult && !repairResult.ok || repairPhase === 'error' || repairPhase === 'uncertain') ? ` ${translate(repairErrorKey)}` : ''}`;
  const repairStatusIsError = !repairBrowserReason && !repairBusy && ((repairResult && !repairResult.ok)
    || repairPhase === 'error' || repairPhase === 'uncertain' || repairPhase === 'policy-error' || repairPhase === 'context-error');

  const isBypassBusy = busyAction === 'bypass';
  const isCommandBusy = busyAction === 'command';
  const isGuideBusy = busyAction === 'guide';
  const isOptionsBusy = busyAction === 'options';
  const isSidePanelBusy = busyAction === 'sidepanel';
  const isSidePanelCloseBusy = busyAction === 'sidepanel-close';
  const isRefreshBusy = isRefreshing && isHydrated;
  const statusRole = popupStatusIsError(status) ? 'alert' : 'status';
  const statusClassName = statusRole === 'alert' ? 'nsp-status is-error' : 'nsp-status';
  const contextTone = !targetReady ? 'is-loading' : context.isNetSuite ? 'is-netsuite' : 'is-other';
  const contextLabel = !targetReady
    ? isRefreshing ? translate('popupContextChecking') : t('catalogueTargetUnknown', 'Active tab unavailable')
    : context.isNetSuite
      ? translate('popupContextNetSuite')
      : translate('popupContextNotNetSuite');
  const canUseSidePanel = targetReady && typeof activeTab.id === 'number' && isNetSuiteLoggedInUrl(activeTab.url);
  const canCloseSidePanel = isSidePanel && hasSidePanelCloseApi();
  const isSidePanelLocked = isSidePanel && isHydrated && !canUseSidePanel;
  const repairHasChanges = hasTabGroupingRepairChanges(repairPreview);
  const repairLauncherLabel = repairBrowserReason ?? (!repairContextReady ? translate('tabRepairContextUnavailable')
    : tabGroupingEnabled ? translate(repairPanelOpen ? 'tabRepairClose' : 'tabRepairInspect') : translate('tabRepairDisabled'));

  return (
    <main className={isSidePanel ? 'nsp-popup nsp-popup-sidepanel nsp-rds-scope' : 'nsp-popup nsp-rds-scope'}>
      <style data-nsp-style="redwood-primitives">{redwoodPrimitiveCss}</style>
      {preferencePhase !== 'ready' ? <div className="nsp-preferences-state" data-testid="preferences-state" role="status" aria-live="polite">
        {preferencePhase === 'loading' ? t('cataloguePreferencesLoading', 'Loading preferences…') : preferenceVerified ? t('cataloguePreferencesStale', 'Preferences unavailable. Showing last verified choices.') : t('cataloguePreferencesUnavailable', 'Preferences unavailable. Choices are unknown.')}
        {preferencePhase === 'error' ? <button type="button" data-testid="preferences-retry" onClick={() => void hydratePopupContext()}>{t('catalogueRetry', 'Retry')}</button> : null}
      </div> : null}
      {!isHydrated ? (
        <style data-nsp-style="popup-loading">{`.nsp-popup { min-height: 552px; } .nsp-module-list { min-height: 204px; }`}</style>
      ) : null}
      <header className="nsp-popup-header">
        <div>
          <div className="nsp-popup-eyebrow">{translate('appCompatibility')}</div>
          <div className="nsp-popup-title-row">
            <h1>RaccoDeck</h1>
            {isSidePanel ? <span className="nsp-surface-badge">{translate('popupSidePanelBadge')}</span> : null}
          </div>
        </div>
        <div className="nsp-header-actions">
          <Theme3WaySwitch variant="compact" />
          {!isSidePanel ? (
            <button
              aria-busy={repairBusy === 'scan'}
              aria-expanded={repairPanelOpen}
              aria-label={repairLauncherLabel}
              className="nsp-icon-button"
              data-testid="popup-tab-group-repair"
              disabled={tabGroupingSupported !== true || !tabGroupingEnabled || !repairContextReady || Boolean(repairBusy)}
              onClick={() => {
                if (repairPanelOpen) {
                  setRepairPanelOpen(false);
                  repairRequestAbortRef.current?.abort();
                  return;
                }
                void runTabGroupRepair('scan');
              }}
              title={repairLauncherLabel}
              type="button"
            >
              {repairBusy === 'scan' ? <span aria-hidden="true" className="nsp-button-spinner" /> : <PanelsTopLeft aria-hidden="true" size={17} />}
            </button>
          ) : null}
          {isSidePanel ? (
            <>
              <button
                aria-busy={isRefreshBusy}
                aria-label={t('shellPopupRefreshAria', 'Refresh active tab context')}
                className="nsp-icon-button"
                data-testid="sidepanel-refresh-context"
                disabled={isRefreshing}
                onClick={() => {
                  refreshContext().catch((error) => {
                    setStatus(error instanceof Error ? error.message : { key: 'shellPopupRefreshFailed' });
                    setIsRefreshing(false);
                  });
                }}
                type="button"
              >
                {isRefreshBusy ? <span aria-hidden="true" className="nsp-button-spinner" /> : <RefreshCw aria-hidden="true" size={16} />}
              </button>
              {canCloseSidePanel ? (
                <button
                  aria-busy={isSidePanelCloseBusy}
                  aria-label={t('sidePanelCloseLabel', 'Close side panel')}
                  className="nsp-icon-button"
                  data-testid="sidepanel-close"
                  disabled={Boolean(busyAction) && !isSidePanelCloseBusy}
                  onClick={() => {
                    closePersistentSidePanel().catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'sidePanelCloseFailed' });
                      setBusyAction('');
                    });
                  }}
                  type="button"
                >
                  {isSidePanelCloseBusy ? <span aria-hidden="true" className="nsp-button-spinner" /> : <X aria-hidden="true" size={16} />}
                </button>
              ) : null}
            </>
          ) : null}
          <button
            aria-label={t('openOptions', 'Open options')}
            aria-busy={isOptionsBusy}
            className="nsp-icon-button"
            disabled={Boolean(busyAction)}
            onClick={() => {
              openOptionsSection('overview').catch((error) => {
                setStatus(error instanceof Error ? error.message : { key: 'shellPopupOptionsFailed' });
                setBusyAction('');
              });
            }}
            type="button"
          >
            <Settings aria-hidden="true" size={17} />
          </button>
        </div>
      </header>

      <section className={`nsp-context-card ${contextTone}`}>
        <div className="nsp-context-title">
          <ShieldCheck aria-hidden="true" size={15} />
          <strong>
            {targetReady
              ? (context.isNetSuite ? context.accountId ?? context.hostname : translate('popupContextNotNetSuite'))
              : isRefreshing ? t('popupCheckingActiveTab', 'Checking active tab') : t('catalogueTargetUnknown', 'Active tab unavailable')}
          </strong>
          <span className="nsp-context-badge">{contextLabel}</span>
        </div>
        <div className="nsp-pill-row">
          <span>{targetReady ? knownContextValue(context.environment) : knownContextValue('unknown')}</span>
          <span>{targetReady ? knownContextValue(context.uiMode) : knownContextValue('unknown')}</span>
          <span>{targetReady ? knownContextValue(context.pageType) : knownContextValue('unknown')}</span>
        </div>
        <div className="nsp-active-tab">
          {targetReady ? activeTab.title || activeTab.url || translate('popupNoActiveTab') : isRefreshing ? t('popupLoadingActiveTab', 'Loading active tab...') : t('catalogueTargetUnknown', 'Active tab unavailable')}
        </div>
      </section>

      {!isSidePanel && repairPanelOpen ? (
        <section aria-label={translate('tabRepairHeading')} className="nsp-tab-repair-card" data-testid="popup-tab-group-repair-panel">
          <div className="nsp-section-header">
            <strong>{translate('tabRepairHealth')}</strong>
            <button
              aria-label={translate('tabRepairClose')}
              className="nsp-tab-repair-close"
              onClick={() => { setRepairPanelOpen(false); repairRequestAbortRef.current?.abort(); }}
              type="button"
            >
              <X aria-hidden="true" size={14} />
            </button>
          </div>
          {repairPreview ? (
            <div className="nsp-tab-repair-metrics">
              <span>{translate('tabRepairDuplicates', { params: { count: repairPreview.duplicateGroups } })}</span>
              <span>{translate('tabRepairFragmented', { params: { count: repairPreview.fragmentedGroups } })}</span>
              <span>{translate('tabRepairMovable', { params: { count: repairPreview.movableTabs } })}</span>
              <span>{translate('tabRepairExternal', { params: { count: repairPreview.nonNetSuiteTabs } })}</span>
              {repairPreview.outdatedGroups ? <span>{translate('tabRepairOutdated', { params: { count: repairPreview.outdatedGroups } })}</span> : null}
              {repairPreview.unsortedGroups ? <span>{translate('tabRepairUnsorted', { params: { count: repairPreview.unsortedGroups } })}</span> : null}
            </div>
          ) : <p>{repairBrowserReason ?? translate(tabGroupingEnabled ? 'tabRepairInitial' : 'tabRepairDisabled')}</p>}
          {recoveryBlocked ? <p role="status">{translate('tabRepairBlocked')}</p> : null}
          <button
            aria-checked={detachNonNetSuiteTabs}
            className="nsp-tab-repair-policy"
            disabled={tabGroupingSupported !== true || !tabGroupingEnabled || !repairContextReady || Boolean(repairBusy)}
            aria-busy={repairBusy === 'setting'}
            data-testid="popup-tab-repair-policy"
            onClick={() => { void updateExternalTabPolicy(); }}
            role="switch"
            type="button"
          >
            <span className="nsp-tab-repair-switch" />
            {translate('tabRepairPolicy')}
          </button>
          {repairPreview && !detachNonNetSuiteTabs && repairPreview.nonNetSuiteTabs > 0 ? (
            <small>{translate('tabRepairRetained', { params: { count: repairPreview.nonNetSuiteTabs } })}</small>
          ) : null}
          <div className="nsp-tab-repair-actions">
            <button aria-busy={repairBusy === 'scan'} data-testid="popup-tab-repair-scan" disabled={tabGroupingSupported !== true || !tabGroupingEnabled || !repairContextReady || Boolean(repairBusy)} onClick={() => { void runTabGroupRepair('scan'); }} type="button">
              {translate(repairBusy === 'scan' ? 'tabRepairScanning' : 'tabRepairScanAgain')}
            </button>
            <button
              className="is-primary"
              aria-busy={repairBusy === 'repair'}
              data-testid="popup-tab-repair-run"
              disabled={tabGroupingSupported !== true || !tabGroupingEnabled || !repairContextReady || Boolean(repairBusy) || recoveryBlocked || !repairHasChanges}
              onClick={() => { void runTabGroupRepair('repair'); }}
              type="button"
            >
              {translate(repairBusy === 'repair' ? 'tabRepairRepairing' : 'tabRepairRun')}
            </button>
          </div>
          <RedwoodStatus data-testid="popup-tab-repair-status" live={repairStatusIsError ? 'assertive' : 'polite'} tone={repairStatusIsError ? 'danger' : 'info'}>
            {repairStatus}
          </RedwoodStatus>
        </section>
      ) : null}

      {isSidePanelLocked ? (
        <section className="nsp-active-modules nsp-sidepanel-locked" aria-label={t('shellPopupLockedAria', 'Side panel unavailable')}>
          <div className="nsp-empty-state">{translate('popupLoggedInTabHint')}</div>
        </section>
      ) : (
        <>
          <section className="nsp-actions" aria-label={translate('popupPrimaryActionsAria')}>
            <RedwoodButton
              busy={isCommandBusy}
              className="nsp-primary-action"
              data-testid="popup-open-command-center"
              disabled={!targetReady || preferencePhase !== 'ready' || !context.isNetSuite || Boolean(busyAction)}
              icon="panel-open"
              onClick={() => {
                openCommandCenter().catch((error) => {
                  setStatus(error instanceof Error ? error.message : { key: 'shellPopupCommandFailed' });
                  setBusyAction('');
                });
              }}
              variant="primary"
            >
              {isCommandBusy ? t('popupOpeningCommandCenter', 'Opening Command Center...') : t('popupOpenCommandCenter', 'Open Command Center')}
            </RedwoodButton>
            <RedwoodButton
              busy={isGuideBusy}
              className="nsp-secondary-action"
              data-testid="popup-open-guide"
              disabled={Boolean(busyAction)}
              icon="book-open"
              onClick={() => {
                openOptionsSection('guide').catch((error) => {
                  setStatus(error instanceof Error ? error.message : { key: 'shellPopupGuideFailed' });
                  setBusyAction('');
                });
              }}
            >
              {isGuideBusy ? translate('popupOpeningGuide') : translate('popupOpenGuide')}
            </RedwoodButton>
            <RedwoodButton
              busy={isBypassBusy}
              className="nsp-secondary-action nsp-page-pause-action"
              data-testid="popup-temporary-page-bypass"
              disabled={!targetReady || !context.isNetSuite || Boolean(busyAction)}
              icon="power"
              onClick={() => {
                pauseRaccoDeckOnPage().catch((error) => {
                  setStatus(error instanceof Error ? error.message : { key: 'shellPopupPauseFailed' });
                  setBusyAction('');
                });
              }}
            >
              {isBypassBusy ? translate('popupPausingPage') : translate('popupPausePage')}
            </RedwoodButton>
            {!isSidePanel && hasSidePanelOpenApi() ? (
              <RedwoodButton
                busy={isSidePanelBusy}
                className="nsp-secondary-action"
                data-testid="popup-open-side-panel"
                disabled={!canUseSidePanel || Boolean(busyAction)}
                icon="panel-open"
                onClick={() => {
                  openPersistentSidePanel().catch((error) => {
                    setStatus(error instanceof Error ? error.message : { key: 'shellPopupSidePanelFailed' });
                    setBusyAction('');
                  });
                }}
              >
                {isSidePanelBusy ? translate('popupOpeningSidePanel') : translate('popupOpenSidePanel')}
              </RedwoodButton>
            ) : null}
            {isHydrated && !context.isNetSuite ? (
              <p className="nsp-action-hint">{translate('popupNetSuiteTabHint')}</p>
            ) : null}
            {isHydrated && context.isNetSuite && !canUseSidePanel ? (
              <p className="nsp-action-hint">{translate('popupLoggedInTabHint')}</p>
            ) : null}
          </section>

          {hasRecordAdminContext && recordAdminUrls ? (
            <section className="nsp-record-admin" aria-label={t('shellPopupRecordAria', 'Record admin actions')}>
              <div className="nsp-section-header">
                <span>{t('shellPopupRecordAdmin', 'Record admin')}</span>
                <strong>{recordContext.recordId}</strong>
              </div>
              <div className="nsp-record-summary">
                <span>{recordContext.recordType ?? recordContext.recordFamily}</span>
                <span>{recordContext.recordFamily}</span>
              </div>
              <div className="nsp-record-actions">
                <button
                  onClick={() => {
                    openRecordUrl(recordAdminUrls.view, 'shellPopupRecordView').catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupRecordViewFailed' });
                    });
                  }}
                  type="button"
                >
                  {t('shellPopupView', 'View')}
                </button>
                <button
                  onClick={() => {
                    openRecordUrl(recordAdminUrls.edit, 'shellPopupRecordEdit').catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupRecordEditFailed' });
                    });
                  }}
                  type="button"
                >
                  {t('shellPopupEdit', 'Edit')}
                </button>
                <button
                  onClick={() => {
                    openRecordUrl(recordAdminUrls.copy, 'shellPopupRecordCopy').catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupRecordCopyFailed' });
                    });
                  }}
                  type="button"
                >
                  {t('shellPopupCopy', 'Copy')}
                </button>
                <button
                  aria-busy={busyFeatureId === RECORD_INSPECTOR_FEATURE_ID}
                  disabled={!targetReady || preferencePhase !== 'ready' || Boolean(busyFeatureId)}
                  onClick={() => {
                    openRecordWorkbenchFeature(RECORD_INSPECTOR_FEATURE_ID, 'Record Inspector').catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupRecordInspectorFailed' });
                      setBusyFeatureId('');
                    });
                  }}
                  type="button"
                >
                  {t('shellPopupInspect', 'Inspect')}
                </button>
                <button
                  aria-busy={busyFeatureId === RECORD_EDITOR_FEATURE_ID}
                  className="is-write"
                  disabled={!targetReady || preferencePhase !== 'ready' || Boolean(busyFeatureId)}
                  onClick={() => {
                    openRecordWorkbenchFeature(RECORD_EDITOR_FEATURE_ID, 'Record Editor').catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupRecordEditorFailed' });
                      setBusyFeatureId('');
                    });
                  }}
                  type="button"
                >
                  {t('shellPopupEditDeleteTools', 'Edit/Delete tools')}
                </button>
              </div>
            </section>
          ) : null}

          <section aria-busy={!isHydrated} className="nsp-active-modules">
        <div className="nsp-section-header">
          <span>{isSidePanel ? translate('popupPageModules') : translate('popupEnabledModules')} · {t('catalogueSavedPreferences', 'Saved preferences')}</span>
          <strong>{preferenceVerified ? moduleCountLabel : '...'}</strong>
        </div>
        <div className="nsp-module-list">
          {!isHydrated ? (
            <>
              <span className="nsp-sr-only">{t('popupLoadingActiveModules', 'Loading active modules...')}</span>
              {Array.from({ length: isSidePanel ? 8 : POPUP_LOADING_ROW_COUNT }, (_, index) => (
                <div aria-hidden="true" className="nsp-module-row nsp-module-row-skeleton" key={`popup-loading-module-${index}`}>
                  <span className="nsp-skeleton-icon" />
                  <span className="nsp-skeleton-line" />
                  <small className="nsp-skeleton-badge" />
                </div>
              ))}
            </>
          ) : null}
          {isHydrated && preferenceVerified ? visiblePageFeatures.map((feature) => (
            <div className="nsp-module-row" key={feature.id}>
              <FeatureIcon iconKey={feature.iconKey} size={15} />
              <span className="nsp-module-copy">
                <strong>{t(feature.nameKey, feature.id)}</strong>
                {isSidePanel ? <small>{featureGroupLabel(feature.groupKey)} · {featureRiskLabel(feature.riskLevel)}</small> : null}
                <small data-testid={`popup-feature-availability-${feature.id}`}>
                  {!targetReady ? t('catalogueTargetUnknown', 'Active tab unavailable')
                    : !pageBrowserSupport ? t('catalogueCapabilityUnknown', 'Browser capability not verified')
                    : !isFeatureSupported(feature.browserSupport, pageBrowserSupport) ? t('catalogueBrowserUnavailable', 'Unavailable in this browser')
                    : (feature.requiredFeatureIds ?? []).some(id => !isFeatureEnabled(featureRegistry.find(candidate => candidate.id === id)!, toggles)) ? t('catalogueDependencyUnavailable', 'Required dependency is off')
                    : isFeatureEnabled(feature, toggles) ? t('catalogueExecutionUnknown', 'Saved on; execution on a target page is not confirmed.') : t('catalogueSavedDisabled', 'Saved off')}
                </small>
              </span>
              {isSidePanel ? (
                <button
                  aria-busy={busyFeatureId === feature.id}
                  aria-checked={isFeatureEnabled(feature, toggles)}
                  className="nsp-feature-switch"
                  data-testid={`sidepanel-feature-toggle-${feature.id}`}
                  disabled={!targetReady || preferencePhase !== 'ready' || !pageBrowserSupport || (!isFeatureSupported(feature.browserSupport, pageBrowserSupport) && !isFeatureEnabled(feature, toggles)) || Boolean(busyFeatureId)}
                  onClick={() => {
                    const nextEnabled = !isFeatureEnabled(feature, toggles);
                    togglePageFeature(feature.id, nextEnabled).catch((error) => {
                      setStatus(error instanceof Error ? error.message : { key: 'shellPopupUpdateFailed', params: { label: feature.id } });
                      setBusyFeatureId('');
                    });
                  }}
                  role="switch"
                  type="button"
                >
                  {busyFeatureId === feature.id ? translate('popupSaving') : isFeatureEnabled(feature, toggles) ? translate('commonOn') : translate('commonOff')}
                </button>
              ) : (
                <small className="nsp-risk-pill">{featureRiskLabel(feature.riskLevel)}</small>
              )}
            </div>
          )) : null}
          {isHydrated && hiddenPageFeatureCount > 0 ? (
            <button
              className="nsp-more-modules"
              disabled={Boolean(busyAction)}
              onClick={() => {
                openOptionsSection('modules').catch((error) => {
                  setStatus(error instanceof Error ? error.message : { key: 'shellPopupOptionsFailed' });
                  setBusyAction('');
                });
              }}
              type="button"
            >
              {translatePlural(
                { one: 'popupMoreEnabledOne', other: 'popupMoreEnabledOther' },
                hiddenPageFeatureCount,
              )}
              <ExternalLink aria-hidden="true" size={14} />
            </button>
          ) : null}
          {isHydrated && preferenceVerified && !enabledPageFeatures.length ? (
            <div className="nsp-empty-state">
              {translate('popupNoEnabledModules')}
            </div>
          ) : null}
        </div>
          </section>
        </>
      )}

      <footer className="nsp-popup-footer">
        <span>{translatePlural(
          { one: 'popupLauncherCountOne', other: 'popupLauncherCountOther' },
          launchableCount,
        )}</span>
        <button
          aria-busy={isOptionsBusy}
          disabled={Boolean(busyAction)}
          onClick={() => {
            openOptionsSection('modules').catch((error) => {
              setStatus(error instanceof Error ? error.message : { key: 'shellPopupOptionsFailed' });
              setBusyAction('');
            });
          }}
          type="button"
        >
          {isOptionsBusy ? translate('shellPopupOpeningOptions') : t('openOptions', 'Open options')}
          <ExternalLink aria-hidden="true" size={14} />
        </button>
      </footer>

      {status ? (
        <RedwoodStatus className={statusClassName} live={statusRole === 'alert' ? 'assertive' : 'polite'} tone={statusRole === 'alert' ? 'danger' : 'info'}>
          {popupStatusText(status)}
        </RedwoodStatus>
      ) : null}
    </main>
  );
}
