import {
  getBrowserSupport,
  isFeatureSupported,
} from './browser/capabilities';
import {
  setFeatureEnabled,
  type FeatureActivationConsentPrompt,
  type FeatureActivationResult,
} from './feature-activation-service';
import type {
  BrowserSupport,
  FeatureContext,
  FeatureEntry,
  RegisteredFeatureDefinition,
} from './feature-contract';
import { contentFeatureRegistry } from './content-feature-registry';
import { loadFeatureEntry } from './feature-loader';
import {
  canRunInFrame,
  type FrameContext,
} from './frame-support';
import {
  isNetSuiteHostname,
  matchesNetSuiteMatchPatterns,
  matchesWebExtensionMatchPattern,
} from './netsuite/hosts';
import {
  buildFeatureExclusionContext,
  evaluateFeatureExclusion,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  parseFeatureExclusionPolicyJson,
  ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID,
  type FeatureExclusionContext,
} from './storage/feature-exclusions';
import {
  getFeatureSettings,
  getFeatureToggles,
  getResolvedFeatureSettings,
  isFeatureEnabled,
  type FeatureSettings,
  type FeatureToggles,
} from './storage/feature-toggles';

export const FEATURE_LAUNCH_ERROR_CODES = {
  ACTIVATION_CANCELLED: 'ACTIVATION_CANCELLED',
  ACTIVATION_FAILED: 'ACTIVATION_FAILED',
  BROWSER_NOT_SUPPORTED: 'BROWSER_NOT_SUPPORTED',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
  FEATURE_EXCLUDED: 'FEATURE_EXCLUDED',
  FRAME_NOT_SUPPORTED: 'FRAME_NOT_SUPPORTED',
  INVALID_PANEL_INPUT: 'INVALID_PANEL_INPUT',
  INVALID_NETSUITE_URL: 'INVALID_NETSUITE_URL',
  NOT_CONTENT_FEATURE: 'NOT_CONTENT_FEATURE',
  REQUIRED_FEATURE_DISABLED: 'REQUIRED_FEATURE_DISABLED',
  UNKNOWN_FEATURE: 'UNKNOWN_FEATURE',
  URL_NOT_MATCHED: 'URL_NOT_MATCHED',
} as const;

export type FeatureLaunchErrorCode =
  typeof FEATURE_LAUNCH_ERROR_CODES[keyof typeof FEATURE_LAUNCH_ERROR_CODES];

export class FeatureLaunchServiceError extends Error {
  readonly code: FeatureLaunchErrorCode;
  readonly featureId: string;
  readonly cause?: unknown;
  readonly ruleId?: string;

  constructor(
    code: FeatureLaunchErrorCode,
    message: string,
    details: {
      cause?: unknown;
      featureId: string;
      ruleId?: string;
    },
  ) {
    super(message);
    this.name = 'FeatureLaunchServiceError';
    this.code = code;
    this.featureId = details.featureId;
    this.cause = details.cause;
    this.ruleId = details.ruleId;
  }
}

export interface FeatureLaunchRequest {
  activateIfDisabled?: boolean;
  assertAuthorized?: () => void;
  confirmActivation?: FeatureActivationConsentPrompt;
  exclusionContext?: FeatureExclusionContext;
  featureId: string;
  frame?: FrameContext;
  panelInput?: Readonly<Record<string, string | number | boolean>>;
  root?: ParentNode;
  url: string;
}

export interface FeatureLaunchResolution {
  activated: boolean;
  activation?: FeatureActivationResult;
  context: FeatureContext;
  entry: FeatureEntry;
  feature: RegisteredFeatureDefinition;
}

export interface FeatureLaunchActivationService {
  setFeatureEnabled(
    featureId: string,
    enabled: boolean,
    options?: {
      beforeCommit?: () => void;
      confirmActivation?: FeatureActivationConsentPrompt;
    },
  ): Promise<FeatureActivationResult>;
}

export interface FeatureLaunchServiceDependencies {
  activationService?: FeatureLaunchActivationService;
  buildExclusionContext?: (
    url: string,
    root?: ParentNode,
  ) => FeatureExclusionContext;
  canRunInFrame?: (
    feature: Pick<RegisteredFeatureDefinition, 'frameSupport'>,
    frame: FrameContext,
  ) => boolean;
  features?: readonly RegisteredFeatureDefinition[];
  getBrowserSupport?: () => Promise<BrowserSupport>;
  isFeatureSupported?: (
    featureSupport: Partial<BrowserSupport> | undefined,
    browserSupport: BrowserSupport,
  ) => boolean;
  loadEntry?: (
    feature: RegisteredFeatureDefinition,
  ) => Promise<FeatureEntry>;
  matchesPattern?: (pattern: string, url: string) => boolean;
  readSettings?: () => Promise<FeatureSettings>;
  readToggles?: () => Promise<FeatureToggles>;
}

export interface FeatureLaunchService {
  resolve(request: FeatureLaunchRequest): Promise<FeatureLaunchResolution>;
}

function parseAllowedNetSuiteUrl(urlLike: string): URL | undefined {
  try {
    const url = new URL(urlLike);
    if (
      url.protocol !== 'https:' ||
      !isNetSuiteHostname(url.hostname) ||
      !matchesNetSuiteMatchPatterns(url.href) ||
      Boolean(url.username) ||
      Boolean(url.password) ||
      Boolean(url.port)
    ) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function getActiveExclusion(
  featureId: string,
  url: string,
  root: ParentNode | undefined,
  explicitContext: FeatureExclusionContext | undefined,
  toggles: FeatureToggles,
  settings: FeatureSettings,
  buildExclusionContext: NonNullable<FeatureLaunchServiceDependencies['buildExclusionContext']>,
) {
  if (
    featureId === ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID ||
    toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] !== true
  ) {
    return { excluded: false } as const;
  }

  const policy = parseFeatureExclusionPolicyJson(
    settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]?.[
      FEATURE_EXCLUSION_POLICY_SETTING_KEY
    ],
  ).policy;
  if (policy.rules.length === 0) return { excluded: false } as const;

  const context =
    explicitContext ?? buildExclusionContext(url, root);
  return evaluateFeatureExclusion(featureId, policy, context);
}

function matchesFeatureUrl(
  feature: RegisteredFeatureDefinition,
  url: string,
  matchesPattern: NonNullable<FeatureLaunchServiceDependencies['matchesPattern']>,
): boolean {
  if (!feature.matchPatterns?.length) return true;
  return feature.matchPatterns.some((pattern) => matchesPattern(pattern, url));
}

function defaultBuildExclusionContext(
  url: string,
  root?: ParentNode,
): FeatureExclusionContext {
  if (root) return buildFeatureExclusionContext(url, root);
  return buildFeatureExclusionContext(url);
}

const FEATURE_PANEL_INPUT_MAX_ENTRIES = 32;
const FEATURE_PANEL_INPUT_MAX_STRING_LENGTH = 100_000;
const FEATURE_PANEL_INPUT_MAX_BYTES = 250_000;

function invalidPanelInput(featureId: string, detail: string): FeatureLaunchServiceError {
  return new FeatureLaunchServiceError(
    FEATURE_LAUNCH_ERROR_CODES.INVALID_PANEL_INPUT,
    `Panel input ${detail}: ${featureId}`,
    { featureId },
  );
}

function copyPanelInput(
  value: FeatureLaunchRequest['panelInput'],
  featureId: string,
): FeatureContext['panelInput'] {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidPanelInput(featureId, 'must be a plain object');
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw invalidPanelInput(featureId, 'must be a plain object');
  }

  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.length > FEATURE_PANEL_INPUT_MAX_ENTRIES) {
    throw invalidPanelInput(featureId, 'contains too many fields');
  }

  const entries: Array<[string, string | number | boolean]> = [];
  for (const key of ownKeys) {
    const descriptor = typeof key === 'string'
      ? Object.getOwnPropertyDescriptor(value, key)
      : undefined;
    if (
      typeof key !== 'string' ||
      !/^[a-zA-Z][a-zA-Z0-9-]{0,127}$/.test(key) ||
      !descriptor?.enumerable ||
      !('value' in descriptor)
    ) {
      throw invalidPanelInput(featureId, `field "${String(key)}" is invalid`);
    }

    const item = descriptor.value;
    if (
      (typeof item === 'string' && item.length <= FEATURE_PANEL_INPUT_MAX_STRING_LENGTH) ||
      typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item))
    ) {
      entries.push([key, item]);
      continue;
    }
    throw invalidPanelInput(featureId, `field "${key}" is invalid`);
  }

  const copy = Object.fromEntries(entries) as Record<string, string | number | boolean>;
  if (new TextEncoder().encode(JSON.stringify(copy)).byteLength > FEATURE_PANEL_INPUT_MAX_BYTES) {
    throw invalidPanelInput(featureId, 'is too large');
  }
  return Object.freeze(copy);
}

function collectRequiredFeatureIds(
  feature: RegisteredFeatureDefinition,
  featuresById: ReadonlyMap<string, RegisteredFeatureDefinition>,
): readonly string[] {
  const required = new Set<string>();
  const visit = (definition: RegisteredFeatureDefinition): void => {
    for (const dependencyId of definition.requiredFeatureIds ?? []) {
      if (required.has(dependencyId)) continue;
      required.add(dependencyId);
      const dependency = featuresById.get(dependencyId);
      if (dependency) visit(dependency);
    }
  };
  visit(feature);
  return [...required];
}
export function createFeatureLaunchService(
  dependencies: FeatureLaunchServiceDependencies = {},
): FeatureLaunchService {
  const features = dependencies.features ?? contentFeatureRegistry;
  const featuresById = new Map(
    features.map((feature) => [feature.id, feature]),
  );
  const activationService =
    dependencies.activationService ?? { setFeatureEnabled };
  const buildExclusionContext =
    dependencies.buildExclusionContext ?? defaultBuildExclusionContext;
  const checkFrame = dependencies.canRunInFrame ?? canRunInFrame;
  const detectBrowser = dependencies.getBrowserSupport ?? getBrowserSupport;
  const checkBrowser =
    dependencies.isFeatureSupported ?? isFeatureSupported;
  const loadEntry = dependencies.loadEntry ?? loadFeatureEntry;
  const matchesPattern =
    dependencies.matchesPattern ?? matchesWebExtensionMatchPattern;
  const readSettings = dependencies.readSettings ?? getFeatureSettings;
  const readToggles = dependencies.readToggles ?? getFeatureToggles;

  return Object.freeze({
    async resolve(
      request: FeatureLaunchRequest,
    ): Promise<FeatureLaunchResolution> {
      request.assertAuthorized?.();
      const feature = featuresById.get(request.featureId);
      if (!feature) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.UNKNOWN_FEATURE,
          `Unknown feature: ${request.featureId}`,
          { featureId: request.featureId },
        );
      }
      if (feature.runtime === 'background') {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.NOT_CONTENT_FEATURE,
          `Feature is not available in content: ${feature.id}`,
          { featureId: feature.id },
        );
      }

      const url = parseAllowedNetSuiteUrl(request.url);
      if (!url) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.INVALID_NETSUITE_URL,
          `Feature launch requires an allowed HTTPS NetSuite URL: ${feature.id}`,
          { featureId: feature.id },
        );
      }

      const panelInput = copyPanelInput(request.panelInput, feature.id);
      const frame = request.frame ?? { isTopFrame: true };
      const [toggles, settings, browserSupport] = await Promise.all([
        readToggles(),
        readSettings(),
        detectBrowser(),
      ]);

      request.assertAuthorized?.();
      const exclusion = getActiveExclusion(
        feature.id,
        url.href,
        request.root,
        request.exclusionContext,
        toggles,
        settings,
        buildExclusionContext,
      );
      if (exclusion.excluded) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.FEATURE_EXCLUDED,
          exclusion.reason ?? `Feature is excluded on this page: ${feature.id}`,
          {
            featureId: feature.id,
            ruleId: exclusion.ruleId,
          },
        );
      }
      if (!matchesFeatureUrl(feature, url.href, matchesPattern)) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.URL_NOT_MATCHED,
          `Feature does not match this URL: ${feature.id}`,
          { featureId: feature.id },
        );
      }
      if (!checkFrame(feature, frame)) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.FRAME_NOT_SUPPORTED,
          `Feature does not run in this frame: ${feature.id}`,
          { featureId: feature.id },
        );
      }
      if (!checkBrowser(feature.browserSupport, browserSupport)) {
        throw new FeatureLaunchServiceError(
          FEATURE_LAUNCH_ERROR_CODES.BROWSER_NOT_SUPPORTED,
          `Feature is not supported in this browser: ${feature.id}`,
          { featureId: feature.id },
        );
      }

      const requiredFeatureIds = collectRequiredFeatureIds(feature, featuresById);
      const targetEnabled = isFeatureEnabled(feature, toggles);
      const missingRequiredFeatureIds = requiredFeatureIds.filter(
        (featureId) => toggles[featureId] !== true,
      );
      let activation: FeatureActivationResult | undefined;
      if (!targetEnabled || missingRequiredFeatureIds.length > 0) {
        if (!request.activateIfDisabled) {
          const dependencyMessage = missingRequiredFeatureIds.length
            ? `Required features are disabled for ${feature.id}: ${missingRequiredFeatureIds.join(', ')}`
            : `Feature is disabled: ${feature.id}`;
          throw new FeatureLaunchServiceError(
            targetEnabled
              ? FEATURE_LAUNCH_ERROR_CODES.REQUIRED_FEATURE_DISABLED
              : FEATURE_LAUNCH_ERROR_CODES.FEATURE_DISABLED,
            dependencyMessage,
            { featureId: feature.id },
          );
        }

        try {
          activation = await activationService.setFeatureEnabled(
            feature.id,
            true,
            {
              beforeCommit: request.assertAuthorized,
              confirmActivation: request.confirmActivation,
            },
          );
        } catch (cause) {
          throw new FeatureLaunchServiceError(
            FEATURE_LAUNCH_ERROR_CODES.ACTIVATION_FAILED,
            cause instanceof Error
              ? cause.message
              : `Feature activation failed: ${feature.id}`,
            { cause, featureId: feature.id },
          );
        }

        if (activation.status === 'cancelled') {
          throw new FeatureLaunchServiceError(
            FEATURE_LAUNCH_ERROR_CODES.ACTIVATION_CANCELLED,
            `Feature activation was cancelled: ${feature.id}`,
            { featureId: feature.id },
          );
        }
        const unresolvedFeatureIds = [feature.id, ...requiredFeatureIds].filter(
          (featureId) => activation?.toggles[featureId] !== true,
        );
        if (unresolvedFeatureIds.length > 0) {
          throw new FeatureLaunchServiceError(
            FEATURE_LAUNCH_ERROR_CODES.ACTIVATION_FAILED,
            `Feature activation left required features disabled: ${unresolvedFeatureIds.join(', ')}`,
            { featureId: feature.id },
          );
        }
      }

      if (!activation) request.assertAuthorized?.();
      const context: FeatureContext = {
        frame,
        manifest: feature,
        panelInput,
        settings: getResolvedFeatureSettings(feature, settings),
        url: url.href,
      };
      const entry = await loadEntry(feature);

      return Object.freeze({
        activated: activation?.status === 'applied',
        activation,
        context,
        entry,
        feature,
      });
    },
  });
}

const defaultFeatureLaunchService = createFeatureLaunchService();

export const resolveFeatureLaunch =
  defaultFeatureLaunchService.resolve;
