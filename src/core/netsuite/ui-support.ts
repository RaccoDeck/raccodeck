import type { NetSuiteUiMode } from './ui-mode';
import type { NetSuiteUiAdapter } from './ui-adapter';

export type SupportedNetSuiteUiMode = Exclude<NetSuiteUiMode, 'unknown'>;

export type NetSuiteUiSupportStatus =
  | 'supported'
  | 'limited'
  | 'not-applicable'
  | 'blocked'
  | 'needs-uat';

export type NetSuiteUiCapability =
  | 'content-document'
  | 'embedded-classic-document'
  | 'host-document'
  | 'overlay-host'
  | 'record-fields-read'
  | 'record-sublists-read'
  | 'route-lifecycle';

export type NetSuiteUiSupport = Readonly<Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>>;

export const CONSERVATIVE_NETSUITE_UI_SUPPORT: NetSuiteUiSupport = Object.freeze({
  classic: 'needs-uat',
  redwood: 'needs-uat',
  next: 'needs-uat',
});

export const SHELL_AGNOSTIC_NETSUITE_UI_SUPPORT: NetSuiteUiSupport = Object.freeze({
  classic: 'supported',
  redwood: 'supported',
  next: 'supported',
});

export function normalizeNetSuiteUiSupport(
  support?: Partial<Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>>,
  fallback: NetSuiteUiSupport = CONSERVATIVE_NETSUITE_UI_SUPPORT,
): NetSuiteUiSupport {
  return Object.freeze({
    classic: support?.classic ?? fallback.classic,
    redwood: support?.redwood ?? fallback.redwood,
    next: support?.next ?? fallback.next,
  });
}

interface UiAwareFeatureDefinition {
  requiredUiCapabilities?: readonly NetSuiteUiCapability[];
  uiSupport?: Partial<Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>>;
}

export interface NetSuiteUiCompatibilityDecision {
  allowed: boolean;
  evaluatedMode?: SupportedNetSuiteUiMode;
  reason?: string;
  status?: NetSuiteUiSupportStatus;
}

export function evaluateNetSuiteUiCompatibility(
  feature: UiAwareFeatureDefinition,
  adapter: Pick<NetSuiteUiAdapter, 'mode' | 'contentMode' | 'supports'>,
): NetSuiteUiCompatibilityDecision {
  const requiredCapabilities = feature.requiredUiCapabilities ?? [];
  const missingCapability = requiredCapabilities.find((capability) => !adapter.supports(capability));
  if (missingCapability) {
    return {
      allowed: false,
      reason: `The ${adapter.mode} UI adapter does not provide ${missingCapability}.`,
    };
  }

  if (adapter.mode === 'unknown') {
    return requiredCapabilities.length === 0
      ? { allowed: true }
      : { allowed: false, reason: 'The NetSuite UI mode could not be identified.' };
  }

  const useEmbeddedContentMode = adapter.mode === 'next'
    && adapter.supports('embedded-classic-document')
    && requiredCapabilities.includes('content-document')
    && !requiredCapabilities.includes('host-document')
    && adapter.contentMode !== 'unknown';
  const evaluatedMode = useEmbeddedContentMode ? adapter.contentMode : adapter.mode;
  const status = normalizeNetSuiteUiSupport(feature.uiSupport)[evaluatedMode];
  const evaluatedModeResult = evaluatedMode === adapter.mode ? {} : { evaluatedMode };
  if (status === 'blocked' || status === 'not-applicable') {
    return {
      allowed: false,
      ...evaluatedModeResult,
      reason: `The feature is ${status} in NetSuite ${evaluatedMode}.`,
      status,
    };
  }
  return { allowed: true, ...evaluatedModeResult, status };
}
