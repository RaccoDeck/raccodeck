import type { BrowserSupport, ManagedOptionalPermission, RegisteredFeatureDefinition } from '../feature-contract';
import { featureRuntimeManifests } from '../feature-runtime-metadata';
import { isFeatureSupported } from '../browser/capabilities';
import type { FeatureToggles } from '../storage/feature-toggles';
import { disableFeatureTogglesInBackground } from '../storage/feature-storage-background';
import {
  containsBrowserPermissions,
  getRequestableBrowserPermissions,
  removeBrowserPermissions,
} from './browser-permission-broker';
import {
  browserPermissionReservationCoordinator,
  type BrowserPermissionReservationCoordinator,
} from './browser-permission-reservations';

export type PermissionFeatureDefinition = Pick<
  RegisteredFeatureDefinition,
  'browserSupport' | 'id' | 'optionalPermissions'
>;

export interface BackgroundPermissionReconcilerDependencies {
  containsPermissions?: (permissions: readonly ManagedOptionalPermission[]) => Promise<boolean>;
  definitions?: readonly PermissionFeatureDefinition[];
  disableFeatures?: (updates: Readonly<Record<string, boolean>>) => Promise<{ toggles: FeatureToggles }>;
  getRequestablePermissions?: (
    permissions: readonly ManagedOptionalPermission[],
  ) => readonly ManagedOptionalPermission[];
  knownRevokedPermissions?: readonly ManagedOptionalPermission[];
  permissionReservations?: BrowserPermissionReservationCoordinator;
  removePermissions?: (permissions: readonly ManagedOptionalPermission[]) => Promise<boolean>;
}

function optionalPermissionsOf(
  feature: Pick<RegisteredFeatureDefinition, 'optionalPermissions'>,
): readonly ManagedOptionalPermission[] {
  return feature.optionalPermissions ?? [];
}

function uniquePermissions(
  permissions: Iterable<ManagedOptionalPermission>,
): ManagedOptionalPermission[] {
  return [...new Set(permissions)];
}

export async function disableFeaturesMissingBrowserPermissions(
  toggles: FeatureToggles,
  browserSupport: BrowserSupport,
  dependencies: BackgroundPermissionReconcilerDependencies = {},
): Promise<FeatureToggles> {
  const definitions = dependencies.definitions ?? featureRuntimeManifests;
  const containsPermissions = dependencies.containsPermissions ?? containsBrowserPermissions;
  const updates: Record<string, boolean> = {};
  const knownRevokedPermissions = new Set(dependencies.knownRevokedPermissions ?? []);

  for (const feature of definitions) {
    const permissions = optionalPermissionsOf(feature);
    if (toggles[feature.id] !== true || permissions.length === 0) continue;

    if (!isFeatureSupported(feature.browserSupport, browserSupport)) {
      // Browser availability determines effective execution, not saved intent.
      // A grant cannot be revoked for an owner unsupported in this runtime.
      continue;
    }

    if (permissions.some((permission) => knownRevokedPermissions.has(permission))) {
      updates[feature.id] = false;
      continue;
    }

    let granted = false;
    try {
      granted = await containsPermissions(permissions);
    } catch {
      granted = false;
    }
    if (!granted) updates[feature.id] = false;
  }

  if (Object.keys(updates).length === 0) return { ...toggles };

  const disableFeatures = dependencies.disableFeatures ?? disableFeatureTogglesInBackground;
  const result = await disableFeatures(updates);
  return { ...result.toggles };
}

export async function removeUnusedBrowserPermissions(
  toggles: FeatureToggles,
  browserSupport: BrowserSupport,
  dependencies: BackgroundPermissionReconcilerDependencies = {},
): Promise<readonly ManagedOptionalPermission[]> {
  const definitions = dependencies.definitions ?? featureRuntimeManifests;
  const managedCandidates = uniquePermissions(
    definitions
      .filter((feature) => isFeatureSupported(feature.browserSupport, browserSupport))
      .flatMap((feature) => optionalPermissionsOf(feature)),
  );
  const getRequestablePermissions = dependencies.getRequestablePermissions
    ?? getRequestableBrowserPermissions;
  const knownRevokedPermissions = new Set(dependencies.knownRevokedPermissions ?? []);
  const allManaged = uniquePermissions(getRequestablePermissions(managedCandidates))
    .filter((permission) => !knownRevokedPermissions.has(permission));
  const inUse = new Set<ManagedOptionalPermission>();

  for (const feature of definitions) {
    if (
      toggles[feature.id] !== true
      || !isFeatureSupported(feature.browserSupport, browserSupport)
    ) {
      continue;
    }
    for (const permission of optionalPermissionsOf(feature)) inUse.add(permission);
  }

  const unused = allManaged.filter((permission) => !inUse.has(permission));
  if (unused.length === 0) return Object.freeze([]);

  const containsPermissions = dependencies.containsPermissions ?? containsBrowserPermissions;
  const grantedUnused: ManagedOptionalPermission[] = [];
  for (const permission of unused) {
    if (await containsPermissions([permission])) grantedUnused.push(permission);
  }
  if (grantedUnused.length === 0) return Object.freeze([]);

  const removePermissions = dependencies.removePermissions ?? removeBrowserPermissions;
  const permissionReservations = dependencies.permissionReservations
    ?? browserPermissionReservationCoordinator;
  return permissionReservations.removeUnreserved(grantedUnused, async (permissions) => {
    const removed = await removePermissions(permissions);
    if (removed) return true;

    // A user or browser policy can revoke the grant between contains() and
    // remove(). Treat that already-safe state as reconciled, but keep a real
    // failed removal actionable while any requested permission remains.
    const stillGranted = await Promise.all(
      permissions.map((permission) => containsPermissions([permission])),
    );
    return stillGranted.every((granted) => !granted);
  });
}
