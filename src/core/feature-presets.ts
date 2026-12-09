import type { FeatureSettings, FeatureToggles } from './storage/feature-toggles';
import { isSafeLegacyStorageKey } from './storage/feature-storage-validation';

export interface RolePreset {
  descriptionKey: string;
  icon: string;
  id: string;
  nameKey: string;
  recommendedFeatureIds: readonly string[];
}

export const ROLE_PRESETS: readonly RolePreset[] = [
  {
    id: 'developer-pro',
    nameKey: 'presetDeveloperProName',
    descriptionKey: 'presetDeveloperProDesc',
    icon: 'wrench',
    recommendedFeatureIds: [
      'suiteql-scratchpad-readonly',
      'script-log-exporter',
      'script-log-viewer-ui',
      'rest-log-exporter',
      'script-performance-analyser',
      'code-field-viewer',
      'json-field-inspector',
      'script-analyzer-lite',
      'suitescript-converter',
      'suitescript-module-navigator',
      'field-id-overlay',
      'field-option-inspector',
      'advanced-pdf-formatter-diff',
      'customization-dependency-map',
      'console-module-loader',
      'page-diagnostics',
      'command-palette',
      'quick-search-palette',
    ],
  },
  {
    id: 'supply-chain-ops',
    nameKey: 'presetSupplyChainName',
    descriptionKey: 'presetSupplyChainDesc',
    icon: 'route',
    recommendedFeatureIds: [
      'transaction-journey-map',
      'recursive-bom-tree',
      'stock-lens-hover',
      'external-order-lookup',
      'fixed-sublist-columns',
      'excel-export-styler',
      'visible-table-exporter',
      'saved-search-exporter',
      'line-id-overlay',
      'quick-search-palette',
      'recent-netsuite-pages',
    ],
  },
  {
    id: 'administrator',
    nameKey: 'presetAdminName',
    descriptionKey: 'presetAdminDesc',
    icon: 'shield',
    recommendedFeatureIds: [
      'field-id-overlay',
      'field-highlighter',
      'form-switcher-readonly',
      'role-account-switcher',
      'csv-template-generator',
      'customization-dependency-map',
      'bundle-suiteapp-inventory',
      'system-notes-exporter',
      'required-field-checklist',
      'role-permission-exporter',
      'config-page-exporter',
      'command-palette',
      'quick-search-palette',
    ],
  },
  {
    id: 'lightweight-qol',
    nameKey: 'presetLightweightName',
    descriptionKey: 'presetLightweightDesc',
    icon: 'sparkles',
    recommendedFeatureIds: [
      'quick-search-palette',
      'recent-netsuite-pages',
      'color-theme',
      'fixed-sublist-columns',
      'excel-export-styler',
      'dashboard-portlet-refresher',
      'focus-mode',
      'command-palette',
    ],
  },
  {
    id: 'netsuite-utils',
    nameKey: 'presetNetSuiteUtilsName',
    descriptionKey: 'presetNetSuiteUtilsDesc',
    icon: 'sparkles',
    recommendedFeatureIds: [
      'role-account-switcher',
      'account-badges',
      'account-badge-colors',
      'account-id-display',
      'automated-string-ids',
      'better-page-titles',
      'recent-netsuite-pages',
      'mfa-trust-device',
      'filing-cabinet-upload',
      'file-cabinet-drag-drop',
      'file-cabinet-explorer',
      'fixed-sublist-headers',
      'fixed-sublist-columns',
      'field-id-overlay',
      'field-option-inspector',
      'in-search-preview',
      'session-timeout-notice',
      'presentation-mode',
      'hide-account-info',
      'command-palette',
      'quick-search-palette',
      'nextservice-config-json',
      'dashboard-portlet-refresher',
      'quick-search-creation',
      'record-inspector',
      'record-exporter',
      'script-file-lab',
      'search-formula-autocomplete',
      'suiteql-scratchpad-readonly',
      'workflow-documentation-generator',
      'workflow-field-finder',
    ],
  },
] as const;

export interface RaccoDeckExportConfig {
  exportDate: string;
  settings?: FeatureSettings;
  toggles: FeatureToggles;
  version: string;
}

export function buildExportConfig(
  toggles: FeatureToggles,
  settings?: FeatureSettings,
  version = '0.1.0',
): RaccoDeckExportConfig {
  return {
    exportDate: new Date().toISOString(),
    settings,
    toggles,
    version,
  };
}

export function validateImportConfig(data: unknown): RaccoDeckExportConfig | null {
  try { return parseImportConfig(data); } catch { return null; }
}

/** Version-less legacy files use 0.1.0 only after the same strict structural checks. */
export function parseImportConfig(data: unknown): RaccoDeckExportConfig {
  const record = (value: unknown): value is Record<string, unknown> => !!value
    && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
  if (!record(data) || Object.keys(data).some(key => !['version', 'exportDate', 'toggles', 'settings'].includes(key))) {
    throw new Error('Invalid import configuration object.');
  }
  if (Object.hasOwn(data, 'version') && data.version !== '0.1.0') throw new Error('Unsupported import format version.');
  if (Object.hasOwn(data, 'exportDate') && typeof data.exportDate !== 'string') throw new Error('Invalid import exportDate.');
  if (!record(data.toggles)) throw new Error('Invalid imported toggles.');
  const toggles: FeatureToggles = {};
  for (const [key, value] of Object.entries(data.toggles)) {
    if (!isSafeLegacyStorageKey(key) || typeof value !== 'boolean') throw new Error('Invalid imported toggle.');
    toggles[key] = value;
  }
  let settings: FeatureSettings | undefined;
  if (Object.hasOwn(data, 'settings') && data.settings !== undefined) {
    if (!record(data.settings)) throw new Error('Invalid imported settings.');
    settings = {};
    for (const [id, values] of Object.entries(data.settings)) {
      if (!isSafeLegacyStorageKey(id) || !record(values)) throw new Error('Invalid imported settings owner.');
      const copied: FeatureSettings[string] = {};
      for (const [key, value] of Object.entries(values)) {
        if (!isSafeLegacyStorageKey(key) || !(typeof value === 'string' || typeof value === 'boolean'
          || (typeof value === 'number' && Number.isFinite(value)))) throw new Error('Invalid imported setting value.');
        copied[key] = value;
      }
      settings[id] = copied;
    }
  }
  if (new TextEncoder().encode(JSON.stringify(data)).length > 1_000_000) throw new Error('Import configuration exceeds size limit.');
  return { version: '0.1.0', exportDate: typeof data.exportDate === 'string' ? data.exportDate : new Date().toISOString(), toggles,
    ...(settings === undefined ? {} : { settings }) };
}

/** UI intent only. The background previews actual dependency/default effects. */
export function buildRolePresetUpdates(presetId: string,
  definitions: readonly import('./feature-activation-policy').FeatureActivationDefinition[],
  supportedIds: ReadonlySet<string>): FeatureToggles {
  const preset = ROLE_PRESETS.find(candidate => candidate.id === presetId);
  if (!preset) throw new Error('Unknown role preset.');
  const target = new Set(preset.recommendedFeatureIds);
  return Object.fromEntries(definitions.filter(definition => supportedIds.has(definition.id))
    .map(definition => [definition.id, target.has(definition.id)]));
}
