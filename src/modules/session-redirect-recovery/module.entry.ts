import { browser } from 'wxt/browser';
import type { FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sha256Hex } from '../../core/security/hash';
import { getBrowserSessionStorage } from '../../core/storage/browser-session-storage';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditStatusV2,
} from '../../core/storage/write-power-mode';

export const SESSION_RECOVERY_ATTEMPT_DELAYS_MS = [0, 15_000, 45_000] as const;
export const SESSION_RECOVERY_STATE_KEY = 'nsp.sessionRedirectRecovery.campaigns.v1';
const SESSION_RECOVERY_ALARM_PREFIX = 'nsp.sessionRedirectRecovery.retry.';
const MAX_TRACKED_LOGIN_TABS = 500;

interface ObservedLoginTab {
  hostname: string;
  loginFingerprint: string;
  tabId: number;
}

interface SessionRecoveryCampaign {
  attemptCount: number;
  hostname: string;
  loginFingerprint: string;
  nextAttemptAt?: number;
  startedAt: number;
  tabId: number;
}

export interface SessionRecoveryCampaignStateV1 {
  campaigns: SessionRecoveryCampaign[];
  observedLoginTabs: ObservedLoginTab[];
  version: 1;
}

let enabled = false;
let listenersInstalled = false;
const anyBrowser = browser as any;
const sessionStorage = getBrowserSessionStorage();
let campaignQueue: Promise<unknown> = Promise.resolve();

export interface SessionRecoveryResult {
  failed: number;
  recovered: number;
  scanned: number;
  skipped: number;
}

interface SessionRecoveryOptions {
  auditPerTab?: boolean;
  authorizeBeforeFirstEffect?: () => Promise<void>;
  beforeEffect?: () => Promise<void>;
  bypassEnabled?: boolean;
  role?: string;
  sourcePageUrl?: string;
  targetTabIds?: ReadonlySet<number>;
}

export class SessionRecoveryContextChangedError extends Error {
  constructor(
    message: string,
    readonly effectsStarted = 0,
    readonly effectsSucceeded = 0,
  ) {
    super(message);
    this.name = 'SessionRecoveryContextChangedError';
  }
}

function hasExplicitUrlPort(urlLike: string): boolean {
  const authority = /^(?:https:)?\/\/([^/?#]+)/i.exec(urlLike.trim())?.[1];
  if (!authority) return false;
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  return host.startsWith('[') ? /\]:\d+$/.test(host) : /:\d+$/.test(host);
}

function hasUnsafeUrlAuthority(urlLike: string, parsed: URL): boolean {
  return Boolean(parsed.username || parsed.password || parsed.port) || hasExplicitUrlPort(urlLike);
}

export function isNetSuiteLoginUrl(urlLike: string | undefined | null): boolean {
  if (!urlLike) return false;

  try {
    const parsed = new URL(urlLike);
    return (
      parsed.protocol === 'https:' &&
      !hasUnsafeUrlAuthority(urlLike, parsed) &&
      isNetSuiteHostname(parsed.hostname) &&
      parsed.pathname.toLowerCase() === '/app/login/secure/enterpriselogin.nl'
    );
  } catch {
    return false;
  }
}

export function getAuthenticatedNetSuiteHost(urlLike: string | undefined | null): string | undefined {
  if (!urlLike || isNetSuiteLoginUrl(urlLike)) return undefined;

  try {
    const parsed = new URL(urlLike);
    if (
      parsed.protocol !== 'https:' ||
      hasUnsafeUrlAuthority(urlLike, parsed) ||
      !isNetSuiteHostname(parsed.hostname)
    ) return undefined;
    if (!parsed.pathname.toLowerCase().startsWith('/app/')) return undefined;
    return parsed.hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

export function getLoginRedirectUrl(loginUrl: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(loginUrl);
  } catch {
    return undefined;
  }

  if (!isNetSuiteLoginUrl(parsed.href)) return undefined;

  const redirect = parsed.searchParams.get('redirect');
  if (!redirect) return undefined;

  let target: URL;
  try {
    target = /^https?:\/\//i.test(redirect) ? new URL(redirect) : new URL(redirect, parsed.origin);
  } catch {
    return undefined;
  }

  if (target.protocol !== 'https:' || hasUnsafeUrlAuthority(redirect, target)) return undefined;
  if (target.hostname.toLowerCase() !== parsed.hostname.toLowerCase()) return undefined;
  if (isNetSuiteLoginUrl(target.href)) return undefined;
  if (!target.pathname.toLowerCase().startsWith('/app/')) return undefined;

  return target.href;
}

function emptyCampaignState(): SessionRecoveryCampaignStateV1 {
  return { campaigns: [], observedLoginTabs: [], version: 1 };
}

function sanitizeCampaignState(value: unknown): SessionRecoveryCampaignStateV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyCampaignState();
  const candidate = value as Partial<SessionRecoveryCampaignStateV1>;
  if (candidate.version !== 1 || !Array.isArray(candidate.campaigns) || !Array.isArray(candidate.observedLoginTabs)) {
    return emptyCampaignState();
  }
  const observedLoginTabs = candidate.observedLoginTabs.filter((entry): entry is ObservedLoginTab => Boolean(
    entry
    && Number.isInteger(entry.tabId)
    && entry.tabId >= 0
    && typeof entry.hostname === 'string'
    && isNetSuiteHostname(entry.hostname)
    && typeof entry.loginFingerprint === 'string'
    && /^[a-f0-9]{64}$/i.test(entry.loginFingerprint),
  )).slice(-MAX_TRACKED_LOGIN_TABS);
  const campaigns = candidate.campaigns.filter((entry): entry is SessionRecoveryCampaign => Boolean(
    entry
    && Number.isInteger(entry.tabId)
    && entry.tabId >= 0
    && Number.isInteger(entry.attemptCount)
    && entry.attemptCount >= 0
    && entry.attemptCount <= SESSION_RECOVERY_ATTEMPT_DELAYS_MS.length
    && Number.isFinite(entry.startedAt)
    && typeof entry.hostname === 'string'
    && isNetSuiteHostname(entry.hostname)
    && typeof entry.loginFingerprint === 'string'
    && /^[a-f0-9]{64}$/i.test(entry.loginFingerprint)
    && (entry.nextAttemptAt === undefined || Number.isFinite(entry.nextAttemptAt)),
  )).slice(-MAX_TRACKED_LOGIN_TABS);
  return { campaigns, observedLoginTabs, version: 1 };
}

async function readCampaignState(): Promise<SessionRecoveryCampaignStateV1> {
  if (!sessionStorage) return emptyCampaignState();
  try {
    const stored = await sessionStorage.get(SESSION_RECOVERY_STATE_KEY);
    return sanitizeCampaignState(stored[SESSION_RECOVERY_STATE_KEY]);
  } catch {
    return emptyCampaignState();
  }
}

async function writeCampaignState(state: SessionRecoveryCampaignStateV1): Promise<void> {
  await sessionStorage?.set({ [SESSION_RECOVERY_STATE_KEY]: sanitizeCampaignState(state) });
}

function loginFingerprint(loginUrl: string): string | undefined {
  const target = getLoginRedirectUrl(loginUrl);
  return target ? sha256Hex(`${new URL(loginUrl).hostname.toLowerCase()}\n${target}`) : undefined;
}

function alarmName(tabId: number): string {
  return `${SESSION_RECOVERY_ALARM_PREFIX}${tabId}`;
}

function enqueueCampaignOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = campaignQueue.then(operation, operation);
  campaignQueue = result.then(() => undefined, () => undefined);
  return result;
}

async function scheduleCampaignAlarm(campaign: SessionRecoveryCampaign): Promise<void> {
  if (campaign.nextAttemptAt === undefined || !anyBrowser.alarms?.create) return;
  await anyBrowser.alarms.create(alarmName(campaign.tabId), { when: campaign.nextAttemptAt });
}

async function removeCampaign(
  tabId: number,
  suppliedState?: SessionRecoveryCampaignStateV1,
): Promise<void> {
  const state = suppliedState ?? await readCampaignState();
  await anyBrowser.alarms?.clear?.(alarmName(tabId));
  await writeCampaignState({
    ...state,
    campaigns: state.campaigns.filter((entry) => entry.tabId !== tabId),
  });
}

export function buildSessionRecoveryAuditEntry(
  hostname: string,
  targetUrl: string,
  status: HighRiskAuditStatusV2,
  error?: string,
  options: { role?: string; sourcePageUrl?: string; tabId?: number } = {},
): CreateHighRiskAuditEntryV2Input {
  const normalizedHostname = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (
    hostname !== normalizedHostname ||
    !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(normalizedHostname) ||
    !isNetSuiteHostname(normalizedHostname)
  ) {
    throw new Error('Session recovery audit hostname must be a normalized NetSuite hostname without an authority.');
  }
  const sourcePageUrl = options.sourcePageUrl ?? targetUrl;
  const auditUrlWithoutQuery = (urlLike: string): string => {
    const parsed = new URL(urlLike);
    if (
      parsed.protocol !== 'https:' ||
      hasUnsafeUrlAuthority(urlLike, parsed) ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.hostname.toLowerCase() !== normalizedHostname
    ) {
      throw new Error('Session recovery audit URLs require the exact standard-port NetSuite HTTPS hostname.');
    }
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  };
  const targetIdentity = options.tabId === undefined
    ? targetUrl
    : `tab:${options.tabId}`;
  return {
    actionId: 'recover-login-redirect',
    featureId: 'session-redirect-recovery',
    operation: 'sessionAutomation',
    pageUrl: auditUrlWithoutQuery(sourcePageUrl),
    result: error
      ? `Login redirect recovery failed; errorHash=sha256:${sha256Hex(error)}`
      : 'Same-host login redirect navigation was delegated; page load completion is not observed.',
    riskLevel: 'session',
    role: options.role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: false,
      payload: {
        hash: `sha256:${sha256Hex(targetUrl)}`,
        marker: `login-recovery:${sha256Hex(targetIdentity).slice(0, 32)}`,
      },
    },
    status,
    target: `same-host-login-recovery:${sha256Hex(hostname).slice(0, 32)}`,
    targetUrl: auditUrlWithoutQuery(targetUrl),
  };
}

async function beginSessionRecoveryAudit(
  hostname: string,
  targetUrl: string,
  options: { role?: string; sourcePageUrl?: string; tabId?: number } = {},
): Promise<HighRiskAuditEntryV2> {
  const { result, status: _status, ...input } = buildSessionRecoveryAuditEntry(
    hostname,
    targetUrl,
    'delegated-unobservable',
    undefined,
    options,
  );
  return beginHighRiskAction({ ...input, result });
}

async function isLiveRecoveryTabCurrent(
  tabId: number,
  sourceUrl: string,
  targetUrl: string,
  hostname: string,
): Promise<boolean> {
  try {
    const liveTab = await browser.tabs.get(tabId);
    const liveUrl = liveTab.url;
    return liveUrl === sourceUrl &&
      isNetSuiteLoginUrl(liveUrl) &&
      getLoginRedirectUrl(liveUrl) === targetUrl &&
      new URL(liveUrl).hostname.toLowerCase() === hostname.toLowerCase();
  } catch {
    return false;
  }
}

async function reserveManualRecoveryAttempt(
  tabId: number,
  hostname: string,
  tabUrl: string,
): Promise<boolean> {
  const fingerprint = loginFingerprint(tabUrl);
  if (!fingerprint) return false;
  return enqueueCampaignOperation(async () => {
    const state = await readCampaignState();
    const existing = state.campaigns.find((entry) => entry.tabId === tabId);
    const attemptCount = existing
      && existing.hostname === hostname
      && existing.loginFingerprint === fingerprint
      ? existing.attemptCount
      : 0;
    if (attemptCount >= SESSION_RECOVERY_ATTEMPT_DELAYS_MS.length) return false;
    await writeCampaignState({
      ...state,
      campaigns: [
        ...state.campaigns.filter((entry) => entry.tabId !== tabId),
        {
          attemptCount: attemptCount + 1,
          hostname,
          loginFingerprint: fingerprint,
          startedAt: existing?.startedAt ?? Date.now(),
          tabId,
        },
      ],
    });
    return true;
  });
}

async function hasManualRecoveryQuota(
  tabId: number,
  hostname: string,
  tabUrl: string,
): Promise<boolean> {
  const fingerprint = loginFingerprint(tabUrl);
  if (!fingerprint) return false;
  const state = await readCampaignState();
  const existing = state.campaigns.find((entry) => entry.tabId === tabId);
  return !existing
    || existing.hostname !== hostname
    || existing.loginFingerprint !== fingerprint
    || existing.attemptCount < SESSION_RECOVERY_ATTEMPT_DELAYS_MS.length;
}

export async function recoverLoginTabsForHost(
  hostname: string,
  options: SessionRecoveryOptions = {},
): Promise<SessionRecoveryResult> {
  const result: SessionRecoveryResult = { failed: 0, recovered: 0, scanned: 0, skipped: 0 };
  let effectAttempts = 0;
  if (!enabled && !options.bypassEnabled) return result;
  if (options.auditPerTab === false && !options.authorizeBeforeFirstEffect) {
    throw new Error('Aggregated login recovery requires an owning delegation authorization callback.');
  }

  const tabs = await browser.tabs.query({ url: `https://${hostname}/*` });
  for (const tab of tabs) {
    const tabUrl = tab.url;
    result.scanned += 1;
    if (
      tab.id == null
      || !tabUrl
      || !isNetSuiteLoginUrl(tabUrl)
      || (options.targetTabIds && !options.targetTabIds.has(tab.id))
    ) {
      result.skipped += 1;
      continue;
    }

    const targetUrl = getLoginRedirectUrl(tabUrl);
    if (!targetUrl) {
      result.skipped += 1;
      continue;
    }
    if (options.bypassEnabled && !(await hasManualRecoveryQuota(tab.id, hostname, tabUrl))) {
      result.skipped += 1;
      continue;
    }
    const auditOptions = {
      role: options.role,
      sourcePageUrl: options.sourcePageUrl ?? targetUrl,
      tabId: tab.id,
    };
    let currentAudit: HighRiskAuditEntryV2 | undefined;
    if (options.auditPerTab !== false) {
      try {
        currentAudit = await beginSessionRecoveryAudit(hostname, targetUrl, auditOptions);
      } catch {
        // Navigation is forbidden when its owning durable intent cannot be stored.
        result.failed += 1;
        continue;
      }
    }

    let sourceStillCurrent = await isLiveRecoveryTabCurrent(tab.id, tabUrl, targetUrl, hostname);
    if (!sourceStillCurrent) {
      if (!currentAudit && effectAttempts > 0) {
        throw new SessionRecoveryContextChangedError(
          'Login redirect recovery target was already stale after an earlier delegated effect.',
          effectAttempts,
          result.recovered,
        );
      }
      result.skipped += 1;
      if (currentAudit) {
        try {
          await completeHighRiskAction(currentAudit, {
            result: 'Login redirect recovery cancelled because the source tab context changed.',
            status: 'cancelled',
          });
        } catch {
          // The durable intent remains pending.
        }
      }
      continue;
    }

    try {
      if (currentAudit) {
        currentAudit = await authorizeHighRiskDelegation(currentAudit, {
          result: 'Same-host login redirect navigation authorized; final target validation pending.',
        });
      } else {
        await options.authorizeBeforeFirstEffect?.();
      }
    } catch (error) {
      if (!currentAudit) throw error;
      result.failed += 1;
      try {
        const message = error instanceof Error ? error.message : String(error);
        await completeHighRiskAction(currentAudit, {
          result: `Login redirect recovery authorization failed; errorHash=sha256:${sha256Hex(message)}`,
          status: 'error',
        });
      } catch {
        // The durable intent or authorization remains pending.
      }
      continue;
    }

    try {
      await options.beforeEffect?.();
    } catch (error) {
      if (currentAudit) {
        try {
          await completeHighRiskAction(currentAudit, {
            result: 'Login redirect recovery cancelled because the initiating context changed.',
            status: 'cancelled',
          });
        } catch {
          // The durable intent remains pending.
        }
      }
      if (currentAudit) throw error;
      throw new SessionRecoveryContextChangedError(
        error instanceof Error ? error.message : String(error),
        effectAttempts,
        result.recovered,
      );
    }

    sourceStillCurrent = await isLiveRecoveryTabCurrent(tab.id, tabUrl, targetUrl, hostname);
    if (!sourceStillCurrent) {
      result.skipped += 1;
      if (currentAudit) {
        try {
          await completeHighRiskAction(currentAudit, {
            result: 'Login redirect recovery cancelled because the target tab changed before navigation.',
            status: 'cancelled',
          });
        } catch {
          // The durable intent remains pending.
        }
      } else {
        throw new SessionRecoveryContextChangedError(
          'Login redirect recovery target changed after delegation authorization.',
          effectAttempts,
          result.recovered,
        );
      }
      continue;
    }

    if (!options.bypassEnabled && !enabled) {
      result.skipped += 1;
      if (currentAudit) {
        try {
          await completeHighRiskAction(currentAudit, {
            result: 'Login redirect recovery cancelled because the feature was disabled before navigation.',
            status: 'cancelled',
          });
        } catch {
          // The durable intent remains pending.
        }
      }
      continue;
    }

    if (options.bypassEnabled && !(await reserveManualRecoveryAttempt(tab.id, hostname, tabUrl))) {
      result.skipped += 1;
      continue;
    }

    try {
      effectAttempts += 1;
      const navigation = browser.tabs.update(tab.id, { url: targetUrl });
      await navigation;
      result.recovered += 1;
      if (currentAudit) {
        try {
          await completeHighRiskAction(currentAudit, {
            result: 'Same-host login redirect navigation was delegated; page load completion is not observed.',
            status: 'delegated-unobservable',
          });
        } catch {
          // The durable intent remains pending; navigation still succeeded.
        }
      }
    } catch (error) {
      result.failed += 1;
      if (currentAudit) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          await completeHighRiskAction(currentAudit, {
            result: `Login redirect recovery failed; errorHash=sha256:${sha256Hex(message)}`,
            status: 'error',
          });
        } catch {
          // Preserve the navigation failure as the business result.
        }
      }
    }
  }

  return result;
}

export async function executeCampaignAttempt(tabId: number): Promise<void> {
  if (!enabled) return;
  const state = await readCampaignState();
  const campaign = state.campaigns.find((entry) => entry.tabId === tabId);
  if (!campaign || campaign.attemptCount >= SESSION_RECOVERY_ATTEMPT_DELAYS_MS.length) return;

  let tab: { id?: number; url?: string };
  try {
    tab = await browser.tabs.get(tabId);
  } catch {
    await removeCampaign(tabId, state);
    return;
  }
  const tabUrl = tab.url;
  if (!tabUrl || !isNetSuiteLoginUrl(tabUrl)) {
    await removeCampaign(tabId, state);
    return;
  }
  const currentFingerprint = loginFingerprint(tabUrl);
  if (
    !currentFingerprint
    || currentFingerprint !== campaign.loginFingerprint
    || new URL(tabUrl).hostname.toLowerCase() !== campaign.hostname
  ) {
    await removeCampaign(tabId, state);
    return;
  }

  const attemptCount = campaign.attemptCount + 1;
  const nextDelay = SESSION_RECOVERY_ATTEMPT_DELAYS_MS[attemptCount];
  const { nextAttemptAt: _previousAttemptAt, ...campaignWithoutSchedule } = campaign;
  const nextCampaign: SessionRecoveryCampaign = {
    ...campaignWithoutSchedule,
    attemptCount,
    ...(nextDelay === undefined ? {} : { nextAttemptAt: campaign.startedAt + nextDelay }),
  };
  const withoutObservedTarget = state.observedLoginTabs.filter((entry) => entry.tabId !== tabId);
  await writeCampaignState({
    ...state,
    campaigns: [
      ...state.campaigns.filter((entry) => entry.tabId !== tabId),
      nextCampaign,
    ],
    observedLoginTabs: withoutObservedTarget,
  });

  await recoverLoginTabsForHost(campaign.hostname, {
    sourcePageUrl: tabUrl,
    targetTabIds: new Set([tabId]),
  });
  if (nextDelay !== undefined) await scheduleCampaignAlarm(nextCampaign);
}

async function beginCampaignsForAuthenticatedTransition(
  authenticatedTabId: number,
  hostname: string,
  sourcePageUrl: string,
): Promise<void> {
  if (!enabled) return;
  const tabs = await browser.tabs.query({ url: `https://${hostname}/*` });
  const state = await readCampaignState();
  const campaigns = [...state.campaigns];
  for (const tab of tabs) {
    if (tab.id == null || tab.id === authenticatedTabId || !tab.url || !isNetSuiteLoginUrl(tab.url)) continue;
    const fingerprint = loginFingerprint(tab.url);
    if (!fingerprint) continue;
    const campaign: SessionRecoveryCampaign = {
      attemptCount: 0,
      hostname,
      loginFingerprint: fingerprint,
      nextAttemptAt: Date.now(),
      startedAt: Date.now(),
      tabId: tab.id,
    };
    const existing = campaigns.findIndex((entry) => entry.tabId === tab.id);
    if (existing >= 0) campaigns[existing] = campaign;
    else campaigns.push(campaign);
  }
  await writeCampaignState({
    ...state,
    campaigns,
    observedLoginTabs: state.observedLoginTabs.filter((entry) => entry.tabId !== authenticatedTabId),
  });
  for (const campaign of campaigns.filter((entry) => entry.hostname === hostname && entry.attemptCount === 0)) {
    await executeCampaignAttempt(campaign.tabId);
  }
  void sourcePageUrl;
}

export async function observeTabTransition(tabId: number, urlLike: string | undefined | null): Promise<void> {
  if (!enabled || !urlLike) return;
  const state = await readCampaignState();
  if (isNetSuiteLoginUrl(urlLike)) {
    const fingerprint = loginFingerprint(urlLike);
    if (!fingerprint) return;
    const hostname = new URL(urlLike).hostname.toLowerCase();
    const campaign = state.campaigns.find((entry) => entry.tabId === tabId);
    const campaignStillMatches = !campaign || (
      campaign.hostname === hostname && campaign.loginFingerprint === fingerprint
    );
    if (!campaignStillMatches) await anyBrowser.alarms?.clear?.(alarmName(tabId));
    await writeCampaignState({
      ...state,
      campaigns: campaignStillMatches
        ? state.campaigns
        : state.campaigns.filter((entry) => entry.tabId !== tabId),
      observedLoginTabs: [
        ...state.observedLoginTabs.filter((entry) => entry.tabId !== tabId),
        { hostname, loginFingerprint: fingerprint, tabId },
      ].slice(-MAX_TRACKED_LOGIN_TABS),
    });
    return;
  }

  const campaign = state.campaigns.find((entry) => entry.tabId === tabId);
  if (campaign) {
    await anyBrowser.alarms?.clear?.(alarmName(tabId));
    await writeCampaignState({
      ...state,
      campaigns: state.campaigns.filter((entry) => entry.tabId !== tabId),
    });
  }
  const hostname = getAuthenticatedNetSuiteHost(urlLike);
  const observation = state.observedLoginTabs.find((entry) => entry.tabId === tabId);
  if (!hostname || !observation || observation.hostname !== hostname) return;
  await beginCampaignsForAuthenticatedTransition(tabId, hostname, urlLike);
}

async function seedObservedLoginTabs(): Promise<void> {
  const tabs = await browser.tabs.query({});
  const state = await readCampaignState();
  const observedLoginTabs = tabs.flatMap((tab): ObservedLoginTab[] => {
    if (tab.id == null || !tab.url || !isNetSuiteLoginUrl(tab.url)) return [];
    const fingerprint = loginFingerprint(tab.url);
    return fingerprint ? [{
      hostname: new URL(tab.url).hostname.toLowerCase(),
      loginFingerprint: fingerprint,
      tabId: tab.id,
    }] : [];
  }).slice(-MAX_TRACKED_LOGIN_TABS);
  await writeCampaignState({ ...state, observedLoginTabs });
  for (const campaign of state.campaigns) {
    if (campaign.nextAttemptAt !== undefined) await scheduleCampaignAlarm(campaign);
  }
}

function onTabUpdated(tabId: number, changeInfo: any, tab: any): void {
  if (!enabled) return;
  const url = typeof changeInfo?.url === 'string' ? changeInfo.url : tab?.url;
  if (!url || (changeInfo?.status && changeInfo.status !== 'complete' && typeof changeInfo.url !== 'string')) return;
  void enqueueCampaignOperation(() => observeTabTransition(tabId, url));
}

function onTabRemoved(tabId: number): void {
  if (!enabled) return;
  void enqueueCampaignOperation(async () => {
    const state = await readCampaignState();
    await anyBrowser.alarms?.clear?.(alarmName(tabId));
    await writeCampaignState({
      campaigns: state.campaigns.filter((entry) => entry.tabId !== tabId),
      observedLoginTabs: state.observedLoginTabs.filter((entry) => entry.tabId !== tabId),
      version: 1,
    });
  });
}

function onAlarm(alarm: { name?: string }): void {
  if (!enabled || !alarm.name?.startsWith(SESSION_RECOVERY_ALARM_PREFIX)) return;
  const tabId = Number(alarm.name.slice(SESSION_RECOVERY_ALARM_PREFIX.length));
  if (!Number.isInteger(tabId) || tabId < 0) return;
  void enqueueCampaignOperation(() => executeCampaignAttempt(tabId));
}

function installSessionRedirectRecoveryListeners(): void {
  if (listenersInstalled) return;

  browser.tabs.onUpdated.addListener(onTabUpdated as any);
  browser.tabs.onRemoved.addListener(onTabRemoved as any);
  anyBrowser.alarms?.onAlarm?.addListener(onAlarm);
  listenersInstalled = true;
}

function uninstallSessionRedirectRecoveryListeners(): void {
  if (!listenersInstalled) return;

  browser.tabs.onUpdated.removeListener(onTabUpdated as any);
  browser.tabs.onRemoved.removeListener(onTabRemoved as any);
  anyBrowser.alarms?.onAlarm?.removeListener(onAlarm);
  listenersInstalled = false;
}

const entry: FeatureEntry = {
  async onEnable() {
    enabled = true;
    installSessionRedirectRecoveryListeners();
    await enqueueCampaignOperation(seedObservedLoginTabs);
  },
  async onDisable() {
    enabled = false;
    uninstallSessionRedirectRecoveryListeners();
    await enqueueCampaignOperation(async () => {
      const state = await readCampaignState();
      await Promise.all(state.campaigns.map((campaign) =>
        anyBrowser.alarms?.clear?.(alarmName(campaign.tabId))));
      await sessionStorage?.remove(SESSION_RECOVERY_STATE_KEY);
    });
  },
};

export default entry;
