import { activeModuleDefinitions } from '../composition/module-catalog';
import { registerModule } from '../platform/contracts';
import { assertSafeDefault } from './permissions/permission-gates';
import { groupFeatureRegistryByDomain } from './registry/feature-domains';

/** Compatibility facade: catalog metadata and loaders come from module definitions. */
export const featureRegistry = activeModuleDefinitions.map((definition) => registerModule(definition, 'content'));

for (const feature of featureRegistry) assertSafeDefault(feature);

export const featureRegistryByDomain = groupFeatureRegistryByDomain(featureRegistry);
