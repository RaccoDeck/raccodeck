import { browser } from 'wxt/browser';
import type { FeatureEntry, RegisteredFeatureDefinition } from '../../core/feature-contract';
import {
  applyFeatureToggleUpdates,
  setFeatureEnabled,
} from '../../core/feature-activation-service';
import { featureRegistry } from '../../core/feature-registry';
import { getRequestableBrowserPermissions } from '../../core/permissions/browser-permission-broker';
import {
  getFeatureSettings,
  getFeatureToggles,
  isFeatureEnabled,
  setFeatureSetting,
  subscribeToFeatureStorage,
  type FeatureSettings,
  type FeatureToggles,
} from '../../core/storage/feature-toggles';
import { builtInColorThemes, resolveColorTheme, type CustomColorTheme } from '../color-theme/theme-registry';
import { exportColorThemes, getColorThemeLibrary } from '../color-theme/theme-storage';
import { t } from '../../ui/i18n';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const ROOT_ATTR = 'data-nsp-preferences-tab';
const TAB_ATTR = 'data-nsp-preferences-tab-button';
const STATUS_ATTR = 'data-nsp-preferences-tab-status';

let cleanupCallbacks: Array<() => void> = [];
const nativeBridges = new Map<Document, NativeStyleBridge>();

function isUserPreferencesUrl(urlLike = location.href): boolean {
  try {
    return new URL(urlLike).pathname.toLowerCase() === '/app/center/userprefs.nl';
  } catch {
    return false;
  }
}

function textOf(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeSearch(value: string): string {
  return value.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function findNativePreferenceTabHost(root: ParentNode = document): HTMLElement | null {
  const labels = ['General', 'Appearance', 'Transactions', 'Analytics', 'Activities', 'Alerts', 'Restrict View', 'Custom Preferences'];
  const candidates = Array.from(root.querySelectorAll<HTMLElement>('nav, div, td, tr, ul, table'));

  return (
    candidates
      .map((candidate) => {
        const controls = Array.from(candidate.querySelectorAll<HTMLElement>('a, button, [role="tab"]'));
        const matchCount = labels.filter((label) => controls.some((control) => textOf(control) === label)).length;
        return { candidate, controlCount: controls.length, matchCount, textLength: textOf(candidate).length };
      })
      .filter((entry) => entry.matchCount >= 3 && entry.controlCount <= 24)
      .sort((a, b) => b.matchCount - a.matchCount || a.controlCount - b.controlCount || a.textLength - b.textLength)[0]
      ?.candidate ?? null
  );
}

function preferencesTabCss(): string {
  const rootScope = '[data-nsp-netsuite-preferences-tab][data-nsp-preferences-tab="1"]';
  const tabScope = '[data-nsp-netsuite-preferences-tab][data-nsp-preferences-tab-button="1"]';
  const css = `
    [${TAB_ATTR}="1"] {
      background: transparent;
      border: 0;
      border-bottom: 3px solid transparent;
      color: #111827;
      cursor: pointer;
      display: inline-flex;
      font: inherit;
      font-weight: 600;
      margin: 0 0 -1px;
      padding: 12px 14px 10px;
      vertical-align: bottom;
    }

    [${TAB_ATTR}="1"].is-active {
      border-bottom-color: #087994;
      color: #000;
    }

    [${TAB_ATTR}="1"]:focus-visible,
    [${ROOT_ATTR}="1"] button:focus-visible,
    [${ROOT_ATTR}="1"] input:focus-visible,
    [${ROOT_ATTR}="1"] a:focus-visible {
      outline: 2px solid #087994;
      outline-offset: 2px;
    }

    [${ROOT_ATTR}="1"] {
      background: #fff;
      border-top: 1px solid #d7d7d4;
      color: #111827;
      display: grid;
      font-family: "Open Sans", Arial, Helvetica, sans-serif;
      gap: 18px;
      margin: 0;
      padding: 22px 24px 28px;
    }

    [${ROOT_ATTR}="1"][hidden] {
      display: none !important;
    }

    .nsp-native-preferences-intro {
      align-items: start;
      display: grid;
      gap: 16px;
      grid-template-columns: minmax(0, 1fr) auto;
      max-width: 1160px;
    }

    .nsp-native-preferences-eyebrow {
      color: #4d5663;
      font-size: 12px;
      text-transform: uppercase;
    }

    .nsp-native-preferences-intro h2 {
      font-size: 28px;
      margin: 3px 0 8px;
    }

    .nsp-native-preferences-intro p,
    .nsp-native-preferences-status,
    .nsp-native-preferences-muted {
      color: #4d5663;
      margin: 0;
    }

    .nsp-native-preferences-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: flex-end;
    }

    .nsp-native-preferences-actions button,
    .nsp-native-preferences-actions a,
    .nsp-native-preferences-row button,
    .nsp-native-preferences-search button {
      align-items: center;
      border-radius: 4px;
      cursor: pointer;
      display: inline-flex;
      font-weight: 600;
      gap: 6px;
      min-height: 34px;
      padding: 7px 12px;
      text-decoration: none;
    }

    .nsp-native-preferences-primary {
      background: #2f6678;
      border: 1px solid #2f6678;
      color: #fff;
    }

    .nsp-native-preferences-secondary {
      background: #fff;
      border: 1px solid #a9afb6;
      color: #174253;
    }

    .nsp-native-preferences-actions button:disabled,
    .nsp-native-preferences-row button:disabled {
      cursor: not-allowed;
      opacity: .65;
    }

    .nsp-native-preferences-grid {
      align-items: start;
      display: grid;
      gap: 28px;
      grid-template-columns: minmax(320px, 520px) minmax(320px, 620px);
      max-width: 1160px;
    }

    .nsp-native-preferences-section {
      display: grid;
      gap: 12px;
    }

    .nsp-native-preferences-section h3 {
      border-bottom: 1px solid #d7d7d4;
      font-size: 16px;
      margin: 0;
      padding-bottom: 8px;
    }

    .nsp-native-preferences-metrics,
    .nsp-native-preferences-links {
      display: grid;
      gap: 8px;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .nsp-native-preferences-metric,
    .nsp-native-preferences-link-card {
      background: #f6f5f3;
      border: 1px solid #d7d7d4;
      border-radius: 4px;
      display: grid;
      gap: 4px;
      padding: 10px;
    }

    .nsp-native-preferences-metric strong {
      font-size: 18px;
    }

    .nsp-native-preferences-search {
      display: grid;
      gap: 8px;
    }

    .nsp-native-preferences-theme {
      border: 1px solid #d7d7d4;
      border-radius: 4px;
      display: grid;
      gap: 10px;
      padding: 10px;
    }

    .nsp-native-preferences-theme label {
      display: grid;
      gap: 6px;
    }

    .nsp-native-preferences-theme select,
    .nsp-native-preferences-theme textarea {
      border: 1px solid #a9afb6;
      border-radius: 3px;
      min-height: 34px;
      padding: 7px 9px;
      width: 100%;
    }

    .nsp-native-preferences-theme-swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .nsp-native-preferences-theme-swatches span {
      border: 1px solid rgba(22,21,19,.18);
      border-radius: 999px;
      display: inline-block;
      height: 20px;
      width: 20px;
    }

    .nsp-native-preferences-search input {
      border: 1px solid #a9afb6;
      border-radius: 3px;
      min-height: 34px;
      padding: 7px 9px;
      width: 100%;
    }

    .nsp-native-preferences-list {
      border: 1px solid #d7d7d4;
      border-radius: 4px;
      display: grid;
      max-height: 420px;
      overflow: auto;
    }

    .nsp-native-preferences-row {
      align-items: center;
      background: #fff;
      border-bottom: 1px solid #e5e5e2;
      display: grid;
      gap: 10px;
      grid-template-columns: minmax(0, 1fr) auto;
      padding: 9px 10px;
    }

    .nsp-native-preferences-row:last-child {
      border-bottom: 0;
    }

    .nsp-native-preferences-row strong,
    .nsp-native-preferences-row small {
      display: block;
      overflow-wrap: anywhere;
    }

    .nsp-native-preferences-row small {
      color: #4d5663;
      margin-top: 2px;
    }

    .nsp-native-preferences-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 6px;
    }

    .nsp-native-preferences-badges span {
      background: #eef4f6;
      border: 1px solid #d7d7d4;
      border-radius: 999px;
      color: #263b44;
      font-size: 11px;
      padding: 2px 7px;
    }

    .nsp-native-preferences-switch {
      align-items: center;
      background: transparent;
      border: 0;
      color: #111827;
      cursor: pointer;
      display: inline-flex;
      gap: 8px;
      justify-self: end;
      min-height: 32px;
      padding: 2px;
      white-space: nowrap;
    }

    .nsp-native-preferences-switch-rail {
      align-items: center;
      background: var(--nsn-uif-redwood-color-button-50, rgb(138, 138, 137));
      border: 1px solid var(--nsn-uif-redwood-color-button-50, rgb(138, 138, 137));
      border-radius: var(--nsn-uif-redwood-border-radius-lg, 5.25px);
      box-shadow: none;
      display: inline-flex;
      height: 20px;
      padding: 1px;
      transition: background-color .2s linear .1s, opacity .2s linear .1s, border-color .2s linear .1s;
      width: 36px;
    }

    .nsp-native-preferences-switch-thumb {
      background: #fff;
      border-radius: var(--nsn-uif-redwood-border-radius-md, 3.5px);
      box-shadow: var(--nsn-uif-redwood-shadow-extra-small, 0 1px 4px 0 rgba(0,0,0,.12));
      display: block;
      height: 16px;
      transform: translateX(0);
      transition: transform .16s ease;
      width: 16px;
    }

    .nsp-native-preferences-switch[aria-checked="true"] .nsp-native-preferences-switch-rail {
      background: var(--nsn-uif-redwood-color-light-info-100, rgb(34, 126, 158));
      border-color: var(--nsn-uif-redwood-color-light-info-100, rgb(34, 126, 158));
    }

    .nsp-native-preferences-switch[aria-checked="true"] .nsp-native-preferences-switch-thumb {
      transform: translateX(16px);
    }

    .nsp-native-preferences-switch:focus-visible .nsp-native-preferences-switch-rail {
      box-shadow: 0 0 0 2px rgba(22,21,19,.45);
    }

    .nsp-native-preferences-switch-copy {
      display: grid;
      gap: 1px;
      justify-items: start;
      min-width: 54px;
    }

    .nsp-native-preferences-switch-label {
      font-size: 12px;
      font-weight: 700;
      line-height: 1.15;
    }

    .nsp-native-preferences-switch-state {
      color: #4d5663;
      font-size: 11px;
      line-height: 1.15;
    }

    @media (max-width: 980px) {
      .nsp-native-preferences-intro,
      .nsp-native-preferences-grid,
      .nsp-native-preferences-metrics,
      .nsp-native-preferences-links {
        grid-template-columns: 1fr;
      }

      .nsp-native-preferences-actions {
        justify-content: flex-start;
      }
    }
  `;

  return css
    .replaceAll(`[${TAB_ATTR}="1"]`, tabScope)
    .replaceAll(`[${ROOT_ATTR}="1"]`, rootScope)
    .replace(/^(\s*)(\.nsp-native-preferences)/gm, `$1${rootScope} $2`);
}

function getPreferencesTabBridge(ownerDocument: Document): NativeStyleBridge {
  let bridge = nativeBridges.get(ownerDocument);
  if (!bridge) {
    bridge = createNativeStyleBridge({
      moduleId: 'netsuite-preferences-tab',
      document: ownerDocument,
      css: preferencesTabCss(),
    });
    nativeBridges.set(ownerDocument, bridge);
  }
  return bridge;
}

function createPreferencesButton(ownerDocument: Document, label: string, className: string): HTMLButtonElement {
  const button = ownerDocument.createElement('button');
  button.className = className;
  button.type = 'button';
  button.textContent = label;
  return button;
}

function createLink(ownerDocument: Document, label: string, hash: string): HTMLAnchorElement {
  const link = ownerDocument.createElement('a');
  link.className = 'nsp-native-preferences-secondary';
  link.href = browser.runtime.getURL(`/options.html${hash}`);
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = label;
  return link;
}

function setStatus(panel: HTMLElement, text: string, tone: 'neutral' | 'success' | 'error' = 'neutral'): void {
  const status = panel.querySelector<HTMLElement>(`[${STATUS_ATTR}="1"]`);
  if (!status) return;

  status.textContent = text;
  status.dataset.tone = tone;
}

function getVisibleFeatures(features: readonly RegisteredFeatureDefinition[], query: string): RegisteredFeatureDefinition[] {
  const normalizedQuery = normalizeSearch(query);
  return features
    .filter((feature) => feature.id !== 'netsuite-preferences-tab')
    .filter((feature) => {
      if (!normalizedQuery) return true;
      const haystack = [
        feature.id,
        t(feature.nameKey, feature.id),
        t(feature.descriptionKey, ''),
        feature.groupKey,
        feature.riskLevel,
        feature.surface,
        ...feature.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery) || normalizeSearch(haystack).includes(normalizedQuery);
    })
    .sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.groupKey.localeCompare(b.groupKey) || a.id.localeCompare(b.id));
}

function featureSummary(feature: RegisteredFeatureDefinition): string {
  return `${feature.groupKey} / ${feature.surface} / ${feature.riskLevel}`;
}

function isSwitchActivationKey(event: KeyboardEvent): boolean {
  return event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar';
}

function setSwitchState(switchButton: HTMLButtonElement, stateElement: HTMLElement, enabled: boolean, busy: boolean): void {
  switchButton.setAttribute('aria-checked', String(enabled));
  switchButton.setAttribute('aria-busy', String(busy));
  switchButton.setAttribute('aria-disabled', String(switchButton.disabled));
  stateElement.textContent = busy ? 'Saving...' : enabled ? 'On' : 'Off';
}

function createModuleSwitch(
  feature: RegisteredFeatureDefinition,
  panel: HTMLElement,
  toggles: FeatureToggles,
  onTogglesChanged: (toggles: FeatureToggles) => void,
): HTMLButtonElement {
  const ownerDocument = panel.ownerDocument;
  const switchButton = ownerDocument.createElement('button');
  switchButton.type = 'button';
  switchButton.className = 'nsp-native-preferences-switch';
  switchButton.setAttribute('role', 'switch');
  switchButton.setAttribute('aria-label', `${t(feature.nameKey, feature.id)} enabled`);

  const rail = ownerDocument.createElement('span');
  rail.className = 'nsp-native-preferences-switch-rail';
  rail.setAttribute('aria-hidden', 'true');
  const thumb = ownerDocument.createElement('span');
  thumb.className = 'nsp-native-preferences-switch-thumb';
  rail.append(thumb);

  const copy = ownerDocument.createElement('span');
  copy.className = 'nsp-native-preferences-switch-copy';
  const label = ownerDocument.createElement('span');
  label.className = 'nsp-native-preferences-switch-label';
  label.textContent = t('optionsEnabledLabel', 'Enabled');
  const state = ownerDocument.createElement('span');
  state.className = 'nsp-native-preferences-switch-state';
  copy.append(label, state);
  switchButton.append(rail, copy);

  let currentValue = isFeatureEnabled(feature, toggles);
  let saving = false;
  setSwitchState(switchButton, state, currentValue, false);

  const saveNextValue = () => {
    if (saving) return;

    const nextValue = !currentValue;
    if (
      nextValue
      && getRequestableBrowserPermissions(feature.optionalPermissions ?? []).length > 0
    ) {
      setStatus(
        panel,
        `${feature.id} needs an optional browser permission. Open full Options to grant it.`,
        'error',
      );
      return;
    }
    saving = true;
    switchButton.disabled = true;
    setSwitchState(switchButton, state, currentValue, true);
    setStatus(panel, `Saving ${feature.id}...`);

    setFeatureEnabled(feature.id, nextValue, {
      confirmActivation: (message) => ownerDocument.defaultView?.confirm(message) ?? false,
    })
      .then((activation) => {
        if (activation.status === 'cancelled') {
          setStatus(panel, `${feature.id} remains disabled.`);
          return;
        }
        currentValue = isFeatureEnabled(feature, activation.toggles);
        Object.assign(toggles, activation.toggles);
        onTogglesChanged(activation.toggles);
        setStatus(panel, `Saved ${feature.id}.`, 'success');
      })
      .catch(() => {
        setStatus(panel, `Unable to save ${feature.id}. Open full Options and retry.`, 'error');
      })
      .finally(() => {
        saving = false;
        switchButton.disabled = false;
        setSwitchState(switchButton, state, currentValue, false);
      });
  };

  switchButton.addEventListener('click', (event) => {
    event.stopPropagation();
    saveNextValue();
  });
  switchButton.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (!isSwitchActivationKey(event)) return;

    event.preventDefault();
    saveNextValue();
  });

  return switchButton;
}

const GROUP_LABELS: Record<string, string> = {
  'ui-enhancements': 'UI Enhancements',
  'qol': 'Quality of Life',
  'record-editing': 'Record Editing',
  'record-viewing': 'Record Viewing',
  'developer-tools': 'Developer Tools',
  'file-cabinet': 'File Cabinet',
  'saved-searches': 'Saved Searches & Exports',
  'navigation': 'Navigation & Session',
  'experimental': 'Experimental',
};

function renderFeatureRows(
  list: HTMLElement,
  panel: HTMLElement,
  features: readonly RegisteredFeatureDefinition[],
  toggles: FeatureToggles,
  onTogglesChanged: (toggles: FeatureToggles) => void,
): void {
  const ownerDocument = list.ownerDocument;
  list.replaceChildren();

  let currentSection = '';

  for (const feature of features) {
    const sectionName = feature.recommended ? 'Recommended' : (GROUP_LABELS[feature.groupKey] || feature.groupKey);

    if (sectionName !== currentSection) {
      currentSection = sectionName;
      const header = ownerDocument.createElement('h4');
      header.textContent = sectionName;
      header.style.margin = '16px 10px 8px';
      header.style.fontSize = '14px';
      header.style.color = '#4d5663';
      header.style.borderBottom = '1px solid #e5e5e2';
      header.style.paddingBottom = '4px';
      list.append(header);
    }

    const row = ownerDocument.createElement('div');
    row.className = 'nsp-native-preferences-row';
    row.dataset.featureId = feature.id;

    const text = ownerDocument.createElement('span');
    const name = ownerDocument.createElement('strong');
    name.textContent = t(feature.nameKey, feature.id);
    const description = ownerDocument.createElement('small');
    description.textContent = t(feature.descriptionKey, '');
    const badges = ownerDocument.createElement('span');
    badges.className = 'nsp-native-preferences-badges';
    for (const value of [feature.recommended ? 'recommended' : '', featureSummary(feature)].filter(Boolean)) {
      const badge = ownerDocument.createElement('span');
      badge.textContent = value;
      badges.append(badge);
    }
    text.append(name, description, badges);

    row.append(text, createModuleSwitch(feature, panel, toggles, onTogglesChanged));
    list.append(row);
  }
}

function createMetric(ownerDocument: Document, label: string, value: number): HTMLElement {
  const metric = ownerDocument.createElement('div');
  metric.className = 'nsp-native-preferences-metric';
  const strong = ownerDocument.createElement('strong');
  strong.textContent = String(value);
  const span = ownerDocument.createElement('span');
  span.textContent = label;
  metric.append(strong, span);
  return metric;
}

function renderThemeOptions(select: HTMLSelectElement, customThemes: readonly CustomColorTheme[], selectedId: string): void {
  const ownerDocument = select.ownerDocument;
  select.replaceChildren();
  for (const theme of builtInColorThemes) {
    const option = ownerDocument.createElement('option');
    option.value = theme.id;
    option.textContent = theme.name;
    select.append(option);
  }
  for (const theme of customThemes) {
    const option = ownerDocument.createElement('option');
    option.value = theme.id;
    option.textContent = `${theme.name} (custom)`;
    select.append(option);
  }
  select.value = selectedId;
}

function updateThemeSwatches(container: HTMLElement, themeId: string, customThemes: readonly CustomColorTheme[]): void {
  const ownerDocument = container.ownerDocument;
  const resolved = resolveColorTheme(themeId, customThemes);
  container.replaceChildren();
  for (const key of ['bg', 'surface', 'surface2', 'field', 'text', 'link', 'focus'] as const) {
    const swatch = ownerDocument.createElement('span');
    swatch.title = key;
    swatch.style.background = resolved.tokens[key];
    container.append(swatch);
  }
}

function createThemeControls(panel: HTMLElement): HTMLElement {
  const ownerDocument = panel.ownerDocument;
  const section = ownerDocument.createElement('section');
  section.className = 'nsp-native-preferences-theme';

  const label = ownerDocument.createElement('label');
  const labelText = ownerDocument.createElement('span');
  labelText.textContent = 'Color Theme';
  const select = ownerDocument.createElement('select');
  select.setAttribute('data-nsp-theme-select', '1');
  label.append(labelText, select);

  const swatches = ownerDocument.createElement('div');
  swatches.className = 'nsp-native-preferences-theme-swatches';

  const actions = ownerDocument.createElement('div');
  actions.className = 'nsp-native-preferences-actions';
  const studioLink = createLink(ownerDocument, 'Open Theme Studio', '#modules');
  const exportButton = createPreferencesButton(ownerDocument, 'Export custom themes', 'nsp-native-preferences-secondary');
  actions.append(studioLink, exportButton);

  const transfer = ownerDocument.createElement('textarea');
  transfer.placeholder = 'Exported custom theme JSON appears here.';
  transfer.rows = 3;
  transfer.setAttribute('aria-label', 'Color Theme import export JSON');

  section.append(label, swatches, actions, transfer);

  let currentSettings: FeatureSettings = {};
  let currentCustomThemes: CustomColorTheme[] = [];

  Promise.all([getFeatureSettings(), getColorThemeLibrary()])
    .then(([settings, library]) => {
      currentSettings = settings;
      currentCustomThemes = library.customThemes;
      const selectedId = String(settings['color-theme']?.themePalette ?? 'graphite');
      renderThemeOptions(select, currentCustomThemes, selectedId);
      updateThemeSwatches(swatches, selectedId, currentCustomThemes);
    })
    .catch(() => {
      renderThemeOptions(select, [], 'graphite');
      updateThemeSwatches(swatches, 'graphite', []);
      setStatus(panel, 'Unable to load Color Theme settings. Open full Options and retry.', 'error');
    });

  select.addEventListener('change', () => {
    const themeId = select.value;
    select.disabled = true;
    select.setAttribute('aria-busy', 'true');
    setStatus(panel, `Saving Color Theme ${themeId}...`);
    setFeatureSetting('color-theme', 'themePalette', themeId)
      .then(() => {
        currentSettings = {
          ...currentSettings,
          'color-theme': { ...(currentSettings['color-theme'] ?? {}), themePalette: themeId },
        };
        updateThemeSwatches(swatches, themeId, currentCustomThemes);
        setStatus(panel, `Saved Color Theme ${resolveColorTheme(themeId, currentCustomThemes).name}.`, 'success');
      })
      .catch(() => {
        setStatus(panel, 'Unable to save Color Theme. Open full Options and retry.', 'error');
      })
      .finally(() => {
        select.disabled = false;
        select.setAttribute('aria-busy', 'false');
      });
  });

  exportButton.addEventListener('click', () => {
    exportButton.disabled = true;
    exportButton.setAttribute('aria-busy', 'true');
    setStatus(panel, 'Exporting custom Color Themes...');
    exportColorThemes()
      .then((json) => {
        transfer.value = json;
        setStatus(panel, 'Exported custom Color Themes.', 'success');
      })
      .catch(() => {
        setStatus(panel, 'Unable to export custom Color Themes.', 'error');
      })
      .finally(() => {
        exportButton.disabled = false;
        exportButton.setAttribute('aria-busy', 'false');
      });
  });

  return section;
}

function createPanel(ownerDocument: Document): HTMLElement {
  const panel = ownerDocument.createElement('section');
  panel.hidden = true;
  panel.setAttribute(ROOT_ATTR, '1');

  const intro = ownerDocument.createElement('div');
  intro.className = 'nsp-native-preferences-intro';
  const introText = ownerDocument.createElement('div');
  const eyebrow = ownerDocument.createElement('div');
  eyebrow.className = 'nsp-native-preferences-eyebrow';
  eyebrow.textContent = 'RaccoDeck';
  const title = ownerDocument.createElement('h2');
  title.textContent = 'RaccoDeck';
  const body = ownerDocument.createElement('p');
  body.textContent =
    'These settings are stored in browser extension storage. They do not use or submit the native NetSuite Save button.';
  introText.append(eyebrow, title, body);

  const actions = ownerDocument.createElement('div');
  actions.className = 'nsp-native-preferences-actions';
  const recommendedButton = createPreferencesButton(ownerDocument, 'Enable recommended dev tools', 'nsp-native-preferences-primary');
  const guideLink = createLink(ownerDocument, 'Guide & UAT', '#guide');
  const optionsLink = createLink(ownerDocument, 'Full Options', '#modules');
  actions.append(recommendedButton, guideLink, optionsLink);
  intro.append(introText, actions);

  const grid = ownerDocument.createElement('div');
  grid.className = 'nsp-native-preferences-grid';

  const summarySection = ownerDocument.createElement('section');
  summarySection.className = 'nsp-native-preferences-section';
  const summaryTitle = ownerDocument.createElement('h3');
  summaryTitle.textContent = 'Overview';
  const metrics = ownerDocument.createElement('div');
  metrics.className = 'nsp-native-preferences-metrics';
  metrics.append(
    createMetric(ownerDocument, 'Modules', featureRegistry.length),
    createMetric(ownerDocument, 'Recommended', featureRegistry.filter((feature) => feature.recommended).length),
    createMetric(ownerDocument, 'Launchers', featureRegistry.filter((feature) => feature.surface === 'launcher').length),
  );
  const links = ownerDocument.createElement('div');
  links.className = 'nsp-native-preferences-links';
  const contributorsLink = createLink(ownerDocument, 'Contributors', '#contributors');
  contributorsLink.className = 'nsp-native-preferences-link-card';
  const experimentalLink = createLink(ownerDocument, 'Experimental', '#experimental');
  experimentalLink.className = 'nsp-native-preferences-link-card';
  const guideCardLink = createLink(ownerDocument, 'First 10 minutes', '#overview');
  guideCardLink.className = 'nsp-native-preferences-link-card';
  links.append(guideCardLink, contributorsLink, experimentalLink);
  const status = ownerDocument.createElement('p');
  status.className = 'nsp-native-preferences-status';
  status.setAttribute(STATUS_ATTR, '1');
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'RaccoDeck preferences are ready.';
  const themeControls = createThemeControls(panel);
  summarySection.append(summaryTitle, metrics, links, themeControls, status);

  const modulesSection = ownerDocument.createElement('section');
  modulesSection.className = 'nsp-native-preferences-section';
  const modulesTitle = ownerDocument.createElement('h3');
  modulesTitle.textContent = 'Modules';
  const searchWrap = ownerDocument.createElement('label');
  searchWrap.className = 'nsp-native-preferences-search';
  const searchText = ownerDocument.createElement('span');
  searchText.textContent = 'Search modules';
  const search = ownerDocument.createElement('input');
  search.type = 'search';
  search.placeholder = 'fields, scripts, searches...';
  searchWrap.append(searchText, search);
  const moduleList = ownerDocument.createElement('div');
  moduleList.className = 'nsp-native-preferences-list';
  modulesSection.append(modulesTitle, searchWrap, moduleList);
  grid.append(summarySection, modulesSection);

  let currentToggles: FeatureToggles = {};
  const refreshRows = () => renderFeatureRows(
    moduleList,
    panel,
    getVisibleFeatures(featureRegistry, search.value),
    currentToggles,
    (toggles) => {
      currentToggles = { ...toggles };
      refreshRows();
    },
  );

  let disposed = false;
  let toggleReadRun = 0;
  const reloadFeatureToggles = async () => {
    const run = ++toggleReadRun;
    try {
      const toggles = await getFeatureToggles();
      if (disposed || run !== toggleReadRun) return;
      currentToggles = { ...toggles };
      refreshRows();
    } catch {
      if (disposed || run !== toggleReadRun) return;
      setStatus(panel, 'Unable to load extension settings. Open full Options and retry.', 'error');
      refreshRows();
    }
  };

  const unsubscribeFeatureStorage = subscribeToFeatureStorage(({ togglesChanged }) => {
    if (togglesChanged) void reloadFeatureToggles();
  });
  cleanupCallbacks.push(() => {
    disposed = true;
    toggleReadRun += 1;
    unsubscribeFeatureStorage();
  });

  refreshRows();
  void reloadFeatureToggles();

  search.addEventListener('input', refreshRows);
  recommendedButton.addEventListener('click', () => {
    const recommended = featureRegistry.filter((feature) => feature.recommended || feature.id === 'command-palette');
    recommendedButton.disabled = true;
    recommendedButton.textContent = 'Saving recommended dev tools...';
    setStatus(panel, 'Saving recommended dev tools...');

    const featureIds = recommended.map((feature) => feature.id);
    applyFeatureToggleUpdates(
      Object.fromEntries(featureIds.map((featureId) => [featureId, true])),
      { confirmActivation: (message) => ownerDocument.defaultView?.confirm(message) ?? false },
    )
      .then((activation) => {
        if (activation.status === 'cancelled') {
          setStatus(panel, 'Recommended modules remain unchanged.');
          return;
        }
        currentToggles = { ...activation.toggles };
        refreshRows();
        setStatus(panel, `Enabled ${featureIds.length} recommended modules.`, 'success');
      })
      .catch(() => {
        setStatus(panel, 'Unable to enable the recommended pack. Open full Options and retry.', 'error');
      })
      .finally(() => {
        recommendedButton.disabled = false;
        recommendedButton.textContent = 'Enable recommended dev tools';
      });
  });

  panel.append(intro, grid);
  return panel;
}

function attachNativeTab(host: HTMLElement): void {
  const ownerDocument = host.ownerDocument;
  if (ownerDocument.querySelector(`[${TAB_ATTR}="1"]`) || ownerDocument.querySelector(`[${ROOT_ATTR}="1"]`)) return;

  const nativeBridge = getPreferencesTabBridge(ownerDocument);
  const tab = ownerDocument.createElement('button');
  tab.type = 'button';
  tab.textContent = 'RaccoDeck';
  tab.setAttribute(TAB_ATTR, '1');

  const panel = createPanel(ownerDocument);
  nativeBridge.mark(tab);
  nativeBridge.mark(panel);
  const nativeControls = Array.from(host.querySelectorAll<HTMLElement>('a, button, [role="tab"]'));

  const hidePanel = () => {
    panel.hidden = true;
    tab.classList.remove('is-active');
  };

  const showPanel = () => {
    panel.hidden = false;
    tab.classList.add('is-active');
    panel.scrollIntoView({ block: 'start' });
  };

  tab.addEventListener('click', showPanel);
  host.append(tab);
  host.insertAdjacentElement('afterend', panel);

  cleanupCallbacks.push(() => tab.removeEventListener('click', showPanel));
  cleanupCallbacks.push(() => {
    tab.remove();
    panel.remove();
  });

  for (const control of nativeControls) {
    control.addEventListener('click', hidePanel);
    cleanupCallbacks.push(() => control.removeEventListener('click', hidePanel));
  }
}

export function injectNetSuitePreferencesTab(root: ParentNode = document, url?: string): boolean {
  const ownerDocument = root.nodeType === 9 ? root as Document : root.ownerDocument ?? document;
  if (!isUserPreferencesUrl(url ?? ownerDocument.location?.href ?? 'about:blank')) return false;

  const host = findNativePreferenceTabHost(root);
  if (!host) return false;

  attachNativeTab(host);
  return Boolean(host.ownerDocument.querySelector(`[${TAB_ATTR}="1"]`));
}

export function cleanupNetSuitePreferencesTab(): void {
  for (const cleanup of cleanupCallbacks.splice(0)) {
    cleanup();
  }
  for (const bridge of nativeBridges.values()) bridge.destroy();
  nativeBridges.clear();
}

const entry: FeatureEntry = {
  onEnable(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const contentUrl = contentDocument.location?.href;
    injectNetSuitePreferencesTab(contentDocument, isUserPreferencesUrl(contentUrl) ? contentUrl : context.url);
  },
  onDisable() {
    cleanupNetSuitePreferencesTab();
  },
  onPageLoad(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const contentUrl = contentDocument.location?.href;
    injectNetSuitePreferencesTab(contentDocument, isUserPreferencesUrl(contentUrl) ? contentUrl : context.url);
  },
};

export default entry;
