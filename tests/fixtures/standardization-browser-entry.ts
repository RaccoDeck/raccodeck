/** Visual-only source fixture; boundaries are documented in the sibling Markdown. */
import rest, { buildRestLogReport, renderRestLogModal, cleanupRestLogExporter } from '../../src/modules/rest-log-exporter/module.entry';
import bom, { buildBomTreeReport, renderBomTreeModal, cleanupBomTree } from '../../src/modules/recursive-bom-tree/module.entry';
import dashboard from '../../src/modules/dashboard-portlet-refresher/module.entry';
import folders from '../../src/archive/file-cabinet-permalinks/module.entry';
import recent, { createRecentNetSuitePageEntry, RECENT_NETSUITE_PAGES_STORAGE_KEY } from '../../src/modules/recent-netSuite-pages/module.entry';
import timesheet from '../../src/modules/timesheet-utilisation-helper/module.entry';
import visibleTables from '../../src/modules/visible-table-exporter/module.entry';
import { renderTimeEntryExpanderPanel } from '../../src/modules/time-entry-textarea-expander/module.entry';
import { LifecycleScope, type FeatureContext, type FeatureEntry, type FeaturePanelHelpers } from '../../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../../src/platform/netsuite/page-context';
import { initializeLocale, setLocalePreference, t } from '../../src/ui/i18n';
import { getObserverBusDiagnostics } from '../../src/core/observer/observer-bus';
import { CollectionStorageMutationExecutor } from '../../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../../src/core/storage/collection-storage-client';
import { applyOverlayLayer, OVERLAY_LAYER } from '../../src/core/ui-kit/overlay-layer-manager';
import { createRedwoodButton, createRedwoodField } from '../../src/core/ui-kit/redwood-primitives';

type Tool = 'rest' | 'bom' | 'dashboard' | 'folders' | 'recent' | 'timesheet' | 'time-template' | 'visible-tables';
const ORIGIN = 'https://1234567.app.netsuite.com';
const entries: Record<Tool, FeatureEntry> = { rest, bom, dashboard, folders, recent, timesheet,
  'time-template': { renderPanel: renderTimeEntryExpanderPanel }, 'visible-tables': visibleTables };
const routes: Record<Tool, string> = {
  rest: '/app/webservices/restlog.nl', bom: '/app/common/item/item.nl?id=42',
  dashboard: '/app/center/card.nl', folders: '/app/common/media/mediaitemfolders.nl?folder=15',
  recent: '/app/center/card.nl', timesheet: '/app/accounting/transactions/timesheet.nl?id=42',
  'time-template': '/app/accounting/transactions/timebill.nl?id=42',
  'visible-tables': '/app/common/search/savedsearchresults.nl?searchid=42',
};
const names: Record<Tool, [string, string]> = {
  rest: ['restLogExporterName', 'REST Log Exporter'], bom: ['recursiveBomTreeName', 'BOM Tree'],
  dashboard: ['featureDashboardPortletRefresherName', 'Dashboard Portlet Refresher'],
  folders: ['fileCabinetPermalinksName', 'File Cabinet Permalinks'],
  recent: ['featureRecentNetSuitePagesName', 'Recent NetSuite Pages'],
  timesheet: ['featureTimesheetUtilisationHelperName', 'Timesheet Utilisation Helper'],
  'time-template': ['featureTimeEntryTextareaExpanderName', 'Time Entry Template'],
  'visible-tables': ['featureVisibleTableExporterName', 'Visible Table Exporter'],
};
let lifecycle: LifecycleScope | undefined;
let stylesheet = '';
let nativeDocument: Document | undefined;
let nativeSnapshot = '';
let nativeValuesSnapshot = '';
let deniedFetches = 0;
let nativeActions = 0;
let nativeInputEvents = 0;
let activeTool: Tool | undefined;
let stage: HTMLElement | undefined;
let host: HTMLElement | undefined;
let busy = false;
let statuses: string[] = [];
let inlineModal: HTMLElement | undefined;
let inlineHost: HTMLElement | undefined;
let inlineTool: 'rest' | 'bom' | undefined;
let restoreLongPage: (() => void) | undefined;
let longPageHeight = 0;
let visibleSelectionNodes: HTMLInputElement[] = [];
let visiblePreviewNodes: HTMLTableElement[] = [];
let fixtureSourceMutations = 0;
const errors: string[] = [];
const fixtureGlobal = window as unknown as {
  standardizationFixture: unknown; standardizationFixtureReady: boolean; standardizationStore: Record<string, unknown>;
};
fixtureGlobal.standardizationStore = {};
const store = {
  get: async (keys?: string | string[]) => {
    const all = fixtureGlobal.standardizationStore;
    return Object.fromEntries((keys === undefined ? Object.keys(all) : Array.isArray(keys) ? keys : [keys]).map((key) => [key, all[key]]));
  },
  set: async (value: Record<string, unknown>) => { Object.assign(fixtureGlobal.standardizationStore, value); },
};
const executor = new CollectionStorageMutationExecutor(store);
installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
const noopFlush = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

function nativeValues(): string {
  return JSON.stringify([...(nativeDocument?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select') ?? [])]
    .map((control) => ({ id: control.id, value: control.value, checked: 'checked' in control ? control.checked : undefined })));
}
function listenForNativeActions(doc: Document): void {
  doc.addEventListener('click', () => { nativeActions++; });
  doc.addEventListener('input', () => { nativeInputEvents++; }, true);
  doc.addEventListener('change', () => { nativeInputEvents++; }, true);
}
function sourceMarkup(tool: Tool, empty: boolean): string {
  if (empty) return '<main id="main_form"><h1>Empty synthetic page</h1></main>';
  if (tool === 'rest') return '<table class="uir-list-table"><tbody><tr class="uir-list-row-tr"><td>2026-09-11 09:00</td><td>GET</td><td>/services/rest/record/v1/customer/42</td><td>200</td><td>Synthetic reader</td><td>Example integration</td></tr><tr class="uir-list-row-tr"><td>2026-09-11 09:01</td><td>GET</td><td>/services/rest/record/v1/item/7</td><td>500</td><td>Synthetic reader</td><td>Example integration</td></tr></tbody></table>';
  if (tool === 'bom') return '<h1>Item: Synthetic assembly</h1><table id="member_splits"><tbody><tr id="member_row_0"><td data-label="Item">Synthetic component</td><td data-label="Quantity">2</td><td data-label="Description">Example direct member</td><td data-label="Type">Inventory item</td></tr></tbody></table>';
  if (tool === 'dashboard') return '<div id="ns-dashboard-heading-panel"></div><div class="ns-portlet" id="portlet_example"><h2 class="ns-portlet-title">Synthetic reminders</h2><button data-action="refresh">Native refresh sentinel</button></div>';
  if (tool === 'folders') return '<a href="/app/common/media/mediaitemfolders.nl?folder=15">Synthetic folder</a>';
  if (tool === 'timesheet') return '<table id="time_splits"><caption>Synthetic time entries</caption><thead><tr><th>Date</th><th>Project</th><th>Task</th><th>Hours</th><th>Billable</th></tr></thead><tbody><tr><td>2026-09-11</td><td>Example project</td><td>Review</td><td>2.5</td><td>Yes</td></tr><tr><td>2026-09-11</td><td>Example project</td><td>Notes</td><td>1</td><td>No</td></tr></tbody></table>';
  if (tool === 'time-template') return '<form id="timebill_form"><label for="hours">Hours</label><input id="hours" name="hours" value="1.25"><label for="memo">Memo</label><textarea id="memo" name="memo">Original synthetic native memo</textarea><label><input id="isbillable" name="isbillable" type="checkbox" checked>Billable</label><input id="item" name="item" value="Synthetic item"></form>';
  if (tool === 'visible-tables') {
    const headings = ['Reference', 'Description', 'Quantity', 'Unit', 'Category', 'Department', 'Location', 'Project', 'Status', 'Owner', 'Period', 'Notes'];
    const detailRows = Array.from({ length: 24 }, (_, row) => '<tr>' + headings.map((heading, column) => '<td>'
      + (column === 0 ? 'Synthetic line ' + (row + 1) : column === 2 ? String(row + 1)
        : heading + ' / example ' + (row + 1) + (column === 1 || column === 11 ? ' — representative long descriptive text for a bounded wide-table preview.' : ''))
      + '</td>').join('') + '</tr>').join('');
    return '<form><input id="native-table-filter" value="Original native filter"><textarea id="native-table-memo">Original native memo</textarea><input id="native-table-flag" type="checkbox" checked></form>'
      + '<table id="fixture-visible-orders" class="uir-list-table"><caption>Synthetic order summary</caption><thead><tr><th scope="col">Reference</th><th scope="col">Amount</th></tr></thead><tbody><tr><td>Synthetic order A</td><td>125.00</td></tr><tr><td>Synthetic order B</td><td>240.00</td></tr><tr><td>Synthetic order C</td><td>80.00</td></tr></tbody></table>'
      + '<table id="fixture-visible-lines" class="uir-list-table"><caption>Synthetic detail lines</caption><thead><tr>'
      + headings.map((heading) => '<th scope="col">' + heading + '</th>').join('') + '</tr></thead><tbody>' + detailRows + '</tbody></table>';
  }
  return '<main><h1>Example home</h1></main>';
}
async function close(): Promise<void> {
  if (inlineTool === 'rest') cleanupRestLogExporter(document);
  if (inlineTool === 'bom') cleanupBomTree(document);
  inlineModal = undefined; inlineHost = undefined; inlineTool = undefined;
  await lifecycle?.dispose(); lifecycle = undefined; host?.remove(); host = undefined; stage = undefined;
  restoreLongPage?.(); restoreLongPage = undefined;
  visibleSelectionNodes = []; visiblePreviewNodes = [];
  await noopFlush();
}
async function mount(tool: Tool, empty = false, unsupported = false): Promise<void> {
  if (unsupported && tool !== 'visible-tables') throw new Error('The unsupported context scenario belongs only to visible-tables.');
  await close(); activeTool = tool; statuses = []; busy = false; fixtureSourceMutations = 0; fixtureGlobal.standardizationStore = {};
  lifecycle = new LifecycleScope();
  nativeDocument = document.implementation.createHTMLDocument('Synthetic ' + tool);
  nativeDocument.body.dataset.pageTheme = 'classic';
  nativeDocument.body.innerHTML = sourceMarkup(tool, empty);
  // Native controls are inert sentinels; never issue their actions from this harness.
  listenForNativeActions(nativeDocument);
  const url = unsupported ? 'https://unsupported.example.invalid/report'
    : ORIGIN + (tool === 'folders' && empty ? '/app/common/media/mediaitemfolders.nl' : routes[tool]);
  const pageContext = resolveNetSuitePageContext(nativeDocument, { hostUrl: url });
  const context: FeatureContext = { url, scope: lifecycle, pageContext, uiAdapter: resolveNetSuiteUiAdapter(nativeDocument, pageContext) };
  if (tool === 'recent' && !empty) {
    const stored = createRecentNetSuitePageEntry(ORIGIN + '/app/common/entity/custjob.nl?id=42', 'Synthetic customer', new Date('2026-09-11T09:00:00Z'), nativeDocument);
    fixtureGlobal.standardizationStore[RECENT_NETSUITE_PAGES_STORAGE_KEY] = stored ? [stored] : [];
  }
  host = document.createElement('div'); host.id = 'standardization-fixture'; host.dataset.nspShadowSurface = 'synthetic-workbench';
  const shadow = host.attachShadow({ mode: 'open' }); const style = document.createElement('style'); style.textContent = stylesheet;
  const backdrop = document.createElement('div'); backdrop.className = 'backdrop';
  const shell = document.createElement('div'); shell.className = 'workbench'; shell.setAttribute('role', 'dialog'); shell.setAttribute('aria-label', 'Synthetic Command Center');
  const header = document.createElement('header'); header.className = 'workbench-header';
  const brand = document.createElement('div'); brand.className = 'brand-block'; brand.textContent = 'PowerToys / Synthetic Command Center';
  const search = document.createElement('input'); search.type = 'search';
  const searchField = createRedwoodField(document, { control: search, label: 'Synthetic search', className: 'search-box' });
  const exit = createRedwoodButton(document, { icon: 'close', label: 'Close synthetic panel', iconOnly: true, variant: 'ghost' });
  lifecycle.listen(exit, 'click', () => { void close(); }); header.append(brand, searchField.element, exit);
  const grid = document.createElement('div'); grid.className = 'workbench-grid workbench-grid-compact';
  const main = document.createElement('main'); main.className = 'workbench-main';
  const featureHeader = document.createElement('div'); featureHeader.className = 'feature-header';
  const title = document.createElement('h2'); title.textContent = t(names[tool][0], names[tool][1]); title.dataset.fixtureTitle = tool; featureHeader.append(title);
  stage = document.createElement('div'); stage.className = 'feature-stage';
  const footer = document.createElement('footer'); footer.className = 'workbench-footer'; footer.textContent = 'Synthetic source fixture / no account';
  main.append(featureHeader, stage); grid.append(main); shell.append(header, grid, footer); backdrop.append(shell); shadow.append(style, backdrop); document.body.append(host);
  lifecycle.add(applyOverlayLayer(host, OVERLAY_LAYER.modal));
  const helpers: FeaturePanelHelpers = {
    close: () => { void close(); }, openFeature: async () => undefined,
    setBusy: (value) => { busy = value; },
    setStatus: (status) => { const text = typeof status === 'string' ? status : status.text; statuses.push(text); footer.textContent = text; },
  };
  if (tool === 'dashboard') await entries[tool].onEnable?.(context); // Creates a paused widget only.
  nativeSnapshot = nativeDocument.body.innerHTML;
  nativeValuesSnapshot = nativeValues();
  await entries[tool].renderPanel?.(stage, context, helpers);
  if (tool === 'recent' && empty) {
    // Explicit fixture-owned extension Clear action, not native NetSuite interaction.
    const clear = Array.from(stage.querySelectorAll('button')).find((button) => button.textContent === t('recentPagesClear', 'Clear recent pages'));
    clear?.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await noopFlush();
}
async function editTimeTemplateDraft(): Promise<void> {
  if (activeTool !== 'time-template' || !stage) throw new Error('Time template must be mounted before editing its local draft.');
  const hours = stage.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-hours"]');
  const memo = stage.querySelector<HTMLTextAreaElement>('[data-testid="time-entry-tpl-memo"]');
  const billable = stage.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-billable"]');
  if (!hours || !memo || !billable) throw new Error('Expected the three real Time Entry Template draft controls.');
  hours.value = '7.5'; hours.dispatchEvent(new Event('input', { bubbles: true }));
  memo.value = 'Synthetic local draft / manually reviewed'; memo.dispatchEvent(new Event('input', { bubbles: true }));
  billable.checked = false; billable.dispatchEvent(new Event('change', { bubbles: true }));
  await noopFlush();
}
function requireVisibleTablesStage(): HTMLElement {
  if (activeTool !== 'visible-tables' || !stage) throw new Error('Visible Table Exporter must be mounted first.');
  return stage;
}
function visibleTableCheckboxes(): HTMLInputElement[] {
  return [...requireVisibleTablesStage().querySelectorAll<HTMLInputElement>('[data-testid="visible-table-checkbox"]')];
}
function visibleTablePreviews(): HTMLTableElement[] {
  return [...requireVisibleTablesStage().querySelectorAll<HTMLTableElement>('[data-testid="visible-table-preview"]')];
}
async function selectVisibleTableDetails(): Promise<void> {
  const checkboxes = visibleTableCheckboxes();
  if (checkboxes.length !== 2) throw new Error('Expected two synthetic table selection controls.');
  checkboxes.forEach((checkbox, index) => {
    checkbox.checked = index === 1;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
  });
  visibleSelectionNodes = checkboxes;
  visiblePreviewNodes = visibleTablePreviews();
  await noopFlush();
}
async function mutateVisibleTableSource(): Promise<void> {
  requireVisibleTablesStage().scrollTop = 0; // Capture the local stale-status area; never scroll the native page.
  const cell = nativeDocument?.querySelector('#fixture-visible-lines tbody tr td');
  if (!cell) throw new Error('Expected the synthetic source detail cell.');
  cell.textContent = 'Synthetic line refreshed';
  fixtureSourceMutations++;
  // This one fixture-owned text mutation simulates a source update. Subsequent
  // renderer checks compare against this new baseline; form values/events do not change.
  nativeSnapshot = nativeDocument?.body.innerHTML ?? '';
  await noopFlush();
}
async function refreshVisibleTables() {
  const panelStage = requireVisibleTablesStage();
  const oldCheckboxes = visibleTableCheckboxes();
  const oldCopyButtons = [...panelStage.querySelectorAll<HTMLButtonElement>('[data-testid="visible-table-copy-csv"]')];
  const refresh = panelStage.querySelector<HTMLButtonElement>('[data-testid="visible-table-refresh"]');
  if (!refresh || refresh.disabled) throw new Error('Expected an enabled explicit table refresh control.');
  refresh.click(); await noopFlush();
  const currentSelection = () => visibleTableCheckboxes().map((checkbox) => checkbox.checked);
  const currentPreviewText = () => visibleTablePreviews().map((preview) => preview.textContent);
  const beforeOldControl = { selection: currentSelection(), previews: currentPreviewText() };
  // Only detached selection events are exercised. Old copy/download controls
  // are inspected, never activated, so this fixture cannot access the clipboard.
  oldCheckboxes.forEach((checkbox) => {
    checkbox.checked = !checkbox.checked;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await noopFlush();
  return {
    beforeOldControl, afterOldControl: { selection: currentSelection(), previews: currentPreviewText() },
    detachedCheckboxCount: oldCheckboxes.filter((checkbox) => !checkbox.isConnected).length,
    detachedCopyCount: oldCopyButtons.filter((button) => !button.isConnected).length,
    disabledOldCopyCount: oldCopyButtons.filter((button) => button.disabled).length,
  };
}
async function scrollVisibleTablesBottom() {
  const panelStage = requireVisibleTablesStage();
  const nativeScroll = () => ({ hostX: scrollX, hostY: scrollY,
    contentTop: nativeDocument?.documentElement.scrollTop ?? 0, contentLeft: nativeDocument?.documentElement.scrollLeft ?? 0,
    bodyTop: nativeDocument?.body.scrollTop ?? 0, bodyLeft: nativeDocument?.body.scrollLeft ?? 0 });
  const beforeNativeScroll = nativeScroll();
  panelStage.scrollTop = panelStage.scrollHeight;
  await noopFlush();
  return { beforeNativeScroll, afterNativeScroll: nativeScroll() };
}
async function mountInline(tool: 'rest' | 'bom'): Promise<void> {
  await close();
  inlineTool = tool; activeTool = tool; lifecycle = new LifecycleScope();
  const previousMinHeight = document.body.style.minHeight;
  const previousScroll = { x: scrollX, y: scrollY };
  document.body.style.minHeight = '2600px';
  restoreLongPage = () => { document.body.style.minHeight = previousMinHeight; window.scrollTo(previousScroll.x, previousScroll.y); };
  window.scrollTo(0, 700); await noopFlush();
  longPageHeight = document.documentElement.scrollHeight;
  nativeDocument = document.implementation.createHTMLDocument('Synthetic inline ' + tool);
  nativeDocument.body.dataset.pageTheme = 'classic'; nativeDocument.body.innerHTML = sourceMarkup(tool, false);
  listenForNativeActions(nativeDocument);
  const url = ORIGIN + routes[tool];
  const pageContext = resolveNetSuitePageContext(nativeDocument, { hostUrl: url });
  const context: FeatureContext = { url, scope: lifecycle, pageContext, uiAdapter: resolveNetSuiteUiAdapter(nativeDocument, pageContext) };
  nativeSnapshot = nativeDocument.body.innerHTML;
  nativeValuesSnapshot = nativeValues();
  inlineModal = tool === 'rest'
    ? renderRestLogModal(document, buildRestLogReport(nativeDocument, url), {}, context)
    : renderBomTreeModal(document, buildBomTreeReport(nativeDocument, url), {}, context);
  inlineHost = (inlineModal.getRootNode() as ShadowRoot).host as HTMLElement;
  await noopFlush();
}
function inlineState() {
  const rect = (element?: Element) => {
    if (!element?.isConnected) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom };
  };
  const buttons = [...(inlineModal?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  return {
    tool: inlineTool, mounted: Boolean(inlineHost?.isConnected), hostGeometry: rect(inlineHost), sectionGeometry: rect(inlineModal),
    viewport: { width: innerWidth, height: innerHeight }, longPageHeight,
    claims: document.querySelectorAll('[data-nsp-overlay-owner]').length,
    controlCount: buttons.length, unnamedButtons: buttons.filter((button) => !button.textContent?.trim() && !button.getAttribute('aria-label')).length,
    closeGeometry: rect(buttons[0]), closeVisible: buttons[0]?.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    svgCount: inlineModal?.querySelectorAll('svg').length ?? 0,
    errors: [...errors], deniedFetches, nativeActions, nativeUnchanged: nativeDocument?.body.innerHTML === nativeSnapshot,
    subscriptions: getObserverBusDiagnostics().activeSubscriptions, scopeAborted: lifecycle?.signal.aborted ?? true,
  };
}
async function closeInline() {
  // Exercise the real extension Close handler before disposing its parent scope.
  const closeButton = inlineModal?.querySelector<HTMLButtonElement>('button');
  if (!closeButton) throw new Error('Expected the inline modal Close button.');
  closeButton.click(); await noopFlush();
  const afterButtonClose = inlineState();
  await close();
  return { afterButtonClose, afterScopeClose: inlineState() };
}
function state() {
  const controls = [...(stage?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  const rect = host?.shadowRoot?.querySelector('.workbench')?.getBoundingClientRect();
  const preview = stage?.querySelector<HTMLTextAreaElement>('[data-testid="time-entry-template-preview"]');
  const copy = stage?.querySelector<HTMLButtonElement>('[data-testid="time-entry-copy-btn"]');
  const geometry = (element?: Element | null) => {
    if (!element?.isConnected) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom };
  };
  return { tool: activeTool, mounted: Boolean(host?.isConnected), busy, text: stage?.textContent ?? '', statuses,
    controlCount: controls.length, unnamedButtons: controls.filter((button) => !button.textContent?.trim() && !button.getAttribute('aria-label')).length,
    svgCount: stage?.querySelectorAll('svg').length ?? 0, errors: [...errors], deniedFetches, nativeActions,
    nativeUnchanged: nativeDocument?.body.innerHTML === nativeSnapshot,
    nativeInputEvents, nativeValuesUnchanged: nativeValues() === nativeValuesSnapshot,
    visibleTables: activeTool === 'visible-tables' && stage ? {
      state: stage.querySelector<HTMLElement>('[data-testid="visible-table-panel"]')?.dataset.state,
      status: stage.querySelector('[data-testid="visible-table-status"]')?.textContent,
      summary: stage.querySelector('[data-testid="visible-table-summary"]')?.textContent,
      selection: visibleTableCheckboxes().map((checkbox) => ({ index: checkbox.dataset.nspVisibleTableIndex, checked: checkbox.checked, disabled: checkbox.disabled })),
      selectionNodesPreserved: visibleSelectionNodes.length > 0 && visibleSelectionNodes.every((node, index) => visibleTableCheckboxes()[index] === node),
      previewNodesPreserved: visiblePreviewNodes.length > 0 && visiblePreviewNodes.every((node, index) => visibleTablePreviews()[index] === node),
      previews: visibleTablePreviews().map((table) => ({ index: table.dataset.tableIndex,
        caption: table.caption?.textContent, headers: [...table.querySelectorAll('thead th')].map((cell) => ({ text: cell.textContent, scope: cell.getAttribute('scope') })),
        rows: table.tBodies[0]?.rows.length ?? 0, firstCell: table.tBodies[0]?.rows[0]?.cells[0]?.textContent,
        text: table.textContent, geometry: geometry(table) })),
      wrappers: [...stage.querySelectorAll<HTMLElement>('[data-testid="visible-table-preview-scroll"]')].map((wrapper) => ({
        index: wrapper.dataset.tableIndex, geometry: geometry(wrapper), clientWidth: wrapper.clientWidth, scrollWidth: wrapper.scrollWidth,
        clientHeight: wrapper.clientHeight, scrollHeight: wrapper.scrollHeight,
      })),
      exports: controls.filter((button) => /visible-table-(?:copy|download|sheets)/.test(button.dataset.testid ?? '')).map((button) => ({
        id: button.dataset.testid, disabled: button.disabled, named: Boolean(button.textContent?.trim() || button.getAttribute('aria-label')), svg: Boolean(button.querySelector('svg')),
      })),
      stage: { geometry: geometry(stage), scrollTop: stage.scrollTop, scrollHeight: stage.scrollHeight,
        clientHeight: stage.clientHeight, clientWidth: stage.clientWidth, scrollWidth: stage.scrollWidth },
      fixtureSourceMutations,
    } : undefined,
    timeTemplate: activeTool === 'time-template' && stage ? {
      hours: stage.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-hours"]')?.value,
      memo: stage.querySelector<HTMLTextAreaElement>('[data-testid="time-entry-tpl-memo"]')?.value,
      billable: stage.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-billable"]')?.checked,
      preview: preview?.value, previewReadonly: preview?.readOnly,
      hasCopy: Boolean(copy), copyEnabled: Boolean(copy && !copy.disabled),
      copyVisible: copy?.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      hasNativeApply: Boolean(stage.querySelector('[data-testid="time-entry-apply-btn"]')),
      geometry: {
        hours: geometry(stage.querySelector('[data-testid="time-entry-tpl-hours"]')),
        checkbox: geometry(stage.querySelector('[data-testid="time-entry-tpl-billable"]')),
        copy: geometry(copy), preview: geometry(preview), stage: geometry(stage),
      },
      stageScrollTop: stage.scrollTop, stageScrollHeight: stage.scrollHeight, stageClientHeight: stage.clientHeight,
    } : undefined,
    subscriptions: getObserverBusDiagnostics().activeSubscriptions,
    scopeAborted: lifecycle?.signal.aborted ?? true,
    geometry: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom } : null,
    viewport: { width: innerWidth, height: innerHeight },
  };
}
async function scrollTimeTemplateBottom() {
  if (activeTool !== 'time-template' || !stage) throw new Error('Time template must be mounted before scrolling its stage.');
  const nativeScroll = () => ({
    hostX: window.scrollX, hostY: window.scrollY,
    contentTop: nativeDocument?.documentElement.scrollTop ?? 0,
    contentLeft: nativeDocument?.documentElement.scrollLeft ?? 0,
    bodyTop: nativeDocument?.body.scrollTop ?? 0, bodyLeft: nativeDocument?.body.scrollLeft ?? 0,
  });
  const beforeNativeScroll = nativeScroll();
  stage.scrollTop = stage.scrollHeight;
  await noopFlush();
  return { beforeNativeScroll, afterNativeScroll: nativeScroll() };
}
export async function initializeStandardizationFixture(css: string): Promise<void> {
  stylesheet = css;
  window.fetch = async () => { deniedFetches++; throw new Error('All network requests are forbidden by the standardization fixture.'); };
  window.addEventListener('error', (event) => errors.push(event.message));
  window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));
  await initializeLocale();
  fixtureGlobal.standardizationFixture = {
    mount, close, state, mountInline, inlineState, closeInline, editTimeTemplateDraft, scrollTimeTemplateBottom,
    selectVisibleTableDetails, mutateVisibleTableSource, refreshVisibleTables, scrollVisibleTablesBottom,
    language: async (value: 'en' | 'fr') => {
      await setLocalePreference(value);
      const title = host?.shadowRoot?.querySelector<HTMLElement>('[data-fixture-title]');
      if (title && activeTool) title.textContent = t(names[activeTool][0], names[activeTool][1]);
      await noopFlush();
    },
  };
  fixtureGlobal.standardizationFixtureReady = true;
}
