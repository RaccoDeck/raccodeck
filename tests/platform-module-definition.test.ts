import { describe, expect, it } from 'vitest';
import {
  defineLifecycle,
  defineModule,
  LifecycleScope,
  registerModule,
  validateModuleSettingsContract,
} from '../src/platform/contracts';
import type { ModuleManifest } from '../src/platform/contracts';

const manifest: ModuleManifest = {
  id: 'contract-fixture', version: '0.1.0', author: 'Fixture author', license: 'MIT',
  nameKey: 'appName', descriptionKey: 'appDescription', categoryKey: 'categoryUi',
  type: 'auto', runtime: 'both', defaultEnabled: false, riskLevel: 'read',
  netSuiteApis: ['dom'], cleanupRequired: true,
  browserSupport: { chromium: true, firefox: true, safari: false },
  requiredFeatureIds: ['dependency-fixture'],
};

describe('module contribution v1', () => {
  it('uses identical metadata and explicit dependencies in both runtimes', () => {
    const definition = defineModule({ manifest, status: 'experimental', catalogOrder: 1, loaders: {
      content: async () => ({}), background: async () => ({}),
    } });
    const { load: content, ...contentMetadata } = registerModule(definition, 'content');
    const { load: background, ...backgroundMetadata } = registerModule(definition, 'background');
    expect(content).not.toBe(background);
    expect(contentMetadata).toEqual(backgroundMetadata);
    expect(contentMetadata.requiredFeatureIds).toEqual(['dependency-fixture']);
  });
  it('refuses missing runtime loaders and absorbed activation', () => {
    expect(() => defineModule({ manifest, status: 'experimental', catalogOrder: 1, loaders: { content: async () => ({}) } })).toThrow('background loader');
    const absorbed = defineModule({ manifest, status: 'absorbed', absorbedBy: 'canonical', catalogOrder: 2, loaders: {} });
    expect(() => registerModule(absorbed, 'content')).toThrow('not loadable');
  });
  it('freezes a declarative settings contract whose schema remains in the manifest', () => {
    const settingsManifest: ModuleManifest = {
      ...manifest,
      settings: [{
        control: 'select',
        defaultValue: 'compact',
        key: 'density',
        labelKey: 'densityLabel',
        options: [{ labelKey: 'compactLabel', value: 'compact' }],
      }],
    };
    const definition = defineModule({
      manifest: settingsManifest,
      status: 'experimental',
      catalogOrder: 1,
      settings: {
        version: 1,
        migrations: [{
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'density' }],
        }],
      },
      loaders: { content: async () => ({}), background: async () => ({}) },
    });

    expect(validateModuleSettingsContract(
      definition.manifest.settings ?? [],
      definition.settings!,
    )).toEqual([]);
    expect(Object.isFrozen(definition.settings)).toBe(true);
    expect(Object.isFrozen(definition.settings?.migrations[0].operations)).toBe(true);
  });
  it('disposes late async setup after its owning scope has already closed', async () => {
    let release!: () => void;
    const ready = new Promise<void>((resolve) => { release = resolve; });
    let cleanups = 0;
    const entry = defineLifecycle({ enable: async () => { await ready; return () => { cleanups += 1; }; } });
    const scope = new LifecycleScope();
    const enabling = entry.onEnable!({ url: 'https://fixture.netsuite.com', scope });
    await scope.dispose();
    release();
    await enabling;
    await Promise.resolve();
    expect(cleanups).toBe(1);
    await scope.dispose();
    expect(cleanups).toBe(1);
  });
});
