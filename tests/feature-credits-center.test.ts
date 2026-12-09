// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import type { RegisteredFeatureDefinition } from '../src/core/feature-contract';
import {
  buildFeatureCreditsRows,
  filterFeatureCreditsRows,
  renderFeatureCreditsCenterPanel,
} from '../src/modules/feature-credits-center/module.entry';

function makeFeature(overrides: Partial<RegisteredFeatureDefinition>): RegisteredFeatureDefinition {
  return {
    author: 'Fallback Author',
    browserSupport: { chromium: true, firefox: true, safari: false },
    categoryKey: 'categoryDevTools',
    cleanupRequired: true,
    contributors: [],
    defaultEnabled: false,
    descriptionKey: `${overrides.id ?? 'feature'}Description`,
    experimental: false,
    groupKey: 'record-editing',
    iconKey: 'badge',
    inspirations: [],
    id: overrides.id ?? 'feature',
    keywords: [],
    license: 'MIT',
    load: async () => ({}),
    nameKey: `${overrides.id ?? 'feature'}Name`,
    netSuiteApis: ['dom'],
    recommended: false,
    riskLevel: 'read',
    runtime: 'content',
    surface: 'launcher',
    type: 'manual',
    version: '0.1.0',
    ...overrides,
  };
}

describe('feature credits center', () => {
  it('serializes multiple contributors and drops unsafe public links', () => {
    const rows = buildFeatureCreditsRows([
      makeFeature({
        contributors: [
          {
            email: 'person@example.com',
            funding: [{ label: 'Coffee', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/person' }],
            name: 'Person One',
            role: 'Author',
            website: 'https://example.com',
          },
          {
            links: [{ label: 'Unsafe', type: 'custom', url: 'javascript:alert(1)' }],
            name: 'Person Two',
            role: 'Reviewer',
          },
        ],
        id: 'alpha-feature',
      }),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].contributors).toHaveLength(2);
    expect(rows[0].contributors[0].contactLinks).toEqual([{ label: 'Website', url: 'https://example.com' }]);
    expect(rows[0].contributors[0].email).toBe('person@example.com');
    expect(rows[0].contributors[0].fundingLinks).toEqual([{ label: 'Coffee', url: 'https://buymeacoffee.com/person' }]);
    expect(rows[0].contributors[1].contactLinks).toEqual([]);
  });

  it('filters by module, contributor, group, risk, and funding metadata', () => {
    const rows = buildFeatureCreditsRows([
      makeFeature({
        contributors: [{ name: 'Suite Maintainer', role: 'Author' }],
        groupKey: 'developer-tools',
        id: 'script-tool',
        riskLevel: 'export',
      }),
      makeFeature({
        contributors: [{ name: 'Field Maintainer', role: 'Author' }],
        groupKey: 'record-editing',
        id: 'field-tool',
        riskLevel: 'read',
      }),
    ]);

    expect(filterFeatureCreditsRows(rows, 'suite')).toHaveLength(1);
    expect(filterFeatureCreditsRows(rows, 'developer-tools')).toHaveLength(1);
    expect(filterFeatureCreditsRows(rows, 'export')).toHaveLength(1);
    expect(filterFeatureCreditsRows(rows, 'missing')).toHaveLength(0);
  });

  it('renders the registered feature credits panel', () => {
    const container = document.createElement('div');
    renderFeatureCreditsCenterPanel(container);

    expect(container.textContent).toContain('modules with local contributor metadata');
    expect(container.textContent).toContain('Copy credits JSON');
    expect(container.querySelectorAll('article').length).toBeGreaterThan(0);
  });
});
