import { describe, expect, it, vi } from 'vitest';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import type { ManagedOptionalPermission } from '../src/core/feature-contract';
import {
  createFeatureActivationService,
  FEATURE_ACTIVATION_SERVICE_ERROR_CODES,
} from '../src/core/feature-activation-service';
import type { FeatureStorageMutation } from '../src/core/messaging/feature-storage-mutations';
import type { BrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import type {
  BrowserPermissionReservationCoordinator,
} from '../src/core/permissions/browser-permission-reservations';
import type { FeatureToggles } from '../src/core/storage/feature-toggles';

const definitions: readonly FeatureActivationDefinition[] = [
  {
    id: 'command-center',
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
  {
    id: 'record-editor',
    requiredFeatureIds: ['command-center'],
    riskLevel: 'write',
  },
  {
    id: 'inline-helper',
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
  {
    id: 'browser-menu',
    optionalPermissions: ['contextMenus'],
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
  {
    id: 'browser-menu-secondary',
    optionalPermissions: ['contextMenus'],
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
  {
    id: 'mixed-browser-capability',
    optionalPermissions: ['contextMenus', 'tabGroups'],
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
];

function grantedPermissionBroker(): BrowserPermissionBroker {
  return {
    contains: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    requestFromUserGesture: vi.fn((permissions) => Promise.resolve({
      permissions: [...permissions],
      status: permissions.length ? 'granted' as const : 'not-required' as const,
    })),
  };
}

function grantedPermissionReservations(): BrowserPermissionReservationCoordinator {
  return {
    reserve: vi.fn((permissions) => ({
      id: 'test-reservation',
      permissions: [...permissions],
      ready: Promise.resolve(),
      release: vi.fn(async () => undefined),
    })),
    removeUnreserved: vi.fn(async (permissions, remove) =>
      await remove(permissions) ? [...permissions] : []),
  };
}

function createHarness(
  initialToggles: FeatureToggles = {},
  permissionBroker: BrowserPermissionBroker = grantedPermissionBroker(),
  permissionReservations: BrowserPermissionReservationCoordinator =
    grantedPermissionReservations(),
  mutateBehavior?: (mutation: FeatureStorageMutation) => Promise<void>,
) {
  let toggles = { ...initialToggles };
  const mutations: FeatureStorageMutation[] = [];
  const mutate = vi.fn(async (mutation: FeatureStorageMutation) => {
    mutations.push(mutation);
    if (mutateBehavior) {
      await mutateBehavior(mutation);
      return;
    }
    if (mutation.type === 'feature.activation-merge') {
      toggles = { ...toggles, ...mutation.updates };
    } else if (mutation.type === 'feature.activation-state-replace') {
      toggles = { ...mutation.featureToggles };
    }
  });
  const readToggles = vi.fn(async () => ({ ...toggles }));
  const service = createFeatureActivationService({
    definitions,
    mutate,
    permissionBroker,
    permissionReservations,
    readToggles,
  });
  return { mutate, mutations, readToggles, service };
}

describe('feature activation service', () => {
  it('enables dependencies and requests one consent for the privileged union', async () => {
    const harness = createHarness();
    const confirmActivation = vi.fn(async (_message: string) => true);

    const result = await harness.service.applyFeatureToggleUpdates(
      { 'record-editor': true },
      { confirmActivation },
    );

    expect(result.status).toBe('applied');
    expect(result.enableFeatureIds).toEqual(['command-center', 'record-editor']);
    expect(result.toggles).toMatchObject({
      'command-center': true,
      'record-editor': true,
    });
    expect(confirmActivation).toHaveBeenCalledOnce();
    expect(confirmActivation.mock.calls[0]?.[0]).toContain('record-editor (write)');
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: ['record-editor'],
        type: 'feature.activation-merge',
        updates: { 'record-editor': true },
      },
    ]);
  });

  it('fails closed before mutation when privileged consent is unavailable', async () => {
    const harness = createHarness();

    await expect(harness.service.setFeatureEnabled('record-editor', true))
      .rejects.toMatchObject({
        code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_CONSENT_REQUIRED,
      });
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('does not write when consent is declined', async () => {
    const harness = createHarness();

    const result = await harness.service.setFeatureEnabled(
      'record-editor',
      true,
      { confirmActivation: () => false },
    );

    expect(result.status).toBe('cancelled');
    expect(result.toggles['record-editor']).not.toBe(true);
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('runs the authorization guard immediately before mutation', async () => {
    const harness = createHarness();
    const beforeCommit = vi.fn(() => {
      throw new Error('Authorization changed.');
    });

    await expect(
      harness.service.setFeatureEnabled('inline-helper', true, {
        beforeCommit,
      }),
    ).rejects.toThrow('Authorization changed.');
    expect(beforeCommit).toHaveBeenCalledOnce();
    expect(harness.mutate).not.toHaveBeenCalled();
  });
  it('blocks disabling a prerequisite that remains in use', async () => {
    const harness = createHarness({
      'command-center': true,
      'record-editor': true,
    });

    await expect(harness.service.setFeatureEnabled('command-center', false))
      .rejects.toMatchObject({ code: 'REQUIRED_FEATURE_IN_USE' });
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('always sends a non-empty request when the local read looks unchanged', async () => {
    const harness = createHarness({ 'inline-helper': false });

    const result = await harness.service.setFeatureEnabled('inline-helper', false);

    expect(result.status).toBe('applied');
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { 'inline-helper': false },
      },
    ]);
  });

  it('short-circuits only an empty activation update', async () => {
    const harness = createHarness({ 'inline-helper': true });

    const result = await harness.service.applyFeatureToggleUpdates({});

    expect(result.status).toBe('unchanged');
    expect(harness.mutate).not.toHaveBeenCalled();
  });
  it('merges the authoritative post-mutation state over a stale local plan', async () => {
    let toggles: FeatureToggles = {
      'inline-helper': false,
      'command-center': false,
    };
    const service = createFeatureActivationService({
      definitions,
      mutate: async () => {
        toggles = {
          ...toggles,
          'inline-helper': true,
          'command-center': true,
        };
      },
      readToggles: async () => ({ ...toggles }),
    });

    const result = await service.setFeatureEnabled('inline-helper', true);

    expect(result.toggles).toMatchObject({
      'command-center': true,
      'inline-helper': true,
    });
  });

  it('fails closed when a consent callback returns a non-boolean truthy value', async () => {
    const harness = createHarness();

    const result = await harness.service.setFeatureEnabled('record-editor', true, {
      confirmActivation: (() => 'yes') as never,
    });

    expect(result.status).toBe('cancelled');
    expect(harness.mutate).not.toHaveBeenCalled();
  });
  it('serializes concurrent decisions so each one reads the latest state', async () => {
    const harness = createHarness();

    const first = harness.service.setFeatureEnabled('inline-helper', true);
    const second = harness.service.setFeatureEnabled('inline-helper', false);
    const results = await Promise.all([first, second]);

    expect(results.map((result) => result.status)).toEqual(['applied', 'applied']);
    expect(harness.readToggles).toHaveBeenCalledTimes(4);
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { 'inline-helper': true },
      },
      {
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { 'inline-helper': false },
      },
    ]);
  });

  it('replaces settings and toggles in one policy-backed mutation', async () => {
    const harness = createHarness({ 'inline-helper': true });

    const result = await harness.service.replaceFeatureState({
      featureSettings: {
        'command-center': { shortcut: 'Ctrl+K' },
      },
      featureToggles: {
        'command-center': true,
        'inline-helper': false,
        'record-editor': true,
      },
    }, {
      confirmActivation: () => true,
    });

    expect(result.status).toBe('applied');
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: ['record-editor'],
        featureSettings: {
          'command-center': { shortcut: 'Ctrl+K' },
        },
        featureToggles: {
          'command-center': true,
          'inline-helper': false,
          'record-editor': true,
        },
        type: 'feature.activation-state-replace',
      },
    ]);
  });

  it('rejects prototype-shaped feature IDs instead of dropping them', async () => {
    const harness = createHarness();

    await expect(harness.service.setFeatureEnabled('__proto__', true))
      .rejects.toMatchObject({ code: 'UNKNOWN_FEATURE' });
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('rejects unsafe imported setting keys before mutation', async () => {
    const harness = createHarness();
    const featureSettings = JSON.parse(
      '{"command-center":{"__proto__":"blocked"}}',
    ) as Record<string, Record<string, string>>;

    await expect(harness.service.replaceFeatureState({
      featureSettings,
      featureToggles: {},
    })).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.INVALID_FEATURE_SETTING,
      settingKey: '__proto__',
    });
    expect(harness.mutate).not.toHaveBeenCalled();
  });
  it('rejects unknown imported feature IDs without partial mutation', async () => {
    const harness = createHarness();

    await expect(harness.service.replaceFeatureState({
      featureSettings: {},
      featureToggles: { 'foreign-feature': true },
    })).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.UNKNOWN_IMPORTED_FEATURE,
      featureId: 'foreign-feature',
    });
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('auto-enables an omitted dependency in a sparse replacement bundle', async () => {
    const harness = createHarness();

    const result = await harness.service.replaceFeatureState({
      featureSettings: {},
      featureToggles: { 'record-editor': true },
    }, {
      confirmActivation: () => true,
    });

    expect(result.toggles).toMatchObject({
      'command-center': true,
      'record-editor': true,
    });
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: ['record-editor'],
        featureSettings: {},
        featureToggles: { 'record-editor': true },
        type: 'feature.activation-state-replace',
      },
    ]);
  });
  it('rejects contradictory imported dependency state atomically', async () => {
    const harness = createHarness();

    await expect(harness.service.replaceFeatureState({
      featureSettings: {},
      featureToggles: {
        'command-center': false,
        'record-editor': true,
      },
    }, {
      confirmActivation: () => true,
    })).rejects.toMatchObject({ code: 'CONTRADICTORY_REQUEST' });
    expect(harness.mutate).not.toHaveBeenCalled();
  });
  it('confirms risk then initiates the optional permission request in the same gesture', async () => {
    const events: string[] = [];
    let inGesture = true;
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => {
        events.push('contains');
        return true;
      }),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn((permissions) => {
        events.push('request');
        expect(inGesture).toBe(true);
        return Promise.resolve({ permissions: [...permissions], status: 'granted' as const });
      }),
    };
    const harness = createHarness({}, permissionBroker);

    const activation = harness.service.applyFeatureToggleUpdatesFromUserGesture(
      { 'browser-menu': true, 'record-editor': true },
      {},
      {
        confirmActivation: () => {
          events.push('consent');
          return true;
        },
      },
    );
    inGesture = false;

    await expect(activation).resolves.toMatchObject({ status: 'applied' });
    expect(events).toEqual(['consent', 'request', 'contains']);
    expect(permissionBroker.requestFromUserGesture).toHaveBeenCalledWith(['contextMenus']);
    expect(permissionBroker.contains).toHaveBeenCalledWith(['contextMenus']);
    expect(harness.mutations).toEqual([
      expect.objectContaining({
        approvedRiskFeatureIds: ['record-editor'],
        updates: { 'browser-menu': true, 'record-editor': true },
      }),
    ]);
  });

  it('does not reserve an install-time browser capability', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => true),
      getRequestablePermissions: vi.fn(() => []),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(async (permissions) => ({
        permissions: [...permissions],
        status: 'not-required' as const,
      })),
    };
    const permissionReservations = grantedPermissionReservations();
    const harness = createHarness({}, permissionBroker, permissionReservations);

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    )).resolves.toMatchObject({ status: 'applied' });

    expect(permissionReservations.reserve).toHaveBeenCalledWith([]);
    expect(permissionBroker.requestFromUserGesture).toHaveBeenCalledWith(['contextMenus']);
    expect(permissionBroker.contains).toHaveBeenCalledWith(['contextMenus']);
    expect(harness.mutations).toEqual([
      expect.objectContaining({
        updates: { 'browser-menu': true },
      }),
    ]);
  });

  it('cancels atomically when the optional permission is denied', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => true),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(async (permissions) => ({
        permissions: [...permissions],
        status: 'denied' as const,
      })),
    };
    const harness = createHarness({}, permissionBroker);

    const result = await harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    );

    expect(result.status).toBe('cancelled');
    expect(harness.mutate).not.toHaveBeenCalled();
    expect(permissionBroker.contains).not.toHaveBeenCalled();
  });

  it('removes a newly granted permission when the reservation cannot become ready', async () => {
    const permissionBroker = grantedPermissionBroker();
    const release = vi.fn(async () => undefined);
    const permissionReservations: BrowserPermissionReservationCoordinator = {
      reserve: vi.fn((permissions) => ({
        id: 'failed-reservation',
        permissions: [...permissions],
        ready: Promise.reject(new Error('Reservation persistence failed.')),
        release,
      })),
      removeUnreserved: vi.fn(async (permissions, remove) =>
        await remove(permissions) ? [...permissions] : []),
    };
    const harness = createHarness({}, permissionBroker, permissionReservations);

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    )).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUEST_FAILED,
      optionalPermissions: ['contextMenus'],
    });

    expect(release).toHaveBeenCalledOnce();
    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['contextMenus'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).toHaveBeenCalledWith(['contextMenus']);
    await expect(harness.readToggles()).resolves.toEqual({});
    expect(harness.mutate).not.toHaveBeenCalled();
  });

  it('compensates only requestable permissions when a mixed reservation cannot become ready', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => true),
      getRequestablePermissions: vi.fn((permissions: readonly ManagedOptionalPermission[]) =>
        permissions.filter((permission) => permission === 'tabGroups')),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(async (permissions) => ({
        permissions: [...permissions],
        status: 'granted' as const,
      })),
    };
    const release = vi.fn(async () => undefined);
    const permissionReservations: BrowserPermissionReservationCoordinator = {
      reserve: vi.fn((permissions) => ({
        id: 'failed-mixed-reservation',
        permissions: [...permissions],
        ready: Promise.reject(new Error('Reservation persistence failed.')),
        release,
      })),
      removeUnreserved: vi.fn(async (permissions, remove) =>
        await remove(permissions) ? [...permissions] : []),
    };
    const harness = createHarness({}, permissionBroker, permissionReservations);

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'mixed-browser-capability',
      true,
      {},
    )).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUEST_FAILED,
      optionalPermissions: ['contextMenus', 'tabGroups'],
    });

    expect(permissionBroker.requestFromUserGesture).toHaveBeenCalledWith([
      'contextMenus',
      'tabGroups',
    ]);
    expect(permissionReservations.reserve).toHaveBeenCalledWith(['tabGroups']);
    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['tabGroups'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).toHaveBeenCalledWith(['tabGroups']);
    expect(permissionBroker.remove).not.toHaveBeenCalledWith(['contextMenus']);
    expect(release).toHaveBeenCalledOnce();
  });

  it('preserves a shared-owner grant when reservation readiness fails', async () => {
    const permissionBroker = grantedPermissionBroker();
    const permissionReservations: BrowserPermissionReservationCoordinator = {
      reserve: vi.fn((permissions) => ({
        id: 'failed-shared-reservation',
        permissions: [...permissions],
        ready: Promise.reject(new Error('Reservation persistence failed.')),
        release: vi.fn(async () => undefined),
      })),
      removeUnreserved: vi.fn(async (permissions, remove) =>
        await remove(permissions) ? [...permissions] : []),
    };
    const initialToggles = {
      'browser-menu': false,
      'browser-menu-secondary': true,
    };
    const harness = createHarness(
      initialToggles,
      permissionBroker,
      permissionReservations,
    );

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      initialToggles,
    )).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUEST_FAILED,
    });

    expect(permissionReservations.removeUnreserved).toHaveBeenCalledOnce();
    expect(permissionBroker.remove).not.toHaveBeenCalled();
    await expect(harness.readToggles()).resolves.toEqual(initialToggles);
  });

  it('removes a newly granted permission when activation mutation fails', async () => {
    const permissionBroker = grantedPermissionBroker();
    const permissionReservations = grantedPermissionReservations();
    const harness = createHarness(
      {},
      permissionBroker,
      permissionReservations,
      async () => {
        throw new Error('Activation mutation failed.');
      },
    );

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    )).rejects.toThrow('Activation mutation failed.');

    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['contextMenus'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).toHaveBeenCalledWith(['contextMenus']);
    await expect(harness.readToggles()).resolves.toEqual({});
  });

  it('preserves the grant when mutation commits but its acknowledgement is lost', async () => {
    let authoritativeToggles: FeatureToggles = {};
    const permissionBroker = grantedPermissionBroker();
    const permissionReservations = grantedPermissionReservations();
    const readToggles = vi.fn(async () => ({ ...authoritativeToggles }));
    const mutate = vi.fn(async (mutation: FeatureStorageMutation) => {
      if (mutation.type === 'feature.activation-merge') {
        authoritativeToggles = {
          ...authoritativeToggles,
          ...mutation.updates,
        };
      }
      throw new Error('Mutation acknowledgement was lost.');
    });
    const service = createFeatureActivationService({
      definitions,
      mutate,
      permissionBroker,
      permissionReservations,
      readToggles,
    });

    await expect(service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    )).rejects.toThrow('Mutation acknowledgement was lost.');

    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['contextMenus'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).not.toHaveBeenCalled();
    expect(readToggles).toHaveBeenCalledTimes(2);
    expect(authoritativeToggles).toEqual({ 'browser-menu': true });
    await expect(readToggles()).resolves.toEqual({ 'browser-menu': true });
  });

  it('compensates only requestable permissions when mixed activation mutation fails', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => true),
      getRequestablePermissions: vi.fn((permissions: readonly ManagedOptionalPermission[]) =>
        permissions.filter((permission) => permission === 'tabGroups')),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(async (permissions) => ({
        permissions: [...permissions],
        status: 'granted' as const,
      })),
    };
    const permissionReservations = grantedPermissionReservations();
    const harness = createHarness(
      {},
      permissionBroker,
      permissionReservations,
      async () => {
        throw new Error('Activation mutation failed.');
      },
    );

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'mixed-browser-capability',
      true,
      {},
    )).rejects.toThrow('Activation mutation failed.');

    expect(permissionReservations.reserve).toHaveBeenCalledWith(['tabGroups']);
    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['tabGroups'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).toHaveBeenCalledWith(['tabGroups']);
    expect(permissionBroker.remove).not.toHaveBeenCalledWith(['contextMenus']);
    await expect(harness.readToggles()).resolves.toEqual({});
  });

  it('preserves a shared-owner grant when activation mutation fails', async () => {
    const permissionBroker = grantedPermissionBroker();
    const permissionReservations = grantedPermissionReservations();
    const initialToggles = {
      'browser-menu': false,
      'browser-menu-secondary': true,
    };
    const harness = createHarness(
      initialToggles,
      permissionBroker,
      permissionReservations,
      async () => {
        throw new Error('Activation mutation failed.');
      },
    );

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      initialToggles,
    )).rejects.toThrow('Activation mutation failed.');

    expect(permissionReservations.removeUnreserved).toHaveBeenCalledOnce();
    expect(permissionBroker.remove).not.toHaveBeenCalled();
    await expect(harness.readToggles()).resolves.toEqual(initialToggles);
  });

  it('preserves a grant reserved by another activation when mutation fails', async () => {
    const permissionBroker = grantedPermissionBroker();
    const permissionReservations: BrowserPermissionReservationCoordinator = {
      reserve: vi.fn((permissions) => ({
        id: 'failed-mutation-reservation',
        permissions: [...permissions],
        ready: Promise.resolve(),
        release: vi.fn(async () => undefined),
      })),
      // The coordinator publishes the cleanup removal intent, observes a
      // concurrent reservation, and therefore never invokes the browser
      // removal callback.
      removeUnreserved: vi.fn(async () => []),
    };
    const harness = createHarness(
      {},
      permissionBroker,
      permissionReservations,
      async () => {
        throw new Error('Activation mutation failed.');
      },
    );

    await expect(harness.service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      {},
    )).rejects.toThrow('Activation mutation failed.');

    expect(permissionReservations.removeUnreserved).toHaveBeenCalledWith(
      ['contextMenus'],
      expect.any(Function),
    );
    expect(permissionBroker.remove).not.toHaveBeenCalled();
    await expect(harness.readToggles()).resolves.toEqual({});
  });

  it('allows non-gesture activation only when optional permissions already exist', async () => {
    const granted = createHarness({}, {
      contains: vi.fn(async () => true),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(),
    });
    await expect(granted.service.setFeatureEnabled('browser-menu', true))
      .resolves.toMatchObject({ status: 'applied' });

    const missingBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => false),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(),
    };
    const missing = createHarness({}, missingBroker);
    await expect(missing.service.setFeatureEnabled('browser-menu', true))
      .rejects.toMatchObject({
        code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.OPTIONAL_PERMISSION_REQUIRED,
        optionalPermissions: ['contextMenus'],
      });
    expect(missing.mutate).not.toHaveBeenCalled();
    expect(missingBroker.requestFromUserGesture).not.toHaveBeenCalled();
  });

  it('atomically disables stale permission owners while enabling an independent feature', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async (permissions) => permissions.length === 0),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(),
    };
    const harness = createHarness({
      'browser-menu': true,
      'inline-helper': false,
      'mixed-browser-capability': true,
    }, permissionBroker);

    await expect(harness.service.setFeatureEnabled('inline-helper', true))
      .resolves.toMatchObject({
        status: 'applied',
        toggles: {
          'browser-menu': false,
          'inline-helper': true,
          'mixed-browser-capability': false,
        },
      });

    expect(permissionBroker.contains).toHaveBeenCalledWith(['contextMenus']);
    expect(permissionBroker.contains).toHaveBeenCalledWith(['contextMenus', 'tabGroups']);
    expect(harness.mutations).toEqual([
      {
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: {
          'browser-menu': false,
          'inline-helper': true,
          'mixed-browser-capability': false,
        },
      },
    ]);
  });

  it('rejects a stale preflight that gains a new optional permission requirement', async () => {
    const permissionBroker: BrowserPermissionBroker = {
      contains: vi.fn(async () => true),
      remove: vi.fn(async () => true),
      requestFromUserGesture: vi.fn(async (permissions) => ({
        permissions: [...permissions],
        status: permissions.length ? 'granted' as const : 'not-required' as const,
      })),
    };
    const service = createFeatureActivationService({
      definitions,
      mutate: vi.fn(async () => undefined),
      permissionBroker,
      readToggles: vi.fn(async () => ({ 'browser-menu': false })),
    });

    await expect(service.setFeatureEnabledFromUserGesture(
      'browser-menu',
      true,
      { 'browser-menu': true },
    )).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_PREFLIGHT_STALE,
      optionalPermissions: ['contextMenus'],
    });
    expect(permissionBroker.requestFromUserGesture).toHaveBeenCalledWith([]);
    expect(permissionBroker.contains).not.toHaveBeenCalled();
  });

  it('rejects a stale preflight that gains a new risk consent requirement', async () => {
    const permissionBroker = grantedPermissionBroker();
    const mutate = vi.fn(async () => undefined);
    const service = createFeatureActivationService({
      definitions,
      mutate,
      permissionBroker,
      readToggles: vi.fn(async () => ({ 'record-editor': false })),
    });

    await expect(service.setFeatureEnabledFromUserGesture(
      'record-editor',
      true,
      { 'record-editor': true },
    )).rejects.toMatchObject({
      code: FEATURE_ACTIVATION_SERVICE_ERROR_CODES.ACTIVATION_PREFLIGHT_STALE,
      featureId: 'record-editor',
    });
    expect(mutate).not.toHaveBeenCalled();
  });

  it('fails closed before requesting permissions when gesture consent is not synchronous', async () => {
    const permissionBroker = grantedPermissionBroker();
    const harness = createHarness({}, permissionBroker);

    const result = await harness.service.applyFeatureToggleUpdatesFromUserGesture(
      { 'browser-menu': true, 'record-editor': true },
      {},
      {
        confirmActivation: (() => Promise.resolve(true)) as never,
      },
    );

    expect(result.status).toBe('cancelled');
    expect(permissionBroker.requestFromUserGesture).not.toHaveBeenCalled();
    expect(harness.mutate).not.toHaveBeenCalled();
  });
});
