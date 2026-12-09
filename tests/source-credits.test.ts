import { describe, expect, it } from 'vitest';
import { getFeatureContributors } from '../src/core/contributors';
import {
  getFeatureSourceCredits,
  getSafeSourceCreditLinks,
  getSourceCreditEmails,
  resolveSourceCredit,
  sortSourceCredits,
} from '../src/core/source-credits';
import { SOURCE_CREDIT_PROFILES } from '../src/core/source-credit-profiles';
import { featureRegistry } from '../src/core/feature-registry';
import { moduleInspirations as fieldIdOverlayInspirations } from '../src/modules/field-id-overlay/module.inspirations';

function creditsFor(featureId: string) {
  const feature = featureRegistry.find((entry) => entry.id === featureId);
  expect(feature, featureId).toBeTruthy();
  return getFeatureSourceCredits(feature?.inspirations);
}

describe('source inspiration credits', () => {
  it('maps field-id-overlay through its local module.inspirations.ts references', () => {
    const feature = featureRegistry.find((entry) => entry.id === 'field-id-overlay');
    expect(feature?.inspirations).toEqual(fieldIdOverlayInspirations);

    const credits = creditsFor('field-id-overlay');
    const names = credits.map((credit) => credit.name);

    expect(names).toContain('NetSuite Utils');
    expect(names).toContain('Show Netsuite Field IDs');
    expect(names).toContain('NetSuite Field ID Helper');
    expect(names).toContain('NetSuite Copy Fields');
    expect(names).toContain('NetSuite - Field ID Revealer');
    expect(names).toContain('NetSuite Field Explorer');
  });

  it('credits both Advanced Field Help inspirations, including Marcel Pestana', () => {
    const credits = creditsFor('advanced-field-help-panel');

    expect(credits.map((credit) => credit.name)).toEqual(expect.arrayContaining([
      'NetSuite Full Tools',
      'NetSuite Advanced Field Help',
    ]));
    expect(credits).toContainEqual(expect.objectContaining({
      chromeWebStoreUrl: 'https://chromewebstore.google.com/detail/netsuite-advanced-field-h/ehgcekpdldhgfjpionbkilpnaahjiejj',
      creatorName: 'Marcel Pestana',
      verification: 'verified',
    }));
  });

  it('keeps verified public funding links on their source credit only', () => {
    const credits = creditsFor('field-id-overlay');
    const netsuiteUtils = credits.find((credit) => credit.name === 'NetSuite Utils');
    const fieldIdRevealer = credits.find((credit) => credit.name === 'NetSuite - Field ID Revealer');
    const fieldIdHelper = credits.find((credit) => credit.name === 'NetSuite Field ID Helper');

    expect(netsuiteUtils?.funding).toEqual([
      { label: 'Buy me a coffee', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/georgeharr' },
    ]);
    expect(fieldIdRevealer?.funding).toEqual([
      { label: 'Buy me a tea', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/jcadev' },
    ]);
    expect(fieldIdHelper?.funding).toEqual([]);
  });

  it('keeps maintainers and inspiration creators as separate families', () => {
    const feature = featureRegistry.find((entry) => entry.id === 'field-id-overlay');
    expect(feature).toBeTruthy();

    const contributorNames = getFeatureContributors(feature!).map((contributor) => contributor.name);
    const inspirationNames = creditsFor('field-id-overlay').map((credit) => credit.creatorName);

    expect(contributorNames).toEqual(['RaccoDeck maintainers']);
    expect(inspirationNames).toContain('Luciano Irigoyen');
    expect(inspirationNames).not.toContain('RaccoDeck maintainers');
  });

  it('credits Matt Bernstein through NetSuite Utilities instead of contributor metadata', () => {
    const credits = creditsFor('console-module-loader');
    expect(credits).toEqual(expect.arrayContaining([
      expect.objectContaining({
        chromeWebStoreUrl: 'https://chromewebstore.google.com/detail/netsuite-utilities/bcpikialpbpnlcglbniknbedfkcglppa',
        creatorName: 'Matt Bernstein',
        homepage: 'https://github.com/bernsteinmatt/netsuite-utilities',
        id: 'netsuite-utilities',
        verification: 'verified',
      }),
    ]));
    expect(getFeatureContributors(featureRegistry.find((feature) => feature.id === 'console-module-loader')!))
      .toEqual([expect.objectContaining({ name: 'RaccoDeck maintainers' })]);
  });

  it('exposes only corroborated public contact channels from the store audit', () => {
    const profilesById = new Map(SOURCE_CREDIT_PROFILES.map((profile) => [profile.id, profile]));

    expect(profilesById.get('netsuite-full-tools')).toEqual(expect.objectContaining({
      homepage: 'https://netsuitefulltools.com',
      verification: 'verified',
    }));
    expect(profilesById.get('netsuite-field-explorer')?.contacts).toContainEqual({
      label: 'Chrome Web Store developer email',
      type: 'email',
      value: 'micholi@gmail.com',
    });
    expect(profilesById.get('netsuite-field-id-helper')?.contacts).toContainEqual(
      expect.objectContaining({ value: 'lirigoyendesign@gmail.com' }),
    );
    expect(profilesById.get('netsuite-copy-fields')?.contacts).toContainEqual(
      expect.objectContaining({ value: 'gustavo@gustavodona.com' }),
    );
    expect(profilesById.get('show-netsuite-field-ids')).toEqual(expect.objectContaining({
      creatorName: 'WebPublishers',
      verification: 'verified',
    }));
    expect(profilesById.get('zookeeper-oracle-netsuite-extension')).toEqual(expect.objectContaining({
      creatorName: 'ZooKeeper Team',
      homepage: 'https://www.zookeeper.ai',
      verification: 'verified',
    }));
    expect(profilesById.get('netsuite-record-scripts')?.contacts).toContainEqual(
      expect.objectContaining({ value: 'alien.torres@alientechnologyllc.com' }),
    );
    expect(profilesById.get('suiteadvanced-for-netsuite')?.contacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: 'support@burkybang.com' }),
      expect.objectContaining({ value: 'support@suiteadvanced.com' }),
      expect.objectContaining({ value: 'https://github.com/burkybang/SuiteAdvanced-Feedback' }),
    ]));
    expect(profilesById.get('suitepreferences-for-netsuite')?.contacts).toContainEqual({
      label: 'Public support email',
      type: 'email',
      value: 'support@suitepreferences.com',
    });
  });

  it('sorts dated sources first and keeps commercial suites at the end', () => {
    const sorted = sortSourceCredits([
      resolveSourceCredit('SuitePreferences for NetSuite', { firstSeenDate: '2010-01-01' }),
      resolveSourceCredit('Later public source', { creatorName: 'Later', firstSeenDate: '2021-01-01' }),
      resolveSourceCredit('Earlier public source', { creatorName: 'Earlier', firstSeenDate: '2019-01-01' }),
      resolveSourceCredit('Undated source', { creatorName: 'Unknown' }),
      resolveSourceCredit('SuiteAdvanced for NetSuite', { firstSeenDate: '2009-01-01' }),
    ]);

    expect(sorted.map((credit) => credit.name)).toEqual([
      'Earlier public source',
      'Later public source',
      'Undated source',
      'SuiteAdvanced for NetSuite',
      'SuitePreferences for NetSuite',
    ]);
  });

  it('filters non-HTTPS links and invalid emails without hiding unknown sources', () => {
    const credit = resolveSourceCredit('Unknown unsafe source', {
      chromeWebStoreUrl: 'http://example.com/store',
      contacts: [
        { label: 'Bad email', type: 'email', value: 'not-an-email' },
        { label: 'Bad website', type: 'website', value: 'javascript:alert(1)' },
        { label: 'Good website', type: 'website', value: 'www.example.com/source' },
      ],
      creatorName: '',
      homepage: 'https://example.com/home',
    });

    expect(credit.name).toBe('Unknown unsafe source');
    expect(credit.creatorName).toBe('Creator unknown');
    expect(getSafeSourceCreditLinks(credit)).toEqual([
      { label: 'Homepage', type: 'homepage', url: 'https://example.com/home' },
      { label: 'Good website', type: 'website', url: 'https://www.example.com/source' },
    ]);
    expect(getSourceCreditEmails(credit)).toEqual([]);
  });

  it('keeps central source profiles deduplicated by id and display name', () => {
    const ids = SOURCE_CREDIT_PROFILES.map((credit) => credit.id);
    const names = SOURCE_CREDIT_PROFILES.map((credit) => credit.name.toLowerCase());

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps only attributable public projects and resolves every module reference', () => {
    const profileIds = new Set(SOURCE_CREDIT_PROFILES.map((credit) => credit.id));
    expect(SOURCE_CREDIT_PROFILES.filter((credit) => credit.sourceType === 'historical-reference')).toEqual([]);

    for (const feature of featureRegistry) {
      for (const inspiration of feature.inspirations ?? []) {
        expect(profileIds.has(inspiration.sourceId), `${feature.id}: ${inspiration.sourceId}`).toBe(true);
      }
    }
  });

  it('marks SuiteAdvanced and SuitePreferences as commercial suite references after non-commercial sources', () => {
    const names = creditsFor('color-theme').map((credit) => credit.name);

    expect(names.slice(-2)).toEqual(['SuiteAdvanced for NetSuite', 'SuitePreferences for NetSuite']);
    expect(creditsFor('color-theme').slice(-2).every((credit) => credit.commercialPriority)).toBe(true);
  });
});
