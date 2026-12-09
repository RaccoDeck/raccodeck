/** Synthetic browser-source fixture. See the sibling Markdown for its boundaries. */
import { renderIntegrationLogReportingPanel } from '../../src/modules/integration-log-reporting/module.entry';
import { LifecycleScope } from '../../src/core/lifecycle-scope';
import { getObserverBusDiagnostics } from '../../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../../src/platform/netsuite/page-context';
import { initializeLocale, setLocalePreference, subscribeToLocale, t } from '../../src/ui/i18n';
import { createSvgIcon } from '../../src/core/icons/svg-icon';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus } from '../../src/core/ui-kit/redwood-primitives';
import { applyOverlayLayer, OVERLAY_LAYER } from '../../src/core/ui-kit/overlay-layer-manager';
import { installWorkbenchBackToTop } from '../../src/core/ui-kit/workbench-back-to-top';
import type { FeaturePanelHelpers } from '../../src/platform/contracts';

const ORIGIN = 'https://123.app.netsuite.com';
const RECORD_PATH = '/app/common/integration/integrapp.nl';
const LIST_PATH = '/app/common/integration/integrapplist.nl';
const MACHINES = ['soaplog', 'restwslog', 'restletlog', 'mcpwslog'] as const;
type Machine = typeof MACHINES[number];
type NetworkMode = 'success' | 'partial' | 'empty' | 'unsupported' | 'defer' | 'defer-list' | 'defer-logs' | 'error' | 'range' | 'native-range' | 'native-bad-range' | 'long';
type FixturePage = 'record' | 'list' | 'home';
type FixtureMountOptions = { network?: NetworkMode };
type RequestKind = 'list' | 'record' | 'bootstrap' | 'range' | 'unexpected';
type PendingRead = { kind: RequestKind; id: string };
let mode: NetworkMode = 'success';
let workbenchCss = '';
let legacyButtonBefore: ReturnType<typeof buttonAppearance> | undefined;
let lifecycle: LifecycleScope | undefined;
let featureScope: LifecycleScope | undefined;
let backTopScope: LifecycleScope | undefined;
let restoreMotion: (() => void) | undefined;
const scrollCalls: ScrollToOptions[] = [];
const sortFocusCalls: FocusOptions[] = [];
let fixtureContext: { url: string; scope: LifecycleScope; uiAdapter: ReturnType<typeof resolveNetSuiteUiAdapter> } | undefined;
let abortedRequests = 0;
let unexpectedRequests = 0;
const pending = new Map<() => void, PendingRead>();
const abortedReads: PendingRead[] = [];
const requests: { path: string; query: string; id: string | null; machine: string | null; method: string; kind: RequestKind }[] = [];
const recordReads = new Set<string>();
const bootstrapReads = new Set<string>();
const errors: string[] = [];
const helperStatuses: unknown[] = [];

const escapeHtml = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const table = (machine: Machine, headers: readonly string[], rows: readonly (readonly string[])[]): string =>
  // The selected page-zero control is synthetic pagination metadata. Header and
  // no-data classes reproduce the sanitized native HTML structure supplied by the owner.
  '<select name="' + machine + 'range"><option value="0" selected>1 to ' + Math.max(25, rows.length) + '</option></select>'
  + '<table id="' + machine + '_splits"><tbody><tr id="' + machine + 'header" class="uir-machine-headerrow">'
  + headers.map((label, index) => '<td class="' + (index === 0 ? 'listheadertdleft' : 'listheadertd') + '">' + escapeHtml(label) + '</td>').join('')
  + '</tr>' + (rows.length ? rows.map((row, index) => '<tr id="' + machine + 'row' + index + '">'
    + row.map((value) => '<td>' + escapeHtml(value) + '</td>').join('') + '</tr>').join('')
    : '<tr class="uir-nodata-row"><td class="uir-nodata-cell" colspan="' + headers.length + '">No records to show.</td></tr>') + '</tbody></table>';

const schemas: Record<Machine, readonly string[]> = {
  soaplog: ['Time', 'Duration', 'Status', 'User', 'HTTP Status', 'URL', 'Method', 'Name', 'Resource'],
  restwslog: ['Timestamp', 'HTTP Method', 'HTTP Status', 'Request URL', 'Duration', 'User', 'Operation'],
  restletlog: ['Timestamp', 'Status', 'Script', 'Deployment', 'Duration', 'User'],
  mcpwslog: ['Time', 'Duration (Secs)', 'Status', 'User Email', 'HTTP Status Code', 'URL', 'Method', 'Name', 'Resource'],
};
const logRows: Record<Machine, readonly (readonly string[])[]> = {
  soaplog: [
    ['2026-09-10 09:30:00', '1.5', 'SUCCESS', "Synthetic O'Neil", '200', '/services/NetSuitePort', 'get', 'Synthetic Order Bridge', 'salesOrder'],
    ['2026-09-10 09:31:00', '2.2', 'ERROR', 'Synthetic Operator', '500', '/services/NetSuitePort', 'search', 'Synthetic Order Bridge', 'customer'],
  ],
  restwslog: [['2026-09-10 09:32:00', 'GET', '200', '/services/rest/record/v1/customer/42', '0.8', 'Synthetic Operator', 'read customer']],
  restletlog: [],
  mcpwslog: [
    ['2026-09-10 09:33:00', '10', 'SUCCESS', 'synthetic.operator@example.invalid', '200', '/services/mcp', 'tools/call', 'search-records', 'customer'],
    ['2026-09-10 09:34:00', '2', 'ERROR', 'synthetic.operator@example.invalid', '500', '/services/mcp', 'tools/call', 'inspect-record', 'salesOrder'],
  ],
};
// Invented long tables exercise geometry without increasing network permissions
// or sharing account data. Every row keeps the service's independent native schema.
const longRowsFor = (machine: Machine): readonly (readonly string[])[] =>
  machine === 'restletlog' ? [] : Array.from({ length: machine === 'restwslog' ? 80 : 120 }, (_, index) => {
    const source = logRows[machine][index % logRows[machine].length];
    return source.map((value, column) => column === 0 ? '2026-09-10 09:' + String(Math.floor(index / 60)).padStart(2, '0') + ':' + String(index % 60).padStart(2, '0')
      : schemas[machine][column].startsWith('Duration') ? String(120 - index)
      : schemas[machine][column] === 'Resource' ? value + ' synthetic row ' + String(index).padStart(3, '0') : value);
  });
const longLogRows: Record<Machine, readonly (readonly string[])[]> = {
  soaplog: longRowsFor('soaplog'), restwslog: longRowsFor('restwslog'), restletlog: [], mcpwslog: longRowsFor('mcpwslog'),
};

/** Match the inert server transport shape, including escaped single-quoted HTML.
 * Deliberate trailing code proves that no assignment is evaluated as JavaScript. */
function machineResponse(machine: Machine, empty: boolean): string {
  const html = table(machine, schemas[machine], empty ? [] : logRows[machine]);
  if (machine !== 'soaplog' && machine !== 'mcpwslog') return html;
  const escaped = html.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll('<', '\\x3c');
  return "slave_machines['" + machine + "'] = '" + escaped + "'; window.integrationFixtureServerCodeExecuted = true;";
}

/** Independent literal request contract; never import the production URL builder
 * or allowlist, so a shared endpoint/parameter mistake cannot pass this fixture. */
function requestKind(url: URL): RequestKind {
  if (url.username || url.password || url.hash) return 'unexpected';
  const entries = [...url.searchParams.entries()];
  if (url.pathname === LIST_PATH) return entries.length === 0 ? 'list' : 'unexpected';
  if (url.pathname !== RECORD_PATH || !['42', '43'].includes(url.searchParams.get('id') || '')) return 'unexpected';
  const exactKeys = (keys: readonly string[]): boolean => entries.length === keys.length
    && keys.every((key) => url.searchParams.getAll(key).length === keys.filter((expected) => expected === key).length)
    && entries.every(([key]) => keys.includes(key));
  if (exactKeys(['id'])) return 'record';
  if (exactKeys(['r', 'id', 'machine', 'dotmachine', 'dotmachine', 'dotmachine', 'ts'])
    && url.searchParams.get('r') === 'T' && url.searchParams.get('machine') === 'mcpwslog'
    && url.searchParams.getAll('dotmachine').join(',') === 'soaplog,restwslog,restletlog'
    && /^\d+$/.test(url.searchParams.get('ts') || '')) return 'bootstrap';
  const machine = url.searchParams.get('machine') || '';
  const keys = ['id', 'q', 'machine', 'f', 'si'];
  if (machine === 'mcpwslog') keys.push('si_mcpwslogsortfld', 'si_mcpwslogsortdir', 'si_mcpwslogsortfld2', 'si_mcpwslogsortdir2');
  const validSort = machine !== 'mcpwslog' || (url.searchParams.get('si_mcpwslogsortfld') === 'time'
    && url.searchParams.get('si_mcpwslogsortdir') === 'DOWN'
    && url.searchParams.get('si_mcpwslogsortfld2') === '' && url.searchParams.get('si_mcpwslogsortdir2') === '');
  const page = machine === 'mcpwslog' && (mode === 'native-range' || mode === 'native-bad-range') ? '1' : '0';
  if (exactKeys(keys) && validSort && MACHINES.includes(machine as Machine)
    && url.searchParams.get('q') === machine + 'range' && url.searchParams.get('f') === 'T'
    && url.searchParams.get('si') === page) return 'range';
  return 'unexpected';
}

function bootstrapResponse(empty: boolean): string {
  return '<!doctype html><html><body>' + MACHINES.filter((machine) =>
    !(mode === 'partial' && machine === 'restwslog') && !(mode === 'unsupported' && machine === 'soaplog')
    && !(mode === 'range' && (machine === 'soaplog' || machine === 'mcpwslog')))
    .map((machine) => {
      const nativeRange = !empty && machine === 'mcpwslog' && (mode === 'native-range' || mode === 'native-bad-range');
      const html = table(machine, schemas[machine], empty ? [] : mode === 'long' ? longLogRows[machine] : nativeRange ? logRows[machine].slice(0, 1) : logRows[machine]);
      return nativeRange ? html.replace('</select>', '<option value="1">Synthetic second page</option></select>') : html;
    }).join('') + '</body></html>';
}

function nativeRangeResponse(): string {
  const prelude = `if (window.syntheticUnusedFlag) { window.integrationFixtureServerCodeExecuted = true; }
    var sel = window.getFormElementViaFormName('mcpwslog_main_form','mcpwslogrange');
    disableSelect(sel,true,window); deleteAllSelectOptions(sel);
    addSelectOption(window.document,sel,'Synthetic first page','0',false,window);
    addSelectOption(window.document,sel,'Synthetic second page','1',true,window);
    disableSelect(sel,false,window); window.integrationFixtureServerCodeExecuted = true;`;
  const html = table('mcpwslog', schemas.mcpwslog, logRows.mcpwslog.slice(1));
  const rows = mode === 'native-bad-range' ? '<tr><td>Unknown synthetic row shape</td></tr>'
    : html.slice(html.indexOf('<tr'), html.indexOf('</tbody>'));
  return prelude + '<machine name="mcpwslog">' + rows + '</machine>';
}

function deferredResponse(value: Response, signal: AbortSignal | null | undefined, read: PendingRead): Promise<Response> {
  return new Promise((resolve, reject) => {
    const release = (): void => { pending.delete(release); signal?.removeEventListener('abort', abort); resolve(value); };
    const abort = (): void => {
      pending.delete(release); signal?.removeEventListener('abort', abort); abortedRequests += 1; abortedReads.push(read);
      reject(new DOMException('Synthetic integration request cancelled.', 'AbortError'));
    };
    if (signal?.aborted) { abort(); return; }
    pending.set(release, read); signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Full fetch interception: unexpected requests are counted and rejected, never forwarded. */
export const integrationReportingFixtureFetch: typeof fetch = async (input, options = {}) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(raw);
  const method = (options.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const machine = url.searchParams.get('machine');
  const id = url.searchParams.get('id') || '';
  const kind = requestKind(url);
  requests.push({ path: url.pathname, query: url.search, id: url.searchParams.get('id'), machine, method, kind });
  if (url.origin !== ORIGIN || method !== 'GET' || options.credentials !== 'same-origin' || options.redirect !== 'error'
    || kind === 'unexpected' || (kind === 'bootstrap' && !recordReads.has(id))
    || (kind === 'range' && !bootstrapReads.has(id))) {
    unexpectedRequests += 1; throw new Error('Synthetic fixture denied an unexpected network target or method.');
  }
  let html: string;
  let status = 200;
  let mime = 'text/html; charset=utf-8';
  if (mode === 'error') { html = 'Synthetic access failure.'; status = 503; }
  else if (kind === 'list') html = '<table id="integrations"><tbody>'
    + '<tr><td><a href="integrapp.nl?id=42">Synthetic Order Bridge</a></td></tr>'
    + '<tr><td><a href="integrapp.nl?id=43">Synthetic Empty Bridge</a></td></tr></tbody></table>';
  else if (kind === 'record') {
    recordReads.add(id); bootstrapReads.delete(id);
    html = '<title>Integration</title><span id="name_val" class="uir-field inputreadonly">'
      + (id === '43' ? 'Synthetic Empty Bridge' : 'Synthetic Order Bridge') + '</span>';
  } else if (kind === 'bootstrap') {
    bootstrapReads.add(id); html = bootstrapResponse(mode === 'empty' || id === '43');
  }
  else if (mode === 'partial' && machine === 'restwslog') { html = 'Synthetic permission denial.'; status = 403; }
  else if (mode === 'unsupported' && machine === 'soaplog') html = '<p>Unrecognized synthetic table shape.</p>';
  else if ((mode === 'native-range' || mode === 'native-bad-range') && machine === 'mcpwslog') {
    html = nativeRangeResponse(); mime = 'text/javascript; charset=utf-8';
  }
  else {
    html = machineResponse(machine as Machine, mode === 'empty' || url.searchParams.get('id') === '43');
    if (machine === 'soaplog' || machine === 'mcpwslog') mime = 'text/javascript; charset=utf-8';
  }
  const response = new Response(html, { status, headers: { 'content-type': mime } });
  const defer = mode === 'defer' || (mode === 'defer-list' && kind === 'list') || (mode === 'defer-logs' && kind !== 'list');
  return defer ? deferredResponse(response, options.signal, { kind, id }) : response;
};

function targetDocument(page: FixturePage): Document {
  // A real inert Document has location=null. The real adapter/session use the
  // explicitly provided context URL, their existing domain-relaxed-doc fallback.
  // No native browser location property or production host guard is replaced.
  const doc = document.implementation.createHTMLDocument('Synthetic integration context');
  doc.body.innerHTML = page === 'home' ? '<h1>Synthetic Home</h1>' : '<h1>Integration</h1><div class="uir-field-wrapper"><span id="name_fs_lbl">Name</span>'
    + '<span id="name_val" class="uir-field inputreadonly">Synthetic Order Bridge</span></div>';
  doc.documentElement.dataset.fixturePage = page;
  return doc;
}
function targetAdapter(page: FixturePage, url: string): ReturnType<typeof resolveNetSuiteUiAdapter> {
  const doc = targetDocument(page);
  return resolveNetSuiteUiAdapter(doc, resolveNetSuitePageContext(doc, { hostUrl: url }));
}
function find(selector: string): HTMLElement | null {
  return document.getElementById('integration-reporting-fixture')?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
}
function buttonAppearance(element: HTMLElement): Record<string, string> {
  const style = getComputedStyle(element);
  return Object.fromEntries(['backgroundColor', 'color', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
    'borderRightWidth', 'borderRightStyle', 'borderRightColor', 'borderBottomWidth', 'borderBottomStyle', 'borderBottomColor',
    'borderLeftWidth', 'borderLeftStyle', 'borderLeftColor', 'borderRadius', 'font', 'padding', 'display']
    .map((property) => [property, style[property as keyof CSSStyleDeclaration] as string]));
}
async function close(): Promise<void> {
  await lifecycle?.dispose(); lifecycle = undefined; featureScope = undefined; backTopScope = undefined; fixtureContext = undefined;
  restoreMotion?.(); restoreMotion = undefined;
  document.getElementById('integration-reporting-fixture')?.remove();
}
async function mount(page: FixturePage = 'record', options: FixtureMountOptions = {}): Promise<void> {
  await close(); lifecycle = new LifecycleScope();
  featureScope = new LifecycleScope(); const currentFeatureScope = featureScope;
  lifecycle.add(() => currentFeatureScope.dispose()); scrollCalls.length = 0;
  // Configure before mounting: rendering now starts its approved read-only
  // requests immediately, so changing the mode afterward would miss the race.
  mode = options.network ?? 'success'; recordReads.clear(); bootstrapReads.clear();
  const url = ORIGIN + (page === 'record' ? RECORD_PATH + '?id=42' : page === 'list' ? LIST_PATH : '/app/center/card.nl');
  fixtureContext = { url, scope: featureScope, uiAdapter: targetAdapter(page, url) };
  const host = document.createElement('div'); host.id = 'integration-reporting-fixture'; host.dataset.nspShadowSurface = 'synthetic-workbench';
  const shadow = host.attachShadow({ mode: 'open' });
  const hostStyle = document.createElement('style'); hostStyle.textContent = workbenchCss;
  const fixtureStyle = document.createElement('style');
  fixtureStyle.dataset.nspIntegrationFixtureGeometry = '1';
  // Keep the exact component cascade and inherited aliases; only the synthetic
  // host/shell geometry is removed so it fits the fixture page without a second overlay.
  fixtureStyle.textContent = `
    :host { height: auto; inset: auto; pointer-events: auto; position: static; width: 100%; }
    .nsp-integration-fixture-workbench.workbench { display: block; height: auto; width: 100%; min-width: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; overflow: visible; }
    .nsp-integration-fixture-workbench.workbench::before { display: none; }
  `;
  const workbench = document.createElement('div'); workbench.className = 'workbench nsp-integration-fixture-workbench';
  const stage = document.createElement('div'); stage.className = 'feature-stage';
  const legacyButton = document.createElement('button'); legacyButton.type = 'button';
  legacyButton.dataset.testid = 'integration-report-legacy-button'; legacyButton.textContent = 'Unchanged sibling control';
  stage.append(legacyButton); workbench.append(stage); shadow.append(hostStyle, fixtureStyle, workbench); document.body.append(host);
  legacyButtonBefore = buttonAppearance(legacyButton);
  const helpers: FeaturePanelHelpers = {
    close: () => { void close(); }, openFeature: async () => undefined, setBusy: () => undefined,
    setStatus: (status) => { helperStatuses.push(status); },
  };
  // Production passes the scrollable feature-stage itself to renderPanel.
  // An extra inner mount container would silently test the wrong scroll owner.
  renderIntegrationLogReportingPanel(stage, fixtureContext, helpers);
  stage.append(legacyButton);
}

/** Opt-in real shell geometry around the already mounted production panel.
 * This is representative renderShell markup, not Workbench behavior: the search
 * and browse controls are inert fixture controls, and all copy is synthetic.
 * Only close uses the fixture lifecycle. Reload/mount restores component mode. */
function shellLayout(expanded = false): void {
  const host = document.getElementById('integration-reporting-fixture');
  const shadow = host?.shadowRoot;
  const workbench = find('.workbench');
  const stage = find('.feature-stage');
  if (!host || !shadow || !workbench || !stage || !lifecycle) throw new Error('Mount the integration fixture before enabling shell layout.');
  workbench.classList.toggle('is-suiteql-expanded', expanded);
  if (workbench.dataset.nspFixtureShell === '1') return;
  workbench.dataset.nspFixtureShell = '1';
  shadow.querySelector('style[data-nsp-integration-fixture-geometry]')?.remove();
  lifecycle.add(applyOverlayLayer(host, OVERLAY_LAYER.modal));
  host.tabIndex = -1;
  workbench.setAttribute('role', 'dialog');
  workbench.setAttribute('aria-modal', 'true');
  workbench.setAttribute('aria-labelledby', 'nsp-fixture-command-center-title');

  const header = document.createElement('header'); header.className = 'workbench-header';
  const brand = document.createElement('div'); brand.className = 'brand-block';
  const eyebrow = document.createElement('div'); eyebrow.className = 'eyebrow'; eyebrow.textContent = 'NetSuite PowerToys';
  const heading = document.createElement('h1'); heading.id = 'nsp-fixture-command-center-title'; heading.textContent = 'Command Center';
  brand.append(eyebrow, heading);
  const searchInput = document.createElement('input'); searchInput.type = 'search';
  searchInput.placeholder = 'features, fields, scripts, searches...'; searchInput.dataset.nspWorkbenchSearch = '1';
  const search = createRedwoodField(document, { className: 'search-box', control: searchInput, label: 'Search' });
  search.element.querySelector('.nsp-rds-field-label')?.classList.add('workbench-search-label');
  const context = document.createElement('div'); context.className = 'context-block';
  for (const label of ['SYNTHETIC', 'test-drive', 'classic']) {
    const badge = document.createElement('span'); badge.textContent = label; context.append(badge);
  }
  const browse = createRedwoodButton(document, { className: 'browse-button', label: 'Browse all', variant: 'secondary' });
  browse.dataset.nspWorkbenchBrowseAll = '1';
  const closeButton = createRedwoodButton(document, { className: 'icon-button', icon: 'close', iconOnly: true, label: 'Close Command Center', variant: 'ghost' });
  closeButton.dataset.testid = 'integration-report-fixture-shell-close';
  lifecycle.listen(closeButton, 'click', () => { void close(); });
  header.append(brand, search.element, context, browse, closeButton);

  const grid = document.createElement('div'); grid.className = 'workbench-grid workbench-grid-compact';
  const main = document.createElement('main'); main.className = 'workbench-main';
  const featureHeader = document.createElement('div'); featureHeader.className = 'feature-header';
  const title = document.createElement('div'); title.className = 'feature-title';
  const titleIcon = document.createElement('span'); titleIcon.className = 'title-icon'; titleIcon.append(createSvgIcon(document, 'table'));
  const titleCopy = document.createElement('div');
  const featureName = document.createElement('h2'); featureName.textContent = 'Integration Log Reporting'; featureName.tabIndex = -1;
  const description = document.createElement('p'); description.textContent = 'Consolidate and inspect integration execution logs.';
  titleCopy.append(featureName, description); title.append(titleIcon, titleCopy);
  const meta = document.createElement('div'); meta.className = 'feature-meta';
  for (const label of ['Developer Tools', 'Export']) {
    const badge = document.createElement('span'); badge.textContent = label; meta.append(badge);
  }
  featureHeader.append(title, meta); main.append(featureHeader, stage); grid.append(main);
  const status = createRedwoodStatus(document, find('[data-testid="integration-report-status"]')?.textContent ?? 'Synthetic fixture ready.', 'neutral', 'status', 'footer');
  workbench.replaceChildren(header, grid, status.element);
  const backdrop = document.createElement('div'); backdrop.className = 'backdrop';
  backdrop.append(workbench); shadow.append(backdrop);
  const originalScrollTo = stage.scrollTo;
  stage.scrollTo = ((optionsOrX: ScrollToOptions | number, y?: number) => {
    scrollCalls.push(typeof optionsOrX === 'number' ? { left: optionsOrX, top: y } : { ...optionsOrX });
    Reflect.apply(originalScrollTo, stage, typeof optionsOrX === 'number' ? [optionsOrX, y ?? 0] : [optionsOrX]);
  }) as typeof stage.scrollTo;
  lifecycle.add(() => { stage.scrollTo = originalScrollTo; });
  installShellBackTop();

  // Model the native page's higher menu band, not an extension overlay escape.
  // No production selector/style or account DOM is read or changed by this mock.
  const nativeStyle = lifecycle.trackNode(document.createElement('style'));
  nativeStyle.textContent = '.nsp-integration-fixture-native-chrome { position: fixed; inset: 0 0 auto; height: 96px; box-sizing: border-box; padding: 24px; z-index: 100; background: #587293; color: white; font: 16px Arial, sans-serif; }';
  const nativeChrome = lifecycle.trackNode(document.createElement('div'));
  nativeChrome.className = 'nsp-integration-fixture-native-chrome';
  nativeChrome.id = 'integration-reporting-fixture-native-nav';
  nativeChrome.dataset.testid = 'integration-report-fixture-native-nav';
  nativeChrome.textContent = 'Synthetic native navigation — fixed 96px menu band';
  document.head.append(nativeStyle); document.body.append(nativeChrome);
}

function installShellBackTop(): void {
  const container = find('.workbench-main'); const stage = find('.feature-stage'); const focusTarget = find('.feature-header h2');
  if (!container || !stage || !focusTarget || !lifecycle) throw new Error('The representative shell must be mounted first.');
  const owner = new LifecycleScope(); backTopScope = owner; lifecycle.add(() => owner.dispose());
  const control = installWorkbenchBackToTop({ container, stage, focusTarget, scope: owner, label: t('workbenchBackToTop', 'Back to top') });
  owner.add(subscribeToLocale(() => control.setLabel(t('workbenchBackToTop', 'Back to top'))));
}

/** A second consumer fixture, not another shipped feature or module claim. */
async function syntheticLongTool(): Promise<void> {
  await featureScope?.dispose(); featureScope = undefined; fixtureContext = undefined;
  await backTopScope?.dispose(); backTopScope = undefined;
  const stage = find('.feature-stage'); const title = find('.feature-header h2');
  if (!stage || !title) throw new Error('The representative shell must be mounted first.');
  title.textContent = 'Synthetic second tool';
  const root = document.createElement('section'); root.dataset.nspFixtureSecondTool = '1';
  for (let index = 0; index < 160; index += 1) {
    const line = document.createElement('p'); line.textContent = 'Synthetic second-tool content ' + index;
    line.style.minHeight = '40px'; root.append(line);
  }
  stage.replaceChildren(root); stage.scrollTop = 0; installShellBackTop();
}

/** Firefox-only simulated preference branch, confined to the disposable fixture
 * document. Other media queries use the original API; close restores it exactly. */
function reducedMotionForFixture(reduced: boolean): void {
  restoreMotion?.(); const original = window.matchMedia;
  window.matchMedia = (query: string) => {
    const media = original.call(window, query);
    if (query === '(prefers-reduced-motion: reduce)') Object.defineProperty(media, 'matches', { configurable: true, value: reduced });
    return media;
  };
  restoreMotion = () => { window.matchMedia = original; };
}

function observeSortFocus(): void {
  if (!lifecycle) throw new Error('Mount the fixture before observing focus.');
  sortFocusCalls.length = 0;
  const original = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (options?: FocusOptions): void {
    if (this.matches('.nsp-integration-sort')) sortFocusCalls.push({ ...options });
    original.call(this, options);
  };
  lifecycle.add(() => { HTMLElement.prototype.focus = original; });
}

export const integrationReportingFixture = {
  mount, close, find, shellLayout, syntheticLongTool, reducedMotionForFixture, observeSortFocus,
  scrollCalls: () => scrollCalls.map((call) => ({ ...call })),
  sortFocusCalls: () => sortFocusCalls.map((call) => ({ ...call })),
  legacyButton: () => ({ before: legacyButtonBefore, after: find('[data-testid="integration-report-legacy-button"]')
    ? buttonAppearance(find('[data-testid="integration-report-legacy-button"]')!) : undefined }),
  language: (language: 'en' | 'fr') => setLocalePreference(language),
  network: (value: NetworkMode) => { mode = value; },
  release: (kind?: RequestKind, id?: string) => {
    for (const [release, read] of [...pending]) if ((!kind || read.kind === kind) && (id === undefined || read.id === id)) release();
  },
  calls: () => ({ requests: [...requests], abortedRequests, abortedReads: [...abortedReads], unexpectedRequests,
    pending: pending.size, pendingReads: [...pending.values()], errors: [...errors], helperStatuses: [...helperStatuses] }),
  clearCalls: () => { requests.length = 0; helperStatuses.length = 0; abortedRequests = 0; abortedReads.length = 0; unexpectedRequests = 0; },
  replaceTarget: () => {
    if (fixtureContext) fixtureContext.uiAdapter = targetAdapter('record', fixtureContext.url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  },
  state: () => ({
    rows: find('.nsp-integration-table tbody')?.children.length ?? 0,
    text: document.getElementById('integration-reporting-fixture')?.shadowRoot?.textContent ?? '',
    status: find('[data-testid="integration-report-status"]')?.textContent ?? '',
    serviceStatus: [...(document.getElementById('integration-reporting-fixture')?.shadowRoot?.querySelectorAll('.nsp-integration-service .nsp-rds-status') ?? [])]
      .map((status) => status.textContent).join('\n'),
    headers: [...(find('.nsp-integration-table')?.querySelectorAll('th') ?? [])].map((cell) => cell.textContent),
    language: find('[data-nsp-integration-log-reporting]')?.lang ?? '',
    subscriptions: getObserverBusDiagnostics().activeSubscriptions,
  }),
};
declare global {
  interface Window {
    integrationReportingFixture: typeof integrationReportingFixture;
    integrationFixtureServerCodeExecuted: boolean;
  }
}
export async function initializeIntegrationReportingFixture(exactWorkbenchCss: string): Promise<void> {
  if (!exactWorkbenchCss.trim()) throw new Error('The exact Workbench stylesheet is required by this fixture.');
  workbenchCss = exactWorkbenchCss;
  window.integrationFixtureServerCodeExecuted = false;
  window.addEventListener('error', (event) => errors.push(event.message));
  window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));
  window.fetch = integrationReportingFixtureFetch;
  window.integrationReportingFixture = integrationReportingFixture;
  await initializeLocale(); await setLocalePreference('en');
}
