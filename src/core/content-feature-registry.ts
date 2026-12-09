import { featureRegistry } from './feature-registry';

export const contentFeatureRegistry = featureRegistry.filter(
  (feature) => feature.runtime !== 'background',
);
