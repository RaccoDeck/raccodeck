import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureGroupKey } from '../src/core/feature-contract';
import type { UiLanguagePreference } from '../src/core/storage/ui-language-preference-schema';

const mocks = vi.hoisted(() => {
  type StorageListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
  const listeners = new Set<StorageListener>();
  const state: { preference: UiLanguagePreference; browserLanguage: string } = {
    preference: 'en',
    browserLanguage: 'en-US',
  };
  return {
    listeners,
    state,
    browser: {
      i18n: {
        getMessage: vi.fn(() => ''),
        getUILanguage: () => state.browserLanguage,
      },
      storage: {
        local: { get: async () => ({ uiLanguagePreference: state.preference }) },
        onChanged: {
          addListener: (listener: StorageListener) => listeners.add(listener),
          removeListener: (listener: StorageListener) => listeners.delete(listener),
        },
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: mocks.browser }));

import { featureRegistry } from '../src/core/feature-registry';
import { getFeatureRegistryDomain, groupFeatureRegistryByDomain } from '../src/core/registry/feature-domains';
import {
  disposeLocaleRuntime,
  getLocaleSnapshot,
  initializeLocale,
  t,
} from '../src/ui/i18n';
import { featureGroupLabel } from '../src/ui/feature-labels';
import { groupOptionsFeatures, sortOptionsFeatures } from '../src/ui/options-feature-catalog';

const translatedFeatures = Object.freeze([
  Object.freeze({ id: 'field-id-overlay', nameKey: 'featureFieldIdOverlayName', groupKey: 'record-viewing' as const }),
  Object.freeze({ id: 'search-result-exporter', nameKey: 'featureSearchResultExporterName', groupKey: 'saved-searches' as const }),
  Object.freeze({ id: 'color-theme', nameKey: 'featureColorThemeName', groupKey: 'ui-enhancements' as const }),
]);

async function activate(preference: UiLanguagePreference): Promise<void> {
  mocks.state.preference = preference;
  await initializeLocale();
}

async function receivePreference(preference: UiLanguagePreference): Promise<void> {
  mocks.state.preference = preference;
  for (const listener of mocks.listeners) {
    listener({ uiLanguagePreference: { newValue: preference } }, 'local');
  }
  await vi.waitFor(() => expect(getLocaleSnapshot().preference).toBe(preference));
}

describe('Options feature catalogue presentation order', () => {
  beforeEach(() => {
    disposeLocaleRuntime();
    mocks.listeners.clear();
    mocks.state.preference = 'en';
    mocks.state.browserLanguage = 'en-US';
    mocks.browser.i18n.getMessage.mockClear();
  });

  afterEach(() => disposeLocaleRuntime());

  it('sorts the real English feature names instead of IDs or registry order', async () => {
    await activate('en');
    const result = sortOptionsFeatures(translatedFeatures, getLocaleSnapshot().language);
    expect(result.map((feature) => t(feature.nameKey))).toEqual([
      'Color Theme',
      'Field ID Overlay',
      'Search Result Exporter',
    ]);
    expect(result.map((feature) => feature.id)).toEqual([
      'color-theme', 'field-id-overlay', 'search-result-exporter',
    ]);
  });

  it('reorders by the packaged French names after a cross-context locale change', async () => {
    await activate('en');
    const initial = sortOptionsFeatures(translatedFeatures, 'en');
    await receivePreference('fr');
    const translated = sortOptionsFeatures(translatedFeatures, getLocaleSnapshot().language);

    expect(translated.map((feature) => t(feature.nameKey))).toEqual([
      'Export des resultats de recherche',
      'Overlay des IDs de champs',
      'Theme de couleur',
    ]);
    expect(translated.map((feature) => feature.id)).toEqual([
      'search-result-exporter', 'field-id-overlay', 'color-theme',
    ]);
    expect(initial.map((feature) => feature.id)).toEqual([
      'color-theme', 'field-id-overlay', 'search-result-exporter',
    ]);
    // Ready application translations must not be substituted with browser-only mocks.
    expect(mocks.browser.i18n.getMessage).not.toHaveBeenCalled();
  });

  it('uses the resolved browser language for an automatic preference', async () => {
    mocks.state.browserLanguage = 'fr-CA';
    await activate('auto');
    expect(getLocaleSnapshot().language).toBe('fr');
    expect(sortOptionsFeatures(translatedFeatures, getLocaleSnapshot().language).map((feature) => feature.id))
      .toEqual(['search-result-exporter', 'field-id-overlay', 'color-theme']);
  });

  it.each(['en', 'fr'] as const)('sorts missing-name numeric labels naturally in %s', async (language) => {
    await activate(language);
    const features = ['field-10', 'field-2', 'field-1'].map((id) => ({ id, nameKey: 'missingCatalogueName' }));
    expect(sortOptionsFeatures(features, language).map((feature) => feature.id))
      .toEqual(['field-1', 'field-2', 'field-10']);
  });

  it('treats case and accents as equivalent, then breaks ties by raw ID deterministically', async () => {
    await activate('fr');
    const features = ['eclair', 'Éclair', 'Banane', 'École'].map((id) => ({ id, nameKey: 'missingCatalogueName' }));
    expect(sortOptionsFeatures(features, 'fr').map((feature) => feature.id))
      .toEqual(['Banane', 'eclair', 'Éclair', 'École']);
  });

  it('uses raw identity ordering for exactly equal translated names, independent of input order', async () => {
    await activate('en');
    const features = ['z-2', 'z-10', 'a'].map((id) => ({ id, nameKey: 'featureColorThemeName' }));
    const expected = ['a', 'z-10', 'z-2'];
    expect(sortOptionsFeatures(features, 'en').map((feature) => feature.id)).toEqual(expected);
    expect(sortOptionsFeatures([...features].reverse(), 'en').map((feature) => feature.id)).toEqual(expected);
  });

  it('falls back to the feature ID, not an untranslated missing key', async () => {
    await activate('en');
    const features = [
      { id: 'alpha', nameKey: 'zzMissingName' },
      { id: 'zulu', nameKey: 'aaMissingName' },
    ];
    expect(sortOptionsFeatures(features, 'en').map((feature) => feature.id)).toEqual(['alpha', 'zulu']);
  });

  it('returns fresh presentation arrays without mutating or copying feature objects', async () => {
    await activate('en');
    const originalIds = translatedFeatures.map((feature) => feature.id);
    const result = sortOptionsFeatures(translatedFeatures, 'en');
    expect(result).not.toBe(translatedFeatures);
    expect(result[0]).toBe(translatedFeatures[2]);
    result.reverse();
    expect(translatedFeatures.map((feature) => feature.id)).toEqual(originalIds);

    const grouped = groupOptionsFeatures(translatedFeatures, 'en');
    grouped[0].features.splice(0);
    expect(translatedFeatures).toHaveLength(3);
    expect(groupOptionsFeatures(translatedFeatures, 'en').flatMap((group) => group.features)).toHaveLength(3);
  });

  it('orders groups by their real localized label rather than the legacy group list', async () => {
    const groups: FeatureGroupKey[] = ['record-viewing', 'developer-tools', 'file-cabinet'];
    const features = groups.map((groupKey) => ({ id: groupKey, nameKey: 'missingCatalogueName', groupKey }));
    await activate('en');
    expect(groupOptionsFeatures(features, 'en').map((group) => group.groupKey))
      .toEqual(['developer-tools', 'file-cabinet', 'record-viewing']);
    await receivePreference('fr');
    expect(groupOptionsFeatures(features, 'fr').map((group) => group.groupKey))
      .toEqual(['file-cabinet', 'record-viewing', 'developer-tools']);
  });

  it('pins core-surfaces at the top regardless of language', async () => {
    const groups: FeatureGroupKey[] = ['record-viewing', 'core-surfaces', 'developer-tools'];
    const features = groups.map((groupKey) => ({ id: groupKey, nameKey: 'missingCatalogueName', groupKey }));
    await activate('en');
    expect(groupOptionsFeatures(features, 'en').map((group) => group.groupKey))
      .toEqual(['core-surfaces', 'developer-tools', 'record-viewing']);
    await receivePreference('fr');
    expect(groupOptionsFeatures(features, 'fr').map((group) => group.groupKey))
      .toEqual(['core-surfaces', 'record-viewing', 'developer-tools']);
  });

  it.each(['en', 'fr'] as const)('includes every registered feature exactly once under its own group in %s', async (language) => {
    await activate(language);
    const baseline = featureRegistry.map((feature) => ({ feature, groupKey: feature.groupKey }));
    const input = Object.freeze([...featureRegistry].reverse());
    const result = groupOptionsFeatures(input, language);
    const flattened = result.flatMap((group) => group.features);
    expect(flattened).toHaveLength(featureRegistry.length);
    expect(new Set(flattened.map((feature) => feature.id)).size).toBe(featureRegistry.length);
    expect(new Set(flattened)).toEqual(new Set(featureRegistry));
    expect(new Set(result.map((group) => group.groupKey)).size).toBe(result.length);
    expect(result[0].groupKey).toBe('core-surfaces');
    const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
    for (let index = 2; index < result.length; index += 1) {
      expect(collator.compare(featureGroupLabel(result[index - 1].groupKey), featureGroupLabel(result[index].groupKey)))
        .toBeLessThanOrEqual(0);
    }
    for (const group of result) {
      expect(group.features.length).toBeGreaterThan(0);
      expect(group.features.every((feature) => feature.groupKey === group.groupKey)).toBe(true);
      for (let index = 1; index < group.features.length; index += 1) {
        const previous = group.features[index - 1];
        const current = group.features[index];
        expect(collator.compare(t(previous.nameKey, previous.id), t(current.nameKey, current.id)))
          .toBeLessThanOrEqual(0);
      }
    }
    expect(featureRegistry.map((feature) => ({ feature, groupKey: feature.groupKey }))).toEqual(baseline);
  });

  it('does not invent groups or features for an empty filtered catalogue', async () => {
    await activate('en');
    expect(sortOptionsFeatures([], 'en')).toEqual([]);
    expect(groupOptionsFeatures([], 'en')).toEqual([]);
  });

  it('keeps workflow groups distinct from risk-prioritized diagnostic domains', () => {
    const feature = featureRegistry[0];
    expect(getFeatureRegistryDomain({ ...feature, groupKey: 'record-viewing', riskLevel: 'read' }))
      .toBe('fields-records');
    expect(getFeatureRegistryDomain({ ...feature, groupKey: 'file-cabinet', riskLevel: 'export' }))
      .toBe('developer-tools');
    for (const riskLevel of ['write', 'destructive', 'debug', 'session'] as const) {
      for (const groupKey of ['record-viewing', 'file-cabinet'] as const) {
        expect(getFeatureRegistryDomain({ ...feature, groupKey, riskLevel })).toBe('high-risk-admin');
      }
    }
    const grouped = groupFeatureRegistryByDomain(featureRegistry);
    const flattened = Object.values(grouped).flat();
    expect(flattened).toHaveLength(featureRegistry.length);
    expect(new Set(flattened)).toEqual(new Set(featureRegistry));
  });
});
