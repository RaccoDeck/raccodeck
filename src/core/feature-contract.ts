import type { LifecycleScope } from './lifecycle-scope';

import type { SourceCreditReference } from './source-credit-contract';
import type {
  NetSuiteUiCapability,
  NetSuiteUiSupportStatus,
  SupportedNetSuiteUiMode,
} from './netsuite/ui-support';
import type { NetSuiteUiAdapter } from './netsuite/ui-adapter';
import type { IconName } from './icons/icon-registry';
import type { EffectiveFeatureState, FeatureStateReason } from '../platform/runtime/feature-state';
import type { NetSuitePageContext } from '../platform/netsuite/page-context';

export type FeatureType = 'auto' | 'manual';
export type FeatureRuntime = 'content' | 'background' | 'both';
export type FeatureFrameSupport = 'top' | 'all';
export type FeatureRiskLevel = 'read' | 'export' | 'write' | 'destructive' | 'debug' | 'session';
export type ManagedOptionalPermission = 'contextMenus' | 'tabGroups';
export type FeatureGroupKey =
  | 'core-surfaces'
  | 'ui-enhancements'
  | 'qol'
  | 'record-editing'
  | 'record-viewing'
  | 'developer-tools'
  | 'file-cabinet'
  | 'saved-searches'
  | 'navigation'
  | 'experimental';
export type FeatureSurface = 'launcher' | 'inline' | 'options' | 'background';
/**
 * Declares how a content feature owns its visual surface.  Extension UI is
 * isolated by default; native bridges are the deliberately narrow exception
 * for NetSuite-owned controls.
 */
export type UiIsolationContract =
  | 'shadow'
  | 'shadow-with-native-bridge'
  | 'native-bridge'
  | 'document-theme';
export type FeatureIconKey = IconName;
export type FeatureLicense = 'MIT' | 'Apache-2.0' | 'MPL-2.0' | 'Proprietary' | string;
export type FundingPlatform =
  | 'buy-me-a-coffee'
  | 'github-sponsors'
  | 'ko-fi'
  | 'open-collective'
  | 'patreon'
  | 'polar'
  | 'custom'
  | string;
export type NetSuiteApi =
  | 'dom'
  | 'url'
  | 'page-context'
  | 'rest'
  | 'suiteql'
  | 'nlapi'
  | 'N/currentRecord'
  | 'N/runtime'
  | 'N/file'
  | 'N/record'
  | 'N/search'
  | 'N/query'
  | 'N/url';

export type FeatureSettingControlType = 'toggle' | 'text' | 'number' | 'select' | 'textarea';

export interface FeatureSettingOption {
  value: string;
  labelKey: string;
}

export interface FeatureSettingDefinition {
  key: string;
  labelKey: string;
  descriptionKey?: string;
  control: FeatureSettingControlType;
  defaultValue?: string | number | boolean;
  options?: readonly FeatureSettingOption[];
}

export interface FeatureContext {
  url: string;
  frame?: {
    isTopFrame: boolean;
  };
  manifest?: ModuleManifest;
  panelInput?: Readonly<Record<string, string | number | boolean>>;
  revokedPermissions?: readonly ManagedOptionalPermission[];
  scope?: LifecycleScope;
  settings?: Record<string, string | number | boolean>;
  uiAdapter?: NetSuiteUiAdapter;
  pageContext?: NetSuitePageContext;
  /** Report applicability without exposing host data or raw errors to diagnostics. */
  reportState?: (state: EffectiveFeatureState, reason?: FeatureStateReason) => void;
}

export interface FeaturePanelOpenOptions {
  panelInput?: Readonly<Record<string, string | number | boolean>>;
}

export interface FeaturePanelStatus {
  iconKey?: IconName;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  text: string;
}

export interface FeaturePanelHelpers {
  close: () => void;
  openFeature: (featureId: string, options?: FeaturePanelOpenOptions) => Promise<void>;
  setBusy: (busy: boolean) => void;
  /** Request the shell's larger workspace for the lifetime of the current panel. */
  setExpanded?: (expanded: boolean) => void;
  /** Veto a user-requested close/replacement. Revocation still disposes immediately. */
  setBeforeLeave?: (guard: ((reason: 'close' | 'replace') => boolean | Promise<boolean>) | undefined) => void;
  setStatus: (status: FeaturePanelStatus | string) => void;
}

export type RenderFeaturePanel = (
  container: HTMLElement,
  context: FeatureContext,
  helpers: FeaturePanelHelpers,
) => Promise<void> | void;

export interface BrowserSupport {
  chromium: boolean;
  firefox: boolean;
  safari: boolean;
}

export interface FundingLink {
  label: string;
  url: string;
  platform?: FundingPlatform;
}

export type ContributorLinkType =
  | 'website'
  | 'git'
  | 'github'
  | 'gitlab'
  | 'linkedin'
  | 'documentation'
  | 'buy-me-a-coffee'
  | 'github-sponsors'
  | 'ko-fi'
  | 'open-collective'
  | 'patreon'
  | 'polar'
  | 'custom'
  | string;

export interface ContributorLink {
  label: string;
  url: string;
  type?: ContributorLinkType;
}

export interface ContributorProfile {
  name: string;
  role?: string;
  email?: string;
  website?: string;
  git?: string;
  github?: string;
  links?: readonly ContributorLink[];
  funding?: readonly FundingLink[];
}

export interface FeatureEntry {
  onEnable?: (context: FeatureContext) => Promise<void> | void;
  onDisable?: (context: FeatureContext) => Promise<void> | void;
  onPageLoad?: (context: FeatureContext) => Promise<void> | void;
  onAction?: (context: FeatureContext) => Promise<void> | void;
  renderPanel?: RenderFeaturePanel;
}

export interface ModuleManifest {
  id: string;
  version: string;
  author: string;
  license: FeatureLicense;
  nameKey: string;
  descriptionKey: string;
  categoryKey: string;
  experimental?: boolean;
  groupKey?: FeatureGroupKey;
  iconKey?: FeatureIconKey;
  keywords?: readonly string[];
  pack?: string;
  recommended?: boolean;
  surface?: FeatureSurface;
  /** Required for every feature that injects document-scoped CSS. */
  uiIsolation?: UiIsolationContract;
  /** Maximum justified native CSS overrides; omitted when no override is needed. */
  nativeImportantBudget?: number;
  /** Why the remaining native !important declarations are required. */
  nativeImportantJustification?: string;
  type: FeatureType;
  runtime: FeatureRuntime;
  /**
   * Opts a manual content feature into persistent page work. Manual features
   * without this flag are imported only when the user launches them.
   */
  contentLifecycle?: boolean;
  frameSupport?: FeatureFrameSupport;
  defaultEnabled: boolean;
  riskLevel: FeatureRiskLevel;
  netSuiteApis: readonly NetSuiteApi[];
  uiSupport?: Partial<Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>>;
  requiredUiCapabilities?: readonly NetSuiteUiCapability[];
  browserSupport: BrowserSupport;
  cleanupRequired: boolean;
  settings?: readonly FeatureSettingDefinition[];
  contributors?: readonly ContributorProfile[];
  inspirations?: readonly SourceCreditReference[];
  funding?: readonly FundingLink[];
  matchPatterns?: readonly string[];
  requiredPermissions?: readonly string[];
  optionalPermissions?: readonly ManagedOptionalPermission[];
  /**
   * Features that must be enabled for this feature to expose its primary UI.
   * The options UI offers to enable these entry points in the same explicit
   * activation decision; they are never silently enabled by defaults.
   */
  requiredFeatureIds?: readonly string[];
}

export interface RegisteredFeatureDefinition extends ModuleManifest {
  contributors: readonly ContributorProfile[];
  experimental: boolean;
  groupKey: FeatureGroupKey;
  iconKey: FeatureIconKey;
  inspirations: readonly SourceCreditReference[];
  keywords: readonly string[];
  load: () => Promise<FeatureEntry>;
  recommended: boolean;
  surface: FeatureSurface;
}

export interface FeatureDefinition extends FeatureEntry {
  id: string;
  nameKey: string;
  descriptionKey: string;
  categoryKey: string;
  type: FeatureType;
  runtime?: FeatureRuntime;
  defaultEnabled?: boolean;
  settings?: FeatureSettingDefinition[];
  matchPatterns?: string[];
  supports?: Partial<BrowserSupport>;
  requiredPermissions?: string[];
  optionalPermissions?: ManagedOptionalPermission[];
}
