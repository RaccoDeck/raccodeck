export const orphanModuleIds = [
  'csv-response-viewer',
  'filing-cabinet-upload',
  'load-n-module',
  'more-record-actions',
  'quick-load-record',
  'quick-search-creation',
  'record-to-console',
  'saved-search-templates',
  'search-formula-autocomplete',
  'suitelet-actions',
  'wf-coloured-transitions',
  'workflow',
] as const;

export const legacyFusionModuleIds = [
  'account-switcher-collapse',
  'account-switcher-grouping',
  'advanced-pdf-editor-enhancements',
  'coloured-field-groups',
  'fixed-sublist-column',
  'fixed-tabs',
  'saved-search-split-view',
  'script-upload',
  'role-finder',
  'smaller-dropdown-options',
  'smaller-navigation-options',
  'smaller-sublist-headers',
  'wf-coloured-transitions',
  'workflow',
  'workflow-searcher',
] as const;

export type OrphanModuleId = (typeof orphanModuleIds)[number];
export type LegacyFusionModuleId = (typeof legacyFusionModuleIds)[number];
export type ModuleParityLedgerId = OrphanModuleId | LegacyFusionModuleId;
export type ModuleParityClassification = 'accidental-orphan' | 'legacy-fusion';
export type ModuleParityStatus =
  | 'parity-validated'
  | 'registered-secured'
  | 'uat-pending';
/**
 * Describes catalog exposure only. Every ledger entry still resolves to a
 * checked-in legacy manifest/source until a separate source-removal change is
 * explicitly approved.
 *
 * `hidden-by-owner` means the legacy toggle is absent from the catalog because
 * its canonical owner currently absorbs it, while live parity evidence still
 * blocks retirement. `retired` is reserved for validated parity.
 */
export type ModuleParityCatalogState =
  | 'registered'
  | 'hidden-by-owner'
  | 'retired';
export type ModuleParityRetirementStatus =
  | 'not-applicable'
  | 'retirement-authorized'
  | 'retirement-blocked';
export type ModuleParityFusionDomain =
  | 'advanced-pdf'
  | 'form-sublist-ergonomics'
  | 'role-account-switcher'
  | 'saved-search'
  | 'script-upload'
  | 'workflow';
export type ModuleParityUatRequirement =
  | 'advanced-pdf-authenticated-live-parity'
  | 'form-sublist-authenticated-live-parity'
  | 'role-account-switcher-authenticated-live-parity'
  | 'saved-search-authenticated-live-parity'
  | 'workflow-authenticated-live-parity';

export const moduleParityValidationTestIds = [
  'advanced-pdf-power-tools',
  'contextual-actions-toolbar',
  'csv-import-status-exporter',
  'feature-defaults-migration',
  'form-sublist-ergonomics-fusion',
  'native-script-file-drop',
  'orphan-modules-secure',
  'page-bridge',
  'record-direct-navigator',
  'role-account-switcher-model',
  'saved-search-preview-fusion',
  'saved-search-templates',
  'script-upload-retired',
  'suitelet-context-actions',
  'workflow-explorer-fusion',
] as const;

export type ModuleParityValidationTestId =
  (typeof moduleParityValidationTestIds)[number];

export type ModuleParityOwnerId =
  | 'advanced-pdf-template-documenter'
  | 'console-module-loader'
  | 'contextual-actions-toolbar'
  | 'csv-import-status-exporter'
  | 'filing-cabinet-upload'
  | 'fixed-sublist-headers'
  | 'in-search-preview'
  | 'quick-search-creation'
  | 'record-direct-navigator'
  | 'role-account-switcher'
  | 'saved-search-exporter'
  | 'script-file-lab'
  | 'search-formula-autocomplete'
  | 'suitelet-context-panel'
  | 'workflow-field-finder';

interface ModuleParityLedgerEntryBase {
  classifications: readonly ModuleParityClassification[];
  fusionDomain?: ModuleParityFusionDomain;
  ownerId: ModuleParityOwnerId;
  validationTests: readonly ModuleParityValidationTestId[];
}

export type ModuleParityLedgerEntry = ModuleParityLedgerEntryBase & (
  | {
      catalogState: 'registered';
      requiredUat?: never;
      retirementStatus: 'not-applicable';
      status: 'registered-secured';
    }
  | {
      catalogState: 'hidden-by-owner';
      requiredUat: ModuleParityUatRequirement;
      retirementStatus: 'retirement-blocked';
      status: 'uat-pending';
    }
  | {
      catalogState: 'retired';
      requiredUat?: never;
      retirementStatus: 'retirement-authorized';
      status: 'parity-validated';
    }
);

export const moduleParityLedger = {
  'account-switcher-collapse': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'role-account-switcher',
    ownerId: 'role-account-switcher',
    requiredUat: 'role-account-switcher-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['role-account-switcher-model', 'feature-defaults-migration'],
  },
  'account-switcher-grouping': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'role-account-switcher',
    ownerId: 'role-account-switcher',
    requiredUat: 'role-account-switcher-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['role-account-switcher-model', 'feature-defaults-migration'],
  },
  'advanced-pdf-editor-enhancements': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'advanced-pdf',
    ownerId: 'advanced-pdf-template-documenter',
    requiredUat: 'advanced-pdf-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['advanced-pdf-power-tools', 'feature-defaults-migration'],
  },
  'coloured-field-groups': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'csv-response-viewer': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'csv-import-status-exporter',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['csv-import-status-exporter'],
  },
  'filing-cabinet-upload': {
    catalogState: 'registered',
    classifications: ['accidental-orphan'],
    ownerId: 'filing-cabinet-upload',
    retirementStatus: 'not-applicable',
    status: 'registered-secured',
    validationTests: ['orphan-modules-secure'],
  },
  'fixed-sublist-column': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'fixed-tabs': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'load-n-module': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'console-module-loader',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['page-bridge'],
  },
  'more-record-actions': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'contextual-actions-toolbar',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['contextual-actions-toolbar'],
  },
  'quick-load-record': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'record-direct-navigator',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['record-direct-navigator'],
  },
  'quick-search-creation': {
    catalogState: 'registered',
    classifications: ['accidental-orphan'],
    ownerId: 'quick-search-creation',
    retirementStatus: 'not-applicable',
    status: 'registered-secured',
    validationTests: ['orphan-modules-secure'],
  },
  'record-to-console': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'console-module-loader',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['page-bridge'],
  },
  'saved-search-split-view': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'saved-search',
    ownerId: 'in-search-preview',
    requiredUat: 'saved-search-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['saved-search-preview-fusion', 'feature-defaults-migration'],
  },
  'saved-search-templates': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'saved-search-exporter',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['saved-search-templates'],
  },
  'role-finder': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'role-account-switcher',
    ownerId: 'role-account-switcher',
    requiredUat: 'role-account-switcher-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['role-account-switcher-model', 'feature-defaults-migration'],
  },
  'script-upload': {
    catalogState: 'retired',
    classifications: ['legacy-fusion'],
    fusionDomain: 'script-upload',
    ownerId: 'script-file-lab',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: [
      'native-script-file-drop',
      'script-upload-retired',
      'feature-defaults-migration',
    ],
  },
  'search-formula-autocomplete': {
    catalogState: 'registered',
    classifications: ['accidental-orphan'],
    ownerId: 'search-formula-autocomplete',
    retirementStatus: 'not-applicable',
    status: 'registered-secured',
    validationTests: ['orphan-modules-secure'],
  },
  'smaller-dropdown-options': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'smaller-navigation-options': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'smaller-sublist-headers': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'form-sublist-ergonomics',
    ownerId: 'fixed-sublist-headers',
    requiredUat: 'form-sublist-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['form-sublist-ergonomics-fusion', 'feature-defaults-migration'],
  },
  'suitelet-actions': {
    catalogState: 'retired',
    classifications: ['accidental-orphan'],
    ownerId: 'suitelet-context-panel',
    retirementStatus: 'retirement-authorized',
    status: 'parity-validated',
    validationTests: ['suitelet-context-actions', 'page-bridge'],
  },
  'wf-coloured-transitions': {
    catalogState: 'hidden-by-owner',
    classifications: ['accidental-orphan', 'legacy-fusion'],
    fusionDomain: 'workflow',
    ownerId: 'workflow-field-finder',
    requiredUat: 'workflow-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['workflow-explorer-fusion'],
  },
  workflow: {
    catalogState: 'hidden-by-owner',
    classifications: ['accidental-orphan', 'legacy-fusion'],
    fusionDomain: 'workflow',
    ownerId: 'workflow-field-finder',
    requiredUat: 'workflow-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['workflow-explorer-fusion'],
  },
  'workflow-searcher': {
    catalogState: 'hidden-by-owner',
    classifications: ['legacy-fusion'],
    fusionDomain: 'workflow',
    ownerId: 'workflow-field-finder',
    requiredUat: 'workflow-authenticated-live-parity',
    retirementStatus: 'retirement-blocked',
    status: 'uat-pending',
    validationTests: ['workflow-explorer-fusion'],
  },
} as const satisfies Record<ModuleParityLedgerId, ModuleParityLedgerEntry>;
