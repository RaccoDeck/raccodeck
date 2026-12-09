import type { RegisteredFeatureDefinition } from '../feature-contract';

export type FeatureRegistryDomainKey =
  | 'fields-records'
  | 'developer-tools'
  | 'saved-searches'
  | 'navigation'
  | 'qol'
  | 'high-risk-admin';

export const FEATURE_REGISTRY_DOMAIN_ORDER: readonly FeatureRegistryDomainKey[] = [
  'fields-records',
  'developer-tools',
  'saved-searches',
  'navigation',
  'qol',
  'high-risk-admin',
];

const highRiskLevels = new Set(['write', 'destructive', 'debug', 'session']);

export function getFeatureRegistryDomain(feature: RegisteredFeatureDefinition): FeatureRegistryDomainKey {
  if (highRiskLevels.has(feature.riskLevel)) return 'high-risk-admin';
  if (feature.groupKey === 'record-editing' || feature.groupKey === 'record-viewing') return 'fields-records';
  if (feature.groupKey === 'developer-tools' || feature.groupKey === 'file-cabinet') return 'developer-tools';
  if (feature.groupKey === 'saved-searches') return 'saved-searches';
  if (feature.groupKey === 'navigation' || feature.groupKey === undefined) return 'navigation';
  return 'qol';
}

export function groupFeatureRegistryByDomain(
  features: readonly RegisteredFeatureDefinition[],
): Record<FeatureRegistryDomainKey, RegisteredFeatureDefinition[]> {
  const grouped: Record<FeatureRegistryDomainKey, RegisteredFeatureDefinition[]> = {
    'fields-records': [],
    'high-risk-admin': [],
    'navigation': [],
    'developer-tools': [],
    'saved-searches': [],
    'qol': [],
  };

  for (const feature of features) {
    grouped[getFeatureRegistryDomain(feature)].push(feature);
  }

  return grouped;
}
