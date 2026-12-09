import type { FeatureRiskLevel, RegisteredFeatureDefinition } from '../feature-contract';

const BLOCKED_BY_DEFAULT: FeatureRiskLevel[] = ['write', 'destructive', 'debug', 'session'];

export interface PermissionGateResult {
  allowed: boolean;
  reason?: string;
}

export function isHighRiskFeature(feature: Pick<RegisteredFeatureDefinition, 'riskLevel'>): boolean {
  return isHighRiskLevel(feature.riskLevel);
}

export function isHighRiskLevel(riskLevel: FeatureRiskLevel): boolean {
  return BLOCKED_BY_DEFAULT.includes(riskLevel);
}

export function canAutoRunFeature(_feature: RegisteredFeatureDefinition): PermissionGateResult {
  // Privilege modes are retired. Risk metadata drives off-to-on activation consent
  // and technical validation, but never adds per-operation confirmation friction.
  return { allowed: true };
}

export function canUseHighRiskFeature(
  feature: Pick<RegisteredFeatureDefinition, 'id' | 'riskLevel'>,
  _writePowerModeEnabled: boolean,
): PermissionGateResult {
  // Compatibility parameter retained while legacy storage callers are removed.
  void feature;
  return { allowed: true };
}

export function assertSafeDefault(feature: RegisteredFeatureDefinition): void {
  const result = canAutoRunFeature(feature);
  if (!result.allowed) {
    throw new Error(result.reason ?? `Feature "${feature.id}" failed permission gate.`);
  }
}
