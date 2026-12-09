import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const tabs = new Map<number, { id: number; url: string }>();
  const session: Record<string, unknown> = {};
  const updated: Array<(tabId: number, changeInfo: unknown, tab: unknown) => void> = [];
  const removed: Array<(tabId: number) => void> = [];
  const alarms: Array<(alarm: { name: string }) => void> = [];
  const event = <T extends (...args: any[]) => void>(listeners: T[]) => ({
    addListener: vi.fn((listener: T) => listeners.push(listener)),
    removeListener: vi.fn((listener: T) => {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    }),
  });
  const browser = {
    alarms: {
      clear: vi.fn(async () => true),
      create: vi.fn(async () => undefined),
      onAlarm: event(alarms),
    },
    runtime: { id: 'test-extension' },
    storage: {
      session: {
        get: vi.fn(async (key: string) => ({ [key]: session[key] })),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete session[key];
        }),
        set: vi.fn(async (values: Record<string, unknown>) => Object.assign(session, structuredClone(values))),
      },
    },
    tabs: {
      get: vi.fn(async (tabId: number) => {
        const tab = tabs.get(tabId);
        if (!tab) throw new Error('Missing tab');
        return tab;
      }),
      onRemoved: event(removed),
      onUpdated: event(updated),
      query: vi.fn(async (query?: { url?: string }) => [...tabs.values()].filter((tab) =>
        !query?.url || tab.url.startsWith(query.url.replace('*', '')))),
      update: vi.fn(async (tabId: number, update: { url: string }) => {
        const tab = tabs.get(tabId);
        if (!tab) throw new Error('Missing tab');
        tab.url = update.url;
        return tab;
      }),
    },
  };
  return { alarms, browser, removed, session, tabs, updated };
});

vi.mock('wxt/browser', () => ({ browser: mocks.browser }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  authorizeHighRiskDelegation: vi.fn(async (entry) => entry),
  beginHighRiskAction: vi.fn(async (entry) => entry),
  completeHighRiskAction: vi.fn(async () => undefined),
}));

const host = '3720000.app.netsuite.com';
const login = (path: string) => `https://${host}/app/login/secure/enterpriselogin.nl?redirect=${encodeURIComponent(path)}`;

describe('session redirect recovery campaign', () => {
  beforeEach(() => {
    mocks.tabs.clear();
    for (const key of Object.keys(mocks.session)) delete mocks.session[key];
    mocks.updated.splice(0);
    mocks.removed.splice(0);
    mocks.alarms.splice(0);
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('starts only on a login-to-authenticated transition and stops after three attempts', async () => {
    mocks.tabs.set(1, { id: 1, url: login('/app/center/card.nl') });
    mocks.tabs.set(2, { id: 2, url: login('/app/common/search/search.nl?id=79') });
    const { default: entry, observeTabTransition, SESSION_RECOVERY_STATE_KEY } = await import(
      '../src/modules/session-redirect-recovery/module.entry'
    );
    await entry.onEnable?.({ url: '' });
    expect(mocks.browser.tabs.update).not.toHaveBeenCalled();
    expect((mocks.session[SESSION_RECOVERY_STATE_KEY] as { observedLoginTabs: unknown[] }).observedLoginTabs)
      .toHaveLength(2);

    const authenticatedUrl = `https://${host}/app/center/card.nl`;
    mocks.tabs.get(1)!.url = authenticatedUrl;
    await observeTabTransition(1, authenticatedUrl);
    await vi.waitFor(() => expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(1));

    for (let attempt = 2; attempt <= 3; attempt += 1) {
      mocks.tabs.get(2)!.url = login('/app/common/search/search.nl?id=79');
      const alarmCalls = mocks.browser.alarms.create.mock.calls as unknown as Array<[string, { when: number }]>;
      const alarm = { name: alarmCalls.at(-1)![0] };
      mocks.alarms[0]?.({ name: alarm.name });
      await vi.waitFor(() => expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(attempt));
    }
    const lastAlarmCount = mocks.browser.alarms.create.mock.calls.length;
    mocks.tabs.get(2)!.url = login('/app/common/search/search.nl?id=79');
    const state = mocks.session[SESSION_RECOVERY_STATE_KEY] as { campaigns: Array<{ attemptCount: number }> };
    expect(state.campaigns[0]?.attemptCount).toBe(3);
    expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(3);
    expect(mocks.browser.alarms.create).toHaveBeenCalledTimes(lastAlarmCount);
  });

  it('isolates campaigns by exact hostname', async () => {
    mocks.tabs.set(1, { id: 1, url: login('/app/center/card.nl') });
    mocks.tabs.set(2, { id: 2, url: login('/app/common/search/search.nl') });
    mocks.tabs.set(3, {
      id: 3,
      url: 'https://6840000-sb2.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
    });
    const { default: entry, observeTabTransition } = await import('../src/modules/session-redirect-recovery/module.entry');
    await entry.onEnable?.({ url: '' });
    const authenticatedUrl = `https://${host}/app/center/card.nl`;
    mocks.tabs.get(1)!.url = authenticatedUrl;
    await observeTabTransition(1, authenticatedUrl);

    await vi.waitFor(() => expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(1));
    expect(mocks.browser.tabs.update).toHaveBeenCalledWith(2, expect.any(Object));
    expect(mocks.browser.tabs.update).not.toHaveBeenCalledWith(3, expect.any(Object));
  });

  it('cancels a pending campaign as soon as its target becomes authenticated', async () => {
    mocks.tabs.set(1, { id: 1, url: login('/app/center/card.nl') });
    mocks.tabs.set(2, { id: 2, url: login('/app/common/search/search.nl') });
    const { default: entry, observeTabTransition, SESSION_RECOVERY_STATE_KEY } = await import(
      '../src/modules/session-redirect-recovery/module.entry'
    );
    await entry.onEnable?.({ url: '' });
    const authenticatedUrl = `https://${host}/app/center/card.nl`;
    mocks.tabs.get(1)!.url = authenticatedUrl;
    await observeTabTransition(1, authenticatedUrl);
    await vi.waitFor(() => expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(1));

    const recoveredUrl = `https://${host}/app/common/search/search.nl`;
    mocks.tabs.get(2)!.url = recoveredUrl;
    await observeTabTransition(2, recoveredUrl);

    const state = mocks.session[SESSION_RECOVERY_STATE_KEY] as { campaigns: unknown[] };
    expect(state.campaigns).toEqual([]);
    expect(mocks.browser.alarms.clear).toHaveBeenCalledWith(expect.stringContaining('.2'));
  });

  it('reschedules a persisted worker campaign without resetting its attempt quota', async () => {
    const future = Date.now() + 15_000;
    const fingerprint = 'a'.repeat(64);
    const stateKey = 'nsp.sessionRedirectRecovery.campaigns.v1';
    mocks.tabs.set(2, { id: 2, url: login('/app/common/search/search.nl') });
    mocks.session[stateKey] = {
      campaigns: [{
        attemptCount: 1,
        hostname: host,
        loginFingerprint: fingerprint,
        nextAttemptAt: future,
        startedAt: future - 15_000,
        tabId: 2,
      }],
      observedLoginTabs: [],
      version: 1,
    };
    const { default: entry, SESSION_RECOVERY_STATE_KEY } = await import(
      '../src/modules/session-redirect-recovery/module.entry'
    );

    await entry.onEnable?.({ url: '' });

    const persisted = mocks.session[SESSION_RECOVERY_STATE_KEY] as {
      campaigns: Array<{ attemptCount: number; nextAttemptAt?: number }>;
    };
    expect(persisted.campaigns[0]).toMatchObject({ attemptCount: 1, nextAttemptAt: future });
    expect(mocks.browser.alarms.create).toHaveBeenCalledWith(
      expect.stringContaining('.2'),
      { when: future },
    );
    expect(mocks.browser.tabs.update).not.toHaveBeenCalled();
  });

  it('applies the same three-attempt ceiling to manual recovery', async () => {
    const targetLogin = login('/app/common/search/search.nl?id=79');
    mocks.tabs.set(2, { id: 2, url: targetLogin });
    const { recoverLoginTabsForHost } = await import(
      '../src/modules/session-redirect-recovery/module.entry'
    );

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      mocks.tabs.get(2)!.url = targetLogin;
      const result = await recoverLoginTabsForHost(host, { bypassEnabled: true });
      expect(result.recovered).toBe(attempt <= 3 ? 1 : 0);
    }

    expect(mocks.browser.tabs.update).toHaveBeenCalledTimes(3);
  });
});
