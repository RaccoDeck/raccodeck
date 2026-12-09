import { browser } from 'wxt/browser';
import type { ManagedOptionalPermission } from '../feature-contract';

export type BrowserPermissionReceiptStatus = 'denied' | 'granted' | 'not-required';

export interface BrowserPermissionReceipt {
  readonly permissions: readonly ManagedOptionalPermission[];
  readonly status: BrowserPermissionReceiptStatus;
}

export interface ManagedBrowserPermissionRequest {
  permissions: ManagedOptionalPermission[];
}

export interface ManagedBrowserPermissionsApi {
  contains?: (
    request: ManagedBrowserPermissionRequest,
  ) => boolean | Promise<boolean>;
  remove?: (
    request: ManagedBrowserPermissionRequest,
  ) => boolean | Promise<boolean>;
  request?: (
    request: ManagedBrowserPermissionRequest,
  ) => boolean | Promise<boolean>;
}

export interface BrowserPermissionBroker {
  contains(permissions: readonly ManagedOptionalPermission[]): Promise<boolean>;
  getRequestablePermissions?(
    permissions: readonly ManagedOptionalPermission[],
  ): readonly ManagedOptionalPermission[];
  remove(permissions: readonly ManagedOptionalPermission[]): Promise<boolean>;
  /**
   * This method deliberately is not async. The underlying request is invoked
   * before the method returns so callers can preserve the browser user gesture.
   */
  requestFromUserGesture(
    permissions: readonly ManagedOptionalPermission[],
  ): Promise<BrowserPermissionReceipt>;
}

export interface BrowserPermissionBrokerOptions {
  readonly getInstallTimePermissions?: () => readonly ManagedOptionalPermission[];
}

function normalizePermissions(
  permissions: readonly ManagedOptionalPermission[],
): readonly ManagedOptionalPermission[] {
  return Object.freeze([...new Set(permissions)]);
}

function createReceipt(
  permissions: readonly ManagedOptionalPermission[],
  status: BrowserPermissionReceiptStatus,
): BrowserPermissionReceipt {
  return Object.freeze({
    permissions: Object.freeze([...permissions]),
    status,
  });
}

function getDefaultPermissionsApi(): ManagedBrowserPermissionsApi | undefined {
  return (browser as unknown as {
    permissions?: ManagedBrowserPermissionsApi;
  } | undefined)?.permissions;
}

const managedOptionalPermissions = new Set<ManagedOptionalPermission>([
  'contextMenus',
  'tabGroups',
]);

function getDefaultInstallTimePermissions(): readonly ManagedOptionalPermission[] {
  try {
    const manifestPermissions = (browser as unknown as {
      runtime?: { getManifest?: () => { permissions?: readonly string[] } };
    }).runtime?.getManifest?.().permissions ?? [];
    return manifestPermissions.filter(
      (permission): permission is ManagedOptionalPermission =>
        managedOptionalPermissions.has(permission as ManagedOptionalPermission),
    );
  } catch {
    return [];
  }
}

function excludeInstallTimePermissions(
  permissions: readonly ManagedOptionalPermission[],
  getInstallTimePermissions: () => readonly ManagedOptionalPermission[],
): readonly ManagedOptionalPermission[] {
  const installTimePermissions = new Set(getInstallTimePermissions());
  return permissions.filter((permission) => !installTimePermissions.has(permission));
}

export function getRequestableBrowserPermissions(
  permissions: readonly ManagedOptionalPermission[],
  options: BrowserPermissionBrokerOptions = {},
): readonly ManagedOptionalPermission[] {
  const normalized = normalizePermissions(permissions);
  return Object.freeze(excludeInstallTimePermissions(
    normalized,
    options.getInstallTimePermissions ?? getDefaultInstallTimePermissions,
  ));
}

export function createBrowserPermissionBroker(
  permissionsApi: ManagedBrowserPermissionsApi | undefined = getDefaultPermissionsApi(),
  options: BrowserPermissionBrokerOptions = {},
): BrowserPermissionBroker {
  const getInstallTimePermissions = options.getInstallTimePermissions
    ?? getDefaultInstallTimePermissions;
  return Object.freeze({
    getRequestablePermissions(
      permissions: readonly ManagedOptionalPermission[],
    ): readonly ManagedOptionalPermission[] {
      return getRequestableBrowserPermissions(
        permissions,
        { getInstallTimePermissions },
      );
    },

    async contains(permissions: readonly ManagedOptionalPermission[]): Promise<boolean> {
      const normalized = normalizePermissions(permissions);
      if (normalized.length === 0) return true;
      const requestable = getRequestableBrowserPermissions(
        normalized,
        { getInstallTimePermissions },
      );
      if (requestable.length === 0) return true;
      if (!permissionsApi?.contains) return false;

      try {
        return await permissionsApi.contains({ permissions: [...requestable] }) === true;
      } catch {
        return false;
      }
    },

    async remove(permissions: readonly ManagedOptionalPermission[]): Promise<boolean> {
      const normalized = normalizePermissions(permissions);
      if (normalized.length === 0) return true;
      const requestable = getRequestableBrowserPermissions(
        normalized,
        { getInstallTimePermissions },
      );
      if (requestable.length === 0) return true;
      if (!permissionsApi?.remove) return false;

      try {
        return await permissionsApi.remove({ permissions: [...requestable] }) === true;
      } catch {
        return false;
      }
    },

    requestFromUserGesture(
      permissions: readonly ManagedOptionalPermission[],
    ): Promise<BrowserPermissionReceipt> {
      const normalized = normalizePermissions(permissions);
      if (normalized.length === 0) {
        return Promise.resolve(createReceipt(normalized, 'not-required'));
      }
      const requestable = getRequestableBrowserPermissions(
        normalized,
        { getInstallTimePermissions },
      );
      if (requestable.length === 0) {
        return Promise.resolve(createReceipt(normalized, 'not-required'));
      }
      if (!permissionsApi?.request) {
        return Promise.reject(new Error('Optional browser permission requests are unavailable.'));
      }

      let decision: boolean | Promise<boolean>;
      try {
        // Keep this direct call before any Promise continuation or contains()
        // check. Chromium and Firefox require it in the user-action handler.
        decision = permissionsApi.request({ permissions: [...requestable] });
      } catch (error) {
        return Promise.reject(error);
      }

      return Promise.resolve(decision).then((granted) =>
        createReceipt(normalized, granted === true ? 'granted' : 'denied'),
      );
    },
  });
}

export const browserPermissionBroker = createBrowserPermissionBroker();

export function requestBrowserPermissionsFromUserGesture(
  permissions: readonly ManagedOptionalPermission[],
): Promise<BrowserPermissionReceipt> {
  return browserPermissionBroker.requestFromUserGesture(permissions);
}

export function containsBrowserPermissions(
  permissions: readonly ManagedOptionalPermission[],
): Promise<boolean> {
  return browserPermissionBroker.contains(permissions);
}

export function removeBrowserPermissions(
  permissions: readonly ManagedOptionalPermission[],
): Promise<boolean> {
  return browserPermissionBroker.remove(permissions);
}
