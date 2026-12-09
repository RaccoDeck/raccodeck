import type { RegisteredFeatureDefinition } from './feature-contract';
import { normalizeNetSuiteUiSupport, type NetSuiteUiSupportStatus } from './netsuite/ui-support';

export interface CompatibilityRow {
  capabilities: readonly string[];
  classic: NetSuiteUiSupportStatus;
  chromium: boolean;
  featureId: string;
  firefox: boolean;
  next: NetSuiteUiSupportStatus;
  redwood: NetSuiteUiSupportStatus;
  riskLevel: string;
  safari: boolean;
  surface: string;
}

export function buildCompatibilityRows(features: readonly RegisteredFeatureDefinition[]): CompatibilityRow[] {
  return features
    .map((feature) => {
      const support = normalizeNetSuiteUiSupport(feature.uiSupport);
      return {
        capabilities: feature.requiredUiCapabilities ?? [],
        classic: support.classic,
        chromium: feature.browserSupport.chromium,
        featureId: feature.id,
        firefox: feature.browserSupport.firefox,
        next: support.next,
        redwood: support.redwood,
        riskLevel: feature.riskLevel,
        safari: feature.browserSupport.safari,
        surface: feature.surface,
      };
    })
    .sort((a, b) => a.featureId.localeCompare(b.featureId));
}
