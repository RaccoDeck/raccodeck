// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultAccountSwitcherGroupingConfig } from '../src/modules/account-switcher-grouping/config';
import type { RoleAccountSwitcherSnapshotV3 } from '../src/modules/role-account-switcher/model';
import { RoleAccountSwitcherView } from '../src/modules/role-account-switcher/view';
import { resolveAccountSwitcherCollapsePolicy } from '../src/modules/account-switcher-collapse/config';

const snapshot: RoleAccountSwitcherSnapshotV3 = {
  capturedAt: 100,
  complete: true,
  context: { accountId: 'TD3050000', label: 'Example Tester' },
  entries: [
    {
      active: true, accountId: 'TD3050000', current: true, environment: { env: 'TSTDRV', label: 'TSTDRV' },
      groupKey: 'account-td3050000', groupLabel: '3050000 - TSTDRV',
      href: '/app/login/secure/changerole.nl?id=3~ADMIN', id: 'role:admin', kind: 'role', label: 'Administrator',
    },
    {
      active: false, accountId: '1300000', current: false, environment: { env: 'PROD', label: 'PROD' },
      groupKey: 'account-1300000', groupLabel: 'Acme',
      href: '/app/login/secure/changeaccount.nl?company=1300000', id: 'account:prod', kind: 'account', label: 'Acme',
    },
    {
      active: false, accountId: '1300000_SB1', current: false, environment: { env: 'SB', label: 'SB1', sbIndex: 1 },
      groupKey: 'account-1300000', groupLabel: 'Acme',
      href: '/app/login/secure/changeaccount.nl?company=1300000_SB1', id: 'account:sb1', kind: 'account', label: 'Acme Sandbox',
    },
  ],
  logoutHref: '/pages/nllogoutnoback.jsp',
  myRolesHref: '/app/center/myroles.nl',
  origin: 'https://td3050000.app.netsuite.com',
  principalFingerprint: 'principal',
  schemaVersion: 3,
};

const unorderedEnvironmentSnapshot: RoleAccountSwitcherSnapshotV3 = {
  ...snapshot,
  entries: [
    snapshot.entries[0],
    {
      ...snapshot.entries[2],
      accountId: '1300000_SB2',
      environment: { env: 'SB', label: 'SB2', sbIndex: 2 },
      id: 'account:sb2',
      label: 'Acme Sandbox 2',
    },
    {
      ...snapshot.entries[1],
      accountId: '1300000_RP',
      environment: { env: 'RP', label: 'RP' },
      id: 'account:rp',
      label: 'Acme Release Preview',
    },
    snapshot.entries[2],
    snapshot.entries[1],
    {
      ...snapshot.entries[2],
      accountId: '1300000_SB1_RP',
      environment: { env: 'RP', label: 'RP1', sbIndex: 1 },
      id: 'account:rp1',
      label: 'Acme Sandbox 1 Release Preview',
    },
  ],
};

const currentFamilySnapshot: RoleAccountSwitcherSnapshotV3 = {
  ...unorderedEnvironmentSnapshot,
  context: { accountId: '1300000', label: 'Example Tester' },
  entries: [
    {
      ...snapshot.entries[0],
      accountId: '1300000',
      current: true,
      groupKey: 'account-1300000',
      groupLabel: 'Acme',
    },
    ...unorderedEnvironmentSnapshot.entries.slice(1).map((entry) => ({
      ...entry,
      active: entry.accountId === '1300000',
      current: true,
    })),
    {
      active: false, accountId: '99999', current: false, environment: { env: 'PROD', label: 'PROD' },
      groupKey: 'account-99999', groupLabel: 'Beta',
      href: '/app/login/secure/changeaccount.nl?company=99999', id: 'account:beta', kind: 'account', label: 'Beta',
    },
  ],
  origin: 'https://1300000.app.netsuite.com',
};

function setup(defaultCollapseMode = 'all-collapsed') {
  const host = document.createElement('div');
  document.body.append(host);
  const callbacks = {
    onClose: vi.fn(), onFavoriteToggle: vi.fn(), onGroupMove: vi.fn(),
    onLaunchAskOracle: vi.fn(), onNavigate: vi.fn(),
    onPreferredWidth: vi.fn(), onSwitchToNetSuiteNext: vi.fn(), onUseNative: vi.fn(),
  };
  const view = new RoleAccountSwitcherView(host, {
    ...callbacks,
    collapsePolicy: resolveAccountSwitcherCollapsePolicy({ defaultCollapseMode }),
    groupingConfig: createDefaultAccountSwitcherGroupingConfig(),
    optionsHref: 'chrome-extension://test/options.html#modules',
    presentation: { colorBadges: true, showAccountIds: true, showEnvironmentBadges: true },
  });
  return { callbacks, host, shadow: view.shadow, view };
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async () => undefined) },
  });
});

describe('role account switcher view', () => {
  it('mounts an immediate final-size shell and replaces its skeleton with captured data', () => {
    const { callbacks, shadow, view } = setup();
    expect(shadow.querySelector('.shell')?.getAttribute('aria-busy')).toBe('true');
    expect(shadow.querySelectorAll('.skeleton-line')).toHaveLength(4);

    view.update(snapshot);

    const logout = shadow.querySelector<HTMLButtonElement>('[data-logout]')!;
    expect(logout.hidden).toBe(false);
    expect(shadow.querySelector('.shell')?.classList.contains('has-logout')).toBe(true);
    expect(logout.textContent).toContain('Log Out');
    expect(shadow.querySelector('.shell')?.firstElementChild).toBe(logout);
    expect(shadow.querySelector('.shell')?.getAttribute('aria-busy')).toBe('false');
    expect(shadow.querySelector('.context-title')?.textContent).toContain('TD3050000');
    expect(Array.from(shadow.querySelectorAll('.entry-label')).map((node) => node.textContent))
      .toEqual(['Administrator', 'Acme', 'Acme Sandbox']);
    expect(shadow.querySelector('.roles-section .section-count')?.textContent).toBe('1');
    expect(shadow.querySelector('[data-entry-id="role:admin"]')?.getAttribute('aria-current')).toBe('true');
    expect(shadow.querySelectorAll('.roles-section .active-check')).toHaveLength(1);
    expect(Array.from(shadow.querySelectorAll('.entry-meta')).map((node) => node.textContent))
      .toEqual(['TD3050000', '1300000', '1300000_SB1']);
    expect(Array.from(shadow.querySelectorAll('.badge')).map((node) => node.textContent))
      .toEqual(['PROD', 'SB_1']);
    const accountEntryMain = shadow.querySelector<HTMLElement>('[data-entry-id="account:prod"] .entry-main')!;
    expect(getComputedStyle(accountEntryMain).display).toBe('flex');
    expect(getComputedStyle(accountEntryMain).whiteSpace).toBe('nowrap');
    const productionBadge = shadow.querySelector<HTMLElement>('[data-entry-id="account:prod"] .badge')!;
    expect(getComputedStyle(productionBadge).width).toBe('46px');
    expect(getComputedStyle(productionBadge).height).toBe('22px');
    expect(getComputedStyle(productionBadge).borderRadius).toBe('4px');
    expect(shadow.querySelectorAll('[data-copy-account-id]')).toHaveLength(2);
    expect(shadow.querySelector('[data-accounts-toggle]')?.getAttribute('aria-expanded')).toBe('false');
    expect(shadow.querySelector<HTMLElement>('.accounts-content')?.hidden).toBe(true);
    expect(callbacks.onPreferredWidth).toHaveBeenCalledWith(400);
  });

  it('delegates the captured Log Out utility immediately and hides it when unavailable', () => {
    const { callbacks, shadow, view } = setup();
    view.update(snapshot);

    shadow.querySelector<HTMLButtonElement>('[data-logout]')!.click();
    expect(callbacks.onNavigate).toHaveBeenCalledWith({
      href: '/pages/nllogoutnoback.jsp',
      kind: 'logout',
    });

    view.update({ ...snapshot, logoutHref: null });
    expect(shadow.querySelector<HTMLButtonElement>('[data-logout]')?.hidden).toBe(true);
    expect(shadow.querySelector('.shell')?.classList.contains('has-logout')).toBe(false);
  });

  it('sizes the popup from the longest account label within responsive bounds', () => {
    const { callbacks, shadow, view } = setup();
    const longLabel = 'Accelerated Christian Education International Operations and Services';
    view.update({
      ...snapshot,
      entries: snapshot.entries.map((entry) => entry.id === 'account:prod'
        ? { ...entry, label: longLabel }
        : entry),
    });

    const preferredWidth = callbacks.onPreferredWidth.mock.calls.at(-1)?.[0] as number;
    expect(preferredWidth).toBeGreaterThan(430);
    expect(preferredWidth).toBeLessThanOrEqual(640);
    expect(shadow.querySelector<HTMLElement>('.shell')?.style.getPropertyValue('--switcher-preferred-width'))
      .toBe(`${preferredWidth}px`);
  });

  it('orders account variants by environment hierarchy instead of label', () => {
    const { shadow, view } = setup();
    view.update(unorderedEnvironmentSnapshot);

    expect(Array.from(shadow.querySelectorAll<HTMLElement>('.group-items .entry-meta')).map((node) => node.textContent))
      .toEqual(['1300000', '1300000_RP', '1300000_SB1', '1300000_SB1_RP', '1300000_SB2']);
  });

  it('promotes the current account family between current roles and other accounts without duplication', () => {
    const { shadow, view } = setup('current-context');
    view.updateGroupingConfig({
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-1300000': 'default' },
    });
    view.update(currentFamilySnapshot);

    const content = shadow.querySelector<HTMLElement>('.content')!;
    expect(Array.from(content.children).map((node) =>
      node.querySelector('.section-title-text, .accounts-label')?.textContent,
    ).filter(Boolean))
      .toEqual(['Current roles', 'Current account', 'Other accounts']);
    expect(content.children[1].classList.contains('context-separator')).toBe(true);
    expect(shadow.querySelector('[data-accounts-toggle] .accounts-count')?.textContent).toBe('1');
    expect(shadow.querySelectorAll('[data-group-key="account-1300000"]')).toHaveLength(1);
    expect(shadow.querySelector<HTMLElement>('[data-group-items="account-1300000"]')?.hidden).toBe(false);
    expect(shadow.querySelector('.current-account-family .group-count')?.textContent).toBe('5 environments');
    expect(shadow.querySelector('.current-account-family .group-title-icon')).not.toBeNull();
    expect(shadow.querySelector('[data-entry-id="account:prod"]')?.getAttribute('data-active')).toBe('true');
    expect(shadow.querySelector('[data-entry-id="account:rp"]')?.getAttribute('data-active')).toBe('false');
    expect(shadow.querySelector<HTMLElement>('.accounts-content')?.hidden).toBe(true);
    expect(Array.from(shadow.querySelectorAll<HTMLElement>(
      '[data-group-items="account-1300000"] .entry-meta',
    )).map((node) => node.textContent))
      .toEqual(['1300000', '1300000_RP', '1300000_SB1', '1300000_SB1_RP', '1300000_SB2']);

    const search = shadow.querySelector<HTMLInputElement>('.search')!;
    search.value = 'Beta';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector<HTMLElement>('.current-account-section')?.hidden).toBe(true);
    search.value = 'Acme Sandbox';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector<HTMLElement>('.current-account-section')?.hidden).toBe(false);
  });

  it('selects only the active role while keeping duplicate role labels neutral', () => {
    const { shadow, view } = setup();
    view.update({
      ...snapshot,
      entries: [
        snapshot.entries[0],
        {
          ...snapshot.entries[0],
          active: false,
          href: '/app/login/secure/changerole.nl?id=18~ADMIN',
          id: 'role:admin-secondary',
        },
        ...snapshot.entries.slice(1),
      ],
    });

    expect(shadow.querySelector('.roles-section .section-count')?.textContent).toBe('2');
    expect(shadow.querySelectorAll('.roles-section [aria-current="true"]')).toHaveLength(1);
    expect(shadow.querySelectorAll('.roles-section .active-check')).toHaveLength(1);
    expect(shadow.querySelector('[data-entry-id="role:admin-secondary"]')?.hasAttribute('aria-current')).toBe(false);
  });

  it('keeps an explicitly collapsed current account family promoted but closed', () => {
    const { shadow, view } = setup('all-collapsed');
    view.update(currentFamilySnapshot);

    expect(shadow.querySelector<HTMLElement>('.current-account-section')).toBeTruthy();
    expect(shadow.querySelector<HTMLElement>('[data-group-items="account-1300000"]')?.hidden).toBe(true);
    expect(shadow.querySelectorAll('[data-group-key="account-1300000"]')).toHaveLength(1);
  });

  it('applies exact aliases before family aliases while keeping original names searchable', () => {
    const { callbacks, shadow, view } = setup();
    view.updateGroupingConfig({
      ...createDefaultAccountSwitcherGroupingConfig(),
      accountAliases: { '1300000_SB1': 'Acme UAT' },
      accountFamilyAliases: { 'account-1300000': 'Acme Short' },
    });
    view.update(snapshot);

    expect(Array.from(shadow.querySelectorAll('.entry-label')).map((node) => node.textContent))
      .toEqual(['Administrator', 'Acme Short_PROD', 'Acme UAT']);
    expect(callbacks.onPreferredWidth).toHaveBeenLastCalledWith(400);

    const search = shadow.querySelector<HTMLInputElement>('.search')!;
    search.value = 'Acme Sandbox';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('[data-entry-id="account:sb1"]')?.hasAttribute('hidden')).toBe(false);
  });

  it('keeps other accounts behind one disclosure and temporarily reveals them for search', () => {
    const { shadow, view } = setup();
    view.update(snapshot);
    const toggle = shadow.querySelector<HTMLButtonElement>('[data-accounts-toggle]')!;
    const content = shadow.querySelector<HTMLElement>('.accounts-content')!;

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(content.hidden).toBe(false);

    toggle.click();
    const search = shadow.querySelector<HTMLInputElement>('.search')!;
    search.value = 'sb1';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(content.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(content.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('copies an account id without navigating the account row', async () => {
    const { callbacks, shadow, view } = setup();
    view.update(snapshot);
    shadow.querySelector<HTMLButtonElement>('[data-accounts-toggle]')!.click();
    const groupToggle = shadow.querySelector<HTMLButtonElement>('[data-group-toggle]')!;
    groupToggle.click();
    shadow.querySelector<HTMLButtonElement>('[data-copy-account-id="1300000_SB1"]')!.click();
    await Promise.resolve();

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('1300000_SB1');
    expect(callbacks.onNavigate).not.toHaveBeenCalled();
    expect(shadow.querySelector('[role="status"]')?.textContent).toContain('copied');
  });

  it('moves an account group in place and exposes the full configuration page', () => {
    const { callbacks, shadow, view } = setup();
    view.update(snapshot);
    shadow.querySelector<HTMLButtonElement>('[data-accounts-toggle]')!.click();
    const move = shadow.querySelector<HTMLSelectElement>('[data-group-move="account-1300000"]')!;
    move.value = 'demo';
    move.dispatchEvent(new Event('change', { bubbles: true }));

    expect(callbacks.onGroupMove).toHaveBeenCalledWith('account-1300000', 'demo');
    expect(shadow.querySelector<HTMLAnchorElement>('a[href="chrome-extension://test/options.html#modules"]')?.textContent)
      .toBe('Configure groups');
    const groupHeader = shadow.querySelector<HTMLElement>('.group > .group-header')!;
    expect(getComputedStyle(groupHeader).gridTemplateColumns).toContain('minmax(0,1fr)');
    expect(groupHeader.children).toHaveLength(3);
    expect(getComputedStyle(shadow.querySelector<HTMLElement>('.favorite')!).width).toBe('20px');
  });

  it('filters instantly across role, account id and environment without rebuilding groups', () => {
    const { shadow, view } = setup();
    view.update(snapshot);
    const group = shadow.querySelector('.group');
    const search = shadow.querySelector<HTMLInputElement>('.search')!;
    search.value = 'sb1';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    expect(shadow.querySelector('[data-entry-id="account:prod"]')?.hasAttribute('hidden')).toBe(true);
    expect(shadow.querySelector('[data-entry-id="account:sb1"]')?.hasAttribute('hidden')).toBe(false);
    expect(shadow.querySelector('.group')).toBe(group);

    search.value = 'missing';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelector('[data-search-empty]')?.textContent).toContain('No matching');
  });

  it('does not duplicate "No matching" empty state across multiple consecutive keystrokes and hides empty other-accounts', () => {
    const { shadow, view } = setup();
    view.update(snapshot);
    const search = shadow.querySelector<HTMLInputElement>('.search')!;

    // Type "zzzqqq99" letter by letter where no prefix matches any entry in snapshot
    const word = 'zzzqqq99';
    for (let i = 1; i <= word.length; i++) {
      search.value = word.slice(0, i);
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const emptyNodes = shadow.querySelectorAll('[data-search-empty]');
      expect(emptyNodes.length).toBe(1);
      expect(emptyNodes[0]?.textContent).toBe('No matching roles or accounts');
    }

    // accounts-section is hidden because no accounts match
    const accountsSection = shadow.querySelector<HTMLElement>('.accounts-section');
    expect(accountsSection?.hidden).toBe(true);

    // Clear search removes empty state and restores accounts-section
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(shadow.querySelectorAll('[data-search-empty]').length).toBe(0);
    expect(accountsSection?.hidden).toBe(false);
  });

  it('expands only the selected group and routes entries through the validated callback', () => {
    const { callbacks, shadow, view } = setup();
    view.update(snapshot);
    shadow.querySelector<HTMLButtonElement>('[data-accounts-toggle]')!.click();
    const toggle = shadow.querySelector<HTMLButtonElement>('[data-group-toggle]')!;
    const items = shadow.querySelector<HTMLElement>('.group-items')!;
    expect(items.hidden).toBe(true);
    toggle.click();
    expect(items.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    shadow.querySelector<HTMLAnchorElement>('[data-entry-id="account:sb1"]')!.click();
    expect(callbacks.onNavigate).toHaveBeenCalledWith(snapshot.entries[2]);
  });

  it('keeps cached content on refresh failure and exposes the explicit native fallback', () => {
    const { callbacks, shadow, view } = setup();
    view.update(snapshot, 'refreshing');
    expect(shadow.querySelector('[role="status"]')?.textContent).toContain('Refreshing');
    expect(shadow.querySelectorAll('.entry')).toHaveLength(3);

    view.update(snapshot, 'warning');
    const fallback = shadow.querySelector<HTMLButtonElement>('[data-use-native]')!;
    expect(fallback.textContent).toContain('native menu');
    fallback.click();
    expect(callbacks.onUseNative).toHaveBeenCalledOnce();
  });

  it('reconciles refreshed rows by stable entry key and preserves focus', () => {
    const { shadow, view } = setup();
    view.update(snapshot, 'refreshing');
    const before = shadow.querySelector<HTMLAnchorElement>('[data-entry-id="role:admin"]')!;
    before.focus();

    view.update({
      ...snapshot,
      capturedAt: 200,
      entries: snapshot.entries.map((entry) => entry.id === 'role:admin'
        ? { ...entry, label: 'Administrator (current)' }
        : entry),
    });

    const after = shadow.querySelector<HTMLAnchorElement>('[data-entry-id="role:admin"]')!;
    expect(after).toBe(before);
    expect(after.textContent).toContain('Administrator (current)');
    expect(shadow.activeElement).toBe(after);
  });

  it('closes with Escape and never interprets captured labels as markup', () => {
    const { callbacks, shadow, view } = setup();
    const unsafe = {
      ...snapshot,
      entries: [{ ...snapshot.entries[0], label: '<img src=x onerror=alert(1)>' }],
    } satisfies RoleAccountSwitcherSnapshotV3;
    view.update(unsafe);
    expect(shadow.querySelector('img')).toBeNull();
    expect(shadow.querySelector('.entry-label')?.textContent).toBe('<img src=x onerror=alert(1)>');
    shadow.querySelector('.shell')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(callbacks.onClose).toHaveBeenCalledOnce();
  });

  it('renders and delegates Launch Ask Oracle and Switch to NetSuite Next banners when available', () => {
    const { callbacks, shadow, view } = setup();

    // Default snapshot has no banners enabled
    view.update(snapshot);
    const banners = shadow.querySelector<HTMLElement>('[data-banners]')!;
    const askOracle = shadow.querySelector<HTMLButtonElement>('[data-ask-oracle]')!;
    const switchNext = shadow.querySelector<HTMLButtonElement>('[data-switch-next]')!;
    expect(banners.hidden).toBe(true);
    expect(askOracle.hidden).toBe(true);
    expect(switchNext.hidden).toBe(true);

    // Update with Ask Oracle & NetSuite Next enabled
    view.update({
      ...snapshot,
      hasAskOracle: true,
      hasNextSwitch: true,
    });
    expect(banners.hidden).toBe(false);
    expect(askOracle.hidden).toBe(false);
    expect(switchNext.hidden).toBe(false);
    expect(askOracle.textContent).toContain('Launch Ask Oracle');
    expect(askOracle.textContent).toContain("NetSuite's AI-powered assistant");
    expect(switchNext.textContent).toContain('Switch to NetSuite Next');
    expect(switchNext.textContent).toContain('Put AI to work for your business');

    // Click Ask Oracle
    askOracle.click();
    expect(callbacks.onLaunchAskOracle).toHaveBeenCalledOnce();

    // Click Switch to NetSuite Next
    switchNext.click();
    expect(callbacks.onSwitchToNetSuiteNext).toHaveBeenCalledOnce();

    // Search filtering: searching for "oracle" keeps Ask Oracle visible and hides Next
    const search = shadow.querySelector<HTMLInputElement>('.search')!;
    search.value = 'oracle';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(banners.hidden).toBe(false);
    expect(askOracle.hidden).toBe(false);
    expect(switchNext.hidden).toBe(true);

    // Search filtering: searching for "next" keeps Next visible and hides Ask Oracle
    search.value = 'next';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(banners.hidden).toBe(false);
    expect(askOracle.hidden).toBe(true);
    expect(switchNext.hidden).toBe(false);

    // Search filtering: searching for an unrelated term hides both
    search.value = 'nonexistent-query-xyz';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(banners.hidden).toBe(true);
    expect(askOracle.hidden).toBe(true);
    expect(switchNext.hidden).toBe(true);
    expect(shadow.querySelector('[data-search-empty]')?.textContent).toContain('No matching');
  });
});

