// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn(() => ''),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { buildFixedSublistHeadersCss } from '../src/modules/fixed-sublist-headers/module.entry';
import { contentFeatureRegistry } from '../src/core/content-feature-registry';
import accountBadgesEntry from '../src/modules/account-badges/module.entry';
import accountBadgeColorsEntry from '../src/modules/account-badge-colors/module.entry';
import accountIdDisplayEntry from '../src/modules/account-id-display/module.entry';
import focusModeEntry, {
  applySavedSearchFilterAutoCollapse,
  ensureFocusModeHotspot,
  setDemoPrivacyModeEnabled,
  setFocusChromeHidden,
  setUiNoiseReductionEnabled,
} from '../src/modules/focus-mode/module.entry';
import {
  getCommandFeatureId,
  getCommandPaletteDescriptors,
} from '../src/modules/command-palette/module.entry';
import {
  createRecentNetSuitePageEntry,
  normalizeRecentNetSuitePages,
} from '../src/modules/recent-netSuite-pages/module.entry';
import roleFinderEntry from '../src/modules/role-finder/module.entry';
import {
  ACCOUNT_SWITCHER_RENDERED_EVENT,
  extractAccountGroupCandidateFromHref,
  getCleanAccountSwitcherText,
  getCurrentHostAccountCandidate,
  parseAccountEnvironment,
  parseGroupInfo,
} from '../src/modules/account-switcher-shared';

describe('navigation tools', () => {
  afterEach(() => {
    accountBadgeColorsEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
    accountBadgesEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
    focusModeEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl' });
    accountIdDisplayEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
    roleFinderEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });
    document.documentElement.removeAttribute('data-nsp-role-account-switcher-owner');
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('builds sticky sublist header CSS with a bounded offset', () => {
    const css = buildFixedSublistHeadersCss(12);

    expect(css).toContain('top: 12px');
    expect(css).toContain('td.listheadertd');
    expect(css).toContain('td.listheadertdleft');
    expect(css).toContain('td.uir-list-header-td');
    expect(buildFixedSublistHeadersCss(-5)).toContain('top: 0px');
    expect(buildFixedSublistHeadersCss({ freezeFirstColumn: true, topOffset: 8 })).toContain('left: 0');
    expect(buildFixedSublistHeadersCss({ freezeFirstColumn: false, topOffset: 8 })).not.toContain('left: 0');
    const ergonomicsCss = buildFixedSublistHeadersCss({ stickyTabs: true, colorFieldGroups: true, compactDensity: true, compactNavigation: true, constrainSublistHeight: true, topOffset: 8 });
    expect(ergonomicsCss).toContain('[role="tablist"]');
    expect(ergonomicsCss).toContain('.uir-field-group-title');
    expect(ergonomicsCss).toContain('#main_form table.uir-machine-table td');
    expect(ergonomicsCss).not.toContain('#main_form input');
  });

  it('toggles NetSuite Focus chrome with a persistent managed hotspot and restores styles', () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader" style="display: flex">header</div>';
    const header = document.querySelector<HTMLElement>('[data-widget="ApplicationHeader"]')!;
    const hotspot = ensureFocusModeHotspot(document);

    expect(hotspot.id).toBe('nsp-focus-mode-hotspot');
    expect(ensureFocusModeHotspot(document)).toBe(hotspot);
    expect(document.querySelectorAll('[data-nsp-overlay-owner="focus-mode"][data-nsp-overlay-slot="hotspot"]')).toHaveLength(1);
    expect(hotspot.getAttribute('data-nsp-overlay-layer')).toBe('overlay');
    expect(hotspot.getAttribute('data-nsp-overlay-lane')).toBe('free');
    expect(hotspot.style.zIndex).not.toBe('');
    expect(hotspot.shadowRoot?.querySelector('style')?.textContent).toContain('position: fixed');
    expect(hotspot.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');
    expect(setFocusChromeHidden(true, document)).toBe(1);
    expect(header.style.display).toBe('none');
    expect(document.documentElement.hasAttribute('data-nsp-focus-mode-active')).toBe(true);

    setFocusChromeHidden(false, document);

    expect(header.style.display).toBe('flex');
    expect(header.hasAttribute('data-nsp-focus-mode-hidden')).toBe(false);

    focusModeEntry.onDisable?.({ url: window.location.href });

    expect(document.getElementById('nsp-focus-mode-hotspot')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner="focus-mode"]')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('auto-collapses saved search filters while scrolling without changing inputs', () => {
    document.body.innerHTML = `
      <div class="uir-filters collapsed" style="display: block">
        <input id="criteria" value="Customer" />
      </div>
    `;
    const filters = document.querySelector<HTMLElement>('.uir-filters')!;
    const input = document.querySelector<HTMLInputElement>('#criteria')!;
    const url = 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823';

    expect(applySavedSearchFilterAutoCollapse(document, url, 240, 160)).toBe(1);
    expect(filters.style.display).toBe('none');
    expect(input.value).toBe('Customer');

    applySavedSearchFilterAutoCollapse(document, url, 0, 160);

    expect(filters.style.display).toBe('block');
    expect(input.value).toBe('Customer');
  });

  it('applies demo privacy and UI noise controls with reversible root attributes only', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">TD3050000 Administrator</span>
      <div class="guided-learning">guided help</div>
    `;

    expect(setDemoPrivacyModeEnabled(true, document)).toBe(1);
    expect(setUiNoiseReductionEnabled(true, document)).toBe(1);
    expect(document.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(true);
    expect(document.documentElement.hasAttribute('data-nsp-ui-noise-reduced')).toBe(true);
    expect(document.querySelector('[data-nsp-native-bridge="focus-mode-demo"]')).not.toBeNull();
    expect(document.querySelector('[data-nsp-native-bridge="focus-mode-ui-noise"]')).not.toBeNull();
    expect(document.querySelector('#spn_cRR_d1')?.hasAttribute('data-nsp-focus-mode-demo')).toBe(true);
    expect(document.querySelector('.guided-learning')?.hasAttribute('data-nsp-focus-mode-ui-noise')).toBe(true);
    expect(document.querySelector<HTMLElement>('#spn_cRR_d1')?.textContent).toBe('TD3050000 Administrator');
    expect(document.querySelector<HTMLElement>('.guided-learning')?.textContent).toBe('guided help');

    setDemoPrivacyModeEnabled(false, document);
    setUiNoiseReductionEnabled(false, document);

    expect(document.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(false);
    expect(document.documentElement.hasAttribute('data-nsp-ui-noise-reduced')).toBe(false);
    expect(document.querySelector('[data-nsp-native-bridge="focus-mode-demo"]')).toBeNull();
    expect(document.querySelector('[data-nsp-native-bridge="focus-mode-ui-noise"]')).toBeNull();
    expect(document.querySelector('#spn_cRR_d1')?.hasAttribute('data-nsp-focus-mode-demo')).toBe(false);
    expect(document.querySelector('.guided-learning')?.hasAttribute('data-nsp-focus-mode-ui-noise')).toBe(false);
  });

  it('keeps page-specific utilities while exposing launcher commands in every context', () => {
    const recordCommands = getCommandPaletteDescriptors(
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      document,
    );
    const savedSearchCommands = getCommandPaletteDescriptors(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
      document,
    );

    expect(recordCommands.map((command) => command.id)).toContain('copy-record-id');
    expect(recordCommands.map((command) => command.id)).toContain('open-record-exporter');
    expect(recordCommands.map((command) => command.id)).toContain('open-saved-search-exporter');
    expect(savedSearchCommands.map((command) => command.id)).toContain('open-saved-search-exporter');
    expect(savedSearchCommands.map((command) => command.id)).toContain('open-search-result-column-inspector');
    expect(savedSearchCommands.map((command) => command.id)).toContain('open-search-result-exporter');
  });

  it('derives exactly one Command Palette command for every launcher feature', () => {
    const contexts = [
      'https://td3050000.app.netsuite.com/app/center/card.nl',
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
    ];

    for (const url of contexts) {
      const descriptors = getCommandPaletteDescriptors(url, document);
      for (const feature of contentFeatureRegistry.filter(
        (candidate) => candidate.surface === 'launcher',
      )) {
        const matchingDescriptors = descriptors.filter(
          (descriptor) => getCommandFeatureId(descriptor.id) === feature.id,
        );
        expect(matchingDescriptors, `${feature.id} at ${url}`).toHaveLength(1);
      }
    }

    expect(getCommandFeatureId('open-multiselect-toolkit')).toBe('multiselect-resizer');
    expect(getCommandFeatureId('open-suiteql-scratchpad')).toBe('suiteql-scratchpad-readonly');
    expect(getCommandFeatureId('open-suite-runner-gated')).toBe('suite-runner-gated');
  });

  it('normalizes recent pages by URL, visits, recency, and limit', () => {
    const first = createRecentNetSuitePageEntry(
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      'Customer',
      new Date('2026-01-01T00:00:00Z'),
      document,
    );
    const second = createRecentNetSuitePageEntry(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      'Sales Order',
      new Date('2026-01-02T00:00:00Z'),
      document,
    );
    const duplicate = createRecentNetSuitePageEntry(
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      'Customer',
      new Date('2026-01-03T00:00:00Z'),
      document,
    );

    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(duplicate).toBeDefined();

    const pages = normalizeRecentNetSuitePages(
      normalizeRecentNetSuitePages([first!], second!, 10),
      duplicate!,
      10,
    );

    expect(pages.map((page) => [page.title, page.visits])).toEqual([
      ['Customer', 2],
      ['Sales Order', 1],
    ]);
    expect(normalizeRecentNetSuitePages(pages, second!, 1)).toHaveLength(1);
  });

  it('does not treat Redwood role ids as account groups', () => {
    const roleHref = '/app/login/secure/changerole.nl?id=3~ADMIN';
    const explicitAccountHref = '/app/login/secure/changerole.nl?company=12345_SB2&id=3~ADMIN';

    expect(extractAccountGroupCandidateFromHref(roleHref)).toBeNull();
    expect(extractAccountGroupCandidateFromHref(explicitAccountHref)).toBe('12345_SB2');

    const currentAccountGroup = parseGroupInfo(
      extractAccountGroupCandidateFromHref(roleHref) ??
        getCurrentHostAccountCandidate('td3050000.app.netsuite.com'),
    );

    expect(currentAccountGroup).toEqual({
      key: 'account-3050000',
      label: '3050000',
    });
  });

  it('cleans injected RaccoDeck UI before role-menu filtering', () => {
    const item = document.createElement('div');
    item.innerHTML = `
      <a href="/app/login/secure/changerole.nl?id=3~ADMIN">
        <span>Administrator</span>
        <span data-nsp-account-id-badge="1">TD3050000<button data-nsp-account-id-copy="1">Copy</button></span>
        <span data-nsp-account-badge="1">TSTDRV</span>
      </a>
    `;

    expect(getCleanAccountSwitcherText(item)).toBe('Administrator');
  });

  it('adds guarded account-id copy controls to account rows and the current account label only', async () => {
    let copied = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async (value: string) => {
          copied = value;
        }),
      },
    });
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div
          data-nsp-switcher-group-header="1"
          data-nsp-switcher-header-kind="bucket"
          data-nsp-switcher-bucket="__current-roles__"
        >Current roles</div>
        <div id="current-account-label">EXAMPLE COMPANY - PSDEMO</div>
        <div data-widget="MenuItem" id="role-admin">
          <a href="/app/login/secure/changerole.nl?company=TD3050000&id=3~ADMIN">
            <span>Administrator</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="account-demo">
          <a href="/app/login/secure/changeaccount.nl?company=TD3050000">
            <span>Demo account</span>
          </a>
        </div>
      </div>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 240,
      height: 200,
      left: 40,
      right: 340,
      top: 40,
      width: 300,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });

    accountIdDisplayEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
      settings: { detachedCopyButton: true },
    });

    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(document.querySelector('#role-admin [data-nsp-account-id-copy="1"]')).toBeNull();
    const accountCopyButton = document.querySelector<HTMLButtonElement>(
      '#account-demo [data-nsp-account-id-copy="1"]',
    );
    const currentAccountCopyButton = document.querySelector<HTMLButtonElement>(
      '#current-account-label [data-nsp-account-id-copy="1"]',
    );
    expect(accountCopyButton).toBeTruthy();
    expect(currentAccountCopyButton).toBeTruthy();
    expect(accountCopyButton?.hasAttribute('data-nsp-account-id-display')).toBe(true);
    expect(document.querySelector('#current-account-label')?.hasAttribute('data-nsp-account-id-display')).toBe(true);
    expect(document.querySelector('[data-nsp-native-bridge="account-id-display"]')).toBeTruthy();

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    accountCopyButton!.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(copied).toBe('TD3050000');

    accountIdDisplayEntry.onDisable?.({ url: location.href });
    expect(document.querySelector('[data-nsp-native-bridge="account-id-display"]')).toBeNull();
    expect(document.querySelector('#current-account-label')?.hasAttribute('data-nsp-account-id-display')).toBe(false);
  });

  it('normalizes account badges immediately when the switcher is re-rendered', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 240,
      height: 200,
      left: 40,
      right: 340,
      top: 40,
      width: 300,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });

    accountBadgesEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
      settings: { annotateMyRoles: true, showSyntheticBadges: true },
    });

    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" data-nsp-switcher-row-kind="account">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB1">
            <span>Acme Creative Examples, Inc.</span>
            <span data-widget="Text">SB1</span>
          </a>
        </div>
      </div>
    `;

    document.dispatchEvent(new Event(ACCOUNT_SWITCHER_RENDERED_EVENT));

    expect(document.querySelector('[data-nsp-account-badge="1"]')?.textContent).toBe('SB_1');
    expect(document.querySelector('span[data-widget="Text"]')).toBeNull();
  });

  it('keeps the native fallback untouched while the canonical role switcher owns it', async () => {
    document.documentElement.setAttribute('data-nsp-role-account-switcher-owner', '1');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 240, height: 200, left: 40, right: 340, top: 40, width: 300, x: 40, y: 40,
      toJSON: () => ({}),
    });
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="native-account">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB1">
            <span>Native Sandbox</span><span data-widget="Text">SB1</span>
          </a>
        </div>
      </div>`;

    accountIdDisplayEntry.onEnable?.({ url: location.href, settings: { detachedCopyButton: true } });
    accountBadgesEntry.onEnable?.({ url: location.href, settings: { showSyntheticBadges: true } });
    accountBadgeColorsEntry.onEnable?.({ url: location.href, settings: {} });
    document.dispatchEvent(new Event(ACCOUNT_SWITCHER_RENDERED_EVENT));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(document.querySelector('[data-nsp-account-id-copy]')).toBeNull();
    expect(document.querySelector('[data-nsp-account-badge]')).toBeNull();
    expect(document.querySelector('#native-account [data-nsp-env]')).toBeNull();
    expect(document.querySelector('#native-account span[data-widget="Text"]')?.textContent).toBe('SB1');
    document.documentElement.removeAttribute('data-nsp-role-account-switcher-owner');
  });

  it('filters Redwood role menu rows and fully cleans role-finder UI', async () => {
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="role-admin">
          <a href="/app/login/secure/changerole.nl?company=TD3050000&id=3~ADMIN">
            <span>Administrator</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="role-ops">
          <a href="/app/login/secure/changerole.nl?company=TD3050000&id=7~OPERATIONS">
            <span>Operations Manager</span>
          </a>
        </div>
        <div data-widget="MenuItem" id="view-my-roles">
          <a href="/app/center/myroles.nl">View My Roles</a>
        </div>
      </div>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 240,
      height: 200,
      left: 40,
      right: 340,
      top: 40,
      width: 300,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });

    roleFinderEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
      settings: {},
    });

    await new Promise((resolve) => requestAnimationFrame(resolve));

    const input = document.querySelector<HTMLInputElement>('[data-nsp-role-finder-input="1"]');
    expect(input).toBeTruthy();
    expect(document.querySelectorAll('[data-nsp-role-finder-host="1"]')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-account-meta="1"]')).toBeNull();

    input!.value = 'operations';
    input!.dispatchEvent(new Event('input'));

    expect(document.querySelector<HTMLElement>('#role-admin')?.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('#role-ops')?.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('#view-my-roles')?.style.display).toBe('');

    const escape = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });
    input!.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(input!.value).toBe('');
    expect(document.querySelector<HTMLElement>('#role-admin')?.style.display).toBe('');

    roleFinderEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl',
    });

    expect(document.querySelector('[data-nsp-role-finder-host="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-role-finder-input="1"]')).toBeNull();
    expect(document.querySelector<HTMLElement>('#role-ops')?.style.display).toBe('');
  });

  it('uses the Role Finder fallback label when content-script i18n is unavailable', async () => {
    browserMock.i18n = undefined as never;
    document.body.innerHTML = `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem">
          <a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a>
        </div>
        <div data-widget="MenuItem">
          <a href="/app/login/secure/changerole.nl?id=7~OPERATIONS">Operations Manager</a>
        </div>
      </div>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 240,
      height: 200,
      left: 40,
      right: 340,
      top: 40,
      width: 300,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });

    roleFinderEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
      settings: {},
    });
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(document.querySelector<HTMLInputElement>('[data-nsp-role-finder-input="1"]')?.placeholder)
      .toBe('Search roles/accounts…');

    browserMock.i18n = { getMessage: vi.fn(() => '') };
  });
  it('parses Redwood host-style account environments', () => {
    expect(parseAccountEnvironment('TD3050000')).toMatchObject({
      env: 'TSTDRV',
      label: 'TSTDRV',
    });
    expect(parseAccountEnvironment('12345-sb2')).toMatchObject({
      env: 'SB',
      label: 'SB2',
      sbIndex: 2,
    });
    expect(parseAccountEnvironment('12345-sb2-rp')).toMatchObject({
      env: 'RP',
      label: 'RP2',
      sbIndex: 2,
    });
  });
});
