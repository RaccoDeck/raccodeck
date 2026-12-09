// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ session: {} as Record<string, unknown> }));
const browserMock = vi.hoisted(() => ({
  storage: {
    session: {
      get: vi.fn(async (key: string) => ({ [key]: state.session[key] })),
      remove: vi.fn(async (key: string | string[]) => {
        for (const entry of Array.isArray(key) ? key : [key]) delete state.session[entry];
      }),
      set: vi.fn(async (value: Record<string, unknown>) => { Object.assign(state.session, value); }),
    },
  },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  captureRoleAccountSnapshot,
  createRoleAccountPrincipalFingerprint,
  extractRoleAccountPrincipalLabel,
  isRoleAccountSwitcherSnapshot,
  sanitizeRoleAccountHref,
} from '../src/modules/role-account-switcher/model';
import {
  clearRoleAccountSnapshotCache,
  getCachedRoleAccountSnapshot,
  setCachedRoleAccountSnapshot,
} from '../src/modules/role-account-switcher/cache';
import { createRoleAccountSwitcherAccountCatalog } from '../src/modules/role-account-switcher/account-catalog';

const PAGE_URL = 'https://3720000.app.netsuite.com/app/center/card.nl';

function fixture(): HTMLElement {
  document.body.innerHTML = `
    <button aria-label="Change Role"><span data-nsp-principal>Example Tester</span> - Administrator</button>
    <div id="menu" data-widget="Popover" role="dialog">
      <div data-widget="MenuItem"><a href="/app/login/secure/changerole.nl?id=3~ADMIN" aria-current="true">Administrator</a></div>
      <div data-widget="MenuItem"><a href="/app/login/secure/changeaccount.nl?company=1300000">Acme Creative Examples, Inc.<span>PROD</span></a></div>
      <div data-widget="MenuItem"><a href="/app/login/secure/changeaccount.nl?company=1300000_SB1">Acme Creative Examples, Inc.<span>SB1</span></a></div>
      <div data-widget="MenuItem"><a href="/app/login/secure/changeaccount.nl?company=1300000_RP">Acme Creative Examples, Inc.<span>Release Preview</span></a></div>
      <div data-widget="MenuItem"><a href="/pages/nllogoutnoback.jsp">Log Out</a></div>
      <a href="/app/center/myroles.nl">View My Roles</a>
      <a href="https://evil.example/changeaccount.nl?company=999">Unsafe</a>
    </div>`;
  return document.querySelector('#menu')!;
}

beforeEach(async () => {
  state.session = {};
  vi.clearAllMocks();
  await clearRoleAccountSnapshotCache();
  document.body.innerHTML = '';
});

describe('role account switcher capture contract', () => {
  it('captures and normalizes bounded native roles, accounts and environments', async () => {
    const menu = fixture();
    const trigger = document.querySelector('button');
    const principalLabel = extractRoleAccountPrincipalLabel(trigger);
    const principalFingerprint = await createRoleAccountPrincipalFingerprint(principalLabel);
    const snapshot = captureRoleAccountSnapshot(menu, {
      capturedAt: 100,
      currentUrl: PAGE_URL,
      principalFingerprint,
      principalLabel,
    });

    expect(principalLabel).toBe('Example Tester');
    expect(snapshot?.complete).toBe(true);
    expect(snapshot?.entries).toHaveLength(4);
    expect(snapshot?.schemaVersion).toBe(3);
    expect(snapshot?.entries[0].active).toBe(true);
    expect(snapshot?.entries.map((entry) => entry.environment.label)).toEqual(['PROD', 'PROD', 'SB1', 'RP']);
    expect(snapshot?.entries.filter((entry) => entry.kind === 'account').map((entry) => entry.groupKey))
      .toEqual(['account-1300000', 'account-1300000', 'account-1300000']);
    expect(snapshot?.entries.filter((entry) => entry.kind === 'account').map((entry) => entry.groupLabel))
      .toEqual([
        'Acme Creative Examples, Inc.',
        'Acme Creative Examples, Inc.',
        'Acme Creative Examples, Inc.',
      ]);
    expect(snapshot?.myRolesHref).toBe('/app/center/myroles.nl');
    expect(snapshot?.logoutHref).toBe('/pages/nllogoutnoback.jsp');
    expect(JSON.stringify(snapshot)).not.toContain('evil.example');
    expect(createRoleAccountSwitcherAccountCatalog(snapshot!)).toEqual([
      expect.objectContaining({ accountId: '1300000', groupLabel: 'Acme Creative Examples, Inc.' }),
      expect.objectContaining({ accountId: '1300000_SB1', environmentLabel: 'SB1' }),
      expect.objectContaining({ accountId: '1300000_RP', environmentLabel: 'RP' }),
    ]);
  });

  it('detects exactly one active Redwood role even when labels are duplicated', () => {
    document.body.innerHTML = `
      <div id="menu" data-widget="Popover" role="dialog">
        <div data-widget="MenuItem">
          <a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a>
          <span data-widget="Icon" data-icon="check"></span>
        </div>
        <div data-widget="MenuItem">
          <a href="/app/login/secure/changerole.nl?id=18~ADMIN">Administrator</a>
          <span data-widget="Icon" data-icon="check"></span>
        </div>
      </div>`;

    const snapshot = captureRoleAccountSnapshot(document.querySelector('#menu')!, { currentUrl: PAGE_URL });
    expect(snapshot?.entries.map((entry) => entry.active)).toEqual([true, false]);
  });

  it('detects Classic selection markers and leaves every role neutral without a reliable marker', () => {
    document.body.innerHTML = `
      <div id="classic">
        <div class="ns-menuitem-selected"><a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a></div>
        <div><a href="/app/login/secure/changerole.nl?id=18~ADMIN">Administrator</a></div>
      </div>
      <div id="unmarked">
        <div><a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a></div>
        <div><a href="/app/login/secure/changerole.nl?id=18~ADMIN">Administrator</a></div>
      </div>`;

    expect(captureRoleAccountSnapshot(document.querySelector('#classic')!, { currentUrl: PAGE_URL })
      ?.entries.map((entry) => entry.active)).toEqual([true, false]);
    expect(captureRoleAccountSnapshot(document.querySelector('#unmarked')!, { currentUrl: PAGE_URL })
      ?.entries.map((entry) => entry.active)).toEqual([false, false]);
  });

  it('rejects version 2 snapshots so stale utility actions cannot be restored', () => {
    const snapshot = captureRoleAccountSnapshot(fixture(), { currentUrl: PAGE_URL })!;
    expect(isRoleAccountSwitcherSnapshot({ ...snapshot, schemaVersion: 2 })).toBe(false);
  });

  it('extracts only the Redwood user name instead of concatenating account and role', () => {
    const trigger = document.createElement('button');
    trigger.innerHTML = '<span data-header="user-name">Example Tester</span><span data-header="user-account">Example Optics, Inc.</span><span data-header="user-role">Administrator</span>';
    expect(extractRoleAccountPrincipalLabel(trigger)).toBe('Example Tester');
  });

  it('rejects cross-origin, non-HTTPS and unrelated paths', () => {
    expect(sanitizeRoleAccountHref('https://evil.example/app/login/secure/changerole.nl', PAGE_URL, 'role')).toBeNull();
    expect(sanitizeRoleAccountHref('javascript:alert(1)', PAGE_URL, 'role')).toBeNull();
    expect(sanitizeRoleAccountHref('/app/accounting/transactions/salesord.nl', PAGE_URL, 'account')).toBeNull();
    expect(sanitizeRoleAccountHref('/app/login/secure/changeaccount.nl?company=1', PAGE_URL, 'account'))
      .toBe('/app/login/secure/changeaccount.nl?company=1');
    expect(sanitizeRoleAccountHref('/app/login/logout.nl?whence=', PAGE_URL, 'logout'))
      .toBe('/app/login/logout.nl?whence=');
    expect(sanitizeRoleAccountHref('/app/login/secure/logout.nl', PAGE_URL, 'logout'))
      .toBe('/app/login/secure/logout.nl');
    expect(sanitizeRoleAccountHref('/pages/nllogoutnoback.jsp', PAGE_URL, 'logout'))
      .toBe('/pages/nllogoutnoback.jsp');
    expect(sanitizeRoleAccountHref('/pages/nllogout.jsp', PAGE_URL, 'logout')).toBeNull();
    expect(sanitizeRoleAccountHref('/app/login/logout-helper.nl', PAGE_URL, 'logout')).toBeNull();
  });

  it('captures only an exact safe Log Out utility link', () => {
    const menu = fixture();
    menu.querySelector('a[href*="nllogoutnoback.jsp"]')?.remove();
    menu.insertAdjacentHTML('beforeend', `
      <a href="https://evil.example/app/login/logout.nl">Log Out</a>
      <a href="javascript:alert(1)">Log Out</a>
      <a href="/app/login/logout-helper.nl">Log Out</a>
      <a href="/app/login/logout.nl">Log Out now</a>`);

    expect(captureRoleAccountSnapshot(menu, { currentUrl: PAGE_URL })?.logoutHref).toBeNull();
  });

  it('stores only complete principal-bound snapshots and expires them after fifteen minutes', async () => {
    const menu = fixture();
    const fingerprint = await createRoleAccountPrincipalFingerprint('Example Tester');
    const snapshot = captureRoleAccountSnapshot(menu, {
      capturedAt: 1_000,
      currentUrl: PAGE_URL,
      principalFingerprint: fingerprint,
    })!;

    expect(await setCachedRoleAccountSnapshot(snapshot, 'account-3720000')).toBe(true);
    expect(await getCachedRoleAccountSnapshot({
      accountKey: 'account-3720000',
      now: 1_500,
      principalFingerprint: fingerprint,
    })).toEqual(snapshot);
    expect(await getCachedRoleAccountSnapshot({
      accountKey: 'account-3720000',
      now: 1_000 + 15 * 60 * 1_000 + 1,
      principalFingerprint: fingerprint,
    })).toBeNull();
    expect(await getCachedRoleAccountSnapshot({
      accountKey: 'account-3720000',
      now: 1_500,
      principalFingerprint: 'different',
    })).toBeNull();
  });

  it('detects native Launch Ask Oracle and Switch to NetSuite Next buttons in popover', () => {
    const menu = fixture();
    menu.insertAdjacentHTML('afterbegin', `
      <div data-widget="MenuGroup">
        <div data-widget="MenuItemButton" aria-label="Launch Ask Oracle">
          <span>Launch Ask Oracle</span>
        </div>
      </div>
      <div data-widget="MenuGroup">
        <div data-widget="MenuItemButton" aria-label="Switch to NetSuite Next">
          <span>Switch to NetSuite Next</span>
        </div>
      </div>
    `);

    const snapshot = captureRoleAccountSnapshot(menu, { currentUrl: PAGE_URL });
    expect(snapshot?.hasAskOracle).toBe(true);
    expect(snapshot?.hasNextSwitch).toBe(true);
    expect(isRoleAccountSwitcherSnapshot(snapshot)).toBe(true);
  });
});

