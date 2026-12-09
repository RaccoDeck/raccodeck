import { getBrowserSupport, isFeatureSupported } from './browser/capabilities';
import { backgroundFeatureRegistry } from './background-feature-registry';
import { loadFeatureEntry } from './feature-loader';
import { LifecycleScope } from './lifecycle-scope';
import type { ManagedOptionalPermission } from './feature-contract';
import { containsBrowserPermissions } from './permissions/browser-permission-broker';
import {
  disableFeaturesMissingBrowserPermissions,
  removeUnusedBrowserPermissions,
} from './permissions/background-permission-reconciler';
import {
  getFeatureSettings,
  getFeatureToggles,
  getResolvedFeatureSettings,
  isFeatureEnabled,
} from './storage/feature-toggles';
import { safeExecute } from './utils/async';

const activeBackgroundFeatures = new Map<string, LifecycleScope>();
let backgroundOperationQueue: Promise<unknown> = Promise.resolve();

function enqueueBackgroundOperation(operation: () => Promise<void>): Promise<void> {
  const result = backgroundOperationQueue.then(operation, operation);
  backgroundOperationQueue = result.catch(() => undefined);
  return result;
}

async function reconcileBackgroundFeatures(
  revokedPermissions: readonly ManagedOptionalPermission[] = [],
): Promise<void> {
  const browserSupport = await getBrowserSupport();
  let toggles = await getFeatureToggles();
  toggles = await disableFeaturesMissingBrowserPermissions(toggles, browserSupport, {
    knownRevokedPermissions: revokedPermissions,
  });
  const settings = await getFeatureSettings();

  for (const feature of backgroundFeatureRegistry) {
    const shouldRun =
      isFeatureEnabled(feature, toggles) &&
      isFeatureSupported(feature.browserSupport, browserSupport);
    let activeScope = activeBackgroundFeatures.get(feature.id);

    if (activeScope && (!shouldRun || activeScope.disposed)) {
      const featureRevokedPermissions = new Set(
        revokedPermissions.filter((permission) =>
          feature.optionalPermissions?.includes(permission)),
      );
      if (!shouldRun) {
        for (const permission of feature.optionalPermissions ?? []) {
          if (
            !featureRevokedPermissions.has(permission)
            && !(await containsBrowserPermissions([permission]))
          ) {
            featureRevokedPermissions.add(permission);
          }
        }
      }
      await activeScope.dispose();
      const entry = await loadFeatureEntry(feature);
      await entry.onDisable?.({
        url: '',
        manifest: feature,
        revokedPermissions: [...featureRevokedPermissions],
        scope: activeScope,
        settings: getResolvedFeatureSettings(feature, settings),
      });
      activeBackgroundFeatures.delete(feature.id);
      activeScope = undefined;
      if (!shouldRun) continue;
    }
    if (!shouldRun) continue;

    if (!activeScope) {
      const entry = await loadFeatureEntry(feature);
      const scope = new LifecycleScope();
      const enableContext = {
        url: '',
        manifest: feature,
        scope,
        settings: getResolvedFeatureSettings(feature, settings),
      };
      const activated = await safeExecute(
        async () => {
          await entry.onEnable?.({
            url: '',
            manifest: feature,
            scope,
            settings: getResolvedFeatureSettings(feature, settings),
          });
          return true;
        },
        false,
      );
      if (activated) {
        activeBackgroundFeatures.set(feature.id, scope);
      } else {
        await scope.dispose();
        await safeExecute(async () => entry.onDisable?.(enableContext), undefined);
      }
    }
  }

  await removeUnusedBrowserPermissions(toggles, browserSupport, {
    knownRevokedPermissions: revokedPermissions,
  });
}

export function handleBackgroundStart(): Promise<void> {
  return enqueueBackgroundOperation(reconcileBackgroundFeatures);
}

export function handleBackgroundTogglesChanged(): Promise<void> {
  return enqueueBackgroundOperation(reconcileBackgroundFeatures);
}

export function handleBackgroundPermissionsRemoved(
  revokedPermissions: readonly ManagedOptionalPermission[],
): Promise<void> {
  return enqueueBackgroundOperation(() => reconcileBackgroundFeatures(revokedPermissions));
}
