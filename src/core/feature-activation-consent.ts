import type { RegisteredFeatureDefinition } from './feature-contract';
import {
  requiresFeatureActivationConsent,
  type FeatureToggles,
} from './storage/feature-toggles';

type ConfirmActivation = (message: string) => boolean;

export type FeatureActivationConsentFeature = Pick<
  RegisteredFeatureDefinition,
  'id' | 'riskLevel'
>;

export function getPendingRiskActivations(
  features: readonly FeatureActivationConsentFeature[],
  currentToggles: FeatureToggles,
  nextToggles: FeatureToggles,
): FeatureActivationConsentFeature[] {
  return features.filter(
    (feature) =>
      requiresFeatureActivationConsent(feature)
      && currentToggles[feature.id] !== true
      && nextToggles[feature.id] === true,
  );
}

export function buildRiskActivationConsentMessage(
  features: readonly FeatureActivationConsentFeature[],
): string {
  const featureList = features.map((feature) => `• ${feature.id} (${feature.riskLevel})`).join('\n');
  return [
    'Enable the following RaccoDeck feature(s)?',
    '',
    featureList,
    '',
    'These capabilities may write data, perform destructive actions, run code, or automate the current NetSuite session. Once enabled, their actions run without per-operation approval prompts.',
  ].join('\n');
}

export function requestRiskActivationConsent(
  features: readonly FeatureActivationConsentFeature[],
  currentToggles: FeatureToggles,
  nextToggles: FeatureToggles,
  confirmActivation: ConfirmActivation,
): boolean {
  const pending = getPendingRiskActivations(features, currentToggles, nextToggles);
  return pending.length === 0 || confirmActivation(buildRiskActivationConsentMessage(pending)) === true;
}
