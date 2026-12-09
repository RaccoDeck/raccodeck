import type { FeatureContext, FeatureEntry, ModuleManifest, RegisteredFeatureDefinition } from '../../core/feature-contract';
import { RACCODECK_MAINTAINER_CONTRIBUTORS } from '../../core/contributors';
import type { LifecycleDisposable } from '../../core/lifecycle-scope';
import type { FeatureCreditsDeclaration } from '../governance/types';
import type { QualificationScenario } from '../qualification/evidence';
import { normalizeNetSuiteUiSupport, SHELL_AGNOSTIC_NETSUITE_UI_SUPPORT } from '../../core/netsuite/ui-support';
import {
  freezeModuleSettingsContract,
  type ModuleSettingsContractV1,
} from './module-settings';

export type ModuleStatus = 'experimental' | 'stable' | 'deprecated' | 'absorbed';
export type ModuleLoader = () => Promise<FeatureEntry>;

/** Source-level contribution contract. Only packaged, reviewed modules are loaded. */
export interface ModuleDefinitionV1 {
  readonly contractVersion: 1;
  readonly manifest: ModuleManifest;
  readonly status: ModuleStatus;
  readonly catalogOrder: number;
  readonly absorbedBy?: string;
  readonly credits?: FeatureCreditsDeclaration;
  readonly validation?: Readonly<{ pageProfiles: readonly string[]; scenarios: readonly QualificationScenario[] }>;
  readonly settings?: ModuleSettingsContractV1;
  readonly loaders: Readonly<{ content?: ModuleLoader; background?: ModuleLoader }>;
}

export function defineModule(definition: Omit<ModuleDefinitionV1, 'contractVersion'>): ModuleDefinitionV1 {
  const { manifest, loaders } = definition;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id)) throw new Error(`Invalid module id: ${manifest.id}`);
  if (!Number.isFinite(definition.catalogOrder)) throw new Error(`Invalid catalog order: ${manifest.id}`);
  if (definition.status === 'absorbed') {
    if (!definition.absorbedBy || definition.absorbedBy === manifest.id) throw new Error(`Missing absorption target: ${manifest.id}`);
  } else {
    if (definition.absorbedBy) throw new Error(`Active module has an absorption target: ${manifest.id}`);
    if (manifest.runtime !== 'background' && !loaders.content) throw new Error(`Missing content loader: ${manifest.id}`);
    if (manifest.runtime !== 'content' && !loaders.background) throw new Error(`Missing background loader: ${manifest.id}`);
  }
  return Object.freeze({
    ...definition,
    contractVersion: 1,
    loaders: Object.freeze({ ...loaders }),
    ...(definition.settings
      ? { settings: freezeModuleSettingsContract(definition.settings) }
      : {}),
  });
}

/** Both orchestration contexts use exactly the same metadata normalization. */
export function registerModule(definition: Pick<ModuleDefinitionV1, 'manifest' | 'status' | 'loaders'>, context: 'content' | 'background'): RegisteredFeatureDefinition {
  const { manifest } = definition;
  const load = definition.loaders[context] ?? (context === 'content' ? definition.loaders.background : undefined);
  if (!load || definition.status === 'absorbed') throw new Error(`Module is not loadable in ${context}: ${manifest.id}`);
  const explicit = manifest.requiredUiCapabilities ?? [];
  const requiresContent = manifest.netSuiteApis.includes('dom') && !explicit.includes('host-document') && !explicit.includes('content-document');
  const contributors = manifest.contributors ?? [{ name: manifest.author, role: 'Maintainer', funding: manifest.funding }];
  return {
    ...manifest,
    contributors: contributors.length && contributors.every((person) => /^(?:raccodeck|netsuite\s+powertoys)\s+maintainers?$/iu.test(person.name.trim()))
      ? RACCODECK_MAINTAINER_CONTRIBUTORS : contributors,
    inspirations: manifest.inspirations ?? [],
    experimental: manifest.experimental ?? false,
    groupKey: manifest.groupKey ?? 'qol',
    iconKey: manifest.iconKey ?? 'wrench',
    keywords: manifest.keywords ?? [manifest.id],
    recommended: manifest.recommended ?? false,
    surface: manifest.surface ?? (manifest.runtime === 'background' ? 'background' : manifest.type === 'manual' ? 'launcher' : 'inline'),
    requiredFeatureIds: manifest.requiredFeatureIds ?? [],
    requiredUiCapabilities: [...new Set([...(requiresContent ? ['content-document' as const] : []), ...explicit])],
    uiSupport: normalizeNetSuiteUiSupport(manifest.uiSupport, manifest.netSuiteApis.includes('dom') ? undefined : SHELL_AGNOSTIC_NETSUITE_UI_SUPPORT),
    load,
  };
}

export interface ScopedFeatureLifecycle {
  enable?: (context: FeatureContext) => void | LifecycleDisposable | Promise<void | LifecycleDisposable>;
  page?: (context: FeatureContext) => void | LifecycleDisposable | Promise<void | LifecycleDisposable>;
  action?: FeatureEntry['onAction'];
  renderPanel?: FeatureEntry['renderPanel'];
}

/** New modules return cleanup; the owning runtime scope controls its lifetime. */
export function defineLifecycle(lifecycle: ScopedFeatureLifecycle): FeatureEntry {
  const run = (hook: ScopedFeatureLifecycle['enable']) => hook ? async (context: FeatureContext) => {
    if (!context.scope) throw new Error('A platform lifecycle requires an owning scope.');
    const cleanup = await hook(context);
    if (cleanup) context.scope.add(cleanup);
  } : undefined;
  return { onEnable: run(lifecycle.enable), onPageLoad: run(lifecycle.page), onAction: lifecycle.action, renderPanel: lifecycle.renderPanel };
}
