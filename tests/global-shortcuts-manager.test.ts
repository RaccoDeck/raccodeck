// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({
  featureSettings: {} as Record<string, Record<string, unknown>>,
  featureToggles: { 'global-shortcuts-manager': true } as Record<string, boolean>,
  highRiskAuditLog: [] as unknown[],
  powerToysHighRiskMode: 'power-user',
  writePowerModeEnabled: true,
}));

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn(() => ''),
  },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        if (Array.isArray(keys)) {
          return Object.fromEntries(keys.map((key) => [key, (storageState as any)[key]]));
        }
        if (typeof keys === 'string') return { [keys]: (storageState as any)[keys] };
        return { ...storageState };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      }),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import globalShortcutsManagerEntry, {
  buildShortcutAuditEntry,
} from '../src/modules/global-shortcuts-manager/module.entry';
import { globalShortcutsManagerManifest } from '../src/modules/global-shortcuts-manager/module.manifest';
import {
  GLOBAL_SHORTCUTS_MANAGER_ID,
  GLOBAL_SHORTCUTS_SETTING_KEY,
  parseGlobalShortcutsJson,
} from '../src/modules/global-shortcuts-manager/shortcuts';

const auditStorageExecutor = new AuditStorageMutationExecutor(browserMock.storage.local);
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));
const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

const URL = 'https://td3050000.app.netsuite.com/app/center/card.nl?whence=';

function liveContext(container: HTMLElement): { scope: LifecycleScope; url: string } {
  if (!container.isConnected) document.body.append(container);
  return { scope: new LifecycleScope(), url: URL };
}

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

describe('global shortcuts manager', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.stubGlobal('location', {
      href: URL,
      hostname: 'td3050000.app.netsuite.com',
    });
    storageState.featureSettings = {};
    storageState.featureToggles = { [GLOBAL_SHORTCUTS_MANAGER_ID]: true };
    storageState.highRiskAuditLog = [];
    storageState.powerToysHighRiskMode = 'power-user';
    storageState.writePowerModeEnabled = true;
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockReset();
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      Object.assign(storageState, value);
    });
    vi.spyOn(window, 'open').mockImplementation(() => ({
      closed: false,
      close: vi.fn(),
      location: { replace: vi.fn() },
      opener: window,
    } as unknown as Window));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async () => undefined),
      },
    });
  });

  it('sanitizes same-host NetSuite shortcuts and rejects unsafe URLs', () => {
    expect(globalShortcutsManagerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(globalShortcutsManagerManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);
    const parsed = parseGlobalShortcutsJson(JSON.stringify({
      shortcuts: [
        {
          label: 'Saved Searches',
          url: '/app/common/search/savedsearchlist.nl?whence=&ns-at=token',
          keywords: ['search'],
        },
        { label: 'Edit Customer', url: '/app/common/entity/custjob.nl?id=1&e=T' },
        { label: 'External', url: 'https://example.com/app/center/card.nl' },
        { label: 'Script URL', url: 'javascript:alert(1)' },
      ],
    }), URL);

    expect(parsed.shortcuts).toEqual([
      expect.objectContaining({
        id: 'saved-searches',
        label: 'Saved Searches',
        url: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl',
      }),
    ]);
    expect(parsed.errors.join('\n')).toContain('Edit-mode shortcuts are not allowed');
    expect(parsed.errors.join('\n')).toContain('Shortcut URL must stay on the current NetSuite host');
    expect(parsed.errors.join('\n')).toContain('Shortcut URL must use HTTPS');
  });

  it('hashes shortcut labels and errors instead of persisting raw PII', () => {
    const shortcut = parseGlobalShortcutsJson(JSON.stringify({
      shortcuts: [{ label: 'alice@example.com', url: '/app/common/search/savedsearchlist.nl?email=alice%40example.com#private' }],
    }), URL).shortcuts[0]!;

    const input = buildShortcutAuditEntry(
      shortcut,
      `${URL}&email=alice%40example.com`,
      'Administrator',
      'error',
      'Customer alice@example.com could not be opened',
    );

    expect(input.pageUrl).toBe('https://td3050000.app.netsuite.com/app/center/card.nl');
    expect(input.targetUrl).toBe('https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl');
    expect(input.target).toMatch(/^global-shortcut:[a-f0-9]{32}$/);
    expect(input.result).toMatch(/errorHash=sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(input)).not.toContain('alice');
  });

  it('renders sanitized shortcuts without a global privilege mode', async () => {
    storageState.powerToysHighRiskMode = 'off';
    storageState.writePowerModeEnabled = false;
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    const container = document.createElement('section');

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.textContent).toContain('Saved Searches');
    expect(container.textContent).not.toContain('Power Mode required');
  });

  it('renders sanitized shortcuts and audits explicit opens', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [
            {
              description: 'Current account saved searches',
              label: 'Saved Searches',
              url: '/app/common/search/savedsearchlist.nl?whence=',
            },
          ],
        }),
      },
    };
    const container = document.createElement('section');
    const setStatus = vi.fn();
    const setBusy = vi.fn();
    const events: string[] = [];
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      events.push('audit');
      Object.assign(storageState, value);
    });
    vi.mocked(window.open).mockReturnValueOnce({
      closed: false,
      close: vi.fn(),
      location: { replace: vi.fn(() => events.push('navigate')) },
      opener: window,
    } as unknown as Window);

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy,
      setStatus,
    });

    expect(container.textContent).toContain('Global Shortcuts Manager');
    expect(container.textContent).toContain('Saved Searches');
    expect(container.textContent).toContain('https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl');
    expect(container.textContent).not.toContain('whence');

    const openButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!;
    openButton.click();
    await flush();
    await flush();

    expect(window.open).toHaveBeenCalledWith(
      'about:blank',
      '_blank',
    );
    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.opener).toBeNull();
    expect(popup.location.replace).toHaveBeenCalledWith(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl',
    );
    expect(events).toEqual(['audit', 'audit', 'navigate', 'audit']);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        actionId: 'shortcut.open',
        featureId: GLOBAL_SHORTCUTS_MANAGER_ID,
        operation: 'sessionAutomation',
        pageUrl: 'https://td3050000.app.netsuite.com/app/center/card.nl',
        riskLevel: 'session',
        status: 'delegated-unobservable',
        targetLabel: expect.stringMatching(/^global-shortcut:[a-f0-9]{32}$/),
        targetUrl: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl',
      }),
    ]);
    expect((storageState.highRiskAuditLog[0] as any).safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: false,
      payload: {
        hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
        marker: expect.stringMatching(/^shortcut:/),
      },
    });
    expect(setBusy).toHaveBeenCalledWith(false);
    expect(setStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('closes the reserved blank tab and blocks navigation when intent storage fails', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    browserMock.storage.local.set.mockRejectedValueOnce(new Error('ledger unavailable'));
    const container = document.createElement('section');
    const setStatus = vi.fn();

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    });

    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();
    await flush();
    await flush();

    expect(window.open).toHaveBeenCalledOnce();
    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.close).toHaveBeenCalledOnce();
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({
      text: expect.stringContaining('audit intent could not be recorded'),
      tone: 'error',
    }));
  });

  it('closes the neutral tab when the source page changes while intent storage is pending', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    let releaseIntent!: () => void;
    const intentGate = new Promise<void>((resolve) => { releaseIntent = resolve; });
    browserMock.storage.local.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        await intentGate;
        Object.assign(storageState, value);
      })
      .mockImplementation(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      });
    const container = document.createElement('section');
    const setStatus = vi.fn();

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    });

    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();
    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledOnce());
    location.href = 'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl';
    releaseIntent();
    await flush();
    await flush();

    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.close).toHaveBeenCalledOnce();
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({
      text: expect.stringContaining('page context changed'),
      tone: 'warning',
    }));
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'cancelled' }),
    ]);
  });

  it('blocks navigation when delegation authorization storage fails', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    browserMock.storage.local.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      })
      .mockRejectedValueOnce(new Error('authorization unavailable'))
      .mockImplementation(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      });
    const container = document.createElement('section');
    const setStatus = vi.fn();

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    });
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();

    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledTimes(3));
    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(popup.close).toHaveBeenCalledOnce();
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'error' }),
    ]);
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({
      text: expect.stringContaining('authorization could not be recorded'),
      tone: 'error',
    }));
  });

  it('revalidates the source context after delegation authorization', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    let releaseAuthorization!: () => void;
    const authorizationGate = new Promise<void>((resolve) => { releaseAuthorization = resolve; });
    browserMock.storage.local.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      })
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        await authorizationGate;
        Object.assign(storageState, value);
      })
      .mockImplementation(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      });
    const container = document.createElement('section');

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();
    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledTimes(2));
    location.href = 'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl';
    releaseAuthorization();

    await vi.waitFor(() => expect((storageState.highRiskAuditLog[0] as any)?.status).toBe('cancelled'));
    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(popup.close).toHaveBeenCalledOnce();
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(3);
  });

  it('records one error terminal when the authorized navigation effect throws', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    const replace = vi.fn(() => {
      throw new Error('navigation failed');
    });
    vi.mocked(window.open).mockReturnValueOnce({
      closed: false,
      close: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window);
    const container = document.createElement('section');

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();

    await vi.waitFor(() => expect((storageState.highRiskAuditLog[0] as any)?.status).toBe('error'));
    expect(replace).toHaveBeenCalledOnce();
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(3);
  });

  it('leaves the durable authorization pending when navigation interrupts terminal storage', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    browserMock.storage.local.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      })
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      })
      .mockRejectedValueOnce(new Error('page unloaded'));
    const container = document.createElement('section');
    const setStatus = vi.fn();

    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    });
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();

    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledTimes(3));
    const popup = vi.mocked(window.open).mock.results[0]?.value as Window;
    expect(popup.location.replace).toHaveBeenCalledOnce();
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'delegation-authorized' }),
    ]);
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
  });

  it('handles a null window.open result without navigating or throwing', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    vi.mocked(window.open).mockReturnValueOnce(null);
    const container = document.createElement('section');
    const setStatus = vi.fn();
    await globalShortcutsManagerEntry.renderPanel?.(container, liveContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    });

    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!.click();
    await flush();
    await flush();

    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({
      text: expect.stringContaining('blocked the new tab'),
      tone: 'error',
    }));
  });

  it('renders in the owning panel document and delegates tabs through the Next host window', async () => {
    storageState.featureSettings = {
      [GLOBAL_SHORTCUTS_MANAGER_ID]: {
        [GLOBAL_SHORTCUTS_SETTING_KEY]: JSON.stringify({
          shortcuts: [{ label: 'Saved Searches', url: '/app/common/search/savedsearchlist.nl' }],
        }),
      },
    };
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<span data-role-name="Administrator">Administrator</span>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    const scope = new LifecycleScope();

    await globalShortcutsManagerEntry.renderPanel?.(container, {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: URL,
    }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.querySelector('table')?.ownerDocument).toBe(panelDocument);
    expect(document.querySelector('table')).toBeNull();
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')?.click();
    await flush(); await flush();
    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    await scope.dispose();
  });
});
