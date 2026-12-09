export { defineModule, registerModule, defineLifecycle } from './module-definition';
export type { ModuleDefinitionV1, ModuleStatus, ModuleLoader, ScopedFeatureLifecycle } from './module-definition';
export {
  isModuleSettingValueCompatible,
  validateModuleSettingsContract,
} from './module-settings';
export type {
  ModuleSettingMigration,
  ModuleSettingMigrationOperation,
  ModuleSettingValue,
  ModuleSettingsContractV1,
} from './module-settings';
export type { ContributorProfile, FeatureContext, FeatureEntry, FeaturePanelHelpers, ModuleManifest, RegisteredFeatureDefinition } from '../../core/feature-contract';
export { LifecycleScope } from '../../core/lifecycle-scope';
export type { LifecycleDisposable } from '../../core/lifecycle-scope';
export type { FeatureCreditsDeclaration } from '../governance/types';
