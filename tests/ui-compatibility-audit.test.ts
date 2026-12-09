// @vitest-environment happy-dom

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import { activeModuleDefinitions, moduleCatalog } from '../src/composition/module-catalog';
import { moduleParityLedger } from '../src/core/registry/module-parity-ledger';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import type {
  NetSuiteUiSupportStatus,
  SupportedNetSuiteUiMode,
} from '../src/core/netsuite/ui-support';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import { renderCompatibilityMatrixPanel } from '../src/modules/compatibility-matrix/module.entry';

const SUPPORT_STATUSES = new Set<NetSuiteUiSupportStatus>([
  'blocked',
  'limited',
  'needs-uat',
  'not-applicable',
  'supported',
]);

function collectManifestPaths(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return collectManifestPaths(path);
    return entry.name === 'module.manifest.ts' ? [path] : [];
  });
}

describe('three-shell UI compatibility audit', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('keeps every manifest registered exactly once with an explicit three-mode contract', () => {
    const manifestPaths = collectManifestPaths(join('src', 'modules'));
    const manifestIds = manifestPaths.map((path) => {
      const source = readFileSync(path, 'utf8');
      const id = source.match(/\bid:\s*'([^']+)'/)?.[1]
        ?? path.split(/[\\/]/).at(-2);
      expect(id, `${path} has no resolvable manifest id`).toBeTruthy();
      expect(source, `${id} has no explicit uiSupport contract`).toContain('uiSupport');
      expect(source, `${id} has no explicit Classic status`).toMatch(/\bclassic:\s*'/);
      expect(source, `${id} has no explicit Redwood status`).toMatch(/\bredwood:\s*'/);
      expect(source, `${id} has no explicit Next status`).toMatch(/\bnext:\s*'/);
      expect(source, `${id} has no explicit capability contract`).toContain('requiredUiCapabilities');
      return id!;
    }).sort();
    const registryIds = featureRegistry.map((feature) => feature.id).sort();
    const declaredMatrix = readFileSync(join('docs', 'uat', 'ui-compatibility-matrix.md'), 'utf8');
    expect(declaredMatrix).toContain('Declared UAT/parity gaps');
    expect(declaredMatrix).toContain('not an execution-evidence matrix');
    expect(declaredMatrix).not.toContain('| none |');

    expect(manifestIds).toEqual(moduleCatalog.map((definition) => definition.manifest.id).sort());
    expect(registryIds).toEqual(activeModuleDefinitions.map((definition) => definition.manifest.id).sort());
    expect(new Set(manifestIds).size).toBe(manifestPaths.length);
    expect(new Set(registryIds).size).toBe(featureRegistry.length);
    const registered = new Set(registryIds);
    const ledgerIds = new Set(Object.keys(moduleParityLedger));
    expect(manifestIds.filter((id) => !registered.has(id) && !ledgerIds.has(id))).toEqual([]);
    for (const [id, entry] of Object.entries(moduleParityLedger)) {
      expect(manifestIds, `${id} has no checked-in manifest`).toContain(id);
      expect(registered.has(id), `${id} catalog state diverges from its parity ledger`)
        .toBe(entry.catalogState === 'registered');
    }
  });

  it('uses only valid statuses and explicit document targets for NetSuite DOM features', () => {
    for (const feature of featureRegistry) {
      expect(Object.keys(feature.uiSupport ?? {}).sort(), feature.id).toEqual(['classic', 'next', 'redwood']);
      for (const status of Object.values(feature.uiSupport ?? {})) {
        expect(SUPPORT_STATUSES.has(status), `${feature.id} has invalid status ${status}`).toBe(true);
      }
      expect(Array.isArray(feature.requiredUiCapabilities), feature.id).toBe(true);
      if (feature.netSuiteApis.includes('dom')) {
        expect(
          feature.requiredUiCapabilities?.some((capability) =>
            capability === 'content-document' || capability === 'host-document'),
          `${feature.id} does not identify its NetSuite DOM target`,
        ).toBe(true);
      }
    }
  });

  it('blocks an applicable feature at runtime when current DOM evidence lacks a required capability', () => {
    const adapters = {
      classic: new ClassicUiAdapter(document),
      next: new NextUiAdapter(document),
      redwood: new RedwoodUiAdapter(document),
    } satisfies Record<SupportedNetSuiteUiMode, ClassicUiAdapter | NextUiAdapter | RedwoodUiAdapter>;

    for (const feature of featureRegistry) {
      for (const mode of Object.keys(adapters) as SupportedNetSuiteUiMode[]) {
        const status = feature.uiSupport?.[mode];
        if (status === 'blocked' || status === 'not-applicable') continue;
        const missing = feature.requiredUiCapabilities?.filter(
          (capability) => !adapters[mode].supports(capability),
        ) ?? [];
        const decision = evaluateNetSuiteUiCompatibility(feature, adapters[mode]);
        if (missing.length > 0) {
          expect(
            decision.allowed,
            `${feature.id} must be runtime-blocked in an empty ${mode} document`,
          ).toBe(false);
          expect(decision.reason).toContain(missing[0]);
        } else {
          expect(decision.allowed, `${feature.id} should remain applicable in ${mode}`).toBe(true);
        }
      }
    }
  });

  it('renders the complete compatibility matrix in the panel owner document', () => {
    document.body.innerHTML = '<iframe title="RaccoDeck workbench"></iframe>';
    const panelDocument = document.querySelector('iframe')?.contentDocument;
    if (!panelDocument) throw new Error('Missing panel document');
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderCompatibilityMatrixPanel(container);

    expect(container.textContent).toContain(`${featureRegistry.length} registered modules`);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(featureRegistry.length);
    expect(document.querySelector('table')).toBeNull();
  });
});
