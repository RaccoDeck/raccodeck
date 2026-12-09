import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import { SOURCE_CREDIT_PROFILES } from '../src/core/source-credit-profiles';
import { moduleCatalog } from '../src/composition/module-catalog';
import {
  GEORGE_HARRINGTON_PROFILE,
  getFeatureContributors,
  RACCODECK_MAINTAINER_PROFILE,
} from '../src/core/contributors';

describe('module contributor files', () => {
  it('normalizes historical and current maintainer labels while retaining independent contributor credit', () => {
    for (const name of ['NetSuite PowerToys maintainers', 'NetSuite PowerToys maintainer', 'RaccoDeck maintainers']) {
      expect(getFeatureContributors({ author: name })).toEqual([RACCODECK_MAINTAINER_PROFILE]);
      expect(getFeatureContributors({
        author: name,
        contributors: [{ name, role: 'Maintainers' }, GEORGE_HARRINGTON_PROFILE],
      })).toEqual([RACCODECK_MAINTAINER_PROFILE, GEORGE_HARRINGTON_PROFILE]);
    }
  });

  it('keeps every manifest-backed module wired to a local contributor file', () => {
    const modulesRoot = join('src', 'modules');
    const manifestDirs = readdirSync(modulesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(modulesRoot, entry.name))
      .filter((dir) => existsSync(join(dir, 'module.manifest.ts')));

    expect(manifestDirs.length).toBeGreaterThan(0);

    for (const dir of manifestDirs) {
      const contributorsPath = join(dir, 'module.contributors.ts');
      const manifestText = readFileSync(join(dir, 'module.manifest.ts'), 'utf8');

      expect(existsSync(contributorsPath), dir).toBe(true);
      expect(readFileSync(contributorsPath, 'utf8'), dir).toContain('moduleContributors');
      expect(manifestText, dir).toContain("import { moduleContributors } from './module.contributors';");
      expect(manifestText, dir).toContain('contributors: moduleContributors,');
    }
  });

  it('keeps every registered feature backed by a local contributor file', () => {
    const modulesRoot = join('src', 'modules');
    const definitionsById = new Map(
      moduleCatalog.map((definition) => [definition.manifest.id, definition]),
    );
    const moduleFolders = new Map(
      readdirSync(modulesRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => [entry.name.toLowerCase(), entry.name]),
    );

    for (const feature of featureRegistry) {
      const folderName = moduleFolders.get(feature.id.toLowerCase());
      const definition = definitionsById.get(feature.id);
      expect(folderName, feature.id).toBeTruthy();
      expect(definition, feature.id).toBeDefined();
      expect(existsSync(join(modulesRoot, folderName!, 'module.contributors.ts')), feature.id).toBe(true);
      if (feature.contributors.length === 0) {
        expect(definition?.status, `${feature.id} has attribution pending`).toBe('experimental');
      }
      if (definition?.status === 'stable') {
        expect(feature.contributors.length, `${feature.id} is stable`).toBeGreaterThan(0);
      }
      expect(feature.contributors.every((contributor) => contributor.name.trim()), feature.id).toBe(true);
      expect(
        new Set(feature.contributors.map((contributor) => contributor.name.trim().toLowerCase())).size,
        feature.id,
      ).toBe(feature.contributors.length);
    }
  });

  it('allows multiple direct contributors, including a creator of an inspiration source', () => {
    const sourceCreators = new Set(
      SOURCE_CREDIT_PROFILES
        .map((profile) => profile.creatorName?.toLowerCase())
        .filter((creatorName): creatorName is string => Boolean(creatorName)),
    );
    const contributors = getFeatureContributors({
      author: RACCODECK_MAINTAINER_PROFILE.name,
      contributors: [RACCODECK_MAINTAINER_PROFILE, GEORGE_HARRINGTON_PROFILE],
    });

    expect(contributors.map((contributor) => contributor.name)).toEqual([
      RACCODECK_MAINTAINER_PROFILE.name,
      GEORGE_HARRINGTON_PROFILE.name,
    ]);
    expect(sourceCreators.has(GEORGE_HARRINGTON_PROFILE.name.toLowerCase())).toBe(true);
  });

  it('keeps inspired modules wired to local source-id-only inspiration files', () => {
    const modulesRoot = join('src', 'modules');
    const manifestDirs = readdirSync(modulesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(modulesRoot, entry.name))
      .filter((dir) => existsSync(join(dir, 'module.manifest.ts')));
    const forbiddenInlineFields = [
      'chromeWebStoreUrl',
      'contacts',
      'creatorName',
      'evidenceUrl',
      'funding',
      'homepage',
      'verification',
    ];

    for (const dir of manifestDirs) {
      const manifestText = readFileSync(join(dir, 'module.manifest.ts'), 'utf8');
      const inspirationsPath = join(dir, 'module.inspirations.ts');
      if (!existsSync(inspirationsPath)) continue;
      expect(existsSync(inspirationsPath), dir).toBe(true);

      const inspirationsText = readFileSync(inspirationsPath, 'utf8');
      expect(inspirationsText, dir).toContain("import type { SourceCreditReference } from '../../core/source-credit-contract';");
      expect(inspirationsText, dir).toContain('moduleInspirations');
      expect(manifestText, dir).toContain("import { moduleInspirations } from './module.inspirations';");
      expect(manifestText, dir).toContain('inspirations: moduleInspirations,');

      for (const field of forbiddenInlineFields) {
        expect(inspirationsText, `${dir} should keep ${field} in source-credit-profiles.ts`).not.toContain(field);
      }
    }
  });

  it('keeps every registered inspiration source id backed by a central profile', () => {
    const knownSourceIds = new Set(SOURCE_CREDIT_PROFILES.map((profile) => profile.id));

    for (const feature of featureRegistry) {
      for (const inspiration of feature.inspirations) {
        expect(knownSourceIds.has(inspiration.sourceId), `${feature.id}: ${inspiration.sourceId}`).toBe(true);
      }
    }
  });
});
