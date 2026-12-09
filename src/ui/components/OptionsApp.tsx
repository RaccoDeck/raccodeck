import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bolt,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Code,
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  GitBranch,
  Globe2,
  HeartHandshake,
  Layers,
  Link2,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Save,
  Sparkles,
  Star,
  Store,
  Table,
  Trash2,
  Upload,
  Users,
  Wrench,
} from '../icons';
import { browser } from 'wxt/browser';
import { getBrowserSupport, isFeatureSupported } from '../../core/browser/capabilities';
import { formatStoreCount, getChromeWebStoreMetadata } from '../../core/chrome-web-store-metadata';
import {
  buildContributorSummaries,
  getFeatureContributors,
  getSafeContributorEmail,
  getSafeContributorLinks,
} from '../../core/contributors';
import { getDomainGuidesForFeature } from '../../core/domain-guides';
import type { BrowserSupport, FeatureGroupKey, RegisteredFeatureDefinition } from '../../core/feature-contract';
import {
  buildFeatureGuide,
  buildFeatureGuides,
  getUatStepsForStyle,
  type FeatureGuide,
  type NetSuiteUiStyle,
} from '../../core/feature-guides';
import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { featureRegistry } from '../../core/feature-registry';
import {
  applyFeatureToggleUpdatesFromUserGesture,
  previewFeaturePreset,
  previewFeaturePresetRestore,
  applyFeaturePresetFromUserGesture,
  previewPreferencesImport, previewPreferencesImportRestore, applyPreferencesImportFromUserGesture,
  setFeatureEnabledFromUserGesture,
} from '../../core/feature-activation-service';
import {
  ROLE_PRESETS,
  buildExportConfig,
  validateImportConfig,
  type RolePreset,
  type RaccoDeckExportConfig,
} from '../../core/feature-presets';
import type { FeaturePresetPreview, FeaturePresetCommit } from '../../core/messaging/feature-storage-mutations';
import type { PreferencesImportPreview } from '../../core/messaging/feature-storage-mutations';
import { PreferencesImportPanel, type PreferencesImportReview, type PreferencesImportOutcome,
  type PreferencesImportPanelState } from './PreferencesImportPanel';
import { Theme3WaySwitch } from './Theme3WaySwitch';
import { getSafeFundingLinks } from '../../core/funding';
import { bundledGuideScreenshots, type GuideScreenshotAsset } from '../../core/guide-screenshots';
import {
  buildSourceCreditSummaries,
  getFeatureSourceCredits,
  getSafeSourceCreditLinks,
  getSourceCreditEmails,
  SOURCE_CREDIT_VISIBLE_LIMIT,
} from '../../core/source-credits';
import {
  getFeaturePreferencesSnapshot,
  getResolvedFeatureSettings,
  isFeatureEnabled,
  resetFeatureSettings,
  setFeatureSetting,
  subscribeToFeatureStorage,
  type FeatureSettingValue,
  type FeatureSettings,
  type FeatureToggles,
} from '../../core/storage/feature-toggles';
import {
  builtInColorThemes,
  COLOR_THEME_SURFACE_GROUPS,
  COLOR_THEME_TOKEN_KEYS,
  createCustomColorThemeId,
  resolveColorTheme,
  type CustomColorTheme,
  type ResolvedColorTheme,
} from '../../modules/color-theme/theme-registry';
import {
  deleteCustomColorTheme,
  exportColorThemes,
  getColorThemeLibrary,
  importColorThemes,
  saveCustomColorTheme,
} from '../../modules/color-theme/theme-storage';
import {
  ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  createDefaultAccountSwitcherGroupingConfig,
  getBucketDisplayMode,
  normalizeAccountAliasKey,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
  type AccountSwitcherGroupingBucketDisplayMode,
  type AccountSwitcherGroupingConfigV1,
} from '../../modules/account-switcher-grouping/config';
import {
  normalizeRoleAccountSwitcherAccountCatalog,
  ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY,
} from '../../modules/role-account-switcher/account-catalog';
import {
  hasTabGroupingRepairChanges,
  TAB_GROUPING_REPAIR_MESSAGE,
  TAB_GROUPING_REPAIR_SOURCE,
  type TabGroupingRepairPreview,
  type TabGroupingRepairResponse,
} from '../../modules/tab-grouping/repair-contract';
import { readTabGroupingRepairContext, requestTabGroupingRepair, tabGroupingRepairFailureMessageKey } from '../../modules/tab-grouping/repair-client';
import { FeatureIcon, RaccoDeckIcon } from '../feature-icons';
import { featureGroupLabel, featureRiskLabel, featureSurfaceLabel } from '../feature-labels';
import { setLocalePreference, t, translate, translatePlural, type MessageKey, type MessageParameters, type PluralMessageKeys } from '../i18n';
import { useLocale } from '../locale-react';
import { groupOptionsFeatures, sortOptionsFeatures } from '../options-feature-catalog';
import { ModuleCreditDetails, ModuleCreditOverview } from './ModuleCredits';
import { RedwoodButton, RedwoodField, RedwoodStatus } from './RedwoodPrimitives';

type OwnedShellStatus = string
  | { key: MessageKey; params?: MessageParameters }
  | { keys: PluralMessageKeys; count: number; params?: MessageParameters };

function ownedShellStatusText(status: OwnedShellStatus): string {
  if (typeof status === 'string') return status;
  if ('keys' in status) return translatePlural(status.keys, status.count, { params: status.params });
  return translate(status.key, { params: status.params });
}

type FilterKey = 'all' | 'enabled' | 'manual' | 'auto' | 'read' | 'export' | 'experimental';
type SectionKey = 'overview' | 'guide' | 'modules' | 'contributors' | 'experimental';
type FundingAnchorProps = {
  className?: string;
  'data-testid'?: string;
  label: string;
  platform?: string;
  url: string;
};

const filterKeys: readonly FilterKey[] = ['all', 'enabled', 'manual', 'auto', 'read', 'export', 'experimental'];
const filterMessageKeys = {
  all: 'optionsFilterAll',
  enabled: 'optionsFilterEnabled',
  manual: 'optionsFilterManual',
  auto: 'optionsFilterAutomatic',
  read: 'optionsFilterReadOnly',
  export: 'optionsFilterExport',
  experimental: 'optionsFilterExperimental',
} as const;

function filterLabel(filter: FilterKey): string {
  return translate(filterMessageKeys[filter]);
}
function exportJsonFile(filename: string, payload: unknown): void {
  const text = JSON.stringify(payload, null, 2);
  const blob = new Blob([text], { type: 'application/json' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function initialSection(): SectionKey {
  const hash = window.location.hash.replace('#', '');
  if (['overview', 'guide', 'modules', 'contributors', 'experimental'].includes(hash)) return hash as SectionKey;
  return 'modules';
}

function isDeveloperSection(section: SectionKey): boolean {
  return section === 'guide' || section === 'contributors' || section === 'experimental';
}

function setHash(section: SectionKey): void {
  history.replaceState(null, '', `#${section}`);
}

function matchesFilter(feature: RegisteredFeatureDefinition, filter: FilterKey, enabled: boolean): boolean {
  switch (filter) {
    case 'enabled':
      return enabled;
    case 'manual':
      return feature.type === 'manual';
    case 'auto':
      return feature.type === 'auto';
    case 'read':
      return feature.riskLevel === 'read';
    case 'export':
      return feature.riskLevel === 'export';
    case 'experimental':
      return feature.experimental;
    case 'all':
    default:
      return true;
  }
}

function matchesSearch(feature: RegisteredFeatureDefinition, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [
    feature.id,
    t(feature.nameKey, feature.id),
    t(feature.descriptionKey, ''),
    featureGroupLabel(feature.groupKey),
    feature.riskLevel,
    feature.surface,
    ...feature.keywords,
  ]
    .join(' ')
    .toLowerCase()
    .includes(normalized);
}

function isBulkTogglableFeature(
  feature: RegisteredFeatureDefinition,
  browserSupport: BrowserSupport | null,
): boolean {
  return Boolean(browserSupport && isFeatureSupported(feature.browserSupport, browserSupport));
}

function getBulkTogglableFeatures(
  features: readonly RegisteredFeatureDefinition[],
  browserSupport: BrowserSupport | null,
): RegisteredFeatureDefinition[] {
  return features.filter((feature) => isBulkTogglableFeature(feature, browserSupport));
}

function getBulkProtectedCount(
  features: readonly RegisteredFeatureDefinition[],
  browserSupport: BrowserSupport | null,
): number {
  return features.filter((feature) => !isBulkTogglableFeature(feature, browserSupport)).length;
}

function getBulkSwitchState(
  features: readonly RegisteredFeatureDefinition[],
  toggles: FeatureToggles,
  browserSupport: BrowserSupport | null,
) {
  const togglableFeatures = getBulkTogglableFeatures(features, browserSupport);
  const enabledCount = togglableFeatures.filter((feature) => isFeatureEnabled(feature, toggles)).length;
  const totalCount = togglableFeatures.length;
  const protectedCount = getBulkProtectedCount(features, browserSupport);
  return {
    allEnabled: totalCount > 0 && enabledCount === totalCount,
    enabledCount,
    protectedCount,
    stateText: enabledCount > 0 && enabledCount < totalCount ? translate('commonMixed') : undefined,
    totalCount,
  };
}

function buildBulkToggleUpdates(
  features: readonly RegisteredFeatureDefinition[],
  enabled: boolean,
  browserSupport: BrowserSupport,
): FeatureToggles {
  return Object.fromEntries(
    getBulkTogglableFeatures(features, browserSupport).map((feature) => [feature.id, enabled]),
  );
}

function getDependentFeatures(
  featureId: string,
  features: readonly RegisteredFeatureDefinition[],
): RegisteredFeatureDefinition[] {
  const featuresById = new Map(features.map((feature) => [feature.id, feature]));

  const dependsOn = (candidate: RegisteredFeatureDefinition, targetId: string, visited: Set<string>): boolean => {
    if (visited.has(candidate.id)) return false;
    visited.add(candidate.id);

    return (candidate.requiredFeatureIds ?? []).some((requiredId) => {
      if (requiredId === targetId) return true;
      const requiredFeature = featuresById.get(requiredId);
      return requiredFeature ? dependsOn(requiredFeature, targetId, visited) : false;
    });
  };

  return features.filter((candidate) =>
    candidate.id !== featureId
    && dependsOn(candidate, featureId, new Set()),
  );
}

const PreferenceReadContext = createContext<{ ready: boolean; verified: boolean; isCurrent: () => boolean }>({ ready: false, verified: false, isCurrent: () => false });

export function OptionsApp() {
  const locale = useLocale();
  const [browserSupport, setBrowserSupport] = useState<BrowserSupport | null>(null);
  const [toggles, setToggles] = useState<FeatureToggles>({});
  const [settings, setSettings] = useState<FeatureSettings>({});
  const [preferencePhase, setPreferencePhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [preferenceVerified, setPreferenceVerified] = useState(false);
  const [retryRead, setRetryRead] = useState(0);
  const preferenceVersion = useRef(0);
  const preferencesReady = useRef(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [section, setSection] = useState<SectionKey>(initialSection);
  const [developerNavigationOpen, setDeveloperNavigationOpen] = useState(() => isDeveloperSection(initialSection()));
  const [guideFeatureId, setGuideFeatureId] = useState('command-palette');
  // Guide working values belong to this Options page, including section round trips.
  const [guideQuery, setGuideQuery] = useState('');
  const [selectedPersona, setSelectedPersona] = useState<string>('all');
  const [selectedUiStyle, setSelectedUiStyle] = useState<NetSuiteUiStyle>('all');
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [languageBusy, setLanguageBusy] = useState(false);
  const [languageSaveFailed, setLanguageSaveFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void getBrowserSupport().then((support) => {
      if (active) setBrowserSupport(support);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshPreferences = async () => {
      const readVersion = ++preferenceVersion.current;
      preferencesReady.current = false;
      setPreferencePhase('loading');
      try {
        const snapshot = await getFeaturePreferencesSnapshot();
        if (!active || readVersion !== preferenceVersion.current) return;
        setToggles(snapshot.toggles);
        setSettings(snapshot.settings);
        setPreferenceVerified(true);
        preferencesReady.current = true;
        setPreferencePhase('ready');
      } catch {
        if (active && readVersion === preferenceVersion.current) setPreferencePhase('error');
      }
    };
    const unsubscribe = subscribeToFeatureStorage(({ settingsChanged, togglesChanged }) => {
      if (togglesChanged || settingsChanged) void refreshPreferences();
    });
    void refreshPreferences();

    return () => {
      active = false;
      preferenceVersion.current += 1;
      preferencesReady.current = false;
      unsubscribe();
    };
  }, [retryRead]);

  const guides = useMemo(() => buildFeatureGuides(featureRegistry, locale.language), [locale.language]);
  const contributorSummaries = useMemo(() => buildContributorSummaries(featureRegistry), []);
  const sourceCreditSummaries = useMemo(() => buildSourceCreditSummaries(featureRegistry), []);
  const sortedFeatures = useMemo(
    () => sortOptionsFeatures(featureRegistry, locale.language),
    [locale.language, locale.revision],
  );
  const visibleFeatures = useMemo(
    () =>
      sortedFeatures.filter((feature) => {
        const enabled = isFeatureEnabled(feature, toggles);
        return matchesFilter(feature, filter, enabled) && matchesSearch(feature, query);
      }),
    [filter, query, toggles, sortedFeatures],
  );
  const groupedFeatures = groupOptionsFeatures(visibleFeatures, locale.language);
  const selectedGuideFeature = featureRegistry.find((feature) => feature.id === guideFeatureId) ?? featureRegistry[0];
  const selectedGuide = selectedGuideFeature ? buildFeatureGuide(selectedGuideFeature, locale.language) : undefined;
  const enabledCount = featureRegistry.filter((feature) => isFeatureEnabled(feature, toggles)).length;
  const detailedGuideCount = featureRegistry.filter((feature) => ['gold', 'silver'].includes(buildFeatureGuide(feature, locale.language).maturity ?? '')).length;

  const switchSection = (next: SectionKey) => {
    if (isDeveloperSection(next)) setDeveloperNavigationOpen(true);
    setSection(next);
    setHash(next);
  };

  const renderedPreferenceVersion = preferenceVersion.current;
  const preferenceRead = { ready: preferencePhase === 'ready', verified: preferenceVerified,
    isCurrent: () => preferencesReady.current && renderedPreferenceVersion === preferenceVersion.current };

  return (
    <PreferenceReadContext.Provider value={preferenceRead}>
    <main className="nsp-options nsp-rds-scope" data-section={section}>
      <style data-nsp-style="redwood-primitives">{redwoodPrimitiveCss}</style>
      <style data-nsp-style="options">{redwoodOptionsCss}</style>
      <aside className={navigationOpen ? 'nsp-sidebar is-expanded' : 'nsp-sidebar'}>
        <div className="nsp-brand">
          <span>{translate('appTagline')}</span>
          <strong>RaccoDeck</strong>
        </div>
        <button className="nsp-navigation-toggle" data-testid="options-navigation-toggle" type="button" aria-expanded={navigationOpen} aria-controls="nsp-options-navigation" onClick={() => setNavigationOpen(!navigationOpen)}>{t('catalogueNavigation', 'Navigation')}<ChevronDown aria-hidden="true" size={16} /></button>
        <nav id="nsp-options-navigation" aria-label={translate('optionsNavAria')} className="nsp-nav">
          <span className="nsp-nav-group-label">{translate('optionsEverydayNavigation')}</span>
          <NavButton active={section === 'overview'} icon={<ShieldCheck size={16} />} label={translate('optionsNavOverview')} onClick={() => switchSection('overview')} />
          <NavButton active={section === 'modules'} icon={<SlidersHorizontal size={16} />} label={translate('optionsNavModules')} onClick={() => switchSection('modules')} />
          <button
            aria-controls="nsp-developer-navigation"
            aria-expanded={developerNavigationOpen}
            aria-label={developerNavigationOpen ? translate('optionsDeveloperToolsHide') : translate('optionsDeveloperToolsShow')}
            className="nsp-nav-developer-toggle"
            onClick={() => {
              const next = !developerNavigationOpen;
              setDeveloperNavigationOpen(next);
              if (!next && isDeveloperSection(section)) switchSection('overview');
            }}
            type="button"
          >
            <Settings2 aria-hidden="true" size={16} />
            <span><strong>{translate('optionsDeveloperToolsToggle')}</strong><small>{translate('optionsDeveloperToolsDescription')}</small></span>
            <ChevronDown aria-hidden="true" size={15} />
          </button>
          {developerNavigationOpen ? (
            <div className="nsp-nav-developer" id="nsp-developer-navigation">
              <NavButton active={section === 'guide'} icon={<BookOpen size={16} />} label={translate('optionsNavGuide')} onClick={() => switchSection('guide')} />
              <NavButton active={section === 'contributors'} icon={<HeartHandshake size={16} />} label={translate('optionsNavContributors')} onClick={() => switchSection('contributors')} />
              <NavButton active={section === 'experimental'} icon={<CircleAlert size={16} />} label={translate('optionsNavExperimental')} onClick={() => switchSection('experimental')} />
            </div>
          ) : null}
        </nav>
        <div className="nsp-language-region">
          <RedwoodField className="nsp-language-control" error={languageSaveFailed ? translate('uiLanguageSaveFailed') : undefined} label={translate('uiLanguageLabel')}>
          <select
            aria-busy={languageBusy}
            disabled={languageBusy}
            id="nsp-ui-language"
            onChange={(event) => {
              const preference = event.currentTarget.value;
              if (preference !== 'auto' && preference !== 'fr' && preference !== 'en') return;
              setLanguageBusy(true);
              setLanguageSaveFailed(false);
              setLocalePreference(preference).catch(() => {
                setLanguageSaveFailed(true);
              }).finally(() => setLanguageBusy(false));
            }}
            value={locale.preference}
          >
            <option value="auto">{translate('uiLanguageAuto')}</option>
            <option value="fr">{translate('uiLanguageFrench')}</option>
            <option value="en">{translate('uiLanguageEnglish')}</option>
          </select>
          </RedwoodField>
          <RedwoodStatus as="span" busy={languageBusy} className="nsp-language-status" live={languageSaveFailed ? 'assertive' : 'polite'} tone={languageSaveFailed ? 'danger' : 'neutral'}>
            {languageBusy ? translate('uiLanguageChanging') : ''}
          </RedwoodStatus>
        </div>
        <div className="nsp-theme-region">
          <span className="nsp-theme-control-label">{translate('uiThemeLabel')}</span>
          <Theme3WaySwitch variant="full" />
        </div>
      </aside>

      <section className="nsp-main">
        <header className="nsp-header">
          <div>
            <div className="nsp-eyebrow">RaccoDeck</div>
            <h1>{sectionTitle(section)}</h1>
            {section !== 'modules' ? <p>{sectionDescription(section)}</p> : null}
          </div>
          <div className="nsp-metrics" aria-label={translate('optionsMetricsAria')}>
            <Metric label={translate('optionsMetricModules')} value={featureRegistry.length} />
            <Metric label={t('catalogueSavedEnabled', 'Saved on')} value={preferenceVerified ? enabledCount : '—'} />
            <Metric label={translate('optionsMetricLaunchers')} value={featureRegistry.filter((feature) => feature.surface === 'launcher').length} />
            <Metric label={t('optionsMetricUatReady', 'Detailed guides')} value={detailedGuideCount} />
          </div>
        </header>
        {preferencePhase !== 'ready' ? <div className="nsp-preferences-state" data-testid="preferences-state" role="status" aria-live="polite">
          {preferencePhase === 'loading' ? t('cataloguePreferencesLoading', 'Loading preferences…') : preferenceVerified ? t('cataloguePreferencesStale', 'Preferences unavailable. Showing last verified choices.') : t('cataloguePreferencesUnavailable', 'Preferences unavailable. Choices are unknown.')}
          {preferencePhase === 'error' ? <button type="button" data-testid="preferences-retry" onClick={() => setRetryRead(value => value + 1)}>{t('catalogueRetry', 'Retry')}</button> : null}
        </div> : null}

        {section === 'overview' ? (
          <OverviewSection
            browserSupport={browserSupport}
            setSection={switchSection}
            settings={settings}
            toggles={toggles}
          />
        ) : null}
        {section === 'guide' && selectedGuide && selectedGuideFeature ? (
          <GuideSection
            features={sortedFeatures}
            guide={selectedGuide}
            guides={guides}
            selectedFeature={selectedGuideFeature}
            setGuideFeatureId={setGuideFeatureId}
            guideQuery={guideQuery}
            setGuideQuery={setGuideQuery}
            selectedPersona={selectedPersona}
            setSelectedPersona={setSelectedPersona}
            selectedUiStyle={selectedUiStyle}
            setSelectedUiStyle={setSelectedUiStyle}
            checkedSteps={checkedSteps}
            setCheckedSteps={setCheckedSteps}
          />
        ) : null}
        {section === 'modules' ? (
          <ModulesSection
            browserSupport={browserSupport}
            features={featureRegistry}
            filter={filter}
            groupedFeatures={groupedFeatures}
            query={query}
            setFilter={setFilter}
            setQuery={setQuery}
            setSettings={setSettings}
            setToggles={setToggles}
            settings={settings}
            toggles={toggles}
          />
        ) : null}
        {section === 'contributors' ? (
          <ContributorsSection contributorSummaries={contributorSummaries} sourceCreditSummaries={sourceCreditSummaries} />
        ) : null}
        {section === 'experimental' ? (
          <ExperimentalSection
            features={sortedFeatures.filter((feature) => feature.experimental || feature.groupKey === 'experimental')}
            setGuideFeatureId={setGuideFeatureId}
            setSection={switchSection}
          />
        ) : null}
      </section>
    </main>
    </PreferenceReadContext.Provider>
  );
}

function sectionTitle(section: SectionKey): string {
  switch (section) {
    case 'guide':
      return translate('optionsSectionGuideTitle');
    case 'modules':
      return translate('optionsSectionModulesTitle');
    case 'contributors':
      return translate('optionsSectionContributorsTitle');
    case 'experimental':
      return translate('optionsSectionExperimentalTitle');
    case 'overview':
    default:
      return translate('optionsSectionOverviewTitle');
  }
}

function sectionDescription(section: SectionKey): string {
  switch (section) {
    case 'guide':
      return translate('optionsSectionGuideDescription');
    case 'modules':
      return translate('optionsSectionModulesDescription');
    case 'contributors':
      return translate('optionsSectionContributorsDescription');
    case 'experimental':
      return translate('optionsSectionExperimentalDescription');
    case 'overview':
    default:
      return translate('optionsSectionOverviewDescription');
  }
}

function NavButton({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button aria-current={active ? 'page' : undefined} className={active ? 'nsp-nav-button is-active' : 'nsp-nav-button'} onClick={onClick} type="button">
      {icon}
      <span>{label}</span>
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="nsp-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function RolePresetsPanel({
  browserSupport, settings, toggles,
}: { browserSupport: BrowserSupport | null; settings: FeatureSettings; toggles: FeatureToggles }) {
  const [status, setStatus] = useState<string>('');
  const preferences = useContext(PreferenceReadContext);
  const locale = useLocale();
  const [busyPreset, setBusyPreset] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  type Review = { preview: FeaturePresetPreview; preset: RolePreset | null; restoreToken?: string;
    isCurrent: () => boolean; trigger: HTMLButtonElement | null; generation: number; focusOnOpen: boolean };
  const [review, setReview] = useState<Review | null>(null);
  const [outcome, setOutcome] = useState<FeaturePresetCommit | null>(null);
  type ImportReview = { preview: PreferencesImportPreview; config?: RaccoDeckExportConfig; receiptToken?: string;
    sourceLabel: string; isCurrent: () => boolean; trigger: HTMLElement | null; generation: number };
  const [importReview, setImportReview] = useState<ImportReview | null>(null);
  const [importOutcome, setImportOutcome] = useState<PreferencesImportOutcome | null>(null);
  const [importState, setImportState] = useState<PreferencesImportPanelState>('idle');
  const importReceipt = useRef<{ token: string; sourceLabel: string } | null>(null);
  const importDraft = useRef<{ config?: RaccoDeckExportConfig; receiptToken?: string; sourceLabel: string } | null>(null);
  const importTrigger = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<'idle' | 'previewing' | 'applying' | 'stale' | 'expired' | 'preview-error' | 'commit-error'>('idle');
  const mounted = useRef(false);
  const generation = useRef(0);
  const actionBusy = useRef(false);
  const commitBusy = useRef(false);
  const panelRef = useRef<HTMLFieldSetElement>(null);
  const reviewTitleRef = useRef<HTMLHeadingElement>(null);
  const current = useRef({ preferences, toggles, settings });
  current.current = { preferences, toggles, settings };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current += 1; };
  }, []);
  useEffect(() => {
    if (!review) return;
    if (review.focusOnOpen && (document.activeElement === review.trigger || document.activeElement === document.body)) {
      reviewTitleRef.current?.focus({ preventScroll: true });
    }
    const timer = setTimeout(() => {
      if (mounted.current && generation.current === review.generation && !commitBusy.current) setNotice('expired');
    }, Math.max(0, review.preview.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [review?.preview.token]);

  const openPreview = async (preset: RolePreset | null, restoreToken: string | undefined, trigger: HTMLButtonElement | null) => {
    if (actionBusy.current || !browserSupport || !current.current.preferences.isCurrent()) return;
    actionBusy.current = true;
    const triggerHadFocus = document.activeElement === trigger;
    const requestGeneration = ++generation.current;
    const captured = current.current;
    const isCurrent = () => captured.preferences.isCurrent() && current.current.preferences.isCurrent()
      && current.current.toggles === captured.toggles && current.current.settings === captured.settings;
    const ownsDisplay = () => mounted.current && generation.current === requestGeneration;
    setBusyPreset(preset?.id ?? 'restore'); setNotice('previewing'); setStatus(''); setReview(null);
    setImportReview(null); setImportOutcome(null); setImportState('idle'); importReceipt.current = null;
    importDraft.current = null;
    try {
      const updates: FeatureToggles = {};
      if (preset) {
        const targetIds = new Set(preset.recommendedFeatureIds);
        for (const feature of featureRegistry) {
          if (isBulkTogglableFeature(feature, browserSupport)) updates[feature.id] = targetIds.has(feature.id);
        }
      }
      const preview = preset ? await previewFeaturePreset(updates) : await previewFeaturePresetRestore(restoreToken!);
      if (!ownsDisplay()) return;
      if (!isCurrent()) { setNotice('stale'); return; }
      const focusOnOpen = document.activeElement === trigger
        || (triggerHadFocus && document.activeElement === document.body);
      setReview({ preview, preset, restoreToken, isCurrent, trigger, generation: requestGeneration, focusOnOpen });
      setNotice(preview.expiresAt <= Date.now() ? 'expired' : 'idle');
    } catch {
      if (ownsDisplay()) setNotice('preview-error');
    } finally {
      if (ownsDisplay()) { actionBusy.current = false; setBusyPreset(''); }
    }
  };
  const closeReview = () => {
    if (!review || commitBusy.current) return;
    generation.current += 1; setReview(null); setNotice('idle');
    if (review.trigger?.isConnected) review.trigger.focus({ preventScroll: true });
  };
  const applyReviewed = () => {
    if (!review || actionBusy.current) return;
    if (!mounted.current || generation.current !== review.generation || !review.isCurrent()) { setNotice('stale'); return; }
    if (review.preview.expiresAt <= Date.now()) { setNotice('expired'); return; }
    const captured = review;
    const ownsDisplay = () => mounted.current && generation.current === captured.generation;
    actionBusy.current = true; commitBusy.current = true; setNotice('applying'); setOutcome(null); setStatus('');
    // Invoke the real service in this click stack, before any awaited gesture boundary.
    const pending = applyFeaturePresetFromUserGesture(captured.preview, {
      confirmActivation: (message: string) => window.confirm(message),
      beforeCommit: () => {
        if (!ownsDisplay() || !captured.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.'));
      },
    });
    void pending.then(result => {
      if (!ownsDisplay()) return;
      // Storage refresh may invalidate the old snapshot naturally after a commit.
      // Display the actual acknowledgement using mounted/generation ownership.
      setOutcome(result); setReview(null); setNotice('idle');
      if (captured.trigger?.isConnected && (document.activeElement === document.body || panelRef.current?.contains(document.activeElement))) captured.trigger.focus({ preventScroll: true });
    }, () => {
      if (ownsDisplay()) { setNotice('commit-error'); setReview(null); }
    }).finally(() => {
      if (ownsDisplay()) { actionBusy.current = false; commitBusy.current = false; setBusyPreset(''); }
    });
  };

  const handleExport = () => {
    if (!preferences.isCurrent()) return;
    const config = buildExportConfig(toggles, settings);
    exportJsonFile(`raccodeck_config_${new Date().toISOString().slice(0, 10)}.json`, config);
    setStatus('Exported RaccoDeck configuration to JSON.');
  };

  const importWarnings = (preview: PreferencesImportPreview) => preview.warnings.map(warning =>
    (warning.code === 'unknown-owner'
      ? t('preferencesImportUnknownOwnerWarning', 'Unknown module retained as unapplied')
      : t('preferencesImportUnknownSettingWarning', 'Unknown setting retained as unapplied'))
    + ': ' + warning.featureId + (warning.settingKey ? '.' + warning.settingKey : ''));
  const unknownOwners = (preview: PreferencesImportPreview) => [...new Set(preview.warnings
    .filter(warning => warning.code === 'unknown-owner').map(warning => warning.featureId))];
  const openImportReview = async (config: RaccoDeckExportConfig | undefined, sourceLabel: string,
    receiptToken?: string, alreadyOwned?: { generation: number; isCurrent: () => boolean }) => {
    if (!alreadyOwned && (actionBusy.current || !browserSupport || !current.current.preferences.isCurrent())) return;
    const captured = current.current;
    const requestGeneration = alreadyOwned?.generation ?? ++generation.current;
    const isCurrent = alreadyOwned?.isCurrent ?? (() => captured.preferences.isCurrent()
      && current.current.preferences.isCurrent() && current.current.toggles === captured.toggles
      && current.current.settings === captured.settings);
    const ownsDisplay = () => mounted.current && generation.current === requestGeneration;
    actionBusy.current = true; setImportState('loading'); setImportReview(null); setImportOutcome(null);
    importDraft.current = { config, receiptToken, sourceLabel };
    setReview(null); setOutcome(null); setNotice('idle'); setStatus('');
    try {
      const preview = receiptToken ? await previewPreferencesImportRestore(receiptToken) : await previewPreferencesImport(config!);
      if (!ownsDisplay()) return;
      if (!isCurrent()) { setImportState('conflict'); return; }
      setImportReview({ preview, config, receiptToken, sourceLabel, isCurrent, trigger: importTrigger.current, generation: requestGeneration });
      setImportState(preview.expiresAt <= Date.now() ? 'expired' : 'ready');
    } catch { if (ownsDisplay()) setImportState('error'); }
    finally { if (ownsDisplay()) actionBusy.current = false; }
  };
  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || actionBusy.current || !preferences.isCurrent()) { input.value = ''; return; }
    const captured = current.current;
    const requestGeneration = ++generation.current;
    const isCurrent = () => captured.preferences.isCurrent() && current.current.preferences.isCurrent()
      && current.current.toggles === captured.toggles && current.current.settings === captured.settings;
    const ownsDisplay = () => mounted.current && generation.current === requestGeneration;
    actionBusy.current = true; setImportState('loading'); setImportReview(null); setImportOutcome(null);
    importReceipt.current = null; setReview(null); setOutcome(null); setNotice('idle'); setStatus('');
    try {
      if (file.size > 1_000_000) throw new Error('Import exceeds protocol payload limit.');
      const text = await file.text();
      if (!ownsDisplay()) return;
      if (!isCurrent()) { setImportState('conflict'); return; }
      const config = validateImportConfig(JSON.parse(text));
      if (!config) throw new Error('Invalid import format.');
      await openImportReview(config, file.name + ' · ' + config.exportDate, undefined,
        { generation: requestGeneration, isCurrent });
    } catch { if (ownsDisplay()) setImportState('error'); }
    finally { input.value = ''; if (ownsDisplay()) actionBusy.current = false; }
  };
  const applyImportReviewed = () => {
    if (!importReview || actionBusy.current) return;
    const captured = importReview;
    const ownsDisplay = () => mounted.current && generation.current === captured.generation;
    if (!ownsDisplay() || !captured.isCurrent()) { setImportState('conflict'); return; }
    if (captured.preview.expiresAt <= Date.now()) { setImportState('expired'); return; }
    actionBusy.current = true; commitBusy.current = true; setImportState('busy'); setImportOutcome(null);
    // Permission preflight is invoked synchronously by this explicit Apply gesture.
    const pending = applyPreferencesImportFromUserGesture(captured.preview, {
      confirmActivation: (message: string) => window.confirm(message),
      beforeCommit: () => { if (!ownsDisplay() || !captured.isCurrent()) throw new Error('Import review changed before dispatch.'); },
    });
    void pending.then(result => {
      if (!ownsDisplay()) return;
      importReceipt.current = result.status === 'applied-verified' && result.receiptToken
        ? { token: result.receiptToken, sourceLabel: captured.sourceLabel } : null;
      setImportOutcome({ status: result.status, canRestore: Boolean(importReceipt.current),
        sourceLabel: captured.sourceLabel, unknownOwnerIds: unknownOwners(captured.preview),
        warnings: [...importWarnings(captured.preview), ...(result.cleanupWarning
          ? [t('presetCleanupWarning', 'Permission reservation cleanup was not confirmed. The commit outcome above is unchanged.')] : [])] });
      if (result.status !== 'conflict' && result.status !== 'rejected') setImportReview(null);
      setImportState(result.status === 'uncertain' || result.status === 'applied-unknown' ? 'uncertain'
        : result.status === 'conflict' ? 'conflict' : result.status === 'rejected' ? 'error' : 'idle');
    }, () => { if (ownsDisplay()) { setImportReview(null); setImportState('error'); } }).finally(() => {
      if (ownsDisplay()) { actionBusy.current = false; commitBusy.current = false; }
    });
  };
  const importProjection: PreferencesImportReview | null = importReview ? {
    mode: importReview.preview.mode, sourceLabel: importReview.sourceLabel, expiresAt: importReview.preview.expiresAt,
    toggleChanges: importReview.preview.toggleSlots,
    settingChanges: importReview.preview.preferenceSlots.filter(slot => slot.kind === 'value' && slot.path[0] === 'featureSettings')
      .map(slot => ({ featureId: slot.path[1], key: slot.path[2], before: slot.before, after: slot.after,
        source: importReview.preview.settingSources[slot.path[1]]?.[slot.path[2]] ?? 'restore' })),
    warnings: importWarnings(importReview.preview), unknownOwnerIds: unknownOwners(importReview.preview),
    consentFeatureIds: importReview.preview.pendingConsentFeatureIds, permissionIds: importReview.preview.enableOptionalPermissions,
    enableFeatureIds: importReview.preview.enableFeatureIds, disableFeatureIds: importReview.preview.disableFeatureIds,
    unsupportedFeatureIds: importReview.preview.unsupportedFeatureIds,
  } : null;
  const closeImportReview = () => {
    if (commitBusy.current) return;
    generation.current += 1; actionBusy.current = false; setImportReview(null); setImportOutcome(null); setImportState('idle');
    importReceipt.current = null; importDraft.current = null;
    if (importTrigger.current?.isConnected && panelRef.current?.contains(document.activeElement)) {
      importTrigger.current.focus({ preventScroll: true });
    }
  };

  const name = (id: string) => {
    if (id === 'contextMenus') return t('presetPermissionContextMenus', 'Context menus');
    if (id === 'tabGroups') return t('presetPermissionTabGroups', 'Tab groups');
    const feature = featureRegistry.find(candidate => candidate.id === id);
    return feature ? t(feature.nameKey, id) : id;
  };
  const settingName = (featureId: string, key: string) => {
    const setting = featureRegistry.find(feature => feature.id === featureId)?.settings?.find(candidate => candidate.key === key);
    const label = setting ? t(setting.labelKey, key) : key;
    return label === key ? key : `${label} (${key})`;
  };
  const rawChoice = (id: string, value: boolean | null) => {
    const feature = featureRegistry.find(candidate => candidate.id === id);
    const enabled = value === null && feature ? isFeatureEnabled(feature, {}) : value === true;
    return (value === null ? t('presetAbsentChoice', 'Not saved; default') : t('presetSavedChoice', 'Saved'))
      + ': ' + (enabled ? t('presetChoiceOn', 'On') : t('presetChoiceOff', 'Off'));
  };
  const noticeLabels = {
    previewing: ['presetPreviewLoading', 'Reading a preview…'],
    applying: ['presetCommitLoading', 'Applying reviewed changes… Closing this page cannot cancel a dispatched write.'],
    stale: ['presetPreviewStale', 'Preferences changed. Refresh this preview before applying.'],
    expired: ['presetPreviewExpired', 'This preview expired. Refresh it before applying.'],
    'preview-error': ['presetPreviewFailed', 'Preview unavailable or conflicting. Refresh the preview from current preferences.'],
    'commit-error': ['presetCommitFailed', 'Changes were not confirmed. Refresh preferences and review again.'],
  } as const;
  const outcomeLabel = outcome?.status === 'applied'
    ? outcome.verification === 'verified' ? ['presetAppliedVerified', 'Changes applied and verified.'] : ['presetAppliedUnknown', 'Write acknowledged; verification unavailable. Refresh preferences before another action.']
    : outcome?.status === 'unchanged' ? ['presetUnchanged', 'No preference changes were needed.']
    : outcome?.status === 'cancelled' ? ['presetCancelled', 'Cancelled. No preset write was dispatched.']
    : ['presetUncertain', 'Outcome unconfirmed. The write may have completed. Refresh preferences; do not replay this preview.'];
  const dependencies = review?.preview.enableFeatureIds.filter(id => featureRegistry.some(feature =>
    review.preview.enableFeatureIds.includes(feature.id) && feature.requiredFeatureIds?.includes(id))) ?? [];
  const effects = review ? [
    [t('presetEnabledEffects', 'Effective activations'), review.preview.enableFeatureIds],
    [t('presetDisabledEffects', 'Effective deactivations'), review.preview.disableFeatureIds],
    [t('presetDependencies', 'Dependencies enabled'), dependencies],
    [t('presetConsentEffects', 'Sensitive activations requiring consent'), review.preview.pendingConsentFeatureIds],
    [t('presetPermissionEffects', 'Optional browser permissions'), review.preview.enableOptionalPermissions],
    [t('presetUnsupportedEffects', 'Unsupported saved intent retained'), review.preview.unsupportedFeatureIds],
  ] as const : [];
  const presetCss = '.nsp-presets-section{min-width:0}.nsp-presets-section .nsp-presets-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;margin-top:12px}.nsp-presets-section .nsp-preset-card{border:1px solid var(--nsp-rds-border-divider);border-radius:6px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;min-width:0;background:var(--nsp-rds-surface-base);color:var(--nsp-rds-text-primary)}.nsp-presets-section .nsp-preset-detail{color:var(--nsp-rds-text-secondary);font-size:12px}.nsp-presets-section .nsp-preset-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.nsp-presets-section .nsp-preset-review{min-width:0;padding:12px;margin-top:12px;background:var(--nsp-rds-surface-subtle);border:1px solid var(--nsp-rds-border-divider);border-radius:6px;overflow-wrap:anywhere}.nsp-presets-section .nsp-preset-scroll{max-height:320px;overflow:auto;margin:12px 0}.nsp-presets-section .nsp-preset-review-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:12px}.nsp-presets-section .nsp-preset-review-cell{padding:6px;text-align:left;border-bottom:1px solid var(--nsp-rds-border-divider);overflow-wrap:normal}.nsp-presets-section .nsp-preset-review-cell:first-child{width:44%;overflow-wrap:anywhere}.nsp-presets-section .nsp-preset-summary{display:flex;flex-wrap:wrap;gap:8px 16px}';

  return (
    <fieldset ref={panelRef} disabled={!preferences.ready || notice === 'applying' || importState === 'busy'} className="nsp-section nsp-presets-section" aria-labelledby="options-presets-title">
      <style data-nsp-style="preset-review">{presetCss}</style>
      <div className="nsp-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div><h2 id="options-presets-title">{t('presetPanelTitle', 'Role presets')}</h2>
          <p>{t('presetPanelDescription', 'Review the exact preference changes before applying a role preset.')}</p></div>
        <div className="nsp-config-transfer-actions" style={{ display: 'flex', flexWrap: 'wrap', minWidth: 0, maxWidth: '100%', gap: '8px' }}>
          <RedwoodButton onClick={handleExport} icon="download">
            {t('preferencesExportConfig', 'Export preferences (JSON)')}
          </RedwoodButton>
          <button ref={importTrigger} disabled={actionBusy.current} onClick={() => fileInputRef.current?.click()} type="button" className="nsp-rds-button" data-nsp-component="button" data-variant="secondary">
            <RaccoDeckIcon name="upload" size={16} />
            <span data-nsp-button-label="1">{t('preferencesImportConfig', 'Import preferences (JSON)')}</span>
          </button>
          <input accept=".json,application/json" onChange={handleImport} ref={fileInputRef} style={{ display: 'none' }} type="file" />
        </div>
      </div>
      {status ? <div className="nsp-row-status">{status}</div> : null}
      <PreferencesImportPanel review={importProjection} outcome={importOutcome} state={importState}
        generation={generation.current} isCurrent={() => importReview ? importReview.isCurrent() && generation.current === importReview.generation : mounted.current && preferences.isCurrent()}
        onApply={applyImportReviewed} onRestore={() => { const receipt = importReceipt.current;
          if (receipt) void openImportReview(undefined, receipt.sourceLabel, receipt.token); }}
        onRefresh={() => { const draft = importReview ?? importDraft.current;
          if (draft) void openImportReview(draft.config, draft.sourceLabel, draft.receiptToken); }}
        onDismiss={closeImportReview} featureName={name} settingName={settingName} trigger={importTrigger.current} focusOnOpen={true} />
      {notice !== 'idle' ? <div className="nsp-row-status" role="status" aria-live="polite" aria-atomic="true" data-testid="preset-transaction-status" aria-busy={notice === 'previewing' || notice === 'applying'}>{t(noticeLabels[notice][0], noticeLabels[notice][1])}</div> : null}
      {outcome ? <div data-testid="preset-outcome" role="status" aria-live="polite" aria-atomic="true" data-outcome={outcome.status} data-verification={outcome.verification}>
        {t(outcomeLabel[0], outcomeLabel[1])}
        {outcome.cleanupWarning ? <p data-testid="preset-cleanup-warning">{t('presetCleanupWarning', 'Permission reservation cleanup was not confirmed. The commit outcome above is unchanged.')}</p> : null}
        {outcome.status === 'applied' && outcome.acknowledged && outcome.verification === 'verified' && outcome.receiptToken ? <div className="nsp-preset-actions">
          <button className="nsp-btn-secondary" data-testid="preset-restore-preview" type="button" onClick={event => void openPreview(null, outcome.receiptToken, event.currentTarget)}>
            <RotateCcw size={14} />{t('presetReviewRestore', 'Review restoration')}
          </button>
          <span className="nsp-preset-detail">{t('presetReceiptLimit', 'Restoration is held in memory for up to five minutes and may be lost after restart or eviction.')}</span>
        </div> : null}
      </div> : null}
      {review ? <section className="nsp-preset-review" data-testid="preset-review" aria-labelledby="preset-review-title" aria-busy={notice === 'applying'}
        onKeyDown={event => { if (event.key === 'Escape' && !commitBusy.current) { event.stopPropagation(); closeReview(); } }}>
        <h3 id="preset-review-title" ref={reviewTitleRef} tabIndex={-1}>{review.preset ? t('presetReviewTitle', 'Review preference changes') : t('presetRestoreTitle', 'Review restoration')}</h3>
        <div className="nsp-preset-summary">
          <span data-testid="preset-raw-count">{t('presetRawChanges', 'Raw preferences changed')}: {review.preview.slots.length}</span>
          <span>{t('presetAddedSlots', 'New saved choices')}: {review.preview.slots.filter(slot => slot.before === null).length}</span>
          <span>{t('presetRemovedSlots', 'Saved choices removed')}: {review.preview.slots.filter(slot => slot.after === null).length}</span>
        </div>
        <p className="nsp-preset-detail">{t('presetProtectedChoices', 'Choices outside this browser’s preset scope are retained.')}</p>
        {effects.map(([label, ids]) => <p key={label}>{label}: {ids.length}{ids.length ? ' · ' + ids.map(name).join(', ') : ''}</p>)}
        <div className="nsp-preset-scroll"><table className="nsp-preset-review-table">
          <caption>{t('presetRawChanges', 'Raw preferences changed')}</caption>
          <thead><tr>{[t('presetFeatureColumn', 'Module'), t('presetBeforeColumn', 'Before'), t('presetAfterColumn', 'After')].map(label => <th className="nsp-preset-review-cell" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{review.preview.slots.map(slot => <tr data-feature-id={slot.featureId} key={slot.featureId}>
            <th className="nsp-preset-review-cell" scope="row">{name(slot.featureId)}</th>
            <td className="nsp-preset-review-cell">{rawChoice(slot.featureId, slot.before)}</td>
            <td className="nsp-preset-review-cell">{rawChoice(slot.featureId, slot.after)}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="nsp-preset-detail">{t('presetPreviewExpires', 'Preview expires at')} {new Date(review.preview.expiresAt).toLocaleTimeString(locale.language)}</p>
        {!review.isCurrent() && notice !== 'applying' ? <p role="status">{t('presetPreviewStale', 'Preferences changed. Refresh this preview before applying.')}</p> : null}
        <div className="nsp-preset-actions">
          <button className="nsp-btn-primary" data-testid="preset-apply-reviewed" type="button" disabled={notice === 'expired' || actionBusy.current || !review.isCurrent()} onClick={applyReviewed}>
            <Check size={14} />{t('presetApplyReviewed', 'Apply reviewed changes')}</button>
          <button className="nsp-btn-secondary" data-testid="preset-refresh-preview" type="button" disabled={actionBusy.current} onClick={() => void openPreview(review.preset, review.restoreToken, review.trigger)}>
            {t('presetRefreshPreview', 'Refresh preview')}</button>
          <button className="nsp-btn-secondary" data-testid="preset-close-review" type="button" disabled={commitBusy.current} onClick={closeReview}>{t('presetCloseReview', 'Close review')}</button>
        </div>
      </section> : null}
      <div className="nsp-presets-grid">{ROLE_PRESETS.map(preset => <div key={preset.id} className="nsp-preset-card">
        <div><div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span className="nsp-icon-shell"><FeatureIcon iconKey={preset.icon as any} size={16} /></span><strong>{t(preset.nameKey, preset.id)}</strong>
        </div><p className="nsp-preset-detail">{t(preset.descriptionKey, '')}</p>
          <p className="nsp-preset-detail">{preset.recommendedFeatureIds.length} {t('presetRecommendations', 'recommended modules')}</p></div>
        <button className="nsp-btn-secondary" data-testid={'preset-preview-' + preset.id} disabled={!browserSupport || Boolean(busyPreset) || notice === 'applying'} type="button"
          onClick={event => void openPreview(preset, undefined, event.currentTarget)}><FileSearch size={14} />{t('presetPreviewAction', 'Review changes')}</button>
      </div>)}</div>
    </fieldset>
  );
}

function OverviewSection({
  browserSupport,
  setSection,
  settings,
  toggles,
}: {
  browserSupport: BrowserSupport | null;
  setSection: (section: SectionKey) => void;
  settings: FeatureSettings;
  toggles: FeatureToggles;
}) {
  return (
    <div className="nsp-stack">
      <section className="nsp-band nsp-overview-band">
        <div>
          <h2>Daily workflow</h2>
          <p>
            Use the Command Center for manual tools, Options for persistent modules, and the Guide tab for human UAT steps. Export
            output and screenshots can include visible NetSuite data, so demo accounts and redaction are mandatory.
          </p>
        </div>
        <div className="nsp-actions">
          <button onClick={() => setSection('guide')} type="button">
            <BookOpen size={16} />
            Open Guide & UAT
          </button>
          <button onClick={() => setSection('modules')} type="button">
            <Settings2 size={16} />
            Review Modules
          </button>
          <a href={extensionAssetUrl('/showcase.html')} rel="noreferrer" target="_blank">
            <HeartHandshake size={16} />
            Open Source Showcase
          </a>
        </div>
      </section>

      <RolePresetsPanel
        browserSupport={browserSupport}
        settings={settings}
        toggles={toggles}
      />

      <section className="nsp-section">
        <h2>First 10 minutes</h2>
        <ol className="nsp-first-steps">
          <li>Open a NetSuite demo or sandbox page and press Ctrl/Cmd+Shift+K to confirm the Command Center opens.</li>
          <li>Enable the recommended dev tools pack only after confirming the current account is not production-sensitive.</li>
          <li>Run Page Diagnostics, Record Inspector, and Field ID Overlay on one record page.</li>
          <li>Open the Guide & UAT tab for any feature before capturing screenshots or copying export output.</li>
          <li>Use the native Set Preferences &gt; RaccoDeck tab for quick toggles when working inside NetSuite.</li>
        </ol>
      </section>

      <section className="nsp-section">
        <h2>Sanitized screenshots bundled with the extension</h2>
        <div className="nsp-shot-grid">
          {bundledGuideScreenshots.map((screenshot) => (
            <GuideImage key={screenshot.fileName} screenshot={screenshot} />
          ))}
        </div>
      </section>
    </div>
  );
}

function GuideImage({ screenshot }: { screenshot: GuideScreenshotAsset }) {
  return (
    <figure className="nsp-shot" data-testid={`guide-screenshot-${screenshot.fileName}`}>
      <img alt={screenshot.alt} src={extensionAssetUrl(`/guide/screenshots/${screenshot.fileName}`)} />
      <figcaption>
        {screenshot.title}
        <span>{screenshot.kind}</span>
      </figcaption>
    </figure>
  );
}

function extensionAssetUrl(path: string): string {
  return browser.runtime.getURL(path as Parameters<typeof browser.runtime.getURL>[0]);
}

function MaturityBadge({
  maturity,
  short = false,
}: {
  maturity: 'gold' | 'silver' | 'bronze' | 'platinum' | 'absorbed' | undefined;
  short?: boolean;
}) {
  if (!maturity) return null;
  const config = {
    gold: {
      tone: 'gold' as const,
      icon: <Star size={short ? 11 : 13} />,
      label: short ? t('guideMaturityGoldShort', 'Scenarios') : t('guideMaturityGold', 'Scenarios documented'),
    },
    silver: {
      tone: 'silver' as const,
      icon: <CheckCircle2 size={short ? 11 : 13} />,
      label: short ? t('guideMaturitySilverShort', 'Usage') : t('guideMaturitySilver', 'Usage documented'),
    },
    bronze: {
      tone: 'bronze' as const,
      icon: <Layers size={short ? 11 : 13} />,
      label: short ? t('guideMaturityBronzeShort', 'Partial docs') : t('guideMaturityBronze', 'Partial documentation'),
    },
    platinum: {
      tone: 'gold' as const,
      icon: <Star size={short ? 11 : 13} fill="currentColor" />,
      label: t('guideMaturityPlatinum', 'Legacy label; evidence required'),
    },
    absorbed: {
      tone: 'silver' as const,
      icon: <Layers size={short ? 11 : 13} />,
      label: t('guideMaturityAbsorbed', 'Consolidated module'),
    },
  }[maturity];
  if (!config) return null;

  return (
    <span className={short ? `nsp-guide-choice-badge nsp-guide-choice-badge--${config.tone}` : `nsp-maturity-badge nsp-maturity-badge--${config.tone}`}>
      {config.icon}
      <span>{config.label}</span>
    </span>
  );
}

function getPersonaLabel(persona: string): string {
  switch (persona) {
    case 'developer':
      return t('guidePersonaDeveloper', 'SuiteScript');
    case 'admin':
      return t('guidePersonaAdmin', 'Admin');
    case 'consultant':
      return t('guidePersonaConsultant', 'Consultant');
    case 'finance':
      return t('guidePersonaFinance', 'Finance');
    case 'power-user':
      return t('guidePersonaPowerUser', 'Power User');
    case 'support':
      return t('guidePersonaSupport', 'Support');
    default:
      return persona;
  }
}

function GuideSection({
  features,
  guide,
  guides,
  selectedFeature,
  setGuideFeatureId,
  guideQuery,
  setGuideQuery,
  selectedPersona,
  setSelectedPersona,
  selectedUiStyle,
  setSelectedUiStyle,
  checkedSteps,
  setCheckedSteps,
}: {
  features: readonly RegisteredFeatureDefinition[];
  guide: FeatureGuide;
  guides: readonly FeatureGuide[];
  selectedFeature: RegisteredFeatureDefinition;
  setGuideFeatureId: (featureId: string) => void;
  guideQuery: string;
  setGuideQuery: (query: string) => void;
  selectedPersona: string;
  setSelectedPersona: (persona: string) => void;
  selectedUiStyle: NetSuiteUiStyle;
  setSelectedUiStyle: (style: NetSuiteUiStyle) => void;
  checkedSteps: Record<string, boolean>;
  setCheckedSteps: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}) {
  const { language } = useLocale();
  const domainGuides = getDomainGuidesForFeature(selectedFeature);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const [copyReportSuccess, setCopyReportSuccess] = useState(false);

  const uiStylesConfig: readonly { id: NetSuiteUiStyle; label: string }[] = [
    { id: 'all', label: t('guideUatStyleAll', 'All Styles') },
    { id: 'classic', label: t('guideUatStyleClassic', 'Classic UI') },
    { id: 'redwood', label: t('guideUatStyleRedwood', 'Redwood UI') },
    { id: 'next', label: t('guideUatStyleNext', 'NextService') },
  ];

  const displayedUatSteps = useMemo(() => {
    return getUatStepsForStyle(guide, selectedUiStyle);
  }, [guide, selectedUiStyle]);

  const personasConfig: readonly { id: string; label: string; icon: React.ReactNode }[] = [
    { id: 'all', label: t('guidePersonaAll', 'All'), icon: <SlidersHorizontal size={13} /> },
    { id: 'developer', label: t('guidePersonaDeveloper', 'SuiteScript'), icon: <Code size={13} /> },
    { id: 'admin', label: t('guidePersonaAdmin', 'Admin'), icon: <ShieldCheck size={13} /> },
    { id: 'consultant', label: t('guidePersonaConsultant', 'Consultant'), icon: <Layers size={13} /> },
    { id: 'finance', label: t('guidePersonaFinance', 'Finance'), icon: <Table size={13} /> },
    { id: 'power-user', label: t('guidePersonaPowerUser', 'Power User'), icon: <Bolt size={13} /> },
    { id: 'support', label: t('guidePersonaSupport', 'Support'), icon: <Wrench size={13} /> },
  ];

  const visibleGuideFeatures = features.filter((feature) => {
    if (!matchesSearch(feature, guideQuery)) return false;
    if (selectedPersona === 'all') return true;
    const guideData = buildFeatureGuide(feature, language);
    return guideData.personas?.includes(selectedPersona as any);
  });

  const handleCopyUatReport = async () => {
    const checkedCount = displayedUatSteps.filter((_, idx) => checkedSteps[`${selectedFeature.id}-${selectedUiStyle}-${idx}`]).length;
    let manifestVersion = t('guideUatUnknownVersion', 'unknown');
    try {
      const actualVersion = browser.runtime?.getManifest?.()?.version;
      if (typeof actualVersion === 'string' && actualVersion.trim()) manifestVersion = actualVersion.trim();
    } catch {
      // test / fallback
    }
    const reportDate = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const styleLabel = uiStylesConfig.find((c) => c.id === selectedUiStyle)?.label || 'All';
    const domDepLabel = guide.isDomDependent ? t('guideDomDependentBadge', 'DOM & CSS Dependent') : t('guideCommandCenterIsolatedBadge', 'Command Center Isolated');
    const reportLines = [
      `### ${t('guideUatReportTitle', 'Self-reported checklist')} - ${t(selectedFeature.nameKey, selectedFeature.id)} (\`${selectedFeature.id}\`)`,
      `- **${t('guideUatReportTestDate', 'Report date')}** : ${reportDate}`,
      `- **${t('guideUatReportExtensionVersion', 'RaccoDeck version')}** : ${manifestVersion}`,
      `- **${t('guideUatReportMaturity', 'Documentary coverage')}** : ${guide.maturity ?? 'bronze'}`,
      `- **${t('guideUatReportUiStyle', 'Selected UI style')}** : ${styleLabel}`,
      `- **${t('guideUatReportDomDependency', 'DOM Dependency')}** : ${domDepLabel}`,
      `- **${t('guideUatReportTargetPersonas', 'Target personas')}** : ${guide.personas?.map(getPersonaLabel).join(', ') || 'generic'}`,
      `- **${t('guideUatReportProgress', 'Progress status')}** : ${checkedCount} / ${displayedUatSteps.length} ${t('guideUatReportStepsValidated', 'steps marked by user')}`,
      t('guideDocumentaryCoverageNote', 'README coverage and planned checklists are documentation. Declared support and checked boxes are not execution evidence; unchecked steps remain unvalidated. Qualification requires matching source, build, browser and profile receipts.'),
      '',
      `#### ${t('guideUatReportStepDetails', 'UAT Step Details:')}`,
      ...displayedUatSteps.map((step, idx) => {
        const isOk = checkedSteps[`${selectedFeature.id}-${selectedUiStyle}-${idx}`];
        return `- [${isOk ? 'x' : ' '}] ${step}`;
      }),
      '',
      `#### ${t('guideUatReportCriteriaAndSignals', 'Acceptance Criteria & Signals:')}`,
      `- **${t('guideUatReportPassCriteria', 'Pass Criteria')}** : ${guide.passCriteria.join(' ; ')}`,
      `- **${t('guideUatReportFailSignals', 'Fail Signals')}** : ${guide.failSignals.join(' ; ')}`,
    ];
    try {
      await navigator.clipboard.writeText(reportLines.join('\n'));
      setCopyReportSuccess(true);
      setTimeout(() => setCopyReportSuccess(false), 2500);
    } catch (e) {
      console.error('Failed to copy UAT report', e);
    }
  };

  const checkedCount = displayedUatSteps.filter((_, idx) => checkedSteps[`${selectedFeature.id}-${selectedUiStyle}-${idx}`]).length;

  return (
    <div className="nsp-guide-layout">
      <aside className="nsp-guide-list" aria-label={t('shellOptionsGuideListAria', 'Feature guide list')}>
        <label className="nsp-search nsp-guide-search">
          <Search size={15} />
          <input
            aria-label={t('guideSearchPlaceholder', 'Filter feature guides...')}
            data-testid="guide-feature-search"
            onChange={(event) => setGuideQuery(event.currentTarget.value)}
            placeholder={t('guideSearchPlaceholder', 'Filter feature guides...')}
            type="search"
            value={guideQuery}
          />
        </label>
        <details className="nsp-guide-persona-disclosure" data-testid="guide-persona-disclosure">
          <summary>{t('guidePersonaFilter', 'Persona filter')}: {personasConfig.find(persona => persona.id === selectedPersona)?.label}</summary>
          <div className="nsp-guide-persona-options">
          {personasConfig.map((p) => {
            const active = selectedPersona === p.id;
            return (
              <button
                key={p.id}
                className="nsp-guide-filter-button"
                data-testid={`guide-persona-${p.id}`}
                aria-pressed={active}
                type="button"
                onClick={() => setSelectedPersona(p.id)}
              >
                {p.icon}
                <span>{p.label}</span>
              </button>
            );
          })}
          </div>
        </details>
        <div className="nsp-mini-summary">
          {translate('guideCountSummary', {
            params: { count: visibleGuideFeatures.length, total: guides.length },
            fallback: `${visibleGuideFeatures.length} of ${guides.length} features.`,
          })}
        </div>
        <button
          className="nsp-guide-open-selected"
          data-testid="guide-open-selected"
          aria-controls="guide-detail-heading"
          onClick={() => {
            detailHeading.current?.focus({ preventScroll: true });
            detailHeading.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
          }}
          type="button"
        >
          <BookOpen aria-hidden="true" size={16} />
          {translate('guideOpenSelected', { params: { name: t(selectedFeature.nameKey, selectedFeature.id) } })}
        </button>
        <nav aria-label={t('catalogueFeatureGuides', 'Feature guides')} className="nsp-guide-results">
          {visibleGuideFeatures.map((feature) => {
            const isSelected = feature.id === selectedFeature.id;
            const fGuide = buildFeatureGuide(feature, language);
            return (
              <button
                aria-current={isSelected ? 'true' : undefined}
                className={isSelected ? 'nsp-guide-choice is-active' : 'nsp-guide-choice'}
                data-testid={`guide-feature-choice-${feature.id}`}
                key={feature.id}
                onClick={() => setGuideFeatureId(feature.id)}
                type="button"
              >
                <div className="nsp-guide-choice-meta">
                  <span>{featureGroupLabel(feature.groupKey)}</span>
                  {fGuide.maturity && (
                    <MaturityBadge maturity={fGuide.maturity} short />
                  )}
                </div>
                <strong>{t(feature.nameKey, feature.id)}</strong>
                <code>{feature.id}</code>
              </button>
            );
          })}
          {!visibleGuideFeatures.length ? <div className="nsp-empty-state">{t('guideNoFeaturesFound', 'No feature guide matches this filter.')}</div> : null}
        </nav>
      </aside>

      <article className="nsp-guide-panel" aria-labelledby="guide-detail-heading">
        <div className="nsp-guide-title">
          <div className="nsp-guide-title-copy">
            <span className="nsp-icon-shell">
              <FeatureIcon iconKey={selectedFeature.iconKey} size={18} />
            </span>
            <div>
              <h2 ref={detailHeading} id="guide-detail-heading" data-testid="guide-detail-heading" data-feature-id={selectedFeature.id} tabIndex={-1}>{t(selectedFeature.nameKey, selectedFeature.id)}</h2>
              <code>{selectedFeature.id}</code>
            </div>
          </div>
          {guide.maturity && (
            <MaturityBadge maturity={guide.maturity} />
          )}
        </div>
        <p>{t(selectedFeature.descriptionKey, '')}</p>
        <p>{t('guideDocumentaryCoverageNote', 'README coverage and planned checklists are documentation. Declared support and checked boxes are not execution evidence; unchecked steps remain unvalidated. Qualification requires matching source, build, browser and profile receipts.')}</p>

        {guide.personas && guide.personas.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '4px 0' }}>
            <strong style={{ fontSize: '12px', alignSelf: 'center', marginRight: '4px' }}>
              {t('guideTargetPersonas', 'Target personas:')}
            </strong>
            {guide.personas.map((persona) => (
              <span key={persona} className="nsp-guide-persona-badge">
                {persona === 'developer' && <Code size={12} />}
                {persona === 'admin' && <ShieldCheck size={12} />}
                {persona === 'consultant' && <Layers size={12} />}
                {persona === 'finance' && <Table size={12} />}
                {persona === 'power-user' && <Bolt size={12} />}
                {persona === 'support' && <Wrench size={12} />}
                {getPersonaLabel(persona)}
              </span>
            ))}
          </div>
        )}

        <div className="nsp-pill-row">
          <span>{featureGroupLabel(selectedFeature.groupKey)}</span>
          <span>{selectedFeature.surface}</span>
          <span>{selectedFeature.riskLevel}</span>
          {selectedFeature.experimental ? <span className="is-warning">experimental</span> : null}
        </div>

        {guide.intent && (
          <section className="nsp-subsection nsp-guide-intent">
            <h3 style={{ margin: '0 0 6px', fontSize: '12px', color: 'var(--nsp-rds-text-info)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              <Sparkles size={14} /> {t('guideIntentTitle', 'Feature Intent & Problem Solved')}
            </h3>
            <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--nsp-ink)', whiteSpace: 'pre-line' }}>
              {guide.intent}
            </p>
          </section>
        )}

        {guide.compatibilitySummary && (
          <section className="nsp-subsection" style={{ border: '1px solid var(--nsp-line)', borderRadius: '6px', padding: '10px 14px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '13px' }}>
              <ShieldCheck size={14} /> {t('guideCompatibilityTitle', 'Compatibility Matrix')}
            </h3>
            <div style={{ fontSize: '12px', color: 'var(--nsp-ink)', whiteSpace: 'pre-line', lineHeight: 1.4 }}>
              {guide.compatibilitySummary}
            </div>
          </section>
        )}

        <GuideBlock title={t('guideDailyUsageTitle', 'Everyday Use')} items={guide.everydayUse} />
        <GuideBlock title={t('guidePrerequisitesTitle', 'Environment Prerequisites')} items={guide.prerequisites} />

        <section className="nsp-subsection">
          <div className="nsp-guide-uat-actions">
            <h3 style={{ margin: 0 }}>
              <CheckCircle2 size={16} /> {t('guideUatTitle', 'Guided UAT Steps')} ({checkedCount} / {displayedUatSteps.length})
            </h3>
            <button
              type="button"
              onClick={handleCopyUatReport}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                fontSize: '12px',
                borderRadius: '4px',
                border: '1px solid var(--nsp-line)',
                background: copyReportSuccess ? 'var(--nsp-rds-surface-success)' : 'var(--nsp-panel)',
                color: copyReportSuccess ? 'var(--nsp-rds-text-success)' : 'var(--nsp-ink)',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {copyReportSuccess ? <Check size={14} /> : <Copy size={14} />}
              {copyReportSuccess ? t('guideReportCopied', 'Report copied!') : t('guideCopyReport', 'Copy UAT report')}
            </button>
            <button
              type="button"
              className="nsp-feature-guide-button"
              title={t('guideUatCompanionTitle', 'Launch interactive UAT checklist directly on NetSuite pages')}
              onClick={() => {
                alert(t('guideUatCompanionLaunchInstructions', 'On a NetSuite page with the Command Center enabled, press Ctrl/Cmd+Shift+K, then choose In-Page UAT Companion.'));
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                fontSize: '12px',
                borderRadius: '6px',
                border: '1px solid var(--nsp-line)',
                background: 'var(--nsp-panel)',
                color: 'var(--nsp-ink)',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              <ExternalLink size={14} />
              {t('guideUatCompanionOpen', 'In-Page Companion')}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '8px 0 10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--nsp-muted)' }}>
              {t('guideUatStyleFilterLabel', 'NetSuite UI style:')}
            </span>
            {uiStylesConfig.map((s) => {
              const active = selectedUiStyle === s.id;
              return (
                <button
                  key={s.id}
                  className="nsp-guide-filter-button"
                  data-testid={`guide-ui-style-${s.id}`}
                  aria-pressed={active}
                  type="button"
                  onClick={() => setSelectedUiStyle(s.id)}
                >
                  {s.label}
                </button>
              );
            })}
            <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {guide.isDomDependent ? (
                <span
                  title={t('guideDomScrapingNote', 'Reads data from NetSuite DOM')}
                  className="nsp-guide-documentary-badge is-warning"
                >
                  <Layers size={12} />
                  {t('guideDomDependentBadge', 'DOM & CSS Dependent')}
                </span>
              ) : (
                <span
                  className="nsp-guide-documentary-badge"
                >
                  <ShieldCheck size={12} />
                  {t('guideCommandCenterIsolatedBadge', 'Command Center Isolated')}
                </span>
              )}
            </div>
          </div>

          <ol style={{ paddingLeft: '20px', margin: '4px 0' }}>
            {displayedUatSteps.map((step, idx) => {
              const isChecked = !!checkedSteps[`${selectedFeature.id}-${selectedUiStyle}-${idx}`];
              return (
                <li key={idx} style={{ margin: '6px 0' }}>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => setCheckedSteps((prev) => ({ ...prev, [`${selectedFeature.id}-${selectedUiStyle}-${idx}`]: e.target.checked }))}
                      style={{ marginTop: '3px' }}
                    />
                    <span style={{ textDecoration: isChecked ? 'line-through' : 'none', opacity: isChecked ? 0.65 : 1 }}>
                      {step}
                    </span>
                  </label>
                </li>
              );
            })}
          </ol>
        </section>

        <GuideBlock title={t('guidePassCriteriaTitle', 'Pass Criteria')} items={guide.passCriteria} tone="success" />
        <GuideBlock title={t('guideFailSignalsTitle', 'Fail Signals')} items={guide.failSignals} tone="warning" />
        <GuideBlock title={t('guideSafetyNotesTitle', 'Safety & Data Notes')} items={guide.safetyNotes} tone="warning" />

        {guide.inspirations && (
          <section className="nsp-subsection nsp-guide-inspirations">
            <h3 style={{ margin: '0 0 6px', fontSize: '13px', color: 'var(--nsp-rds-text-primary)' }}>
              <HeartHandshake size={14} /> {t('guideInspirationsTitle', 'Provenance, Inspirations & Clean-Room Credits')}
            </h3>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--nsp-rds-text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
              {guide.inspirations}
            </p>
          </section>
        )}

        <section className="nsp-subsection">
          <h3>
            <Camera size={16} />
            {t('guideScreenshotsTitle', 'Screenshot evidence without PHI')}
          </h3>
          <div className="nsp-shot-slots">
            {guide.screenshotSlots.map((slot) => (
              <div className="nsp-shot-slot" key={slot.fileName}>
                <strong>{slot.label}</strong>
                <code>{slot.fileName}</code>
                <span>{slot.description}</span>
              </div>
            ))}
          </div>
        </section>

        <DomainPlaybooks guides={domainGuides} />
      </article>
    </div>
  );
}

function DomainPlaybooks({ guides }: { guides: ReturnType<typeof getDomainGuidesForFeature> }) {
  if (!guides || guides.length === 0) return null;
  return (
    <section className="nsp-subsection">
      <h3>
        <BookOpen size={16} />
        {t('guideDomainPlaybooksTitle', 'Usage guides')}
      </h3>
      <p className="nsp-muted">
        {t('guideDomainPlaybooksDescription', 'These guides explain everyday uses, limits and how to report a problem. Check the selected module guide for its settings and compatibility.')}
      </p>
      <div className="nsp-domain-grid">
        {guides.map((guide) => (
          <details className="nsp-domain-guide" key={guide.id}>
            <summary>
              <strong>{guide.title}</strong>
              <span>{guide.summary}</span>
            </summary>
            <div className="nsp-domain-body">
              <p>{guide.screenshotFocus}</p>
              <pre>{guide.markdown}</pre>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function GuideBlock({ items, title, tone }: { items: readonly string[]; title: string; tone?: 'success' | 'warning' }) {
  return (
    <section className={`nsp-subsection ${tone ? `is-${tone}` : ''}`}>
      <h3>{title}</h3>
      <ol>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
    </section>
  );
}

function ModulesSection({
  browserSupport,
  features,
  filter,
  groupedFeatures,
  query,
  setFilter,
  setQuery,
  setSettings,
  setToggles,
  settings,
  toggles,
}: {
  browserSupport: BrowserSupport | null;
  features: readonly RegisteredFeatureDefinition[];
  filter: FilterKey;
  groupedFeatures: { features: RegisteredFeatureDefinition[]; groupKey: FeatureGroupKey }[];
  query: string;
  setFilter: (filter: FilterKey) => void;
  setQuery: (query: string) => void;
  setSettings: React.Dispatch<React.SetStateAction<FeatureSettings>>;
  setToggles: React.Dispatch<React.SetStateAction<FeatureToggles>>;
  settings: FeatureSettings;
  toggles: FeatureToggles;
}) {
  const [bulkBusyKey, setBulkBusyKey] = useState('');
  const preferences = useContext(PreferenceReadContext);
  const [bulkStatus, setBulkStatus] = useState('');
  const globalBulkState = getBulkSwitchState(features, toggles, browserSupport);
  const visibleFeatureCount = groupedFeatures.reduce((total, group) => total + group.features.length, 0);

  const runBulkToggle = (scopeKey: string, scopeFeatures: readonly RegisteredFeatureDefinition[]) => {
    if (bulkBusyKey || !browserSupport || !preferences.isCurrent()) return;

    const nextValue = !getBulkSwitchState(scopeFeatures, toggles, browserSupport).allEnabled;
    const updates = buildBulkToggleUpdates(scopeFeatures, nextValue, browserSupport);
    const updateCount = Object.keys(updates).length;
    if (!updateCount) return;

    setBulkBusyKey(scopeKey);
    setBulkStatus(translate('commonSaving'));
    applyFeatureToggleUpdatesFromUserGesture(updates, toggles, {
      confirmActivation: (message) => window.confirm(message),
      beforeCommit: () => { if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.')); },
    })
      .then((result) => {
        if (result.status === 'cancelled') {
          setBulkStatus(translate('optionsBulkCancelled'));
          return;
        }

        if (preferences.isCurrent()) setToggles(result.toggles);
        if (result.status === 'unchanged') {
          setBulkStatus(translate('optionsBulkNoChanges'));
          return;
        }

        setBulkStatus(translate('optionsBulkSaved'));
      })
      .catch((error: unknown) => {
        setBulkStatus(
          error instanceof Error
            ? error.message
            : translate('optionsBulkSaveFailed'),
        );
      })
      .finally(() => setBulkBusyKey(''));
  };

  return (
    <div className="nsp-stack nsp-modules-stack">
      <section className="nsp-tools">
        <label className="nsp-search">
          <Search size={16} />
          <input
            aria-label={translate('optionsModuleSearchAria')}
            data-testid="options-module-search"
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={translate('optionsModuleSearchPlaceholder')}
            type="search"
            value={query}
          />
        </label>
        <div className="nsp-filter-bar" role="group" aria-label={translate('optionsModuleFiltersAria')}>
          {filterKeys.map((key) => (
            <button aria-pressed={filter === key} className={filter === key ? 'is-active' : ''} key={key} onClick={() => setFilter(key)} onFocus={(event) => {
              const button = event.currentTarget, bar = button.parentElement;
              if (!bar) return;
              const rect = button.getBoundingClientRect(), visibleLeft = bar.getBoundingClientRect().left + bar.clientLeft;
              const visibleRight = visibleLeft + bar.clientWidth;
              if (rect.left < visibleLeft) bar.scrollLeft -= visibleLeft - rect.left;
              else if (rect.right > visibleRight) bar.scrollLeft += rect.right - visibleRight;
            }} type="button">
              {filterLabel(key)}
            </button>
          ))}
        </div>
      </section>

      <div aria-live="polite" className="nsp-results-summary">
        {translate('optionsModulesShowing', { params: { visible: visibleFeatureCount, total: features.length } })}
        {filter !== 'all' ? ` ${translate('optionsModulesFilteredBy', { params: { filter: filterLabel(filter).toLocaleLowerCase() } })}` : ''}
        {query.trim() ? ` ${translate('optionsModulesMatching', { params: { query: query.trim() } })}` : ''}
      </div>
      <details className="nsp-global-bulk" data-testid="options-global-bulk-disclosure">
        <summary id="options-bulk-toggle-title">{translate('optionsBulkTitle')}</summary>
        <section className="nsp-bulk-panel" aria-labelledby="options-bulk-toggle-title">
        <div>
          <details className="nsp-bulk-explanation"><summary>{t('catalogueBulkDetails', 'How bulk changes work')}</summary><p>{sectionDescription('modules')}</p><p>{translate('optionsModuleGroupingHint')}</p><p>{translate('optionsBulkDescription')}</p></details>
          <div className="nsp-bulk-note">
            {translate('optionsBulkSupportedSummary', {
              params: {
                enabled: globalBulkState.enabledCount,
                total: globalBulkState.totalCount,
              },
            })}
            {globalBulkState.protectedCount > 0
              ? ` ${translatePlural(
                { one: 'optionsBulkUnavailableExcludedOne', other: 'optionsBulkUnavailableExcludedOther' },
                globalBulkState.protectedCount,
              )}`
              : ''}
          </div>
        </div>
        <RedwoodSwitch
          busy={bulkBusyKey === 'global'}
          checked={globalBulkState.allEnabled}
          disabled={!preferences.ready || Boolean(bulkBusyKey) || !browserSupport || globalBulkState.totalCount === 0}
          label={translate('optionsBulkAllModules')}
          labelElementId="options-bulk-toggle-label"
          labelledBy="options-bulk-toggle-title options-bulk-toggle-label"
          onToggle={() => runBulkToggle('global', features)}
          stateText={globalBulkState.stateText}
          testId="options-global-safe-toggle"
        />
        </section>
      </details>
      {bulkStatus ? (
        <div aria-live="polite" aria-atomic="true" className="nsp-row-status" data-testid="options-bulk-toggle-status">
          {bulkStatus}
        </div>
      ) : null}

      {groupedFeatures.map(({ groupKey, features: visibleGroupFeatures }) => {
        const allGroupFeatures = features.filter((feature) => feature.groupKey === groupKey);
        return (
        <section aria-labelledby={`options-group-title-${groupKey}`} className="nsp-section" data-feature-group={groupKey} key={groupKey}>
          <GroupHeader
            allFeatures={allGroupFeatures}
            browserSupport={browserSupport}
            busyKey={bulkBusyKey}
            groupKey={groupKey}
            onBulkToggle={runBulkToggle}
            toggles={toggles}
          />
          <div className="nsp-feature-rows">
            {visibleGroupFeatures.map((feature) => (
              <FeatureRow
                browserSupport={browserSupport}
                feature={feature}
                key={feature.id}
                settings={settings}
                setSettings={setSettings}
                setToggles={setToggles}
                toggles={toggles}
              />
            ))}
          </div>
        </section>
      );
      })}
    </div>
  );
}

function GroupHeader({
  allFeatures,
  browserSupport,
  busyKey,
  groupKey,
  onBulkToggle,
  toggles,
}: {
  allFeatures: readonly RegisteredFeatureDefinition[];
  browserSupport: BrowserSupport | null;
  busyKey: string;
  groupKey: FeatureGroupKey;
  onBulkToggle: (scopeKey: string, scopeFeatures: readonly RegisteredFeatureDefinition[]) => void;
  toggles: FeatureToggles;
}) {
  const switchState = getBulkSwitchState(allFeatures, toggles, browserSupport);
  const preferences = useContext(PreferenceReadContext);
  const switchKey = `group:${groupKey}`;
  return (
    <div className="nsp-group-header">
      <div>
        <h2 id={`options-group-title-${groupKey}`}>{featureGroupLabel(groupKey)}</h2>
        <span className="nsp-bulk-note">
          {translate('optionsBulkGroupSummary', {
            params: { enabled: switchState.enabledCount, total: switchState.totalCount },
          })}
        </span>
      </div>
      <RedwoodSwitch
        busy={busyKey === switchKey}
        checked={switchState.allEnabled}
        disabled={!preferences.ready || Boolean(busyKey) || switchState.totalCount === 0}
        label={translate('optionsBulkGroup')}
        labelElementId={`options-group-toggle-label-${groupKey}`}
        labelledBy={`options-group-title-${groupKey} options-group-toggle-label-${groupKey}`}
        onToggle={() => onBulkToggle(switchKey, allFeatures)}
        stateText={switchState.stateText}
        testId={`options-group-toggle-${groupKey}`}
      />
    </div>
  );
}

function TabGroupingRepairPanel({
  browserAvailability,
  detachNonNetSuiteTabs,
  disabled,
}: {
  browserAvailability: 'pending' | 'supported' | 'unsupported';
  detachNonNetSuiteTabs: boolean;
  disabled: boolean;
}): React.ReactElement {
  const [busy, setBusy] = useState<'scan' | 'repair' | null>(null);
  const [preview, setPreview] = useState<TabGroupingRepairPreview | null>(null);
  const [phase, setPhase] = useState<'idle' | 'stale' | 'disabled' | 'error' | 'uncertain' | 'context-error'>('idle');
  const [result, setResult] = useState<TabGroupingRepairResponse | null>(null);
  const [repairErrorKey, setRepairErrorKey] = useState<ReturnType<typeof tabGroupingRepairFailureMessageKey>>(null);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const requestAbortRef = useRef<AbortController | null>(null);
  const verificationVersionRef = useRef(0);
  const verifiedStorageRef = useRef<{ enabled: boolean; detach: boolean } | null>(null);
  const [storageVerified, setStorageVerified] = useState(false);
  const contextKey = `${browserAvailability}:${disabled}:${detachNonNetSuiteTabs}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const previousContextRef = useRef(contextKey);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; generationRef.current += 1; requestAbortRef.current?.abort(); };
  }, []);
  useEffect(() => {
    const verifyStorage = async () => {
      const version = ++verificationVersionRef.current;
      // Invalidate synchronously, before storage reads or React's next render.
      generationRef.current += 1;
      verifiedStorageRef.current = null;
      setStorageVerified(false);
      setPreview(null);
      setResult(null);
      setPhase('stale');
      try {
        const verifiedContext = await readTabGroupingRepairContext();
        if (!mountedRef.current || version !== verificationVersionRef.current) return;
        verifiedStorageRef.current = verifiedContext;
        setStorageVerified(true);
      } catch {
        if (mountedRef.current && version === verificationVersionRef.current) setPhase('context-error');
      }
    };
    void verifyStorage();
    const unsubscribe = subscribeToFeatureStorage(({ settingsChanged, togglesChanged }) => {
      if (settingsChanged || togglesChanged) void verifyStorage();
    });
    return () => { verificationVersionRef.current += 1; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (previousContextRef.current === contextKey) return;
    previousContextRef.current = contextKey;
    generationRef.current += 1;
    setPreview(null);
    setResult(null);
    setPhase(disabled ? 'disabled' : 'stale');
  }, [contextKey, disabled]);

  const run = async (action: 'scan' | 'repair') => {
    if (browserAvailability !== 'supported' || busyRef.current || disabled || !verifiedStorageRef.current?.enabled
      || verifiedStorageRef.current.detach !== detachNonNetSuiteTabs
      || (action === 'repair' && (recoveryBlocked || !hasTabGroupingRepairChanges(preview)))) return;
    busyRef.current = true;
    const controller = new AbortController();
    requestAbortRef.current = controller;
    const generation = ++generationRef.current;
    const isCurrent = () => mountedRef.current && generationRef.current === generation && contextRef.current === contextKey;
    setBusy(action);
    setRepairErrorKey(null);
    setResult(null);
    setPreview(null);
    try {
      const correlationId = `nsp_tab_repair_${crypto.randomUUID().replace(/-/g, '')}`;
      const response = await requestTabGroupingRepair({
        action, correlationId, detachNonNetSuiteTabs,
        ...(action === 'repair' && preview ? { expectedDigest: preview.digest } : {}),
        source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
      }, { signal: controller.signal });
      if (!isCurrent()) return;
      setResult(response);
      setRepairErrorKey(response.ok ? null : 'tabRepairEngineRejected');
      setRecoveryBlocked(response.recoveryBlocked);
      setPreview(response.ok ? response.preview : null);
      setPhase('idle');
    } catch (error) {
      if (!isCurrent()) return;
      setRepairErrorKey(tabGroupingRepairFailureMessageKey(error));
      setPreview(null);
      setPhase(action === 'repair' ? 'uncertain' : 'error');
      if (action === 'repair') setRecoveryBlocked(true);
    } finally {
      if (requestAbortRef.current === controller) requestAbortRef.current = null;
      busyRef.current = false;
      if (mountedRef.current) setBusy(null);
    }
  };
  const outcomeKeys = {
    complete: 'tabRepairComplete', partial: 'tabRepairPartial', uncertain: 'tabRepairUncertain', refused: 'tabRepairRefused',
  } as const;
  const phaseKeys = {
    idle: 'tabRepairInitial', stale: 'tabRepairStale', disabled: 'tabRepairDisabled', error: 'tabRepairError', uncertain: 'tabRepairUncertain',
    'context-error': 'tabRepairContextUnavailable',
  } as const;
  const browserReason = browserAvailability === 'supported' ? null
    : translate(browserAvailability === 'pending' ? 'tabRepairBrowserPending' : 'tabRepairUnsupported');
  const statusBase = browserReason ?? (busy ? translate(busy === 'scan' ? 'tabRepairScanning' : 'tabRepairRepairing')
    : result?.action === 'repair'
      ? `${translate(outcomeKeys[result.outcome])} ${translate('tabRepairConfirmed', { params: {
        tabs: result.confirmed.repairedTabs, normalized: result.confirmed.normalizedGroups, outdated: result.confirmed.outdatedGroups,
      } })}`
      : result?.ok ? translate('tabRepairScanSummary', { params: { groups: result.preview.candidateGroups, tabs: result.preview.scannedTabs } })
        : translate(result ? 'tabRepairError' : phase === 'context-error' ? phaseKeys[phase] : disabled ? 'tabRepairDisabled' : phaseKeys[phase]));
  const status = `${statusBase}${!browserReason && !busy && repairErrorKey && (result && !result.ok || phase === 'error' || phase === 'uncertain') ? ` ${translate(repairErrorKey)}` : ''}`;
  const statusIsError = !browserReason && !busy && ((result && !result.ok) || phase === 'error' || phase === 'uncertain' || phase === 'context-error');
  const contextVerified = storageVerified && verifiedStorageRef.current?.enabled
    && verifiedStorageRef.current.detach === detachNonNetSuiteTabs;

  return (
    <section className="nsp-module-settings-panel" data-testid="tab-grouping-repair-panel" id="nsp-tab-grouping-repair-panel">
      <h3><SlidersHorizontal aria-hidden="true" size={14} />{translate('tabRepairHeading')}</h3>
      <p className="nsp-setting-description">
        {translate(detachNonNetSuiteTabs ? 'tabRepairDescriptionDetach' : 'tabRepairDescriptionRetain')}
      </p>
      <div className="nsp-grouping-toolbar">
        <button aria-busy={busy === 'scan'} data-testid="options-tab-repair-scan" disabled={disabled || !contextVerified || Boolean(busy)} onClick={() => void run('scan')} type="button">
          <Search aria-hidden="true" size={14} />{translate(busy === 'scan' ? 'tabRepairScanning' : 'tabRepairScan')}
        </button>
        <button
          aria-busy={busy === 'repair'}
          data-testid="options-tab-repair-run"
          disabled={disabled || !contextVerified || Boolean(busy) || recoveryBlocked || !hasTabGroupingRepairChanges(preview)}
          onClick={() => void run('repair')}
          type="button"
        >
          <RotateCcw aria-hidden="true" size={14} />{translate(busy === 'repair' ? 'tabRepairRepairing' : 'tabRepairRun')}
        </button>
      </div>
      {preview ? (
        <div className="nsp-grouping-summary" data-testid="tab-grouping-repair-summary">
          <span>{translate('tabRepairCandidates', { params: { count: preview.candidateGroups } })}</span>
          <span>{translate('tabRepairMovable', { params: { count: preview.movableTabs } })}</span>
          <span>{translate('tabRepairDuplicates', { params: { count: preview.duplicateGroups } })}</span>
          <span>{translate('tabRepairFragmented', { params: { count: preview.fragmentedGroups } })}</span>
          {preview.outdatedGroups ? <span>{translate('tabRepairOutdated', { params: { count: preview.outdatedGroups } })}</span> : null}
          {preview.unsortedGroups ? <span>{translate('tabRepairUnsorted', { params: { count: preview.unsortedGroups } })}</span> : null}
          <span>{translate('tabRepairIgnored', { params: { count: preview.ignoredTabs } })}</span>
          {!detachNonNetSuiteTabs && preview.nonNetSuiteTabs > 0
            ? <span>{translate('tabRepairRetained', { params: { count: preview.nonNetSuiteTabs } })}</span> : null}
          {detachNonNetSuiteTabs
            ? <span>{translate('tabRepairDetach', { params: { count: preview.detachableNonNetSuiteTabs } })}</span> : null}
        </div>
      ) : null}
      {preview?.groups.length ? (
        <div className="nsp-repair-preview-list">
          {preview.groups.map((group) => (
            <div className="nsp-repair-preview-row" key={`${group.windowId}:${group.groupId}`}>
              <strong>{group.title}</strong>
              <span>
                {translate('tabRepairGroupSummary', { params: { tabs: group.tabCount, movable: group.movableTabs, ignored: group.ignoredTabs } })}
                {group.duplicate ? translate('tabRepairDuplicateSuffix') : ''}
                {group.outdated ? translate('tabRepairOutdatedSuffix') : ''}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div aria-live={statusIsError ? 'assertive' : 'polite'} aria-atomic="true" role={statusIsError ? 'alert' : 'status'} className="nsp-row-status">{status}</div>
      {recoveryBlocked ? <p role="status">{translate('tabRepairBlocked')}</p> : null}
    </section>
  );
}

// Only static catalogue descendants are memoized. Preference controls/callbacks
// stay in FeatureRow; locale subscriptions and descendant state updates remain live.
const FeatureIdentity = React.memo(function FeatureIdentity({ feature }: { feature: RegisteredFeatureDefinition }) {
  useLocale();
  const featureNameElementId = `options-feature-name-${feature.id}`;
  return (<>
        <span className="nsp-icon-shell">
          <FeatureIcon iconKey={feature.iconKey} size={16} />
        </span>
        <span className="nsp-feature-name">
          <strong id={featureNameElementId}>{t(feature.nameKey, feature.id)}</strong>
          <small>{t(feature.descriptionKey, '')}</small>
        </span>
  </>);
});

const FeatureStaticDetails = React.memo(function FeatureStaticDetails({ feature }: { feature: RegisteredFeatureDefinition }) {
  useLocale();
  const contributors = getFeatureContributors(feature);
  const sourceCredits = getFeatureSourceCredits(feature.inspirations);
  return (<>
        <div className="nsp-metadata-grid">
          <span>ID</span><code>{feature.id}</code>
          <span>Author</span><strong>{feature.author}</strong>
          <span>License</span><strong>{feature.license}</strong>
          <span>Browser</span>
          <strong>
            {feature.browserSupport.chromium ? 'Chromium ' : ''}
            {feature.browserSupport.firefox ? 'Firefox ' : ''}
            {feature.browserSupport.safari ? 'Safari' : ''}
          </strong>
        </div>

        <ContributorCredits contributors={contributors} featureId={feature.id} />
        <SourceCredits credits={sourceCredits} featureId={feature.id} />
  </>);
});

function FeatureRow({
  browserSupport,
  feature,
  settings,
  setSettings,
  setToggles,
  toggles,
}: {
  browserSupport: BrowserSupport | null;
  feature: RegisteredFeatureDefinition;
  settings: FeatureSettings;
  setSettings: React.Dispatch<React.SetStateAction<FeatureSettings>>;
  setToggles: React.Dispatch<React.SetStateAction<FeatureToggles>>;
  toggles: FeatureToggles;
}) {
  const preferences = useContext(PreferenceReadContext);
  const enabled = preferences.verified && isFeatureEnabled(feature, toggles);
  const supported = Boolean(
    browserSupport && isFeatureSupported(feature.browserSupport, browserSupport),
  );
  const tabGroupingSettingsUnavailable = feature.id === 'tab-grouping' && !supported;
  const resolvedSettings = getResolvedFeatureSettings(feature, settings);
  const dependentFeatures = useMemo(() => getDependentFeatures(feature.id, featureRegistry), [feature.id]);
  const requiredFeatures = useMemo(() => {
    const requiredIds = feature.requiredFeatureIds ?? [];
    return requiredIds
      .map((id) => featureRegistry.find((candidate) => candidate.id === id))
      .filter((candidate): candidate is RegisteredFeatureDefinition => Boolean(candidate));
  }, [feature.requiredFeatureIds]);
  const enabledDependents = dependentFeatures.filter((candidate) => isFeatureEnabled(candidate, toggles));
  const inactiveDependents = dependentFeatures.filter((candidate) => !isFeatureEnabled(candidate, toggles));
  const disableBlockedByDependents = enabled && enabledDependents.length > 0;
  const [busyKey, setBusyKey] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [rowStatus, setRowStatus] = useState('');
  const busyRef = useRef(false);
  const settingSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const settingSaveSequenceRef = useRef(0);

  const runRowUpdate = async (
    key: string,
    action: () => Promise<'cancelled' | void>,
  ) => {
    if (!preferences.isCurrent() || busyRef.current || (key !== 'toggle' && tabGroupingSettingsUnavailable)) return;

    busyRef.current = true;
    setBusyKey(key);
    setRowStatus('Saving...');
    try {
      const outcome = await action();
      setRowStatus(outcome === 'cancelled' ? 'Activation cancelled.' : 'Saved.');
    } catch (error) {
      setRowStatus(
        error instanceof Error
          ? error.message
          : 'Unable to save. Try again from a fresh Options tab.',
      );
    } finally {
      busyRef.current = false;
      setBusyKey('');
    }
  };

  const queueSettingUpdate = (key: string, nextValue: FeatureSettingValue) => {
    if (!preferences.isCurrent() || tabGroupingSettingsUnavailable) return;
    const sequence = settingSaveSequenceRef.current + 1;
    settingSaveSequenceRef.current = sequence;
    setSettings((current) => ({
      ...current,
      [feature.id]: { ...(current[feature.id] ?? {}), [key]: nextValue },
    }));
    setRowStatus('Saving...');

    const save = settingSaveQueueRef.current
      .catch(() => undefined)
      .then(() => {
        if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.'));
        return setFeatureSetting(feature.id, key, nextValue);
      });
    settingSaveQueueRef.current = save;
    save
      .then(() => {
        if (settingSaveSequenceRef.current === sequence) setRowStatus('Saved.');
      })
      .catch((error) => {
        if (settingSaveSequenceRef.current !== sequence) return;
        setRowStatus(
          error instanceof Error
            ? error.message
            : 'Unable to save. Try again from a fresh Options tab.',
        );
      });
  };

  const switchDisabled =
    !preferences.ready || Boolean(busyKey) || !browserSupport || (!supported && !enabled) || disableBlockedByDependents;
  const switchBusy = busyKey === 'toggle';
  const settingsCount = feature.settings?.length ?? 0;
  const hasSettings = settingsCount > 0;
  const settingsNoun = t(
    settingsCount === 1 ? 'optionsModuleSettingsBadgeSingular' : 'optionsModuleSettingsBadgePlural',
    settingsCount === 1 ? 'setting' : 'settings',
  );
  const settingsBadgeLabel = `${settingsCount} ${settingsNoun}`;
  const settingsBadgeAria = t('optionsModuleSettingsBadgeAria', 'This module has additional settings');
  const featureNameElementId = `options-feature-name-${feature.id}`;
  const settingsHeadingElementId = `options-feature-settings-heading-${feature.id}`;
  const switchLabelElementId = `options-feature-toggle-label-${feature.id}`;
  const dependencyLockElementId = 'options-feature-dependency-lock-' + feature.id;
  const toggleFeature = () => {
    if (switchDisabled) return;

    const nextValue = !enabled;
    runRowUpdate('toggle', async () => {
      const result = await setFeatureEnabledFromUserGesture(feature.id, nextValue, toggles, {
        confirmActivation: (message) => window.confirm(message),
        beforeCommit: () => { if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.')); },
      });
      if (result.status === 'cancelled') return 'cancelled';
      if (preferences.isCurrent()) setToggles(result.toggles);
    }).catch(() => undefined);
  };

  return (
    <details
      className={hasSettings ? 'nsp-feature-row has-settings' : 'nsp-feature-row'}
      data-testid={`options-feature-${feature.id}`}
      onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
    >
      <summary>
        <FeatureIdentity feature={feature} />
        <span className="nsp-pill-row">
          {hasSettings ? (
            <span
              aria-label={settingsBadgeAria}
              className="nsp-settings-badge"
              data-testid={`options-feature-settings-badge-${feature.id}`}
              title={settingsBadgeAria}
            >
              <SlidersHorizontal aria-hidden="true" size={13} />
              {settingsBadgeLabel}
            </span>
          ) : null}
          <span>{featureRiskLabel(feature.riskLevel)}</span>
          <span>{featureSurfaceLabel(feature.surface)}</span>
          <span data-testid={`options-feature-availability-${feature.id}`}>
            {!preferences.verified ? t('cataloguePreferencesUnknown', 'Preference unknown')
              : !browserSupport ? t('catalogueCapabilityUnknown', 'Browser capability not verified')
              : !supported ? t('catalogueBrowserUnavailable', 'Unavailable in this browser')
              : requiredFeatures.some(required => !isFeatureEnabled(required, toggles)) ? t('catalogueDependencyUnavailable', 'Required dependency is off')
              : enabled ? t('catalogueExecutionUnknown', 'Saved on; execution on a target page is not confirmed.') : t('catalogueSavedDisabled', 'Saved off')}
          </span>
          {feature.experimental ? <span className="is-warning">experimental</span> : null}
          {browserSupport && !supported ? <span className="is-warning">unavailable in this browser</span> : null}
        </span>
        <RedwoodSwitch
          busy={switchBusy}
          checked={enabled}
          describedBy={disableBlockedByDependents ? dependencyLockElementId : undefined}
          disabled={switchDisabled}
          label={translate('optionsEnabledLabel')}
          labelElementId={switchLabelElementId}
          labelledBy={`${featureNameElementId} ${switchLabelElementId}`}
          onToggle={toggleFeature}
          stateText={
            !preferences.verified || !browserSupport
              ? translate('commonChecking')
              : !supported
                ? (enabled ? translate('commonDisable') : translate('commonUnavailable'))
                : disableBlockedByDependents
                  ? translate('commonRequired')
                  : undefined
          }
          stopPropagation
          testId={`options-feature-toggle-${feature.id}`}
        />
        <span
          aria-hidden="true"
          className="nsp-feature-chevron"
          data-state={detailsOpen ? 'open' : 'closed'}
          data-testid={`options-feature-chevron-${feature.id}`}
        >
          <ChevronDown size={16} />
        </span>
        {disableBlockedByDependents ? (
          <span
            className="nsp-dependency-lock"
            data-testid={'options-feature-dependency-lock-' + feature.id}
            id={dependencyLockElementId}
            role="status"
          >
            <CircleAlert aria-hidden="true" size={14} />
            <span className="nsp-dependency-lock-content">
              <strong>{translate('shellOptionsStaysEnabled', { params: { name: t(feature.nameKey, feature.id) } })}</strong>
              <span>{t('shellOptionsRequiredBy', 'Currently required by:')}</span>
              <span aria-label={t('shellOptionsEnabledDependentsAria', 'Enabled modules requiring this module')} className="nsp-dependency-chip-list">
                {enabledDependents.map((dependent) => (
                  <span className="nsp-dependency-chip is-active" key={dependent.id}>
                    {t(dependent.nameKey, dependent.id)}
                  </span>
                ))}
              </span>
              <span>{translatePlural({ zero: 'shellOptionsDisableDependentOther', one: 'shellOptionsDisableDependentOne', other: 'shellOptionsDisableDependentOther' }, enabledDependents.length)}</span>
            </span>
          </span>
        ) : null}
      </summary>

      <div className="nsp-feature-details">
        {requiredFeatures.length > 0 ? (
          <div
            className="nsp-required-info"
            data-testid={'options-feature-required-info-' + feature.id}
          >
            <span>{t('optionsFeatureRequiresLabel', 'Requires:')}</span>
            <div aria-label={t('shellOptionsRequiredModulesAria', 'Required modules for this feature')} className="nsp-dependency-chip-list">
              {requiredFeatures.map((required) => (
                <span
                  className={isFeatureEnabled(required, toggles) ? 'nsp-dependency-chip is-active' : 'nsp-dependency-chip'}
                  key={required.id}
                >
                  {t(required.nameKey, required.id)}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {inactiveDependents.length > 0 ? (
          <details
            className="nsp-dependent-info"
            data-testid={'options-feature-dependent-info-' + feature.id}
          >
            <summary>
              {translatePlural({ zero: 'shellOptionsOtherDependentOther', one: 'shellOptionsOtherDependentOne', other: 'shellOptionsOtherDependentOther' }, inactiveDependents.length, { params: { name: t(feature.nameKey, feature.id) } })}
            </summary>
            <div aria-label={t('shellOptionsInactiveDependentsAria', 'Inactive modules that also require this module')} className="nsp-dependency-chip-list">
              {inactiveDependents.map((dependent) => (
                <span className="nsp-dependency-chip" key={dependent.id}>
                  {t(dependent.nameKey, dependent.id)}
                </span>
              ))}
            </div>
          </details>
        ) : null}
        <FeatureStaticDetails feature={feature} />
        {detailsOpen ? <ModuleCreditDetails featureId={feature.id} /> : null}

        {hasSettings ? (
          <fieldset disabled={!preferences.ready} aria-labelledby={settingsHeadingElementId} className="nsp-module-settings-panel">
            <h3 id={settingsHeadingElementId}>
              <SlidersHorizontal size={14} />
              {t('optionsModuleSettingsHeading', 'Module settings')}
            </h3>
            <div className="nsp-settings-grid">
              {feature.settings?.map((setting) => {
                const currentValue = resolvedSettings[setting.key];
                const testId = `options-setting-${feature.id}-${setting.key}`;
                const labelElementId = `${testId}-label`;
                const settingLabel = t(setting.labelKey, setting.key);
                const settingDescription = setting.descriptionKey ? t(setting.descriptionKey, '') : '';

                if (feature.id === 'role-account-switcher' && setting.key === ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY) {
                  return (
                    <AccountSwitcherGroupingStudio
                      currentValue={currentValue}
                      description={settingDescription}
                      disabled={Boolean(busyKey)}
                      key={setting.key}
                      label={settingLabel}
                      labelElementId={labelElementId}
                      onSave={async (nextValue) => {
                        if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.'));
                        await setFeatureSetting(feature.id, setting.key, nextValue);
                        setSettings((current) => ({
                          ...current,
                          [feature.id]: { ...(current[feature.id] ?? {}), [setting.key]: nextValue },
                        }));
                      }}
                      testId={testId}
                    />
                  );
                }

                if (setting.control === 'toggle') {
                  const settingBusy = busyKey === setting.key;
                  const toggleSetting = () => {
                    if (busyKey || tabGroupingSettingsUnavailable) return;

                    const nextValue = !Boolean(currentValue);
                    runRowUpdate(setting.key, async () => {
                      await setFeatureSetting(feature.id, setting.key, nextValue);
                      setSettings((current) => ({
                        ...current,
                        [feature.id]: { ...(current[feature.id] ?? {}), [setting.key]: nextValue },
                      }));
                    }).catch(() => undefined);
                  };

                  return (
                    <SettingRow
                      description={settingDescription}
                      key={setting.key}
                      label={settingLabel}
                      labelElementId={labelElementId}
                    >
                      <RedwoodSwitch
                        busy={settingBusy}
                        checked={Boolean(currentValue)}
                        className="nsp-setting-switch"
                        disabled={Boolean(busyKey) || tabGroupingSettingsUnavailable}
                        label={translate('optionsEnabledLabel')}
                        labelledBy={labelElementId}
                        onToggle={toggleSetting}
                        testId={testId}
                      />
                    </SettingRow>
                  );
                }

                if (setting.control === 'select' && setting.options?.length) {
                  const selectedValue = String(currentValue ?? setting.defaultValue ?? '');
                  const hasSelectedOption = setting.options.some((option) => option.value === selectedValue);
                  return (
                    <SettingRow
                      description={settingDescription}
                      key={setting.key}
                      label={settingLabel}
                      labelElementId={labelElementId}
                    >
                      <select
                        aria-labelledby={labelElementId}
                        data-testid={testId}
                        disabled={Boolean(busyKey)}
                        onChange={(event) => {
                          const nextValue = event.currentTarget.value;
                          runRowUpdate(setting.key, async () => {
                            await setFeatureSetting(feature.id, setting.key, nextValue);
                            setSettings((current) => ({
                              ...current,
                              [feature.id]: { ...(current[feature.id] ?? {}), [setting.key]: nextValue },
                            }));
                          }).catch(() => undefined);
                        }}
                        value={selectedValue}
                      >
                        {!hasSelectedOption && selectedValue ? (
                          <option value={selectedValue}>{selectedValue}</option>
                        ) : null}
                        {setting.options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {t(option.labelKey, option.value)}
                          </option>
                        ))}
                      </select>
                    </SettingRow>
                  );
                }

                if (setting.control === 'textarea') {
                  return (
                    <SettingRow
                      description={settingDescription}
                      key={setting.key}
                      label={settingLabel}
                      labelElementId={labelElementId}
                      multiline
                    >
                      <textarea
                        aria-labelledby={labelElementId}
                        data-testid={testId}
                        disabled={Boolean(busyKey)}
                        onChange={(event) => {
                          const nextValue = event.currentTarget.value;
                          setSettings((current) => ({
                            ...current,
                            [feature.id]: { ...(current[feature.id] ?? {}), [setting.key]: nextValue },
                          }));
                        }}
                        onBlur={(event) => queueSettingUpdate(setting.key, event.currentTarget.value)}
                        value={String(currentValue ?? '')}
                      />
                    </SettingRow>
                  );
                }

                return (
                  <SettingRow
                    description={settingDescription}
                    key={setting.key}
                    label={settingLabel}
                    labelElementId={labelElementId}
                  >
                    <input
                      aria-labelledby={labelElementId}
                      data-testid={testId}
                      disabled={Boolean(busyKey)}
                      onChange={(event) => {
                        const rawValue = event.currentTarget.value;
                        setSettings((current) => ({
                          ...current,
                          [feature.id]: { ...(current[feature.id] ?? {}), [setting.key]: rawValue },
                        }));
                      }}
                      onBlur={(event) => {
                        const rawValue = event.currentTarget.value;
                        const nextValue = setting.control === 'number' ? Number(rawValue || 0) : rawValue;
                        queueSettingUpdate(setting.key, nextValue);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                      }}
                      type={setting.control === 'number' ? 'number' : 'text'}
                      value={String(currentValue ?? '')}
                    />
                  </SettingRow>
                );
              })}

              <button
                className="nsp-reset-button"
                data-testid={`options-reset-${feature.id}`}
                disabled={Boolean(busyKey) || tabGroupingSettingsUnavailable}
                onClick={() => {
                  runRowUpdate('reset', async () => {
                    await resetFeatureSettings(feature.id);
                    setSettings((current) => {
                      const next = { ...current };
                      delete next[feature.id];
                      return next;
                    });
                  }).catch(() => undefined);
                }}
                type="button"
              >
                <RotateCcw size={14} />
                {t('optionsResetFeatureSettings', 'Reset feature settings')}
              </button>
            </div>
          </fieldset>
        ) : null}

        {feature.id === 'tab-grouping' && feature.browserSupport.chromium ? (
          <TabGroupingRepairPanel
            browserAvailability={!browserSupport ? 'pending' : supported ? 'supported' : 'unsupported'}
            detachNonNetSuiteTabs={resolvedSettings.detachNonNetSuiteTabs === true}
            disabled={Boolean(busyKey) || !enabled || !supported}
          />
        ) : null}

        {feature.id === 'color-theme' ? (
          <fieldset disabled={!preferences.ready} className="nsp-preference-controls">
          <ColorThemeStudio
            selectedThemeId={String(resolvedSettings.themePalette ?? 'graphite')}
            setSettings={setSettings}
          />
          </fieldset>
        ) : null}

        {rowStatus ? (
          <div aria-live="polite" className="nsp-row-status" data-testid={`options-feature-status-${feature.id}`}>
            {rowStatus}
          </div>
        ) : null}
      </div>
    </details>
  );
}

type AccountSwitcherGroupingStudioProps = {
  currentValue: FeatureSettingValue;
  description: string;
  disabled: boolean;
  label: string;
  labelElementId: string;
  onSave: (nextValue: string) => Promise<void>;
  testId: string;
};

type GroupingRow = {
  bucketKey: string;
  familyAlias: string;
  favorite: boolean;
  id: string;
  label: string;
};

type CapturedAccountRow = {
  accountId: string;
  environmentLabel: string;
  groupKey: string;
  groupLabel: string;
  originalLabel: string;
  sortPriority: number;
};

function isTechnicalGroupLabel(label: string | undefined, groupKey: string): boolean {
  const normalized = label?.trim().toLowerCase() ?? '';
  return !normalized || normalized === groupKey.toLowerCase() || /^account-[a-z0-9_-]+$/.test(normalized);
}

function createInitialGroupingConfigText(value: FeatureSettingValue): string {
  const parsed = parseAccountSwitcherGroupingConfigJson(value);
  return serializeAccountSwitcherGroupingConfig(parsed ?? createDefaultAccountSwitcherGroupingConfig());
}

function getGroupingRows(config: AccountSwitcherGroupingConfigV1): GroupingRow[] {
  const ids = new Set<string>([
    ...config.order,
    ...Object.keys(config.roots),
    ...Object.keys(config.bucketAssignments),
  ]);

  return Array.from(ids)
    .filter(Boolean)
    .map((id) => ({
      bucketKey: config.bucketAssignments[id] ?? 'default',
      familyAlias: config.accountFamilyAliases[id] ?? '',
      favorite: config.favorites.includes(id),
      id,
      label: config.roots[id] ?? id,
    }));
}

function getGroupingBucketOptions(
  config: AccountSwitcherGroupingConfigV1,
): Array<{ displayMode: AccountSwitcherGroupingBucketDisplayMode; key: string; label: string }> {
  const bucketKeys = new Set<string>(['default', ...Object.keys(config.labels), ...Object.values(config.bucketAssignments)]);
  const hiddenBuckets = new Set(config.hiddenBuckets);
  const bucketOrder = new Map(config.bucketOrder.map((key, index) => [key, index]));

  return Array.from(bucketKeys)
    .filter((key) => Boolean(key) && (key === 'default' || !hiddenBuckets.has(key)))
    .map((key) => ({
      displayMode: getBucketDisplayMode(config, key),
      key,
      label: key === 'default' ? 'Default' : config.labels[key] ?? key,
    }))
    .sort((a, b) => {
      const aOrder = bucketOrder.get(a.key) ?? Number.POSITIVE_INFINITY;
      const bOrder = bucketOrder.get(b.key) ?? Number.POSITIVE_INFINITY;
      if (aOrder !== bOrder) return aOrder - bOrder;
      if (a.key === 'default') return -1;
      if (b.key === 'default') return 1;
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
    });
}

function cloneGroupingConfig(config: AccountSwitcherGroupingConfigV1): AccountSwitcherGroupingConfigV1 {
  return {
    ...config,
    accountAliases: { ...config.accountAliases },
    accountFamilyAliases: { ...config.accountFamilyAliases },
    bucketAssignments: { ...config.bucketAssignments },
    bucketDisplayModes: { ...config.bucketDisplayModes },
    bucketOrder: [...config.bucketOrder],
    favorites: [...config.favorites],
    hiddenBuckets: [...config.hiddenBuckets],
    labels: { ...config.labels },
    order: [...config.order],
    rootLabelPriorities: { ...config.rootLabelPriorities },
    roots: { ...config.roots },
  };
}

function ensureGroupingOrder(config: AccountSwitcherGroupingConfigV1): string[] {
  const ordered = new Set(config.order);
  for (const id of [...Object.keys(config.roots), ...Object.keys(config.bucketAssignments)]) {
    if (id) ordered.add(id);
  }
  return Array.from(ordered);
}

function ensureGroupingBucketOrder(config: AccountSwitcherGroupingConfigV1): string[] {
  const hiddenBuckets = new Set(config.hiddenBuckets);
  const knownBuckets = new Set<string>(['default']);
  for (const key of Object.keys(config.labels)) {
    if (key !== 'default' && !hiddenBuckets.has(key)) knownBuckets.add(key);
  }
  for (const key of Object.values(config.bucketAssignments)) {
    if (key === 'default' || (config.labels[key] && !hiddenBuckets.has(key))) knownBuckets.add(key);
  }

  const ordered = new Set(config.bucketOrder.filter((key) => knownBuckets.has(key)));
  ordered.add('default');
  for (const key of Object.keys(config.labels)) {
    if (key !== 'default' && !hiddenBuckets.has(key)) ordered.add(key);
  }
  for (const key of Object.values(config.bucketAssignments)) {
    if (key === 'default' || (config.labels[key] && !hiddenBuckets.has(key))) ordered.add(key);
  }
  return Array.from(ordered);
}

function AccountSwitcherGroupingStudio({
  currentValue,
  description,
  disabled,
  label,
  labelElementId,
  onSave,
  testId,
}: AccountSwitcherGroupingStudioProps) {
  const [configText, setConfigText] = useState(() => createInitialGroupingConfigText(currentValue));
  const [detectedConfig, setDetectedConfig] = useState<AccountSwitcherGroupingConfigV1 | null>(null);
  const [groupFilter, setGroupFilter] = useState('');
  const [exactAliasAccountId, setExactAliasAccountId] = useState('');
  const [exactAliasLabel, setExactAliasLabel] = useState('');
  const [capturedAccounts, setCapturedAccounts] = useState<CapturedAccountRow[]>([]);
  const [status, setStatus] = useState<OwnedShellStatus>({ key: 'shellGroupingReady' });
  const [localBusyAction, setLocalBusyAction] = useState('');
  const initialCurrentValueRef = useRef(currentValue);
  const currentValueRef = useRef(currentValue);
  const lastSubmittedValueRef = useRef<string | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const autoSaveSequenceRef = useRef(0);
  const autoSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const onSaveRef = useRef(onSave);
  const preferences = useContext(PreferenceReadContext);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    if (currentValueRef.current === currentValue) return;
    currentValueRef.current = currentValue;
    if (String(currentValue ?? '') === lastSubmittedValueRef.current) return;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    autoSaveSequenceRef.current += 1;
    setConfigText(createInitialGroupingConfigText(currentValue));
  }, [currentValue]);

  useEffect(() => () => {
    if (autoSaveTimerRef.current !== null) window.clearTimeout(autoSaveTimerRef.current);
  }, []);

  useEffect(() => {
    let cancelled = false;
    browser.storage.local
      .get(ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY as any)
      .then((result) => {
        if (cancelled) return;
        const detected = parseAccountSwitcherGroupingConfigJson(
          (result as Record<string, unknown>)?.[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY],
        );
        setDetectedConfig(detected);
        const count = detected ? getGroupingRows(detected).length : 0;
        setStatus(count ? { keys: { one: 'shellGroupingDetectedOne', other: 'shellGroupingDetectedOther' }, count } : { key: 'shellGroupingDetectHint' });

        if (detected && !String(initialCurrentValueRef.current ?? '').trim()) {
          setConfigText(serializeAccountSwitcherGroupingConfig(detected));
        }
      })
      .catch(() => {
        if (!cancelled) setStatus({ key: 'shellGroupingReadFailed' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const parsedConfig = useMemo(() => parseAccountSwitcherGroupingConfigJson(configText), [configText]);
  const activeConfig = parsedConfig ?? createDefaultAccountSwitcherGroupingConfig();
  const groupingRows = useMemo(() => getGroupingRows(activeConfig), [activeConfig]);
  const bucketOptions = useMemo(() => getGroupingBucketOptions(activeConfig), [activeConfig]);
  const detectedCount = detectedConfig ? getGroupingRows(detectedConfig).length : 0;
  const rowOrderIndexById = useMemo(() => new Map(groupingRows.map((row, index) => [row.id, index])), [groupingRows]);
  const filteredGroupingRows = useMemo(() => {
    const filter = groupFilter.trim().toLowerCase();
    if (!filter) return groupingRows;
    return groupingRows.filter((row) => `${row.id} ${row.label} ${row.familyAlias} ${row.bucketKey}`.toLowerCase().includes(filter));
  }, [groupFilter, groupingRows]);

  const cancelScheduledAutoSave = () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    autoSaveSequenceRef.current += 1;
  };

  const enqueueSave = (serialized: string, sequence: number, successMessage: OwnedShellStatus) => {
    lastSubmittedValueRef.current = serialized;
    const save = autoSaveQueueRef.current
      .catch(() => undefined)
      .then(() => {
        if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.'));
        return onSaveRef.current(serialized);
      });
    autoSaveQueueRef.current = save;
    return save
      .then(() => {
        if (autoSaveSequenceRef.current === sequence) setStatus(successMessage);
      })
      .catch((error) => {
        if (autoSaveSequenceRef.current === sequence && lastSubmittedValueRef.current === serialized) {
          lastSubmittedValueRef.current = null;
        }
        throw error;
      });
  };

  const scheduleAutoSave = (serialized: string) => {
    if (autoSaveTimerRef.current !== null) window.clearTimeout(autoSaveTimerRef.current);
    const sequence = autoSaveSequenceRef.current + 1;
    autoSaveSequenceRef.current = sequence;
    setStatus({ key: 'shellGroupingQueued' });
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (autoSaveSequenceRef.current === sequence) setStatus({ key: 'shellGroupingSaving' });
      void enqueueSave(serialized, sequence, { key: 'shellGroupingSaved' }).catch((error) => {
        if (autoSaveSequenceRef.current !== sequence) return;
        setStatus(error instanceof Error ? error.message : { key: 'shellGroupingAutoSaveFailed' });
      });
    }, 400);
  };

  const updateConfig = (updater: (next: AccountSwitcherGroupingConfigV1) => void) => {
    if (!parsedConfig) {
      setStatus({ key: 'shellGroupingFixJson' });
      return;
    }

    const next = cloneGroupingConfig(parsedConfig);
    updater(next);
    next.order = ensureGroupingOrder(next);
    next.bucketOrder = ensureGroupingBucketOrder(next);
    const serialized = serializeAccountSwitcherGroupingConfig(next);
    setConfigText(serialized);
    scheduleAutoSave(serialized);
  };

  const runStudioAction = async (actionId: string, action: () => Promise<void> | void) => {
    if (!preferences.isCurrent() || disabled || localBusyAction) return;
    setLocalBusyAction(actionId);
    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : { key: 'shellGroupingUpdateFailed' });
    } finally {
      setLocalBusyAction('');
    }
  };

  const saveDraft = async () => {
    if (!parsedConfig) {
      setStatus({ key: 'shellGroupingInvalidSave' });
      return;
    }

    const serialized = serializeAccountSwitcherGroupingConfig(parsedConfig);
    cancelScheduledAutoSave();
    const sequence = autoSaveSequenceRef.current;
    await enqueueSave(serialized, sequence, { key: 'shellGroupingConfigSaved' });
    setConfigText(serialized);
  };

  const useDetectedSeed = () => {
    if (!detectedConfig) return;
    const serialized = serializeAccountSwitcherGroupingConfig(detectedConfig);
    setConfigText(serialized);
    scheduleAutoSave(serialized);
  };

  const importCapturedAccounts = async () => {
    const stored = await browser.storage.local.get(
      ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY as any,
    );
    const accounts = normalizeRoleAccountSwitcherAccountCatalog(
      (stored as Record<string, unknown>)[ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY],
    ).map((account): CapturedAccountRow => ({
      accountId: account.accountId,
      environmentLabel: account.environmentLabel,
      groupKey: account.groupKey,
      groupLabel: account.groupLabel,
      originalLabel: account.originalLabel,
      sortPriority: account.sortPriority,
    })).sort((a, b) =>
      a.groupLabel.localeCompare(b.groupLabel, undefined, { numeric: true, sensitivity: 'base' }) ||
      a.sortPriority - b.sortPriority ||
      a.accountId.localeCompare(b.accountId, undefined, { numeric: true, sensitivity: 'base' }),
    );
    if (!accounts.length) {
      setStatus({ key: 'shellGroupingNoCapture' });
      return;
    }

    const bestGroupLabels = new Map<string, CapturedAccountRow>();
    for (const account of accounts) {
      const current = bestGroupLabels.get(account.groupKey);
      if (!current || account.sortPriority < current.sortPriority) {
        bestGroupLabels.set(account.groupKey, account);
      }
    }
    updateConfig((next) => {
      const order = new Set(next.order);
      for (const [groupKey, account] of bestGroupLabels) {
        if (isTechnicalGroupLabel(next.roots[groupKey], groupKey)) {
          next.roots[groupKey] = account.groupLabel;
          next.rootLabelPriorities[groupKey] = account.sortPriority;
        }
        order.add(groupKey);
      }
      next.order = Array.from(order);
    });
    setCapturedAccounts(accounts);
    setStatus({ keys: { one: 'shellGroupingImportedOne', other: 'shellGroupingImportedOther' }, count: accounts.length });
  };

  const addCategory = () => {
    updateConfig((next) => {
      let index = 1;
      let key = 'custom';
      while (next.labels[key] || next.hiddenBuckets.includes(key)) {
        index += 1;
        key = `custom-${index}`;
      }
      next.labels[key] = index === 1 ? 'Custom' : `Custom ${index}`;
      next.bucketOrder = [...ensureGroupingBucketOrder(next).filter((entry) => entry !== key), key];
    });
  };

  const updateGroupLabel = (id: string, nextLabel: string) => {
    updateConfig((next) => {
      next.roots[id] = nextLabel;
      next.rootLabelPriorities[id] = -1;
    });
  };

  const updateAccountFamilyAlias = (id: string, nextLabel: string) => {
    updateConfig((next) => {
      const alias = nextLabel.trim();
      if (alias) next.accountFamilyAliases[id] = alias;
      else delete next.accountFamilyAliases[id];
    });
  };

  const addExactAccountAlias = () => {
    const accountId = normalizeAccountAliasKey(exactAliasAccountId);
    const alias = exactAliasLabel.trim();
    if (!accountId || !alias) {
      setStatus({ key: 'shellGroupingAliasRequired' });
      return;
    }
    updateConfig((next) => {
      next.accountAliases[accountId] = alias;
    });
    setExactAliasAccountId('');
    setExactAliasLabel('');
  };

  const updateExactAccountAlias = (accountId: string, nextLabel: string) => {
    updateConfig((next) => {
      const alias = nextLabel.trim();
      if (alias) next.accountAliases[accountId] = alias;
      else delete next.accountAliases[accountId];
    });
  };

  const updateGroupBucket = (id: string, bucketKey: string) => {
    updateConfig((next) => {
      if (bucketKey === 'default') {
        delete next.bucketAssignments[id];
      } else {
        next.bucketAssignments[id] = bucketKey;
      }
    });
  };

  const toggleGroupFavorite = (id: string) => {
    updateConfig((next) => {
      const favorites = new Set(next.favorites);
      if (favorites.has(id)) {
        favorites.delete(id);
      } else {
        favorites.add(id);
      }
      next.favorites = Array.from(favorites);
    });
  };

  const updateCategoryLabel = (bucketKey: string, nextLabel: string) => {
    updateConfig((next) => {
      if (bucketKey !== 'default') next.labels[bucketKey] = nextLabel;
    });
  };

  const updateCategoryDisplayMode = (
    bucketKey: string,
    displayMode: AccountSwitcherGroupingBucketDisplayMode,
  ) => {
    updateConfig((next) => {
      const defaultMode = bucketKey === 'default' ? 'grouped' : 'flat';
      if (displayMode === defaultMode && bucketKey !== 'default') {
        delete next.bucketDisplayModes[bucketKey];
      } else {
        next.bucketDisplayModes[bucketKey] = displayMode;
      }
    });
  };

  const deleteCategory = (bucketKey: string) => {
    updateConfig((next) => {
      delete next.labels[bucketKey];
      delete next.bucketDisplayModes[bucketKey];
      next.bucketOrder = next.bucketOrder.filter((entry) => entry !== bucketKey);
      next.hiddenBuckets = Array.from(new Set([...next.hiddenBuckets, bucketKey]));
      for (const [groupId, assignedBucketKey] of Object.entries(next.bucketAssignments)) {
        if (assignedBucketKey === bucketKey) delete next.bucketAssignments[groupId];
      }
    });
  };

  const moveGroup = (id: string, delta: -1 | 1) => {
    updateConfig((next) => {
      const order = ensureGroupingOrder(next);
      const index = order.indexOf(id);
      if (index < 0) return;
      const target = Math.max(0, Math.min(order.length - 1, index + delta));
      if (target === index) return;
      const [entry] = order.splice(index, 1);
      order.splice(target, 0, entry);
      next.order = order;
    });
  };

  const moveCategory = (bucketKey: string, delta: -1 | 1) => {
    updateConfig((next) => {
      const order = ensureGroupingBucketOrder(next);
      const index = order.indexOf(bucketKey);
      if (index < 0) return;
      const target = Math.max(0, Math.min(order.length - 1, index + delta));
      if (target === index) return;
      const [entry] = order.splice(index, 1);
      order.splice(target, 0, entry);
      next.bucketOrder = order;
    });
  };

  const controlsDisabled = disabled || Boolean(localBusyAction);

  return (
    <SettingRow description={description} label={label} labelElementId={labelElementId} multiline>
      <div className="nsp-grouping-studio" data-testid="account-switcher-grouping-studio">
        <div className="nsp-grouping-toolbar">
          <button
            aria-busy={localBusyAction === 'save'}
            disabled={controlsDisabled || !parsedConfig}
            onClick={() => runStudioAction('save', saveDraft)}
            type="button"
          >
            <Save size={14} />
            {localBusyAction === 'save' ? t('commonSaving', 'Saving...') : t('shellGroupingSaveConfig', 'Save config')}
          </button>
          <button disabled={controlsDisabled || !detectedConfig} onClick={() => runStudioAction('detected', useDetectedSeed)} type="button">
            <Upload size={14} />
            {t('shellGroupingUseDetected', 'Use detected')}
          </button>
          <button
            aria-busy={localBusyAction === 'accounts'}
            disabled={controlsDisabled || !parsedConfig}
            onClick={() => runStudioAction('accounts', importCapturedAccounts)}
            type="button"
          >
            <Upload size={14} />
            {localBusyAction === 'accounts' ? t('shellGroupingImporting', 'Importing...') : t('shellGroupingImportAccounts', 'Import accounts')}
          </button>
          <button
            disabled={controlsDisabled || !parsedConfig}
            onClick={() => {
              if (parsedConfig) exportJsonFile('role-account-switcher-config.json', parsedConfig);
            }}
            type="button"
          >
            <Download size={14} />
            {t('shellGroupingExport', 'Export')}
          </button>
          <button disabled={controlsDisabled || !parsedConfig} onClick={addCategory} type="button">
            <Plus size={14} />
            {t('shellGroupingAddCategory', 'Category')}
          </button>
        </div>

        <div className="nsp-grouping-summary">
          <span>{translatePlural({ zero: 'shellGroupingConfiguredOther', one: 'shellGroupingConfiguredOne', other: 'shellGroupingConfiguredOther' }, groupingRows.length)}</span>
          <span>{translatePlural({ zero: 'shellGroupingNamedOther', one: 'shellGroupingNamedOne', other: 'shellGroupingNamedOther' }, bucketOptions.length - 1)}</span>
          <span>{translatePlural({ zero: 'shellGroupingFavoriteOther', one: 'shellGroupingFavoriteOne', other: 'shellGroupingFavoriteOther' }, activeConfig.favorites.length)}</span>
          <span>{translatePlural({ zero: 'shellGroupingSeedOther', one: 'shellGroupingSeedOne', other: 'shellGroupingSeedOther' }, detectedCount)}</span>
        </div>

        <div className="nsp-grouping-editor-grid">
          <section className="nsp-grouping-subpanel nsp-grouping-categories-panel">
            <div className="nsp-grouping-subpanel-header">
              <h4>{t('shellGroupingCategories', 'Categories')}</h4>
              <span>{bucketOptions.length}</span>
            </div>
            <div className="nsp-grouping-category-list">
              {bucketOptions.map((bucket, bucketIndex, orderedBuckets) => (
                <div className="nsp-grouping-category-row" key={bucket.key}>
                  <code>{bucket.key}</code>
                  <input
                    disabled={controlsDisabled || !parsedConfig || bucket.key === 'default'}
                    onChange={(event) => updateCategoryLabel(bucket.key, event.currentTarget.value)}
                    title={bucket.key === 'default' ? t('shellGroupingDefaultHint', 'Default is the built-in catch-all category.') : undefined}
                    type="text"
                    value={bucket.label}
                  />
                  <select
                    aria-label={translate('shellGroupingCategoryMode', { params: { id: bucket.key } })}
                    disabled={controlsDisabled || !parsedConfig}
                    onChange={(event) =>
                      updateCategoryDisplayMode(
                        bucket.key,
                        event.currentTarget.value as AccountSwitcherGroupingBucketDisplayMode,
                      )
                    }
                    title={t('shellGroupingCategoryModeHint', 'Choose whether this category renders account sub-groups or direct account rows.')}
                    value={bucket.displayMode}
                  >
                    <option value="grouped">{t('shellGroupingGrouped', 'Grouped')}</option>
                    <option value="flat">{t('shellGroupingFlat', 'Flat')}</option>
                  </select>
                  <div className="nsp-grouping-order-buttons">
                    <button
                      aria-label={translate('shellGroupingCategoryUp', { params: { id: bucket.key } })}
                      disabled={controlsDisabled || !parsedConfig || bucketIndex === 0}
                      onClick={() => moveCategory(bucket.key, -1)}
                      title={t('shellGroupingCategoryUpTitle', 'Move category up')}
                      type="button"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      aria-label={translate('shellGroupingCategoryDown', { params: { id: bucket.key } })}
                      disabled={controlsDisabled || !parsedConfig || bucketIndex === orderedBuckets.length - 1}
                      onClick={() => moveCategory(bucket.key, 1)}
                      title={t('shellGroupingCategoryDownTitle', 'Move category down')}
                      type="button"
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                  <button
                    aria-label={translate('shellGroupingDeleteCategory', { params: { id: bucket.key } })}
                    disabled={controlsDisabled || !parsedConfig || bucket.key === 'default'}
                    onClick={() => deleteCategory(bucket.key)}
                    title={t('shellGroupingDeleteCategoryTitle', 'Delete category')}
                    type="button"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="nsp-grouping-subpanel nsp-grouping-groups-panel">
            <div className="nsp-grouping-subpanel-header">
              <h4>{t('shellGroupingGroups', 'Groups')}</h4>
              <label className="nsp-grouping-search">
                <Search size={13} />
                <input
                  aria-label={t('shellGroupingFilter', 'Filter groups')}
                  disabled={controlsDisabled}
                  onChange={(event) => setGroupFilter(event.currentTarget.value)}
                  placeholder={t('shellGroupingFilter', 'Filter groups')}
                  type="search"
                  value={groupFilter}
                />
              </label>
            </div>
            <div className="nsp-grouping-row-list" data-testid="account-switcher-grouping-row-list">
              {filteredGroupingRows.length ? (
                filteredGroupingRows.map((row) => {
                  const rowIndex = rowOrderIndexById.get(row.id) ?? 0;
                  return (
                    <div className="nsp-grouping-row" data-testid={`account-switcher-grouping-row-${row.id}`} key={row.id}>
                      <button
                        aria-label={translate(row.favorite ? 'shellGroupingRemoveFavorite' : 'shellGroupingMarkFavorite', { params: { id: row.id } })}
                        aria-pressed={row.favorite}
                        className="nsp-grouping-favorite-button"
                        disabled={controlsDisabled || !parsedConfig}
                        onClick={() => toggleGroupFavorite(row.id)}
                        title={row.favorite ? t('shellGroupingRemoveFavoriteTitle', 'Remove favorite') : t('shellGroupingMarkFavoriteTitle', 'Mark favorite')}
                        type="button"
                      >
                        <Star size={13} />
                      </button>
                      <code>{row.id}</code>
                      <input
                        aria-label={translate('shellGroupingLabel', { params: { id: row.id } })}
                        disabled={controlsDisabled || !parsedConfig}
                        onChange={(event) => updateGroupLabel(row.id, event.currentTarget.value)}
                        placeholder={t('shellGroupingGroupHeader', 'Group header')}
                        type="text"
                        value={row.label}
                      />
                      <input
                        aria-label={translate('shellGroupingFamilyAlias', { params: { id: row.id } })}
                        defaultValue={row.familyAlias}
                        disabled={controlsDisabled || !parsedConfig}
                        key={`${row.id}:${row.familyAlias}`}
                        onBlur={(event) => updateAccountFamilyAlias(row.id, event.currentTarget.value)}
                        placeholder={t('shellGroupingFamilyAliasPlaceholder', 'Family alias (Base_ENV)')}
                        title={t('shellGroupingFamilyAliasHint', 'Optional base name. Account rows render as this alias followed by PROD, SB1, RP, and so on.')}
                        type="text"
                      />
                      <select
                        aria-label={translate('shellGroupingCategoryFor', { params: { id: row.id } })}
                        disabled={controlsDisabled || !parsedConfig}
                        onChange={(event) => updateGroupBucket(row.id, event.currentTarget.value)}
                        value={row.bucketKey}
                      >
                        {bucketOptions.map((bucket) => (
                          <option key={bucket.key} value={bucket.key}>
                            {bucket.label}
                          </option>
                        ))}
                      </select>
                      <div className="nsp-grouping-order-buttons">
                        <button
                          aria-label={translate('shellGroupingMoveUp', { params: { id: row.id } })}
                          disabled={controlsDisabled || !parsedConfig || rowIndex === 0}
                          onClick={() => moveGroup(row.id, -1)}
                          title={t('shellGroupingMoveUpTitle', 'Move up')}
                          type="button"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          aria-label={translate('shellGroupingMoveDown', { params: { id: row.id } })}
                          disabled={controlsDisabled || !parsedConfig || rowIndex === groupingRows.length - 1}
                          onClick={() => moveGroup(row.id, 1)}
                          title={t('shellGroupingMoveDownTitle', 'Move down')}
                          type="button"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="nsp-empty-state">
                  {groupingRows.length ? t('shellGroupingNoMatches', 'No groups match the current filter.') : t('shellGroupingNoGroups', 'No groups yet. Open the account switcher, then use detected groups.')}
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="nsp-grouping-subpanel nsp-account-aliases-panel">
          <div className="nsp-grouping-subpanel-header">
            <div>
              <h4>{t('shellGroupingAccountsAliases', 'Accounts & aliases')}</h4>
              <p>{t('shellGroupingAccountsHint', 'Import the latest popup capture, then edit family and exact aliases in context.')}</p>
            </div>
            <span>{capturedAccounts.length || Object.keys(activeConfig.accountAliases).length}</span>
          </div>
          {capturedAccounts.length ? (
            <div className="nsp-account-catalog" role="table" aria-label={t('shellGroupingAccountsAria', 'Captured accounts and aliases')}>
              <div className="nsp-account-catalog-header" role="row">
                <span>{t('shellGroupingAccount', 'NetSuite account')}</span><span>{t('shellGroupingAccountId', 'Account ID')}</span><span>{t('shellGroupingFamilyAliasHeader', 'Group / family alias')}</span><span>{t('shellGroupingExactAlias', 'Exact alias')}</span>
              </div>
              {capturedAccounts.map((account) => (
                <div className="nsp-account-catalog-row" key={account.accountId} role="row">
                  <div className="nsp-account-source-cell">
                    <strong title={account.originalLabel}>{account.originalLabel}</strong>
                    <span>{account.environmentLabel}</span>
                  </div>
                  <code>{account.accountId}</code>
                  <div className="nsp-account-family-cell">
                    <span title={account.groupKey}>{activeConfig.roots[account.groupKey] ?? account.groupLabel}</span>
                    <input
                      aria-label={translate('shellGroupingFamilyAlias', { params: { id: account.accountId } })}
                      defaultValue={activeConfig.accountFamilyAliases[account.groupKey] ?? ''}
                      disabled={controlsDisabled || !parsedConfig}
                      key={`${account.groupKey}:${activeConfig.accountFamilyAliases[account.groupKey] ?? ''}`}
                      onBlur={(event) => updateAccountFamilyAlias(account.groupKey, event.currentTarget.value)}
                      placeholder="Base_ENV"
                      type="text"
                    />
                  </div>
                  <input
                    aria-label={translate('shellGroupingCapturedExactAlias', { params: { id: account.accountId } })}
                    defaultValue={activeConfig.accountAliases[account.accountId] ?? ''}
                    disabled={controlsDisabled || !parsedConfig}
                    key={`${account.accountId}:${activeConfig.accountAliases[account.accountId] ?? ''}`}
                    onBlur={(event) => updateExactAccountAlias(account.accountId, event.currentTarget.value)}
                    placeholder={t('shellGroupingOptionalExactName', 'Optional exact name')}
                    type="text"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="nsp-empty-state nsp-account-import-empty">
              {t('shellGroupingCaptureHint', 'Use Import accounts after opening the role switcher once. The recent captured accounts will appear here.')}
            </div>
          )}
          <details className="nsp-account-alias-manual">
            <summary>{t('shellGroupingManualAlias', 'Add or edit an alias by Account ID')}</summary>
            <div className="nsp-account-alias-add">
              <input
                aria-label={t('shellGroupingExactAliasIdAria', 'Account ID for exact alias')}
                disabled={controlsDisabled || !parsedConfig}
                onChange={(event) => setExactAliasAccountId(event.currentTarget.value)}
                placeholder="5187280_SB1"
                type="text"
                value={exactAliasAccountId}
              />
              <input
                aria-label={t('shellGroupingExactAliasAria', 'Exact account alias')}
                disabled={controlsDisabled || !parsedConfig}
                onChange={(event) => setExactAliasLabel(event.currentTarget.value)}
                placeholder="Concord Music"
                type="text"
                value={exactAliasLabel}
              />
              <button disabled={controlsDisabled || !parsedConfig} onClick={addExactAccountAlias} type="button">
                <Plus size={13} /> {t('shellGroupingAddAlias', 'Add alias')}
              </button>
            </div>
          </details>
          {Object.entries(activeConfig.accountAliases).length && !capturedAccounts.length ? (
            <div className="nsp-account-alias-list">
              {Object.entries(activeConfig.accountAliases).map(([accountId, alias]) => (
                <div className="nsp-account-alias-row" key={accountId}>
                  <code>{accountId}</code>
                  <input
                    aria-label={translate('shellGroupingExactAliasFor', { params: { id: accountId } })}
                    defaultValue={alias}
                    disabled={controlsDisabled || !parsedConfig}
                    key={`${accountId}:${alias}`}
                    onBlur={(event) => updateExactAccountAlias(accountId, event.currentTarget.value)}
                    type="text"
                  />
                  <button
                    aria-label={translate('shellGroupingDeleteAlias', { params: { id: accountId } })}
                    disabled={controlsDisabled || !parsedConfig}
                    onClick={() => updateExactAccountAlias(accountId, '')}
                    title={t('shellGroupingDeleteAliasTitle', 'Delete exact alias')}
                    type="button"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <details className="nsp-grouping-json">
          <summary>{t('shellGroupingTransfer', 'Import / export JSON')}</summary>
          <textarea
            aria-labelledby={labelElementId}
            data-testid={testId}
            disabled={controlsDisabled}
            onChange={(event) => {
              const nextText = event.currentTarget.value;
              setConfigText(nextText);
              const nextConfig = parseAccountSwitcherGroupingConfigJson(nextText);
              if (!nextConfig) {
                cancelScheduledAutoSave();
                setStatus({ key: 'shellGroupingInvalidAutoSave' });
                return;
              }
              scheduleAutoSave(serializeAccountSwitcherGroupingConfig(nextConfig));
            }}
            spellCheck={false}
            value={configText}
          />
        </details>

        <p aria-live="polite" className={parsedConfig ? 'nsp-row-status' : 'nsp-row-status is-warning'}>
          {parsedConfig ? ownedShellStatusText(status) : t('shellGroupingInvalidGuided', 'Invalid JSON. Guided controls are paused until the draft parses.')}
        </p>
      </div>
    </SettingRow>
  );
}

function RedwoodSwitch({
  busy,
  checked,
  className = '',
  describedBy,
  disabled,
  label,
  labelElementId,
  labelledBy,
  onToggle,
  stateText,
  stopPropagation = false,
  testId,
}: {
  busy: boolean;
  checked: boolean;
  className?: string;
  describedBy?: string;
  disabled: boolean;
  label: string;
  labelElementId?: string;
  labelledBy: string;
  onToggle: () => void;
  stateText?: string;
  stopPropagation?: boolean;
  testId: string;
}) {
  return (
    <button
      aria-busy={busy}
      aria-checked={checked}
      aria-describedby={describedBy}
      aria-disabled={disabled}
      aria-labelledby={labelledBy}
      className={className ? `nsp-switch ${className}` : 'nsp-switch'}
      data-testid={testId}
      disabled={disabled}
      onClick={(event) => {
        if (stopPropagation) event.stopPropagation();
        onToggle();
      }}
      onKeyDown={(event) => {
        if (stopPropagation) event.stopPropagation();
        if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;

        event.preventDefault();
        onToggle();
      }}
      role="switch"
      type="button"
    >
      <span aria-hidden="true" className="nsp-switch-rail">
        <span className="nsp-switch-thumb" />
      </span>
      <span className="nsp-switch-copy">
        <span className="nsp-switch-label" id={labelElementId}>
          {label}
        </span>
        <span className="nsp-switch-state">
          {busy ? translate('commonSaving') : stateText ?? (checked ? translate('commonOn') : translate('commonOff'))}
        </span>
      </span>
    </button>
  );
}

function SettingRow({
  children,
  description,
  label,
  labelElementId,
  multiline = false,
}: {
  children: React.ReactNode;
  description: string;
  label: string;
  labelElementId: string;
  multiline?: boolean;
}) {
  return (
    <div className={multiline ? 'nsp-setting-row is-multiline' : 'nsp-setting-row'}>
      <span className="nsp-setting-copy">
        <span id={labelElementId}>{label}</span>
        {description ? <small>{description}</small> : null}
      </span>
      <span className="nsp-setting-control">{children}</span>
    </div>
  );
}

const themeSurfaceLabelKeys: Record<string, MessageKey> = {
  pageBackground: 'shellThemeSurfacePageBackground',
  header: 'shellThemeSurfaceHeader',
  portlets: 'shellThemeSurfacePortlets',
  cards: 'shellThemeSurfaceCards',
  menus: 'shellThemeSurfaceMenus',
  forms: 'shellThemeSurfaceForms',
  tables: 'shellThemeSurfaceTables',
  links: 'shellThemeSurfaceLinks',
  focus: 'shellThemeSurfaceFocus',
  warnings: 'shellThemeSurfaceWarnings',
  errors: 'shellThemeSurfaceErrors',
  charts: 'shellThemeSurfaceCharts',
  icons: 'shellThemeSurfaceIcons',
};

function ColorThemeStudio({
  selectedThemeId,
  setSettings,
}: {
  selectedThemeId: string;
  setSettings: React.Dispatch<React.SetStateAction<FeatureSettings>>;
}) {
  const locale = useLocale();
  const [customThemes, setCustomThemes] = useState<CustomColorTheme[]>([]);
  const preferences = useContext(PreferenceReadContext);
  const assertPreferences = () => {
    if (!preferences.isCurrent()) throw new Error(t('cataloguePreferencesChanged', 'Preferences changed. Retry from the current choices.'));
  };
  const [activeThemeId, setActiveThemeId] = useState(selectedThemeId || 'graphite');
  const [draftName, setDraftName] = useState('');
  const [draftTokens, setDraftTokens] = useState<Record<string, string>>({});
  const [transferText, setTransferText] = useState('');
  const [status, setStatus] = useState<OwnedShellStatus>({ key: 'shellThemeReady' });
  const [busyAction, setBusyAction] = useState('');

  const allThemes = useMemo(() => [...builtInColorThemes, ...customThemes.map((theme) => ({ ...theme, builtIn: false as const }))], [customThemes]);
  const themeGroups = useMemo<Array<{ scheme: 'dark' | 'light'; label: string; themes: ResolvedColorTheme[] }>>(() => {
    const themes = allThemes.map((theme) => resolveColorTheme(theme.id, customThemes));
    return [
      { scheme: 'dark' as const, label: t('shellThemeDark', 'Dark themes'), themes: themes.filter((theme) => theme.scheme === 'dark') },
      { scheme: 'light' as const, label: t('shellThemeLight', 'Light themes'), themes: themes.filter((theme) => theme.scheme === 'light') },
    ].filter((group) => group.themes.length > 0);
  }, [allThemes, customThemes, locale.language, locale.revision]);
  const resolvedTheme = useMemo(() => resolveColorTheme(activeThemeId, customThemes), [activeThemeId, customThemes]);
  const activeCustomTheme = customThemes.find((theme) => theme.id === activeThemeId);

  useEffect(() => {
    let cancelled = false;
    getColorThemeLibrary()
      .then((library) => {
        if (cancelled) return;
        setCustomThemes(library.customThemes);
      })
      .catch(() => {
        if (!cancelled) setStatus({ key: 'shellThemeLoadFailed' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const resolved = resolveColorTheme(activeThemeId, customThemes);
    setDraftName(resolved.name);
    setDraftTokens(resolved.tokens);
  }, [activeThemeId, customThemes]);

  const runStudioAction = async (actionId: string, action: () => Promise<void>) => {
    if (busyAction || !preferences.isCurrent()) return;
    setBusyAction(actionId);
    setStatus({ key: 'shellThemeSaving' });
    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : { key: 'shellThemeUpdateFailed' });
    } finally {
      setBusyAction('');
    }
  };

  const selectTheme = async (themeId: string) => {
    setActiveThemeId(themeId);
    await runStudioAction('select', async () => {
      await setFeatureSetting('color-theme', 'themePalette', themeId);
      setSettings((current) => ({
        ...current,
        'color-theme': { ...(current['color-theme'] ?? {}), themePalette: themeId },
      }));
      setStatus({ key: 'shellThemeApplied', params: { name: resolveColorTheme(themeId, customThemes).name } });
    });
  };

  const saveDraft = async () => {
    const baseThemeId = activeCustomTheme?.baseThemeId ?? resolvedTheme.id;
    const theme: CustomColorTheme = {
      baseThemeId,
      createdAt: activeCustomTheme?.createdAt ?? new Date().toISOString(),
      id: activeCustomTheme?.id ?? createCustomColorThemeId(draftName || 'Custom theme'),
      name: draftName || 'Custom theme',
      tokens: draftTokens,
      updatedAt: new Date().toISOString(),
    };
    const saved = await saveCustomColorTheme(theme);
    const library = await getColorThemeLibrary();
    setCustomThemes(library.customThemes);
    setActiveThemeId(saved.id);
    assertPreferences();
    await setFeatureSetting('color-theme', 'themePalette', saved.id);
    setSettings((current) => ({
      ...current,
      'color-theme': { ...(current['color-theme'] ?? {}), themePalette: saved.id },
    }));
    setStatus({ key: 'shellThemeSaved', params: { name: saved.name } });
  };

  const duplicateTheme = async () => {
    const name = `${resolvedTheme.name} copy`;
    const saved = await saveCustomColorTheme({
      baseThemeId: resolvedTheme.id,
      createdAt: new Date().toISOString(),
      id: createCustomColorThemeId(name),
      name,
      tokens: resolvedTheme.tokens,
      updatedAt: new Date().toISOString(),
    });
    const library = await getColorThemeLibrary();
    setCustomThemes(library.customThemes);
    setActiveThemeId(saved.id);
    setStatus({ key: 'shellThemeCreated', params: { name: saved.name } });
  };

  const deleteTheme = async () => {
    if (!activeCustomTheme) return;
    const next = await deleteCustomColorTheme(activeCustomTheme.id);
    setCustomThemes(next.customThemes);
    setActiveThemeId('graphite');
    assertPreferences();
    await setFeatureSetting('color-theme', 'themePalette', 'graphite');
    setSettings((current) => ({
      ...current,
      'color-theme': { ...(current['color-theme'] ?? {}), themePalette: 'graphite' },
    }));
    setStatus({ key: 'shellThemeDeleted', params: { name: activeCustomTheme.name } });
  };

  const exportThemes = async () => {
    const json = await exportColorThemes(activeCustomTheme ? [activeCustomTheme.id] : undefined);
    setTransferText(json);
    setStatus(activeCustomTheme ? { key: 'shellThemeExported', params: { name: activeCustomTheme.name } } : { key: 'shellThemeExportedCustom' });
  };

  const importThemes = async () => {
    const library = await importColorThemes(transferText);
    setCustomThemes(library.customThemes);
    setStatus({ keys: { zero: 'shellThemeImportedOther', one: 'shellThemeImportedOne', other: 'shellThemeImportedOther' }, count: library.customThemes.length });
  };

  const actionText = (actionId: string, readyLabel: string, busyLabel: string): string => {
    return busyAction === actionId ? busyLabel : readyLabel;
  };

  return (
    <section className="nsp-theme-studio" data-testid="color-theme-studio">
      <div className="nsp-theme-studio-header">
        <div>
          <h3>{t('shellThemeTitle', 'Theme Studio')}</h3>
          <p>{t('shellThemeHint', 'Create safe NetSuite themes from named surfaces and reusable tokens.')}</p>
        </div>
        <label>
          <span>{t('shellThemeActive', 'Active theme')}</span>
          <select
            data-testid="color-theme-studio-theme-select"
            disabled={Boolean(busyAction)}
            onChange={(event) => {
              selectTheme(event.currentTarget.value).catch(() => undefined);
            }}
            value={activeThemeId}
          >
            {themeGroups.map((group) => (
              <optgroup key={group.scheme} label={group.label}>
                {group.themes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.builtIn ? theme.name : `${theme.name} ${t('shellThemeCustomSuffix', '(custom)')}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      <div className="nsp-theme-preview" aria-label={t('shellThemePreview', 'Theme preview')}>
        {['bg', 'surface', 'surface2', 'field', 'text', 'link', 'focus'].map((key) => (
          <span key={key} title={key}>
            <i style={{ background: draftTokens[key] }} />
            {key}
          </span>
        ))}
      </div>

      <label className="nsp-theme-name">
        <span>{t('shellThemeName', 'Theme name')}</span>
        <input
          data-testid="color-theme-studio-name"
          disabled={Boolean(busyAction)}
          onChange={(event) => setDraftName(event.currentTarget.value)}
          type="text"
          value={draftName}
        />
      </label>

      <div className="nsp-theme-surface-grid">
        {COLOR_THEME_SURFACE_GROUPS.map((group) => (
          <fieldset key={group.key}>
            <legend>{t(themeSurfaceLabelKeys[group.key], group.label)}</legend>
            {group.tokenKeys.map((tokenKey) => (
              <label key={`${group.key}-${tokenKey}`}>
                <span>{tokenKey}</span>
                <input
                  data-testid={`color-theme-token-${tokenKey}`}
                  disabled={Boolean(busyAction)}
                  onChange={(event) => setDraftTokens((current) => ({ ...current, [tokenKey]: event.currentTarget.value }))}
                  type="color"
                  value={draftTokens[tokenKey] ?? '#000000'}
                />
              </label>
            ))}
          </fieldset>
        ))}
      </div>

      <details className="nsp-theme-advanced">
        <summary>{t('shellThemeAdvanced', 'Advanced token editor')}</summary>
        <div className="nsp-theme-token-grid">
          {COLOR_THEME_TOKEN_KEYS.map((tokenKey) => (
            <label key={tokenKey}>
              <span>{tokenKey}</span>
              <input
                disabled={Boolean(busyAction)}
                onChange={(event) => setDraftTokens((current) => ({ ...current, [tokenKey]: event.currentTarget.value }))}
                pattern="^#[0-9a-fA-F]{6}$"
                type="text"
                value={draftTokens[tokenKey] ?? ''}
              />
            </label>
          ))}
        </div>
      </details>

      <div className="nsp-theme-actions">
        <button aria-busy={busyAction === 'save'} disabled={Boolean(busyAction)} onClick={() => runStudioAction('save', saveDraft)} type="button">
          {actionText('save', t('shellThemeSave', 'Save custom theme'), t('commonSaving', 'Saving...'))}
        </button>
        <button aria-busy={busyAction === 'duplicate'} disabled={Boolean(busyAction)} onClick={() => runStudioAction('duplicate', duplicateTheme)} type="button">
          {actionText('duplicate', t('shellThemeDuplicate', 'Duplicate theme'), t('shellThemeDuplicating', 'Duplicating...'))}
        </button>
        <button aria-busy={busyAction === 'export'} disabled={Boolean(busyAction)} onClick={() => runStudioAction('export', exportThemes)} type="button">
          {actionText('export', t('shellThemeExport', 'Export JSON'), t('shellThemeExporting', 'Exporting...'))}
        </button>
        <button aria-busy={busyAction === 'import'} disabled={Boolean(busyAction) || !transferText.trim()} onClick={() => runStudioAction('import', importThemes)} type="button">
          {actionText('import', t('shellThemeImport', 'Import JSON'), t('shellThemeImporting', 'Importing...'))}
        </button>
        <button
          aria-busy={busyAction === 'delete'}
          disabled={Boolean(busyAction) || !activeCustomTheme}
          onClick={() => runStudioAction('delete', deleteTheme)}
          type="button"
        >
          {actionText('delete', t('shellThemeDelete', 'Delete custom theme'), t('shellThemeDeleting', 'Deleting...'))}
        </button>
      </div>

      <label className="nsp-theme-transfer">
        <span>{t('shellThemeTransfer', 'Import / export JSON')}</span>
        <textarea
          data-testid="color-theme-studio-transfer"
          disabled={Boolean(busyAction)}
          onChange={(event) => setTransferText(event.currentTarget.value)}
          rows={5}
          value={transferText}
        />
      </label>

      <p aria-live="polite" className="nsp-row-status" data-testid="color-theme-studio-status">
        {ownedShellStatusText(status)}
      </p>
    </section>
  );
}

function ContributorCredits({ contributors, featureId }: { contributors: ReturnType<typeof getFeatureContributors>; featureId: string }) {
  return (
    <div className="nsp-credits">
      {contributors.map((contributor, index) => {
        const contactLinks = getSafeContributorLinks(contributor);
        const fundingLinks = getSafeFundingLinks(contributor.funding);
        const email = getSafeContributorEmail(contributor);

        return (
          <div className="nsp-credit" data-testid={`options-feature-contributor-${featureId}`} key={`${contributor.name}-${index}`}>
            <strong>{contributor.name}</strong>
            {contributor.role ? <span>{contributor.role}</span> : null}
            {email ? <code>{email}</code> : null}
            {contactLinks.map((link) => (
              <a href={link.url} key={link.url} rel="noreferrer" target="_blank">
                {link.label}
              </a>
            ))}
            {fundingLinks.map((link) => (
              <FundingAnchor
                data-testid={`options-feature-funding-${featureId}`}
                key={link.url}
                label={link.label}
                platform={link.platform}
                url={link.url}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function SourceCredits({ credits, featureId }: { credits: ReturnType<typeof getFeatureSourceCredits>; featureId: string }) {
  const [showAll, setShowAll] = useState(false);
  if (!credits.length) return null;

  const visibleCredits = showAll ? credits : credits.slice(0, SOURCE_CREDIT_VISIBLE_LIMIT);

  return (
    <section className="nsp-source-credits" data-testid={`options-feature-inspirations-${featureId}`}>
      <div className="nsp-source-credits-heading">
        <div>
          <strong>Inspired by</strong>
          <span>Clean-room requirement references, not RaccoDeck code contributors.</span>
        </div>
        <span className="nsp-source-count">
          {credits.length} project{credits.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="nsp-source-credit-list">
        {visibleCredits.map((credit) => {
          const links = getSafeSourceCreditLinks(credit);
          const emails = getSourceCreditEmails(credit);
          const fundingLinks = getSafeFundingLinks(credit.funding);

          return (
            <article className="nsp-source-credit" data-testid={`options-feature-inspiration-${featureId}`} key={credit.name}>
              <div className="nsp-source-credit-title">
                <strong>{credit.name}</strong>
                <span>{credit.creatorName || 'Creator unknown'}</span>
              </div>

              <div className="nsp-pill-row nsp-source-credit-pills">

                {credit.commercialPriority ? <span className="is-commercial">Commercial suite</span> : null}
              </div>

              {links.length || emails.length || fundingLinks.length ? (
                <div className="nsp-source-credit-links">
                  {links.map((link) => (
                    <a
                      data-testid={`options-feature-inspiration-link-${featureId}`}
                      href={link.url}
                      key={`${credit.name}-${link.url}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {link.label}
                      <ExternalLink aria-hidden="true" size={12} />
                    </a>
                  ))}
                  {emails.map((email) => (
                    <a
                      data-testid={`options-feature-inspiration-email-${featureId}`}
                      href={`mailto:${email}`}
                      key={`${credit.name}-${email}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {email}
                    </a>
                  ))}
                  {fundingLinks.map((link) => (
                    <FundingAnchor
                      className="nsp-source-funding-link"
                      data-testid={`options-feature-inspiration-funding-${featureId}`}
                      key={`${credit.name}-${link.url}`}
                      label={link.label}
                      platform={link.platform}
                      url={link.url}
                    />
                  ))}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {credits.length > SOURCE_CREDIT_VISIBLE_LIMIT ? (
        <button
          className="nsp-show-all-button"
          data-testid={`options-feature-inspirations-show-all-${featureId}`}
          onClick={() => setShowAll((current) => !current)}
          type="button"
        >
          {showAll ? 'Show less' : `Show all ${credits.length}`}
        </button>
      ) : null}
    </section>
  );
}

function FundingAnchor({ className = '', 'data-testid': testId, label, platform, url }: FundingAnchorProps) {
  const isBuyMeACoffee = platform === 'buy-me-a-coffee' || /(^|\.)buymeacoffee\.com$/i.test(new URL(url).hostname);
  const linkClassName = ['nsp-funding-link', isBuyMeACoffee ? 'is-buy-me-a-coffee' : '', className].filter(Boolean).join(' ');

  return (
    <a className={linkClassName} data-testid={testId} href={url} rel="noreferrer" target="_blank">
      {isBuyMeACoffee ? <BuyMeACoffeeLogo /> : null}
      <span>{label}</span>
      <ExternalLink aria-hidden="true" size={12} />
    </a>
  );
}

function BuyMeACoffeeLogo() {
  return (
    <span aria-label="Buy Me a Coffee" className="nsp-bmc-logo" data-testid="buy-me-a-coffee-logo" role="img">
      <RaccoDeckIcon name="buy-me-a-coffee" size={16} />
    </span>
  );
}

function PublicIconLink({ label, type, url }: { label: string; type?: string; url: string }) {
  const icon = (() => {
    switch (type) {
      case 'chrome-web-store':
        return <Store aria-hidden="true" size={16} />;
      case 'github':
      case 'git':
        return <GitBranch aria-hidden="true" size={16} />;
      case 'homepage':
      case 'website':
        return <Globe2 aria-hidden="true" size={16} />;
      case 'evidence':
        return <FileSearch aria-hidden="true" size={16} />;
      default:
        return <Link2 aria-hidden="true" size={16} />;
    }
  })();

  return (
    <a aria-label={label} className="nsp-public-icon-link" href={url} rel="noreferrer" target="_blank" title={label}>
      {icon}
    </a>
  );
}

function StoreSignals({ creditId, hasStoreListing }: { creditId: string; hasStoreListing: boolean }) {
  const metadata = getChromeWebStoreMetadata(creditId);
  if (!hasStoreListing) return <span className="nsp-muted">{t('shellCreditsNotListed', 'Not listed')}</span>;
  if (!metadata || metadata.status !== 'available') return <span className="nsp-muted">{t('shellCreditsRefreshNeeded', 'Refresh needed')}</span>;

  const userCount = formatStoreCount(metadata.userCount);
  return (
    <div className="nsp-store-signals">
      <div>
        {metadata.rating !== undefined ? <span><Star aria-hidden="true" fill="currentColor" size={13} />{metadata.rating}{metadata.ratingCount !== undefined ? <small>{translatePlural({ zero: 'shellCreditsRatingOther', one: 'shellCreditsRatingOne', other: 'shellCreditsRatingOther' }, metadata.ratingCount)}</small> : null}</span> : null}
        {userCount ? <span><Users aria-hidden="true" size={13} />{translatePlural({ zero: 'shellCreditsUserOther', one: 'shellCreditsUserOne', other: 'shellCreditsUserOther' }, metadata.userCount ?? 0, { params: { display: userCount } })}</span> : null}
      </div>
      {metadata.version || metadata.updated ? <small>{metadata.version ? `v${metadata.version}` : ''}{metadata.version && metadata.updated ? ' · ' : ''}{metadata.updated ? translate('shellCreditsUpdated', { params: { date: metadata.updated } }) : ''}</small> : null}
    </div>
  );
}

function ContributorsSection({
  contributorSummaries,
  sourceCreditSummaries,
}: {
  contributorSummaries: ReturnType<typeof buildContributorSummaries>;
  sourceCreditSummaries: ReturnType<typeof buildSourceCreditSummaries>;
}) {
  return (
    <section className="nsp-section">
      <ModuleCreditOverview />
      <h2>{t('shellCreditsContributors', 'Contributors')}</h2>
      <p className="nsp-muted">{t('shellCreditsContributorHint', 'People and teams who directly maintain code in this repository.')}</p>
      <div className="nsp-credit-table-wrap">
        <table className="nsp-credit-table nsp-contributors-table" data-testid="options-contributors-table">
          <colgroup><col /><col /><col /><col /><col /></colgroup>
          <thead><tr><th scope="col">{t('shellCreditsContributor', 'Contributor')}</th><th scope="col">{t('shellCreditsRole', 'Role')}</th><th scope="col">{t('shellCreditsCoverage', 'Coverage')}</th><th scope="col">{t('shellCreditsRiskLevels', 'Risk levels')}</th><th scope="col">{t('shellCreditsLinks', 'Links')}</th></tr></thead>
          <tbody>{contributorSummaries.map((contributor) => (
            <tr data-testid={`options-contributor-${contributor.name}`} key={contributor.name}>
              <th data-label={t('shellCreditsContributor', 'Contributor')} scope="row">{contributor.name}</th>
              <td data-label={t('shellCreditsRole', 'Role')}>{contributor.role}</td>
              <td data-label={t('shellCreditsCoverage', 'Coverage')}><details><summary>{translatePlural({ zero: 'shellCreditsModuleOther', one: 'shellCreditsModuleOne', other: 'shellCreditsModuleOther' }, contributor.featureCount)} · {translatePlural({ zero: 'shellCreditsLauncherOther', one: 'shellCreditsLauncherOne', other: 'shellCreditsLauncherOther' }, contributor.launcherCount)}</summary><code>{contributor.featureIds.join(', ')}</code></details></td>
              <td data-label={t('shellCreditsRiskLevels', 'Risk levels')}>{contributor.riskLevels.join(', ')}</td>
              <td data-label={t('shellCreditsLinks', 'Links')}><div className="nsp-public-icon-links">{contributor.links.map((link) => <PublicIconLink key={link.url} {...link} />)}</div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <h2>{t('shellCreditsInspired', 'Inspired by')}</h2>
      <p className="nsp-muted">{t('shellCreditsInspiredHint', 'Independent projects and creators credited as clean-room requirement references, not RaccoDeck contributors.')}</p>
      <div className="nsp-credit-table-wrap">
        <table className="nsp-credit-table nsp-inspirations-table" data-testid="options-inspirations-table">
          <colgroup><col /><col /><col /><col /><col /></colgroup>
          <thead><tr><th scope="col">{t('shellCreditsProject', 'Project')}</th><th scope="col">{t('shellCreditsCreator', 'Creator')}</th><th scope="col">Chrome Web Store</th><th scope="col">{t('shellCreditsModules', 'Modules')}</th><th scope="col">{t('shellCreditsLinks', 'Links')}</th></tr></thead>
          <tbody>{sourceCreditSummaries.map(({ credit, featureCount, featureIds }) => (
            <tr data-testid={`options-inspiration-${credit.id}`} key={credit.id}>
              <th data-label={t('shellCreditsProject', 'Project')} scope="row">{credit.name}{credit.commercialPriority ? <span className="nsp-commercial-label">{t('shellCreditsCommercial', 'Commercial')}</span> : null}</th>
              <td data-label={t('shellCreditsCreator', 'Creator')}>{credit.creatorName === 'Creator unknown' ? getChromeWebStoreMetadata(credit.id)?.offeredBy ?? credit.creatorName : credit.creatorName}</td>
              <td data-label="Chrome Web Store"><StoreSignals creditId={credit.id} hasStoreListing={Boolean(credit.chromeWebStoreUrl)} /></td>
              <td data-label={t('shellCreditsModules', 'Modules')}><details><summary>{translatePlural({ zero: 'shellCreditsModuleOther', one: 'shellCreditsModuleOne', other: 'shellCreditsModuleOther' }, featureCount)}</summary><code>{featureIds.join(', ')}</code></details></td>
              <td data-label={t('shellCreditsLinks', 'Links')}><div className="nsp-public-icon-links">{getSafeSourceCreditLinks(credit).map((link) => <PublicIconLink key={link.url} {...link} />)}</div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function ExperimentalSection({
  features,
  setGuideFeatureId,
  setSection,
}: {
  features: RegisteredFeatureDefinition[];
  setGuideFeatureId: (featureId: string) => void;
  setSection: (section: SectionKey) => void;
}) {
  return (
    <section className="nsp-section">
      <h2>Experimental modules</h2>
      <p className="nsp-muted">These modules need dedicated fixtures and repeatable live UAT before broad usage.</p>
      <div className="nsp-feature-rows">
        {features.map((feature) => (
          <article className="nsp-experimental-row" key={feature.id}>
            <span className="nsp-icon-shell">
              <FeatureIcon iconKey={feature.iconKey} size={16} />
            </span>
            <div>
              <strong>{t(feature.nameKey, feature.id)}</strong>
              <p>{t(feature.descriptionKey, '')}</p>
            </div>
            <button
              onClick={() => {
                setGuideFeatureId(feature.id);
                setSection('guide');
              }}
              type="button"
            >
              Open UAT guide
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

const redwoodOptionsCss = `
  .nsp-options {
    --nsp-bg: var(--nsp-rds-surface-page);
    --nsp-panel: var(--nsp-rds-surface-base);
    --nsp-soft: var(--nsp-rds-surface-subtle);
    --nsp-ink: var(--nsp-rds-text-primary);
    --nsp-muted: var(--nsp-rds-text-secondary);
    --nsp-line: var(--nsp-rds-border-divider);
    --nsp-line-strong: var(--nsp-rds-border-enabled);
    --nsp-blue: #2f6678;
    --nsp-blue-dark: #174253;
    --nsp-nav: #2f6678;
    --nsp-nav-active: #173d4d;
    --nsp-teal: #087994;
    --nsp-green: #0f7a43;
    --nsp-amber: #9f5700;
    --nsp-redwood-switch-on: rgb(34, 126, 158);
    --nsp-redwood-switch-off: rgb(138, 138, 137);
    --nsp-redwood-switch-radius: var(--nsn-uif-redwood-border-radius-lg, 5.25px);
    --nsp-redwood-switch-thumb-radius: var(--nsn-uif-redwood-border-radius-md, 3.5px);
    --nsp-redwood-band: linear-gradient(110deg, #244b5a 0 10%, #d9bd62 10% 16%, #315f6f 16% 28%, #b7d6dd 28% 36%, #244b5a 36% 50%, #d9bd62 50% 55%, #315f6f 55% 72%, #b7d6dd 72% 82%, #244b5a 82% 100%);
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--nsp-bg, var(--nsp-rds-surface-page, #fbf9f8)); color: var(--nsp-ink, var(--nsp-rds-text-primary, #161513)); }
  .nsp-options { background: var(--nsp-bg); color: var(--nsp-ink); display: grid; font-family: var(--nsp-rds-font-primary); grid-template-columns: 272px minmax(0, 1fr); min-height: 100vh; position: relative; }
  .nsp-options::before { background: var(--nsp-redwood-band); content: ""; height: 6px; left: 0; position: fixed; right: 0; top: 0; z-index: 20; }
  .nsp-sidebar { --nsp-rds-text-inverse: #fff; align-self: start; background: var(--nsp-nav); color: #fff; height: 100vh; overflow: auto; padding: 22px 14px 16px; position: sticky; top: 0; }
  .nsp-brand { border-bottom: 1px solid rgba(255,255,255,.22); display: grid; gap: 2px; margin-bottom: 18px; padding: 0 6px 14px; }
  .nsp-brand span { font-size: 11px; opacity: .8; text-transform: uppercase; }
  .nsp-brand strong { font-size: 20px; }
  .nsp-nav { display: grid; gap: 4px; }
  .nsp-navigation-toggle { display: none; }
  .nsp-preferences-state { align-items: center; background: var(--nsp-soft); border: 1px solid var(--nsp-line); display: flex; gap: 12px; justify-content: space-between; margin-bottom: 12px; padding: 10px; }
  .nsp-preference-controls { border: 0; min-width: 0; padding: 0; }
  .nsp-options fieldset { min-width: 0; margin: 0; }
  .nsp-nav-group-label { font-size: 10px; font-weight: 700; letter-spacing: .04em; opacity: .72; padding: 4px 10px 2px; text-transform: uppercase; }
  .nsp-nav-button { align-items: center; background: transparent; border: 0; border-radius: 3px; color: #f4f7f8; cursor: pointer; display: flex; gap: 9px; min-height: 38px; padding: 10px 10px; text-align: left; width: 100%; }
  .nsp-nav-button:hover, .nsp-nav-button.is-active { background: var(--nsp-nav-active); text-decoration: none; }
  .nsp-nav-button.is-active { box-shadow: inset 3px 0 0 #d7c06d; }
  .nsp-nav-developer-toggle { align-items: center; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.22); color: #fff; display: grid; gap: 8px; grid-template-columns: auto minmax(0,1fr) auto; margin-top: 10px; padding: 9px 10px; text-align: left; width: 100%; }
  .nsp-nav-developer-toggle > span { display: grid; gap: 2px; }
  .nsp-nav-developer-toggle small { font-size: 10px; font-weight: 400; line-height: 1.3; opacity: .78; }
  .nsp-nav-developer-toggle > svg:last-child { transition: transform .16s ease; }
  .nsp-nav-developer-toggle[aria-expanded="true"] > svg:last-child { transform: rotate(180deg); }
  .nsp-nav-developer { border-left: 1px solid rgba(255,255,255,.25); display: grid; gap: 3px; margin-left: 11px; padding: 4px 0 2px 6px; }
  .nsp-language-region { border-top: 1px solid rgba(255,255,255,.22); display: grid; gap: 4px; margin: 18px 6px 0; padding-top: 14px; }
  .nsp-language-control { display: grid; gap: 6px; }
  .nsp-language-control > span { font-size: 12px; font-weight: 700; }
  .nsp-sidebar .nsp-language-control > .nsp-rds-field-label { color: var(--nsp-rds-text-inverse); }
  .nsp-language-control select { background: var(--nsp-rds-field-surface); border: 1px solid rgba(255,255,255,.55); border-radius: 3px; color: var(--nsp-ink); min-height: 34px; padding: 6px 8px; width: 100%; }
  .nsp-language-control .nsp-rds-field-error, .nsp-language-status { color: #fff; min-height: 17px; opacity: .9; }
  .nsp-language-status { background: transparent; border: 0; padding: 0; }
  .nsp-theme-region { border-top: 1px solid rgba(255,255,255,.22); display: grid; gap: 6px; margin: 14px 6px 0; padding-top: 14px; }
  .nsp-theme-control-label { color: var(--nsp-rds-text-inverse, #fff); font-size: 12px; font-weight: 700; }
  .nsp-theme-segmented-switch { background: rgba(0, 0, 0, 0.22); border: 1px solid rgba(255,255,255,.25); border-radius: 6px; display: grid; grid-template-columns: repeat(3, 1fr); padding: 2px; gap: 2px; }
  .nsp-theme-segmented-button { align-items: center; background: transparent; border: 0; border-radius: 4px; color: rgba(255,255,255,.8); cursor: pointer; display: flex; font-size: 11px; font-weight: 600; gap: 5px; justify-content: center; min-height: 28px; padding: 4px 6px; transition: background .12s ease, color .12s ease; }
  .nsp-theme-segmented-button:hover { background: rgba(255,255,255,.12); color: #fff; }
  .nsp-theme-segmented-button.is-active { background: #fff; color: #173d4d; box-shadow: 0 1px 3px rgba(0,0,0,.2); }
  .nsp-theme-error { color: #ffb3a9; font-size: 11px; margin-top: 4px; }
  .nsp-nav-button:focus-visible, button:focus-visible, summary:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible { outline: 2px solid #0b7891; outline-offset: 2px; }
  .nsp-main { max-width: 1480px; min-width: 0; padding: 22px 28px 40px; width: 100%; }
  .nsp-header { align-items: start; border-bottom: 1px solid var(--nsp-line); display: flex; gap: 22px; justify-content: space-between; margin-bottom: 18px; padding-bottom: 18px; }
  .nsp-eyebrow { color: var(--nsp-muted); font-size: 11px; letter-spacing: 0; text-transform: uppercase; }
  h1, h2, h3, p { margin-top: 0; }
  h1 { font-size: 24px; font-weight: 700; margin-bottom: 4px; }
  h2 { font-size: 17px; font-weight: 700; margin-bottom: 10px; }
  h3 { align-items: center; display: flex; font-size: 14px; font-weight: 700; gap: 6px; margin-bottom: 8px; }
  p { color: var(--nsp-muted); }
  .nsp-metrics { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(82px, 1fr)); }
  .nsp-metric { display: flex; align-items: baseline; gap: 5px; padding: 4px; }
  .nsp-metric span { color: var(--nsp-muted); font-size: 12px; }
  .nsp-metric strong { font-size: 14px; }
  .nsp-stack { display: grid; gap: 16px; }
  .nsp-band, .nsp-section, .nsp-tools, .nsp-guide-panel, .nsp-guide-list { background: var(--nsp-panel); border: 1px solid var(--nsp-line); border-radius: 6px; padding: 16px; }
  .nsp-overview-band { align-items: center; display: flex; gap: 18px; justify-content: space-between; }
  .nsp-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  button, .nsp-actions button, .nsp-actions a, .nsp-reset-button { align-items: center; border-radius: 4px; border: 1px solid var(--nsp-line-strong); cursor: pointer; display: inline-flex; gap: 6px; padding: 7px 10px; }
  button:disabled { cursor: not-allowed; opacity: .64; }
  .nsp-actions a { color: var(--nsp-blue-dark); text-decoration: none; }
  .nsp-actions button:first-child { background: var(--nsp-blue); border-color: var(--nsp-blue); color: #fff; }
  .nsp-actions button:not(:disabled):hover, .nsp-actions a:hover, .nsp-reset-button:not(:disabled):hover, .nsp-theme-actions button:not(:disabled):hover { border-color: var(--nsp-blue); box-shadow: inset 0 -2px 0 rgba(47, 102, 120, .18); }
  .nsp-tools { align-items: center; display: grid; gap: 12px; grid-template-columns: minmax(240px, 1fr) auto; }
  .nsp-results-summary { color: var(--nsp-muted); font-size: 12px; margin-top: -8px; }
  .nsp-bulk-panel { align-items: center; background: #f4f8fa; border: 1px solid #bfd7df; border-radius: 6px; display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr) auto; padding: 14px 16px; }
  .nsp-bulk-panel h2 { margin-bottom: 4px; }
  .nsp-bulk-panel p { margin-bottom: 5px; }
  .nsp-global-bulk { background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-line); border-radius: 6px; min-width: 0; }
  .nsp-global-bulk > summary { cursor: pointer; font-size: 13px; font-weight: 700; line-height: 18px; padding: 8px 12px; }
  .nsp-global-bulk > .nsp-bulk-panel { border: 0; border-top: 1px solid var(--nsp-line); border-radius: 0 0 6px 6px; }
  .nsp-bulk-note { color: var(--nsp-muted); display: block; font-size: 12px; line-height: 1.35; }
  .nsp-search { align-items: center; background: var(--nsp-rds-field-surface, #fff); border: 1px solid var(--nsp-line-strong); border-radius: 3px; display: flex; gap: 8px; padding: 0 9px; }
  .nsp-search input, .nsp-search select { background: transparent; border: 0; color: var(--nsp-ink); flex: 1; min-width: 0; outline: none; padding: 9px 0; }
  .nsp-search:focus-within { border-color: var(--nsp-teal); box-shadow: 0 0 0 2px rgba(8,121,148,.16); }
  .nsp-filter-bar { display: flex; flex-wrap: wrap; gap: 6px; justify-content: end; }
  .nsp-filter-bar button { background: var(--nsp-panel); min-height: 34px; }
  .nsp-filter-bar button.is-active { background: var(--nsp-blue); border-color: var(--nsp-blue); color: #fff; }
  .nsp-group-header { align-items: start; display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr) auto; margin-bottom: 12px; }
  .nsp-group-header h2 { margin-bottom: 2px; }
  .nsp-feature-rows { display: grid; gap: 8px; }
  .nsp-feature-row, .nsp-experimental-row { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 6px; }
  .nsp-feature-row summary, .nsp-experimental-row { align-items: center; display: grid; gap: 10px; grid-template-columns: 34px minmax(0, 1fr) auto auto 22px; padding: 10px 12px; }
  .nsp-feature-row summary { cursor: pointer; list-style: none; }
  .nsp-feature-row summary::-webkit-details-marker { display: none; }
  .nsp-feature-row:hover, .nsp-feature-row:focus-within { border-color: #b8ced6; }
  .nsp-feature-row.has-settings summary:hover, .nsp-feature-row.has-settings summary:focus-visible { background: var(--nsp-rds-surface-subtle); box-shadow: inset 3px 0 0 var(--nsp-rds-border-selected); }
  .nsp-repair-preview-list { display:grid; gap:4px; margin-top:8px; }
  .nsp-repair-preview-row { display:flex; justify-content:space-between; gap:12px; padding:7px 9px; border:1px solid var(--nsp-line); border-radius:4px; background:var(--nsp-panel, #fff); }
  .nsp-repair-preview-row strong { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color: var(--nsp-ink); }
  .nsp-repair-preview-row span { flex:0 0 auto; color:var(--nsp-muted); font-size:12px; }
  .nsp-feature-name { display: grid; gap: 2px; min-width: 0; }
  .nsp-feature-name small, .nsp-muted { color: var(--nsp-muted); }
  .nsp-icon-shell { align-items: center; background: #e5f1f4; border-radius: 4px; color: var(--nsp-blue); display: inline-flex; height: 30px; justify-content: center; width: 30px; }
  .nsp-feature-chevron { align-items: center; color: var(--nsp-muted); display: inline-flex; height: 22px; justify-content: center; justify-self: end; width: 22px; }
  .nsp-feature-chevron svg { transition: transform .16s ease; }
  .nsp-feature-row[open] .nsp-feature-chevron svg { transform: rotate(180deg); }
  .nsp-dependency-lock { align-items: start; background: #fff6df; border: 1px solid #e9c66a; border-radius: 4px; color: #5f4b16; display: grid; font-size: 12px; gap: 7px; grid-column: 2 / -1; grid-template-columns: auto minmax(0, 1fr); justify-self: stretch; line-height: 1.35; padding: 7px 8px; }
  .nsp-dependency-lock svg { margin-top: 2px; }
  .nsp-dependency-lock-content { display: grid; gap: 5px; }
  .nsp-dependency-chip-list { display: flex; flex-wrap: wrap; gap: 5px; }
  .nsp-dependency-chip { background: #eef4f6; border: 1px solid var(--nsp-line); border-radius: 999px; color: #263b44; font-size: 11px; line-height: 1.2; padding: 3px 7px; }
  .nsp-dependency-chip.is-active { background: #fff; border-color: #d4aa37; color: #5f4b16; font-weight: 700; }
  .nsp-required-info { align-items: center; background: #f4f8fa; border: 1px solid var(--nsp-line); border-radius: 5px; display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; padding: 8px 10px; }
  .nsp-required-info > span:first-child { color: var(--nsp-muted); font-weight: 700; }
  .nsp-dependent-info { background: #f4f8fa; border: 1px solid var(--nsp-line); border-radius: 5px; padding: 8px 10px; }
  .nsp-dependent-info > summary { color: #263b44; cursor: pointer; display: list-item; font-size: 12px; font-weight: 700; grid-template-columns: none; list-style: disclosure-closed; padding: 0; }
  .nsp-dependent-info[open] > summary { list-style: disclosure-open; margin-bottom: 8px; }
  .nsp-switch { align-items: center; background: transparent; border: 0; color: var(--nsp-ink); cursor: pointer; display: inline-flex; gap: 8px; justify-self: end; min-height: 32px; padding: 2px; white-space: nowrap; }
  .nsp-switch:disabled { cursor: not-allowed; opacity: .72; }
  .nsp-switch-rail { align-items: center; background: var(--nsp-redwood-switch-off); border: 1px solid var(--nsp-redwood-switch-off); border-radius: var(--nsp-redwood-switch-radius); box-shadow: none; display: inline-flex; height: 20px; padding: 1px; transition: background-color .2s linear .1s, opacity .2s linear .1s, border-color .2s linear .1s; width: 36px; }
  .nsp-switch-thumb { background: #fff; border-radius: var(--nsp-redwood-switch-thumb-radius); box-shadow: var(--nsn-uif-redwood-shadow-extra-small, 0 1px 4px 0 rgba(0,0,0,.12)); display: block; height: 16px; transform: translateX(0); transition: transform .16s ease; width: 16px; }
  .nsp-switch[aria-checked="true"] .nsp-switch-rail { background: var(--nsp-redwood-switch-on); border-color: var(--nsp-redwood-switch-on); }
  .nsp-switch[aria-checked="true"] .nsp-switch-thumb { transform: translateX(16px); }
  .nsp-switch:focus-visible .nsp-switch-rail { box-shadow: 0 0 0 2px rgba(22,21,19,.45); }
  .nsp-switch-copy { display: grid; gap: 1px; justify-items: start; min-width: 54px; }
  .nsp-switch-label { font-size: 12px; font-weight: 700; line-height: 1.15; }
  .nsp-switch-state { color: var(--nsp-muted); font-size: 11px; line-height: 1.15; }
  .nsp-pill-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .nsp-pill-row span { background: #eef4f6; border: 1px solid var(--nsp-line); border-radius: 999px; color: #263b44; font-size: 12px; padding: 3px 8px; }
  .nsp-pill-row .nsp-settings-badge { align-items: center; background: #fffaf0; border-color: #e2c870; color: #4c4325; display: inline-flex; gap: 4px; font-weight: 700; }
  .nsp-pill-row .nsp-settings-badge svg { color: #6f612d; flex: 0 0 auto; }
  .nsp-mini-summary { background: #eef4f6; border: 1px solid var(--nsp-line); border-radius: 4px; color: #263b44; font-size: 12px; line-height: 1.35; overflow-wrap: anywhere; padding: 7px 8px; }
  .nsp-pill-row .is-warning { background: #fff6df; border-color: #f7d68a; color: var(--nsp-amber); }
  .nsp-feature-details { border-top: 1px solid var(--nsp-line); display: grid; gap: 12px; padding: 12px; }
  .nsp-metadata-grid { display: grid; gap: 6px 14px; grid-template-columns: 120px minmax(0, 1fr); }
  .nsp-metadata-grid span { color: var(--nsp-muted); }
  code { background: #f2f4f5; border: 1px solid #c9d2da; border-radius: 3px; color: #334155; padding: 1px 4px; }
  .nsp-credits, .nsp-contributor-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
  .nsp-credit, .nsp-contributor { background: var(--nsp-panel, #fff); border: 1px solid var(--nsp-line); border-radius: 6px; display: grid; gap: 5px; padding: 9px; }
  .nsp-governance-credits { background: var(--nsp-panel); border: 1px solid var(--nsp-line); border-left: 4px solid var(--nsp-blue); border-radius: var(--nsp-rds-radius-lg); display: grid; gap: var(--nsp-rds-space-md); padding: var(--nsp-rds-space-md); }
  .nsp-governance-credits-heading, .nsp-governance-overview-heading { align-items: start; display: flex; gap: var(--nsp-rds-space-md); justify-content: space-between; }
  .nsp-governance-credits-heading > div { display: grid; gap: 2px; }
  .nsp-governance-credits-heading > div > span { color: var(--nsp-muted); font-size: 12px; }
  .nsp-governance-badges { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-xs); justify-content: end; }
  .nsp-module-qualification-note { background: var(--nsp-rds-surface-info); border-left: 3px solid var(--nsp-rds-border-selected); color: var(--nsp-rds-text-info); font-size: 12px; margin: 0; padding: var(--nsp-rds-space-sm); }
  .nsp-governance-credit-grid { display: grid; gap: var(--nsp-rds-space-sm); grid-template-columns: repeat(2, minmax(0,1fr)); margin: 0; }
  .nsp-governance-credit-grid > div { background: var(--nsp-soft); border-radius: var(--nsp-rds-radius-md); display: grid; gap: 2px; padding: var(--nsp-rds-space-sm); }
  .nsp-governance-credit-grid dt { color: var(--nsp-muted); font-size: 11px; font-weight: 700; }
  .nsp-governance-credit-grid dd { margin: 0; overflow-wrap: anywhere; }
  .nsp-governance-issues summary, .nsp-governance-incomplete-list summary { color: var(--nsp-amber); cursor: pointer; font-weight: 700; }
  .nsp-governance-issues ul, .nsp-governance-incomplete-list ul { margin-bottom: 0; }
  .nsp-governance-overview { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: var(--nsp-rds-radius-lg); display: grid; gap: var(--nsp-rds-space-md); margin-bottom: var(--nsp-rds-space-xl); padding: var(--nsp-rds-space-lg); }
  .nsp-governance-overview h2, .nsp-governance-overview p { margin-bottom: 4px; }
  .nsp-governance-metrics { display: flex; gap: var(--nsp-rds-space-sm); }
  .nsp-governance-metrics span { background: var(--nsp-panel); border: 1px solid var(--nsp-line); border-radius: var(--nsp-rds-radius-md); display: grid; font-size: 11px; min-width: 94px; padding: var(--nsp-rds-space-sm); }
  .nsp-governance-metrics strong { font-size: 18px; }
  .nsp-governance-incomplete-list ul { columns: 2; }
  .nsp-governance-incomplete-list li { break-inside: avoid; margin: 5px 0; }
  .nsp-governance-incomplete-list li span { color: var(--nsp-muted); margin-left: 6px; }
  .nsp-credit a, .nsp-contributor a { color: var(--nsp-blue-dark); }
  .nsp-credit-table-wrap { border: 1px solid var(--nsp-line); border-radius: 6px; margin-bottom: 22px; overflow-x: auto; }
  .nsp-credit-table { border-collapse: collapse; min-width: 820px; table-layout: fixed; width: 100%; }
  .nsp-contributors-table col:nth-child(1) { width: 22%; }
  .nsp-contributors-table col:nth-child(2) { width: 14%; }
  .nsp-contributors-table col:nth-child(3) { width: 35%; }
  .nsp-contributors-table col:nth-child(4) { width: 19%; }
  .nsp-contributors-table col:nth-child(5) { width: 10%; }
  .nsp-inspirations-table col:nth-child(1) { width: 22%; }
  .nsp-inspirations-table col:nth-child(2) { width: 17%; }
  .nsp-inspirations-table col:nth-child(3) { width: 24%; }
  .nsp-inspirations-table col:nth-child(4) { width: 27%; }
  .nsp-inspirations-table col:nth-child(5) { width: 10%; }
  .nsp-credit-table th, .nsp-credit-table td { border-bottom: 1px solid var(--nsp-line); padding: 10px 12px; text-align: left; vertical-align: top; }
  .nsp-credit-table thead th { background: #eef4f6; color: #263b44; font-size: 12px; }
  .nsp-credit-table tbody tr:last-child > * { border-bottom: 0; }
  .nsp-credit-table details { max-width: 100%; }
  .nsp-credit-table summary { color: var(--nsp-blue-dark); cursor: pointer; font-weight: 700; }
  .nsp-credit-table details code { display: block; margin-top: 7px; overflow-wrap: anywhere; white-space: normal; }
  .nsp-credit-table small { color: var(--nsp-muted); display: block; margin-top: 3px; }
  .nsp-commercial-label { background: #fff6df; border: 1px solid #e9c66a; border-radius: 999px; color: #6b541d; display: inline-block; font-size: 10px; margin-left: 6px; padding: 2px 6px; }
  .nsp-public-icon-links { align-items: center; display: flex; flex-wrap: wrap; gap: 6px; }
  .nsp-public-icon-link { align-items: center; background: #fff; border: 1px solid var(--nsp-line-strong); border-radius: 999px; color: var(--nsp-blue-dark); display: inline-flex; height: 30px; justify-content: center; transition: background .14s ease, border-color .14s ease, color .14s ease; width: 30px; }
  .nsp-public-icon-link:hover { background: #eef4f6; border-color: var(--nsp-blue); color: var(--nsp-blue); }
  .nsp-public-icon-link:focus-visible { box-shadow: 0 0 0 2px rgba(21, 94, 117, .25); outline: 2px solid var(--nsp-blue); outline-offset: 1px; }
  .nsp-store-signals { display: grid; gap: 4px; min-width: 154px; }
  .nsp-store-signals > div { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; }
  .nsp-store-signals span { align-items: center; color: #263b44; display: inline-flex; font-size: 12px; font-weight: 700; gap: 4px; white-space: nowrap; }
  .nsp-store-signals span small { display: inline; font-weight: 400; margin: 0; }
  .nsp-store-signals svg { color: #8b6b16; flex: 0 0 auto; }
  .nsp-store-signals span + span svg { color: var(--nsp-blue); }
  .nsp-source-credits { background: #fff; border: 1px solid var(--nsp-line); border-radius: 6px; display: grid; gap: 10px; padding: 10px; }
  .nsp-source-credits-heading { align-items: start; display: flex; gap: 10px; justify-content: space-between; }
  .nsp-source-credits-heading div { display: grid; gap: 2px; }
  .nsp-source-credits-heading span { color: var(--nsp-muted); font-size: 12px; line-height: 1.35; }
  .nsp-source-count { background: #eef4f6; border: 1px solid var(--nsp-line); border-radius: 999px; color: #263b44 !important; flex: 0 0 auto; padding: 3px 8px; }
  .nsp-source-credit-list { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
  .nsp-source-credit { background: #fbfaf8; border: 1px solid var(--nsp-line); border-radius: 5px; display: grid; gap: 8px; padding: 9px; }
  .nsp-source-credit-title { display: grid; gap: 2px; }
  .nsp-source-credit-title span { color: var(--nsp-muted); font-size: 12px; }
  .nsp-source-credit-pills span { font-size: 11px; padding: 2px 7px; }
  .nsp-source-credit-pills .is-commercial { background: #fff6df; border-color: #e9c66a; color: #6b541d; }
  .nsp-source-credit-links { display: flex; flex-wrap: wrap; gap: 6px; }
  .nsp-source-credit-links a { align-items: center; color: var(--nsp-blue-dark); display: inline-flex; font-size: 12px; gap: 3px; }
  .nsp-funding-link { align-items: center; display: inline-flex; gap: 4px; }
  .nsp-funding-link.is-buy-me-a-coffee { background: #ffdd00; border: 1px solid #d7b900; border-radius: 999px; color: #171717; font-weight: 700; padding: 2px 7px 2px 3px; text-decoration: none; }
  .nsp-funding-link.is-buy-me-a-coffee:hover, .nsp-funding-link.is-buy-me-a-coffee:focus-visible { background: #ffe866; border-color: #b99c00; color: #111; }
  .nsp-funding-link.is-buy-me-a-coffee svg { color: currentColor; flex: 0 0 auto; }
  .nsp-bmc-logo { align-items: center; background: #171717; border-radius: 999px; color: #ffdd00; display: inline-flex; height: 18px; justify-content: center; width: 18px; }
  .nsp-bmc-logo svg { display: block; fill: currentColor; height: 14px; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; width: 14px; }
  .nsp-show-all-button { background: var(--nsp-panel, #fff); border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: var(--nsp-ink); cursor: pointer; justify-self: start; min-height: 30px; padding: 5px 9px; }
  .nsp-module-settings-panel { background: var(--nsp-soft); border-left: 3px solid #d7c06d; display: grid; gap: 10px; padding: 10px 12px; }
  .nsp-module-settings-panel h3 { color: var(--nsp-ink); margin: 0; }
  .nsp-settings-grid { display: grid; gap: 9px; max-width: none; width: 100%; }
  .nsp-setting-row { align-items: center; background: var(--nsp-panel, #fff); border: 1px solid var(--nsp-line); border-radius: 5px; display: grid; gap: 12px; grid-template-columns: minmax(180px, 320px) minmax(160px, 320px); justify-content: start; padding: 10px 12px; }
  .nsp-setting-row.is-multiline { align-items: start; grid-template-columns: minmax(180px, 320px) minmax(0, 1fr); }
  .nsp-setting-row:hover, .nsp-setting-row:focus-within { background: var(--nsp-soft); border-color: var(--nsp-line-strong); }
  .nsp-setting-copy { display: grid; gap: 2px; min-width: 0; }
  .nsp-setting-copy > span { color: var(--nsp-ink); font-weight: 700; line-height: 1.3; }
  .nsp-setting-copy small { color: var(--nsp-muted); line-height: 1.35; }
  .nsp-setting-control { align-items: center; display: flex; min-width: 0; }
  .nsp-setting-row.is-multiline .nsp-setting-control { width: 100%; }
  .nsp-setting-control input:not([type="color"]), .nsp-setting-control select, .nsp-setting-control textarea { border: 1px solid var(--nsp-line-strong); border-radius: 3px; min-height: 32px; padding: 7px; width: min(320px, 100%); }
  .nsp-setting-control textarea { font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; min-height: 160px; resize: vertical; width: min(520px, 100%); }
  .nsp-setting-switch { justify-self: start; padding: 0; }
  .nsp-settings-grid .nsp-reset-button { justify-self: start; min-width: min(320px, 100%); }
  .nsp-grouping-studio { display: grid; gap: 10px; min-width: 0; width: 100%; }
  .nsp-grouping-toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
  .nsp-grouping-toolbar button { align-items: center; background: var(--nsp-panel); border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: var(--nsp-ink); cursor: pointer; display: inline-flex; font-weight: 700; gap: 5px; min-height: 32px; padding: 6px 10px; }
  .nsp-grouping-toolbar button:first-child { background: var(--nsp-blue); border-color: var(--nsp-blue); color: #fff; }
  .nsp-grouping-toolbar button:disabled { cursor: not-allowed; opacity: .62; }
  .nsp-grouping-summary { display: flex; flex-wrap: wrap; gap: 6px; }
  .nsp-grouping-summary span { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 999px; color: var(--nsp-ink); font-size: 12px; padding: 3px 8px; }
  .nsp-grouping-editor-grid { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
  .nsp-grouping-subpanel { align-content: start; background: var(--nsp-panel); border: 1px solid var(--nsp-line); border-radius: 5px; color: var(--nsp-ink); display: grid; gap: 8px; min-width: 0; padding: 10px; }
  .nsp-grouping-subpanel-header { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; min-width: 0; }
  .nsp-grouping-subpanel h4 { color: var(--nsp-ink); font-size: 13px; margin: 0; }
  .nsp-grouping-subpanel-header > span { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 999px; color: var(--nsp-muted); font-size: 11px; padding: 2px 7px; }
  .nsp-grouping-category-list { align-content: start; display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); min-width: 0; }
  .nsp-grouping-category-row { align-items: center; display: grid; gap: 6px; grid-template-columns: minmax(56px, 84px) minmax(0, 1fr) minmax(92px, 116px) 60px 28px; min-width: 0; }
  .nsp-grouping-category-row button { align-items: center; background: var(--nsp-panel); border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: var(--nsp-ink); display: inline-flex; height: 28px; justify-content: center; padding: 0; width: 28px; }
  .nsp-grouping-category-row button:hover:not(:disabled) { border-color: #d46a6a; color: #b42318; }
  .nsp-grouping-category-row .nsp-grouping-order-buttons button:hover:not(:disabled) { border-color: var(--nsp-blue); color: var(--nsp-blue); }
  .nsp-grouping-groups-panel { min-height: 0; }
  .nsp-grouping-row-list { align-content: start; display: grid; gap: 6px; max-height: min(48vh, 520px); min-height: 168px; min-width: 0; overflow: auto; padding-right: 4px; }
  .nsp-grouping-row { align-items: center; display: grid; gap: 6px; grid-template-columns: 32px minmax(120px, 160px) minmax(150px, 1fr) minmax(150px, 1fr) minmax(120px, 160px) 60px; min-width: 0; }
  .nsp-grouping-row code, .nsp-grouping-category-list code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nsp-grouping-row input, .nsp-grouping-row select, .nsp-grouping-category-list input, .nsp-grouping-category-list select { width: 100% !important; }
  .nsp-account-aliases-panel { margin-top: 8px; }
  .nsp-account-aliases-panel .nsp-grouping-subpanel-header > div { min-width: 0; }
  .nsp-account-aliases-panel .nsp-grouping-subpanel-header p { color: var(--nsp-muted); font-size: 12px; margin: 2px 0 0; }
  .nsp-account-alias-add, .nsp-account-alias-row { align-items: center; display: grid; gap: 8px; grid-template-columns: minmax(150px, 220px) minmax(180px, 1fr) auto; }
  .nsp-account-alias-add { padding: 10px; }
  .nsp-account-import-empty { margin: 10px; min-height: auto; }
  .nsp-account-alias-manual { border-top: 1px solid var(--nsp-line); }
  .nsp-account-alias-manual summary { color: var(--nsp-blue-dark); cursor: pointer; font-size: 12px; font-weight: 700; padding: 8px 10px; }
  .nsp-account-alias-list { border-top: 1px solid var(--nsp-line); display: grid; gap: 6px; padding: 10px; }
  .nsp-account-alias-row code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nsp-account-alias-add input, .nsp-account-alias-row input { width: 100% !important; }
  .nsp-account-catalog { min-width: 0; overflow-x: auto; }
  .nsp-account-catalog-header, .nsp-account-catalog-row { align-items: center; display: grid; gap: 8px; grid-template-columns: minmax(220px, 1.5fr) minmax(130px, .65fr) minmax(210px, 1fr) minmax(180px, 1fr); min-width: 850px; padding: 7px 10px; }
  .nsp-account-catalog-header { background: var(--nsp-soft); border-bottom: 1px solid var(--nsp-line); color: var(--nsp-muted); font-size: 11px; font-weight: 700; text-transform: uppercase; }
  .nsp-account-catalog-row { border-bottom: 1px solid var(--nsp-line); }
  .nsp-account-catalog-row:last-child { border-bottom: 0; }
  .nsp-account-catalog-row code, .nsp-account-source-cell strong, .nsp-account-family-cell > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nsp-account-source-cell, .nsp-account-family-cell { display: grid; gap: 3px; min-width: 0; }
  .nsp-account-source-cell > span, .nsp-account-family-cell > span { color: var(--nsp-muted); font-size: 11px; }
  .nsp-account-catalog-row input { min-width: 0; width: 100% !important; }
  .nsp-grouping-favorite-button { align-items: center; background: #fff; border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: #64748b; display: inline-flex; height: 28px; justify-content: center; padding: 0; width: 28px; }
  .nsp-grouping-favorite-button[aria-pressed="true"] { background: #fff6df; border-color: #d9a428; color: #b7791f; }
  .nsp-grouping-favorite-button[aria-pressed="true"] svg { fill: currentColor; }
  .nsp-grouping-search { align-items: center; border: 1px solid var(--nsp-line-strong); border-radius: 4px; display: flex; gap: 5px; min-height: 30px; min-width: min(220px, 100%); padding: 0 7px; }
  .nsp-grouping-search svg { color: var(--nsp-muted); flex: 0 0 auto; }
  .nsp-grouping-search input { border: 0 !important; min-height: 26px !important; min-width: 0; padding: 0 !important; width: 100% !important; }
  .nsp-grouping-search input:focus { outline: 0; }
  .nsp-grouping-order-buttons { display: flex; gap: 4px; justify-content: end; }
  .nsp-grouping-order-buttons button { align-items: center; background: var(--nsp-panel); border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: var(--nsp-ink); display: inline-flex; height: 28px; justify-content: center; padding: 0; width: 28px; }
  .nsp-grouping-json { border: 1px solid var(--nsp-line); border-radius: 5px; display: grid; gap: 6px; padding: 8px 10px; }
  .nsp-grouping-json summary { color: var(--nsp-ink); cursor: pointer; font-size: 12px; font-weight: 700; }
  .nsp-grouping-json textarea { min-height: 190px; width: 100% !important; }
  .nsp-theme-studio { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 6px; color: var(--nsp-ink); display: grid; gap: 14px; min-width: 0; padding: 14px; }
  .nsp-theme-studio-header { align-items: end; display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr) minmax(220px, 320px); }
  .nsp-theme-studio h3 { margin: 0 0 4px; }
  .nsp-theme-studio p { color: var(--nsp-muted); margin: 0; }
  .nsp-theme-studio label { display: grid; gap: 6px; min-width: 0; }
  .nsp-theme-studio input, .nsp-theme-studio select, .nsp-theme-studio textarea { border: 1px solid var(--nsp-line-strong); border-radius: 3px; max-width: 100%; min-width: 0; padding: 7px; }
  .nsp-theme-preview { display: flex; flex-wrap: wrap; gap: 8px; }
  .nsp-theme-preview span { align-items: center; background: var(--nsp-panel); border: 1px solid var(--nsp-line); border-radius: 999px; color: var(--nsp-ink); display: inline-flex; gap: 6px; padding: 5px 9px; }
  .nsp-theme-preview i { border: 1px solid rgba(22, 21, 19, .18); border-radius: 999px; display: inline-block; height: 16px; width: 16px; }
  .nsp-theme-name { max-width: 420px; }
  .nsp-theme-surface-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); }
  .nsp-theme-surface-grid fieldset, .nsp-theme-advanced { border: 1px solid var(--nsp-line); border-radius: 5px; display: grid; gap: 8px; margin: 0; padding: 10px; }
  .nsp-theme-surface-grid legend { color: var(--nsp-ink); font-weight: 700; padding: 0 4px; }
  .nsp-theme-surface-grid label, .nsp-theme-token-grid label { align-items: center; grid-template-columns: minmax(0, 1fr) 54px; }
  .nsp-theme-surface-grid input[type="color"] { height: 34px; padding: 2px; width: 54px; }
  .nsp-theme-token-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); margin-top: 10px; }
  .nsp-theme-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .nsp-theme-actions button { background: #fff; border: 1px solid var(--nsp-line-strong); border-radius: 4px; color: #174253; cursor: pointer; font-weight: 700; min-height: 34px; padding: 7px 11px; }
  .nsp-theme-actions button:first-child { background: #2f6678; border-color: #2f6678; color: #fff; }
  .nsp-theme-actions button:disabled { cursor: not-allowed; opacity: .62; }
  .nsp-theme-actions button[aria-busy="true"] { box-shadow: inset 0 -2px 0 rgba(255,255,255,.35); }
  .nsp-theme-transfer textarea { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; resize: vertical; }
  .nsp-row-status { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 4px; color: var(--nsp-muted); display: inline-flex; font-size: 12px; justify-self: start; padding: 5px 8px; }
  .nsp-guide-layout { display: grid; gap: 16px; grid-template-columns: clamp(360px, 38%, 420px) minmax(0, 1fr); min-width: 0; }
  .nsp-guide-list { align-self: start; display: grid; gap: 10px; position: sticky; top: 14px; }
  .nsp-guide-search input { width: 100%; }
  .nsp-guide-results { display: grid; gap: 4px; max-height: min(54vh, 560px); min-width: 0; overflow: auto; padding: 3px 4px 3px 3px; }
  .nsp-guide-choice { align-items: start; background: transparent; border: 1px solid transparent; border-radius: 4px; color: var(--nsp-ink); cursor: pointer; display: grid; gap: 2px; justify-items: start; min-width: 0; padding: 8px; text-align: left; width: 100%; }
  .nsp-guide-choice:hover { background: var(--nsp-rds-surface-subtle); border-color: var(--nsp-rds-border-enabled); }
  .nsp-guide-choice.is-active { background: var(--nsp-rds-surface-selected); border-color: var(--nsp-rds-border-selected); box-shadow: inset 3px 0 0 var(--nsp-rds-border-selected); }
  .nsp-guide-choice span { color: var(--nsp-muted); font-size: 11px; }
  .nsp-guide-choice strong { font-size: 13px; line-height: 1.25; overflow-wrap: anywhere; }
  .nsp-guide-choice code { max-width: 100%; overflow-wrap: anywhere; white-space: normal; }
  .nsp-guide-choice-meta { align-items: center; display: flex; flex-wrap: wrap; gap: 4px; justify-content: space-between; min-width: 0; width: 100%; }
  .nsp-guide-persona-disclosure > summary { color: var(--nsp-ink); cursor: pointer; font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
  .nsp-guide-persona-options { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 8px; }
  .nsp-guide-filter-button { background: var(--nsp-rds-surface-base); border: 1px solid var(--nsp-line); border-radius: var(--nsp-rds-radius-md); color: var(--nsp-ink); font-size: 11px; font-weight: 500; min-width: 0; padding: 4px 8px; }
  .nsp-guide-filter-button:hover { background: var(--nsp-rds-surface-subtle); }
  .nsp-guide-filter-button[aria-pressed="true"] { background: var(--nsp-rds-surface-selected); border-color: var(--nsp-rds-border-selected); color: var(--nsp-rds-text-primary); font-weight: 700; }
  .nsp-guide-open-selected { background: var(--nsp-rds-surface-base); color: var(--nsp-rds-text-link); font-size: 12px; justify-content: start; min-width: 0; overflow-wrap: anywhere; text-align: left; }
  .nsp-guide-open-selected:hover { background: var(--nsp-rds-surface-subtle); }
  .nsp-guide-open-selected svg, .nsp-guide-persona-badge svg, .nsp-guide-documentary-badge svg { flex: 0 0 auto; }
  .nsp-guide-persona-badge, .nsp-guide-documentary-badge { align-items: center; background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-line); border-radius: var(--nsp-rds-radius-md); color: var(--nsp-rds-text-primary); display: inline-flex; font-size: 11px; font-weight: 600; gap: 4px; max-width: 100%; padding: 2px 8px; }
  .nsp-guide-documentary-badge.is-warning { background: var(--nsp-rds-surface-warning); border-color: var(--nsp-rds-border-warning); color: var(--nsp-rds-text-warning); }
  .nsp-guide-intent { background: var(--nsp-rds-surface-info); border-left: 3px solid var(--nsp-rds-border-selected); border-radius: 0 6px 6px 0; padding: 12px 16px; }
  .nsp-guide-inspirations { background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-line); border-radius: 6px; padding: 10px 14px; }
  .nsp-empty-state { color: var(--nsp-muted); font-size: 12px; padding: 8px; }
  .nsp-maturity-badge { align-items: center; border-radius: 4px; display: inline-flex; font-size: 11px; font-weight: 700; gap: 5px; line-height: 1; padding: 3px 8px; }
  .nsp-maturity-badge--gold { background: var(--nsp-rds-surface-info); border: 1px solid var(--nsp-rds-border-selected); color: var(--nsp-rds-text-info); }
  .nsp-maturity-badge--silver { background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-rds-border-enabled); color: var(--nsp-rds-text-primary); }
  .nsp-maturity-badge--bronze { background: var(--nsp-rds-surface-muted); border: 1px solid var(--nsp-rds-border-divider); color: var(--nsp-rds-text-secondary); }
  .nsp-maturity-badge svg { flex-shrink: 0; }
  .nsp-guide-choice-badge { align-items: center; border-radius: 3px; display: inline-flex; font-size: 10px; font-weight: 700; gap: 3px; line-height: 1; padding: 1px 5px; }
  .nsp-guide-choice-badge--gold { background: var(--nsp-rds-surface-info); border: 1px solid var(--nsp-rds-border-selected); color: var(--nsp-rds-text-info); }
  .nsp-guide-choice-badge--silver { background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-rds-border-enabled); color: var(--nsp-rds-text-primary); }
  .nsp-guide-choice-badge--bronze { background: var(--nsp-rds-surface-muted); border: 1px solid var(--nsp-rds-border-divider); color: var(--nsp-rds-text-secondary); }
  .nsp-guide-choice-badge span { color: inherit; }
  .nsp-guide-choice-badge svg { flex-shrink: 0; }
  .nsp-guide-panel { display: grid; gap: 12px; min-width: 0; overflow-wrap: anywhere; }
  .nsp-guide-panel > *, .nsp-guide-list, .nsp-guide-title-copy, .nsp-guide-title-copy > div { min-width: 0; }
  .nsp-guide-title { align-items: flex-start; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; }
  .nsp-guide-title-copy { align-items: flex-start; display: flex; flex: 1 1 180px; gap: 10px; }
  .nsp-guide-title-copy .nsp-icon-shell { background: var(--nsp-rds-surface-selected); color: var(--nsp-rds-text-info); flex: 0 0 30px; }
  .nsp-guide-title h2 { margin: 0; }
  .nsp-guide-title h2:focus { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 3px; }
  .nsp-guide-panel code, .nsp-guide-choice code { background: var(--nsp-rds-surface-subtle); border-color: var(--nsp-line); color: var(--nsp-rds-text-primary); overflow-wrap: anywhere; }
  .nsp-guide-panel .nsp-pill-row span { background: var(--nsp-rds-surface-subtle); color: var(--nsp-rds-text-primary); }
  .nsp-guide-panel .nsp-pill-row .is-warning { background: var(--nsp-rds-surface-warning); color: var(--nsp-rds-text-warning); border-color: var(--nsp-rds-border-warning); }
  .nsp-guide-panel .nsp-subsection.is-success h3 { color: var(--nsp-rds-text-success); }
  .nsp-guide-panel .nsp-subsection.is-warning h3 { color: var(--nsp-rds-text-warning); }
  .nsp-guide-filter-button:focus-visible, .nsp-guide-open-selected:focus-visible, .nsp-guide-choice:focus-visible, .nsp-guide-persona-disclosure > summary:focus-visible, .nsp-guide-panel input:focus-visible, .nsp-global-bulk > summary:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-guide-search:focus-within { border-color: var(--nsp-rds-border-selected); box-shadow: 0 0 0 2px var(--nsp-rds-border-selected); }
  .nsp-guide-list .nsp-mini-summary { background: var(--nsp-rds-surface-subtle); color: var(--nsp-rds-text-primary); }
  .nsp-guide-uat-actions { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; margin-bottom: 8px; }
  .nsp-guide-uat-actions > * { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
  .nsp-guide-uat-actions button { white-space: normal; text-align: left; }
  .nsp-subsection { border-top: 1px solid var(--nsp-line); padding-top: 12px; }
  .nsp-subsection ol { margin: 0; padding-left: 22px; }
  .nsp-first-steps { margin: 0; padding-left: 22px; }
  .nsp-first-steps li { margin: 7px 0; }
  .nsp-subsection li { margin: 6px 0; }
  .nsp-subsection.is-success h3 { color: var(--nsp-green); }
  .nsp-subsection.is-warning h3 { color: var(--nsp-amber); }
  .nsp-shot-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
  .nsp-shot { border: 1px solid var(--nsp-line); border-radius: 6px; margin: 0; overflow: hidden; }
  .nsp-shot img { background: #eef4f6; display: block; width: 100%; }
  .nsp-shot figcaption { align-items: center; color: var(--nsp-muted); display: flex; gap: 8px; justify-content: space-between; padding: 8px 10px; }
  .nsp-shot figcaption span { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 999px; color: var(--nsp-muted); font-size: 11px; padding: 2px 7px; }
  .nsp-shot-slots { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); min-width: 0; }
  .nsp-shot-slot { background: var(--nsp-soft); border: 1px dashed var(--nsp-line-strong); border-radius: 6px; display: grid; gap: 5px; padding: 10px; }
  .nsp-domain-grid { display: grid; gap: 8px; }
  .nsp-domain-guide { background: var(--nsp-soft); border: 1px solid var(--nsp-line); border-radius: 6px; }
  .nsp-domain-guide summary { cursor: pointer; display: grid; gap: 4px; padding: 10px 12px; }
  .nsp-domain-guide summary span { color: var(--nsp-muted); }
  .nsp-domain-body { border-top: 1px solid var(--nsp-line); display: grid; gap: 10px; padding: 12px; }
  .nsp-domain-body pre { background: #1f3138; border-radius: 6px; color: #f9fafb; font: 12px/1.45 Consolas, 'Courier New', monospace; margin: 0; max-height: 420px; overflow: auto; padding: 12px; white-space: pre-wrap; }
  .nsp-experimental-row { grid-template-columns: 34px minmax(0, 1fr) auto; }
  .nsp-experimental-row p { margin: 3px 0 0; }
  .nsp-options .nsp-feature-row, .nsp-options .nsp-setting-row, .nsp-options .nsp-source-credits, .nsp-options .nsp-search, .nsp-options .nsp-guide-result { background: var(--nsp-rds-surface-base); color: var(--nsp-rds-text-primary); }
  .nsp-options .nsp-module-settings-panel, .nsp-options .nsp-source-credit, .nsp-options .nsp-bulk-panel { background: var(--nsp-rds-surface-subtle); color: var(--nsp-rds-text-primary); }
  .nsp-options .nsp-setting-copy > span, .nsp-options .nsp-module-settings-panel h3 { color: var(--nsp-rds-text-primary); }
  .nsp-options input:not([type="checkbox"]):not([type="color"]), .nsp-options select, .nsp-options textarea { background: var(--nsp-rds-field-surface); color: var(--nsp-rds-text-primary); border-color: var(--nsp-rds-field-border); }
  .nsp-bulk-explanation { margin: 4px 0; }
  .nsp-bulk-explanation summary { cursor: pointer; font-size: 12px; }
  @media (max-width: 980px) {
    .nsp-navigation-toggle { display: inline-flex; background: var(--nsp-panel); color: var(--nsp-ink); }
    .nsp-sidebar:not(.is-expanded) .nsp-nav, .nsp-sidebar:not(.is-expanded) .nsp-language-region { display: none; }
    .nsp-guide-list { position: static; }
    .nsp-guide-results { max-height: min(28vh, 240px); overflow-y: auto; }
    .nsp-options { grid-template-columns: 1fr; }
    .nsp-sidebar { height: auto; position: static; }
    .nsp-nav { grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); }
    .nsp-main { padding: 18px 16px 36px; }
    .nsp-header, .nsp-overview-band { align-items: stretch; flex-direction: column; }
    .nsp-metrics, .nsp-tools, .nsp-bulk-panel, .nsp-guide-layout, .nsp-group-header { grid-template-columns: 1fr; }
    .nsp-feature-row summary { grid-template-columns: 34px minmax(0, 1fr); }
    .nsp-feature-row summary > .nsp-pill-row, .nsp-feature-row summary > .nsp-switch { grid-column: 2; }
    .nsp-settings-grid { max-width: none; }
    .nsp-setting-row, .nsp-setting-row.is-multiline, .nsp-theme-studio-header { grid-template-columns: minmax(0, 1fr); }
    .nsp-setting-control input:not([type="color"]), .nsp-setting-control select, .nsp-setting-control textarea { width: 100%; }
    .nsp-grouping-editor-grid, .nsp-grouping-row, .nsp-grouping-category-row, .nsp-account-alias-add, .nsp-account-alias-row { grid-template-columns: 1fr; }
    .nsp-grouping-order-buttons { justify-content: start; }
  }
  @media (max-width: 640px) {
    .nsp-options[data-section="modules"] .nsp-main { padding: 10px 12px 28px; }
    .nsp-options[data-section="modules"] .nsp-header { gap: 6px; margin-bottom: 8px; padding-bottom: 6px; }
    .nsp-options[data-section="modules"] .nsp-header h1 { font-size: 22px; line-height: 26px; }
    .nsp-options[data-section="modules"] .nsp-metrics { gap: 4px; }
    .nsp-options[data-section="modules"] .nsp-metric { padding: 0; }
    .nsp-options[data-section="modules"] .nsp-metric span { font-size: 11px; line-height: 14px; }
    .nsp-modules-stack { gap: 6px; }
    .nsp-modules-stack .nsp-tools { gap: 6px; padding: 8px; }
    .nsp-modules-stack .nsp-filter-bar { padding-bottom: 2px; }
    .nsp-modules-stack .nsp-filter-bar button { min-height: 28px; padding: 4px 8px; }
    .nsp-modules-stack .nsp-results-summary { line-height: 16px; margin-top: 0; }
    .nsp-modules-stack .nsp-global-bulk > summary { padding: 6px 8px; }
    .nsp-modules-stack > .nsp-section { padding: 8px; }
    .nsp-modules-stack .nsp-group-header { margin-bottom: 6px; }
    .nsp-modules-stack .nsp-group-header h2 { font-size: 15px; line-height: 18px; }
    .nsp-modules-stack .nsp-group-header .nsp-bulk-note { font-size: 11px; line-height: 14px; }
    .nsp-stack, .nsp-feature-rows, .nsp-feature-details { grid-template-columns: minmax(0, 1fr); }
    .nsp-stack > .nsp-section, .nsp-feature-row { min-width: 0; }
    .nsp-feature-details, .nsp-module-settings-panel, .nsp-setting-row { padding: 8px; }
    .nsp-grouping-search { max-width: 100%; }
    .nsp-sidebar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:12px 16px;align-items:center}
    .nsp-brand{padding:0;margin:0;border-bottom:0}
    .nsp-sidebar .nsp-nav,.nsp-sidebar .nsp-language-region{grid-column:1/-1}
    .nsp-navigation-toggle{margin:0}
    .nsp-header{gap:8px;margin-bottom:12px;padding-bottom:12px}
    .nsp-header p{margin-bottom:0}
    .nsp-header .nsp-eyebrow{display:none}
    .nsp-filter-bar{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}
    .nsp-filter-bar button{flex-shrink:0;white-space:nowrap}
    .nsp-bulk-panel,.nsp-group-header{grid-template-columns:minmax(0,1fr) auto;gap:8px}
    .nsp-bulk-panel{padding:10px 12px}
    .nsp-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .nsp-filter-bar { justify-content: start; }
    .nsp-feature-row summary { padding: 10px; }
    .nsp-feature-row summary > .nsp-pill-row, .nsp-feature-row summary > .nsp-switch { grid-column: 1 / -1; }
    .nsp-modules-stack .nsp-feature-row > summary { gap: 6px; grid-template-columns: 30px minmax(0, 1fr) 22px; padding: 8px; }
    .nsp-modules-stack .nsp-feature-chevron { grid-column: 3; grid-row: 1; }
    .nsp-credit-table { min-width: 0; }
    .nsp-credit-table colgroup { display: none; }
    .nsp-credit-table thead { display: none; }
    .nsp-credit-table, .nsp-credit-table tbody, .nsp-credit-table tr, .nsp-credit-table th, .nsp-credit-table td { display: block; width: 100%; }
    .nsp-credit-table tr { border-bottom: 1px solid var(--nsp-line); padding: 8px; }
    .nsp-credit-table th, .nsp-credit-table td { border: 0; padding: 5px 6px 5px 112px; position: relative; }
    .nsp-credit-table th::before, .nsp-credit-table td::before { color: var(--nsp-muted); content: attr(data-label); font-size: 11px; font-weight: 700; left: 6px; position: absolute; top: 7px; }
  }
`;
