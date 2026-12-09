import { describe, expect, it } from 'vitest';
import {
  buildContributorSummaries,
  getFeatureContributors,
  getSafeContributorEmail,
  getSafeContributorLinks,
} from '../src/core/contributors';
import type { RegisteredFeatureDefinition } from '../src/core/feature-contract';

function feature(
  id: string,
  author: string,
  riskLevel: RegisteredFeatureDefinition['riskLevel'],
  surface: RegisteredFeatureDefinition['surface'],
  funding = false,
): RegisteredFeatureDefinition {
  return {
    author,
    browserSupport: { chromium: true, firefox: true, safari: false },
    categoryKey: 'categoryDevTools',
    cleanupRequired: true,
    contributors: [
      {
        funding: funding ? [{ label: 'Buy me a coffee', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/demo' }] : undefined,
        name: author,
        role: 'Maintainer',
      },
    ],
    defaultEnabled: false,
    descriptionKey: `${id}Description`,
    experimental: false,
    funding: funding ? [{ label: 'Buy me a coffee', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/demo' }] : undefined,
    groupKey: 'record-editing',
    iconKey: 'database',
    inspirations: [],
    id,
    keywords: [id],
    license: 'MIT',
    load: async () => ({}),
    nameKey: `${id}Name`,
    netSuiteApis: ['dom'],
    recommended: false,
    riskLevel,
    runtime: 'content',
    surface,
    type: 'manual',
    version: '0.1.0',
  };
}

describe('contributor summaries', () => {
  it('groups modules by author and counts funding/launcher metadata', () => {
    const summaries = buildContributorSummaries([
      feature('a', 'Alice', 'read', 'launcher', true),
      feature('b', 'Alice', 'export', 'inline'),
      feature('c', 'Bob', 'read', 'launcher'),
    ]);

    expect(summaries[0]).toMatchObject({
      author: 'Alice',
      featureCount: 2,
      fundingCount: 1,
      launcherCount: 1,
      riskLevels: ['export', 'read'],
    });
    expect(summaries[1].author).toBe('Bob');
  });

  it('supports multiple contributor profiles per feature', () => {
    const summaries = buildContributorSummaries([
      {
        ...feature('shared', 'Legacy author', 'read', 'launcher'),
        contributors: [
          {
            funding: [{ label: 'GitHub Sponsors', platform: 'github-sponsors', url: 'https://github.com/sponsors/alice' }],
            github: '@alice',
            name: 'Alice',
            role: 'Author',
            website: 'www.alice.dev',
          },
          {
            email: 'bob@example.com',
            links: [{ label: 'Docs', type: 'documentation', url: 'https://docs.example.com/bob' }],
            name: 'Bob',
            role: 'Maintainer',
          },
        ],
      },
    ]);

    expect(summaries).toEqual([
      expect.objectContaining({
        author: 'Alice',
        contactCount: 2,
        featureCount: 1,
        fundingCount: 1,
      }),
      expect.objectContaining({
        author: 'Bob',
        contactCount: 2,
        featureCount: 1,
        fundingCount: 0,
      }),
    ]);
  });

  it('falls back to author and legacy funding when contributors are absent', () => {
    const legacyFeature = feature('legacy', 'Legacy Maintainer', 'read', 'launcher', true) as Omit<
      RegisteredFeatureDefinition,
      'contributors'
    > & { contributors?: RegisteredFeatureDefinition['contributors'] };
    delete legacyFeature.contributors;
    const [contributor] = getFeatureContributors(legacyFeature);

    expect(contributor).toMatchObject({ name: 'Legacy Maintainer', role: 'Maintainer' });
    expect(contributor.funding).toHaveLength(1);
  });

  it('sanitizes contributor contact links and email addresses', () => {
    const contributor = {
      email: ' demo@example.com ',
      git: 'github.com/demo/project',
      github: 'demo',
      links: [
        { label: 'Unsafe', url: 'javascript:alert(1)' },
        { label: 'Safe', url: 'https://example.com/profile' },
      ],
      name: 'Demo',
      website: 'www.example.com',
    };

    expect(getSafeContributorEmail(contributor)).toBe('demo@example.com');
    expect(getSafeContributorLinks(contributor)).toEqual([
      { label: 'Website', type: 'website', url: 'https://www.example.com' },
      { label: 'Git', type: 'git', url: 'https://github.com/demo/project' },
      { label: 'GitHub', type: 'github', url: 'https://github.com/demo' },
      { label: 'Safe', url: 'https://example.com/profile' },
    ]);
  });
});
