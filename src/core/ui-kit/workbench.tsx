import type {
  FeatureContext,
  FeaturePanelHelpers,
  FeaturePanelOpenOptions,
  FeaturePanelStatus,
  RegisteredFeatureDefinition,
} from '../feature-contract';
import { contentFeatureRegistry } from '../content-feature-registry';
import { getLatestFeatureLaunchIntent, launchFeature } from '../content-orchestrator';
import { subscribeToFeatureDeactivation } from '../feature-lifecycle-events';
import { resolveFeatureLaunch } from '../feature-launch-service';
import { loadFeatureEntry } from '../feature-loader';
import { LifecycleScope } from '../lifecycle-scope';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { subscribeToFeatureStorage, type FeatureToggles } from '../storage/feature-toggles';
import { subscribeToLocale, t, translate } from '../../ui/i18n';
import { featureGroupLabel, featureRiskLabel } from '../../ui/feature-labels';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from './overlay-layer-manager';
import { createSvgIcon } from '../icons/svg-icon';
import {
  createRedwoodButton,
  createRedwoodField,
  createRedwoodStatus,
  redwoodPrimitiveCss,
  setRedwoodButtonLabel,
  type RedwoodStatusTone,
} from './redwood-primitives';
import { installWorkbenchBackToTop, type WorkbenchBackToTop } from './workbench-back-to-top';
import { bindShadowTheme } from './shadow-theme';
import { isComputedVisible } from '../dom/visible';

const WORKBENCH_ID = 'nsp-command-center';
const LEGACY_PANEL_SELECTOR = 'div[id^="nsp-"]';

interface WorkbenchState {
  activeFeatureId: string;
  browseAll: boolean;
  busy: boolean;
  docked: boolean;
  expanded: boolean;
  context?: FeatureContext;
  filter: string;
  launchGeneration?: number;
  pendingFeatureId?: string;
  status: FeaturePanelStatus;
}

export interface WorkbenchOpenOptions {
  context?: FeatureContext;
  docked?: boolean;
  initialFeatureId?: string;
  launchGeneration?: number;
}

let host: HTMLElement | undefined;
let shadow: ShadowRoot | undefined;
let backdrop: HTMLElement | undefined;
let panelContainer: HTMLElement | undefined;
let statusElement: HTMLElement | undefined;
let panelRun = 0;
let panelScope: LifecycleScope | undefined;
let shellScope: LifecycleScope | undefined;
let backToTop: WorkbenchBackToTop | undefined;
let storageRun = 0;
let unsubscribeFeatureDeactivation: (() => void) | undefined;
let unsubscribeFeatureStorage: (() => void) | undefined;
let unsubscribeLocale: (() => void) | undefined;
let unsubscribeTheme: (() => void) | undefined;
let keyboardListenersAttached = false;
let overlayLease: OverlayLease | undefined;
let beforeLeave: ((reason: 'close' | 'replace') => boolean | Promise<boolean>) | undefined;
let leavePending: Promise<boolean> | undefined;

function allowPanelLeave(reason: 'close' | 'replace'): Promise<boolean> {
  if (leavePending) return Promise.resolve(false);
  const run = panelRun;
  const guard = beforeLeave;
  if (!guard) return Promise.resolve(true);
  let result: boolean | Promise<boolean>;
  try { result = guard(reason); } catch { return Promise.resolve(false); }
  const pending = Promise.resolve(result).then(allowed => allowed && run === panelRun && guard === beforeLeave, () => false);
  leavePending = pending;
  void pending.finally(() => { if (leavePending === pending) leavePending = undefined; });
  return pending;
}

function requestWorkbenchClose(): void {
  const run = panelRun;
  if (!beforeLeave) { destroyWorkbench(); return; }
  void allowPanelLeave('close').then(allowed => { if (allowed && run === panelRun) destroyWorkbench(); });
}

let state: WorkbenchState = {
  activeFeatureId: 'command-palette',
  browseAll: false,
  busy: false,
  docked: false,
  expanded: false,
  filter: '',
  status: { text: t('workbenchReady', 'Ready.'), tone: 'neutral' },
};

function getLaunchableFeatures(includeFeatureId?: string): RegisteredFeatureDefinition[] {
  const launchableFeatures = contentFeatureRegistry.filter(
    (feature) => feature.surface === 'launcher' && feature.runtime !== 'background',
  );
  if (!includeFeatureId || launchableFeatures.some((feature) => feature.id === includeFeatureId)) {
    return launchableFeatures;
  }

  const requestedFeature = contentFeatureRegistry.find(
    (feature) => feature.id === includeFeatureId && feature.runtime !== 'background',
  );
  return requestedFeature ? [...launchableFeatures, requestedFeature] : launchableFeatures;
}

function normalizeStatus(status: FeaturePanelStatus | string): FeaturePanelStatus {
  return typeof status === 'string' ? { text: status, tone: 'neutral' } : status;
}

function statusClass(status?: FeaturePanelStatus): string {
  return status?.tone ? `status status-${status.tone}` : 'status';
}

function makeContext(feature?: RegisteredFeatureDefinition, context?: FeatureContext): FeatureContext {
  return {
    ...context,
    url: context?.url ?? location.href,
    manifest: feature ?? context?.manifest,
  };
}

function matchesSearch(feature: RegisteredFeatureDefinition, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;

  return [
    feature.id,
    t(feature.nameKey, feature.id),
    t(feature.descriptionKey, ''),
    t(feature.categoryKey, ''),
    feature.groupKey,
    feature.riskLevel,
    ...feature.keywords,
  ]
    .join(' ')
    .toLowerCase()
    .includes(normalized);
}


function clearElement(element: Element): void {
  while (element.firstChild) element.firstChild.remove();
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  options: {
    className?: string;
    text?: string;
    title?: string;
  } = {},
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tagName);
  if (options.className) element.className = options.className;
  if (options.text !== undefined) element.textContent = options.text;
  if (options.title) element.title = options.title;
  return element;
}

function createIcon(feature: RegisteredFeatureDefinition, className = 'glyph'): HTMLSpanElement {
  const icon = createElement('span', { className });
  icon.setAttribute('aria-hidden', 'true');
  icon.append(createSvgIcon(document, feature.iconKey, { size: 18 }));
  return icon;
}

function getActiveFeature(): RegisteredFeatureDefinition | undefined {
  const features = getLaunchableFeatures(state.activeFeatureId);
  return features.find((feature) => feature.id === state.activeFeatureId) ?? features[0];
}

function shouldShowFeatureRail(): boolean {
  return state.browseAll || Boolean(state.filter.trim());
}

function setStatus(status: FeaturePanelStatus | string): void {
  state.status = normalizeStatus(status);
  if (statusElement) {
    statusElement.className = `nsp-rds-status ${statusClass(state.status)}`;
    statusElement.dataset.tone = state.status.tone === 'error' ? 'danger' : state.status.tone;
    clearElement(statusElement);
    if (state.status.iconKey) statusElement.append(createSvgIcon(document, state.status.iconKey, { size: 16 }));
    statusElement.append(document.createTextNode(state.status.text));
  }
}

function setBusy(busy: boolean): void {
  state.busy = busy;
  const workbench = shadow?.querySelector<HTMLElement>('.workbench');
  workbench?.setAttribute('aria-busy', String(busy));
  const busyElement = shadow?.querySelector<HTMLElement>('[data-nsp-workbench-busy]');
  if (busyElement) {
    busyElement.hidden = !busy;
    busyElement.setAttribute('aria-busy', String(busy));
  }
  for (const button of Array.from(shadow?.querySelectorAll<HTMLButtonElement>('[data-feature-id]') ?? [])) {
    const isButtonBusy = busy && button.dataset.featureId === state.pendingFeatureId;
    button.disabled = busy;
    button.setAttribute('aria-busy', String(isButtonBusy));
    button.classList.toggle('is-busy', isButtonBusy);
    for (const label of Array.from(button.querySelectorAll<HTMLElement>('[data-feature-busy-label]'))) {
      label.hidden = !isButtonBusy;
    }
  }
  statusElement?.setAttribute('aria-busy', String(busy));
}

function setExpanded(expanded: boolean): void {
  state.expanded = expanded;
  shadow?.querySelector<HTMLElement>('.workbench')?.classList.toggle('is-expanded', expanded);
}

function setDocked(docked: boolean): void {
  state.docked = docked;
  backdrop?.classList.toggle('is-docked', docked);
  const workbench = shadow?.querySelector<HTMLElement>('.workbench');
  if (workbench) {
    workbench.classList.toggle('is-docked', docked);
    workbench.setAttribute('aria-modal', String(!docked));
  }
}

function disposeShellControls(): void {
  // Dispose synchronously before replacing DOM; scope disposal can await other owners.
  backToTop?.dispose();
  backToTop = undefined;
  const scope = shellScope;
  shellScope = undefined;
  void scope?.dispose();
}

function destroyWorkbench(): void {
  beforeLeave = undefined;
  leavePending = undefined;
  disposeShellControls();
  panelRun += 1;
  storageRun += 1;
  const scope = panelScope;
  panelScope = undefined;
  void scope?.dispose();
  unsubscribeFeatureDeactivation?.();
  unsubscribeFeatureDeactivation = undefined;
  unsubscribeFeatureStorage?.();
  unsubscribeFeatureStorage = undefined;
  unsubscribeLocale?.();
  unsubscribeLocale = undefined;
  unsubscribeTheme?.();
  unsubscribeTheme = undefined;
  state.busy = false;
  state.docked = false;
  state.expanded = false;
  state.pendingFeatureId = undefined;
  if (keyboardListenersAttached) {
    document.removeEventListener('keydown', handleKeydown, true);
    keyboardListenersAttached = false;
  }
  overlayLease?.release();
  overlayLease = undefined;
  host = undefined;
  shadow = undefined;
  backdrop = undefined;
  panelContainer = undefined;
  statusElement = undefined;
}

function removeLegacyShadowPanels(): void {
  for (const candidate of Array.from(document.querySelectorAll<HTMLElement>(LEGACY_PANEL_SELECTOR))) {
    if (candidate.id === WORKBENCH_ID) continue;
    if (candidate.hasAttribute('data-nsp-overlay-owner')) continue;
    if (candidate.shadowRoot?.querySelector('.panel')) {
      candidate.remove();
    }
  }
}

async function openFeature(
  featureId: string,
  options: FeaturePanelOpenOptions = {},
): Promise<void> {
  if (state.busy) return;

  const feature = getLaunchableFeatures().find((candidate) => candidate.id === featureId);
  if (!feature) return;

  const runId = ++storageRun;
  state.busy = true;
  state.pendingFeatureId = feature.id;
  renderShell();
  setBusy(true);
  setStatus({
    text: translate('workbenchOpeningFeature', {
      params: { name: t(feature.nameKey, feature.id) },
    }),
    tone: 'neutral',
  });

  const result = await launchFeature(
    feature.id,
    state.context?.url ?? location.href,
    state.context?.frame ?? { isTopFrame: true },
    {
      activateIfDisabled: true,
      confirmActivation: (message) => window.confirm(message),
      panelInput: options.panelInput,
    },
  );
  if (result.ok) return;
  if (
    runId !== storageRun ||
    !host?.isConnected ||
    state.pendingFeatureId !== feature.id
  ) {
    return;
  }

  state.busy = false;
  state.pendingFeatureId = undefined;
  renderShell();
  setBusy(false);
  setStatus({
    text: result.error ?? 'Unable to open feature.',
    tone: 'error',
  });
}

function createRailButton(feature: RegisteredFeatureDefinition, mode: 'icon' | 'row'): HTMLButtonElement {
  const active = feature.id === state.activeFeatureId;
  const isButtonBusy = state.busy && feature.id === state.pendingFeatureId;
  const button = createElement('button', {
    className: mode === 'icon'
      ? active ? 'feature-icon is-active' : 'feature-icon'
      : active ? 'feature-row is-active' : 'feature-row',
    title: t(feature.nameKey, feature.id),
  });
  button.type = 'button';
  button.dataset.featureId = feature.id;
  button.disabled = state.busy;
  button.setAttribute('aria-busy', String(isButtonBusy));
  if (isButtonBusy) button.classList.add('is-busy');
  button.addEventListener('click', () => {
    void openFeature(feature.id);
  });

  if (mode === 'icon') {
    const busyDot = createElement('span', { className: 'feature-busy-dot' });
    busyDot.dataset.featureBusyLabel = '1';
    busyDot.hidden = !isButtonBusy;
    button.append(createIcon(feature), busyDot);
    return button;
  }

  const icon = createElement('span', { className: 'row-icon' });
  icon.append(createIcon(feature, 'glyph glyph-small'));

  const text = createElement('span', { className: 'row-text' });
  text.append(
    createElement('strong', { text: t(feature.nameKey, feature.id) }),
    createElement('small', { text: featureGroupLabel(feature.groupKey) }),
  );

  const busyLabel = createElement('span', {
    className: 'feature-busy-label',
    text: t('workbenchOpening', 'Opening'),
  });
  busyLabel.dataset.featureBusyLabel = '1';
  busyLabel.hidden = !isButtonBusy;

  button.append(icon, text, busyLabel, createElement('span', { className: `risk risk-${feature.riskLevel}`, text: featureRiskLabel(feature.riskLevel) }));
  return button;
}

function createFeatureRail(): HTMLElement {
  const rail = createElement('aside', { className: 'feature-rail' });
  rail.dataset.nspFeatureRail = '1';
  rail.setAttribute('aria-label', t('workbenchFeaturesAria', 'Features'));
  return rail;
}

function renderFeatureRail(rail: HTMLElement): void {
  clearElement(rail);
  const launchableFeatures = getLaunchableFeatures();
  const filteredFeatures = launchableFeatures.filter((feature) => matchesSearch(feature, state.filter));
  const recommendedFeatures = filteredFeatures.filter((feature) => feature.recommended);

  if (recommendedFeatures.length) {
    rail.append(createElement('div', {
      className: 'rail-section-title',
      text: t('workbenchRecommended', 'Recommended'),
    }));
    const iconGrid = createElement('div', { className: 'icon-grid' });
    for (const feature of recommendedFeatures) {
      iconGrid.append(createRailButton(feature, 'icon'));
    }
    rail.append(iconGrid);
  }

  rail.append(createElement('div', {
    className: 'rail-section-title',
    text: t('workbenchAllLaunchers', 'All launchers'),
  }));
  const featureList = createElement('div', { className: 'feature-list' });
  for (const feature of filteredFeatures) {
    featureList.append(createRailButton(feature, 'row'));
  }
  rail.append(featureList);
}

function refreshFeatureRail(): void {
  const grid = shadow?.querySelector<HTMLElement>('.workbench-grid');
  if (!grid) return;
  const showRail = shouldShowFeatureRail();
  const existingRail = grid.querySelector<HTMLElement>('[data-nsp-feature-rail]');
  grid.classList.toggle('workbench-grid-compact', !showRail);
  if (!showRail) {
    existingRail?.remove();
    return;
  }
  const rail = existingRail ?? createFeatureRail();
  if (!existingRail) grid.prepend(rail);
  renderFeatureRail(rail);
}

function renderShell(): void {
  if (!backdrop || !shadow) return;

  const preservedPanel = panelContainer;
  disposeShellControls();
  const currentShell = new LifecycleScope();
  shellScope = currentShell;
  const activeFeature = getActiveFeature();
  clearElement(backdrop);

  const workbench = createElement('section', { className: 'workbench' });
  workbench.classList.toggle('is-expanded', state.expanded);
  workbench.classList.toggle('is-docked', state.docked);
  workbench.setAttribute('aria-labelledby', 'nsp-command-center-title');
  workbench.setAttribute('aria-modal', String(!state.docked));
  workbench.setAttribute('aria-busy', String(state.busy));
  workbench.setAttribute('role', 'dialog');

  const header = createElement('header', { className: 'workbench-header' });
  const brand = createElement('div', { className: 'brand-block' });
  const heading = createElement('h1', { text: t('workbenchTitle', 'Command Center') });
  heading.id = 'nsp-command-center-title';
  brand.append(createElement('div', { className: 'eyebrow', text: 'RaccoDeck' }), heading);

  const searchInput = createElement('input');
  searchInput.type = 'search';
  searchInput.value = state.filter;
  searchInput.placeholder = t(
    'workbenchSearchPlaceholder',
    'features, fields, scripts, searches...',
  );
  searchInput.dataset.nspWorkbenchSearch = '1';
  currentShell.listen(searchInput, 'input', () => {
    if (currentShell.signal.aborted || !searchInput.isConnected) return;
    state.filter = searchInput.value;
    // Keep the connected search input and native editing focus while the rail
    // appears/disappears. Rebuilding the shell here loses in-flight keystrokes.
    refreshFeatureRail();
  });
  const searchField = createRedwoodField(document, {
    className: 'search-box',
    control: searchInput,
    label: t('workbenchSearchLabel', 'Search'),
  });
  const searchLabel = searchField.element;
  searchLabel.querySelector('.nsp-rds-field-label')?.classList.add('workbench-search-label');

  const pageContext = getNetSuiteUrlContext(state.context?.url ?? location.href, document);
  const contextBlock = createElement('div', { className: 'context-block' });
  contextBlock.append(
    createElement('span', { text: pageContext.accountId ?? pageContext.hostname }),
    createElement('span', { text: pageContext.environment }),
    createElement('span', { text: pageContext.uiMode }),
  );

  const closeButton = createRedwoodButton(document, {
    className: 'icon-button close-button',
    icon: 'close',
    iconOnly: true,
    label: t('workbenchClose', 'Close Command Center'),
    variant: 'ghost',
  });
  closeButton.dataset.nspWorkbenchClose = '1';
  closeButton.addEventListener('click', requestWorkbenchClose);
  const browseButton = createRedwoodButton(document, {
    className: 'browse-button',
    label: state.browseAll
      ? t('workbenchHideList', 'Hide list')
      : t('workbenchBrowseAll', 'Browse all'),
    variant: 'secondary',
  });
  browseButton.dataset.nspWorkbenchBrowseAll = '1';
  currentShell.listen(browseButton, 'click', () => {
    if (currentShell.signal.aborted || !browseButton.isConnected) return;
    state.browseAll = !state.browseAll;
    setRedwoodButtonLabel(browseButton, state.browseAll
      ? t('workbenchHideList', 'Hide list')
      : t('workbenchBrowseAll', 'Browse all'));
    refreshFeatureRail();
  });
  const dockLabel = state.docked
    ? t('workbenchUndock', 'Center modal')
    : t('workbenchDock', 'Dock to side');
  const dockButton = createRedwoodButton(document, {
    className: 'icon-button dock-button',
    icon: 'pin',
    iconOnly: true,
    label: dockLabel,
    title: dockLabel,
    variant: 'ghost',
  });
  dockButton.dataset.nspWorkbenchDock = '1';
  if (state.docked) dockButton.classList.add('is-docked-active');
  dockButton.addEventListener('click', () => {
    setDocked(!state.docked);
    renderShell();
  });
  header.append(brand, searchLabel, contextBlock, browseButton, dockButton, closeButton);

  const showRail = shouldShowFeatureRail();
  const grid = createElement('div', { className: showRail ? 'workbench-grid' : 'workbench-grid workbench-grid-compact' });
  let rail: HTMLElement | undefined;
  if (showRail) {
    rail = createFeatureRail();
    renderFeatureRail(rail);
  }

  const main = createElement('main', { className: 'workbench-main' });
  let featureHeading: HTMLHeadingElement | undefined;
  if (activeFeature) {
    const featureHeader = createElement('div', { className: 'feature-header' });
    const titleBlock = createElement('div', { className: 'feature-title' });
    const titleIcon = createElement('span', { className: 'title-icon' });
    titleIcon.append(createIcon(activeFeature));
    const titleCopy = createElement('div');
    featureHeading = createElement('h2', { text: t(activeFeature.nameKey, activeFeature.id) });
    featureHeading.tabIndex = -1;
    titleCopy.append(
      featureHeading,
      createElement('p', { text: t(activeFeature.descriptionKey, '') }),
    );
    titleBlock.append(titleIcon, titleCopy);

    const meta = createElement('div', { className: 'feature-meta' });
    meta.append(
      createElement('span', { text: featureGroupLabel(activeFeature.groupKey) }),
      createElement('span', { text: featureRiskLabel(activeFeature.riskLevel) }),
    );
    const busy = createElement('span', { text: t('workbenchLoading', 'Loading') });
    busy.dataset.nspWorkbenchBusy = '1';
    busy.hidden = !state.busy;
    busy.setAttribute('aria-busy', String(state.busy));
    meta.append(busy);

    featureHeader.append(titleBlock, meta);
    panelContainer = preservedPanel ?? createElement('div', { className: 'feature-stage' });
    main.append(featureHeader, panelContainer);
  } else {
    main.append(createElement('p', {
      className: 'muted',
      text: t('workbenchNoLaunchers', 'No launchable features are registered.'),
    }));
  }

  if (rail) grid.append(rail);
  grid.append(main);
  const statusTone: RedwoodStatusTone = state.status.tone === 'error' ? 'danger' : state.status.tone ?? 'neutral';
  const statusRegion = createRedwoodStatus(document, state.status.text, statusTone, statusClass(state.status), 'footer');
  statusElement = statusRegion.element;
  if (state.status.iconKey) statusElement.prepend(createSvgIcon(document, state.status.iconKey, { size: 16 }));
  workbench.append(header, grid, statusElement);
  backdrop.classList.toggle('is-docked', state.docked);
  backdrop.append(workbench);
  if (panelContainer && featureHeading) {
    backToTop = installWorkbenchBackToTop({
      container: main,
      stage: panelContainer,
      focusTarget: featureHeading,
      scope: shellScope,
      label: t('workbenchBackToTop', 'Back to top'),
    });
  }
}

function refreshWorkbenchLocale(): void {
  if (!shadow) return;

  const heading = shadow.querySelector<HTMLElement>('#nsp-command-center-title');
  if (heading) heading.textContent = t('workbenchTitle', 'Command Center');

  const searchLabel = shadow.querySelector<HTMLElement>('.workbench-search-label');
  if (searchLabel) searchLabel.textContent = t('workbenchSearchLabel', 'Search');
  const searchInput = shadow.querySelector<HTMLInputElement>('[data-nsp-workbench-search]');
  if (searchInput) {
    searchInput.placeholder = t(
      'workbenchSearchPlaceholder',
      'features, fields, scripts, searches...',
    );
  }

  const browseButton = shadow.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]');
  if (browseButton) {
    setRedwoodButtonLabel(browseButton, state.browseAll
      ? t('workbenchHideList', 'Hide list')
      : t('workbenchBrowseAll', 'Browse all'));
  }
  const closeButton = shadow.querySelector<HTMLButtonElement>('[data-nsp-workbench-close], .close-button, .icon-button');
  closeButton?.setAttribute('aria-label', t('workbenchClose', 'Close Command Center'));
  const dockButton = shadow.querySelector<HTMLButtonElement>('[data-nsp-workbench-dock]');
  if (dockButton) {
    const dockLabel = state.docked ? t('workbenchUndock', 'Center modal') : t('workbenchDock', 'Dock to side');
    dockButton.setAttribute('aria-label', dockLabel);
    dockButton.title = dockLabel;
  }
  backToTop?.setLabel(t('workbenchBackToTop', 'Back to top'));

  const rail = shadow.querySelector<HTMLElement>('[data-nsp-feature-rail]');
  if (rail) {
    rail.setAttribute('aria-label', t('workbenchFeaturesAria', 'Features'));
    renderFeatureRail(rail);
  }

  const activeFeature = getActiveFeature();
  const featureTitle = shadow.querySelector<HTMLElement>('.feature-title h2');
  const featureDescription = shadow.querySelector<HTMLElement>('.feature-title p');
  if (activeFeature && featureTitle) {
    featureTitle.textContent = t(activeFeature.nameKey, activeFeature.id);
  }
  if (activeFeature && featureDescription) {
    featureDescription.textContent = t(activeFeature.descriptionKey, '');
  }
  const busy = shadow.querySelector<HTMLElement>('[data-nsp-workbench-busy]');
  if (busy) busy.textContent = t('workbenchLoading', 'Loading');
}

async function renderActivePanel(): Promise<void> {
  const feature = getActiveFeature();
  const container = panelContainer;
  if (!feature || !container) return;

  const runId = ++panelRun;
  beforeLeave = undefined;
  leavePending = undefined;
  setExpanded(false);
  const previousScope = panelScope;
  panelScope = undefined;
  await previousScope?.dispose();
  if (runId !== panelRun || !container.isConnected) return;

  const currentScope = new LifecycleScope();
  panelScope = currentScope;
  clearElement(container);
  setBusy(true);
  setStatus({
    text: translate('workbenchLoadingFeature', {
      params: { name: t(feature.nameKey, feature.id) },
    }),
    tone: 'neutral',
  });

  let panelSetStatus = false;
  let panelBusy = false;
  let mounting = true;
  const isCurrentPanel = (): boolean =>
    runId === panelRun &&
    panelScope === currentScope &&
    !currentScope.signal.aborted &&
    Boolean(host?.isConnected) &&
    container.isConnected;
  const helpers: FeaturePanelHelpers = {
    close() {
      if (isCurrentPanel()) requestWorkbenchClose();
    },
    async openFeature(featureId, options) {
      if (!isCurrentPanel()) return;
      await openFeature(featureId, options);
    },
    setBusy(busy) {
      if (!isCurrentPanel()) return;
      panelBusy = busy;
      setBusy(mounting || panelBusy);
    },
    setExpanded(expanded) {
      if (isCurrentPanel()) setExpanded(expanded);
    },
    setBeforeLeave(guard) {
      if (isCurrentPanel()) beforeLeave = guard;
    },
    setStatus(status) {
      if (!isCurrentPanel()) return;
      panelSetStatus = true;
      setStatus(status);
    },
  };

  try {
    const entry = await loadFeatureEntry(feature);
    if (runId !== panelRun || currentScope.signal.aborted) return;

    if (!entry.renderPanel) {
      container.textContent = 'This feature has not been migrated to the Command Center yet.';
      setStatus({ text: 'No Command Center panel available.', tone: 'warning' });
      return;
    }

    await entry.renderPanel(
      container,
      { ...makeContext(feature, state.context), scope: currentScope },
      helpers,
    );
    if (runId === panelRun && !currentScope.signal.aborted && !panelSetStatus) {
      setStatus({
        text: translate('workbenchFeatureReady', {
          params: { name: t(feature.nameKey, feature.id) },
        }),
        tone: 'success',
      });
    }
  } catch (error) {
    if (runId !== panelRun || currentScope.signal.aborted) return;
    panelBusy = false;
    clearElement(container);
    const message = error instanceof Error ? error.message : 'Unable to open feature.';
    setStatus({ text: message, tone: 'error' });
  } finally {
    mounting = false;
    if (runId === panelRun) {
      state.pendingFeatureId = undefined;
      // A mounted panel may already own asynchronous work (for example an
      // initial read). Finishing the shell mount must not clear that activity.
      setBusy(panelBusy);
    }
  }
}

function getFocusableElements(): HTMLElement[] {
  const root = shadow;
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
  ).filter((element) => !element.hasAttribute('disabled') && element.tabIndex !== -1
    && !element.closest('[inert]') && isComputedVisible(element));
}

function handleKeydown(event: KeyboardEvent): void {
  if (!host?.isConnected) return;

  if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.composedPath().some((item) => {
    return item instanceof HTMLElement && item.dataset.featureId;
  })) {
    const featureButtons = Array.from(shadow?.querySelectorAll<HTMLButtonElement>('[data-feature-id]') ?? []);
    const activeElement = shadow?.activeElement;
    const index = featureButtons.findIndex((button) => button === activeElement);
    const offset = event.key === 'ArrowDown' ? 1 : -1;
    const next = featureButtons[(index + offset + featureButtons.length) % featureButtons.length];
    if (next) {
      event.preventDefault();
      next.focus();
    }
    return;
  }

  if (event.key !== 'Tab') return;

  const activeElement = shadow?.activeElement;
  if (state.docked && !activeElement) return;

  const focusable = getFocusableElements();
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function getStyleText(): string {
  return `${redwoodPrimitiveCss}
    :host {
      all: initial;
      color-scheme: inherit;
      display: block;
      height: 100vh;
      inset: 0;
      pointer-events: none;
      position: fixed;
      width: 100vw;
    }
    .backdrop {
      /* Reserve the native menu band without changing the shared overlay layer. */
      --nsp-workbench-edge-gap: 16px;
      --nsp-workbench-top: max(112px, calc((100vh - 920px) / 2));
      background: rgba(15, 23, 42, 0.42);
      box-sizing: border-box;
      display: grid;
      grid-template-rows: minmax(0, 1fr);
      inset: 0;
      padding: var(--nsp-workbench-top) var(--nsp-workbench-edge-gap) var(--nsp-workbench-edge-gap);
      place-items: start center;
      pointer-events: auto;
      position: absolute;
    }
    @supports (height: 100dvh) {
      :host { height: 100dvh; }
      .backdrop { --nsp-workbench-top: max(112px, calc((100dvh - 920px) / 2)); }
    }
    .backdrop:has(.workbench.is-suiteql-expanded), .backdrop:has(.workbench.is-expanded) {
      --nsp-workbench-edge-gap: 8px;
      --nsp-workbench-top: 112px;
    }
    .workbench {
      --nsp-bg: var(--nsp-rds-surface-page);
      --nsp-panel: var(--nsp-rds-surface-base);
      --nsp-soft: var(--nsp-rds-surface-subtle);
      --nsp-ink: var(--nsp-rds-text-primary);
      --nsp-muted: var(--nsp-rds-text-secondary);
      --nsp-line: var(--nsp-rds-border-divider);
      --nsp-line-strong: var(--nsp-rds-border-enabled);
      --nsp-blue: var(--nsp-rds-text-link);
      --nsp-blue-dark: var(--nsp-rds-text-link);
      --nsp-teal: var(--nsp-rds-text-info);
      --nsp-redwood-band: linear-gradient(110deg, #244b5a 0 10%, #d9bd62 10% 16%, #315f6f 16% 28%, #b7d6dd 28% 36%, #244b5a 36% 50%, #d9bd62 50% 55%, #315f6f 55% 72%, #b7d6dd 72% 82%, #244b5a 82% 100%);
      background: var(--nsp-panel);
      border: 1px solid var(--nsp-line-strong);
      border-radius: 6px;
      box-shadow: 0 24px 70px rgba(15, 23, 42, 0.32);
      box-sizing: border-box;
      color: var(--nsp-ink);
      display: grid;
      font: var(--nsp-rds-type-body);
      grid-template-rows: auto minmax(0, 1fr) auto;
      height: min(920px, 100%);
      max-height: 100%;
      min-height: 0;
      overflow: hidden;
      padding-top: 6px;
      position: relative;
      width: min(1480px, calc(100vw - 32px));
    }
    .workbench.is-suiteql-expanded, .workbench.is-expanded {
      height: 100%;
      width: 100%;
    }
    .workbench::before {
      background: var(--nsp-redwood-band);
      content: "";
      height: 6px;
      left: 0;
      position: absolute;
      right: 0;
      top: 0;
    }
    .workbench-header {
      align-items: center;
      border-bottom: 1px solid var(--nsp-line);
      display: grid;
      gap: 12px;
      grid-template-columns: minmax(180px, auto) minmax(220px, 1fr) auto auto auto auto;
      padding: 12px;
    }
    .backdrop.is-docked {
      background: transparent !important;
      display: flex !important;
      justify-content: flex-end !important;
      padding: 52px 12px 12px 0 !important;
      place-items: stretch end !important;
      pointer-events: none !important;
    }
    .workbench.is-docked {
      border-radius: 8px 0 0 8px;
      border-right: none;
      box-shadow: -8px 0 36px rgba(15, 23, 42, 0.28);
      height: 100%;
      max-height: 100%;
      min-height: 0;
      pointer-events: auto;
      width: min(620px, 94vw);
    }
    .workbench.is-docked .workbench-header {
      gap: 8px;
      grid-template-columns: minmax(120px, auto) minmax(140px, 1fr) auto auto auto;
      padding: 8px 10px;
    }
    .workbench.is-docked .context-block,
    .workbench.is-docked .brand-block .eyebrow {
      display: none;
    }
    .workbench.is-docked .brand-block h1 {
      font-size: 15px;
    }
    .dock-button.is-docked-active {
      background: var(--nsp-rds-surface-selected);
      border-color: var(--nsp-rds-border-selected);
      color: var(--nsp-rds-text-info);
    }
    .eyebrow { color: var(--nsp-muted); font-size: 11px; text-transform: uppercase; }
    h1, h2, p { margin: 0; }
    h1 { font-size: 18px; line-height: 1.1; }
    h2 { font-size: 16px; line-height: 1.2; }
    .search-box { display: grid; gap: 3px; }
    .search-box span { color: var(--nsp-muted); font-size: 11px; }
    input, textarea, select, button { font: inherit; }
    input, textarea, select {
      background: var(--nsp-rds-field-surface);
      color: var(--nsp-rds-text-primary);
      border: 1px solid var(--nsp-line-strong);
      border-radius: 3px;
      box-sizing: border-box;
      padding: 7px 9px;
      width: 100%;
    }
    textarea { min-height: 110px; }
    button {
      border: 1px solid var(--nsp-line-strong);
      border-radius: 4px;
      background: var(--nsp-soft);
      color: var(--nsp-ink);
      cursor: pointer;
    }
    button:disabled { cursor: not-allowed; opacity: 0.55; }
    .context-block { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
    .context-block span, .feature-meta span, .risk {
      background: var(--nsp-rds-surface-subtle);
      border: 1px solid var(--nsp-line);
      border-radius: 999px;
      color: var(--nsp-rds-text-primary);
      font-size: 11px;
      padding: 2px 7px;
      white-space: nowrap;
    }
    .icon-button {
      align-items: center;
      display: inline-flex;
      height: 32px;
      justify-content: center;
      padding: 0;
      width: 32px;
    }
    .browse-button {
      min-height: 32px;
      padding: 0 10px;
      white-space: nowrap;
    }
    .workbench-grid {
      display: grid;
      grid-template-columns: 320px 1fr;
      min-height: 0;
    }
    .workbench-grid-compact {
      grid-template-columns: 1fr;
    }
    .feature-rail {
      border-right: 1px solid var(--nsp-line);
      display: grid;
      grid-template-rows: auto auto auto 1fr;
      min-height: 0;
      padding: 10px;
    }
    .rail-section-title {
      color: var(--nsp-muted);
      font-size: 11px;
      margin: 8px 0 6px;
      text-transform: uppercase;
    }
    .icon-grid { display: grid; gap: 6px; grid-template-columns: repeat(7, 32px); }
    .feature-icon {
      align-items: center;
      display: inline-flex;
      height: 32px;
      justify-content: center;
      padding: 0;
      width: 32px;
    }
    .glyph {
      align-items: center;
      color: var(--nsp-blue);
      display: inline-flex;
      font-size: 10px;
      font-weight: 700;
      justify-content: center;
      letter-spacing: 0;
    }
    .glyph-small { font-size: 9px; }
    .feature-list { display: grid; align-content: start; gap: 6px; min-height: 0; overflow: auto; padding-right: 2px; }
    .feature-row {
      align-items: center;
      display: grid;
      gap: 8px;
      grid-template-columns: 26px minmax(0, 1fr) auto auto;
      min-height: 42px;
      padding: 6px;
      text-align: left;
    }
    .feature-icon.is-active, .feature-row.is-active {
      background: var(--nsp-rds-surface-selected);
      border-color: var(--nsp-rds-border-selected);
    }
    .feature-icon.is-busy, .feature-row.is-busy {
      box-shadow: inset 3px 0 0 var(--nsp-teal);
      cursor: wait;
    }
    .feature-busy-dot {
      animation: nsp-workbench-pulse .9s ease-in-out infinite;
      background: var(--nsp-teal);
      border-radius: 999px;
      height: 6px;
      position: absolute;
      right: 4px;
      top: 4px;
      width: 6px;
    }
    .feature-icon {
      position: relative;
    }
    .feature-busy-label {
      background: var(--nsp-rds-surface-selected);
      border: 1px solid var(--nsp-rds-border-selected);
      border-radius: 999px;
      color: var(--nsp-blue-dark);
      font-size: 11px;
      padding: 2px 7px;
      white-space: nowrap;
    }
    .row-icon, .title-icon {
      align-items: center;
      color: var(--nsp-blue);
      display: inline-flex;
      justify-content: center;
    }
    .row-text { display: grid; min-width: 0; }
    .row-text strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .row-text small { color: var(--nsp-muted); }
    .risk-export { background: var(--nsp-rds-surface-warning); border-color: var(--nsp-rds-border-warning); color: var(--nsp-rds-text-warning); }
    .workbench-main {
      display: grid;
      grid-template-rows: auto 1fr;
      min-height: 0;
      padding: 12px;
      position: relative;
    }
    .nsp-workbench-back-top {
      position: absolute;
      width: 44px;
      height: 44px;
      padding: 0;
      background: var(--nsp-rds-surface-base);
      border: 1px solid var(--nsp-rds-border-enabled);
      border-radius: var(--nsp-rds-radius-md);
      box-shadow: var(--nsp-rds-shadow-sm);
    }
    .nsp-workbench-back-top:hover:not(:disabled) { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-hover), var(--nsp-rds-shadow-sm); }
    .nsp-workbench-back-top:active:not(:disabled) { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-active), var(--nsp-rds-shadow-sm); }
    .nsp-workbench-back-top[hidden] { display: none; }
    .nsp-workbench-back-top > svg { transform: rotate(180deg); }
    .nsp-workbench-back-top:focus, .feature-title h2:focus { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
    .feature-header {
      align-items: start;
      border-bottom: 1px solid var(--nsp-line);
      display: flex;
      gap: 12px;
      justify-content: space-between;
      padding-bottom: 10px;
    }
    .feature-title { display: flex; gap: 8px; min-width: 0; }
    .feature-title p { color: var(--nsp-muted); }
    .feature-meta { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
    .feature-stage {
      min-height: 0;
      overflow: auto;
      padding-top: 10px;
      scroll-behavior: auto;
    }
    .feature-stage > * { box-sizing: border-box; }
    .feature-stage .toolbar, .feature-stage .row-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .feature-stage table { border-collapse: collapse; width: 100%; }
    .feature-stage th, .feature-stage td {
      border-bottom: 1px solid var(--nsp-line);
      padding: 5px 6px;
      text-align: left;
      vertical-align: top;
    }
    .feature-stage code {
      background: var(--nsp-rds-surface-subtle);
      border: 1px solid var(--nsp-rds-border-enabled);
      border-radius: 3px;
      padding: 1px 4px;
    }
    .muted, .feature-stage .muted { color: var(--nsp-muted); }
    .status {
      border-top: 1px solid var(--nsp-line);
      color: var(--nsp-muted);
      min-height: 18px;
      padding: 8px 12px;
    }
    .status-success { color: var(--nsp-rds-text-success); }
    .status-warning { color: var(--nsp-rds-text-warning); }
    .status-error { color: var(--nsp-rds-text-danger); }
    @keyframes nsp-workbench-pulse {
      0%, 100% { opacity: .35; transform: scale(.8); }
      50% { opacity: 1; transform: scale(1); }
    }
    @media (max-width: 760px) {
      .backdrop { --nsp-workbench-edge-gap: 10px; }
      .workbench { width: calc(100vw - 20px); }
      .workbench-header { grid-template-columns: 1fr auto auto; }
      .search-box, .context-block { grid-column: 1 / -1; }
      .workbench-grid { grid-template-columns: minmax(0, 1fr); min-width: 0; }
      .workbench-main { grid-template-columns: minmax(0, 1fr); min-width: 0; }
      .feature-header { flex-wrap: wrap; }
      .feature-title { flex: 1 1 16rem; }
      .feature-meta { min-width: 0; max-width: 100%; justify-content: flex-start; }
      .feature-meta > * { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
      .feature-rail { border-right: 0; border-bottom: 1px solid var(--nsp-line); display: flex; flex-direction: column; max-height: 260px; }
      .rail-section-title { flex-shrink: 0; }
      .icon-grid { max-height: 108px; min-height: 32px; overflow: auto; }
      .feature-list { flex: 1 1 64px; min-height: 64px; }
    }
    @media (max-height: 480px) {
      /* Keep all controls reachable when the shell itself exceeds the available height. */
      .workbench { grid-template-rows: auto minmax(160px, 1fr) auto; overflow: auto; }
    }
  `;
}

async function reconcileWorkbenchFromStorage(
  changes: { settingsChanged: boolean; togglesChanged: boolean },
): Promise<void> {
  const feature = getActiveFeature();
  if (!feature || !host?.isConnected || state.pendingFeatureId) return;

  const launchGeneration = state.launchGeneration;
  const launchIntent = getLatestFeatureLaunchIntent();
  if (
    launchGeneration !== undefined &&
    launchIntent.pending &&
    launchIntent.generation !== launchGeneration
  ) {
    return;
  }

  const runId = ++storageRun;
  try {
    await resolveFeatureLaunch({
      activateIfDisabled: false,
      featureId: feature.id,
      frame: state.context?.frame ?? { isTopFrame: true },
      panelInput: state.context?.panelInput,
      root: document,
      url: state.context?.url ?? location.href,
    });
  } catch {
    if (
      runId === storageRun &&
      host?.isConnected &&
      getActiveFeature()?.id === feature.id
    ) {
      destroyWorkbench();
    }
    return;
  }

  if (
    runId !== storageRun ||
    !host?.isConnected ||
    state.pendingFeatureId ||
    getActiveFeature()?.id !== feature.id ||
    (
      launchGeneration !== undefined &&
      getLatestFeatureLaunchIntent().pending &&
      getLatestFeatureLaunchIntent().generation !== launchGeneration
    )
  ) {
    return;
  }
  if (!changes.settingsChanged) return;

  const result = await launchFeature(
    feature.id,
    state.context?.url ?? location.href,
    state.context?.frame ?? { isTopFrame: true },
    { panelInput: state.context?.panelInput },
  );
  if (result.ok) return;
  const latestIntent = getLatestFeatureLaunchIntent();
  if (
    runId !== storageRun ||
    !host?.isConnected ||
    getActiveFeature()?.id !== feature.id ||
    (
      launchGeneration !== undefined &&
      latestIntent.pending &&
      latestIntent.generation !== launchGeneration
    )
  ) {
    return;
  }
  destroyWorkbench();
}

function installFeatureDeactivationSubscription(): void {
  if (unsubscribeFeatureDeactivation) return;
  unsubscribeFeatureDeactivation = subscribeToFeatureDeactivation(({ featureId }) => {
    if (getActiveFeature()?.id === featureId) destroyWorkbench();
  });
}

function isToggleClosureEnabled(
  feature: RegisteredFeatureDefinition,
  toggles: FeatureToggles,
): boolean {
  const visited = new Set<string>();
  const visit = (featureId: string): boolean => {
    if (visited.has(featureId)) return true;
    visited.add(featureId);
    if (toggles[featureId] !== true) return false;
    const dependency = contentFeatureRegistry.find(
      (candidate) => candidate.id === featureId,
    );
    return (
      dependency?.requiredFeatureIds?.every((dependencyId) =>
        visit(dependencyId),
      ) ?? true
    );
  };
  return visit(feature.id);
}

function installFeatureStorageSubscription(): void {
  if (unsubscribeFeatureStorage) return;
  unsubscribeFeatureStorage = subscribeToFeatureStorage((changes) => {
    const feature = getActiveFeature();
    if (
      changes.togglesChanged &&
      feature &&
      !isToggleClosureEnabled(feature, changes.nextToggles ?? {})
    ) {
      destroyWorkbench();
      return;
    }
    void reconcileWorkbenchFromStorage(changes);
  });
}

function installLocaleSubscription(): void {
  if (unsubscribeLocale) return;
  unsubscribeLocale = subscribeToLocale(refreshWorkbenchLocale);
}

function createHost(): void {
  unsubscribeTheme?.();
  overlayLease?.release();
  overlayLease = claimOverlay({
    document,
    owner: 'command-center',
    slot: 'workbench',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
    onRequestClose: requestWorkbenchClose,
  });
  host = overlayLease.host;
  host.id = WORKBENCH_ID;
  unsubscribeTheme = bindShadowTheme(host);
  shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = getStyleText();

  backdrop = createElement('div', { className: 'backdrop' });
  if (state.docked) backdrop.classList.add('is-docked');
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop && !state.docked) requestWorkbenchClose();
  });

  shadow.append(style, backdrop);
}

export function presentWorkbench(options: WorkbenchOpenOptions = {}): void {
  if (host?.isConnected && beforeLeave) {
    const run = panelRun;
    void allowPanelLeave('replace').then(allowed => {
      if (allowed && run === panelRun) presentAcceptedWorkbench(options);
      else if (run === panelRun) { state.pendingFeatureId = undefined; setBusy(false); }
    });
    return;
  }
  presentAcceptedWorkbench(options);
}

function presentAcceptedWorkbench(options: WorkbenchOpenOptions): void {
  removeLegacyShadowPanels();
  storageRun += 1;

  const launchableFeatures = getLaunchableFeatures(options.initialFeatureId);
  const requestedFeature = options.initialFeatureId && launchableFeatures.some((feature) => feature.id === options.initialFeatureId)
    ? options.initialFeatureId
    : state.activeFeatureId;

  state = {
    ...state,
    activeFeatureId: requestedFeature && launchableFeatures.some((feature) => feature.id === requestedFeature)
      ? requestedFeature
      : 'command-palette',
    browseAll: false,
    busy: false,
    docked: options.docked ?? state.docked,
    expanded: false,
    context: options.context,
    filter: '',
    launchGeneration: options.launchGeneration,
    pendingFeatureId: undefined,
    status: { text: t('workbenchReady', 'Ready.'), tone: 'neutral' },
  };

  if (!host?.isConnected) {
    createHost();
    installFeatureDeactivationSubscription();
    installFeatureStorageSubscription();
    installLocaleSubscription();
    if (!keyboardListenersAttached) {
      document.addEventListener('keydown', handleKeydown, true);
      keyboardListenersAttached = true;
    }
  }

  renderShell();
  void renderActivePanel();
  window.setTimeout(() => {
    shadow?.querySelector<HTMLInputElement>('[data-nsp-workbench-search]')?.focus();
  }, 0);
}
/**
 * Compatibility entry point for legacy module actions. The actual presenter is
 * reachable only after the central launch policy has resolved the feature.
 */
export function openWorkbench(options: WorkbenchOpenOptions = {}): void {
  const featureId = options.initialFeatureId ?? 'command-palette';
  void launchFeature(
    featureId,
    options.context?.url ?? location.href,
    options.context?.frame ?? { isTopFrame: true },
    { panelInput: options.context?.panelInput },
  ).then((result) => {
    if (!result.ok) console.error(`[workbench] ${result.error ?? `Unable to open ${featureId}.`}`);
  });
}
