// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeatureEntry, ModuleManifest } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import accountBadgeColors from '../src/modules/account-badge-colors/module.entry';
import { accountBadgeColorsManifest } from '../src/modules/account-badge-colors/module.manifest';
import accountBadges from '../src/modules/account-badges/module.entry';
import { accountBadgesManifest } from '../src/modules/account-badges/module.manifest';
import accountIdDisplay from '../src/modules/account-id-display/module.entry';
import { accountIdDisplayManifest } from '../src/modules/account-id-display/module.manifest';
import colouredFieldGroups from '../src/modules/coloured-field-groups/module.entry';
import { colouredFieldGroupsManifest } from '../src/modules/coloured-field-groups/module.manifest';
import fixedTabs from '../src/modules/fixed-tabs/module.entry';
import { fixedTabsManifest } from '../src/modules/fixed-tabs/module.manifest';
import focusMode from '../src/modules/focus-mode/module.entry';
import { focusModeManifest } from '../src/modules/focus-mode/module.manifest';
import hideAccountInfo from '../src/modules/hide-account-info/module.entry';
import { hideAccountInfoManifest } from '../src/modules/hide-account-info/module.manifest';
import roleFinder from '../src/modules/role-finder/module.entry';
import { roleFinderManifest } from '../src/modules/role-finder/module.manifest';
import smallerDropdownOptions from '../src/modules/smaller-dropdown-options/module.entry';
import { smallerDropdownOptionsManifest } from '../src/modules/smaller-dropdown-options/module.manifest';
import smallerNavigationOptions from '../src/modules/smaller-navigation-options/module.entry';
import { smallerNavigationOptionsManifest } from '../src/modules/smaller-navigation-options/module.manifest';

const NEXT_URL = 'https://123.app.netsuite.com/next/sales-order/42';

function createEmbeddedNextContext(settings: Record<string, string | number | boolean> = {}): {
  contentDocument: Document;
  context: FeatureContext;
} {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
  const contentDocument = frame.contentDocument!;
  contentDocument.head.innerHTML = '';
  contentDocument.body.className = 'uir-classic';
  contentDocument.body.innerHTML = '<main id="embedded-content">Record</main>';
  return {
    contentDocument,
    context: {
      settings,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_URL,
    },
  };
}

async function disable(entry: FeatureEntry, context: FeatureContext): Promise<void> {
  await entry.onDisable?.(context);
}

describe('shell-aware style helpers', () => {
  afterEach(async () => {
    const context = { settings: {}, url: NEXT_URL };
    await Promise.all([
      disable(colouredFieldGroups, context),
      disable(accountBadgeColors, context),
      disable(accountBadges, context),
      disable(accountIdDisplay, context),
      disable(fixedTabs, context),
      disable(focusMode, context),
      disable(hideAccountInfo, context),
      disable(roleFinder, context),
      disable(smallerDropdownOptions, context),
      disable(smallerNavigationOptions, context),
    ]);
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.restoreAllMocks();
  });

  it.each([
    ['fixed tabs', fixedTabs, {}, 'position: sticky'],
    ['smaller dropdown options', smallerDropdownOptions, { 'dropdown-pixel-height': 4 }, 'padding: 4px 3px'],
    ['smaller navigation options', smallerNavigationOptions, { 'navigation-pixel-height': 24 }, 'height: 24px'],
  ] as const)('mounts %s only in the adapter content document', async (_label, entry, settings, expectedCss) => {
    const { contentDocument, context } = createEmbeddedNextContext(settings);

    await entry.onPageLoad?.(context);

    expect(document.head.querySelectorAll('style')).toHaveLength(0);
    expect(Array.from(contentDocument.head.querySelectorAll('style')).some((style) => style.textContent?.includes(expectedCss))).toBe(true);

    await disable(entry, context);
    expect(contentDocument.head.querySelectorAll('style')).toHaveLength(0);
  });

  it('marks late navigation popovers and restores them on disable', async () => {
    const { contentDocument, context } = createEmbeddedNextContext({ 'navigation-pixel-height': 24 });
    await smallerNavigationOptions.onPageLoad?.(context);
    contentDocument.body.insertAdjacentHTML('beforeend', `
      <div data-widget="Popover" data-state="floating" data-role="popover" aria-modal="false" role="dialog" style="display:block">
        <div role="menuitem" data-widget="MenuItem">Menu entry</div>
      </div>
    `);
    await Promise.resolve();
    const popover = contentDocument.querySelector<HTMLElement>('[data-widget="Popover"]')!;
    expect(popover.hasAttribute('data-nsp-smaller-navigation-options')).toBe(true);
    expect(contentDocument.querySelector('[data-nsp-native-bridge="smaller-navigation-options"]')).not.toBeNull();

    await disable(smallerNavigationOptions, context);

    expect(popover.hasAttribute('data-nsp-smaller-navigation-options')).toBe(false);
    expect(popover.getAttribute('style')).toBe('display:block');
    expect(contentDocument.querySelector('[data-nsp-native-bridge="smaller-navigation-options"]')).toBeNull();
  });

  it('marks late dropdown containers and restores them on disable', async () => {
    const { contentDocument, context } = createEmbeddedNextContext({ 'dropdown-pixel-height': 4 });
    await smallerDropdownOptions.onPageLoad?.(context);
    contentDocument.body.insertAdjacentHTML('beforeend', '<div class="dropdownDiv" style="display:block"><div class="dropdownNotSelected">Option</div></div>');
    await Promise.resolve();
    const dropdown = contentDocument.querySelector<HTMLElement>('.dropdownDiv')!;
    expect(dropdown.hasAttribute('data-nsp-smaller-dropdown-options')).toBe(true);
    expect(contentDocument.querySelector('[data-nsp-native-bridge="smaller-dropdown-options"]')).not.toBeNull();

    await disable(smallerDropdownOptions, context);

    expect(dropdown.hasAttribute('data-nsp-smaller-dropdown-options')).toBe(false);
    expect(dropdown.getAttribute('style')).toBe('display:block');
    expect(contentDocument.querySelector('[data-nsp-native-bridge="smaller-dropdown-options"]')).toBeNull();
  });

  it('marks fixed tab rows and restores them on disable', async () => {
    const { contentDocument, context } = createEmbeddedNextContext();
    contentDocument.body.insertAdjacentHTML('beforeend', '<div id="div__body"><table class="uir-table-block uir_form_tab_container"><tbody><tr style="display:table-row"><td>Tabs</td></tr></tbody></table></div>');
    await fixedTabs.onPageLoad?.(context);
    const tabRow = contentDocument.querySelector<HTMLElement>('.uir_form_tab_container tr')!;
    expect(tabRow.hasAttribute('data-nsp-fixed-tabs')).toBe(true);
    expect(contentDocument.querySelector('[data-nsp-native-bridge="fixed-tabs"]')).not.toBeNull();

    await disable(fixedTabs, context);

    expect(tabRow.hasAttribute('data-nsp-fixed-tabs')).toBe(false);
    expect(tabRow.getAttribute('style')).toBe('display:table-row');
    expect(contentDocument.querySelector('[data-nsp-native-bridge="fixed-tabs"]')).toBeNull();
  });

  it('mounts shell account privacy styles in the adapter host document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext();
    document.body.insertAdjacentHTML('afterbegin', `
      <button data-testid="omni-box-role-avatar-button" telemetryid="role-avatar-button" aria-label="Profile">
        <span class="ns-ui-host-omni-box-role-avatar-button__company">Example Company</span>
        <span class="ns-ui-host-omni-box-role-avatar-button__role">Administrator</span>
      </button>
    `);

    await hideAccountInfo.onPageLoad?.(context);

    const style = document.head.querySelector('[data-nsp-native-bridge="hide-account-info"]');
    expect(style?.textContent).toContain('[data-nsp-hide-account-info][data-header="user-account"]');
    expect(style?.textContent).toContain('[data-nsp-hide-account-info][data-testid="omni-box-role-avatar-button"]');
    expect(style?.textContent).toContain('.ns-ui-host-omni-box-role-avatar-button__company');
    expect(style?.textContent).not.toContain('.ns-ui-host-omni-box-role-avatar-button__role');
    expect(document.querySelector('[data-testid="omni-box-role-avatar-button"]')?.hasAttribute('data-nsp-hide-account-info')).toBe(true);
    expect(contentDocument.head.querySelector('style')).toBeNull();
    await disable(hideAccountInfo, context);
    expect(document.head.querySelector('[data-nsp-native-bridge="hide-account-info"]')).toBeNull();
    expect(document.querySelector('[data-testid="omni-box-role-avatar-button"]')?.hasAttribute('data-nsp-hide-account-info')).toBe(false);
  });

  it('annotates account switcher badges only in the adapter host document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext();
    document.body.insertAdjacentHTML('afterbegin', `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="host-account">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB1">
            <span>Sandbox</span><span data-widget="Badge"><span>Sandbox</span></span>
          </a>
        </div>
      </div>
    `);
    contentDocument.body.insertAdjacentHTML('beforeend', `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="embedded-account">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB2">
            <span data-widget="Badge"><span>Sandbox</span></span>
          </a>
        </div>
      </div>
    `);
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

    await accountBadgeColors.onEnable?.(context);

    expect(document.querySelector('[data-nsp-native-bridge="account-badge-colors"]')).toBeTruthy();
    expect(document.querySelector('#host-account [data-nsp-env]')?.getAttribute('data-nsp-env')).toBe('SB');
    expect(document.querySelector('#host-account [data-widget="Badge"]')?.hasAttribute('data-nsp-account-badge-colors')).toBe(true);
    expect(document.querySelector('#host-account [data-nsp-env] span')?.textContent).toBe('SB1');
    expect(contentDocument.querySelector('[data-nsp-native-bridge="account-badge-colors"]')).toBeNull();
    expect(contentDocument.querySelector('#embedded-account [data-nsp-env]')).toBeNull();

    await disable(accountBadgeColors, context);
    expect(document.querySelector('[data-nsp-native-bridge="account-badge-colors"]')).toBeNull();
    expect(document.querySelector('#host-account [data-nsp-env]')).toBeNull();
    expect(document.querySelector('#host-account [data-widget="Badge"]')?.hasAttribute('data-nsp-account-badge-colors')).toBe(false);
    expect(document.querySelector('#host-account [data-widget="Badge"] span')?.textContent).toBe('Sandbox');
  });

  it('injects account ID controls only in the adapter host document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext({ detachedCopyButton: true });
    const accountMarkup = (id: string) => `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="${id}">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB1"><span>Sandbox</span></a>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('afterbegin', accountMarkup('host-account-id'));
    contentDocument.body.insertAdjacentHTML('beforeend', accountMarkup('embedded-account-id'));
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

    await accountIdDisplay.onEnable?.(context);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(document.querySelector('[data-nsp-native-bridge="account-id-display"]')).toBeTruthy();
    expect(document.querySelector('#host-account-id [data-nsp-account-id-copy="1"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-native-bridge="account-id-display"]')).toBeNull();
    expect(contentDocument.querySelector('#embedded-account-id [data-nsp-account-id-copy="1"]')).toBeNull();

    await disable(accountIdDisplay, context);
    expect(document.querySelector('[data-nsp-native-bridge="account-id-display"]')).toBeNull();
    expect(document.querySelector('#host-account-id [data-nsp-account-id-copy="1"]')).toBeNull();
  });

  it('injects synthetic account badges only in the adapter host document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext({ showSyntheticBadges: true });
    const accountMarkup = (id: string) => `
      <div data-widget="Popover" role="dialog">
        <div data-widget="MenuItem" id="${id}">
          <a href="/app/login/secure/changeaccount.nl?company=1300000_SB1"><span>Sandbox account</span></a>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('afterbegin', accountMarkup('host-synthetic-badge'));
    contentDocument.body.insertAdjacentHTML('beforeend', accountMarkup('embedded-synthetic-badge'));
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

    await accountBadges.onEnable?.(context);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(document.getElementById('nsp-account-badges-style')).toBeTruthy();
    expect(document.querySelector('#host-synthetic-badge [data-nsp-account-badge="1"]')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-account-badges-style')).toBeNull();
    expect(contentDocument.querySelector('#embedded-synthetic-badge [data-nsp-account-badge="1"]')).toBeNull();

    await disable(accountBadges, context);
    expect(document.getElementById('nsp-account-badges-style')).toBeNull();
    expect(document.querySelector('#host-synthetic-badge [data-nsp-account-badge="1"]')).toBeNull();
  });

  it('injects the role finder only in the adapter host document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext();
    const roleMarkup = (id: string) => `
      <div data-widget="Popover" role="dialog" id="${id}">
        <div data-widget="MenuItem"><a href="/app/login/secure/changerole.nl?company=1300000&id=3~ADMIN">Administrator</a></div>
        <div data-widget="MenuItem"><a href="/app/login/secure/changerole.nl?company=1300000&id=7~OPS">Operations</a></div>
      </div>
    `;
    document.body.insertAdjacentHTML('afterbegin', roleMarkup('host-role-menu'));
    contentDocument.body.insertAdjacentHTML('beforeend', roleMarkup('embedded-role-menu'));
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

    await roleFinder.onEnable?.(context);

    expect(document.querySelector('#host-role-menu [data-nsp-role-finder-input="1"]')).toBeTruthy();
    expect(contentDocument.querySelector('#embedded-role-menu [data-nsp-role-finder-input="1"]')).toBeNull();

    await disable(roleFinder, context);
    expect(document.querySelector('#host-role-menu [data-nsp-role-finder-input="1"]')).toBeNull();
  });

  it('mounts the Redwood-only field group style in a Redwood document', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="redwood"><div data-widget="FieldGroup"><div><span data-widget-section="title">Details</span></div></div></body>';
    const context: FeatureContext = {
      settings: {},
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    };

    await colouredFieldGroups.onPageLoad?.(context);

    expect(document.head.querySelector('[data-nsp-native-bridge="coloured-field-groups"]')?.textContent).toContain('[data-nsp-coloured-field-groups]');
    expect(document.querySelector('[data-widget-section="title"]')?.parentElement?.hasAttribute('data-nsp-coloured-field-groups')).toBe(true);
    await disable(colouredFieldGroups, context);
    expect(document.head.querySelector('[data-nsp-native-bridge="coloured-field-groups"]')).toBeNull();
  });

  it('mounts and cleans Focus Mode inside the adapter content document', async () => {
    const { contentDocument, context } = createEmbeddedNextContext({ hideChromeOnEnable: true });
    contentDocument.body.insertAdjacentHTML('afterbegin', '<header data-widget="ApplicationHeader" style="display: flex">Header</header>');

    await focusMode.onPageLoad?.(context);

    const header = contentDocument.querySelector<HTMLElement>('[data-widget="ApplicationHeader"]')!;
    expect(document.getElementById('nsp-focus-mode-hotspot')).toBeNull();
    expect(contentDocument.getElementById('nsp-focus-mode-hotspot')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-focus-mode-hotspot')?.shadowRoot).not.toBeNull();
    expect(header.style.display).toBe('none');

    await disable(focusMode, context);
    expect(contentDocument.getElementById('nsp-focus-mode-hotspot')).toBeNull();
    expect(header.style.display).toBe('flex');
  });

  it.each([
    [fixedTabsManifest, { classic: 'supported', redwood: 'supported', next: 'limited' }],
    [focusModeManifest, { classic: 'supported', redwood: 'supported', next: 'needs-uat' }],
    [colouredFieldGroupsManifest, { classic: 'not-applicable', redwood: 'supported', next: 'not-applicable' }],
    [smallerDropdownOptionsManifest, { classic: 'supported', redwood: 'supported', next: 'needs-uat' }],
    [smallerNavigationOptionsManifest, { classic: 'supported', redwood: 'supported', next: 'needs-uat' }],
  ] satisfies Array<[ModuleManifest, ModuleManifest['uiSupport']]>)('declares UI support and content-document capability for %s', (manifest, uiSupport) => {
    expect(manifest.uiSupport).toEqual(uiSupport);
    expect(manifest.requiredUiCapabilities).toContain('content-document');
  });

  it('declares host-document targeting for shell account privacy', () => {
    expect(hideAccountInfoManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'supported',
      next: 'supported',
    });
    expect(hideAccountInfoManifest.requiredUiCapabilities).toEqual(['host-document']);
  });

  it('declares host-document targeting for account badge colours', () => {
    expect(accountBadgeColorsManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(accountBadgeColorsManifest.requiredUiCapabilities).toEqual(['host-document']);
    expect(accountBadgeColorsManifest.uiIsolation).toBe('native-bridge');
  });

  it('declares host-document targeting for account ID display', () => {
    expect(accountIdDisplayManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(accountIdDisplayManifest.requiredUiCapabilities).toEqual(['host-document']);
    expect(accountIdDisplayManifest.uiIsolation).toBe('native-bridge');
  });

  it('declares host-document targeting for synthetic account badges', () => {
    expect(accountBadgesManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(accountBadgesManifest.requiredUiCapabilities).toEqual(['host-document']);
  });

  it('declares host-document targeting for role finder', () => {
    expect(roleFinderManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(roleFinderManifest.requiredUiCapabilities).toEqual(['host-document']);
  });
});
