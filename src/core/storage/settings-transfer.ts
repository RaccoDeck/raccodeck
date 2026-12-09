import { browser } from 'wxt/browser';
import {
  replaceFeatureStateWithActivationPolicy,
  type FeatureActivationOptions,
  type FeatureActivationResult,
} from '../feature-activation-service';
import { sha256Hex16 } from '../security/hash';
import type { FeatureSettings, FeatureToggles } from './feature-toggles';

export const SETTINGS_TRANSFER_SCHEMA = 1;
export const SETTINGS_TRANSFER_MAX_BYTES = 1_000_000;
export const SETTINGS_TRANSFER_PRODUCT = 'raccodeck';
const LEGACY_SETTINGS_TRANSFER_PRODUCT = 'netsuite-powertoys';

export interface RaccoDeckSettingsTransferBundle {
  exportedAt: string;
  featureSettings: FeatureSettings;
  featureToggles: FeatureToggles;
  // Preserve the accepted import identity so historical checksums remain stable.
  // New exports always use SETTINGS_TRANSFER_PRODUCT.
  product: typeof SETTINGS_TRANSFER_PRODUCT | typeof LEGACY_SETTINGS_TRANSFER_PRODUCT;
  schemaVersion: typeof SETTINGS_TRANSFER_SCHEMA;
}

export interface ParsedSettingsTransfer {
  bundle: RaccoDeckSettingsTransferBundle;
  hash: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeBooleanMap(value: unknown): FeatureToggles {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, setting]) => typeof key === 'string' && typeof setting === 'boolean')
      .map(([key, setting]) => [key, Boolean(setting)]),
  );
}

function sanitizeFeatureSettings(value: unknown): FeatureSettings {
  if (!isPlainObject(value)) return {};
  const result: FeatureSettings = {};

  for (const [featureId, settings] of Object.entries(value)) {
    if (!isPlainObject(settings)) continue;

    const safeEntries = Object.entries(settings).filter((entry): entry is [string, string | number | boolean] => {
      const setting = entry[1];
      return typeof setting === 'string' || typeof setting === 'number' || typeof setting === 'boolean';
    });
    const safeSettings = Object.fromEntries(safeEntries);
    if (Object.keys(safeSettings).length) {
      result[featureId] = safeSettings;
    }
  }

  return result;
}

function validateFeatureToggles(value: unknown): FeatureToggles {
  if (!isPlainObject(value)) {
    throw new Error('Settings import featureToggles must be an object.');
  }

  const result: FeatureToggles = {};
  for (const [featureId, enabled] of Object.entries(value)) {
    if (typeof enabled !== 'boolean') {
      throw new Error(`Settings import featureToggles.${featureId} must be a boolean.`);
    }
    result[featureId] = enabled;
  }
  return result;
}

function validateFeatureSettings(value: unknown): FeatureSettings {
  if (!isPlainObject(value)) {
    throw new Error('Settings import featureSettings must be an object.');
  }

  const result: FeatureSettings = {};
  for (const [featureId, settings] of Object.entries(value)) {
    if (!isPlainObject(settings)) {
      throw new Error(`Settings import featureSettings.${featureId} must be an object.`);
    }

    result[featureId] = {};
    for (const [settingKey, settingValue] of Object.entries(settings)) {
      if (typeof settingValue !== 'string' && typeof settingValue !== 'number' && typeof settingValue !== 'boolean') {
        throw new Error(`Settings import featureSettings.${featureId}.${settingKey} must be a string, number, or boolean.`);
      }
      result[featureId][settingKey] = settingValue;
    }
  }
  return result;
}

export function hashSettingsTransferPayload(text: string): string {
  return sha256Hex16(text);
}

function stableJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJson);
  if (!isPlainObject(value)) return value;

  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableJson(value[key])]));
}

export function serializeSettingsTransferBundle(bundle: RaccoDeckSettingsTransferBundle): string {
  return JSON.stringify(stableJson(bundle), null, 2);
}

export async function exportRaccoDeckSettingsTransfer(now = new Date()): Promise<ParsedSettingsTransfer> {
  const result = await browser.storage.local.get(['featureToggles', 'featureSettings'] as any);
  const bundle: RaccoDeckSettingsTransferBundle = {
    exportedAt: now.toISOString(),
    featureSettings: sanitizeFeatureSettings((result as any)?.featureSettings),
    featureToggles: sanitizeBooleanMap((result as any)?.featureToggles),
    product: SETTINGS_TRANSFER_PRODUCT,
    schemaVersion: SETTINGS_TRANSFER_SCHEMA,
  };
  const text = serializeSettingsTransferBundle(bundle);
  if (new TextEncoder().encode(text).byteLength > SETTINGS_TRANSFER_MAX_BYTES) {
    throw new Error(`Settings export exceeds ${SETTINGS_TRANSFER_MAX_BYTES} bytes.`);
  }
  return { bundle, hash: hashSettingsTransferPayload(text) };
}

export function parseRaccoDeckSettingsTransfer(text: string): ParsedSettingsTransfer {
  if (new TextEncoder().encode(text).byteLength > SETTINGS_TRANSFER_MAX_BYTES) {
    throw new Error(`Settings import exceeds ${SETTINGS_TRANSFER_MAX_BYTES} bytes.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Settings JSON is invalid.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Settings import must be a JSON object.');
  }

  if (parsed.product !== SETTINGS_TRANSFER_PRODUCT && parsed.product !== LEGACY_SETTINGS_TRANSFER_PRODUCT) {
    throw new Error('Settings import product must be raccodeck or the legacy netsuite-powertoys format.');
  }

  if (parsed.schemaVersion !== SETTINGS_TRANSFER_SCHEMA) {
    throw new Error(`Settings import schemaVersion must be ${SETTINGS_TRANSFER_SCHEMA}.`);
  }

  if (typeof parsed.exportedAt !== 'string') {
    throw new Error('Settings import exportedAt must be a string.');
  }

  const bundle: RaccoDeckSettingsTransferBundle = {
    exportedAt: parsed.exportedAt,
    featureSettings: validateFeatureSettings(parsed.featureSettings),
    featureToggles: validateFeatureToggles(parsed.featureToggles),
    product: parsed.product,
    schemaVersion: SETTINGS_TRANSFER_SCHEMA,
  };
  const canonical = serializeSettingsTransferBundle(bundle);
  return { bundle, hash: hashSettingsTransferPayload(canonical) };
}

export async function importRaccoDeckSettingsTransfer(
  bundle: RaccoDeckSettingsTransferBundle,
  options: FeatureActivationOptions = {},
): Promise<FeatureActivationResult> {
  return replaceFeatureStateWithActivationPolicy({
    featureSettings: bundle.featureSettings,
    featureToggles: bundle.featureToggles,
  }, options);
}
