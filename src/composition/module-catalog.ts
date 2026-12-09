import type { ModuleDefinitionV1 } from '../platform/contracts';

// The only composition point allowed to discover implementation contributions.
// Definition modules are static metadata plus lazy loaders; entries stay unloaded.
const discovered = import.meta.glob<{ default: ModuleDefinitionV1 }>(
  '../modules/*/module.definition.ts', { eager: true },
);

export const moduleCatalog: readonly ModuleDefinitionV1[] = Object.freeze(
  Object.values(discovered).map((entry) => entry.default)
    .sort((a, b) => a.catalogOrder - b.catalogOrder || a.manifest.id.localeCompare(b.manifest.id)),
);

const byId = new Map(moduleCatalog.map((definition) => [definition.manifest.id, definition]));
if (byId.size !== moduleCatalog.length) throw new Error('Duplicate module definition IDs.');
for (const definition of moduleCatalog) {
  if (definition.absorbedBy && (!byId.has(definition.absorbedBy) || byId.get(definition.absorbedBy)?.status === 'absorbed')) {
    throw new Error(`Invalid canonical module for ${definition.manifest.id}.`);
  }
}

export const activeModuleDefinitions = Object.freeze(moduleCatalog.filter((definition) => definition.status !== 'absorbed'));

export function getModuleDefinition(id: string): ModuleDefinitionV1 | undefined {
  return byId.get(id);
}
