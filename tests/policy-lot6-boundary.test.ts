import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({
    browser: 'Firefox', local: {} as Record<string, any>, session: {} as Record<string, any>, grants: new Set<string>(), events: [] as string[], decision: true
}));
vi.mock('wxt/browser', () => ({ browser: {
        runtime: {
            getBrowserInfo: async () => ({ name: fixture.browser }), getManifest: () => ({ permissions: ['storage', 'userScripts'] }), getURL: (p: string) => p
        }, storage: { local: { get: async () => ({ ...fixture.local }), set: async (v: object) => {
                    fixture.events.push('write');
                    Object.assign(fixture.local, v);
                } }, session: {
                get: async () => ({ ...fixture.session }), set: async (v: object) => {
                    Object.assign(fixture.session, v);
                }, remove: async (keys: string | string[]) => {
                    for (const k of Array.isArray(keys) ? keys : [keys])
                        delete fixture.session[k];
                }
            } }, permissions: {
            contains: async ({ permissions }: any) => permissions.every((p: string) => fixture.grants.has(p)), request: ({ permissions }: any) => {
                fixture.events.push('grant');
                if (fixture.decision)
                    for (const p of permissions)
                        fixture.grants.add(p);
                return Promise.resolve(fixture.decision);
            }, remove: async ({ permissions }: any) => {
                fixture.events.push('remove');
                for (const p of permissions)
                    fixture.grants.delete(p);
                return true;
            }
        }
    } }));
import { createFeatureActivationService } from '../src/core/feature-activation-service';
import { createFeatureActivationPolicy, type FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import { featureActivationDefinitions, featureRuntimeManifests } from '../src/core/feature-runtime-metadata';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import { createBrowserPermissionReservationCoordinator } from '../src/core/permissions/browser-permission-reservations';
import { FEATURE_TOGGLE_MIGRATION_VERSION, FEATURE_TOGGLE_MIGRATION_VERSION_KEY } from '../src/core/storage/feature-storage-keys';
import { requestRiskActivationConsent } from '../src/core/feature-activation-consent';
import { activeModuleDefinitions } from '../src/composition/module-catalog';
const supported: FeatureActivationDefinition[] = [{ id: 'prerequisite', riskLevel: 'read' }, {
        id: 'same-owner', riskLevel: 'session', optionalPermissions: ['contextMenus'], requiredFeatureIds: ['prerequisite']
    }];
const storage = { get: async () => ({ ...fixture.local }), set: async (v: object) => {
        fixture.events.push('write');
        Object.assign(fixture.local, v);
    } };
function harness(definitions: readonly FeatureActivationDefinition[] = supported) {
    const broker = createBrowserPermissionBroker();
    const executor = new FeatureStorageMutationExecutor(storage, definitions, broker.contains, []);
    const reservations = createBrowserPermissionReservationCoordinator({
        get: async () => ({ ...fixture.session }), set: async (v: object) => {
            Object.assign(fixture.session, v);
        }, remove: async (keys: string | string[]) => {
            for (const k of Array.isArray(keys) ? keys : [keys])
                delete fixture.session[k];
        }
    });
    const service = createFeatureActivationService({
        definitions, permissionBroker: broker, permissionReservations: reservations, readToggles: async () => ({ ...fixture.local.featureToggles }), mutate: m => executor.execute(m)
    });
    return {
        service, executor, broker
    };
}
beforeEach(() => {
    fixture.browser = 'Firefox';
    fixture.local = {
        featureToggles: {}, featureSettings: {}, [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION
    };
    fixture.session = {};
    fixture.grants.clear();
    fixture.events = [];
    fixture.decision = true;
});
describe('lot6 actual policy/service/storage boundaries', () => {
    it('scope rejection after grant releases its reservation without writing intent', async () => {
        const { service } = harness();
        await expect(service.setFeatureEnabledFromUserGesture('same-owner', true, {}, {
            confirmActivation: () => true,
            beforeCommit: () => {
                throw new Error('scope changed');
            },
        })).rejects.toThrow('scope changed');
        expect(fixture.events).toEqual(['grant', 'remove']);
        expect(fixture.local.featureToggles).toEqual({});
        expect(Object.keys(fixture.session)).toEqual([]);
    });
    it('actual default background refuses a missing supported Chromium grant atomically', async () => {
        fixture.browser = 'Chrome';
        fixture.local.featureToggles = { 'tab-grouping': true };
        const executor = new FeatureStorageMutationExecutor(storage);
        await expect(executor.execute({
            type: 'feature.activation-merge', approvedRiskFeatureIds: [], updates: { 'command-palette': true }
        })).rejects.toThrow('tabGroups');
        expect(fixture.events).toEqual([]);
        expect(fixture.local.featureToggles).toEqual({ 'tab-grouping': true });
    });
    it('actual service reconciles a revoked supported Chromium owner in the same write', async () => {
        fixture.browser = 'Chrome';
        fixture.local.featureToggles = { 'tab-grouping': true };
        const { service } = harness(featureActivationDefinitions);
        await service.setFeatureEnabled('command-palette', true);
        expect(fixture.local.featureToggles).toMatchObject({ 'tab-grouping': false, 'command-palette': true });
        expect(fixture.events).toEqual(['write']);
    });
    it.each([true, false])('Firefox merge retains explicit %s and unknown stored fields', async (enabled) => {
        fixture.local.featureToggles = { 'tab-grouping': enabled, 'unknown-retained': true };
        fixture.local.featureSettings = { 'tab-grouping': { futureSetting: 'keep' }, 'unknown-retained': { future: 7 } };
        const executor = new FeatureStorageMutationExecutor(storage);
        await executor.execute({
            type: 'feature.activation-merge', approvedRiskFeatureIds: [], updates: { 'command-palette': true }
        });
        expect(fixture.local.featureToggles).toMatchObject({
            'tab-grouping': enabled, 'command-palette': true, 'unknown-retained': true
        });
        expect(fixture.local.featureSettings).toEqual({ 'tab-grouping': { futureSetting: 'keep' }, 'unknown-retained': { future: 7 } });
        expect(fixture.grants.size).toBe(0);
    });
    it('Firefox replacement preserves explicit choices and unknown settings of known owners after acknowledgement', async () => {
        const { service } = harness(featureActivationDefinitions);
        const state = { featureToggles: { 'tab-grouping': true, 'active-scripts-hud': false }, featureSettings: { 'tab-grouping': { futureSetting: 'kept' } } };
        await expect(service.replaceFeatureState(state)).rejects.toMatchObject({ code: 'ACTIVATION_CONSENT_REQUIRED' });
        expect(fixture.events).toEqual([]);
        await service.replaceFeatureState(state, { confirmActivation: () => true });
        expect(fixture.local.featureToggles).toMatchObject(state.featureToggles);
        expect(fixture.local.featureSettings).toEqual(state.featureSettings);
        expect(fixture.events).toEqual(['write']);
        expect(fixture.grants.size).toBe(0);
    });
    it.each([false, true])('stale gesture releases its reservation and preserves only a concurrent owner: %s', async (concurrentOwner) => {
        const definitions: FeatureActivationDefinition[] = [{ id: 'prerequisite', riskLevel: 'write' }, supported[1], {
                id: 'other-owner', riskLevel: 'read', optionalPermissions: ['contextMenus']
            }];
        fixture.local.featureToggles = concurrentOwner ? { 'other-owner': true } : {};
        const { service } = harness(definitions);
        await expect(service.setFeatureEnabledFromUserGesture('same-owner', true, { prerequisite: true }, { confirmActivation: () => true })).rejects.toMatchObject({ code: 'ACTIVATION_PREFLIGHT_STALE' });
        expect(fixture.events).not.toContain('write');
        expect(Object.keys(fixture.session)).toEqual([]);
        expect(fixture.grants.has('contextMenus')).toBe(concurrentOwner);
    });
    it('accepts the same feature risk and optional grant in the real graph', () => {
        const plan = createFeatureActivationPolicy(supported).plan({}, { mode: 'merge', enableFeatureIds: ['same-owner'] });
        expect(plan.pendingConsentFeatureIds).toEqual(['same-owner']);
        expect(plan.enableOptionalPermissions).toEqual(['contextMenus']);
        expect(plan.enableFeatureIds).toEqual(['prerequisite', 'same-owner']);
    });
    it('synchronous exact consent precedes actual request before returning to the event loop', async () => {
        const { service } = harness();
        const pending = service.setFeatureEnabledFromUserGesture('same-owner', true, {}, { confirmActivation: () => {
                fixture.events.push('consent');
                return true;
            } });
        expect(fixture.events).toEqual(['consent', 'grant']);
        expect(fixture.local.featureToggles).toEqual({});
        expect((await pending).status).toBe('applied');
        expect(fixture.events.indexOf('write')).toBeGreaterThan(fixture.events.indexOf('grant'));
        expect(fixture.local.featureToggles).toEqual({ 'same-owner': true, prerequisite: true });
    });
    it.each([false, 1, 'true', Promise.resolve(true)])('refusal/nonboolean/async consent %s makes no grant or storage write', async (response) => {
        const { service } = harness();
        expect((await service.setFeatureEnabledFromUserGesture('same-owner', true, {}, { confirmActivation: (() => response) as any })).status).toBe('cancelled');
        expect(fixture.events).toEqual([]);
        expect(fixture.local.featureToggles).toEqual({});
    });
    it('legacy consent utility also requires exact true', () => {
        expect(requestRiskActivationConsent([{ id: 'same-owner', riskLevel: 'session' }], {}, { 'same-owner': true }, (() => Promise.resolve(true)) as any)).toBe(false);
    });
    it('browser refusal does not commit either owner or dependency', async () => {
        fixture.decision = false;
        const { service } = harness();
        expect((await service.setFeatureEnabledFromUserGesture('same-owner', true, {}, { confirmActivation: () => true })).status).toBe('cancelled');
        expect(fixture.events).toEqual(['grant']);
        expect(fixture.local.featureToggles).toEqual({});
    });
    it('runtime projection retains the real Tab Grouping browser support', () => {
        const manifest = featureRuntimeManifests.find(f => f.id === 'tab-grouping')!;
        expect(manifest.browserSupport.firefox).toBe(false);
        expect((featureActivationDefinitions.find(f => f.id === 'tab-grouping') as any).browserSupport).toEqual(manifest.browserSupport);
    });
    it('actual default background graph preserves unsupported Firefox saved Tab Grouping intent', async () => {
        fixture.local.featureToggles = { 'tab-grouping': true };
        const executor = new FeatureStorageMutationExecutor(storage);
        await executor.execute({
            type: 'feature.activation-merge', approvedRiskFeatureIds: [], updates: { 'command-palette': true }
        });
        expect(fixture.local.featureToggles['tab-grouping']).toBe(true);
        expect(fixture.local.featureToggles['command-palette']).toBe(true);
        expect(fixture.grants.size).toBe(0);
    });
    it('actual service preserves unsupported saved true rather than reconciling it as revoked', async () => {
        fixture.local.featureToggles = { 'tab-grouping': true };
        const { service } = harness(featureActivationDefinitions);
        await service.setFeatureEnabled('command-palette', true);
        expect(fixture.local.featureToggles['tab-grouping']).toBe(true);
        expect(fixture.grants.size).toBe(0);
    });
});
describe('lot6 actual module policy metadata', () => {
    it.each([
        ['desktop-draft-guardian', 'write'], ['saved-search-formula-debugger', 'write'],
        ['quick-cash-application-helper', 'write'], ['bundle-dropdown-enhancer', 'write'],
        ['advanced-pdf-formatter-diff', 'write'], ['tab-grouping', 'session'],
    ])('%s declares %s and stays opt-in', (id, risk) => {
        const manifest = featureRuntimeManifests.find((feature) => feature.id === id)!;
        expect(manifest.riskLevel).toBe(risk);
        expect(manifest.defaultEnabled).toBe(false);
    });
    it.each(['active-scripts-hud', 'smart-record-permalink-copy', 'saved-search-filter-permalinks', 'file-cabinet-permalinks', 'suiteql-query-visualizer', 'gl-impact-live-simulator', 'gl-impact-quick-view'])('%s has no implicit sensitive activation', (id) => {
        expect(featureRuntimeManifests.find((feature) => feature.id === id)?.defaultEnabled).toBe(false);
    });
    it.each(['gl-impact-live-simulator', 'gl-impact-quick-view', 'file-cabinet-permalinks'])('%s remains experimental pending qualification', (id) => {
        expect(activeModuleDefinitions.find((definition) => definition.manifest.id === id)?.status).toBe('experimental');
        expect(featureRuntimeManifests.find((feature) => feature.id === id)?.experimental).toBe(true);
    });
});
