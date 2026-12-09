// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({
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

import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import accountSwitcherGroupingEntry from '../src/modules/account-switcher-grouping/module.entry';
import { accountSwitcherGroupingManifest } from '../src/modules/account-switcher-grouping/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  createDefaultAccountSwitcherGroupingConfig,
  getBucketDisplayMode,
  getAccountSwitcherGroupingConfigFromSettings,
  mergeDetectedAccountSwitcherGroupingConfig,
  orderBucketKeys,
  normalizeAccountAliasKey,
  resolveAccountDisplayLabel,
  toDetectedAccountSwitcherGroup,
  type AccountSwitcherGroupingConfigV1,
} from '../src/modules/account-switcher-grouping/config';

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
let uninstallMutationExecutor: (() => void) | undefined;

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForGroupingPass(): Promise<void> {
  await Promise.resolve();
  await waitForAnimationFrame();
  await waitForAnimationFrame();
}

async function flushAsyncWork(turns = 12): Promise<void> {
  for (let index = 0; index < turns; index += 1) await Promise.resolve();
}

function setPopoverFixture(): HTMLElement {
  document.body.innerHTML = `
    <div data-widget="Popover" role="dialog">
      <div data-widget="Menu" id="role-menu">
        <div data-widget="MenuItem" id="beta">
          <a href="/app/login/secure/changeaccount.nl?company=99999&id=3~ADMIN">Beta Administrator</a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-sb">
          <a href="/app/login/secure/changeaccount.nl?company=12345_SB1&id=3~ADMIN">Fixture Alder Sandbox Administrator</a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-prod">
          <a href="/app/login/secure/changeaccount.nl?company=12345&id=3~ADMIN">Fixture Alder Production Administrator</a>
        </div>
        <div data-widget="MenuItem" id="view-my-roles">
          <a href="/app/center/myroles.nl">View My Roles</a>
        </div>
      </div>
    </div>
  `;

  return document.querySelector<HTMLElement>('#role-menu')!;
}

function setVariantPopoverFixture(): HTMLElement {
  document.body.innerHTML = `
    <div data-widget="Popover" role="dialog">
      <div data-widget="Menu" id="variant-role-menu">
        <div data-widget="MenuItem" id="fixture-alder-sb2">
          <a href="/app/login/secure/changeaccount.nl?company=9900001_SB2">
            Fixture Alder Works, Inc. SB2
            <span>9900001_SB2</span>
            <span>Fixture Analyst</span>
            <span>SB2</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-rp-sb1">
          <a href="/app/login/secure/changeaccount.nl?company=9900001_SB1_RP">
            Fixture Alder Works, Inc. RP sandbox
            <span>9900001_SB1_RP</span>
            <span>Fixture Analyst</span>
            <span>RP_SB1</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-sb1">
          <a href="/app/login/secure/changeaccount.nl?company=9900001_SB1">
            Fixture Alder Works, Inc. Sandbox
            <span>9900001_SB1</span>
            <span>Fixture Analyst</span>
            <span>SB1</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-rp">
          <a href="/app/login/secure/changeaccount.nl?company=9900001_RP">
            Fixture Alder Works, Inc. Release Preview
            <span>9900001_RP</span>
            <span>Fixture Analyst</span>
            <span>RP</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="fixture-alder-prod">
          <a href="/app/login/secure/changeaccount.nl?company=9900001">
            V 9900001
            Fixture Alder Works, Inc.
            <span>9900001</span>
            <span>Fixture Analyst</span>
            <span>PROD</span>
          </a>
        </div>
      </div>
    </div>
  `;

  return document.querySelector<HTMLElement>('#variant-role-menu')!;
}

function childSummary(menu: HTMLElement): string[] {
  return Array.from(menu.children).map((child) => {
    if (child.hasAttribute('data-nsp-switcher-group-header')) {
      const title = child.querySelector('.nsp-account-switcher-group-title')?.textContent ?? child.textContent;
      const meta = child.querySelector('.nsp-account-switcher-group-meta')?.textContent;
      return meta ? `header:${title} (${meta})` : `header:${title}`;
    }
    return child.id || child.textContent?.trim() || child.tagName;
  });
}

describe('account switcher grouping config', () => {
  afterEach(() => {
    accountSwitcherGroupingEntry.onDisable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
    });
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = undefined;
    vi.useRealTimers();
  });

  beforeEach(() => {
    document.documentElement.innerHTML = '';
    document.documentElement.removeAttribute('data-nsp-switcher-collapse-active');
    storageState[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY] = undefined;
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.storage.onChanged.addListener.mockClear();
    browserMock.storage.onChanged.removeListener.mockClear();
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(VISIBLE_RECT);
    const executor = new CollectionStorageMutationExecutor(browserMock.storage.local);
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(
      (mutation) => executor.execute(mutation),
    );
  });

  it('leaves collapse-owned popover state intact when collapse is active', async () => {
    document.documentElement.setAttribute('data-nsp-switcher-collapse-active', '1');
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog" data-nsp-switcher-scroll-hint="1">
        <div data-widget="Menu" id="role-menu">
          <div
            data-nsp-switcher-group-header="1"
            data-nsp-switcher-group-owner="grouping"
          >Stale grouping header</div>
          <div
            data-widget="MenuItem"
            id="beta"
            data-nsp-switcher-group="account-99999"
            data-nsp-switcher-bucket="default"
            style="display: none;"
          >
            <a href="/app/login/secure/changeaccount.nl?company=99999&id=3~ADMIN">Beta Administrator</a>
          </div>
        </div>
      </div>
    `;

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();

    const beta = document.querySelector<HTMLElement>('#beta')!;
    expect(beta.getAttribute('data-nsp-switcher-group')).toBe('account-99999');
    expect(beta.getAttribute('data-nsp-switcher-bucket')).toBe('default');
    expect(beta.style.display).toBe('none');
    expect(document.querySelector('[data-nsp-switcher-group-owner="grouping"]')).toBeNull();
    expect(document.querySelector('[data-nsp-switcher-scroll-hint="1"]')).toBeNull();
  });

  it('groups only the Next host switcher when a Classic document is embedded', async () => {
    setPopoverFixture();
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="Menu">
          <div data-widget="MenuItem" id="embedded-account">
            <a href="/app/login/secure/changeaccount.nl?company=55555">Embedded account</a>
          </div>
        </div>
      </div>
    `;
    const context = {
      settings: {},
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td9900002.app.netsuite.com/next/sales-order/6606',
    };

    accountSwitcherGroupingEntry.onEnable?.(context);
    await waitForGroupingPass();

    expect(document.getElementById('nsp-account-switcher-grouping-style')).toBeTruthy();
    expect(document.querySelector('[data-nsp-switcher-group-owner="grouping"]')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-account-switcher-grouping-style')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-switcher-group-owner="grouping"]')).toBeNull();
    expect(contentDocument.getElementById('embedded-account')?.hasAttribute('data-nsp-switcher-group')).toBe(false);

    accountSwitcherGroupingEntry.onDisable?.(context);
    expect(document.getElementById('nsp-account-switcher-grouping-style')).toBeNull();
  });

  it('declares host-document compatibility for account grouping', () => {
    expect(accountSwitcherGroupingManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(accountSwitcherGroupingManifest.requiredUiCapabilities).toEqual(['host-document']);
  });

  it('parses versioned config JSON from feature settings', () => {
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-12345': 'core' },
      labels: { core: 'Core accounts', other: 'Other', tstdrv: 'Test drives' },
      order: ['account-12345'],
      roots: { 'account-12345': 'Fixture Alder Corporation' },
      singletonAsHeader: false,
      sortAsc: false,
    };

    const parsed = getAccountSwitcherGroupingConfigFromSettings({
      [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify(config),
    });

    expect(parsed).toEqual({
      ...config,
      labels: expect.objectContaining(config.labels),
    });
  });

  it('resolves exact and family account aliases without losing the original fallback', () => {
    const config = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      accountAliases: { '9900003_SB1': 'Fixture Quartz UAT' },
      accountFamilyAliases: { 'account-9900003': 'Fixture Quartz' },
    };

    expect(normalizeAccountAliasKey('9900003-sb1')).toBe('9900003_SB1');
    expect(resolveAccountDisplayLabel(
      config,
      'account-9900003',
      '9900003',
      'Fixture Quartz Integrated Facilities Management',
    )).toBe('Fixture Quartz_PROD');
    expect(resolveAccountDisplayLabel(
      config,
      'account-9900003',
      '9900003_SB1',
      'SB1 - Fixture Quartz Integrated Facilities Management',
    )).toBe('Fixture Quartz UAT');
    expect(resolveAccountDisplayLabel(config, 'account-99999', '99999', 'Original legal name'))
      .toBe('Original legal name');
  });

  it('normalizes alias maps from stored JSON', () => {
    const parsed = getAccountSwitcherGroupingConfigFromSettings({
      [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify({
        ...createDefaultAccountSwitcherGroupingConfig(),
        accountAliases: { '9900003-sb1': '  Fixture Quartz   UAT  ' },
        accountFamilyAliases: { 'account-9900003': '  Fixture Quartz  ' },
      }),
    });

    expect(parsed?.accountAliases).toEqual({ '9900003_SB1': 'Fixture Quartz UAT' });
    expect(parsed?.accountFamilyAliases).toEqual({ 'account-9900003': 'Fixture Quartz' });
  });

  it('normalizes bucket display modes without requiring a schema bump', () => {
    const parsed = getAccountSwitcherGroupingConfigFromSettings({
      [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify({
        ...createDefaultAccountSwitcherGroupingConfig(),
        bucketDisplayModes: {
          Default: 'flat',
          demo: 'grouped',
          invalid: 'nested',
        },
        bucketAssignments: {
          'account-99999': 'Default',
        },
        bucketOrder: ['Default', 'Demo'],
        hiddenBuckets: ['OCI'],
      }),
    });

    expect(parsed).toBeTruthy();
    expect(getBucketDisplayMode(parsed!, 'default')).toBe('flat');
    expect(getBucketDisplayMode(parsed!, 'demo')).toBe('grouped');
    expect(getBucketDisplayMode(parsed!, 'acs')).toBe('flat');
    expect(parsed!.bucketAssignments['account-99999']).toBe('default');
    expect(parsed!.bucketOrder).toEqual(['default', 'demo']);
    expect(parsed!.hiddenBuckets).toEqual(['oci']);
    expect(orderBucketKeys(['demo', 'default', 'acs'], parsed!)).toEqual(['default', 'demo', 'acs']);
    expect(orderBucketKeys(['demo', 'default', 'acs'], createDefaultAccountSwitcherGroupingConfig())).toEqual([
      'default',
      'acs',
      'demo',
    ]);
    expect(parsed!.bucketDisplayModes.invalid).toBeUndefined();
  });

  it('merges detected accounts into a reusable seed without overwriting custom buckets', () => {
    const existing = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-12345': 'core' },
      labels: { core: 'Core accounts', other: 'Other', tstdrv: 'Test drives' },
      order: ['account-12345'],
      roots: { 'account-12345': 'Fixture Alder Corporation' },
    };

    const merged = mergeDetectedAccountSwitcherGroupingConfig(existing, [
      { bucket: 'default', id: 'account-12345', label: 'Detected Fixture Alder' },
      { bucket: 'tstdrv', id: 'tstdrv-9900002', label: 'TSTDRV 9900002' },
    ]);

    expect(merged.roots['account-12345']).toBe('Fixture Alder Corporation');
    expect(merged.bucketAssignments['account-12345']).toBe('core');
    expect(merged.roots['tstdrv-9900002']).toBe('TSTDRV 9900002');
    expect(merged.bucketAssignments['tstdrv-9900002']).toBe('tstdrv');
    expect(merged.order).toEqual(['account-12345', 'tstdrv-9900002']);
  });

  it('uses the best production-like environment label as the detected group name', () => {
    const baseGroup = { key: 'account-12345', label: 'Fixture Alder Account' };
    const candidates = [
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder SB2' }, '12345_SB2'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder RP SB1' }, '12345_SB1_RP'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder SB1' }, '12345_SB1'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder RP' }, '12345_RP'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder PROD' }, '12345'),
    ];

    const merged = mergeDetectedAccountSwitcherGroupingConfig(createDefaultAccountSwitcherGroupingConfig(), candidates);

    expect(merged.roots['account-12345']).toBe('Fixture Alder PROD');
    expect(merged.rootLabelPriorities['account-12345']).toBe(0);
  });

  it('omits a non-finite detected label priority from the mutation payload shape', () => {
    const detected = toDetectedAccountSwitcherGroup({
      key: 'account-12345',
      label: 'Fixture Alder Account',
    });

    expect(detected).toEqual({
      bucket: 'default',
      id: 'account-12345',
      label: 'Fixture Alder Account',
    });
    expect(Object.prototype.hasOwnProperty.call(detected, 'labelPriority')).toBe(false);
  });

  it('uses the production-like label for alphanumeric NetSuite account ids', () => {
    const baseGroup = { key: 'account-fixt68', label: 'Fixture Birch Systems, Inc.' };
    const merged = mergeDetectedAccountSwitcherGroupingConfig(createDefaultAccountSwitcherGroupingConfig(), [
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Birch Systems, Inc. - SB2' }, 'FIXT68_SB2'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Birch Systems, Inc.' }, 'FIXT68'),
    ]);

    expect(merged.roots['account-fixt68']).toBe('Fixture Birch Systems, Inc.');
    expect(merged.rootLabelPriorities['account-fixt68']).toBe(0);
  });

  it('falls back through RP and sandbox labels when no production label is detected', () => {
    const baseGroup = { key: 'account-12345', label: 'Fixture Alder Account' };
    const releasePreview = mergeDetectedAccountSwitcherGroupingConfig(createDefaultAccountSwitcherGroupingConfig(), [
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder SB1' }, '12345_SB1'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder RP' }, '12345_RP'),
    ]);
    const sandbox = mergeDetectedAccountSwitcherGroupingConfig(createDefaultAccountSwitcherGroupingConfig(), [
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder RP SB2' }, '12345_SB2_RP'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder SB2' }, '12345_SB2'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder RP SB1' }, '12345_SB1_RP'),
      toDetectedAccountSwitcherGroup({ ...baseGroup, label: 'Fixture Alder SB1' }, '12345_SB1'),
    ]);

    expect(releasePreview.roots['account-12345']).toBe('Fixture Alder RP');
    expect(releasePreview.rootLabelPriorities['account-12345']).toBe(1);
    expect(sandbox.roots['account-12345']).toBe('Fixture Alder SB1');
    expect(sandbox.rootLabelPriorities['account-12345']).toBe(2);
  });

  it('treats hidden buckets as default during runtime grouping', async () => {
    const menu = setPopoverFixture();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      hiddenBuckets: ['demo'],
    };

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {
        [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify(config),
      },
    });
    await waitForAnimationFrame();

    expect(childSummary(menu)).not.toContain('header:Demo / sandbox (1 entry)');
    expect(menu.querySelector<HTMLElement>('#fixture-alder-sb')?.getAttribute('data-nsp-switcher-bucket')).toBe('default');
  });

  it('keeps generic client sandboxes in the default bucket unless the label is explicitly demo-like', () => {
    expect(toDetectedAccountSwitcherGroup(
      { key: 'account-9900004', label: 'Fixture Juniper Tools and Fixture Quartz Parts, Inc. (SB3)' },
      '9900004_SB3',
    ).bucket).toBe('default');
    expect(toDetectedAccountSwitcherGroup(
      { key: 'account-9900005', label: 'Fixture Rowan Sandbox 3 : UAT' },
      '9900005_SB3',
    ).bucket).toBe('default');
    expect(toDetectedAccountSwitcherGroup(
      { key: 'account-9900006', label: 'Fixture Cedar Services - OPS (SB1)' },
      '9900006_SB1',
    ).bucket).toBe('default');
    expect(toDetectedAccountSwitcherGroup(
      { key: 'account-9900007', label: 'Fixture Cypress Demo - Fixture Example Company UK' },
      'TD9900007',
    ).bucket).toBe('demo');
  });

  it('keeps default grouping behavior when no advanced config is provided', async () => {
    const menu = setPopoverFixture();

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForAnimationFrame();

    expect(childSummary(menu)).toEqual([
      'header:Beta Administrator (1 entry - 99999)',
      'beta',
      'header:Fixture Alder Production Administrator (2 entries - 12345)',
      'fixture-alder-sb',
      'fixture-alder-prod',
      'view-my-roles',
    ]);
    expect(menu.querySelectorAll('[data-nsp-switcher-group-header="1"]')).toHaveLength(2);
  });

  it('persists detected groups through the delayed collection-storage broker', async () => {
    setPopoverFixture();

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();

    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    for (let index = 0; index < 8; index += 1) await Promise.resolve();

    const detectedConfig = storageState[
      ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY
    ] as AccountSwitcherGroupingConfigV1;
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(detectedConfig.roots).toEqual(expect.objectContaining({
      'account-12345': expect.any(String),
      'account-99999': expect.any(String),
    }));
    expect(detectedConfig.order).toEqual(expect.arrayContaining([
      'account-12345',
      'account-99999',
    ]));
  });

  it('persists valid DOM detections when another producer candidate is invalid', async () => {
    const invalidCompany = `A${'B'.repeat(300)}`;
    const longLabel = `Valid account ${'L'.repeat(600)}\u007f`;
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="Menu">
          <div data-widget="MenuItem">
            <a href="/app/login/secure/changeaccount.nl?company=${invalidCompany}">Invalid id</a>
          </div>
          <div data-widget="MenuItem" id="valid-detected-account">
            <a href="/app/login/secure/changeaccount.nl?company=54321_SB999999">placeholder</a>
          </div>
        </div>
      </div>
    `;
    document.querySelector<HTMLElement>('#valid-detected-account a')!.textContent = longLabel;

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    await flushAsyncWork();

    const detectedConfig = storageState[
      ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY
    ] as AccountSwitcherGroupingConfigV1;
    expect(Object.keys(detectedConfig.roots)).toEqual(['account-54321']);
    expect(detectedConfig.roots['account-54321']).toHaveLength(500);
    expect(detectedConfig.roots['account-54321']).not.toContain('\u007f');
    expect(detectedConfig.rootLabelPriorities['account-54321']).toBeUndefined();
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
  });

  it('retries one failed detected-config write once and then succeeds', async () => {
    setPopoverFixture();
    const executor = new CollectionStorageMutationExecutor(browserMock.storage.local);
    let attempts = 0;
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(async (mutation) => {
      if (mutation.type === 'account-grouping.detected-groups-merge') {
        attempts += 1;
        if (attempts === 1) throw new Error('transient storage failure');
      }
      await executor.execute(mutation);
    });

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    await flushAsyncWork();
    expect(attempts).toBe(1);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await new Promise((resolve) => window.setTimeout(resolve, 520));
    await flushAsyncWork();
    expect(attempts).toBe(2);
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(storageState[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]).toBeTruthy();
  });

  it('keeps one retry on its original snapshot while later DOM churn waits in FIFO order', async () => {
    const menu = setPopoverFixture();
    const executor = new CollectionStorageMutationExecutor(browserMock.storage.local);
    const attempts: string[][] = [];
    let activeWrites = 0;
    let maxActiveWrites = 0;
    let rejectFirstAttempt: (() => void) | undefined;
    const firstAttempt = new Promise<void>((_resolve, reject) => {
      rejectFirstAttempt = () => reject(new Error('controlled transient failure'));
    });
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(async (mutation) => {
      if (mutation.type !== 'account-grouping.detected-groups-merge') {
        await executor.execute(mutation);
        return;
      }

      attempts.push(mutation.groups.map((group) => group.id));
      activeWrites += 1;
      maxActiveWrites = Math.max(maxActiveWrites, activeWrites);
      try {
        if (attempts.length === 1) await firstAttempt;
        await executor.execute(mutation);
      } finally {
        activeWrites -= 1;
      }
    });

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    await flushAsyncWork();
    expect(attempts).toHaveLength(1);

    const laterItem = document.createElement('div');
    laterItem.dataset.widget = 'MenuItem';
    laterItem.innerHTML = '<a href="/app/login/secure/changeaccount.nl?company=77777">Later account</a>';
    menu.appendChild(laterItem);
    await waitForGroupingPass();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    await flushAsyncWork();
    expect(attempts).toHaveLength(1);
    expect(maxActiveWrites).toBe(1);

    rejectFirstAttempt?.();
    await flushAsyncWork();
    await new Promise((resolve) => window.setTimeout(resolve, 520));
    await flushAsyncWork(30);

    expect(attempts.length).toBeGreaterThanOrEqual(3);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(attempts[2]).toContain('account-77777');
    expect(maxActiveWrites).toBe(1);
  });

  it('cancels the single detected-config retry when disabled', async () => {
    setPopoverFixture();
    let attempts = 0;
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(async (mutation) => {
      if (mutation.type === 'account-grouping.detected-groups-merge') attempts += 1;
      throw new Error('storage unavailable');
    });

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();
    await new Promise((resolve) => window.setTimeout(resolve, 140));
    await flushAsyncWork();
    expect(attempts).toBe(1);

    accountSwitcherGroupingEntry.onDisable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
    });
    await new Promise((resolve) => window.setTimeout(resolve, 520));
    await flushAsyncWork();

    expect(attempts).toBe(1);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(storageState[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]).toBeUndefined();
  });

  it('applies the detected seed labels to popover grouping when no saved config is provided', async () => {
    const menu = setPopoverFixture();
    storageState[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY] = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      roots: {
        'account-12345': 'Fixture Alder Canonical',
      },
      rootLabelPriorities: {
        'account-12345': 0,
      },
    };

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();

    expect(childSummary(menu).some((entry) => entry.startsWith('header:Fixture Alder Canonical'))).toBe(true);
    expect(childSummary(menu)).not.toContain('header:Fixture Alder Sandbox Administrator (1 entry - 12345)');
  });

  it('uses the highest-priority account variant name and orders variants inside configured popover groups', async () => {
    const menu = setVariantPopoverFixture();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: {
        'account-9900001': 'core',
      },
      labels: {
        core: 'Core accounts',
      },
      sortAsc: true,
    };

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {
        [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify(config),
      },
    });
    await waitForAnimationFrame();

    expect(childSummary(menu)).toEqual([
      'header:Core accounts (5 entries)',
      'header:Fixture Alder Works, Inc. (5 entries - 9900001)',
      'fixture-alder-prod',
      'fixture-alder-rp',
      'fixture-alder-sb1',
      'fixture-alder-rp-sb1',
      'fixture-alder-sb2',
    ]);
  });

  it('omits singleton subgroup headers inside visible buckets while preserving default parents', async () => {
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="Menu" id="mixed-singleton-menu">
          <div data-widget="MenuItem" id="fixture-willow-locale">
            <a href="/app/login/secure/changeaccount.nl?company=9900008">
              Fixture Willow Supply - NSCS Next/Services
              <span>9900008</span>
              <span>Fixture Analyst</span>
              <span>PROD</span>
            </a>
          </div>
          <div data-widget="MenuItem" id="fixture-juniper-sb3">
            <a href="/app/login/secure/changeaccount.nl?company=9900004_SB3">
              Fixture Juniper Tools and Fixture Quartz Parts, Inc. (SB3)
              <span>9900004_SB3</span>
              <span>Fixture Analyst</span>
              <span>SB3</span>
            </a>
          </div>
        </div>
      </div>
    `;
    const menu = document.querySelector<HTMLElement>('#mixed-singleton-menu')!;

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await waitForGroupingPass();

    expect(childSummary(menu)).toEqual([
      'header:NSCS NEXT (1 entry)',
      'fixture-willow-locale',
      'header:Fixture Juniper Tools and Fixture Quartz Parts, Inc. (SB3) (1 entry - 9900004)',
      'fixture-juniper-sb3',
    ]);
  });

  it('renders custom buckets, labels, and grouped account sections from config JSON', async () => {
    const menu = setPopoverFixture();
    const config: AccountSwitcherGroupingConfigV1 = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: {
        'account-12345': 'core',
        'account-99999': 'partners',
      },
      labels: {
        core: 'Core accounts',
        other: 'Other',
        partners: 'Partner accounts',
        tstdrv: 'Test drives',
      },
      roots: {
        'account-12345': 'Fixture Alder Corporation',
        'account-99999': 'Beta Partner',
      },
      singletonAsHeader: false,
      sortAsc: true,
    };

    accountSwitcherGroupingEntry.onEnable?.({
      url: 'https://td9900002.app.netsuite.com/app/center/card.nl',
      settings: {
        [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]: JSON.stringify(config),
      },
    });
    await waitForAnimationFrame();

    expect(childSummary(menu)).toEqual([
      'header:Core accounts (2 entries)',
      'header:Fixture Alder Corporation (2 entries - 12345)',
      'fixture-alder-prod',
      'fixture-alder-sb',
      'header:Partner accounts (1 entry)',
      'header:Beta Partner (1 entry - 99999)',
      'beta',
      'view-my-roles',
    ]);
    expect(menu.querySelector<HTMLElement>('#fixture-alder-prod')?.getAttribute('data-nsp-switcher-bucket')).toBe('core');
    expect(menu.querySelector<HTMLElement>('#beta')?.getAttribute('data-nsp-switcher-bucket')).toBe('partners');
  });
});
