import type { FeatureGroupKey, FeatureRiskLevel, FeatureSurface } from '../core/feature-contract';
import { translate, type MessageKey } from './i18n';

const groupKeys: Record<FeatureGroupKey, MessageKey> = {
  'core-surfaces': 'featureGroupCoreSurfaces',
  'ui-enhancements': 'featureGroupUiEnhancements',
  qol: 'featureGroupQol',
  'record-editing': 'featureGroupRecordEditing',
  'record-viewing': 'featureGroupRecordViewing',
  'developer-tools': 'featureGroupDeveloperTools',
  'file-cabinet': 'featureGroupFileCabinet',
  'saved-searches': 'featureGroupSavedSearches',
  navigation: 'featureGroupNavigation',
  experimental: 'featureGroupExperimental',
};

const riskKeys: Record<FeatureRiskLevel, MessageKey> = {
  read: 'featureRiskRead',
  export: 'featureRiskExport',
  write: 'featureRiskWrite',
  destructive: 'featureRiskDestructive',
  debug: 'featureRiskDebug',
  session: 'featureRiskSession',
};

const surfaceKeys: Record<FeatureSurface, MessageKey> = {
  launcher: 'featureSurfaceLauncher',
  inline: 'featureSurfaceInline',
  options: 'featureSurfaceOptions',
  background: 'featureSurfaceBackground',
};

export function featureGroupLabel(group: FeatureGroupKey): string {
  return translate(groupKeys[group]);
}

export function featureRiskLabel(risk: FeatureRiskLevel): string {
  return translate(riskKeys[risk]);
}

export function featureSurfaceLabel(surface: FeatureSurface): string {
  return translate(surfaceKeys[surface]);
}

export function knownContextValue(value: string): string {
  return value.trim().toLowerCase() === 'unknown' ? translate('commonUnknown') : value;
}
