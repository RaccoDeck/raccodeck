import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import {
  legacyFusionModuleIds,
  moduleParityLedger,
  moduleParityValidationTestIds,
  orphanModuleIds,
  type ModuleParityClassification,
  type ModuleParityLedgerEntry,
} from '../src/core/registry/module-parity-ledger';
import { FEATURE_TOGGLE_OWNER_MIGRATIONS } from '../src/core/storage/feature-toggles';

function enumerateManifestIds(): string[] {
  return readdirSync(join('src', 'modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const manifestPath = join('src', 'modules', entry.name, 'module.manifest.ts');
      try {
        const source = readFileSync(manifestPath, 'utf8');
        const match = source.match(/\bid\s*:\s*['"]([^'"]+)['"]/);
        return [match?.[1] ?? entry.name];
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
        throw error;
      }
    })
    .sort();
}

function classifiedIds(classification: ModuleParityClassification): string[] {
  return ledgerEntries()
    .filter(([, entry]) => entry.classifications.includes(classification))
    .map(([id]) => id)
    .sort();
}

function ledgerEntries(): [string, ModuleParityLedgerEntry][] {
  return Object.entries(moduleParityLedger) as [string, ModuleParityLedgerEntry][];
}

describe('module parity ledger', () => {
  it('classifies the twelve accidental orphans and twelve legacy fusions authoritatively', () => {
    expect(classifiedIds('accidental-orphan')).toEqual([...orphanModuleIds].sort());
    expect(classifiedIds('legacy-fusion')).toEqual([...legacyFusionModuleIds].sort());
    expect(new Set(orphanModuleIds).size).toBe(orphanModuleIds.length);
    expect(new Set(legacyFusionModuleIds).size).toBe(legacyFusionModuleIds.length);
  });

  it('classifies every manifest and records its catalog exposure without removing its source', () => {
    const registeredIds = new Set(featureRegistry.map((feature) => feature.id));
    const manifestIds = enumerateManifestIds();
    const ledgerIds = new Set(Object.keys(moduleParityLedger));
    const unclassified = manifestIds.filter(
      (id) => !registeredIds.has(id) && !ledgerIds.has(id),
    );

    expect(unclassified).toEqual([]);
    for (const [id, entry] of ledgerEntries()) {
      expect(manifestIds, `${id} must resolve to a checked-in manifest`).toContain(id);
      expect(
        registeredIds.has(id),
        `${id} catalog state does not match the authoritative ledger`,
      ).toBe(entry.catalogState === 'registered');
    }
  });

  it('keeps every UAT-pending fusion hidden by its owner and explicitly blocks retirement', () => {
    const pendingEntries = ledgerEntries()
      .filter(([, entry]) => entry.status === 'uat-pending');

    expect(pendingEntries.map(([id]) => id).sort()).toEqual([
      'account-switcher-collapse',
      'account-switcher-grouping',
      'advanced-pdf-editor-enhancements',
      'coloured-field-groups',
      'fixed-sublist-column',
      'fixed-tabs',
      'role-finder',
      'saved-search-split-view',
      'smaller-dropdown-options',
      'smaller-navigation-options',
      'smaller-sublist-headers',
      'wf-coloured-transitions',
      'workflow',
      'workflow-searcher',
    ]);
    for (const [id, entry] of pendingEntries) {
      expect(
        entry.catalogState,
        `${id} must distinguish owner absorption from validated retirement`,
      ).toBe('hidden-by-owner');
      expect(entry.requiredUat, `${id} must name the missing live evidence`).toBeTruthy();
      expect(
        entry.retirementStatus,
        `${id} pending UAT must never authorize catalog retirement`,
      ).toBe('retirement-blocked');
    }
  });

  it('keeps all four upward-fusion domains pending for the next exact artifact', () => {
    expect(moduleParityLedger['saved-search-split-view']).toMatchObject({
      fusionDomain: 'saved-search',
      ownerId: 'in-search-preview',
      requiredUat: 'saved-search-authenticated-live-parity',
      retirementStatus: 'retirement-blocked',
      status: 'uat-pending',
    });

    for (const domain of [
      'advanced-pdf',
      'form-sublist-ergonomics',
      'role-account-switcher',
      'saved-search',
      'workflow',
    ] as const) {
      const entries = ledgerEntries()
        .map(([, entry]) => entry)
        .filter((entry) => entry.fusionDomain === domain);
      expect(entries.length, `${domain} must have legacy entries`).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.status, domain).toBe('uat-pending');
        expect(entry.retirementStatus, domain).toBe('retirement-blocked');
      }
    }
  });

  it('authorizes retirement only for validated parity and retains secured modules', () => {
    const registeredIds = new Set(featureRegistry.map((feature) => feature.id));

    for (const [id, entry] of ledgerEntries()) {
      expect(
        registeredIds.has(entry.ownerId),
        `${id} owner ${entry.ownerId} is not registered`,
      ).toBe(true);
      expect(entry.validationTests.length, `${id} has no executable evidence`).toBeGreaterThan(0);

      if (entry.status === 'parity-validated') {
        expect(entry.catalogState, id).toBe('retired');
        expect(entry.retirementStatus, id).toBe('retirement-authorized');
        expect(entry.requiredUat, id).toBeUndefined();
      } else if (entry.status === 'registered-secured') {
        expect(entry.catalogState, id).toBe('registered');
        expect(entry.ownerId, `${id} must own its retained toggle`).toBe(id);
        expect(entry.retirementStatus, id).toBe('not-applicable');
        expect(entry.requiredUat, id).toBeUndefined();
      } else {
        expect(entry.catalogState, id).toBe('hidden-by-owner');
        expect(entry.retirementStatus, id).toBe('retirement-blocked');
      }
    }
  });

  it('never reports a blocked legacy ID as retired', () => {
    for (const [id, entry] of ledgerEntries()) {
      if (entry.retirementStatus === 'retirement-blocked') {
        expect(entry.catalogState, id).toBe('hidden-by-owner');
      }
      if (entry.catalogState === 'retired') {
        expect(entry.retirementStatus, id).toBe('retirement-authorized');
        expect(entry.status, id).toBe('parity-validated');
      }
    }
  });

  it('requires every evidence id to resolve to a checked-in executable test', () => {
    const knownEvidence = new Set(moduleParityValidationTestIds);
    for (const [id, entry] of ledgerEntries()) {
      for (const testId of entry.validationTests) {
        expect(knownEvidence.has(testId), `${id} references unknown evidence ${testId}`).toBe(true);
        expect(
          existsSync(join('tests', `${testId}.test.ts`)),
          `${id} evidence tests/${testId}.test.ts does not exist`,
        ).toBe(true);
      }
    }
  });

  it('treats toggle migration as compatibility, never as retirement authorization', () => {
    const migrations = new Map(
      FEATURE_TOGGLE_OWNER_MIGRATIONS.flatMap((migration) =>
        migration.legacyIds.map((legacyId) => [
          legacyId,
          migration.canonicalId,
        ] as const),
      ),
    );

    for (const [id, entry] of ledgerEntries()) {
      if (entry.status === 'registered-secured') {
        expect(migrations.has(id), `${id} must retain its own explicit toggle`).toBe(false);
        continue;
      }

      expect(
        migrations.get(id),
        `${id} must preserve its explicit toggle through ${entry.ownerId}`,
      ).toBe(entry.ownerId);
      if (entry.status === 'uat-pending') {
        expect(entry.retirementStatus, `${id} migration is not parity proof`).toBe(
          'retirement-blocked',
        );
      }
    }
  });
});
