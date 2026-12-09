import type { ContributorLink, ContributorProfile, RegisteredFeatureDefinition } from './feature-contract';
import { getSafeFundingLinks, isSafeFundingUrl } from './funding';

export interface ContributorSummary {
  name: string;
  author: string;
  role: string;
  links: ContributorLink[];
  featureCount: number;
  featureIds: string[];
  contactCount: number;
  fundingCount: number;
  launcherCount: number;
  riskLevels: string[];
}

export const RACCODECK_MAINTAINER_PROFILE: Readonly<ContributorProfile> = Object.freeze({
  github: 'RaccoDeck',
  name: 'RaccoDeck maintainers',
  role: 'Maintainers',
});

export const RACCODECK_MAINTAINER_CONTRIBUTORS: readonly ContributorProfile[] = Object.freeze([
  RACCODECK_MAINTAINER_PROFILE,
]);

/** @deprecated Use RACCODECK_MAINTAINER_PROFILE. Retained for older module integrations. */
export const POWERTOYS_MAINTAINER_PROFILE = RACCODECK_MAINTAINER_PROFILE;
/** @deprecated Use RACCODECK_MAINTAINER_CONTRIBUTORS. Retained for older module integrations. */
export const POWERTOYS_MAINTAINER_CONTRIBUTORS = RACCODECK_MAINTAINER_CONTRIBUTORS;

export const GEORGE_HARRINGTON_PROFILE: Readonly<ContributorProfile> = Object.freeze({
  email: 'georgeharr1996@gmail.com',
  github: 'Georgeharr1996',
  name: 'George Harrington',
  role: 'Core Partner & Contributor',
  website: 'https://buymeacoffee.com/georgeharr',
});

export const GEORGE_HARRINGTON_CONTRIBUTORS: readonly ContributorProfile[] = Object.freeze([
  RACCODECK_MAINTAINER_PROFILE,
  GEORGE_HARRINGTON_PROFILE,
]);

export function getFeatureContributors(
  feature: Pick<RegisteredFeatureDefinition, 'author' | 'funding'> & { contributors?: readonly ContributorProfile[] },
): ContributorProfile[] {
  const contributors = feature.contributors
    ?.map((contributor) => ({
      ...contributor,
      email: sanitizeEmail(contributor.email),
      name: contributor.name.trim(),
      role: contributor.role?.trim(),
    }))
    .filter((contributor) => contributor.name);

  if (contributors?.length) {
    return contributors.map((contributor) =>
      isRaccoDeckMaintainer(contributor.name) ? { ...RACCODECK_MAINTAINER_PROFILE } : contributor,
    );
  }

  return [
    {
      ...(isRaccoDeckMaintainer(feature.author) ? RACCODECK_MAINTAINER_PROFILE : {
        funding: feature.funding,
        name: feature.author.trim() || 'Unknown',
        role: 'Maintainer',
      }),
    },
  ];
}

export function getSafeContributorLinks(contributor: ContributorProfile): ContributorLink[] {
  const seenUrls = new Set<string>();
  const links: ContributorLink[] = [];

  const pushLink = (link: ContributorLink | undefined) => {
    if (!link) return;

    const label = link.label.trim();
    const url = normalizeHttpsUrl(link.url);
    if (!label || !url || seenUrls.has(url)) return;

    seenUrls.add(url);
    links.push({ ...link, label, url });
  };

  pushLink(contributor.website ? { label: 'Website', type: 'website', url: contributor.website } : undefined);
  pushLink(contributor.git ? { label: 'Git', type: 'git', url: contributor.git } : undefined);
  pushLink(contributor.github ? { label: 'GitHub', type: 'github', url: normalizeGitHubProfile(contributor.github) } : undefined);

  for (const link of contributor.links ?? []) {
    pushLink(link);
  }

  return links;
}

export function getSafeContributorEmail(contributor: ContributorProfile): string | undefined {
  return sanitizeEmail(contributor.email);
}

export function buildContributorSummaries(features: readonly RegisteredFeatureDefinition[]): ContributorSummary[] {
  const byContributor = new Map<
    string,
    {
      contactUrls: Set<string>;
      features: Map<string, RegisteredFeatureDefinition>;
      fundingUrls: Set<string>;
      links: Map<string, ContributorLink>;
      name: string;
      roles: Set<string>;
    }
  >();

  for (const feature of features) {
    for (const contributor of getFeatureContributors(feature)) {
      const name = contributor.name.trim() || 'Unknown';
      const key = name.toLowerCase();
      const existing = byContributor.get(key) ?? {
        contactUrls: new Set<string>(),
        features: new Map<string, RegisteredFeatureDefinition>(),
        fundingUrls: new Set<string>(),
        links: new Map<string, ContributorLink>(),
        name,
        roles: new Set<string>(),
      };

      existing.features.set(feature.id, feature);
      for (const link of getSafeContributorLinks(contributor)) {
        existing.contactUrls.add(link.url);
        existing.links.set(link.url, link);
      }
      if (contributor.role) existing.roles.add(contributor.role);
      for (const link of getSafeFundingLinks(contributor.funding)) {
        existing.fundingUrls.add(link.url);
      }
      if (getSafeContributorEmail(contributor)) existing.contactUrls.add(`email:${getSafeContributorEmail(contributor)}`);

      byContributor.set(key, existing);
    }
  }

  return [...byContributor.values()]
    .map((contributor) => {
      const contributorFeatures = [...contributor.features.values()];
      return {
        author: contributor.name,
        contactCount: contributor.contactUrls.size,
        featureCount: contributorFeatures.length,
        featureIds: contributorFeatures.map((feature) => feature.id).sort((a, b) => a.localeCompare(b)),
        fundingCount: contributor.fundingUrls.size,
        launcherCount: contributorFeatures.filter((feature) => feature.surface === 'launcher').length,
        links: [...contributor.links.values()],
        name: contributor.name,
        role: [...contributor.roles].sort().join(', ') || 'Contributor',
        riskLevels: [...new Set(contributorFeatures.map((feature) => feature.riskLevel))].sort((a, b) => a.localeCompare(b)),
      };
    })
    .sort((a, b) => b.featureCount - a.featureCount || a.name.localeCompare(b.name));
}

function isRaccoDeckMaintainer(name: string): boolean {
  return /^(?:raccodeck|netsuite\s+powertoys)\s+maintainers?(?:\b|$)/iu.test(name.trim());
}

function normalizeHttpsUrl(url: string): string | undefined {
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  const withProtocol = /^(github\.com\/|gitlab\.com\/|bitbucket\.org\/|www\.)/i.test(trimmed) ? `https://${trimmed}` : trimmed;
  return isSafeFundingUrl(withProtocol) ? withProtocol : undefined;
}

function normalizeGitHubProfile(profile: string): string {
  const trimmed = profile.trim().replace(/^@/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('github.com/')) return `https://${trimmed}`;
  return `https://github.com/${trimmed}`;
}

function sanitizeEmail(email: string | undefined): string | undefined {
  const trimmed = email?.trim();
  if (!trimmed) return undefined;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : undefined;
}
