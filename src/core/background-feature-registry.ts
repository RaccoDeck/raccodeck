import { backgroundModuleProjections } from '../composition/module-background.generated';
import { registerModule } from '../platform/contracts';
import type { RegisteredFeatureDefinition } from './feature-contract';

export const backgroundFeatureRegistry: readonly RegisteredFeatureDefinition[] = Object.freeze(
  backgroundModuleProjections
    .map((definition) => registerModule(definition, 'background')),
);
