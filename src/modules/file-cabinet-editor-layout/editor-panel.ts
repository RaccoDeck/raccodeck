import {
  SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT,
  parseSuiteScriptDependencies,
  parseSuiteScriptEntryPoints,
  type ModuleInfo,
} from '../suitescript-module-navigator/module.entry';
import { buildNetSuiteSearchUrls, resolveFileWithSuiteQL } from './module-resolution';

export type EditorLayoutMode = 'native' | 'page' | 'tall';

export interface EditorPanelState {
  dependenciesExpanded: boolean;
  layout: EditorLayoutMode;
}

export interface EditorPanelCallbacks {
  onDependenciesExpandedChange: (expanded: boolean) => void;
  onLayoutChange: (layout: EditorLayoutMode) => void;
}

interface SourceAnalysis {
  apiVersion: string | null;
  entryPoints: string[];
  externalModules: ModuleInfo[];
  lineCount: number;
  modules: ModuleInfo[];
  nativeModules: ModuleInfo[];
  scriptType: string | null;
}

type StatusTone = 'error' | 'neutral' | 'success';

const PANEL_ID = 'nsp-file-cabinet-editor-panel';
const TOOLBAR_ID = 'nsp-file-cabinet-editor-layout-toolbar';
const DEPENDENCIES_ID = 'nsp-file-cabinet-editor-dependencies';
const LAYOUTS: ReadonlyArray<{ label: string; value: EditorLayoutMode }> = [
  { label: 'Native', value: 'native' },
  { label: 'Page', value: 'page' },
  { label: 'Tall', value: 'tall' },
];

function createFileCabinetEditorButton(
  ownerDocument: Document,
  label: string,
  className = '',
): HTMLButtonElement {
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.className = ['nsp-file-cabinet-editor-button', className].filter(Boolean).join(' ');
  button.textContent = label;
  return button;
}

function analyzeSource(source: string): SourceAnalysis {
  const modules = parseSuiteScriptDependencies(source);
  return {
    apiVersion: source.match(/@NApiVersion\s+([^\s*]+)/i)?.[1] ?? null,
    entryPoints: parseSuiteScriptEntryPoints(source),
    externalModules: modules.filter((module) => module.isExternalSuiteScript),
    lineCount: source ? source.split(/\r\n?|\n/).length : 0,
    modules,
    nativeModules: modules.filter((module) => !module.isExternalSuiteScript),
    scriptType: source.match(/@NScriptType\s+([^\s*]+)/i)?.[1] ?? null,
  };
}

function metadataText(analysis: SourceAnalysis): string {
  if (analysis.lineCount === 0) return 'No source detected';
  return [
    analysis.apiVersion ? 'SuiteScript ' + analysis.apiVersion : 'SuiteScript source',
    analysis.scriptType ?? 'type not declared',
    analysis.lineCount + (analysis.lineCount === 1 ? ' line' : ' lines'),
  ].join(' · ');
}

function dependencySummary(analysis: SourceAnalysis): string {
  const dependencies = analysis.modules.length === 1 ? '1 dependency' : analysis.modules.length + ' dependencies';
  const localModules = analysis.externalModules.length === 1
    ? '1 local module'
    : analysis.externalModules.length + ' local modules';
  const entryPoints = analysis.entryPoints.length
    ? analysis.entryPoints.join(', ')
    : 'no entry point detected';
  return [dependencies, localModules, entryPoints].join(' · ');
}

function setStatus(region: HTMLElement, message: string, tone: StatusTone = 'neutral'): void {
  region.textContent = message;
  region.dataset.tone = tone;
}

async function copyFileCabinetEditorText(
  ownerDocument: Document,
  text: string,
  label: string,
  statusRegion: HTMLElement,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  const ownerWindow = ownerDocument.defaultView ?? window;
  try {
    if (!ownerWindow.navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await ownerWindow.navigator.clipboard.writeText(text);
    if (!signal?.aborted) setStatus(statusRegion, label + ' copied.', 'success');
  } catch {
    if (signal?.aborted) return;
    ownerWindow.prompt('Copy ' + label.toLowerCase() + ':', text);
    setStatus(statusRegion, 'Clipboard access was unavailable.', 'error');
  }
}

function editFileUrl(ownerWindow: Window, fileId: string): string {
  const url = new URL('/app/common/record/edittextmediaitem.nl', ownerWindow.location.origin);
  url.searchParams.set('id', fileId);
  url.searchParams.set('e', 'T');
  url.searchParams.set('l', 'T');
  url.searchParams.set('target', 'filesize');
  url.searchParams.set('syntaxHighlighting', 'T');
  return url.toString();
}

function openPreparedTab(ownerWindow: Window, url: string): Window | null {
  const opened = ownerWindow.open(url, '_blank');
  if (!opened) return null;
  try { opened.opener = null; } catch { /* The browser still owns the tab. */ }
  return opened;
}

function navigatePreparedTab(opened: Window, url: string): boolean {
  if (opened.closed) return false;
  try {
    opened.location.replace(url);
    return true;
  } catch {
    return false;
  }
}

function appendNativeModules(
  list: HTMLElement,
  modules: ModuleInfo[],
  statusRegion: HTMLElement,
  signal?: AbortSignal,
): void {
  if (modules.length === 0) return;
  const ownerDocument = list.ownerDocument;
  const row = ownerDocument.createElement('div');
  row.className = 'nsp-file-cabinet-editor-api-row';

  const paths = ownerDocument.createElement('div');
  paths.className = 'nsp-file-cabinet-editor-api-list';
  for (const module of modules) {
    const chip = ownerDocument.createElement('code');
    chip.className = 'nsp-file-cabinet-editor-api-chip';
    chip.textContent = module.path;
    paths.append(chip);
  }

  const copy = createFileCabinetEditorButton(
    ownerDocument,
    'Copy APIs',
    'nsp-file-cabinet-editor-utility-action',
  );
  copy.addEventListener('click', () => {
    void copyFileCabinetEditorText(
      ownerDocument,
      modules.map((module) => module.path).join('\n'),
      'API list',
      statusRegion,
      signal,
    );
  });
  row.append(paths, copy);
  list.append(row);
}

function appendExternalModule(
  list: HTMLElement,
  module: ModuleInfo,
  statusRegion: HTMLElement,
  signal?: AbortSignal,
): void {
  const ownerDocument = list.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const row = ownerDocument.createElement('div');
  row.className = 'nsp-file-cabinet-editor-dependency-row';

  const info = ownerDocument.createElement('div');
  info.className = 'nsp-file-cabinet-editor-dependency-info';
  const path = ownerDocument.createElement('code');
  path.className = 'nsp-file-cabinet-editor-dependency-path';
  path.textContent = module.path;
  const type = ownerDocument.createElement('span');
  type.className = 'nsp-file-cabinet-editor-dependency-type';
  type.textContent = module.type;
  info.append(path, type);

  const actions = ownerDocument.createElement('div');
  actions.className = 'nsp-file-cabinet-editor-dependency-actions';

  const open = createFileCabinetEditorButton(ownerDocument, 'Open');
  open.title = 'Resolve this File Cabinet module and open it in a new tab';
  open.addEventListener('click', async () => {
    if (signal?.aborted) return;
    const fallbackUrl = buildNetSuiteSearchUrls(module, ownerWindow.location.origin)[0];
    const preparedTab = openPreparedTab(ownerWindow, 'about:blank');
    if (!preparedTab) {
      setStatus(statusRegion, 'Pop-up blocked; allow pop-ups and try again.', 'error');
      return;
    }
    open.disabled = true;
    open.textContent = 'Finding…';
    setStatus(statusRegion, 'Finding ' + module.fileName + '…');
    try {
      const resolved = await resolveFileWithSuiteQL(module, signal, ownerWindow.location.href);
      if (signal?.aborted) {
        preparedTab.close();
        return;
      }
      if (resolved) {
        if (navigatePreparedTab(preparedTab, editFileUrl(ownerWindow, resolved.id))) {
          setStatus(statusRegion, 'Opened ' + resolved.name + '.', 'success');
        } else {
          setStatus(statusRegion, 'The prepared tab closed before navigation.', 'error');
        }
      } else {
        navigatePreparedTab(preparedTab, fallbackUrl);
        setStatus(statusRegion, 'No unique file match; opened NetSuite search.');
      }
    } catch {
      if (signal?.aborted) {
        preparedTab.close();
        return;
      }
      navigatePreparedTab(preparedTab, fallbackUrl);
      setStatus(statusRegion, 'SuiteQL unavailable; opened NetSuite search.', 'error');
    } finally {
      if (open.isConnected) {
        open.disabled = false;
        open.textContent = 'Open';
      }
    }
  });

  const copy = createFileCabinetEditorButton(ownerDocument, 'Copy path');
  copy.addEventListener('click', () => {
    void copyFileCabinetEditorText(ownerDocument, module.path, 'Module path', statusRegion, signal);
  });

  const search = createFileCabinetEditorButton(ownerDocument, 'Search');
  search.title = 'Search for this file in NetSuite';
  search.addEventListener('click', () => {
    if (signal?.aborted) return;
    const searchUrl = buildNetSuiteSearchUrls(module, ownerWindow.location.origin)[0];
    if (openPreparedTab(ownerWindow, searchUrl)) {
      setStatus(statusRegion, 'Opened NetSuite file search.');
    } else {
      setStatus(statusRegion, 'Pop-up blocked; allow pop-ups and try again.', 'error');
    }
  });

  actions.append(open, copy, search);
  row.append(info, actions);
  list.append(row);
}

function renderDependencies(
  section: HTMLElement,
  analysis: SourceAnalysis,
  statusRegion: HTMLElement,
  onRefresh: () => void,
  signal?: AbortSignal,
): void {
  const ownerDocument = section.ownerDocument;
  section.replaceChildren();

  const header = ownerDocument.createElement('div');
  header.className = 'nsp-file-cabinet-editor-dependencies-header';
  const heading = ownerDocument.createElement('div');
  const title = ownerDocument.createElement('h2');
  title.className = 'nsp-file-cabinet-editor-dependencies-title';
  title.textContent = 'Dependencies';
  const summary = ownerDocument.createElement('div');
  summary.className = 'nsp-file-cabinet-editor-dependency-summary';
  summary.textContent = dependencySummary(analysis);
  heading.append(title, summary);

  const refresh = createFileCabinetEditorButton(
    ownerDocument,
    'Refresh',
    'nsp-file-cabinet-editor-utility-action',
  );
  refresh.addEventListener('click', onRefresh);
  header.append(heading, refresh);

  const list = ownerDocument.createElement('div');
  list.className = 'nsp-file-cabinet-editor-dependency-list';
  appendNativeModules(list, analysis.nativeModules, statusRegion, signal);

  const renderedExternalModules = analysis.externalModules.slice(
    0,
    SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT,
  );
  for (const module of renderedExternalModules) {
    appendExternalModule(list, module, statusRegion, signal);
  }

  if (analysis.modules.length === 0) {
    const empty = ownerDocument.createElement('div');
    empty.className = 'nsp-file-cabinet-editor-empty';
    empty.textContent = 'No SuiteScript dependencies detected.';
    list.append(empty);
  } else if (analysis.externalModules.length > renderedExternalModules.length) {
    const truncated = ownerDocument.createElement('div');
    truncated.className = 'nsp-file-cabinet-editor-empty';
    truncated.textContent = 'Showing the first '
      + SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT
      + ' local modules.';
    list.append(truncated);
  }

  section.append(header, list);
}

export function createOrUpdatePanel(
  container: HTMLElement,
  state: EditorPanelState,
  callbacks: EditorPanelCallbacks,
  sourceCodeGetter: () => string,
  signal?: AbortSignal,
): HTMLElement {
  const ownerDocument = container.ownerDocument;
  let panel = ownerDocument.getElementById(PANEL_ID);
  if (!panel || panel.parentElement !== container) {
    panel?.remove();
    panel = ownerDocument.createElement('section');
    panel.id = PANEL_ID;
    container.insertBefore(panel, container.firstChild);
  }
  panel.className = 'nsp-file-cabinet-editor-panel';
  panel.setAttribute('aria-label', 'Script workspace');
  panel.replaceChildren();

  let analysis = analyzeSource(sourceCodeGetter());

  const toolbar = ownerDocument.createElement('div');
  toolbar.id = TOOLBAR_ID;
  toolbar.className = 'nsp-file-cabinet-editor-toolbar';

  const identity = ownerDocument.createElement('div');
  identity.className = 'nsp-file-cabinet-editor-identity';
  const mark = ownerDocument.createElement('span');
  mark.className = 'nsp-file-cabinet-editor-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = 'JS';
  const heading = ownerDocument.createElement('div');
  heading.className = 'nsp-file-cabinet-editor-heading';
  const title = ownerDocument.createElement('strong');
  title.className = 'nsp-file-cabinet-editor-title';
  title.textContent = 'Script workspace';
  const meta = ownerDocument.createElement('span');
  meta.className = 'nsp-file-cabinet-editor-meta';
  meta.textContent = metadataText(analysis);
  heading.append(title, meta);
  identity.append(mark, heading);

  const controls = ownerDocument.createElement('div');
  controls.className = 'nsp-file-cabinet-editor-controls';
  const layoutGroup = ownerDocument.createElement('div');
  layoutGroup.className = 'nsp-file-cabinet-editor-layout-group';
  layoutGroup.setAttribute('role', 'group');
  layoutGroup.setAttribute('aria-label', 'Editor layout');
  for (const layout of LAYOUTS) {
    const button = createFileCabinetEditorButton(
      ownerDocument,
      layout.label,
      'nsp-file-cabinet-editor-layout-button',
    );
    button.setAttribute('aria-pressed', String(state.layout === layout.value));
    button.addEventListener('click', () => callbacks.onLayoutChange(layout.value));
    layoutGroup.append(button);
  }

  const dependenciesButton = createFileCabinetEditorButton(
    ownerDocument,
    'Dependencies',
    'nsp-file-cabinet-editor-dependencies-button',
  );
  dependenciesButton.dataset.count = String(analysis.modules.length);
  dependenciesButton.setAttribute('aria-controls', DEPENDENCIES_ID);
  dependenciesButton.setAttribute('aria-expanded', String(state.dependenciesExpanded));
  dependenciesButton.addEventListener('click', () => {
    callbacks.onDependenciesExpandedChange(!state.dependenciesExpanded);
  });

  controls.append(layoutGroup, dependenciesButton);
  toolbar.append(identity, controls);

  const status = ownerDocument.createElement('div');
  status.className = 'nsp-file-cabinet-editor-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.dataset.tone = 'neutral';

  panel.append(toolbar, status);

  if (state.dependenciesExpanded) {
    const dependencies = ownerDocument.createElement('section');
    dependencies.id = DEPENDENCIES_ID;
    dependencies.className = 'nsp-file-cabinet-editor-dependencies';
    dependencies.hidden = false;

    const refresh = (): void => {
      if (signal?.aborted) return;
      analysis = analyzeSource(sourceCodeGetter());
      meta.textContent = metadataText(analysis);
      dependenciesButton.dataset.count = String(analysis.modules.length);
      renderDependencies(dependencies, analysis, status, refresh, signal);
      setStatus(status, 'Dependency map refreshed.', 'success');
    };
    renderDependencies(dependencies, analysis, status, refresh, signal);
    panel.append(dependencies);
  }

  return panel;
}
