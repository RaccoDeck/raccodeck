// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  cached: null as any,
  captured: null as any,
  featureToggles: {} as Record<string, boolean>,
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: {
      getURL: vi.fn((path: string) => `chrome-extension://test${path}`),
      sendMessage: vi.fn(async (message: { correlationId?: string; schemaVersion?: number; source?: string }) => ({
        correlationId: message.correlationId ?? '',
        ok: true,
        schemaVersion: message.schemaVersion,
        source: message.source,
      })),
    },
    storage: {
      local: { get: vi.fn(async () => ({ featureToggles: state.featureToggles })) },
      session: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
    },
  },
}));

vi.mock('../src/modules/role-account-switcher/cache', () => ({
  getCachedRoleAccountSnapshot: vi.fn(async () => state.cached),
  setCachedRoleAccountSnapshot: vi.fn(async () => true),
}));

vi.mock('../src/modules/role-account-switcher/model', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/modules/role-account-switcher/model')>();
  return {
    ...original,
    captureRoleAccountSnapshot: vi.fn(() => state.captured),
    createRoleAccountPrincipalFingerprint: vi.fn(async () => 'principal'),
    extractRoleAccountPrincipalLabel: vi.fn(() => 'Owner'),
  };
});

import entry, {
  handleLaunchAskOracle,
  mutationMayAffectNextProfileAdapter,
} from '../src/modules/role-account-switcher/module.entry';
import { roleAccountSwitcherManifest } from '../src/modules/role-account-switcher/module.manifest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import type { RoleAccountSwitcherSnapshotV3 } from '../src/modules/role-account-switcher/model';

const snapshot: RoleAccountSwitcherSnapshotV3 = {
  capturedAt: 1,
  complete: true,
  context: { accountId: 'TD3050000', label: 'Owner' },
  entries: [{
    active: true, accountId: 'TD3050000', current: true, environment: { env: 'TSTDRV', label: 'TSTDRV' },
    groupKey: 'account-td3050000', groupLabel: '3050000 - TSTDRV',
    href: '/app/login/secure/changerole.nl?id=3~ADMIN', id: 'role:admin', kind: 'role', label: 'Administrator',
  }, {
    active: true, accountId: 'TD3050000', current: false, environment: { env: 'TSTDRV', label: 'TSTDRV' },
    groupKey: 'account-td3050000', groupLabel: '3050000 - TSTDRV',
    href: '/app/login/secure/changeaccount.nl?id=TD3050000', id: 'account:td3050000', kind: 'account', label: 'Mock Mechanics',
  }],
  logoutHref: '/pages/nllogoutnoback.jsp', myRolesHref: '/app/center/myroles.nl', origin: 'https://td3050000.app.netsuite.com',
  principalFingerprint: 'principal', schemaVersion: 3,
};

function installNativeMenu(): { trigger: HTMLButtonElement; captureState: () => string | null } {
  const trigger = document.createElement('button');
  trigger.setAttribute('aria-label', 'Change Role');
  let captureAttribute: string | null = null;
  const toggleMenu = () => {
    const existing = document.querySelector('[data-native-role-menu]');
    if (existing) { existing.remove(); return; }
    captureAttribute = document.documentElement.getAttribute('data-nsp-role-account-capture');
    const menu = document.createElement('div');
    menu.dataset.nativeRoleMenu = '1';
    menu.dataset.widget = 'Popover';
    menu.setAttribute('role', 'dialog');
    menu.innerHTML = '<button type="button">Switch to another account</button><a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a><a href="/app/login/secure/changeaccount.nl?id=TD3050000">Mock Mechanics</a>';
    document.body.append(menu);
  };
  trigger.addEventListener('click', toggleMenu);
  trigger.addEventListener('pointerover', () => {
    if (!document.querySelector('[data-native-role-menu]')) toggleMenu();
  });
  document.body.append(trigger);
  return { captureState: () => captureAttribute, trigger };
}

function installReplacingNativeMenu(): HTMLButtonElement {
  const trigger = document.createElement('button');
  trigger.setAttribute('aria-label', 'Change Role');
  trigger.addEventListener('click', () => {
    const replacement = document.createElement('button');
    replacement.setAttribute('aria-label', 'Change Role');
    replacement.addEventListener('click', () => {
      document.querySelector('[data-native-role-menu]')?.remove();
    });
    trigger.replaceWith(replacement);
    const menu = document.createElement('div');
    menu.dataset.nativeRoleMenu = '1';
    menu.dataset.widget = 'Popover';
    menu.setAttribute('role', 'dialog');
    menu.innerHTML = '<a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a>';
    document.body.append(menu);
  });
  document.body.append(trigger);
  return trigger;
}

function installNextProfileMenu(): HTMLButtonElement {
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.setAttribute('aria-label', 'Profile');
  trigger.setAttribute('data-testid', 'omni-box-role-avatar-button');
  trigger.addEventListener('click', () => {
    const existing = document.querySelector('[data-next-profile-dialog]');
    if (existing) { existing.remove(); return; }
    const dialog = document.createElement('div');
    dialog.setAttribute('data-next-profile-dialog', '1');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = `
      <div class="ns-ui-host-omni-box-role-avatar-popup">
        <oj-list-view aria-label="Roles and accounts selector">
          <ul role="grid">
            <li role="row">
              <div role="gridcell">
                <li data-testid="role-account-switcher-item" role="button">
                  <span id="ask-oracle-user-profile-switch-role">Example Company</span>
                </li>
                <ul>
                  <li><span data-testid="subItemText">Administrator</span></li>
                  <li><span data-testid="subItemText">Example Operations - Operations</span></li>
                </ul>
              </div>
            </li>
            <li role="row">
              <div role="gridcell">
                <li data-testid="role-account-switcher-item" role="button">
                  <span>All my roles and companies</span>
                </li>
              </div>
            </li>
          </ul>
        </oj-list-view>
      </div>
    `;
    document.body.append(dialog);
  });
  document.body.append(trigger);
  return trigger;
}

function overlayShadow(): ShadowRoot | null {
  return document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')?.shadowRoot ?? null;
}

beforeEach(async () => {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value: function showPopover(this: HTMLElement) {
      this.setAttribute('data-test-popover-open', '1');
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    configurable: true,
    value: function hidePopover(this: HTMLElement) {
      this.removeAttribute('data-test-popover-open');
    },
  });
  await entry.onDisable?.({ url: location.href });
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-nsp-role-account-capture');
  document.documentElement.removeAttribute('data-nsp-role-account-switcher-owner');
  state.cached = null;
  state.captured = snapshot;
  state.featureToggles = {};
  await entry.onEnable?.({ settings: {}, url: location.href });
  await Promise.resolve();
});

describe('role account switcher runtime', () => {
  it('ignores unrelated document mutations before reconciling the Next profile adapter', () => {
    document.body.innerHTML = '<div id="unrelated"></div>';
    const unrelated = document.querySelector('#unrelated')!;
    const trigger = document.createElement('button');
    trigger.setAttribute('data-testid', 'omni-box-role-avatar-button');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = '<div data-testid="role-account-switcher-item"></div>';

    expect(mutationMayAffectNextProfileAdapter({
      addedNodes: [unrelated],
      removedNodes: [],
      target: document.body,
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectNextProfileAdapter({
      addedNodes: [trigger],
      removedNodes: [],
      target: document.body,
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectNextProfileAdapter({
      addedNodes: [],
      removedNodes: [],
      target: dialog.firstElementChild!,
    } as unknown as MutationRecord)).toBe(true);
  });

  it('owns the Next host document without annotating its embedded Classic document', async () => {
    await entry.onDisable?.({ url: location.href });
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = '<button aria-label="Change Role">Embedded trigger</button>';
    const context = {
      settings: {},
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    await entry.onEnable?.(context);

    expect(document.documentElement.getAttribute('data-nsp-role-account-switcher-owner')).toBe('1');
    expect(contentDocument.documentElement.hasAttribute('data-nsp-role-account-switcher-owner')).toBe(false);
    expect(document.getElementById('nsp-role-account-switcher-capture-style')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-role-account-switcher-capture-style')).toBeNull();

    const native = installNativeMenu();
    native.trigger.click();
    expect(document.querySelector('[data-nsp-overlay-owner="role-account-switcher"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="role-account-switcher"]')).toBeNull();

    await entry.onDisable?.(context);
    frame.remove();
  });

  it('enhances the native Next profile menu without replacing its Oracle role actions', async () => {
    await entry.onDisable?.({ url: location.href });
    await entry.onEnable?.({
      settings: {},
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });
    const trigger = installNextProfileMenu();
    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 120));

    const dialog = document.querySelector<HTMLElement>('[data-next-profile-dialog]')!;
    const search = dialog.querySelector<HTMLInputElement>('[aria-label="Filter roles and accounts"]')!;
    expect(dialog).toBeTruthy();
    expect(overlayShadow()).toBeNull();
    expect(search).toBeTruthy();
    expect(dialog.querySelector('[data-nsp-next-account-id]')?.textContent).toContain('TD3050000');
    expect(dialog.querySelector('[data-nsp-next-environment-badge]')?.textContent).toBe('TSTDRV');

    search.value = 'operations';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const roles = Array.from(dialog.querySelectorAll<HTMLElement>('[data-testid="subItemText"]'));
    expect(roles.find((role) => role.textContent === 'Administrator')?.closest('li')?.hidden).toBe(true);
    expect(roles.find((role) => role.textContent?.includes('Operations'))?.closest('li')?.hidden).toBe(false);

    search.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    expect(search.value).toBe('');
    expect(roles.every((role) => role.closest('li')?.hidden === false)).toBe(true);
    expect(document.querySelector('[data-next-profile-dialog]')).toBe(dialog);

    dialog.append(document.createElement('span'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(dialog.querySelectorAll('[data-nsp-next-role-toolbar]')).toHaveLength(1);
    expect(dialog.querySelectorAll('[data-nsp-next-account-id]')).toHaveLength(1);
    expect(dialog.querySelectorAll('[data-nsp-next-environment-badge]')).toHaveLength(1);

    state.featureToggles = {
      'account-badge-colors': false,
      'account-badges': false,
      'account-id-display': false,
    };
    await entry.onPageLoad?.({
      settings: {},
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(dialog.querySelector('[data-nsp-next-account-id]')).toBeNull();
    expect(dialog.querySelector('[data-nsp-next-environment-badge]')).toBeNull();
    expect(dialog.querySelector('[aria-label="Filter roles and accounts"]')).toBe(search);

    await entry.onDisable?.({ url: location.href });
    expect(dialog.querySelector('[data-nsp-next-role-toolbar]')).toBeNull();
    expect(dialog.querySelector('[data-nsp-next-account-id]')).toBeNull();
    expect(dialog.querySelector('[data-nsp-next-environment-badge]')).toBeNull();
    expect(document.getElementById('nsp-role-account-switcher-next-style')).toBeNull();
    expect(document.querySelector('[data-next-profile-dialog]')).toBe(dialog);
  });

  it('prefers the visible Next profile dialog over a retained hidden SPA copy', async () => {
    await entry.onDisable?.({ url: location.href });
    const stale = document.createElement('div');
    stale.setAttribute('data-retained-next-profile-dialog', '1');
    stale.setAttribute('role', 'dialog');
    stale.style.display = 'none';
    stale.innerHTML = `
      <ul aria-label="Roles and accounts selector">
        <li role="row"><li data-testid="role-account-switcher-item" role="button">Stale account</li></li>
      </ul>
    `;
    document.body.append(stale);

    await entry.onEnable?.({
      settings: {},
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });
    const trigger = installNextProfileMenu();
    trigger.click();
    const active = document.querySelector<HTMLElement>('[data-next-profile-dialog="1"]')!;
    Object.defineProperty(active, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ bottom: 640, height: 600, left: 100, right: 480, top: 40, width: 380, x: 100, y: 40 }),
    });
    active.append(document.createElement('span'));
    await new Promise((resolve) => setTimeout(resolve, 120));

    expect(stale.querySelector('[data-nsp-next-role-toolbar]')).toBeNull();
    expect(active.querySelector('[data-nsp-next-role-toolbar]')).toBeTruthy();
    expect(active.querySelector('[data-nsp-next-account-id]')?.textContent).toContain('TD3050000');

    active.style.display = 'none';
    stale.style.display = 'block';
    Object.defineProperty(stale, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ bottom: 640, height: 600, left: 100, right: 480, top: 40, width: 380, x: 100, y: 40 }),
    });
    stale.append(document.createElement('span'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(stale.querySelector('[data-nsp-next-role-toolbar]')).toBeTruthy();

    await entry.onDisable?.({ url: location.href });
    expect(stale.querySelector('[data-nsp-next-role-toolbar]')).toBeNull();
    expect(active.querySelector('[data-nsp-next-role-toolbar]')).toBeNull();
    expect(stale.querySelector('[data-nsp-next-account-id]')).toBeNull();
    expect(active.querySelector('[data-nsp-next-account-id]')).toBeNull();
  });

  it('declares host and overlay capabilities across supported UI shells', () => {
    expect(roleAccountSwitcherManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'limited',
    });
    expect(roleAccountSwitcherManifest.requiredUiCapabilities).toEqual(['host-document', 'overlay-host']);
  });

  it('closes an already-open native role menu when the canonical owner starts', async () => {
    await entry.onDisable?.({ url: location.href });
    const native = installNativeMenu();
    native.trigger.click();
    expect(document.querySelector('[data-native-role-menu]')).not.toBeNull();

    await entry.onEnable?.({ settings: {}, url: location.href });

    expect(document.querySelector('[data-native-role-menu]')).toBeNull();
    expect(document.documentElement.getAttribute('data-nsp-role-account-switcher-owner')).toBe('1');
  });

  it('mounts and arms native hiding in the capture phase before NetSuite opens its menu', async () => {
    const native = installNativeMenu();
    native.trigger.click();

    expect(native.captureState()).toBe('1');
    expect(overlayShadow()?.querySelector('.shell')).toBeTruthy();
    expect(document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')
      ?.style.getPropertyValue('--switcher-available-height')).toMatch(/px$/);
    expect(document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')
      ?.getAttribute('popover')).toBe('manual');
    expect(document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')
      ?.getAttribute('data-test-popover-open')).toBe('1');
    expect(document.getElementById('nsp-role-account-switcher-capture-style')?.textContent)
      .toContain('visibility: hidden !important');
    expect(document.getElementById('nsp-role-account-switcher-capture-style')?.textContent)
      .toContain('a[href*="/app/login/secure/changeaccount.nl"])');
    expect(document.documentElement.getAttribute('data-nsp-role-account-switcher-owner')).toBe('1');

    await new Promise((resolve) => setTimeout(resolve, 240));
    expect(overlayShadow()?.querySelector('.entry-label')?.textContent).toBe('Administrator');
    expect(document.querySelector('[data-native-role-menu]')).toBeNull();
    expect(document.documentElement.getAttribute('data-nsp-role-account-capture')).toBe('1');

    // NetSuite may recreate the hover menu while the pointer remains over the
    // trigger. The hiding contract must remain armed until RaccoDeck closes.
    const reopenedMenu = document.createElement('div');
    reopenedMenu.dataset.nativeRoleMenu = 'reopened-on-hover';
    reopenedMenu.dataset.widget = 'Popover';
    reopenedMenu.setAttribute('role', 'dialog');
    reopenedMenu.innerHTML = '<a href="/app/login/secure/changerole.nl?id=3~ADMIN">Administrator</a>';
    document.body.append(reopenedMenu);
    expect(document.documentElement.getAttribute('data-nsp-role-account-capture')).toBe('1');

    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    expect(document.documentElement.hasAttribute('data-nsp-role-account-capture')).toBe(false);
  });

  it('opens from Redwood pointer hover without requiring a click', async () => {
    const native = installNativeMenu();
    native.trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));

    expect(overlayShadow()?.querySelector('.shell')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-nsp-role-account-capture')).toBe('1');
  });

  it('falls back to the native menu when the browser top layer is unavailable', () => {
    Object.defineProperty(HTMLElement.prototype, 'showPopover', {
      configurable: true,
      value: undefined,
    });
    const native = installNativeMenu();
    native.trigger.click();

    expect(overlayShadow()).toBeNull();
    expect(document.querySelector('[data-native-role-menu]')).toBeTruthy();
    expect(document.documentElement.hasAttribute('data-nsp-role-account-capture')).toBe(false);
  });

  it('repositions after a late NetSuite header mutation', async () => {
    const native = installNativeMenu();
    let bottom = 56;
    vi.spyOn(native.trigger, 'getBoundingClientRect').mockImplementation(() => ({
      bottom,
      height: 36,
      left: 400,
      right: 520,
      top: bottom - 36,
      width: 120,
      x: 400,
      y: bottom - 36,
      toJSON: () => ({}),
    }));
    native.trigger.click();
    const host = document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')!;
    expect(host.style.top).toBe('64px');

    bottom = 104;
    document.body.append(document.createElement('nav'));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(host.style.top).toBe('112px');
  });

  it('cleans the top layer across ten open and close cycles', async () => {
    const native = installNativeMenu();
    for (let cycle = 0; cycle < 10; cycle += 1) {
      native.trigger.click();
      expect(document.querySelectorAll('[data-nsp-overlay-owner="role-account-switcher"]')).toHaveLength(1);
      expect(document.querySelector<HTMLElement>('[data-nsp-overlay-owner="role-account-switcher"]')
        ?.getAttribute('data-test-popover-open')).toBe('1');
      document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      expect(document.querySelector('[data-nsp-overlay-owner="role-account-switcher"]')).toBeNull();
      expect(document.documentElement.hasAttribute('data-nsp-role-account-capture')).toBe(false);
      await Promise.resolve();
    }
  });

  it('keeps the custom owner mounted across native expansion and favorite persistence', async () => {
    const native = installNativeMenu();
    native.trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400));

    const favorite = overlayShadow()?.querySelector<HTMLButtonElement>('[data-favorite-toggle]');
    expect(favorite).toBeTruthy();
    const groupKey = favorite?.dataset.favoriteToggle ?? '';
    favorite?.click();
    expect(overlayShadow()?.querySelector(`[data-favorite-toggle="${groupKey}"]`)?.getAttribute('aria-pressed')).toBe('true');

    await entry.onPageLoad?.({
      settings: { configJson: JSON.stringify({ favorites: [groupKey], schemaVersion: 1 }) },
      url: location.href,
    });
    expect(overlayShadow()?.querySelector('.shell')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-nsp-role-account-capture')).toBe('1');
  });

  it('keeps the popover mounted when Redwood replaces its semantic trigger during opening', async () => {
    installReplacingNativeMenu().click();
    await new Promise((resolve) => setTimeout(resolve, 240));

    expect(overlayShadow()?.querySelector('.entry-label')?.textContent).toBe('Administrator');
    expect(document.querySelector('button[aria-label="Change Role"]')).toBeTruthy();
    expect(document.querySelector('[data-native-role-menu]')).toBeNull();
  });

  it('removes stale hover bindings when the content-script scope is invalidated', async () => {
    await entry.onDisable?.({ url: location.href });
    const scope = new LifecycleScope();
    await entry.onEnable?.({ scope, settings: {}, url: location.href });
    const native = installNativeMenu();

    await scope.dispose();
    native.trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await Promise.resolve();

    expect(overlayShadow()).toBeNull();
    expect(document.documentElement.hasAttribute('data-nsp-role-account-capture')).toBe(false);
    expect(document.documentElement.hasAttribute('data-nsp-role-account-switcher-owner')).toBe(false);
  });

  it('reveals the already-open native menu when capture fails without cache', async () => {
    state.captured = null;
    const native = installNativeMenu();
    native.trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 240));

    expect(overlayShadow()).toBeNull();
    expect(document.querySelector('[data-native-role-menu]')).toBeTruthy();
    expect(document.documentElement.hasAttribute('data-nsp-role-account-capture')).toBe(false);
  });

  it('keeps cached rows and offers a deliberate native fallback after refresh failure', async () => {
    state.cached = snapshot;
    state.captured = null;
    const native = installNativeMenu();
    native.trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 240));

    const shadow = overlayShadow();
    expect(shadow?.querySelector('.entry-label')?.textContent).toBe('Administrator');
    expect(shadow?.querySelector('[data-use-native]')).toBeTruthy();
    expect(document.querySelector('[data-native-role-menu]')).toBeTruthy();
    (shadow?.querySelector('[data-use-native]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(overlayShadow()).toBeNull();
    expect(document.querySelector('[data-native-role-menu]')).toBeTruthy();
  });

  it('delegates handleLaunchAskOracle to the native Ask Oracle destination', () => {
    const originalOpen = window.open;
    const openMock = vi.fn();
    window.open = openMock;
    try {
      handleLaunchAskOracle();
      expect(openMock).toHaveBeenCalledWith('/app/askoracle.nl', '_blank');
    } finally {
      window.open = originalOpen;
    }
  });
});

