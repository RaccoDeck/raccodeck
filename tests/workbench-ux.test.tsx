// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import { createShadowPanel } from '../src/core/ui-kit/shadow-panel';
import {
  claimOverlay,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../src/core/ui-kit/overlay-layer-manager';
import { presentWorkbench as openWorkbench } from '../src/core/ui-kit/workbench';
import { disposeLocaleRuntime, setLocalePreference } from '../src/ui/i18n';
import {
  cleanupEnvironmentContextBanner,
  renderEnvironmentContextBanner,
} from '../src/modules/environment-context-banner/module.entry';

const browserMock = vi.hoisted(() => ({
  runtime: {
    sendMessage: vi.fn(async (message: { correlationId?: string }) => ({
      correlationId: message.correlationId,
      ok: true,
      schemaVersion: 1,
      source: 'netsuite-powertoys-feature-storage',
    })),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const manualLauncherIds = [
  'command-palette',
  'field-highlighter',
  'field-id-overlay',
  'record-inspector',
  'record-direct-navigator',
  'record-editor-power-mode',
  'bulk-admin-studio',
  'customization-dependency-map',
  'record-exporter',
  'copy-smart-link',
  'record-tab-presets',
  'form-field-documentation-generator',
  'json-field-inspector',
  'form-switcher-readonly',
  'page-diagnostics',
  'saved-search-exporter',
  'saved-search-native-actions',
  'field-sublist-metadata',
  'advanced-field-help-panel',
  'automated-string-ids',
  'page-local-index',
  'page-snapshot-exporter',
  'record-script-workflow-viewer',
  'related-records-tree-lite',
  'required-field-checklist',
  'system-notes-exporter',
  'role-permission-diff-viewer',
  'role-permission-exporter',
  'role-permission-inspector',
  'workflow-documentation-generator',
  'script-concurrency-heatmap',
  'script-deployment-summary',
  'script-deployment-url-helper',
  'script-id-auditor',
  'script-log-exporter',
  'bundle-suiteapp-inventory',
  'cache-invalidation-checklist',
  'code-field-viewer',
  'dataset-workbook-report-exporter',
  'csv-import-status-exporter',
  'export-history-audit',
  'visible-table-exporter',
  'file-cabinet-navigator',
  'file-cabinet-write-lab',
  'suitescript-visible-file-search',
  'suitescript-content-search',
  'formula-helper-documenter',
  'workflow-field-finder',
  'advanced-pdf-bfo-linter',
  'advanced-pdf-template-documenter',
  'email-template-documenter',
  'mass-update-documenter',
  'menu-path-copier',
  'erd-schema-visualizer',
  'nextservice-config-json',
  'oauth2-setup-guide',
  'quick-search-palette',
  'url-context-tools',
  'split-view-shell',
  'snippet-library',
  'feature-credits-center',
  'compatibility-matrix',
  'config-page-exporter',
  'search-result-column-inspector',
  'search-result-exporter',
  'mfa-trust-device',
  'session-browser-studio',
  'session-health-diagnostics',
  'script-file-lab',
  'script-workspace-helper',
  'sublist-workbench',
  'suite-runner-gated',
  'suitelet-context-panel',
  'suitelet-forge-scaffold',
  'suiteql-schema-explorer-lite',
  'suiteql-scratchpad-readonly',
  'script-analyzer-lite',
  'suitescript-converter',
  'timesheet-utilisation-helper',
  'global-shortcuts-manager',
  'gl-impact-live-simulator',
  'recent-netsuite-pages',
  'integration-log-reporting',
  'suitescript-repl-studio',
  'suiteql-query-visualizer',
  'customization-quick-finder',
].sort();

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 10);
  });
}

function pressEscape(target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key: 'Escape',
  });
  target.dispatchEvent(event);
  return event;
}

describe('Command Center UX metadata', () => {
  afterEach(async () => {
    pressEscape(document);
    await nextTick();
    document.getElementById('nsp-command-center')?.remove();
    document.documentElement.innerHTML = '';
    disposeLocaleRuntime();
    vi.clearAllMocks();
  });

  it('normalizes required UX metadata for every registered module', () => {
    for (const feature of featureRegistry) {
      expect(feature.iconKey, feature.id).toBeTruthy();
      expect(feature.groupKey, feature.id).toBeTruthy();
      expect(feature.surface, feature.id).toBeTruthy();
      expect(Array.isArray(feature.keywords), feature.id).toBe(true);
      expect(typeof feature.recommended, feature.id).toBe('boolean');
      expect(typeof feature.experimental, feature.id).toBe('boolean');
    }
  });

  it('keeps required launcher workflows available with their intended default states', () => {
    const requiredLauncherIds = [
      'advanced-pdf-template-documenter',
      'automated-string-ids',
      'command-palette',
      'csv-import-status-exporter',
      'dashboard-portlet-refresher',
      'quick-search-palette',
      'record-inspector',
      'suitelet-context-panel',
      'suiteql-scratchpad-readonly',
      'workflow-documentation-generator',
      'file-cabinet-write-lab',
      'record-direct-navigator',
      'record-editor-power-mode',
      'script-file-lab',
      'suite-runner-gated',
    ];

    for (const id of requiredLauncherIds) {
      expect(featureRegistry.find((feature) => feature.id === id)?.defaultEnabled, id).toBe(false);
    }
    expect(featureRegistry.find((feature) => feature.id === 'formula-helper-documenter')?.defaultEnabled)
      .toBe(false);
    expect(featureRegistry.find((feature) => feature.id === 'saved-search-exporter')?.defaultEnabled)
      .toBe(false);
    expect(featureRegistry.find((feature) => feature.id === 'saved-search-native-actions')?.defaultEnabled)
      .toBe(false);
  });

  it('makes every launcher tool available as a Command Center panel', async () => {
    const launcherIds = featureRegistry
      .filter((feature) => feature.surface === 'launcher')
      .map((feature) => feature.id)
      .sort();

    expect(launcherIds).toEqual(manualLauncherIds);

    for (const feature of featureRegistry.filter((candidate) => manualLauncherIds.includes(candidate.id))) {
      expect(feature.surface, feature.id).toBe('launcher');
      const entry = await feature.load();
      expect(typeof entry.renderPanel, feature.id).toBe('function');
    }
  }, 30000);

  it('keeps inline and background modules out of the launcher surface', () => {
    for (const feature of featureRegistry.filter((candidate) => !manualLauncherIds.includes(candidate.id))) {
      expect(feature.surface, feature.id).not.toBe('launcher');
    }
  });

  it('opens one menu-safe Command Center instance and closes it with Escape', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    openWorkbench({ initialFeatureId: 'record-inspector', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    expect(document.querySelectorAll('#nsp-command-center')).toHaveLength(1);
    expect(document.querySelectorAll('[data-nsp-overlay-portal="1"]')).toHaveLength(1);
    const host = document.getElementById('nsp-command-center')!;
    expect(host.dataset.nspOverlayOwner).toBe('command-center');
    expect(host.dataset.nspOverlaySlot).toBe('workbench');
    expect(host.dataset.nspOverlayLayer).toBe('modal');
    expect(host.dataset.nspOverlayLane).toBe('free');
    const dialog = host.shadowRoot?.querySelector('.workbench');
    expect(dialog?.getAttribute('role')).toBe('dialog');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('nsp-command-center-title');
    expect(host.shadowRoot?.querySelector('#nsp-command-center-title')?.textContent).toBe('Command Center');
    expect(host.shadowRoot?.querySelector('footer')?.getAttribute('role')).toBe('status');
    const styleText = host.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain('position: fixed');
    expect(styleText).toContain('width: min(1480px, calc(100vw - 32px))');
    expect(styleText).toContain('height: min(920px, 100%)');
    expect(styleText).toContain('--nsp-redwood-band');

    pressEscape(document);
    await nextTick();

    expect(document.querySelectorAll('#nsp-command-center')).toHaveLength(0);
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('keeps the shared shell inside the space below native menus in normal, narrow and expanded layouts', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    const host = document.getElementById('nsp-command-center')!;
    const styleText = host.shadowRoot?.querySelector('style')?.textContent ?? '';
    // These are layout contract assertions; real geometry is qualified in the browser fixture.
    expect(styleText).toContain('--nsp-workbench-top: max(112px, calc((100vh - 920px) / 2))');
    expect(styleText).toContain('--nsp-workbench-top: max(112px, calc((100dvh - 920px) / 2))');
    expect(styleText).toContain('padding: var(--nsp-workbench-top) var(--nsp-workbench-edge-gap) var(--nsp-workbench-edge-gap)');
    expect(styleText).toContain('grid-template-rows: minmax(0, 1fr)');
    expect(styleText).toContain('max-height: 100%');
    expect(styleText).toMatch(/\.backdrop:has\(\.workbench\.is-suiteql-expanded\),\s*\.backdrop:has\(\.workbench\.is-expanded\)\s*\{[^}]*--nsp-workbench-top: 112px/);
    expect(styleText).toMatch(/\.workbench\.is-suiteql-expanded,\s*\.workbench\.is-expanded\s*\{\s*height: 100%;\s*width: 100%;/);
    expect(styleText).toContain('.backdrop { --nsp-workbench-edge-gap: 10px; }');
    expect(styleText).toContain('.workbench { grid-template-rows: auto minmax(160px, 1fr) auto; overflow: auto; }');
    expect(host.dataset.nspOverlayLayer).toBe('modal');
    expect(Number(host.style.zIndex)).toBeLessThanOrEqual(99);
  });

  it.each(['hidden', 'aria-hidden', 'display', 'visibility', 'collapse', 'inert'] as const)('wraps modal Tab only among eligible owned controls, excluding %s ancestors', async mode => {
    openWorkbench({ initialFeatureId: 'command-palette', docked: false, context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();
    const host = document.getElementById('nsp-command-center')!;
    const root = host.shadowRoot!;
    const stage = root.querySelector<HTMLElement>('.feature-stage')!;
    // Authored owned UI controls exercise the actual mounted shell handler.
    // No Runner/native receiver, Run, capability or successful dispatch is fabricated.
    const eligible = document.createElement('button'); eligible.type = 'button'; eligible.textContent = 'Authored last eligible control';
    const inactive = document.createElement('div');
    if (mode === 'hidden') inactive.hidden = true;
    if (mode === 'aria-hidden') inactive.setAttribute('aria-hidden', 'true');
    if (mode === 'display') inactive.style.display = 'none';
    if (mode === 'visibility') inactive.style.visibility = 'hidden';
    if (mode === 'collapse') inactive.style.visibility = 'collapse';
    if (mode === 'inert') inactive.setAttribute('inert', '');
    const unavailable = document.createElement('button'); unavailable.type = 'button'; unavailable.textContent = 'Authored inactive control';
    const focusUnavailable = vi.spyOn(unavailable, 'focus');
    inactive.append(unavailable); stage.append(eligible, inactive);
    const first = root.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    first.focus();
    const reverse = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true, composed: true });
    first.dispatchEvent(reverse);
    expect(reverse.defaultPrevented).toBe(true);
    expect(root.activeElement).toBe(eligible);
    expect(focusUnavailable).not.toHaveBeenCalled();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, composed: true });
    eligible.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(root.activeElement).toBe(first);
    expect(focusUnavailable).not.toHaveBeenCalled();
  });

  it('delegates modal Escape ordering and focus restoration to the overlay manager', async () => {
    document.documentElement.innerHTML = '<head></head><body><button id="page-action">Page action</button></body>';
    const pageButton = document.getElementById('page-action') as HTMLButtonElement;
    pageButton.focus();

    openWorkbench({
      initialFeatureId: 'command-palette',
      context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
    });
    await nextTick();

    const workbenchHost = document.getElementById('nsp-command-center')!;
    let topModalLease: OverlayLease | undefined;
    const closeTopModal = vi.fn(() => {
      topModalLease?.release();
      topModalLease = undefined;
    });
    topModalLease = claimOverlay({
      document,
      owner: 'workbench-modal-ownership-test',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: closeTopModal,
    });
    const topModalHost = topModalLease.host;
    const topModalButton = document.createElement('button');
    topModalButton.textContent = 'Top modal action';
    topModalHost.append(topModalButton);
    topModalButton.focus();

    expect(document.activeElement).toBe(topModalButton);
    expect(workbenchHost.hasAttribute('inert')).toBe(true);
    expect(workbenchHost.getAttribute('aria-hidden')).toBe('true');

    const topEscape = pressEscape(topModalButton);
    await nextTick();

    expect(topEscape.defaultPrevented).toBe(true);
    expect(closeTopModal).toHaveBeenCalledTimes(1);
    expect(topModalHost.isConnected).toBe(false);
    expect(document.getElementById('nsp-command-center')).toBe(workbenchHost);
    expect(workbenchHost.hasAttribute('inert')).toBe(false);
    expect(workbenchHost.hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(workbenchHost);

    const workbenchEscape = pressEscape(workbenchHost);
    await nextTick();

    expect(workbenchEscape.defaultPrevented).toBe(true);
    expect(closeTopModal).toHaveBeenCalledTimes(1);
    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(document.activeElement).toBe(pageButton);
  });
  it('closes and unsubscribes when the active feature is disabled', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    const listener = browserMock.storage.onChanged.addListener.mock.calls.at(-1)?.[0] as
      | ((changes: Record<string, unknown>, area: string) => void)
      | undefined;
    expect(listener).toBeTypeOf('function');
    browserMock.storage.local.get.mockResolvedValueOnce({
      featureToggles: { 'command-palette': false },
    });

    listener?.({ featureToggles: { newValue: { 'command-palette': false } } }, 'local');
    await nextTick();

    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(browserMock.storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
  });
  it('removes legacy bottom-right ShadowPanel hosts when opening the Command Center', async () => {
    const legacyHost = document.createElement('div');
    legacyHost.id = 'nsp-command-palette';
    const legacyRoot = legacyHost.attachShadow({ mode: 'open' });
    const legacyPanel = document.createElement('section');
    legacyPanel.className = 'panel';
    legacyPanel.textContent = 'Command Palette';
    legacyRoot.append(legacyPanel);
    document.documentElement.append(legacyHost);

    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    expect(document.getElementById('nsp-command-palette')).toBeNull();
    expect(document.querySelectorAll('#nsp-command-center')).toHaveLength(1);
  }, 15000);

  it('keeps managed panels alive when the modal Workbench opens and closes', async () => {
    document.documentElement.innerHTML = '<head></head><body><main>Home</main></body>';
    const url = 'https://td3050000.app.netsuite.com/app/center/card.nl';
    const panel = createShadowPanel({ id: 'coexistence-panel', title: 'Coexistence' });
    expect(renderEnvironmentContextBanner(document, url)).toBe(true);

    openWorkbench({ initialFeatureId: 'command-palette', context: { url } });
    await nextTick();

    const portal = document.querySelector('[data-nsp-overlay-portal="1"]');
    const bannerHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="environment-context-banner"][data-nsp-overlay-slot="banner"]',
    );
    expect(document.querySelectorAll('[data-nsp-overlay-portal="1"]')).toHaveLength(1);
    expect(panel.host.isConnected).toBe(true);
    expect(panel.host.dataset.nspOverlayLane).toBe('bottom-end');
    expect(bannerHost?.dataset.nspOverlayLane).toBe('bottom-start');
    expect(document.getElementById('nsp-command-center')?.dataset.nspOverlayLayer).toBe('modal');

    pressEscape(document);
    await nextTick();

    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(panel.host.isConnected).toBe(true);
    expect(bannerHost?.isConnected).toBe(true);
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBe(portal);

    cleanupEnvironmentContextBanner(document);
    expect(panel.host.isConnected).toBe(true);
    expect(bannerHost?.isConnected).toBe(false);

    panel.destroy();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });
  it('preserves panels and banners created after the modal Workbench', async () => {
    document.documentElement.innerHTML = '<head></head><body><main>Home</main></body>';
    const url = 'https://td3050000.app.netsuite.com/app/center/card.nl';

    openWorkbench({ initialFeatureId: 'command-palette', context: { url } });
    await nextTick();

    const workbenchHost = document.getElementById('nsp-command-center')!;
    const portal = document.querySelector('[data-nsp-overlay-portal="1"]');
    const panel = createShadowPanel({ id: 'late-coexistence-panel', title: 'Late coexistence' });
    expect(renderEnvironmentContextBanner(document, url)).toBe(true);
    const bannerHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="environment-context-banner"][data-nsp-overlay-slot="banner"]',
    );

    expect(document.querySelectorAll('[data-nsp-overlay-portal="1"]')).toHaveLength(1);
    expect(panel.host.isConnected).toBe(true);
    expect(bannerHost?.isConnected).toBe(true);

    pressEscape(workbenchHost);
    await nextTick();

    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(panel.host.isConnected).toBe(true);
    expect(bannerHost?.isConnected).toBe(true);
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBe(portal);

    cleanupEnvironmentContextBanner(document);
    panel.destroy();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });
  it('opens in a focused view and reveals the full launcher rail only on request', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    const host = document.getElementById('nsp-command-center')!;
    expect(host.shadowRoot?.querySelector('[data-nsp-feature-rail]')).toBeNull();
    expect(host.shadowRoot?.textContent).toContain('Browse all');

    const browse = host.shadowRoot?.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]');
    expect(browse?.textContent).toBe('Browse all');
    browse!.click();
    await nextTick();

    const railText = host.shadowRoot?.querySelector('[data-nsp-feature-rail]')?.textContent ?? '';
    expect(railText).toContain('All launchers');
    expect(host.shadowRoot?.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')?.textContent).toBe('Hide list');
  }, 15_000);

  it.each([
    { locale: 'en', docked: false }, { locale: 'fr', docked: false },
    { locale: 'en', docked: true }, { locale: 'fr', docked: true },
  ] as const)('preserves the connected panel and focus across Browse toggles in $locale docked=$docked', async ({ locale, docked }) => {
    await setLocalePreference(locale);
    openWorkbench({ initialFeatureId: 'command-palette', docked, context: { url: 'https://fixture.app.netsuite.com/app/common/search/search.nl?id=42&e=T' } });
    await nextTick();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const shell = root.querySelector<HTMLElement>('.workbench')!;
    const stage = root.querySelector<HTMLElement>('.feature-stage')!;
    const search = root.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    const browse = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')!;
    const backtop = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]')!;
    const draft = document.createElement('textarea'); draft.value = 'Authored unsaved panel text'; stage.append(draft);
    stage.scrollTop = 200; stage.dispatchEvent(new Event('scroll'));
    const observer = new MutationObserver(() => {});
    observer.observe(shell.parentElement!, { childList: true });
    try {
      for (const show of [true, false, true, false]) {
        browse.focus(); browse.click();
        expect(root.querySelector('[data-nsp-workbench-search]'), 'Browse must not detach the editing shell').toBe(search);
        expect(root.activeElement).toBe(browse);
        expect(root.querySelector('.workbench')).toBe(shell);
        expect(root.querySelector('.feature-stage')).toBe(stage);
        expect(root.querySelector('[data-nsp-workbench-back-top]')).toBe(backtop);
        expect(stage.contains(draft)).toBe(true); expect(draft.value).toBe('Authored unsaved panel text');
        expect(stage.scrollTop).toBe(200); expect(backtop.hidden).toBe(false);
        expect(!!root.querySelector('[data-nsp-feature-rail]')).toBe(show);
        expect(browse.textContent).toBe(locale === 'fr' ? (show ? 'Masquer la liste' : 'Tout parcourir') : (show ? 'Hide list' : 'Browse all'));
        expect(observer.takeRecords().flatMap(record => [...record.removedNodes])).not.toContain(shell);
      }
    } finally { observer.disconnect(); }
  });

  it('replaces the stage return-to-top control on docking and feature switch and disposes it on close', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const oldStage = root.querySelector<HTMLElement>('.feature-stage')!;
    const oldButton = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]')!;
    oldStage.scrollTop = 200;
    oldStage.dispatchEvent(new Event('scroll'));
    expect(oldButton.hidden).toBe(false);

    root.querySelector<HTMLButtonElement>('[data-nsp-workbench-dock]')!.click();
    expect(oldButton.isConnected).toBe(false);
    expect(oldButton.disabled).toBe(true);
    oldStage.dispatchEvent(new Event('scroll'));
    expect(oldButton.hidden).toBe(true);
    await nextTick();

    const intermediate = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]')!;
    expect(intermediate).not.toBe(oldButton);
    openWorkbench({ initialFeatureId: 'record-inspector', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    expect(intermediate.isConnected).toBe(false);
    expect(intermediate.disabled).toBe(true);
    await nextTick();
    const current = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]')!;
    expect(root.querySelectorAll('[data-nsp-workbench-back-top]')).toHaveLength(1);
    pressEscape(document);
    expect(current.isConnected).toBe(false);
    expect(current.disabled).toBe(true);
  });

  it('localizes the existing stage return-to-top control without replacing the panel', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const stage = root.querySelector<HTMLElement>('.feature-stage')!;
    const button = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]')!;
    stage.scrollTop = 200;
    stage.dispatchEvent(new Event('scroll'));
    await setLocalePreference('fr');
    expect(root.querySelector('.feature-stage')).toBe(stage);
    expect(root.querySelector('[data-nsp-workbench-back-top]')).toBe(button);
    expect(button.getAttribute('aria-label')).toBe('Retour en haut');
    expect(button.title).toBe('Retour en haut');
    expect(stage.scrollTop).toBe(200);
    expect(button.hidden).toBe(false);
  });

  it.each(['en', 'fr'] as const)('keeps the live %s search input connected while typing reveals and hides the rail', async (locale) => {
    await setLocalePreference(locale);
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://fixture.app.netsuite.com/app/common/search/search.nl?id=42&e=T' } });
    await nextTick();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const search = root.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    const stage = root.querySelector<HTMLElement>('.feature-stage')!;
    search.focus();
    expect(root.querySelector('[data-nsp-feature-rail]')).toBeNull();
    let typed = '';
    for (const character of 'Page Diagnostics') {
      typed += character;
      search.value = typed;
      search.setSelectionRange(typed.length, typed.length);
      search.dispatchEvent(new InputEvent('input', { data: character, inputType: 'insertText', bubbles: true, composed: true }));
      expect(root.querySelector('[data-nsp-workbench-search]'), 'Typing must not replace its native input').toBe(search);
      expect(search.isConnected).toBe(true);
      expect(root.activeElement).toBe(search);
      expect(search.value).toBe(typed);
      expect(search.selectionStart).toBe(typed.length);
      expect(root.querySelector('.feature-stage')).toBe(stage);
    }
    expect(root.querySelector('[data-nsp-feature-rail]')).not.toBeNull();
    search.value = '';
    search.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true, composed: true }));
    expect(root.querySelector('[data-nsp-feature-rail]')).toBeNull();
    expect(root.querySelector('[data-nsp-workbench-search]')).toBe(search);
    expect(root.activeElement).toBe(search);
    search.value = 'page-diagnostics';
    search.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    expect(root.querySelector('[data-nsp-feature-rail]')).not.toBeNull();
    expect(root.querySelector('.feature-stage')).toBe(stage);
    expect(root.querySelector('[data-nsp-workbench-search]')).toBe(search);
  });

  it('does not steal focus after a search visibility transition when the user moves to another control', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://fixture.app.netsuite.com/app/common/search/search.nl?id=42&e=T' } });
    await nextTick();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const search = root.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    search.focus(); search.value = 'P';
    search.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    const browse = root.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')!;
    browse.focus();
    await nextTick();
    expect(root.activeElement, 'Search must not schedule a later focus grab').toBe(browse);
  });

  it('ignores a retained search input from a closed shell after another Workbench opens', async () => {
    const options = { initialFeatureId: 'command-palette', context: { url: 'https://fixture.app.netsuite.com/app/common/search/search.nl?id=42&e=T' } };
    openWorkbench(options);
    await nextTick();
    const oldRoot = document.getElementById('nsp-command-center')!.shadowRoot!;
    const retired = oldRoot.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    oldRoot.querySelector<HTMLButtonElement>('[data-nsp-workbench-close]')!.click();
    openWorkbench(options);
    await nextTick();
    const currentRoot = document.getElementById('nsp-command-center')!.shadowRoot!;
    const currentSearch = currentRoot.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    expect(currentRoot.querySelector('[data-nsp-feature-rail]')).toBeNull();
    retired.value = 'unrequested retained filter';
    retired.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    expect(currentRoot.querySelector('[data-nsp-feature-rail]'), 'A retired shell must not filter its successor').toBeNull();
    expect(currentSearch.value).toBe('');
    expect(currentRoot.activeElement).toBe(currentSearch);
  });

  it('filters both recommended shortcuts and the launcher list from the global search', async () => {
    openWorkbench({ initialFeatureId: 'command-palette', context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } });
    await nextTick();

    const host = document.getElementById('nsp-command-center')!;
    const search = host.shadowRoot?.querySelector<HTMLInputElement>('[data-nsp-workbench-search]');
    expect(search).toBeTruthy();

    search!.value = 'no launcher should match this phrase';
    search!.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    const railText = host.shadowRoot?.querySelector('[data-nsp-feature-rail]')?.textContent ?? '';
    expect(railText).not.toContain('Recommended');
    expect(railText).toContain('All launchers');
  });
});
