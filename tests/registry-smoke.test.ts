// @vitest-environment happy-dom

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyDOMWindow } from 'happy-dom';
import { featureRegistry, featureRegistryByDomain } from '../src/core/feature-registry';
import { activeModuleDefinitions, moduleCatalog } from '../src/composition/module-catalog';
import { backgroundFeatureRegistry } from '../src/core/background-feature-registry';
import {
  featureActivationDefinitions,
  featureSettingsMigrationDefinitions,
} from '../src/core/feature-runtime-metadata';
import { moduleMetadata } from '../src/composition/module-metadata.generated';
import { backgroundModuleProjections } from '../src/composition/module-background.generated';
import type { FeatureEntry, FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { validateModuleSettingsContract } from '../src/platform/contracts';
import { disposeLocaleRuntime } from '../src/ui/i18n';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import { RECENT_NETSUITE_PAGES_STORAGE_KEY } from '../src/platform/domains/services/recent-net-suite-pages';

const collectionPersistence = vi.hoisted(() => {
  const state = { values: {} as Record<string, unknown> };
  return { state, local: {
    get: async (keys?: string | string[]) => Object.fromEntries((keys === undefined ? Object.keys(state.values)
      : Array.isArray(keys) ? keys : [keys]).map((key) => [key, state.values[key]])),
    set: async (values: Record<string, unknown>) => { Object.assign(state.values, values); },
  } };
});
// The collection module also constructs its production singleton on import.
// Expose only its persistence edge, not a fabricated messaging background.
vi.mock('wxt/browser', () => ({ browser: { storage: { local: collectionPersistence.local } } }));

// This registry lifecycle test has no extension storage runtime. Keep the real
// locale service/catalogues, and isolate only its actual preference-storage edge.
// Storage failures and subscription failure recovery are tested separately.
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const migratedPanelFeatureIds = new Set([
  'advanced-field-help-panel',
  'command-palette',
  'compatibility-matrix',
  'field-highlighter',
  'field-id-overlay',
  'page-snapshot-exporter',
]);

const helpers: FeaturePanelHelpers = {
  close: () => undefined,
  openFeature: async () => undefined,
  setBusy: () => undefined,
  setStatus: () => undefined,
};

function expectNoFeatureResidue(featureId: string): void {
  expect(
    document.querySelectorAll('style[data-nsp-native-bridge]').length,
    `${featureId} left a native bridge stylesheet`,
  ).toBe(0);
  const residualNodes = Array.from(document.querySelectorAll('*')).filter((node) =>
    node.id.startsWith('nsp-')
      || Array.from(node.attributes).some((attribute) => attribute.name.startsWith('data-nsp-')),
  );
  expect(residualNodes, `${featureId} left a RaccoDeck DOM host, marker, or bridge residue`)
    .toHaveLength(0);
}

function trackRecurringRuntimeWork() {
  const activeAnimationFrames = new Set<ReturnType<typeof globalThis.requestAnimationFrame>>();
  const activeIntervals = new Set<ReturnType<typeof globalThis.setInterval>>();
  const activeTimeouts = new Set<ReturnType<typeof globalThis.setTimeout>>();
  const originalClearInterval = globalThis.clearInterval;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const globalListeners: Array<{
    capture: boolean;
    listener: EventListenerOrEventListenerObject;
    target: Document | Window;
    type: string;
  }> = [];
  const listenerTargets = [document, window] as const;
  const originalAddEventListeners = new Map(listenerTargets.map((target) => [
    target,
    target.addEventListener.bind(target),
  ]));
  const originalRemoveEventListeners = new Map(listenerTargets.map((target) => [
    target,
    target.removeEventListener.bind(target),
  ]));

  const captureFrom = (options?: boolean | AddEventListenerOptions): boolean =>
    options === true || (typeof options === 'object' && options?.capture === true);
  const tracksOwnListener = (options?: boolean | AddEventListenerOptions): boolean =>
    !(typeof options === 'object' && options?.signal);

  globalThis.setInterval = ((...args: Parameters<typeof globalThis.setInterval>) => {
    const handle = originalSetInterval(...args);
    activeIntervals.add(handle);
    return handle;
  }) as typeof globalThis.setInterval;
  globalThis.clearInterval = ((handle: ReturnType<typeof globalThis.setInterval>) => {
    activeIntervals.delete(handle);
    return originalClearInterval(handle);
  }) as typeof globalThis.clearInterval;
  globalThis.setTimeout = ((...args: Parameters<typeof globalThis.setTimeout>) => {
    let handle: ReturnType<typeof globalThis.setTimeout>;
    const [callback, ...rest] = args;
    handle = originalSetTimeout((...callbackArgs: unknown[]) => {
      activeTimeouts.delete(handle);
      if (typeof callback === 'function') callback(...callbackArgs);
    }, ...rest);
    activeTimeouts.add(handle);
    return handle;
  }) as typeof globalThis.setTimeout;
  globalThis.clearTimeout = ((handle: ReturnType<typeof globalThis.setTimeout>) => {
    activeTimeouts.delete(handle);
    return originalClearTimeout(handle);
  }) as typeof globalThis.clearTimeout;
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    let handle: ReturnType<typeof globalThis.requestAnimationFrame>;
    handle = originalRequestAnimationFrame((timestamp) => {
      activeAnimationFrames.delete(handle);
      callback(timestamp);
    });
    activeAnimationFrames.add(handle);
    return handle;
  }) as typeof globalThis.requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((handle: ReturnType<typeof globalThis.requestAnimationFrame>) => {
    activeAnimationFrames.delete(handle);
    return originalCancelAnimationFrame(handle);
  }) as typeof globalThis.cancelAnimationFrame;
  for (const target of listenerTargets) {
    const originalAdd = originalAddEventListeners.get(target)!;
    const originalRemove = originalRemoveEventListeners.get(target)!;
    target.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (listener && tracksOwnListener(options)) {
        globalListeners.push({ capture: captureFrom(options), listener, target, type });
      }
      return originalAdd(type, listener, options);
    }) as typeof target.addEventListener;
    target.removeEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | EventListenerOptions,
    ) => {
      const capture = captureFrom(options);
      for (let index = globalListeners.length - 1; index >= 0; index -= 1) {
        const tracked = globalListeners[index];
        if (
          tracked.target === target
          && tracked.type === type
          && tracked.listener === listener
          && tracked.capture === capture
        ) {
          globalListeners.splice(index, 1);
        }
      }
      return originalRemove(type, listener, options);
    }) as typeof target.removeEventListener;
  }

  return {
    assertClean(featureId: string): void {
      expect(activeIntervals, `${featureId} left a repeating timer`).toHaveLength(0);
      expect(activeTimeouts, `${featureId} left a delayed timer`).toHaveLength(0);
      expect(activeAnimationFrames, `${featureId} left an animation frame`).toHaveLength(0);
      const remainingListeners = globalListeners.map(({ target, type, capture }) =>
        `${target === document ? 'document' : 'window'}:${type} (capture=${capture})`,
      );
      expect(globalListeners, `${featureId} left a document or window listener: ${remainingListeners.join(', ')}`).toHaveLength(0);
    },
    restore(): void {
      for (const handle of activeIntervals) originalClearInterval(handle);
      for (const handle of activeTimeouts) originalClearTimeout(handle);
      for (const handle of activeAnimationFrames) originalCancelAnimationFrame(handle);
      globalThis.clearInterval = originalClearInterval;
      globalThis.clearTimeout = originalClearTimeout;
      globalThis.setInterval = originalSetInterval;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
      globalThis.requestAnimationFrame = originalRequestAnimationFrame;
      for (const target of listenerTargets) {
        target.addEventListener = originalAddEventListeners.get(target)! as typeof target.addEventListener;
        target.removeEventListener = originalRemoveEventListeners.get(target)! as typeof target.removeEventListener;
      }
    },
  };
}

describe('registry smoke coverage', () => {
  let collectionValues: Record<string, unknown>;
  let removeCollectionExecutor: (() => void) | undefined;
  let previousDocumentUrl: string;
  let restoreFetch: (() => void) | undefined;
  beforeEach(() => {
    previousDocumentUrl = location.href;
    // Minimal registry fixtures have no remote records. Keep the actual data
    // edge unavailable instead of letting relative fallback reads hit localhost.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Registry smoke has no remote data source.'));
    restoreFetch = () => fetchSpy.mockRestore();
    // Exercise the real collection service and normalizers; only persistence is
    // in memory. No invented runtime receiver or successful response bypass.
    collectionValues = {};
    collectionPersistence.state.values = collectionValues;
    const executor = new CollectionStorageMutationExecutor(collectionPersistence.local);
    removeCollectionExecutor = installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
  });
  afterEach(() => {
    restoreFetch?.(); restoreFetch = undefined;
    removeCollectionExecutor?.(); removeCollectionExecutor = undefined;
    disposeLocaleRuntime();
    document.documentElement.innerHTML = '<head></head><body></body>';
    (window as unknown as HappyDOMWindow).happyDOM.setURL(previousDocumentUrl);
  });

  it('lazy-loads every registered feature entry', async () => {
    for (const feature of featureRegistry) {
      const entry = await feature.load();
      expect(entry, `${feature.id} did not load`).toBeTruthy();
      if (feature.type === 'manual') {
        const hasPageLifecycle = Boolean(entry.onEnable || entry.onPageLoad);
        expect(
          feature.contentLifecycle === true,
          `${feature.id} must explicitly declare whether it needs page lifecycle work`,
        ).toBe(hasPageLifecycle);
      }
    }
  }, 45000);

  it('keeps exactly one dynamic entry loader per registered feature', () => {
    expect(activeModuleDefinitions.map((definition) => definition.manifest.id)).toEqual(featureRegistry.map((feature) => feature.id));
    for (const definition of activeModuleDefinitions) {
      const folder = readdirSync(join('src', 'modules')).find((name) => name.toLowerCase() === definition.manifest.id.toLowerCase());
      expect(folder, definition.manifest.id).toBeDefined();
      const source = readFileSync(join('src', 'modules', folder!, 'module.definition.ts'), 'utf8');
      const loaders = source.match(/import\('\.\/(?:module\.entry|background\.entry|secured-entry)'\)/g) ?? [];
      expect(loaders, definition.manifest.id).toHaveLength(definition.manifest.runtime === 'both' ? 2 : 1);
    }
    expect(readFileSync(join('src', 'modules', 'filing-cabinet-upload', 'module.definition.ts'), 'utf8')).toContain("import('./secured-entry')");
  });

  it('derives activation, background execution and absorption from the same catalog', () => {
    expect(moduleMetadata).toEqual(moduleCatalog.map(({ manifest, status, catalogOrder, absorbedBy, settings }) => ({
      manifest,
      status,
      catalogOrder,
      ...(absorbedBy ? { absorbedBy } : {}),
      ...(settings ? { settings } : {}),
    })));
    expect(backgroundModuleProjections.map((definition) => definition.manifest.id)).toEqual(activeModuleDefinitions.filter((definition) => definition.loaders.background).map((definition) => definition.manifest.id));
    expect(featureActivationDefinitions.map((definition) => definition.id).sort()).toEqual(featureRegistry.map((feature) => feature.id).sort());
    expect(featureSettingsMigrationDefinitions.map((definition) => definition.id)).toEqual(
      activeModuleDefinitions.filter((definition) => definition.settings).map((definition) => definition.manifest.id),
    );
    for (const definition of featureSettingsMigrationDefinitions) {
      expect(definition).not.toHaveProperty('loaders');
      expect(validateModuleSettingsContract(
        definition.settingDefinitions,
        definition.contract,
      ), definition.id).toEqual([]);
    }
    expect(backgroundFeatureRegistry.map((feature) => feature.id).sort()).toEqual(featureRegistry.filter((feature) => feature.runtime !== 'content').map((feature) => feature.id).sort());
    for (const feature of featureRegistry) {
      expect(featureActivationDefinitions.find((definition) => definition.id === feature.id)?.requiredFeatureIds).toEqual(feature.requiredFeatureIds);
    }
    for (const absorbed of moduleCatalog.filter((definition) => definition.status === 'absorbed')) {
      expect(activeModuleDefinitions.some((definition) => definition.manifest.id === absorbed.absorbedBy)).toBe(true);
      expect(featureRegistry.some((feature) => feature.id === absorbed.manifest.id)).toBe(false);
    }
  });

  it('keeps feature entry implementations out of the content runtime startup graph', () => {
    const source = readFileSync(join('src', 'content-runtime.ts'), 'utf8');

    expect(source).not.toMatch(
      /^import(?!\s+type)\s+.+from\s+['"]\.\.\/src\/modules\/[^'"]+\/(?:module\.entry|secured-entry)['"];?$/m,
    );
  });

  it('keeps every registered feature cleanup idempotent on a minimal document', async () => {
    for (const feature of featureRegistry) {
      document.documentElement.innerHTML = '<head><title>NetSuite page</title></head><body><h1>Record</h1></body>';
      const entry = await feature.load() as FeatureEntry;
      const context = { manifest: feature, url: NETSUITE_URL };

      await entry.onDisable?.(context);
      await entry.onDisable?.(context);

      expectNoFeatureResidue(feature.id);
    }
  }, 30000);

  it('removes every auto or page-lifecycle feature surface after repeated enable-disable cycles', async () => {
    const injectableFeatures = featureRegistry.filter(
      (feature) => feature.runtime !== 'background'
        && (feature.type === 'auto' || feature.contentLifecycle === true),
    );

    for (const feature of injectableFeatures) {
      const entry = await feature.load() as FeatureEntry;

      for (let cycle = 0; cycle < 3; cycle += 1) {
        document.documentElement.innerHTML = '<head><title>NetSuite page</title></head><body><h1>Record</h1></body>';
        const scope = new LifecycleScope();
        const context = {
          frame: { isTopFrame: true },
          manifest: feature,
          scope,
          settings: {},
          uiAdapter: resolveNetSuiteUiAdapter(document),
          url: NETSUITE_URL,
        };

        const runtimeWork = trackRecurringRuntimeWork();
        try {
          await entry.onEnable?.(context);
          if (feature.id === 'recent-netsuite-pages') {
            expect(collectionValues[RECENT_NETSUITE_PAGES_STORAGE_KEY]).toEqual([
              expect.objectContaining({ url: NETSUITE_URL, visits: cycle + 1 }),
            ]);
          }
          await scope.dispose();
          if (feature.id === 'bundle-dropdown-enhancer') {
            runtimeWork.assertClean(`${feature.id} (cycle ${cycle + 1}, owning scope disposed)`);
          }
          await entry.onDisable?.(context);

          const cycleId = `${feature.id} (cycle ${cycle + 1})`;
          expectNoFeatureResidue(cycleId);
          runtimeWork.assertClean(cycleId);
        } finally {
          runtimeWork.restore();
        }
      }
    }
  }, 90000);

  it('groups every feature into exactly one functional registry domain', () => {
    const groupedIds = Object.values(featureRegistryByDomain).flat().map((feature) => feature.id).sort();
    const registryIds = featureRegistry.map((feature) => feature.id).sort();

    expect(groupedIds).toEqual(registryIds);
    expect(featureRegistryByDomain['high-risk-admin'].map((feature) => feature.id)).toEqual(
      expect.arrayContaining(['advanced-field-help-panel', 'suite-runner-gated']),
    );
  });

  it('normalizes the three UI support modes and capability requirements for every feature', () => {
    for (const feature of featureRegistry) {
      expect(feature.uiSupport, `${feature.id} has no normalized UI support`).toEqual(expect.objectContaining({
        classic: expect.any(String),
        next: expect.any(String),
        redwood: expect.any(String),
      }));
      expect(Array.isArray(feature.requiredUiCapabilities), `${feature.id} has no capability contract`).toBe(true);
      if (feature.netSuiteApis.includes('dom')) {
        expect(
          feature.requiredUiCapabilities?.some((capability) =>
            capability === 'content-document' || capability === 'host-document'),
          `${feature.id} has no DOM document target capability`,
        ).toBe(true);
      }
    }
    expect(featureRegistry.find((feature) => feature.id === 'hide-account-info')?.requiredUiCapabilities)
      .toEqual(['host-document']);
  });

  it('keeps legacy contributor and inspiration metadata out of the registry startup file', () => {
    const source = readFileSync(join('src', 'core', 'feature-registry.ts'), 'utf8');

    expect(source).not.toContain('module.contributors');
    expect(source).not.toContain('module.inspirations');
  });

  it('renders migrated panel modules on a minimal document and disables them without obvious residue', async () => {
    (window as unknown as HappyDOMWindow).happyDOM.setURL(NETSUITE_URL);
    for (const feature of featureRegistry.filter((candidate) => migratedPanelFeatureIds.has(candidate.id))) {
      document.documentElement.innerHTML = '<head><title>NetSuite page</title></head><body><h1>Record</h1></body>';
      const entry = await feature.load() as FeatureEntry;
      const container = document.createElement('div');
      document.body.append(container);
      const scope = new LifecycleScope();
      const context = { manifest: feature, url: NETSUITE_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) };
      try {
        await entry.renderPanel?.(container, context, helpers);
        expect(container.childElementCount, `${feature.id} did not render`).toBeGreaterThan(0);
        await entry.onDisable?.(context);
        if (feature.id === 'field-id-overlay') {
          expect(container.childElementCount, 'field-id-overlay left its owned panel after disable').toBe(0);
        }
        expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(0);
        expect(document.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(0);
      } finally {
        await scope.dispose();
        await entry.onDisable?.(context);
        container.remove();
      }
    }
  });
});
