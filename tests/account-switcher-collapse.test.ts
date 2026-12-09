// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({
  featureSettings: {} as Record<string, Record<string, unknown>>,
  'nsp.accountSwitcherGrouping.detectedConfig': undefined as unknown,
}));

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async (key?: string | string[]) => {
        if (Array.isArray(key)) {
          return Object.fromEntries(key.map((entry) => [entry, (storageState as any)[entry]]));
        }
        if (typeof key === 'string') return { [key]: (storageState as any)[key] };
        return { ...storageState };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      }),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import accountSwitcherCollapseEntry from '../src/modules/account-switcher-collapse/module.entry';
import { accountSwitcherCollapseManifest } from '../src/modules/account-switcher-collapse/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import {
  ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  createDefaultAccountSwitcherGroupingConfig,
  serializeAccountSwitcherGroupingConfig,
  type AccountSwitcherGroupingConfigV1,
} from '../src/modules/account-switcher-grouping/config';
import {
  ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY,
  ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY,
} from '../src/modules/account-switcher-collapse/config';

const VISIBLE_RECT = {
  bottom: 240,
  height: 200,
  left: 40,
  right: 340,
  top: 40,
  width: 300,
  x: 40,
  y: 40,
  toJSON: () => ({}),
};

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

async function waitForCollapsePass(): Promise<void> {
  await Promise.resolve();
  await waitForAnimationFrame();
  await waitForAnimationFrame();
  await waitForAnimationFrame();
  await waitForAnimationFrame();
}

function stubLocation(urlString: string): void {
  const url = new URL(urlString);
  vi.stubGlobal('location', {
    href: url.href,
    hostname: url.hostname,
    origin: url.origin,
    pathname: url.pathname,
  });
}

function normalizeSummaryText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function roleItem(id: string, label: string): string {
  return `
    <div data-widget="MenuItem" id="${id}">
      <a href="/app/login/secure/changerole.nl?id=3~${id}">${label}</a>
    </div>
  `;
}

function accountItem(id: string, company: string, label: string, badge = 'PROD'): string {
  return `
    <div data-widget="MenuItem" id="${id}">
      <a href="/app/login/secure/changeaccount.nl?company=${company}">
        ${label}
        <span>${company}</span>
        <span>Copy</span>
        <span>${badge}</span>
      </a>
    </div>
  `;
}

function nativeSwitchHeader(): string {
  return '<div data-widget="MenuItem" id="native-switch">Switch to another account</div>';
}

function setPopoverFixture(itemsHtml: string, options: { menuId?: string; search?: boolean } = {}): HTMLElement {
  document.body.innerHTML = `
    <div data-widget="Popover" role="dialog">
      ${options.search ? '<input id="role-search" type="search" aria-label="Search roles/accounts" />' : ''}
      <div data-widget="Menu" id="${options.menuId ?? 'role-menu'}">
        ${itemsHtml}
      </div>
    </div>
  `;

  return document.querySelector<HTMLElement>(`#${options.menuId ?? 'role-menu'}`)!;
}

function setRedwoodPopoverFixture(itemsHtml: string, options: { menuId?: string } = {}): HTMLElement {
  document.body.innerHTML = `
    <div data-widget="Popover" role="dialog" id="redwood-popover">
      <div data-widget="ScrollPanel">
        <div data-widget="Menu" id="${options.menuId ?? 'role-menu'}">
          ${itemsHtml}
        </div>
      </div>
    </div>
  `;

  return document.querySelector<HTMLElement>(`#${options.menuId ?? 'role-menu'}`)!;
}

function myRolesRow(id: string, accountName: string, accountType: string): string {
  return `
    <div data-widget="GridRowSegment" data-row-type="data" id="${id}">
      <div data-widget="TemplatedCell" data-index="0">
        <button data-widget="Button">${accountName}</button>
      </div>
      <div data-widget="TextBoxCell" data-index="1">${accountType}</div>
    </div>
  `;
}

function setMyRolesFixture(rowsHtml: string): HTMLElement {
  document.body.innerHTML = `
    <script id="data_accounts" type="application/json">
      {
        "allAccounts": [
          { "accountName": "Acme Production", "accountType": "Production", "accountId": "1300000" },
          { "accountName": "Acme Sandbox", "accountType": "Sandbox", "accountId": "1300000_SB1" },
          { "accountName": "Beta Account", "accountType": "Production", "accountId": "99999" },
          { "accountName": "Gamma Account", "accountType": "Production", "accountId": "88888" }
        ]
      }
    </script>
    <div id="myroles-grid">
      ${rowsHtml}
    </div>
  `;

  return document.querySelector<HTMLElement>('#myroles-grid')!;
}

function setStoredGroupingConfig(config: AccountSwitcherGroupingConfigV1): void {
  storageState.featureSettings = {
    'account-switcher-grouping': {
      [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: serializeAccountSwitcherGroupingConfig(config),
    },
  };
}

function itemDisplay(menu: HTMLElement, id: string): string | undefined {
  return menu.querySelector<HTMLElement>(`#${id}`)?.style.display;
}

function expectItemVisible(menu: HTMLElement, id: string): void {
  expect(itemDisplay(menu, id)).toBe('');
}

function expectItemHidden(menu: HTMLElement, id: string): void {
  expect(itemDisplay(menu, id)).toBe('none');
}

function visibleLinkedItemIds(menu: HTMLElement): string[] {
  return Array.from(menu.children)
    .filter((child): child is HTMLElement => child instanceof HTMLElement)
    .filter((child) => Boolean(child.id && child.querySelector('a[href]') && child.style.display !== 'none'))
    .map((child) => child.id);
}

function childSummary(menu: HTMLElement): string[] {
  return Array.from(menu.children).map((child) => {
    if (!(child instanceof HTMLElement)) return child.textContent ?? '';
    if (child.getAttribute('data-nsp-switcher-other-accounts-toggle') === '1' && !child.hasAttribute('data-nsp-switcher-header-kind')) {
      return `native:${normalizeSummaryText(child.textContent)} expanded:${child.getAttribute('aria-expanded')}`;
    }
    if (child.getAttribute('data-nsp-switcher-header-kind') === 'bucket') {
      const button = child.querySelector('button[data-nsp-switcher-collapse-toggle="1"]');
      return `bucket:${normalizeSummaryText(button?.textContent)} expanded:${button?.getAttribute('aria-expanded')}`;
    }
    if (child.getAttribute('data-nsp-switcher-header-kind') === 'group') {
      const button = child.querySelector('button[data-nsp-switcher-collapse-toggle="1"]');
      return `group:${normalizeSummaryText(button?.textContent)} expanded:${button?.getAttribute('aria-expanded')}`;
    }
    return child.id || normalizeSummaryText(child.textContent) || child.tagName;
  });
}

function expectSwitchSummary(menu: HTMLElement, expanded: boolean): void {
  expect(childSummary(menu).some((entry) => entry.includes(`Switch to another account expanded:${expanded}`))).toBe(true);
}

function bucketLabels(menu: HTMLElement): string[] {
  return Array.from(
    menu.querySelectorAll<HTMLButtonElement>(
      'div[data-nsp-switcher-header-kind="bucket"] button[data-nsp-switcher-collapse-toggle="1"]',
    ),
  )
    .filter((button) => button.getAttribute('data-nsp-switcher-bucket') !== '__current-roles__')
    .map((button) => normalizeSummaryText(button.textContent));
}

function getOtherAccountsToggle(menu: HTMLElement): HTMLElement {
  const toggle = menu.querySelector<HTMLElement>('[data-nsp-switcher-other-accounts-toggle="1"]');
  expect(toggle).toBeTruthy();
  return toggle!;
}

function getBucketToggle(menu: HTMLElement, bucketKey: string): HTMLButtonElement {
  const toggle = menu.querySelector<HTMLButtonElement>(
    `button[data-nsp-switcher-collapse-toggle="1"][data-nsp-switcher-bucket="${bucketKey}"]`,
  );
  expect(toggle).toBeTruthy();
  return toggle!;
}

function getGroupToggle(menu: HTMLElement, groupKey: string): HTMLButtonElement {
  const toggle = menu.querySelector<HTMLButtonElement>(
    `button[data-nsp-switcher-collapse-toggle="1"][data-nsp-switcher-group="${groupKey}"]`,
  );
  expect(toggle).toBeTruthy();
  return toggle!;
}

function getBucketHeader(menu: HTMLElement, bucketKey: string): HTMLElement {
  const header = menu.querySelector<HTMLElement>(
    `div[data-nsp-switcher-header-kind="bucket"][data-nsp-switcher-bucket="${bucketKey}"]`,
  );
  expect(header).toBeTruthy();
  return header!;
}

async function expandOtherAccounts(menu: HTMLElement): Promise<void> {
  const toggle = getOtherAccountsToggle(menu);
  toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await waitForCollapsePass();
}

async function enableAt(url: string, settings: Record<string, string | number | boolean> = {}): Promise<void> {
  stubLocation(url);
  accountSwitcherCollapseEntry.onEnable?.({ url, settings });
  await waitForCollapsePass();
}

describe('account switcher collapse Next-style popover', () => {
  let uninstallStorageExecutor: (() => void) | undefined;

  afterEach(() => {
    uninstallStorageExecutor?.();
    uninstallStorageExecutor = undefined;
    accountSwitcherCollapseEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
  });

  beforeEach(() => {
    const executor = new FeatureStorageMutationExecutor(browserMock.storage.local);
    uninstallStorageExecutor = installLocalFeatureStorageMutationExecutor((mutation) =>
      executor.execute(mutation),
    );
    document.documentElement.innerHTML = '';
    stubLocation('https://td3050000.app.netsuite.com/app/center/card.nl');
    storageState.featureSettings = {};
    storageState[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY] = undefined;
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.storage.onChanged.addListener.mockClear();
    browserMock.storage.onChanged.removeListener.mockClear();
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(VISIBLE_RECT);
  });

  it('owns only the Next host switcher when a Classic document is embedded', async () => {
    setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="Menu" id="embedded-collapse-menu">
          ${accountItem('embedded-account', '55555', 'Embedded account', 'PROD')}
        </div>
      </div>
    `;
    const context = {
      settings: {},
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://1300000.app.netsuite.com/next/sales-order/6606',
    };

    accountSwitcherCollapseEntry.onEnable?.(context);
    await waitForCollapsePass();

    expect(document.documentElement.getAttribute('data-nsp-switcher-collapse-active')).toBe('1');
    expect(contentDocument.documentElement.hasAttribute('data-nsp-switcher-collapse-active')).toBe(false);
    expect(document.getElementById('nsp-account-switcher-collapse-style')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-account-switcher-collapse-style')).toBeNull();
    expect(document.querySelector('[data-nsp-switcher-group-owner="collapse"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-switcher-group-owner="collapse"]')).toBeNull();
    expect(contentDocument.getElementById('embedded-account')?.hasAttribute('data-nsp-switcher-group')).toBe(false);

    accountSwitcherCollapseEntry.onDisable?.(context);
    expect(document.documentElement.hasAttribute('data-nsp-switcher-collapse-active')).toBe(false);
  });

  it('declares host-document compatibility for collapse rendering', () => {
    expect(accountSwitcherCollapseManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(accountSwitcherCollapseManifest.requiredUiCapabilities).toEqual(['host-document']);
  });

  it('shows current production roles and sibling account variants without synthetic current parents', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-rp', '1300000_RP', 'Acme Release Preview', 'RP')}
      ${accountItem('acme-sb', '1300000_SB1', 'Acme Sandbox', 'SB1')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    expect(visibleLinkedItemIds(menu)).toEqual(['role-admin', 'role-controller', 'acme-rp', 'acme-sb']);
    expectItemHidden(menu, 'acme-prod');
    expectItemHidden(menu, 'beta');
    expect(childSummary(menu)).not.toContain('bucket:Current account expanded:true');
    expect(childSummary(menu)).not.toContain('group:1300000 expanded:true');
    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectSwitchSummary(menu, false);
    expect(menu.querySelector('#acme-sb button[data-nsp-switcher-favorite-toggle="1"]')).toBeNull();
    expect(menu.querySelector('#acme-sb [data-nsp-account-badge="1"]')?.textContent).toBe('SB_1');
  });

  it('can open the popover with all sections collapsed by default', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-sb', '1300000_SB1', 'Acme Sandbox', 'SB1')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-collapsed',
    });

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:false');
    expectSwitchSummary(menu, false);
    expectItemHidden(menu, 'role-admin');
    expectItemHidden(menu, 'role-controller');
    expectItemHidden(menu, 'acme-sb');
    expectItemHidden(menu, 'beta');
  });

  it('opens favorite account groups while keeping non-favorites behind Other accounts', async () => {
    const base = createDefaultAccountSwitcherGroupingConfig();
    setStoredGroupingConfig({
      ...base,
      favorites: ['account-99999'],
      roots: {
        'account-88888': 'Gamma Account',
        'account-99999': 'Beta Account',
      },
    });
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'favorites-open',
    });

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectSwitchSummary(menu, true);
    expectItemVisible(menu, 'role-admin');
    expectItemVisible(menu, 'beta');
    expectItemHidden(menu, 'gamma');
    expect(childSummary(menu)).toContain('bucket:Other accounts expanded:false');
  });

  it('can open the popover fully expanded by default', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-sb', '1300000_SB1', 'Acme Sandbox', 'SB1')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-expanded',
    });

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectSwitchSummary(menu, true);
    expectItemVisible(menu, 'role-admin');
    expectItemVisible(menu, 'acme-sb');
    expectItemVisible(menu, 'beta');
    expectItemVisible(menu, 'gamma');
  });

  it('lets an active search reveal matching entries even when all sections default collapsed', async () => {
    const menu = setPopoverFixture(
      `
        ${roleItem('role-admin', 'Administrator')}
        ${nativeSwitchHeader()}
        ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
        ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      `,
      { search: true },
    );
    document.querySelector<HTMLInputElement>('#role-search')!.value = 'Beta';

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-collapsed',
    });

    expectSwitchSummary(menu, true);
    expectItemHidden(menu, 'role-admin');
    expectItemVisible(menu, 'beta');
  });

  it('keeps the current My Roles bucket visible in current-context mode', async () => {
    setStoredGroupingConfig({
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-1300000': 'default' },
    });
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('acme-sb', 'Acme Sandbox', 'Sandbox')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl');

    expect(childSummary(grid)).toContain('bucket:Current account expanded:true');
    expect(childSummary(grid)).toContain('bucket:Other accounts expanded:false');
    expectItemVisible(grid, 'acme-prod');
    expectItemVisible(grid, 'acme-sb');
    expectItemHidden(grid, 'beta');
  });

  it('renders each My Roles bucket once across separate Redwood grid segments', async () => {
    document.body.innerHTML = `
      <script id="data_accounts" type="application/json">
        {"allAccounts":[
          {"accountName":"Acme Production","accountType":"Production","accountId":"1300000"},
          {"accountName":"Beta Account","accountType":"Production","accountId":"99999"},
          {"accountName":"TSTDRV 3050000","accountType":"TSTDRV","accountId":"TD3050000"}
        ]}
      </script>
      <div data-widget="GridSegment"><div class="rows">
        ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      </div></div>
      <div data-widget="GridSegment"><div class="rows">
        ${myRolesRow('beta', 'Beta Account', 'Production')}
        ${myRolesRow('test-drive', 'TSTDRV 3050000', 'TSTDRV')}
      </div></div>`;

    await enableAt('https://1300000.app.netsuite.com/app/login/secure/myroles/myroles.nl');

    const bucketLabels = Array.from(document.querySelectorAll<HTMLElement>(
      'div[data-nsp-switcher-header-kind="bucket"] button[data-nsp-switcher-collapse-toggle="1"]',
    )).map((button) => normalizeSummaryText(button.textContent));
    expect(bucketLabels.filter((label) => label === 'Current account')).toHaveLength(1);
    expect(bucketLabels.filter((label) => label === 'Other accounts')).toHaveLength(1);
    expect(new Set(bucketLabels).size).toBe(bucketLabels.length);
  });

  it('replaces the virtual Redwood account grid with a stable embedded-data view', async () => {
    setStoredGroupingConfig({
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-1300000': 'default' },
    });
    document.body.innerHTML = `
      <script id="data_accounts" type="application/json">
        {"allAccounts":[
          {"accountName":"Acme Production","accountType":"Production","accountId":"1300000","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000"},
          {"accountName":"Beta Account","accountType":"Production","accountId":"99999","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=99999"},
          {"accountName":"Beta Sandbox","accountType":"Sandbox","accountId":"99999_SB1","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=99999_SB1"}
        ]}
      </script>
      <div data-widget="GridView" style="height: 5000px">
        <div class="grid-viewport" style="height: 5000px">
          <div data-widget="GridSegment" style="position: absolute; top: 39px; height: 5000px">
            <div id="virtual-rows" style="position: absolute; height: 5000px">
              ${myRolesRow('acme-prod', 'Acme Production', 'Production').replace(
                'id="acme-prod"',
                'id="acme-prod" style="position: absolute; top: 0px"',
              )}
              <div data-widget="NativeGridSpacer"></div>
              ${myRolesRow('beta', 'Beta Account', 'Production').replace(
                'id="beta"',
                'id="beta" style="position: absolute; top: 2400px"',
              )}
              ${myRolesRow('beta-sb', 'Beta Sandbox', 'Sandbox').replace(
                'id="beta-sb"',
                'id="beta-sb" style="position: absolute; top: 2442px"',
              )}
            </div>
          </div>
        </div>
      </div>`;

    await enableAt('https://1300000.app.netsuite.com/app/login/secure/myroles/myroles.nl');

    const host = document.querySelector<HTMLElement>('#nsp-role-account-myroles-accounts')!;
    expect(host).toBeTruthy();
    expect(document.querySelector('[data-widget="GridView"]')?.getAttribute(
      'data-nsp-role-account-myroles-native-grid',
    )).toBe('1');
    expect(host.querySelectorAll('.nsp-myroles-account-row')).toHaveLength(3);
    expect(getComputedStyle(host.querySelector<HTMLElement>('.nsp-myroles-account-row')!).gridTemplateColumns)
      .toContain('minmax(0, 1fr) auto auto auto');
    expect(host.querySelector<HTMLAnchorElement>('a[href*="company=99999"]')?.textContent).toBe(
      'Beta Account',
    );

    const labels = Array.from(host.querySelectorAll<HTMLButtonElement>(
      'div[data-nsp-switcher-header-kind="bucket"] button[data-nsp-switcher-collapse-toggle="1"]',
    )).map((button) => normalizeSummaryText(button.textContent));
    expect(labels.slice(0, 2)).toEqual(['Current account', 'Other accounts']);
    expect(labels.filter((label) => label === 'Other accounts')).toHaveLength(1);
    expect(host.querySelector<HTMLButtonElement>(
      'button[data-nsp-switcher-group="account-99999"]',
    )?.textContent).toContain('Beta Account');

    accountSwitcherCollapseEntry.onPageLoad?.({
      url: 'https://1300000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
      settings: {},
    });
    await waitForCollapsePass();
    expect(document.querySelectorAll(
      '#nsp-role-account-myroles-accounts [data-nsp-switcher-group-header="1"]',
    ).length).toBeGreaterThan(0);
    expect(getComputedStyle(document.querySelector('#nsp-role-account-myroles-accounts')!).overflow).toBe(
      'visible',
    );
  });

  it('uses account aliases on My Roles and still searches the original NetSuite names', async () => {
    const config = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      accountAliases: { '99999_SB1': 'Beta UAT' },
      accountFamilyAliases: { 'account-99999': 'Beta Short' },
    };
    setStoredGroupingConfig(config);
    document.body.innerHTML = `
      <script id="data_accounts" type="application/json">
        {"allAccounts":[
          {"accountName":"Acme Production","accountType":"Production","accountId":"1300000","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000"},
          {"accountName":"Beta Legal Production Name","accountType":"Production","accountId":"99999","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=99999"},
          {"accountName":"Beta Legal Sandbox Name","accountType":"Sandbox","accountId":"99999_SB1","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=99999_SB1"}
        ]}
      </script>
      <div data-widget="GridView">${myRolesRow('acme-prod', 'Acme Production', 'Production')}</div>`;

    await enableAt('https://1300000.app.netsuite.com/app/login/secure/myroles/myroles.nl');

    const host = document.querySelector<HTMLElement>('#nsp-role-account-myroles-accounts')!;
    expect(Array.from(host.querySelectorAll('.nsp-myroles-account-link')).map((node) => node.textContent))
      .toEqual(['Acme Production', 'Beta Short_PROD', 'Beta UAT']);

    const search = document.querySelector<HTMLInputElement>('[data-nsp-role-account-myroles-search-input="1"]')!;
    search.value = 'Beta Legal Sandbox Name';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await waitForCollapsePass();
    expect(host.querySelectorAll('.nsp-myroles-account-link')).toHaveLength(1);
    expect(host.querySelector('.nsp-myroles-account-link')?.textContent).toBe('Beta UAT');
  });

  it('orders My Roles account variants as PROD, RP, SB1, RP1, SB2', async () => {
    document.body.innerHTML = `
      <script id="data_accounts" type="application/json">
        {"allAccounts":[
          {"accountName":"Acme SB2","accountType":"Sandbox","accountId":"1300000_SB2","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000_SB2"},
          {"accountName":"Acme RP1","accountType":"Release Preview","accountId":"1300000_SB1_RP","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000_SB1_RP"},
          {"accountName":"Acme SB1","accountType":"Sandbox","accountId":"1300000_SB1","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000_SB1"},
          {"accountName":"Acme Production","accountType":"Production","accountId":"1300000","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000"},
          {"accountName":"Acme RP","accountType":"Release Preview","accountId":"1300000_RP","changeAccountUrl":"/app/login/secure/changeaccount.nl?company=1300000_RP"}
        ]}
      </script>
      <div data-widget="GridView">${myRolesRow('acme-prod', 'Acme Production', 'Production')}</div>`;

    await enableAt('https://99999.app.netsuite.com/app/login/secure/myroles/myroles.nl');

    expect(Array.from(document.querySelectorAll<HTMLElement>(
      '#nsp-role-account-myroles-accounts .nsp-myroles-account-id',
    )).map((node) => node.textContent)).toEqual([
      '1300000',
      '1300000_RP',
      '1300000_SB1',
      '1300000_SB1_RP',
      '1300000_SB2',
    ]);
  });

  it('adds one My Roles search and reveals matching collapsed accounts', async () => {
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('acme-sb', 'Acme Sandbox', 'Sandbox')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl');
    const search = document.querySelector<HTMLInputElement>('[data-nsp-role-account-myroles-search-input="1"]')!;
    expect(search).toBeTruthy();
    expect(document.querySelectorAll('[data-nsp-role-account-myroles-search-input="1"]')).toHaveLength(1);

    search.value = '99999';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await waitForCollapsePass();

    expectItemHidden(grid, 'acme-prod');
    expectItemHidden(grid, 'acme-sb');
    expectItemVisible(grid, 'beta');
    expect(grid.querySelectorAll('[data-nsp-switcher-group-header="1"]')).toHaveLength(0);
  });

  it('does not annotate the native role popover when owned only for My Roles', async () => {
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
    `);
    grid.insertAdjacentHTML('afterend', `
      <div data-widget="Popover" role="dialog">
        <div data-widget="Menu" id="native-role-menu-on-myroles">
          ${roleItem('role-admin', 'Administrator')}
          ${nativeSwitchHeader()}
          ${accountItem('beta-popover', '99999', 'Beta Account', 'PROD')}
        </div>
      </div>
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl', {
      __canonicalMyRolesOnly: true,
    });

    expect(grid.querySelectorAll('[data-nsp-switcher-group-header="1"]').length).toBeGreaterThan(0);
    expect(document.querySelector('#native-role-menu-on-myroles [data-nsp-switcher-group-header="1"]')).toBeNull();
    expect(document.querySelector('#native-role-menu-on-myroles [data-nsp-switcher-group]')).toBeNull();
  });

  it('can collapse all My Roles buckets by default', async () => {
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('acme-sb', 'Acme Sandbox', 'Sandbox')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-collapsed',
    });

    expect(childSummary(grid)).toContain('bucket:Current account expanded:false');
    expect(childSummary(grid)).toContain('bucket:Other accounts expanded:false');
    expectItemHidden(grid, 'acme-prod');
    expectItemHidden(grid, 'acme-sb');
    expectItemHidden(grid, 'beta');
  });

  it('opens My Roles favorites while keeping non-favorites collapsed', async () => {
    const base = createDefaultAccountSwitcherGroupingConfig();
    setStoredGroupingConfig({
      ...base,
      favorites: ['account-99999'],
      roots: {
        'account-88888': 'Gamma Account',
        'account-99999': 'Beta Account',
      },
    });
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
      ${myRolesRow('gamma', 'Gamma Account', 'Production')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'favorites-open',
    });

    expect(childSummary(grid)).toContain('bucket:Current account expanded:true');
    expect(childSummary(grid)).toContain('bucket:Other accounts expanded:true');
    expectItemVisible(grid, 'acme-prod');
    expectItemVisible(grid, 'beta');
    expectItemHidden(grid, 'gamma');
  });

  it('can open all My Roles buckets by default', async () => {
    const grid = setMyRolesFixture(`
      ${myRolesRow('acme-prod', 'Acme Production', 'Production')}
      ${myRolesRow('acme-sb', 'Acme Sandbox', 'Sandbox')}
      ${myRolesRow('beta', 'Beta Account', 'Production')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/myroles.nl', {
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-expanded',
    });

    expect(childSummary(grid)).toContain('bucket:Current account expanded:true');
    expect(childSummary(grid)).toContain('bucket:Other accounts expanded:true');
    expectItemVisible(grid, 'acme-prod');
    expectItemVisible(grid, 'acme-sb');
    expectItemVisible(grid, 'beta');
  });

  it('keeps Redwood popover width stable between collapsed and expanded states', async () => {
    const menu = setRedwoodPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-sb', '1300000_SB1', 'Acme Sandbox', 'SB1')}
      ${accountItem('long-other', '99999', 'Very Long Customer Account Name For Width Stabilization', 'PROD')}
    `);
    const popover = document.querySelector<HTMLElement>('#redwood-popover')!;
    const scrollPanel = document.querySelector<HTMLElement>('#redwood-popover [data-widget="ScrollPanel"]')!;

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    const collapsedWidth = popover.style.width;
    expect(collapsedWidth).toMatch(/px$/);
    expect(popover.getAttribute('data-nsp-switcher-stable-width')).toBeTruthy();
    expect(scrollPanel.style.maxHeight).toMatch(/px$/);
    const collapsedHeight = scrollPanel.style.maxHeight;

    await expandOtherAccounts(menu);

    expect(popover.style.width).toBe(collapsedWidth);
    expect(popover.style.minWidth).toBe(collapsedWidth);
    expect(popover.style.maxWidth).toBe(collapsedWidth);
    expect(scrollPanel.style.maxHeight).toMatch(/px$/);
    expect(Number.parseInt(scrollPanel.style.maxHeight, 10)).toBeGreaterThanOrEqual(
      Number.parseInt(collapsedHeight, 10),
    );
  });

  it('restores stable Redwood popover width after a native late style rewrite', async () => {
    const menu = setRedwoodPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-sb', '1300000_SB1', 'Acme Sandbox', 'SB1')}
      ${accountItem('long-other', '99999', 'Very Long Customer Account Name For Width Stabilization', 'PROD')}
    `);
    const popover = document.querySelector<HTMLElement>('#redwood-popover')!;

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    const stableWidth = popover.style.width;
    expect(stableWidth).toMatch(/px$/);
    expect(popover.style.getPropertyValue('--nsp-switcher-stable-width')).toBe(stableWidth);

    await new Promise((resolve) => setTimeout(resolve, 220));
    popover.style.width = '313px';
    popover.style.minWidth = '188px';
    popover.style.maxWidth = '';

    await waitForCollapsePass();
    await new Promise((resolve) => setTimeout(resolve, 120));

    expect(popover.style.width).toBe(stableWidth);
    expect(popover.style.minWidth).toBe(stableWidth);
    expect(popover.style.maxWidth).toBe(stableWidth);
    expect(visibleLinkedItemIds(menu)).toEqual(['role-admin', 'role-controller', 'acme-sb']);
  });

  it('shows production and sibling sandboxes when the current account is a sandbox', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('acme-sb1', '1300000_SB1', 'Acme Sandbox 1', 'SB1')}
      ${accountItem('acme-sb2', '1300000_SB2', 'Acme Sandbox 2', 'SB2')}
      ${accountItem('acme-rp', '1300000_RP', 'Acme Release Preview', 'RP')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://1300000-sb1.app.netsuite.com/app/center/card.nl');

    expect(visibleLinkedItemIds(menu)).toEqual(['role-admin', 'acme-prod', 'acme-rp', 'acme-sb2']);
    expectItemHidden(menu, 'acme-sb1');
    expectItemHidden(menu, 'beta');
    expectSwitchSummary(menu, false);
  });

  it('treats td demo hosts and numeric account links as the same current account', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('current-demo', '3050000', 'Example Company - PSDemo', 'DM')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://td3050000.app.netsuite.com/app/center/card.nl');

    expect(visibleLinkedItemIds(menu)).toEqual(['role-admin', 'role-controller']);
    expectItemHidden(menu, 'current-demo');
    expectItemHidden(menu, 'beta');
    expect(childSummary(menu)).not.toContain('bucket:Current account expanded:true');
    expect(childSummary(menu)).not.toContain('group:3050000 expanded:true');
    expectSwitchSummary(menu, false);
  });

  it('inserts a compact fallback Switch expander when no native header is detected', async () => {
    const menu = setPopoverFixture(`
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    expect(childSummary(menu)).toContain('bucket:Switch to another account expanded:false');
    const fallbackToggle = getOtherAccountsToggle(menu);
    fallbackToggle.querySelector<HTMLButtonElement>('button')?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    await waitForCollapsePass();

    expect(childSummary(menu)).toContain('bucket:Switch to another account expanded:true');
    expectItemHidden(menu, 'acme-prod');
    expectItemVisible(menu, 'beta');
    expect(menu.querySelector('[data-nsp-switcher-other-accounts-empty="1"]')).toBeNull();
  });

  it('shows all other account groups when there are no favorites', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    const nativeToggle = getOtherAccountsToggle(menu);
    expect(nativeToggle.getAttribute('data-nsp-switcher-other-accounts-summary')).toBe('Click to expand');
    expect(nativeToggle.getAttribute('aria-label')).toBe('Expand Switch to another account');

    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    nativeToggle.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);

    nativeToggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();

    expectSwitchSummary(menu, true);
    expect(nativeToggle.getAttribute('data-nsp-switcher-other-accounts-summary')).toBe('2 shown');
    expect(nativeToggle.getAttribute('aria-label')).toBe('Collapse Switch to another account');
    expect(menu.querySelector('[data-nsp-switcher-other-accounts-empty="1"]')).toBeNull();
    expectItemVisible(menu, 'beta');
    expectItemVisible(menu, 'gamma');
  });

  it('keeps Default grouped while rendering non-Default categories as flat rows', async () => {
    const base = createDefaultAccountSwitcherGroupingConfig();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...base,
      bucketAssignments: {
        'account-6396241': 'demo',
      },
      bucketOrder: ['demo', 'default'],
      labels: {
        ...base.labels,
        demo: 'Demo',
      },
      roots: {
        'account-6396241': 'Demo Account',
        'account-99999': 'Default Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('demo', '6396241', 'Demo Account', 'QA')}
      ${accountItem('default-prod', '99999', 'Default Account', 'PROD')}
      ${accountItem('default-sb', '99999_SB1', 'Default Account SB1', 'SB1')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    expect(childSummary(menu)).toContain('bucket:Demo expanded:true');
    expect(childSummary(menu)).not.toContain('group:Demo Account expanded:true');
    expect(childSummary(menu)).toContain('bucket:Default expanded:true');
    expect(childSummary(menu)).toContain('group:Default Account expanded:true');
    expect(menu.querySelector('#demo button[data-nsp-switcher-inline-favorite="1"]')).toBeInstanceOf(HTMLButtonElement);
  });

  it('keeps a real group button connected through pointer down and expands it on click', async () => {
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      roots: {
        'account-99999': 'Beta Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta-prod', '99999', 'Beta Account', 'PROD')}
      ${accountItem('beta-sb', '99999_SB1', 'Beta Account Sandbox', 'SB1')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    const collapseButton = getGroupToggle(menu, 'account-99999');
    collapseButton.click();
    await waitForCollapsePass();
    expect(getGroupToggle(menu, 'account-99999').isConnected).toBe(true);
    expectItemHidden(menu, 'beta-prod');
    expectItemHidden(menu, 'beta-sb');

    const expandButton = getGroupToggle(menu, 'account-99999');
    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    expandButton.dispatchEvent(mouseDown);

    expect(mouseDown.defaultPrevented).toBe(true);
    expect(expandButton.isConnected).toBe(true);
    expectItemHidden(menu, 'beta-prod');
    expectItemHidden(menu, 'beta-sb');

    expandButton.click();
    await waitForCollapsePass();

    expect(getGroupToggle(menu, 'account-99999').isConnected).toBe(true);
    expectItemVisible(menu, 'beta-prod');
    expectItemVisible(menu, 'beta-sb');
    expect(getGroupToggle(menu, 'account-99999').getAttribute('aria-expanded')).toBe('true');
  });

  it('restores expanded account rows when the native popover hides them after rendering', async () => {
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      roots: {
        'account-99999': 'Beta Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta-prod', '99999', 'Beta Account', 'PROD')}
      ${accountItem('beta-sb', '99999_SB1', 'Beta Account Sandbox', 'SB1')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    const betaProd = menu.querySelector<HTMLElement>('#beta-prod')!;
    const betaSb = menu.querySelector<HTMLElement>('#beta-sb')!;
    betaProd.style.display = 'none';
    betaSb.style.display = 'none';
    await waitForCollapsePass();

    expectItemVisible(menu, 'beta-prod');
    expectItemVisible(menu, 'beta-sb');
    expect(getGroupToggle(menu, 'account-99999').getAttribute('aria-expanded')).toBe('true');
  });

  it('shows configured favorites and keeps non-favorites behind a secondary expander', async () => {
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      favorites: ['account-99999'],
      roots: {
        'account-99999': 'Beta Account',
        'account-88888': 'Gamma Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    expectItemVisible(menu, 'beta');
    expectItemHidden(menu, 'gamma');
    expect(childSummary(menu)).toContain('bucket:Other accounts expanded:false');
    const favoriteButton = menu.querySelector<HTMLButtonElement>(
      'button[data-nsp-switcher-favorite-toggle="1"][data-nsp-switcher-group="account-99999"]',
    );
    expect(favoriteButton?.getAttribute('aria-pressed')).toBe('true');

    const otherAccountsButton = getBucketHeader(menu, '__other-accounts-non-favorites__');
    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    otherAccountsButton.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    otherAccountsButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();

    expect(childSummary(menu)).toContain('bucket:Other accounts expanded:true');
    expectItemVisible(menu, 'gamma');
  });

  it('reveals non-favorite groups during search and persists a live favorite toggle', async () => {
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      favorites: ['account-88888'],
      roots: {
        'account-88888': 'Gamma Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(
      `
        ${roleItem('role-admin', 'Administrator')}
        ${nativeSwitchHeader()}
        ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
        ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
        ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
      `,
      { search: true },
    );

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);
    expectItemHidden(menu, 'role-admin');
    expectItemHidden(menu, 'beta');

    const search = document.querySelector<HTMLInputElement>('#role-search')!;
    search.value = 'beta';
    search.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitForCollapsePass();

    expectItemHidden(menu, 'role-admin');
    expectItemVisible(menu, 'beta');
    expectItemHidden(menu, 'gamma');
    const favoriteButton = menu.querySelector<HTMLButtonElement>(
      'button[data-nsp-switcher-favorite-toggle="1"][data-nsp-switcher-group="account-99999"]',
    );
    expect(favoriteButton?.getAttribute('aria-pressed')).toBe('false');

    favoriteButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();
    await Promise.resolve();

    expect(browserMock.storage.local.set).toHaveBeenCalled();
    const setPayload = browserMock.storage.local.set.mock.calls.at(-1)?.[0] as any;
    const savedJson = setPayload.featureSettings['role-account-switcher'].configJson;
    expect(JSON.parse(savedJson).favorites).toContain('account-99999');
  });

  it('keeps flat-row favorite controls stable through pointer down and persists on click', async () => {
    const base = createDefaultAccountSwitcherGroupingConfig();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...base,
      bucketAssignments: {
        'account-99999': 'demo',
      },
      labels: {
        ...base.labels,
        demo: 'Demo',
      },
      roots: {
        'account-99999': 'Beta Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    const favoriteButton = menu.querySelector<HTMLButtonElement>(
      '#beta button[data-nsp-switcher-inline-favorite="1"][data-nsp-switcher-group="account-99999"]',
    );
    expect(favoriteButton?.getAttribute('aria-pressed')).toBe('false');

    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    favoriteButton?.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    favoriteButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();
    await Promise.resolve();

    const setPayload = browserMock.storage.local.set.mock.calls.at(-1)?.[0] as any;
    const savedJson = setPayload.featureSettings['role-account-switcher'].configJson;
    expect(JSON.parse(savedJson).favorites).toContain('account-99999');
  });

  it('collapses current roles while other accounts are expanded and lets the user reopen them', async () => {
    const menu = setPopoverFixture(`
      <div data-widget="MenuGroup" id="role-group">
        ${roleItem('role-admin', 'Administrator')}
        ${roleItem('role-controller', 'Controller')}
      </div>
      <div id="native-current-title">EXAMPLE COMPANY - PSDEMO</div>
      <input id="native-search" type="search" placeholder="Search roles/accounts..." />
      <div data-widget="MenuGroup" id="account-group">
        ${nativeSwitchHeader()}
        ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
        ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      </div>
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectItemVisible(menu, 'role-admin');
    expectItemVisible(menu, 'role-controller');

    await expandOtherAccounts(menu);

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:false');
    expectItemHidden(menu, 'role-admin');
    expectItemHidden(menu, 'role-controller');

    const currentRolesButton = getBucketHeader(menu, '__current-roles__');
    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    currentRolesButton.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    currentRolesButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();

    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectItemVisible(menu, 'role-admin');
    expectItemVisible(menu, 'role-controller');
  });

  it('reopens the popover in current roles mode instead of restoring expanded other accounts', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${roleItem('role-controller', 'Controller')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);
    const trigger = document.createElement('button');
    trigger.id = 'role-trigger';
    trigger.setAttribute('aria-label', 'Change Role');
    document.body.appendChild(trigger);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    expectSwitchSummary(menu, true);
    expect(childSummary(menu)).toContain('bucket:Current roles expanded:false');

    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitForCollapsePass();

    expectSwitchSummary(menu, false);
    expect(childSummary(menu)).toContain('bucket:Current roles expanded:true');
    expectItemVisible(menu, 'role-admin');
    expectItemVisible(menu, 'role-controller');
    expectItemHidden(menu, 'beta');
  });

  it('keeps the widest observed popover width while toggling account sections', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);
    const popover = menu.closest<HTMLElement>('div[data-widget="Popover"]')!;
    popover.setAttribute('data-nsp-switcher-stable-width', '560');

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    expect(popover.style.width).toBe('560px');
    expect(popover.style.minWidth).toBe('560px');
    expect(popover.style.maxWidth).toBe('560px');
  });

  it('locks Redwood popover width while leaving scroll panels to their native sizing', async () => {
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="ScrollPanel" id="redwood-scroll-panel">
          <div data-widget="Menu" id="role-menu">
            ${roleItem('role-admin', 'Administrator')}
            ${nativeSwitchHeader()}
            ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
            ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
          </div>
        </div>
      </div>
    `;
    const popover = document.querySelector<HTMLElement>('div[data-widget="Popover"]')!;
    const scrollPanel = document.querySelector<HTMLElement>('#redwood-scroll-panel')!;
    popover.setAttribute('data-nsp-switcher-stable-width', '560');

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');

    expect(popover.style.width).toBe('560px');
    expect(popover.style.minWidth).toBe('560px');
    expect(popover.style.maxWidth).toBe('560px');
    expect(popover.style.getPropertyValue('scrollbar-gutter')).toBe('');
    expect(scrollPanel.style.width).toBe('');
    expect(scrollPanel.style.minWidth).toBe('');
    expect(scrollPanel.style.maxWidth).toBe('');
    expect(scrollPanel.style.overflowX).toBe('');
    expect(scrollPanel.style.overflowY).toBe('');
    expect(scrollPanel.style.getPropertyValue('scrollbar-gutter')).toBe('');
  });

  it('ignores native Redwood scroll button mutations at scroll bounds', async () => {
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="ScrollPanel" id="redwood-scroll-panel">
          <div data-widget="Menu" id="role-menu">
            ${roleItem('role-admin', 'Administrator')}
            ${nativeSwitchHeader()}
            ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
            ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
            ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
          </div>
        </div>
      </div>
    `;
    const menu = document.querySelector<HTMLElement>('#role-menu')!;
    const scrollPanel = document.querySelector<HTMLElement>('#redwood-scroll-panel')!;

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);
    await new Promise((resolve) => setTimeout(resolve, 260));
    await waitForCollapsePass();

    const firstHeader = menu.querySelector<HTMLElement>('div[data-nsp-switcher-group-header="1"]');
    expect(firstHeader).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 220));

    const scrollButton = document.createElement('div');
    scrollButton.setAttribute('data-widget', 'ScrollButton');
    scrollButton.setAttribute('data-direction', 'up');
    scrollButton.innerHTML = '<button data-widget="Button" aria-label="scroll up"></button>';
    scrollPanel.appendChild(scrollButton);
    scrollButton.setAttribute('style', 'display: none;');

    await waitForCollapsePass();

    expect(firstHeader!.isConnected).toBe(true);
    expect(menu.querySelector<HTMLElement>('div[data-nsp-switcher-group-header="1"]')).toBe(firstHeader);
  });

  it('keeps existing popover headers when Redwood repositions an already rendered popover', async () => {
    const menu = setPopoverFixture(`
      <div data-widget="MenuItem" id="my-roles">
        <a href="/app/center/myroles.nl">View My Roles</a>
      </div>
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      ${accountItem('gamma', '88888', 'Gamma Account', 'PROD')}
    `);
    const popover = menu.closest<HTMLElement>('div[data-widget="Popover"]')!;

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);
    await new Promise((resolve) => setTimeout(resolve, 260));
    await waitForCollapsePass();

    const firstHeader = menu.querySelector<HTMLElement>('div[data-nsp-switcher-group-header="1"]');
    expect(firstHeader).toBeTruthy();

    popover.setAttribute('style', 'left: 10px; top: 10px;');

    await waitForCollapsePass();

    expect(firstHeader!.isConnected).toBe(true);
    expect(menu.querySelector<HTMLElement>('div[data-nsp-switcher-group-header="1"]')).toBe(firstHeader);
  });

  it('does not mutate a native popover from delayed sizing work after disable', async () => {
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
    `);
    const popover = menu.closest<HTMLElement>('div[data-widget="Popover"]')!;

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);
    popover.setAttribute('style', 'left: 10px; top: 10px;');
    accountSwitcherCollapseEntry.onDisable?.({ url: 'https://1300000.app.netsuite.com/app/center/card.nl' });
    const styleAfterDisable = popover.getAttribute('style');

    await new Promise((resolve) => setTimeout(resolve, 120));

    expect(popover.getAttribute('style')).toBe(styleAfterDisable);
    expect(document.documentElement.hasAttribute('data-nsp-switcher-collapse-active')).toBe(false);
    expect(menu.querySelector('[data-nsp-switcher-group-owner="collapse"]')).toBeNull();
  });

  it('recovers when Redwood account rows arrive after the first popover passes', async () => {
    const menu = setPopoverFixture(`
      <div data-widget="MenuItem" id="my-roles">
        <a href="/app/center/myroles.nl">View My Roles</a>
      </div>
      ${roleItem('role-admin', 'Administrator')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    expect(menu.querySelector<HTMLElement>('[data-nsp-switcher-other-accounts-toggle="1"]')).toBeNull();

    menu.insertAdjacentHTML(
      'beforeend',
      `
        ${nativeSwitchHeader()}
        ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
        ${accountItem('acme-sb1', '1300000_SB1', 'Acme Sandbox', 'SB1')}
        ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      `,
    );

    await new Promise((resolve) => setTimeout(resolve, 820));
    await waitForCollapsePass();

    expect(menu.querySelector<HTMLElement>('[data-nsp-switcher-other-accounts-toggle="1"]')).toBeTruthy();
    expectItemVisible(menu, 'acme-sb1');
    expectItemHidden(menu, 'beta');
  });

  it('uses bounded startup recovery passes when native mutations are missed', async () => {
    const NativeMutationObserver = globalThis.MutationObserver;
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );

    try {
      await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
      const menu = setPopoverFixture(`
        ${roleItem('role-admin', 'Administrator')}
        ${nativeSwitchHeader()}
        ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
        ${accountItem('acme-sb1', '1300000_SB1', 'Acme Sandbox', 'SB1')}
        ${accountItem('beta', '99999', 'Beta Account', 'PROD')}
      `);

      await new Promise((resolve) => setTimeout(resolve, 900));
      await waitForCollapsePass();

      expect(menu.querySelector<HTMLElement>('[data-nsp-switcher-other-accounts-toggle="1"]')).toBeTruthy();
      expectItemVisible(menu, 'acme-sb1');
      expectItemHidden(menu, 'beta');
    } finally {
      vi.stubGlobal('MutationObserver', NativeMutationObserver);
    }
  });

  it('honors configured bucket order including Default under expanded other accounts', async () => {
    const base = createDefaultAccountSwitcherGroupingConfig();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...base,
      bucketAssignments: {
        'account-6396241': 'demo',
        'account-715490': 'acs',
      },
      bucketOrder: ['demo', 'default', 'acs'],
      favorites: ['account-6396241', 'account-99999', 'account-715490'],
      labels: {
        ...base.labels,
        acs: 'ACS',
        demo: 'Demo',
      },
      roots: {
        'account-6396241': 'Demo Account',
        'account-99999': 'Default Account',
        'account-715490': 'ACS Account',
      },
    };
    setStoredGroupingConfig(config);
    const menu = setPopoverFixture(`
      ${roleItem('role-admin', 'Administrator')}
      ${nativeSwitchHeader()}
      ${accountItem('acme-prod', '1300000', 'Acme Production', 'PROD')}
      ${accountItem('demo', '6396241', 'Demo Account', 'QA')}
      ${accountItem('default-account', '99999', 'Default Account', 'PROD')}
      ${accountItem('acs', '715490', 'ACS Account', 'PROD')}
    `);

    await enableAt('https://1300000.app.netsuite.com/app/center/card.nl');
    await expandOtherAccounts(menu);

    await vi.waitFor(
      () => expect(bucketLabels(menu)).toEqual(['Demo', 'Default', 'ACS']),
      { timeout: 5_000 },
    );
    expectItemVisible(menu, 'demo');
    expectItemVisible(menu, 'default-account');
    expectItemVisible(menu, 'acs');
  });
});
