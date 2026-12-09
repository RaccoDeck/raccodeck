// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';

const harness = vi.hoisted(() => ({
  deactivationListener: undefined as
    | ((event: { featureId: string }) => void)
    | undefined,
  deactivationUnsubscribe: vi.fn(),
  latestIntent: {
    featureId: 'command-palette',
    generation: 1,
    pending: false,
  },
  latestPanelHelpers: undefined as FeaturePanelHelpers | undefined,
  launchFeature: vi.fn(),
  panelDisposed: vi.fn(),
  panelStartsBusy: false,
  panelMountPending: undefined as Promise<void> | undefined,
  panelWorkPending: undefined as Promise<void> | undefined,
  panelThrows: false,
  resolveFeatureLaunch: vi.fn(),
  storageListener: undefined as
    | ((changes: {
        nextToggles?: Record<string, boolean>;
        settingsChanged: boolean;
        togglesChanged: boolean;
      }) => void)
    | undefined,
  storageUnsubscribe: vi.fn(),
}));

vi.mock('../src/core/content-orchestrator', () => ({
  getLatestFeatureLaunchIntent: () => harness.latestIntent,
  launchFeature: harness.launchFeature,
}));

vi.mock('../src/core/feature-launch-service', () => ({
  resolveFeatureLaunch: harness.resolveFeatureLaunch,
}));

vi.mock('../src/core/feature-lifecycle-events', () => ({
  notifyFeatureDeactivated(featureId: string) {
    harness.deactivationListener?.({ featureId });
  },
  subscribeToFeatureDeactivation(
    listener: (event: { featureId: string }) => void,
  ) {
    harness.deactivationListener = listener;
    return () => {
      harness.deactivationUnsubscribe();
      if (harness.deactivationListener === listener) {
        harness.deactivationListener = undefined;
      }
    };
  },
}));

vi.mock('../src/core/storage/feature-toggles', () => ({
  subscribeToFeatureStorage(
    listener: (changes: {
      nextToggles?: Record<string, boolean>;
      settingsChanged: boolean;
      togglesChanged: boolean;
    }) => void,
  ) {
    harness.storageListener = listener;
    return () => {
      harness.storageUnsubscribe();
      if (harness.storageListener === listener) {
        harness.storageListener = undefined;
      }
    };
  },
}));

vi.mock('../src/core/feature-loader', () => ({
  loadFeatureEntry: vi.fn(async (feature: { id: string }) => ({
    renderPanel(
      container: HTMLElement,
      context: {
        scope?: {
          add(disposable: () => void): void;
        };
      },
      helpers: FeaturePanelHelpers,
    ) {
      harness.latestPanelHelpers = helpers;
      container.textContent = `Panel ${feature.id}`;
      context.scope?.add(() => harness.panelDisposed(feature.id));
      if (harness.panelStartsBusy) helpers.setBusy(true);
      if (harness.panelWorkPending) void harness.panelWorkPending.then(() => helpers.setBusy(false));
      if (harness.panelThrows) throw new Error('Synthetic panel failure');
      return harness.panelMountPending;
    },
  })),
}));

import { notifyFeatureDeactivated } from '../src/core/feature-lifecycle-events';
import { presentWorkbench } from '../src/core/ui-kit/workbench';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/center/card.nl';

function deferred<T = void>(): {
  promise: Promise<T>;
  reject: (reason?: unknown) => void;
  resolve: (value: T | PromiseLike<T>) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  await Promise.resolve();
}

function openFeature(featureId = 'command-palette'): void {
  presentWorkbench({
    context: {
      frame: { isTopFrame: true },
      url: NETSUITE_URL,
    },
    initialFeatureId: featureId,
    launchGeneration: harness.latestIntent.generation,
  });
}

describe('Workbench revocation and reconciliation', () => {
  beforeEach(() => {
    harness.deactivationListener = undefined;
    harness.latestIntent = {
      featureId: 'command-palette',
      generation: 1,
      pending: false,
    };
    harness.storageListener = undefined;
    harness.deactivationUnsubscribe.mockClear();
    harness.latestPanelHelpers = undefined;
    harness.launchFeature.mockReset();
    harness.panelDisposed.mockClear();
    harness.panelStartsBusy = false;
    harness.panelMountPending = undefined;
    harness.panelWorkPending = undefined;
    harness.panelThrows = false;
    harness.resolveFeatureLaunch.mockReset();
    harness.storageUnsubscribe.mockClear();
    harness.launchFeature.mockImplementation(async (featureId: string) => {
      harness.latestIntent = {
        featureId,
        generation: harness.latestIntent.generation + 1,
        pending: true,
      };
      return { ok: true };
    });
    harness.resolveFeatureLaunch.mockResolvedValue({});
  });

  afterEach(async () => {
    document
      .getElementById('nsp-command-center')
      ?.shadowRoot?.querySelector<HTMLButtonElement>(
        '[aria-label="Close Command Center"]',
      )
      ?.click();
    await settle();
    document.documentElement.innerHTML = '';
  });

  it('keeps the mounted draft when browsing and searching the feature rail', async () => {
    openFeature(); await settle();
    const root = document.getElementById('nsp-command-center')!.shadowRoot!;
    const stage = root.querySelector('.feature-stage')!;
    const draft = document.createElement('textarea'); draft.value = 'unsaved'; stage.append(draft);
    root.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')!.click();
    await settle();
    expect(root.querySelector('.feature-stage')).toBe(stage);
    expect(root.querySelector('textarea')).toBe(draft);
    expect(harness.panelDisposed).not.toHaveBeenCalled();
    const search = root.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')!;
    search.value = 'record'; search.dispatchEvent(new Event('input'));
    await settle();
    expect(root.querySelector('textarea')!.value).toBe('unsaved');
    expect(harness.panelDisposed).not.toHaveBeenCalled();
  });

  it('vetoes close and panel replacement, then accepts an explicit leave', async () => {
    openFeature(); await settle();
    const helpers = harness.latestPanelHelpers!;
    const guard = vi.fn(() => false);
    expect(helpers.setBeforeLeave).toBeTypeOf('function');
    helpers.setBeforeLeave!(guard);
    helpers.close(); await settle();
    expect(document.getElementById('nsp-command-center')).not.toBeNull();
    openFeature('record-inspector'); await settle();
    expect(document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.feature-stage')!.textContent).toContain('command-palette');
    expect(harness.panelDisposed).not.toHaveBeenCalled();
    guard.mockReturnValue(true);
    helpers.close(); await settle();
    expect(document.getElementById('nsp-command-center')).toBeNull();
  });

  it('coalesces repeated close requests and ignores stale guard resolutions', async () => {
    openFeature(); await settle();
    const pending = deferred<boolean>();
    const guard = vi.fn(() => pending.promise);
    harness.latestPanelHelpers!.setBeforeLeave!(guard);
    harness.latestPanelHelpers!.close(); harness.latestPanelHelpers!.close();
    expect(guard).toHaveBeenCalledTimes(1);
    notifyFeatureDeactivated('command-palette'); await settle();
    openFeature('record-inspector'); await settle();
    pending.resolve(true); await settle();
    expect(document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.feature-stage')!.textContent).toContain('record-inspector');
  });

  it('owns expanded panel layout and resets it when switching or reopening', async () => {
    openFeature(); await settle();
    const oldHelpers = harness.latestPanelHelpers!;
    oldHelpers.setExpanded?.(true);
    expect(document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!.classList.contains('is-expanded')).toBe(true);
    openFeature('record-inspector'); await settle();
    oldHelpers.setExpanded?.(true);
    expect(document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!.classList.contains('is-expanded')).toBe(false);
    harness.latestPanelHelpers!.setExpanded?.(true);
    harness.latestPanelHelpers!.close();
    oldHelpers.setExpanded?.(true);
    openFeature(); await settle();
    expect(document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!.classList.contains('is-expanded')).toBe(false);
  });

  it('preserves automatic panel activity after the shell mount completes', async () => {
    const work = deferred();
    harness.panelStartsBusy = true;
    harness.panelWorkPending = work.promise;
    openFeature(); await settle();
    const dialog = document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!;
    expect(dialog.getAttribute('aria-busy')).toBe('true');
    work.resolve(); await settle();
    expect(dialog.getAttribute('aria-busy')).toBe('false');
  });

  it('keeps the mount busy even when panel activity completes first', async () => {
    const mounting = deferred();
    harness.panelMountPending = mounting.promise;
    openFeature(); await settle();
    harness.latestPanelHelpers!.setBusy(false);
    const dialog = document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!;
    expect(dialog.getAttribute('aria-busy')).toBe('true');
    mounting.resolve(); await settle();
    expect(dialog.getAttribute('aria-busy')).toBe('false');
  });

  it('ends mounting activity for a panel with no busy declaration or a failed render', async () => {
    openFeature(); await settle();
    const shadow = document.getElementById('nsp-command-center')!.shadowRoot!;
    expect(shadow.querySelector('.workbench')!.getAttribute('aria-busy')).toBe('false');
    harness.panelStartsBusy = true;
    harness.panelThrows = true;
    openFeature('record-inspector'); await settle();
    expect(shadow.querySelector('.workbench')!.getAttribute('aria-busy')).toBe('false');
    expect(shadow.querySelector('footer')!.textContent).toContain('Synthetic panel failure');
  });

  it('ignores late automatic completion after the panel is replaced', async () => {
    const oldWork = deferred();
    harness.panelStartsBusy = true; harness.panelWorkPending = oldWork.promise;
    openFeature(); await settle();
    harness.panelWorkPending = undefined;
    openFeature('record-inspector'); await settle();
    const dialog = document.getElementById('nsp-command-center')!.shadowRoot!.querySelector('.workbench')!;
    expect(dialog.getAttribute('aria-busy')).toBe('true');
    oldWork.resolve(); await settle();
    expect(dialog.getAttribute('aria-busy')).toBe('true');
    harness.latestPanelHelpers!.setBusy(false);
    expect(dialog.getAttribute('aria-busy')).toBe('false');
  });

  it('closes the active panel and disposes its scope on central revocation', async () => {
    openFeature();
    await settle();

    expect(document.getElementById('nsp-command-center')).not.toBeNull();
    expect(harness.panelDisposed).not.toHaveBeenCalled();

    notifyFeatureDeactivated('command-palette');
    await settle();

    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(harness.panelDisposed).toHaveBeenCalledTimes(1);
    expect(harness.panelDisposed).toHaveBeenCalledWith('command-palette');
  });

  it('revokes the active panel synchronously when its toggle turns off', async () => {
    openFeature();
    await settle();
    harness.resolveFeatureLaunch.mockClear();

    harness.storageListener?.({
      nextToggles: { 'command-palette': false },
      settingsChanged: false,
      togglesChanged: true,
    });

    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(harness.panelDisposed).toHaveBeenCalledWith('command-palette');
    expect(harness.resolveFeatureLaunch).not.toHaveBeenCalled();
  });
  it('closes and disposes the Workbench when storage revalidation rejects an exclusion', async () => {
    openFeature();
    await settle();
    harness.resolveFeatureLaunch.mockRejectedValueOnce(
      new Error('Feature excluded for this role.'),
    );

    harness.storageListener?.({
      nextToggles: { 'command-palette': true },
      settingsChanged: false,
      togglesChanged: true,
    });
    await settle();

    expect(harness.resolveFeatureLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        activateIfDisabled: false,
        featureId: 'command-palette',
        url: NETSUITE_URL,
      }),
    );
    expect(document.getElementById('nsp-command-center')).toBeNull();
    expect(harness.panelDisposed).toHaveBeenCalledWith('command-palette');
  });

  it('does not reopen feature A after a newer user launch intent selects feature B', async () => {
    openFeature();
    await settle();
    const settingsResolution = deferred<object>();
    harness.resolveFeatureLaunch.mockReturnValueOnce(
      settingsResolution.promise,
    );

    harness.storageListener?.({
      settingsChanged: true,
      togglesChanged: false,
    });
    await Promise.resolve();
    expect(harness.resolveFeatureLaunch).toHaveBeenCalledTimes(1);

    const host = document.getElementById('nsp-command-center');
    host?.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')
      ?.click();
    await settle();
    host?.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        '[data-feature-id="record-inspector"]',
      )
      ?.click();
    await Promise.resolve();

    expect(harness.latestIntent.featureId).toBe('record-inspector');
    expect(harness.launchFeature).toHaveBeenCalledTimes(1);
    expect(harness.launchFeature).toHaveBeenCalledWith(
      'record-inspector',
      NETSUITE_URL,
      { isTopFrame: true },
      expect.objectContaining({ activateIfDisabled: true }),
    );

    settingsResolution.resolve({});
    await settle();

    expect(harness.launchFeature).not.toHaveBeenCalledWith(
      'command-palette',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('keeps revalidating after a newer non-panel launch has settled', async () => {
    openFeature();
    await settle();
    harness.latestIntent = {
      featureId: 'contextual-action',
      generation: 2,
      pending: false,
    };
    harness.resolveFeatureLaunch.mockRejectedValueOnce(
      new Error('Feature disabled after the action settled.'),
    );

    harness.storageListener?.({
      nextToggles: { 'command-palette': true },
      settingsChanged: false,
      togglesChanged: true,
    });
    await settle();

    expect(harness.resolveFeatureLaunch).toHaveBeenCalledTimes(1);
    expect(document.getElementById('nsp-command-center')).toBeNull();
  });
  it('does not let a failed settings refresh close a newer panel', async () => {
    openFeature();
    await settle();
    let resolveRefresh!: (value: { error: string; ok: boolean }) => void;
    harness.launchFeature.mockImplementationOnce((featureId: string) => {
      harness.latestIntent = {
        featureId,
        generation: 2,
        pending: true,
      };
      return new Promise((resolve) => {
        resolveRefresh = resolve;
      });
    });

    harness.storageListener?.({
      settingsChanged: true,
      togglesChanged: false,
    });
    await settle();
    expect(harness.launchFeature).toHaveBeenCalledWith(
      'command-palette',
      NETSUITE_URL,
      { isTopFrame: true },
      expect.any(Object),
    );

    harness.latestIntent = {
      featureId: 'record-inspector',
      generation: 3,
      pending: false,
    };
    presentWorkbench({
      context: {
        frame: { isTopFrame: true },
        url: NETSUITE_URL,
      },
      initialFeatureId: 'record-inspector',
      launchGeneration: 3,
    });
    await settle();
    resolveRefresh({ error: 'stale refresh failed', ok: false });
    await settle();

    const host = document.getElementById('nsp-command-center');
    expect(host).not.toBeNull();
    expect(host?.shadowRoot?.textContent).toContain('Panel record-inspector');
  });
  it('makes helpers from a replaced panel inert', async () => {
    openFeature();
    await settle();
    const staleHelpers = harness.latestPanelHelpers;
    expect(staleHelpers).toBeDefined();

    harness.latestIntent = {
      featureId: 'record-inspector',
      generation: 2,
      pending: false,
    };
    presentWorkbench({
      context: {
        frame: { isTopFrame: true },
        url: NETSUITE_URL,
      },
      initialFeatureId: 'record-inspector',
      launchGeneration: 2,
    });
    await settle();
    harness.launchFeature.mockClear();
    const host = document.getElementById('nsp-command-center');
    const statusBefore = host?.shadowRoot?.querySelector('footer')?.textContent;

    staleHelpers?.setStatus('stale status');
    staleHelpers?.setBusy(true);
    await staleHelpers?.openFeature('command-palette');
    staleHelpers?.close();

    expect(document.getElementById('nsp-command-center')).toBe(host);
    expect(host?.shadowRoot?.querySelector('footer')?.textContent).toBe(statusBefore);
    expect(harness.launchFeature).not.toHaveBeenCalled();
  });
  it('removes the central revocation listener when the Workbench closes', async () => {
    openFeature();
    await settle();
    expect(harness.deactivationListener).toBeTypeOf('function');

    document
      .getElementById('nsp-command-center')
      ?.shadowRoot?.querySelector<HTMLButtonElement>(
        '[aria-label="Close Command Center"]',
      )
      ?.click();
    await settle();

    expect(harness.deactivationUnsubscribe).toHaveBeenCalledTimes(1);
    expect(harness.deactivationListener).toBeUndefined();

    notifyFeatureDeactivated('command-palette');
    await settle();
    expect(harness.deactivationUnsubscribe).toHaveBeenCalledTimes(1);
  });
});
