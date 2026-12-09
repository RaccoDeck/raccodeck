import { describe, expect, it, vi } from 'vitest';
import { createFeatureActivationService } from '../src/core/feature-activation-service';
import type {
  BrowserSupport,
  FeatureEntry,
  RegisteredFeatureDefinition,
} from '../src/core/feature-contract';
import {
  createFeatureLaunchService,
  FEATURE_LAUNCH_ERROR_CODES,
} from '../src/core/feature-launch-service';
import type { FeatureStorageMutation } from '../src/core/messaging/feature-storage-mutations';
import {
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID,
} from '../src/core/storage/feature-exclusions';
import type {
  FeatureSettings,
  FeatureToggles,
} from '../src/core/storage/feature-toggles';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';
const ALL_BROWSERS: BrowserSupport = {
  chromium: true,
  firefox: true,
  safari: true,
};
const CHROMIUM_BROWSER: BrowserSupport = {
  chromium: true,
  firefox: false,
  safari: false,
};

function createFeature(
  overrides: Partial<RegisteredFeatureDefinition> = {},
): RegisteredFeatureDefinition {
  return {
    author: 'Test',
    browserSupport: ALL_BROWSERS,
    categoryKey: 'testCategory',
    cleanupRequired: false,
    contributors: [],
    defaultEnabled: false,
    descriptionKey: 'testDescription',
    experimental: false,
    groupKey: 'developer-tools',
    iconKey: 'command',
    id: 'test-launcher',
    inspirations: [],
    keywords: [],
    license: 'MIT',
    load: async () => ({}),
    nameKey: 'testName',
    netSuiteApis: [],
    recommended: false,
    riskLevel: 'read',
    runtime: 'content',
    surface: 'launcher',
    type: 'manual',
    version: '1.0.0',
    ...overrides,
  };
}

function createService(
  feature: RegisteredFeatureDefinition,
  options: {
    browserSupport?: BrowserSupport;
    loadEntry?: (feature: RegisteredFeatureDefinition) => Promise<FeatureEntry>;
    settings?: FeatureSettings;
    toggles?: FeatureToggles;
  } = {},
) {
  return createFeatureLaunchService({
    features: [feature],
    getBrowserSupport: async () =>
      options.browserSupport ?? CHROMIUM_BROWSER,
    loadEntry:
      options.loadEntry ?? (async (definition) => definition.load()),
    readSettings: async () => options.settings ?? {},
    readToggles: async () => options.toggles ?? { [feature.id]: true },
  });
}

describe('feature launch service', () => {
  it('rejects unknown and background-only features before loading an entry', async () => {
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const backgroundFeature = createFeature({
      id: 'background-only',
      runtime: 'background',
    });
    const service = createFeatureLaunchService({
      features: [backgroundFeature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles: async () => ({ 'background-only': true }),
    });

    await expect(
      service.resolve({
        featureId: 'missing-feature',
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.UNKNOWN_FEATURE,
      featureId: 'missing-feature',
    });
    await expect(
      service.resolve({
        featureId: 'background-only',
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.NOT_CONTENT_FEATURE,
      featureId: 'background-only',
    });
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it.each([
    'http://td3050000.app.netsuite.com/app/common/search/search.nl?id=79',
    'https://example.com/app/common/search/search.nl?id=79',
    'javascript:alert(1)',
    'https://user@td3050000.app.netsuite.com/app/common/search/search.nl?id=79',
    'https://td3050000.app.netsuite.com:444/app/common/search/search.nl?id=79',
  ])('rejects a non-authorized NetSuite launch URL: %s', async (url) => {
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const feature = createFeature();
    const service = createService(feature, { loadEntry });

    await expect(
      service.resolve({ featureId: feature.id, url }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.INVALID_NETSUITE_URL,
    });
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('applies active role/account exclusions before activation or loading', async () => {
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const activate = vi.fn();
    const feature = createFeature({ id: 'record-tool' });
    const service = createFeatureLaunchService({
      activationService: {
        setFeatureEnabled: activate,
      },
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({
        [ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]: {
          [FEATURE_EXCLUSION_POLICY_SETTING_KEY]: JSON.stringify({
            rules: [
              {
                accountIds: ['3050000'],
                featureIds: ['record-tool'],
                id: 'blocked-admin-demo',
                reason: 'Blocked for demo administrators.',
                roles: ['Administrator'],
              },
            ],
          }),
        },
      }),
      readToggles: async () => ({
        [ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]: true,
        'record-tool': false,
      }),
    });

    await expect(
      service.resolve({
        activateIfDisabled: true,
        exclusionContext: {
          accountId: '3050000',
          environment: 'test-drive',
          hostname: 'td3050000.app.netsuite.com',
          pageType: 'record',
          role: 'Administrator',
          url: NETSUITE_URL,
        },
        featureId: feature.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.FEATURE_EXCLUDED,
      message: 'Blocked for demo administrators.',
      ruleId: 'blocked-admin-demo',
    });
    expect(activate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('rejects URL-pattern, frame, and browser mismatches before loading', async () => {
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const searchOnly = createFeature({
      id: 'search-only',
      matchPatterns: [
        'https://*.netsuite.com/app/common/search/searchresults.nl*',
      ],
    });
    const searchService = createService(searchOnly, { loadEntry });

    await expect(
      searchService.resolve({
        featureId: searchOnly.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.URL_NOT_MATCHED,
    });

    const topFrameOnly = createFeature({
      frameSupport: 'top',
      id: 'top-frame-only',
    });
    const frameService = createService(topFrameOnly, { loadEntry });
    await expect(
      frameService.resolve({
        featureId: topFrameOnly.id,
        frame: { isTopFrame: false },
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.FRAME_NOT_SUPPORTED,
    });

    const firefoxOnly = createFeature({
      browserSupport: {
        chromium: false,
        firefox: true,
        safari: false,
      },
      id: 'firefox-only',
    });
    const browserService = createService(firefoxOnly, {
      browserSupport: CHROMIUM_BROWSER,
      loadEntry,
    });
    await expect(
      browserService.resolve({
        featureId: firefoxOnly.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.BROWSER_NOT_SUPPORTED,
    });

    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('resolves only the selected feature settings before loading its entry', async () => {
    const entry: FeatureEntry = { onAction: vi.fn() };
    const loadEntry = vi.fn(async () => entry);
    const feature = createFeature({
      id: 'configured-launcher',
      settings: [
        {
          control: 'text',
          defaultValue: 'summary',
          key: 'mode',
          labelKey: 'modeLabel',
        },
        {
          control: 'number',
          defaultValue: 10,
          key: 'limit',
          labelKey: 'limitLabel',
        },
      ],
    });
    const service = createService(feature, {
      loadEntry,
      settings: {
        'configured-launcher': { limit: 25 },
        'other-launcher': { secret: 'must-not-leak' },
      },
    });

    const resolution = await service.resolve({
      featureId: feature.id,
      url: NETSUITE_URL,
    });

    expect(resolution.context.settings).toEqual({
      limit: 25,
      mode: 'summary',
    });
    expect(resolution.context.settings).not.toHaveProperty('secret');
    expect(resolution.entry).toBe(entry);
    expect(loadEntry).toHaveBeenCalledOnce();
    expect(loadEntry).toHaveBeenCalledWith(feature);
  });

  it('keeps a disabled feature inert unless optional activation is requested', async () => {
    const activate = vi.fn();
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const feature = createFeature({ id: 'disabled-launcher' });
    const service = createFeatureLaunchService({
      activationService: { setFeatureEnabled: activate },
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles: async () => ({ 'disabled-launcher': false }),
    });

    await expect(
      service.resolve({
        featureId: feature.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.FEATURE_DISABLED,
    });
    expect(activate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('rejects an enabled historical feature when its required command palette is disabled', async () => {
    const activate = vi.fn();
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const commandPalette = createFeature({ id: 'command-palette' });
    const historicalLauncher = createFeature({
      id: 'historical-launcher',
      requiredFeatureIds: [commandPalette.id],
    });
    const service = createFeatureLaunchService({
      activationService: { setFeatureEnabled: activate },
      features: [commandPalette, historicalLauncher],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles: async () => ({
        [commandPalette.id]: false,
        [historicalLauncher.id]: true,
      }),
    });

    await expect(
      service.resolve({
        featureId: historicalLauncher.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.REQUIRED_FEATURE_DISABLED,
      featureId: historicalLauncher.id,
    });
    expect(activate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('repairs an enabled historical feature dependency closure before loading', async () => {
    const commandPalette = createFeature({ id: 'command-palette' });
    const historicalLauncher = createFeature({
      id: 'historical-launcher',
      requiredFeatureIds: [commandPalette.id],
    });
    let toggles: FeatureToggles = {
      [commandPalette.id]: false,
      [historicalLauncher.id]: true,
    };
    const mutate = vi.fn(async (mutation: FeatureStorageMutation) => {
      if (mutation.type !== 'feature.activation-merge') return;
      // Model the background storage broker, which persists the policy closure.
      toggles = {
        ...toggles,
        [commandPalette.id]: true,
        [historicalLauncher.id]: true,
      };
    });
    const readToggles = vi.fn(async () => ({ ...toggles }));
    const activationService = createFeatureActivationService({
      definitions: [commandPalette, historicalLauncher],
      mutate,
      readToggles,
    });
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const service = createFeatureLaunchService({
      activationService,
      features: [commandPalette, historicalLauncher],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles,
    });

    const resolution = await service.resolve({
      activateIfDisabled: true,
      featureId: historicalLauncher.id,
      url: NETSUITE_URL,
    });

    expect(resolution.activated).toBe(true);
    expect(resolution.activation).toMatchObject({
      enableFeatureIds: [commandPalette.id],
      status: 'applied',
      toggles: {
        [commandPalette.id]: true,
        [historicalLauncher.id]: true,
      },
    });
    expect(toggles).toEqual({
      [commandPalette.id]: true,
      [historicalLauncher.id]: true,
    });
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate).toHaveBeenCalledWith({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { [historicalLauncher.id]: true },
    });
    expect(loadEntry).toHaveBeenCalledOnce();
    expect(loadEntry).toHaveBeenCalledWith(historicalLauncher);
  });

  it('does not mutate an already healthy dependency closure', async () => {
    const commandPalette = createFeature({ id: 'command-palette' });
    const historicalLauncher = createFeature({
      id: 'historical-launcher',
      requiredFeatureIds: [commandPalette.id],
    });
    const toggles: FeatureToggles = {
      [commandPalette.id]: true,
      [historicalLauncher.id]: true,
    };
    const mutate = vi.fn(async (_mutation: FeatureStorageMutation) => undefined);
    const readToggles = vi.fn(async () => ({ ...toggles }));
    const activationService = createFeatureActivationService({
      definitions: [commandPalette, historicalLauncher],
      mutate,
      readToggles,
    });
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const service = createFeatureLaunchService({
      activationService,
      features: [commandPalette, historicalLauncher],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles,
    });

    const resolution = await service.resolve({
      activateIfDisabled: true,
      featureId: historicalLauncher.id,
      url: NETSUITE_URL,
    });

    expect(resolution.activated).toBe(false);
    expect(resolution.activation).toBeUndefined();
    expect(mutate).not.toHaveBeenCalled();
    expect(loadEntry).toHaveBeenCalledOnce();
  });

  it('honors high-risk consent cancellation without activation or entry loading', async () => {
    let toggles: FeatureToggles = { 'write-launcher': false };
    const feature = createFeature({
      id: 'write-launcher',
      riskLevel: 'write',
    });
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const mutate = vi.fn(async (mutation: FeatureStorageMutation) => {
      if (mutation.type === 'feature.activation-merge') {
        toggles = { ...toggles, ...mutation.updates };
      }
    });
    const readToggles = vi.fn(async () => ({ ...toggles }));
    const activationService = createFeatureActivationService({
      definitions: [feature],
      mutate,
      readToggles,
    });
    const service = createFeatureLaunchService({
      activationService,
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles,
    });
    const confirmActivation = vi.fn((_message: string) => false);

    await expect(
      service.resolve({
        activateIfDisabled: true,
        confirmActivation,
        featureId: feature.id,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.ACTIVATION_CANCELLED,
    });
    expect(confirmActivation).toHaveBeenCalledOnce();
    expect(confirmActivation.mock.calls[0]?.[0]).toContain(
      'write-launcher (write)',
    );
    expect(mutate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('copies and freezes validated panel input before exposing it to a feature', async () => {
    const feature = createFeature({ id: 'panel-launcher' });
    const service = createService(feature);
    const panelInput = { query: 'SELECT id FROM transaction', recordId: 42 };

    const resolution = await service.resolve({
      featureId: feature.id,
      panelInput,
      url: NETSUITE_URL,
    });

    expect(resolution.context.panelInput).toEqual(panelInput);
    expect(resolution.context.panelInput).not.toBe(panelInput);
    expect(Object.isFrozen(resolution.context.panelInput)).toBe(true);
    panelInput.query = 'changed after launch';
    expect(resolution.context.panelInput?.query).toBe('SELECT id FROM transaction');
  });

  it('rejects invalid panel input before activating or loading a feature', async () => {
    const activate = vi.fn();
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const feature = createFeature({ id: 'disabled-panel-launcher' });
    const service = createFeatureLaunchService({
      activationService: { setFeatureEnabled: activate },
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles: async () => ({ [feature.id]: false }),
    });

    await expect(
      service.resolve({
        activateIfDisabled: true,
        featureId: feature.id,
        panelInput: { unsafe_key: 'must be rejected' },
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.INVALID_PANEL_INPUT,
    });

    const getter = vi.fn(() => 'SELECT secret');
    const accessorInput = {} as Record<string, string>;
    Object.defineProperty(accessorInput, 'query', { enumerable: true, get: getter });
    await expect(
      service.resolve({
        activateIfDisabled: true,
        featureId: feature.id,
        panelInput: accessorInput,
        url: NETSUITE_URL,
      }),
    ).rejects.toMatchObject({
      code: FEATURE_LAUNCH_ERROR_CODES.INVALID_PANEL_INPUT,
    });

    expect(getter).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('rechecks authorization after async reads before attempting activation', async () => {
    const feature = createFeature();
    let signalReadStarted!: () => void;
    const readStarted = new Promise<void>((resolve) => {
      signalReadStarted = resolve;
    });
    let finishRead!: () => void;
    const readGate = new Promise<void>((resolve) => {
      finishRead = resolve;
    });
    const activate = vi.fn();
    const loadEntry = vi.fn(async (): Promise<FeatureEntry> => ({}));
    const service = createFeatureLaunchService({
      activationService: { setFeatureEnabled: activate },
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry,
      readSettings: async () => ({}),
      readToggles: async () => {
        signalReadStarted();
        await readGate;
        return { [feature.id]: false };
      },
    });
    let authorized = true;
    const launch = service.resolve({
      activateIfDisabled: true,
      assertAuthorized() {
        if (!authorized) throw new Error('Authorization changed.');
      },
      featureId: feature.id,
      url: NETSUITE_URL,
    });

    await readStarted;
    authorized = false;
    finishRead();

    await expect(launch).rejects.toThrow('Authorization changed.');
    expect(activate).not.toHaveBeenCalled();
    expect(loadEntry).not.toHaveBeenCalled();
  });
  it('activates a high-risk feature before loading or executing its entry', async () => {
    const events: string[] = [];
    let toggles: FeatureToggles = { 'write-launcher': false };
    const onAction = vi.fn(async () => {
      events.push('action');
    });
    const feature = createFeature({
      id: 'write-launcher',
      load: async () => {
        events.push('load');
        return { onAction };
      },
      riskLevel: 'write',
    });
    const readToggles = vi.fn(async () => ({ ...toggles }));
    const activationService = createFeatureActivationService({
      definitions: [feature],
      mutate: async (mutation) => {
        events.push('activation');
        if (mutation.type === 'feature.activation-merge') {
          toggles = { ...toggles, ...mutation.updates };
        }
      },
      readToggles,
    });
    const service = createFeatureLaunchService({
      activationService,
      features: [feature],
      getBrowserSupport: async () => CHROMIUM_BROWSER,
      loadEntry: async (definition) => definition.load(),
      readSettings: async () => ({}),
      readToggles,
    });

    const resolution = await service.resolve({
      activateIfDisabled: true,
      confirmActivation: () => {
        events.push('consent');
        return true;
      },
      featureId: feature.id,
      url: NETSUITE_URL,
    });

    expect(resolution.activated).toBe(true);
    expect(resolution.activation?.status).toBe('applied');
    expect(events).toEqual(['consent', 'activation', 'load']);
    expect(onAction).not.toHaveBeenCalled();

    await resolution.entry.onAction?.(resolution.context);
    expect(events).toEqual(['consent', 'activation', 'load', 'action']);
  });
});
