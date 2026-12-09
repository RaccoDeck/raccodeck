import {
  buildRiskActivationConsentMessage,
  type FeatureActivationConsentFeature,
} from './feature-activation-consent';
import {
  createFeatureActivationPolicy,
  type FeatureActivationDefinition,
  type FeatureActivationPlan,
  type FeatureActivationRequest,
  type FeatureActivationState,
} from './feature-activation-policy';
import type { ManagedOptionalPermission } from './feature-contract';
import { getBrowserSupport, isFeatureSupported } from './browser/capabilities';
import {
  browserPermissionBroker,
  type BrowserPermissionBroker,
  type BrowserPermissionReceipt,
} from './permissions/browser-permission-broker';
import {
  browserPermissionReservationCoordinator,
  type BrowserPermissionReservation,
  type BrowserPermissionReservationCoordinator,
} from './permissions/browser-permission-reservations';
import { featureRegistry } from './feature-registry';
import { isFeaturePresetResult, type FeaturePresetPreview, type FeaturePresetCommit, type FeatureStorageMutation } from './messaging/feature-storage-mutations';
import { isPreferencesImportResult, type PreferencesImportPreview, type PreferencesImportCommit } from './messaging/feature-storage-mutations';
import type { RaccoDeckExportConfig } from './feature-presets';
import { isSafeLegacyStorageKey } from './storage/feature-storage-validation';
import { runFeaturePresetTransaction, FeaturePresetTransportError, runFeatureStorageMutation } from './storage/feature-storage-client';
import { runPreferencesImportTransaction, PreferencesImportTransportError } from './storage/feature-storage-client';
import {
  FEATURE_TOGGLE_OWNER_MIGRATIONS,
  getFeatureToggles,
  migrateFeatureStorageState,
  isFeatureEnabled,
  type FeatureSettings,
  type FeatureSettingValue,
  type FeatureToggles,
} from './storage/feature-toggles';

export type FeatureActivationConsentPrompt = (
  message: string,
  features: readonly FeatureActivationConsentFeature[],
) => boolean | Promise<boolean>;

export type FeatureActivationGestureConsentPrompt = (
  message: string,
  features: readonly FeatureActivationConsentFeature[],
) => boolean;

export interface FeatureActivationPreflightReceipt {
  readonly approvedRiskFeatureIds: readonly string[];
  readonly browserPermissionReceipt: BrowserPermissionReceipt;
}

export interface FeatureActivationOptions {
  beforeCommit?: () => void;
  confirmActivation?: FeatureActivationConsentPrompt;
  /** @internal Carries the user-gesture reservation through the queued commit. */
  permissionReservation?: BrowserPermissionReservation;
  preflightReceipt?: FeatureActivationPreflightReceipt;
}

export interface FeatureActivationGestureOptions {
  beforeCommit?: () => void;
  confirmActivation?: FeatureActivationGestureConsentPrompt;
}

export interface FeatureActivationResult {
  disableFeatureIds: readonly string[];
  enableFeatureIds: readonly string[];
  pendingConsentFeatureIds: readonly string[];
  status: 'applied' | 'cancelled' | 'unchanged';
  toggles: FeatureToggles;
}

export interface FeatureActivationStateReplacement {
  featureSettings: FeatureSettings;
  featureToggles: FeatureToggles;
}

export const FEATURE_ACTIVATION_SERVICE_ERROR_CODES = {
  ACTIVATION_CONSENT_REQUIRED: 'ACTIVATION_CONSENT_REQUIRED',
  ACTIVATION_PREFLIGHT_STALE: 'ACTIVATION_PREFLIGHT_STALE',
  INVALID_FEATURE_SETTING: 'INVALID_FEATURE_SETTING',
  OPTIONAL_PERMISSION_REQUIRED: 'OPTIONAL_PERMISSION_REQUIRED',
  OPTIONAL_PERMISSION_REQUEST_FAILED: 'OPTIONAL_PERMISSION_REQUEST_FAILED',
  INVALID_TOGGLE_UPDATE: 'INVALID_TOGGLE_UPDATE',
  UNKNOWN_IMPORTED_FEATURE: 'UNKNOWN_IMPORTED_FEATURE',
} as const;

export type FeatureActivationServiceErrorCode =
  typeof FEATURE_ACTIVATION_SERVICE_ERROR_CODES[keyof typeof FEATURE_ACTIVATION_SERVICE_ERROR_CODES];

export class FeatureActivationServiceError extends Error {
  readonly code: FeatureActivationServiceErrorCode;
  readonly featureId?: string;
  readonly optionalPermissions: readonly ManagedOptionalPermission[];
  readonly settingKey?: string;

  constructor(
    code: FeatureActivationServiceErrorCode,
    message: string,
    details: {
      featureId?: string;
      optionalPermissions?: readonly ManagedOptionalPermission[];
      settingKey?: string;
    } = {},
  ) {
    super(message);
    this.name = 'FeatureActivationServiceError';
    this.code = code;
    this.featureId = details.featureId;
    this.optionalPermissions = Object.freeze([...(details.optionalPermissions ?? [])]);
    this.settingKey = details.settingKey;
  }
}

export interface FeatureActivationServiceDependencies {
  definitions?: readonly FeatureActivationDefinition[];
  mutate?: (mutation: FeatureStorageMutation) => Promise<unknown>;
  permissionBroker?: BrowserPermissionBroker;
  permissionReservations?: BrowserPermissionReservationCoordinator;
  readToggles?: () => Promise<FeatureToggles>;
}

export interface FeatureActivationService {
  previewPreferencesImport(config: RaccoDeckExportConfig): Promise<PreferencesImportPreview>;
  previewPreferencesImportRestore(receiptToken: string): Promise<PreferencesImportPreview>;
  applyPreferencesImportFromUserGesture(preview: PreferencesImportPreview,
    options?: FeatureActivationGestureOptions): Promise<PreferencesImportCommit>;
  previewFeaturePreset(updates: Readonly<Record<string, boolean>>): Promise<FeaturePresetPreview>;
  previewFeaturePresetRestore(receiptToken: string): Promise<FeaturePresetPreview>;
  applyFeaturePresetFromUserGesture(preview: FeaturePresetPreview,
    options?: FeatureActivationGestureOptions): Promise<FeaturePresetCommit>;
  applyFeatureToggleUpdates(
    updates: Readonly<Record<string, boolean>>,
    options?: FeatureActivationOptions,
  ): Promise<FeatureActivationResult>;
  applyFeatureToggleUpdatesFromUserGesture(
    updates: Readonly<Record<string, boolean>>,
    currentToggles: FeatureActivationState,
    options?: FeatureActivationGestureOptions,
  ): Promise<FeatureActivationResult>;
  replaceFeatureState(
    state: FeatureActivationStateReplacement,
    options?: FeatureActivationOptions,
  ): Promise<FeatureActivationResult>;
  setFeatureEnabled(
    featureId: string,
    enabled: boolean,
    options?: FeatureActivationOptions,
  ): Promise<FeatureActivationResult>;
  setFeatureEnabledFromUserGesture(
    featureId: string,
    enabled: boolean,
    currentToggles: FeatureActivationState,
    options?: FeatureActivationGestureOptions,
  ): Promise<FeatureActivationResult>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function copyToggleUpdates(updates: Readonly<Record<string, boolean>>): FeatureToggles {
  if (!isPlainObject(updates)) {
    throw new FeatureActivationServiceError(
      FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_TOGGLE_UPDATE,
      'Feature toggle updates must be a plain object.',
    );
  }

  const entries: Array<[string, boolean]> = [];
  for (const [featureId, enabled] of Object.entries(updates)) {
    if (typeof enabled !== 'boolean') {
      throw new FeatureActivationServiceError(
        FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_TOGGLE_UPDATE,
        `Feature toggle "${featureId}" must be a boolean.`,
        { featureId },
      );
    }
    entries.push([featureId, enabled]);
  }
  return Object.fromEntries(entries);
}

function copyActivationState(state: FeatureActivationState): FeatureToggles {
  if (!isPlainObject(state)) return {};
  return Object.fromEntries(
    Object.entries(state).filter((entry): entry is [string, boolean] =>
      typeof entry[1] === 'boolean',
    ),
  );
}
function copyFeatureSettings(settings: FeatureSettings): FeatureSettings {
  if (!isPlainObject(settings)) {
    throw new FeatureActivationServiceError(
      FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_FEATURE_SETTING,
      'Feature settings must be a plain object.',
    );
  }

  const featureEntries: Array<[string, Record<string, FeatureSettingValue>]> = [];
  for (const [featureId, featureSettings] of Object.entries(settings)) {
    if (!isPlainObject(featureSettings)) {
      throw new FeatureActivationServiceError(
        FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_FEATURE_SETTING,
        `Settings for feature "${featureId}" must be a plain object.`,
        { featureId },
      );
    }

    const settingEntries: Array<[string, FeatureSettingValue]> = [];
    for (const [settingKey, value] of Object.entries(featureSettings)) {
      if (!isSafeLegacyStorageKey(settingKey)) {
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_FEATURE_SETTING,
          `Setting key "${featureId}.${settingKey}" is invalid.`,
          { featureId, settingKey },
        );
      }
      if (
        typeof value !== 'string'
        && (typeof value !== 'number' || !Number.isFinite(value))
        && typeof value !== 'boolean'
      ) {
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_FEATURE_SETTING,
          `Setting "${featureId}.${settingKey}" must be a string, finite number, or boolean.`,
          { featureId, settingKey },
        );
      }
      settingEntries.push([settingKey, value]);
    }
    featureEntries.push([featureId, Object.fromEntries(settingEntries)]);
  }
  return Object.fromEntries(featureEntries);
}

function createResult(
  status: FeatureActivationResult['status'],
  currentToggles: FeatureToggles,
  plan: FeatureActivationPlan,
  authoritativeToggles: FeatureToggles = {},
): FeatureActivationResult {
  return Object.freeze({
    disableFeatureIds: plan.disableFeatureIds,
    enableFeatureIds: plan.enableFeatureIds,
    pendingConsentFeatureIds: plan.pendingConsentFeatureIds,
    status,
    toggles: Object.freeze(
      status === 'cancelled'
        ? { ...currentToggles }
        : { ...currentToggles, ...plan.nextState, ...authoritativeToggles },
    ),
  });
}

function getRequestedFeatureIds(updates: FeatureToggles, enabled: boolean): string[] {
  return Object.entries(updates)
    .filter((entry) => entry[1] === enabled)
    .map((entry) => entry[0]);
}

type PromiseOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly error: unknown; readonly ok: false };

function settlePromise<T>(promise: Promise<T>): Promise<PromiseOutcome<T>> {
  return promise.then(
    (value) => Object.freeze({ ok: true as const, value }),
    (error) => Object.freeze({ error, ok: false as const }),
  );
}

export function createFeatureActivationService(
  dependencies: FeatureActivationServiceDependencies = {},
): FeatureActivationService {
  const definitions = dependencies.definitions ?? featureRegistry;
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
  const policy = createFeatureActivationPolicy(definitions);
  const mutate = dependencies.mutate ?? runFeatureStorageMutation;
  const readToggles = dependencies.readToggles ?? getFeatureToggles;
  const permissionBroker = dependencies.permissionBroker ?? browserPermissionBroker;
  const permissionReservations = dependencies.permissionReservations
    ?? browserPermissionReservationCoordinator;
  const getRequestablePermissions = (
    permissions: readonly ManagedOptionalPermission[],
  ): readonly ManagedOptionalPermission[] =>
    permissionBroker.getRequestablePermissions?.(permissions) ?? permissions;

  const reconcileMissingOptionalPermissionOwners = async (
    currentToggles: FeatureToggles,
    requestedUpdates: FeatureToggles,
  ): Promise<FeatureToggles> => {
    const reconciledUpdates = { ...requestedUpdates };
    const browserSupport = await getBrowserSupport();

    // A browser can revoke optional grants independently of extension storage.
    // Fold those stale owners into the same activation mutation so the
    // background broker still validates one coherent, permission-safe state
    // instead of letting an unrelated launcher remain blocked indefinitely.
    for (const definition of definitions) {
      const permissions = definition.optionalPermissions ?? [];
      if (
        permissions.length === 0
        || !isFeatureSupported(definition.browserSupport, browserSupport)
        || currentToggles[definition.id] !== true
        || requestedUpdates[definition.id] === true
      ) {
        continue;
      }

      const granted = await permissionBroker.contains(permissions).catch(() => false);
      if (!granted) reconciledUpdates[definition.id] = false;
    }

    return reconciledUpdates;
  };
  const knownFeatureIds = new Set(policy.featureIds);
  const legacyFeatureIds = new Set(
    FEATURE_TOGGLE_OWNER_MIGRATIONS.flatMap((migration) => migration.legacyIds),
  );
  let operationQueue: Promise<void> = Promise.resolve();

  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = operationQueue.then(operation, operation);
    operationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  const readAuthoritativeCleanupToggles = async (): Promise<FeatureToggles> => {
    const value: unknown = await readToggles();
    if (!isPlainObject(value)) {
      throw new Error('Authoritative feature toggles are unavailable for permission cleanup.');
    }
    for (const definition of definitions) {
      const enabled = value[definition.id];
      if (enabled !== undefined && typeof enabled !== 'boolean') {
        throw new Error(
          `Authoritative toggle "${definition.id}" is invalid for permission cleanup.`,
        );
      }
    }
    return value as FeatureToggles;
  };

  const isPermissionRequiredByEnabledOwner = (
    permission: ManagedOptionalPermission,
    toggles: FeatureToggles,
  ): boolean => definitions.some((definition) =>
    toggles[definition.id] === true
    && (definition.optionalPermissions ?? []).includes(permission),
  );

  const readStrictPresetCleanupToggles = async (): Promise<FeatureToggles> => {
    const { browser } = await import('wxt/browser');
    const stored = await browser.storage.local.get('featureToggles');
    const value = Object.prototype.hasOwnProperty.call(stored, 'featureToggles') ? stored.featureToggles : {};
    if (!isPlainObject(value) || Object.entries(value).some(([id, enabled]) => !isSafeLegacyStorageKey(id) || typeof enabled !== 'boolean')) {
      throw new Error('Preset permission owners are unknown.');
    }
    return Object.fromEntries(definitions.map(definition => [definition.id,
      isFeatureEnabled({ id: definition.id, defaultEnabled: definition.defaultEnabled ?? false }, value as FeatureToggles)]));
  };

  const cleanupGrantedPermissionsAfterFailure = async (
    permissions: readonly ManagedOptionalPermission[],
    strictPreset = false,
  ): Promise<void> => {
    const uniquePermissions = [
      ...new Set(getRequestablePermissions(permissions)),
    ];
    for (const permission of uniquePermissions) {
      const ownerBecameActive = Symbol('optional-permission-owner-active');
      try {
        await permissionReservations.removeUnreserved(
          [permission],
          async (unreservedPermissions) => {
            // The removal intent is already published here. A concurrent
            // activation must hold a reservation until this callback finishes,
            // while an owner that committed just before it is preserved by the
            // authoritative toggle read.
            const toggles = strictPreset ? await readStrictPresetCleanupToggles() : await readAuthoritativeCleanupToggles();
            if (isPermissionRequiredByEnabledOwner(permission, toggles)) {
              throw ownerBecameActive;
            }

            const removed = await permissionBroker.remove(unreservedPermissions);
            if (removed) return true;

            // External revocation can win the race after the grant receipt.
            // Treat only an already-absent capability as safely reconciled.
            const stillGranted = await Promise.all(
              unreservedPermissions.map((candidate) =>
                permissionBroker.contains([candidate]),
              ),
            );
            return stillGranted.every((granted) => !granted);
          },
        );
      } catch (error) {
        if (error !== ownerBecameActive) throw error;
      }
    }
  };

  const runWithPermissionReservation = async <T>(
    reservation: BrowserPermissionReservation,
    browserPermissionReceipt: BrowserPermissionReceipt | undefined,
    operation: () => Promise<T>,
    strictPreset = false,
  ): Promise<T> => {
    let operationFailed = false;
    let operationResult: T | undefined;
    try {
      operationResult = await operation();
      return operationResult;
    } catch (error) {
      operationFailed = true;
      throw error;
    } finally {
      let releaseError: unknown;
      try {
        await reservation.release();
      } catch (error) {
        releaseError = error;
      }

      if (operationFailed && browserPermissionReceipt?.status === 'granted') {
        await cleanupGrantedPermissionsAfterFailure(
          browserPermissionReceipt.permissions,
          strictPreset,
        ).catch(() => undefined);
      } else if (releaseError !== undefined) {
        if (strictPreset && operationFailed) {
          // Preserve the actual operation failure; cleanup cannot replace it.
        } else if (strictPreset && ((isFeaturePresetResult(operationResult) && operationResult.kind === 'commit')
          || (isPreferencesImportResult(operationResult) && operationResult.kind === 'import-commit'))) {
          // Keep acknowledged/uncertain outcomes intact; expose no native exception details.
          return { ...operationResult, cleanupWarning: 'reservation-release-failed' } as T;
        } else {
          throw releaseError;
        }
      }
    }
  };

  const getPendingFeatures = (
    plan: FeatureActivationPlan,
  ): readonly FeatureActivationConsentFeature[] =>
    plan.pendingConsentFeatureIds.map((featureId) => {
      const definition = definitionsById.get(featureId);
      if (!definition) {
        throw new Error(`Activation policy returned unknown feature "${featureId}".`);
      }
      return definition;
    });

  const assertPreflightRiskCoverage = (
    plan: FeatureActivationPlan,
    receipt: FeatureActivationPreflightReceipt,
  ): void => {
    const approvedRiskFeatureIds = new Set(receipt.approvedRiskFeatureIds);
    const missingRiskFeatureIds = plan.pendingConsentFeatureIds.filter(
      (featureId) => !approvedRiskFeatureIds.has(featureId),
    );
    if (missingRiskFeatureIds.length === 0) return;

    throw new FeatureActivationServiceError(
      FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_PREFLIGHT_STALE,
      `Activation changed after consent; retry is required for: ${missingRiskFeatureIds.join(', ')}.`,
      { featureId: missingRiskFeatureIds[0] },
    );
  };

  const requestConsent = async (
    plan: FeatureActivationPlan,
    options: FeatureActivationOptions,
  ): Promise<boolean> => {
    if (plan.pendingConsentFeatureIds.length === 0) return true;
    if (options.preflightReceipt) {
      assertPreflightRiskCoverage(plan, options.preflightReceipt);
      return true;
    }
    if (!options.confirmActivation) {
      throw new FeatureActivationServiceError(
        FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_CONSENT_REQUIRED,
        'Explicit activation consent is required for one or more privileged features.',
      );
    }

    const pendingFeatures = getPendingFeatures(plan);
    return await options.confirmActivation(
      buildRiskActivationConsentMessage(pendingFeatures),
      pendingFeatures,
    ) === true;
  };

  const assertOptionalPermissions = async (
    plan: FeatureActivationPlan,
    options: FeatureActivationOptions,
  ): Promise<void> => {
    const preflightReceipt = options.preflightReceipt;
    if (preflightReceipt) {
      const requestedPermissions = new Set(
        preflightReceipt.browserPermissionReceipt.permissions,
      );
      const missingPreflightPermissions = plan.enableOptionalPermissions.filter(
        (permission) => !requestedPermissions.has(permission),
      );
      if (missingPreflightPermissions.length > 0) {
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_PREFLIGHT_STALE,
          `Activation changed after the browser permission decision; retry is required for: ${missingPreflightPermissions.join(', ')}.`,
          { optionalPermissions: missingPreflightPermissions },
        );
      }
      if (
        plan.enableOptionalPermissions.length > 0
        && preflightReceipt.browserPermissionReceipt.status !== 'granted'
        && preflightReceipt.browserPermissionReceipt.status !== 'not-required'
      ) {
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUIRED,
          `Optional browser permission was not granted: ${plan.enableOptionalPermissions.join(', ')}.`,
          { optionalPermissions: plan.enableOptionalPermissions },
        );
      }
    }

    const browserSupport = await getBrowserSupport();
    // Unsupported saved intent is not a missing supported capability. Keep the
    // preference; runtime orchestration separately refuses unsupported code.
    const supportedPermissions = [...new Set(plan.enabledFeatureIds.flatMap((id) => {
      const definition = definitionsById.get(id)!;
      return isFeatureSupported(definition.browserSupport, browserSupport)
        ? definition.optionalPermissions ?? [] : [];
    }))];
    const permissionsAvailable = await permissionBroker
      .contains(supportedPermissions)
      .catch(() => false);
    if (permissionsAvailable) return;

    throw new FeatureActivationServiceError(
      FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUIRED,
      `Optional browser permission is required: ${supportedPermissions.join(', ')}.`,
      { optionalPermissions: supportedPermissions },
    );
  };

  interface GesturePreflightResult {
    plan: FeatureActivationPlan;
    receipt?: FeatureActivationPreflightReceipt;
    reservation?: BrowserPermissionReservation;
  }
  const preflightFromUserGesture = (
    currentToggles: FeatureActivationState,
    request: FeatureActivationRequest,
    options: FeatureActivationGestureOptions,
    presetPlan?: FeatureActivationPlan,
  ): Promise<GesturePreflightResult> => {
    const plan = presetPlan ?? policy.plan(currentToggles, request);
    const pendingFeatures = getPendingFeatures(plan);
    let approvedRiskFeatureIds: readonly string[] = [];

    if (pendingFeatures.length > 0) {
      if (!options.confirmActivation) {
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_CONSENT_REQUIRED,
          'Explicit activation consent is required for one or more privileged features.',
        );
      }
      const accepted = options.confirmActivation(
        buildRiskActivationConsentMessage(pendingFeatures),
        pendingFeatures,
      );
      if (accepted !== true) {
        return Promise.resolve({ plan });
      }
      approvedRiskFeatureIds = Object.freeze([...plan.pendingConsentFeatureIds]);
    }

    // Start the cross-context hold before the user-gesture-bound request. Its
    // ready promise also drains any removal that was already in flight.
    const reservation = permissionReservations.reserve(
      getRequestablePermissions(plan.enableOptionalPermissions),
    );
    let permissionRequest: Promise<BrowserPermissionReceipt>;
    try {
      // This call must remain synchronous with the originating extension-page
      // click. The broker invokes permissions.request() before returning.
      permissionRequest = permissionBroker.requestFromUserGesture(
        plan.enableOptionalPermissions,
      );
    } catch (error) {
      permissionRequest = Promise.reject(error);
    }

    return Promise.all([
      settlePromise(reservation.ready),
      settlePromise(permissionRequest),
    ]).then(async ([reservationOutcome, permissionOutcome]) => {
      if (!reservationOutcome.ok || !permissionOutcome.ok) {
        await reservation.release().catch(() => undefined);
        if (
          permissionOutcome.ok
          && permissionOutcome.value.status === 'granted'
        ) {
          await cleanupGrantedPermissionsAfterFailure(
            permissionOutcome.value.permissions,
            Boolean(presetPlan),
          ).catch(() => undefined);
        }
        let error: unknown;
        if (!reservationOutcome.ok) {
          error = reservationOutcome.error;
        } else if (!permissionOutcome.ok) {
          error = permissionOutcome.error;
        }
        throw new FeatureActivationServiceError(
          FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUEST_FAILED,
          error instanceof Error
            ? `Optional browser permission request failed: ${error.message}`
            : 'Optional browser permission request failed.',
          { optionalPermissions: plan.enableOptionalPermissions },
        );
      }

      const browserPermissionReceipt = permissionOutcome.value;
      if (browserPermissionReceipt.status === 'denied') {
        await reservation.release();
        return { plan };
      }
      return {
        plan,
        receipt: Object.freeze({
          approvedRiskFeatureIds,
          browserPermissionReceipt,
        }),
        reservation,
      };
    });
  };
  const applyFeatureToggleUpdates = (
    rawUpdates: Readonly<Record<string, boolean>>,
    options: FeatureActivationOptions = {},
  ): Promise<FeatureActivationResult> => {
    // A gesture already owns a published reservation and possibly a grant.
    // Cover queued reads, graph/consent revalidation and early returns too.
    const operation = () => enqueue(async () => {
      const requestedUpdates = copyToggleUpdates(rawUpdates);
      const currentToggles = await readToggles();
      const updates = await reconcileMissingOptionalPermissionOwners(
        currentToggles,
        requestedUpdates,
      );
      const plan = policy.plan(currentToggles, {
        disableFeatureIds: getRequestedFeatureIds(updates, false),
        enableFeatureIds: getRequestedFeatureIds(updates, true),
        mode: 'merge',
      });

      if (Object.keys(requestedUpdates).length === 0) {
        return createResult('unchanged', currentToggles, plan);
      }
      if (!await requestConsent(plan, options)) {
        return createResult('cancelled', currentToggles, plan);
      }
      const reservation = options.permissionReservation
        ?? permissionReservations.reserve(
          getRequestablePermissions(plan.enableOptionalPermissions),
        );
      const commit = async () => {
        await reservation.ready;
        await assertOptionalPermissions(plan, options);

        options.beforeCommit?.();
        await mutate({
          approvedRiskFeatureIds: [...plan.pendingConsentFeatureIds],
          type: 'feature.activation-merge',
          updates,
        });
        const authoritativeToggles = await readToggles().catch(() => ({}));
        return createResult('applied', currentToggles, plan, authoritativeToggles);
      };
      return options.permissionReservation
        ? commit()
        : runWithPermissionReservation(
          reservation,
          options.preflightReceipt?.browserPermissionReceipt,
          commit,
        );
    });
    return options.permissionReservation
      ? runWithPermissionReservation(
        options.permissionReservation,
        options.preflightReceipt?.browserPermissionReceipt,
        operation,
      )
      : operation();
  };

  const applyFeatureToggleUpdatesFromUserGesture = (
    rawUpdates: Readonly<Record<string, boolean>>,
    currentState: FeatureActivationState,
    options: FeatureActivationGestureOptions = {},
  ): Promise<FeatureActivationResult> => {
    let updates: FeatureToggles;
    let currentToggles: FeatureToggles;
    let preflight: Promise<GesturePreflightResult>;

    try {
      updates = copyToggleUpdates(rawUpdates);
      currentToggles = copyActivationState(currentState);
      preflight = preflightFromUserGesture(currentToggles, {
        disableFeatureIds: getRequestedFeatureIds(updates, false),
        enableFeatureIds: getRequestedFeatureIds(updates, true),
        mode: 'merge',
      }, options);
    } catch (error) {
      return Promise.reject(error);
    }

    return preflight.then(({ plan, receipt, reservation }) => {
      if (!receipt || !reservation) return createResult('cancelled', currentToggles, plan);
      return applyFeatureToggleUpdates(updates, {
        beforeCommit: options.beforeCommit,
        permissionReservation: reservation,
        preflightReceipt: receipt,
      });
    });
  };
  const replaceFeatureState = (
    rawState: FeatureActivationStateReplacement,
    options: FeatureActivationOptions = {},
  ): Promise<FeatureActivationResult> => enqueue(async () => {
    const importedToggles = copyToggleUpdates(rawState.featureToggles);
    const importedSettings = copyFeatureSettings(rawState.featureSettings);

    for (const featureId of [
      ...Object.keys(importedToggles),
      ...Object.keys(importedSettings),
    ]) {
      if (knownFeatureIds.has(featureId) || legacyFeatureIds.has(featureId)) continue;
      throw new FeatureActivationServiceError(
        FEATURE_ACTIVATION_SERVICE_ERROR_CODES.UNKNOWN_IMPORTED_FEATURE,
        `Settings import references unknown feature "${featureId}".`,
        { featureId },
      );
    }

    const migrated = migrateFeatureStorageState(importedToggles, importedSettings);
    const featureToggles = Object.fromEntries(
      policy.featureIds
        .filter((featureId) => Object.prototype.hasOwnProperty.call(migrated.toggles, featureId))
        .map((featureId) => [featureId, migrated.toggles[featureId] === true]),
    );
    const featureSettings = Object.fromEntries(
      Object.entries(migrated.settings)
        .filter(([featureId]) => knownFeatureIds.has(featureId))
        .map(([featureId, settings]) => [featureId, { ...settings }]),
    );
    const currentToggles = await readToggles();
    const plan = policy.plan(currentToggles, {
      disableFeatureIds: getRequestedFeatureIds(featureToggles, false),
      enableFeatureIds: getRequestedFeatureIds(featureToggles, true),
      mode: 'replace',
    });

    if (!await requestConsent(plan, options)) {
      return createResult('cancelled', currentToggles, plan);
    }
    const reservation = options.permissionReservation
      ?? permissionReservations.reserve(
        getRequestablePermissions(plan.enableOptionalPermissions),
      );
    return runWithPermissionReservation(
      reservation,
      options.preflightReceipt?.browserPermissionReceipt,
      async () => {
        await reservation.ready;
        await assertOptionalPermissions(plan, options);

        options.beforeCommit?.();
        await mutate({
          approvedRiskFeatureIds: [...plan.pendingConsentFeatureIds],
          featureSettings,
          featureToggles,
          type: 'feature.activation-state-replace',
        });
        const authoritativeToggles = await readToggles().catch(() => ({}));
        return createResult('applied', currentToggles, plan, authoritativeToggles);
      },
    );
  });

  const previewFeaturePreset = async (updates: Readonly<Record<string, boolean>>): Promise<FeaturePresetPreview> => {
    const result = await runFeaturePresetTransaction({ type: 'feature.preset-preview', updates: copyToggleUpdates(updates) });
    if (result.kind !== 'preview') throw new Error('Invalid preset preview.');
    return result;
  };
  const previewFeaturePresetRestore = async (receiptToken: string): Promise<FeaturePresetPreview> => {
    const result = await runFeaturePresetTransaction({ type: 'feature.preset-restore-preview', receiptToken });
    if (result.kind !== 'preview') throw new Error('Invalid preset restoration preview.');
    return result;
  };
  const applyFeaturePresetFromUserGesture = (preview: FeaturePresetPreview,
    options: FeatureActivationGestureOptions = {}): Promise<FeaturePresetCommit> => {
    if (!isFeaturePresetResult(preview) || preview.kind !== 'preview') return Promise.reject(new Error('Invalid preset preview.'));
    const captured = structuredClone(preview);
    if (captured.expiresAt <= Date.now()) return Promise.reject(new Error('Preset preview expired; refresh before applying.'));
    const plan: FeatureActivationPlan = { mode: 'merge', nextState: {},
      enableFeatureIds: captured.enableFeatureIds, disableFeatureIds: captured.disableFeatureIds,
      enabledFeatureIds: [], pendingConsentFeatureIds: captured.pendingConsentFeatureIds,
      enableOptionalPermissions: captured.enableOptionalPermissions, enabledOptionalPermissions: captured.enableOptionalPermissions };
    let preflight: Promise<GesturePreflightResult>;
    try { preflight = preflightFromUserGesture({}, { mode: 'merge' }, options, plan); }
    catch (error) { return Promise.reject(error); }
    return preflight.then(async ({ receipt, reservation }) => {
      if (!receipt || !reservation) return { kind: 'commit', status: 'cancelled', verification: 'unknown', acknowledged: false };
      return runWithPermissionReservation(reservation, receipt.browserPermissionReceipt, async () => {
        options.beforeCommit?.();
        try {
          const result = await runFeaturePresetTransaction({ type: 'feature.preset-apply', previewToken: captured.token,
            approvedRiskFeatureIds: receipt.approvedRiskFeatureIds });
          if (result.kind !== 'commit') throw new FeaturePresetTransportError('Preset outcome unconfirmed.');
          return result;
        } catch (error) {
          if (error instanceof FeaturePresetTransportError) return { kind: 'commit', status: 'uncertain', verification: 'unknown', acknowledged: false } as FeaturePresetCommit;
          throw error;
        }
      }, true);
    });
  };

  const previewPreferencesImport = async (config: RaccoDeckExportConfig): Promise<PreferencesImportPreview> => {
    const result = await runPreferencesImportTransaction({ type: 'feature.preferences-import-preview', config });
    if (result.kind !== 'import-preview') throw new Error('Invalid import review.');
    return result;
  };
  const previewPreferencesImportRestore = async (receiptToken: string): Promise<PreferencesImportPreview> => {
    const result = await runPreferencesImportTransaction({ type: 'feature.preferences-import-restore-preview', receiptToken });
    if (result.kind !== 'import-preview') throw new Error('Invalid restoration review.');
    return result;
  };
  const applyPreferencesImportFromUserGesture = (preview: PreferencesImportPreview,
    options: FeatureActivationGestureOptions = {}): Promise<PreferencesImportCommit> => {
    if (!isPreferencesImportResult(preview) || preview.kind !== 'import-preview') return Promise.reject(new Error('Invalid import review.'));
    const captured = structuredClone(preview);
    if (captured.expiresAt <= Date.now()) return Promise.reject(new Error('Import review expired.'));
    const plan: FeatureActivationPlan = { mode: 'merge', nextState: {},
      enableFeatureIds: captured.enableFeatureIds, disableFeatureIds: captured.disableFeatureIds,
      enabledFeatureIds: [], pendingConsentFeatureIds: captured.pendingConsentFeatureIds,
      enableOptionalPermissions: captured.enableOptionalPermissions, enabledOptionalPermissions: captured.enableOptionalPermissions };
    let preflight: Promise<GesturePreflightResult>;
    try { preflight = preflightFromUserGesture({}, { mode: 'merge' }, options, plan); }
    catch (error) { return Promise.reject(error); }
    return preflight.then(async ({ receipt, reservation }) => {
      if (!receipt || !reservation) return { kind: 'import-commit', status: 'cancelled', acknowledged: false };
      return runWithPermissionReservation(reservation, receipt.browserPermissionReceipt, async () => {
        options.beforeCommit?.();
        try {
          const result = await runPreferencesImportTransaction({ type: 'feature.preferences-import-apply',
            previewToken: captured.token, approvedRiskFeatureIds: receipt.approvedRiskFeatureIds });
          if (result.kind !== 'import-commit') throw new PreferencesImportTransportError('Import outcome unconfirmed.');
          return result;
        } catch (error) {
          if (error instanceof PreferencesImportTransportError) return { kind: 'import-commit', status: 'uncertain', acknowledged: false } as PreferencesImportCommit;
          throw error;
        }
      }, true);
    });
  };

  return Object.freeze({
    previewPreferencesImport, previewPreferencesImportRestore, applyPreferencesImportFromUserGesture,
    previewFeaturePreset, previewFeaturePresetRestore, applyFeaturePresetFromUserGesture,
    applyFeatureToggleUpdates,
    applyFeatureToggleUpdatesFromUserGesture,
    replaceFeatureState,
    setFeatureEnabled(
      featureId: string,
      enabled: boolean,
      options: FeatureActivationOptions = {},
    ): Promise<FeatureActivationResult> {
      return applyFeatureToggleUpdates({ [featureId]: enabled }, options);
    },
    setFeatureEnabledFromUserGesture(
      featureId: string,
      enabled: boolean,
      currentToggles: FeatureActivationState,
      options: FeatureActivationGestureOptions = {},
    ): Promise<FeatureActivationResult> {
      return applyFeatureToggleUpdatesFromUserGesture(
        { [featureId]: enabled },
        currentToggles,
        options,
      );
    },
  });
}

const defaultFeatureActivationService = createFeatureActivationService();

export const applyFeatureToggleUpdates =
  defaultFeatureActivationService.applyFeatureToggleUpdates;
export const applyFeatureToggleUpdatesFromUserGesture =
  defaultFeatureActivationService.applyFeatureToggleUpdatesFromUserGesture;
export const replaceFeatureStateWithActivationPolicy =
  defaultFeatureActivationService.replaceFeatureState;
export const setFeatureEnabled =
  defaultFeatureActivationService.setFeatureEnabled;
export const setFeatureEnabledFromUserGesture =
  defaultFeatureActivationService.setFeatureEnabledFromUserGesture;

export const previewFeaturePreset = defaultFeatureActivationService.previewFeaturePreset;
export const previewFeaturePresetRestore = defaultFeatureActivationService.previewFeaturePresetRestore;
export const applyFeaturePresetFromUserGesture = defaultFeatureActivationService.applyFeaturePresetFromUserGesture;
export const previewPreferencesImport = defaultFeatureActivationService.previewPreferencesImport;
export const previewPreferencesImportRestore = defaultFeatureActivationService.previewPreferencesImportRestore;
export const applyPreferencesImportFromUserGesture = defaultFeatureActivationService.applyPreferencesImportFromUserGesture;
