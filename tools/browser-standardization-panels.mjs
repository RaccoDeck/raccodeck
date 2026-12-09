// Visual source qualification only. Disposable profiles; never connects to NetSuite.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';
import { resolveQualificationReportDirectory, resolveQualificationReportRoot } from './qualified-output-root.mjs';

const [browserName, ...args] = process.argv.slice(2);
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Use: node tools/browser-standardization-panels.mjs chrome|firefox [--report-root <directory>] [--scenario time-template|visible-tables]');
let reportRootValue = '.local/qualification/standardization-panels';
let hasReportRoot = false;
let selectedScenario;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--scenario') {
    if (selectedScenario !== undefined) throw new Error('--scenario may only be provided once.');
    if (!['time-template', 'visible-tables'].includes(args[index + 1])) throw new Error('--scenario requires time-template or visible-tables.');
    selectedScenario = args[index + 1]; index += 1; continue;
  }
  if (args[index] !== '--report-root') throw new Error('Unknown argument: ' + args[index]);
  if (hasReportRoot) throw new Error('--report-root may only be provided once.');
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error('--report-root requires a directory path.');
  reportRootValue = value; hasReportRoot = true; index += 1;
}
const reportRoot = resolveQualificationReportRoot(reportRootValue);
const directory = resolveQualificationReportDirectory(reportRoot, browserName + '-components' + (selectedScenario ? '-' + selectedScenario : ''));
const bundleDirectory = resolveQualificationReportDirectory(directory, 'bundle');
const fixtureFiles = ['tools/browser-standardization-panels.mjs', 'tools/qualified-output-root.mjs', 'tests/fixtures/standardization-browser-entry.ts', 'tests/fixtures/standardization-browser-entry.md'];
const sourcePath = (path) => JSON.stringify(resolve(path).replaceAll('\\', '/'));

// Same fail-closed extraction as the integration fixture: never import live Workbench.
const workbenchSourcePath = 'src/core/ui-kit/workbench.tsx';
const workbenchSource = ts.createSourceFile(workbenchSourcePath, readFileSync(workbenchSourcePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const styleFunctions = workbenchSource.statements.filter((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'getStyleText');
assert.equal(styleFunctions.length, 1, 'Expected one Workbench getStyleText function.');
const styleFunction = styleFunctions[0];
assert.equal(styleFunction.parameters.length, 0, 'Expected a parameter-free stylesheet function.');
assert.equal(styleFunction.body?.statements.length, 1, 'Only a stylesheet return statement is allowed.');
const styleReturn = styleFunction.body.statements[0];
assert(ts.isReturnStatement(styleReturn) && styleReturn.expression && ts.isTemplateExpression(styleReturn.expression), 'Expected a Workbench CSS template return.');
const styleTemplate = styleReturn.expression;
assert.equal(styleTemplate.head.text, '', 'Expected shared primitives first.');
assert.equal(styleTemplate.templateSpans.length, 1, 'Unreviewed stylesheet substitution.');
assert(ts.isIdentifier(styleTemplate.templateSpans[0].expression) && styleTemplate.templateSpans[0].expression.text === 'redwoodPrimitiveCss', 'Only Redwood primitives may be interpolated.');
const workbenchStyleModule = `import { redwoodPrimitiveCss } from ${sourcePath('src/core/ui-kit/redwood-primitives.ts')}; export const workbenchFixtureCss = ${styleTemplate.getText(workbenchSource)};`;
const preservedOutputPaths = ['.output/chrome-mv3', '.output/firefox-mv2', '.output/chrome-mv3-internal-staging', '.output/firefox-mv2-internal-staging', '.output/packages'].filter(existsSync);
const preservedOutputFingerprint = preservedOutputPaths.length ? fingerprintPaths(process.cwd(), preservedOutputPaths) : null;
mkdirSync(directory, { recursive: true });
const report = {
  schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-component-fixture', reportRoot: reportRootValue, scenario: selectedScenario ?? 'all',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), fixtureFiles),
  workbenchStylesheetSourceFingerprint: fingerprintPaths(process.cwd(), [workbenchSourcePath]),
  preservedOutputPaths, preservedOutputFingerprint, startedAt: new Date().toISOString(), checks: [], screenshots: [],
  limitations: [
    'Synthetic source panels, not an installed extension, native Workbench controller, authenticated account or live UAT.',
    'Actual default-entry renderers, adapter, lifecycle scopes, shared Redwood components, dictionaries and current Workbench stylesheet run in a real ShadowRoot.',
    'Native documents and all records are invented and inert. fetch rejects every call; CSP prohibits remote connections, fonts, images and frames. Native controls are never activated.',
    'Browser storage and language preference persistence are explicit in-memory mocks. Recent pages use the actual collection mutation executor. Clipboard, downloads and permissions are not exercised.',
    'Dashboard remains paused. Empty recent history is prepared through its explicit extension Clear action. Only the other explicitly documented fixture-owned actions are exercised; unit tests cover module behavior.',
    'Inline REST/BOM modals run their actual report builders and modal renderers on a 2600px synthetic page scrolled to 700px. Only their extension Close button is clicked; report copies and native controls remain untouched.',
    'Time Entry Template uses its actual panel renderer, edits only local draft controls through synthetic DOM input/change events, and checks the readonly preview plus unchanged native values/events. Copy is never activated. This is not native form entry or clipboard qualification.',
    'Visible Table Exporter uses two fictional inert tables, local selection/locale changes, one fixture-owned source text mutation, then explicit RaccoDeck Refresh. Detached old selection controls are exercised; old exports are only inspected. No clipboard, download, spreadsheet launch or native action is activated. The mutation intentionally advances the markup baseline, while native form values/events/scroll stay unchanged.',
    'Captures and basic bounds/names/cleanup checks require visual review; they do not prove exhaustive accessibility, data semantics, account compatibility or functionality.',
    'Firefox can enforce a minimum window width. Screenshots record the actual inner viewport, not just the requested size.',
  ],
};
const entry = `import { initializeStandardizationFixture } from ${sourcePath('tests/fixtures/standardization-browser-entry.ts')};
import { workbenchFixtureCss } from 'virtual:standardization-workbench-style'; initializeStandardizationFixture(workbenchFixtureCss);`;
let harness;
let server;
async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true });
    const page = await browser.newPage({ viewport: { width: 1180, height: 940 } });
    report.browserVersion = browser.version();
    return {
      navigate: (url) => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg),
      viewport: (width, height) => page.setViewportSize({ width, height }),
      screenshot: (name) => page.screenshot({ path: join(directory, name), caret: 'initial' }), close: () => browser.close(),
    };
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  await driver.manage().window().setRect({ width: 1180, height: 1040 });
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  return {
    navigate: (url) => driver.get(url), evaluate: (fn, arg) => driver.executeScript(fn, arg),
    viewport: async (width, height) => {
      const chromeHeight = await driver.executeScript(() => outerHeight - innerHeight);
      await driver.manage().window().setRect({ width, height: height + chromeHeight });
    },
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'), close: () => driver.quit(),
  };
}
async function capture(name) {
  await harness.screenshot(name);
  report.screenshots.push({ name, viewport: await harness.evaluate(() => ({ width: innerWidth, height: innerHeight, devicePixelRatio })) });
}
async function settled() {
  await harness.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}
async function checkPanel(scenario) {
  const state = await harness.evaluate(() => window.standardizationFixture.state());
  assert(state.mounted && !state.busy, scenario + ': panel must be mounted and settled.');
  assert.equal(state.errors.length, 0, scenario + ': ' + state.errors.join('; '));
  assert.equal(state.deniedFetches, 0, scenario + ': no network attempt expected.');
  assert.equal(state.nativeActions, 0, scenario + ': no native action expected.');
  assert(state.nativeUnchanged, scenario + ': native markup changed while rendering.');
  assert(state.nativeValuesUnchanged, scenario + ': a native form value changed.');
  assert.equal(state.nativeInputEvents, 0, scenario + ': a native input/change event was emitted.');
  if (state.tool === 'time-template') {
    assert(state.timeTemplate?.hasCopy && !state.timeTemplate.hasNativeApply, scenario + ': expected the manual copy control and no native apply control.');
    assert.equal(state.timeTemplate.previewReadonly, true, scenario + ': the local preview must be readonly.');
    const { checkbox, hours } = state.timeTemplate.geometry;
    assert(checkbox && checkbox.width > 0 && checkbox.width <= 24,
      scenario + ': checkbox must keep a compact native control width: ' + JSON.stringify(checkbox));
    assert(hours && Math.abs(checkbox.x - hours.x) <= 16,
      scenario + ': checkbox must align near the hours field left edge: ' + JSON.stringify({ checkbox, hours }));
  }
  if (state.tool === 'visible-tables') {
    const tables = state.visibleTables;
    assert(tables && tables.stage.scrollWidth <= tables.stage.clientWidth + 1,
      scenario + ': wide previews must not create horizontal feature-stage overflow: ' + JSON.stringify(tables?.stage));
    for (const preview of tables.previews) {
      assert(preview.caption?.trim(), scenario + ': every real preview needs a caption.');
      assert(preview.headers.length > 0 && preview.headers.every((header) => header.scope === 'col'), scenario + ': preview headers need scope=col.');
      assert(preview.rows > 0 && preview.rows <= 10, scenario + ': preview rows must remain bounded at ten.');
    }
    assert(tables.exports.every((button) => button.named && button.svg), scenario + ': export controls need SVGs and accessible names.');
    for (const wrapper of tables.wrappers) {
      assert(wrapper.geometry && wrapper.geometry.width <= tables.stage.clientWidth + 1,
        scenario + ': horizontal preview wrapper must fit the feature-stage.');
      assert(wrapper.scrollHeight <= wrapper.clientHeight + 1,
        scenario + ': preview wrapper must not introduce another vertical scroll area.');
    }
  }
  assert.equal(state.unnamedButtons, 0, scenario + ': every rendered button needs an accessible name.');
  assert(state.controlCount > 0 && state.svgCount > 0, scenario + ': real renderer controls/SVG missing.');
  const { geometry: box, viewport } = state;
  assert(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.bottom <= viewport.height + 1,
    scenario + ': Workbench exceeds the actual viewport: ' + JSON.stringify({ box, viewport }));
  report.checks.push({ scenario, result: 'passed', controls: state.controlCount, svg: state.svgCount, viewport, geometry: box, statuses: state.statuses });
  return state;
}
async function checkTimeTemplateBottom() {
  const scrolling = await harness.evaluate(() => window.standardizationFixture.scrollTimeTemplateBottom());
  assert.deepEqual(scrolling.afterNativeScroll, scrolling.beforeNativeScroll, 'Only the Time Template feature-stage may scroll.');
  const state = await checkPanel('time-template-narrow-fr-bottom');
  const template = state.timeTemplate;
  const { copy, preview, stage } = template.geometry;
  assert.equal(template.copyEnabled, true, 'The valid local draft copy button must stay enabled at the bottom.');
  assert.equal(template.copyVisible, true, 'The copy button must be visible at the bottom.');
  assert(stage && copy && copy.width > 0 && copy.height > 0
    && copy.x >= Math.max(0, stage.x) - 1 && copy.y >= Math.max(0, stage.y) - 1
    && copy.x + copy.width <= Math.min(state.viewport.width, stage.x + stage.width) + 1
    && copy.bottom <= Math.min(state.viewport.height, stage.bottom) + 1,
    'Copy must be fully reachable in the useful stage viewport: ' + JSON.stringify({ copy, stage }));
  assert(preview && stage && Math.min(preview.bottom, stage.bottom, state.viewport.height) > Math.max(preview.y, stage.y, 0)
    && Math.min(preview.x + preview.width, stage.x + stage.width, state.viewport.width) > Math.max(preview.x, stage.x, 0),
    'The readonly preview must remain at least partially visible at the bottom: ' + JSON.stringify({ preview, stage }));
  assert(Math.abs(template.stageScrollTop - Math.max(0, template.stageScrollHeight - template.stageClientHeight)) <= 1,
    'The actual feature-stage scroll position must reach the bottom.');
  report.checks.push({ scenario: 'time-template-bottom-reachability', result: 'passed', geometry: template.geometry,
    scrollTop: template.stageScrollTop, nativeScroll: scrolling.afterNativeScroll });
  await capture('time-template-narrow-fr-bottom.png');
}
async function waitForVisibleTableState(expected) {
  const deadline = Date.now() + 10_000;
  let state;
  do {
    state = await harness.evaluate(() => window.standardizationFixture.state());
    if (state.visibleTables?.state === expected) return state;
    await new Promise((done) => setTimeout(done, 50));
  } while (Date.now() < deadline);
  throw new Error('Visible Table Exporter did not reach ' + expected + ': ' + JSON.stringify(state?.visibleTables));
}
async function checkVisibleTablesFilled(state) {
  const tables = state.visibleTables;
  assert.equal(tables.state, 'ready', 'Synthetic tables should be ready.');
  assert.equal(tables.previews.length, 2, 'Both synthetic source tables need real previews.');
  for (const [index, sourceCaption] of ['Synthetic order summary', 'Synthetic detail lines'].entries()) {
    assert(tables.previews[index].caption.includes(sourceCaption), 'Localized preview captions must retain the synthetic source caption.');
  }
  assert.deepEqual(tables.previews.map((preview) => preview.rows), [3, 10], 'The 24-row source must be previewed as ten rows.');
  assert.deepEqual(tables.previews.map((preview) => preview.headers.length), [2, 12]);
  assert(tables.exports.some((button) => !button.disabled), 'Ready tables must expose manual export actions.');
}
async function checkVisibleTablesBottom() {
  const scrolling = await harness.evaluate(() => window.standardizationFixture.scrollVisibleTablesBottom());
  assert.deepEqual(scrolling.afterNativeScroll, scrolling.beforeNativeScroll, 'Only the Visible Tables feature-stage may scroll.');
  const state = await checkPanel('visible-tables-narrow-fr-bottom');
  const tables = state.visibleTables;
  const useful = tables.stage.geometry;
  const lastPreview = tables.previews.at(-1)?.geometry;
  assert(useful && lastPreview && Math.min(lastPreview.bottom, useful.bottom, state.viewport.height) > Math.max(lastPreview.y, useful.y, 0),
    'The last table preview must remain at least partly visible at the stage bottom.');
  assert(Math.abs(tables.stage.scrollTop - Math.max(0, tables.stage.scrollHeight - tables.stage.clientHeight)) <= 1,
    'The real feature-stage must reach its bottom.');
  assert(tables.wrappers.some((wrapper) => wrapper.scrollWidth > wrapper.clientWidth), 'The wide synthetic table should use its own horizontal overflow.');
  report.checks.push({ scenario: 'visible-tables-bottom-reachability', result: 'passed', stage: tables.stage,
    wrappers: tables.wrappers, nativeScroll: scrolling.afterNativeScroll });
  await capture('visible-tables-narrow-fr-bottom.png');
}
async function checkVisibleTablesRefresh() {
  await harness.viewport(1180, 940);
  await harness.evaluate(() => window.standardizationFixture.language('en'));
  await harness.evaluate(() => window.standardizationFixture.mutateVisibleTableSource());
  await waitForVisibleTableState('stale-source');
  const stale = await checkPanel('visible-tables-stale-source');
  assert.equal(stale.visibleTables.fixtureSourceMutations, 1, 'Exactly one explicit synthetic source mutation is expected.');
  assert(stale.visibleTables.exports.length > 0 && stale.visibleTables.exports.every((button) => button.disabled),
    'Stale data must not remain exportable.');
  assert.deepEqual(stale.visibleTables.previews.map((preview) => preview.rows), [3, 10], 'Stale status must retain the displayed snapshot.');
  assert.equal(stale.visibleTables.previews[1].firstCell, 'Synthetic line 1', 'The old source value must remain until explicit refresh.');
  assert(!stale.visibleTables.previews.some((preview) => preview.text.includes('Synthetic line refreshed')),
    'Source changes must not silently recapture the preview.');
  await capture('visible-tables-stale-source.png');
  const retired = await harness.evaluate(() => window.standardizationFixture.refreshVisibleTables());
  await waitForVisibleTableState('ready');
  const refreshed = await checkPanel('visible-tables-explicit-refresh');
  await checkVisibleTablesFilled(refreshed);
  assert(refreshed.visibleTables.previews.some((preview) => preview.text.includes('Synthetic line refreshed')),
    'Explicit refresh must read the new synthetic source value.');
  assert.equal(refreshed.visibleTables.previews[1].firstCell, 'Synthetic line refreshed');
  assert.equal(retired.detachedCheckboxCount, 2, 'Both old per-table selection controls must be detached.');
  assert.equal(retired.detachedCopyCount, 2, 'Both old per-table copy controls must be detached.');
  assert.equal(retired.disabledOldCopyCount, 2, 'Both old per-table copy controls must also be disabled.');
  assert.deepEqual(retired.afterOldControl, retired.beforeOldControl, 'Detached old selection events must not change current selection or previews.');
  report.checks.push({ scenario: 'visible-tables-retired-controls', result: 'passed', retired });
  await capture('visible-tables-explicit-refresh.png');
}
async function closeAndCheck(scenario) {
  await harness.evaluate(() => window.standardizationFixture.close());
  const state = await harness.evaluate(() => window.standardizationFixture.state());
  assert(!state.mounted && state.scopeAborted, scenario + ': panel scope must close.');
  assert.equal(state.subscriptions, 0, scenario + ': native observer subscriptions leaked.');
  assert.equal(state.errors.length, 0, scenario + ': close raised an error.');
  report.checks.push({ scenario: scenario + '-cleanup', result: 'passed', subscriptions: state.subscriptions });
}
async function checkInline(scenario) {
  const state = await harness.evaluate(() => window.standardizationFixture.inlineState());
  assert(state.mounted && state.longPageHeight >= 2600, scenario + ': expected a mounted inline modal on the long synthetic page.');
  assert.equal(state.errors.length, 0, scenario + ': ' + state.errors.join('; '));
  assert.equal(state.deniedFetches, 0, scenario + ': no network attempt expected.');
  assert.equal(state.nativeActions, 0, scenario + ': no native action expected.');
  assert(state.nativeUnchanged, scenario + ': source markup changed.');
  assert.equal(state.unnamedButtons, 0, scenario + ': unnamed modal control.');
  assert(state.controlCount > 1 && state.svgCount > 0, scenario + ': expected actual modal controls.');
  assert(state.closeVisible, scenario + ': modal close button must be visible.');
  for (const [label, box] of [['host', state.hostGeometry], ['section', state.sectionGeometry], ['close', state.closeGeometry]]) {
    assert(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.y >= -1
      && box.x + box.width <= state.viewport.width + 1 && box.bottom <= state.viewport.height + 1,
    scenario + ': ' + label + ' exceeds the actual viewport: ' + JSON.stringify({ box, viewport: state.viewport }));
  }
  report.checks.push({ scenario, result: 'passed', viewport: state.viewport, host: state.hostGeometry, section: state.sectionGeometry, longPageHeight: state.longPageHeight });
}
try {
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
    plugins: [{ name: 'standardization-local-fixture', enforce: 'pre', resolveId(id) {
      if (id.endsWith('standardization-panels-fixture')) return '\0standardization-entry';
      if (id === 'virtual:standardization-workbench-style') return '\0standardization-style';
      if (id === 'wxt/browser') return '\0standardization-browser';
      if (id.endsWith('/ui-language-preference')) return '\0standardization-locale';
      if (id.endsWith('/ui-kit/workbench')) return '\0standardization-workbench';
    }, load(id) {
      if (id === '\0standardization-entry') return entry;
      if (id === '\0standardization-style') return workbenchStyleModule;
      if (id === '\0standardization-browser') return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},storage:{local:{
        get:async(keys)=>{const all=globalThis.standardizationStore??{}; return Object.fromEntries((keys==null?Object.keys(all):Array.isArray(keys)?keys:[keys]).map(key=>[key,all[key]]));},
        set:async(value)=>{Object.assign(globalThis.standardizationStore,value);}}}};`;
      if (id === '\0standardization-locale') return "export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};";
      if (id === '\0standardization-workbench') return 'export const openWorkbench=()=>{};';
    } }],
    build: { outDir: bundleDirectory, emptyOutDir: false, lib: { entry: 'standardization-panels-fixture', formats: ['iife'], name: 'StandardizationFixture', fileName: () => 'fixture.js' } },
  });
  const bundle = readFileSync(join(bundleDirectory, 'fixture.js'));
  report.fixtureBundleFingerprint = fingerprintPaths(directory, ['bundle/fixture.js']);
  server = createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405); response.end(); return; }
    if (request.url === '/fixture.js') { response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); response.end(bundle); return; }
    if (request.url !== '/fixture') { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'" });
    response.end('<!doctype html><html lang="en"><head><title>Standardization synthetic fixture</title><style>body{margin:0;font:14px Arial;background:#f6f5f3}header{height:96px;background:#fff;padding:16px;box-sizing:border-box}</style></head><body><header>Synthetic page / no account<br><input aria-label="Untouched native sentinel" value="Native value unchanged"></header><script src="/fixture.js"></script></body></html>');
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  harness = await startBrowser();
  await harness.navigate(`http://127.0.0.1:${server.address().port}/fixture`);
  const deadline = Date.now() + 10_000;
  while (!await harness.evaluate(() => window.standardizationFixtureReady === true)) {
    if (Date.now() >= deadline) throw new Error('Fixture initialization exceeded 10 seconds.');
    await new Promise((done) => setTimeout(done, 50));
  }
  const panelScenarios = selectedScenario ? [selectedScenario] : ['rest', 'bom', 'dashboard', 'folders', 'recent', 'timesheet', 'time-template', 'visible-tables'];
  for (const tool of panelScenarios) {
    await harness.viewport(1180, 940);
    await harness.evaluate(() => window.standardizationFixture.language('en'));
    await harness.evaluate((tool) => window.standardizationFixture.mount(tool, false), tool);
    const english = await checkPanel(tool + '-desktop-en');
    if (tool === 'time-template') {
      await harness.evaluate(() => window.standardizationFixture.editTimeTemplateDraft());
      const edited = await checkPanel(tool + '-local-draft-only');
      assert.equal(edited.timeTemplate.hours, '7.5');
      assert.equal(edited.timeTemplate.billable, false);
      assert.equal(edited.timeTemplate.memo, 'Synthetic local draft / manually reviewed');
      assert(edited.timeTemplate.preview?.includes(edited.timeTemplate.memo), 'Time template preview must reflect the edited local draft.');
    }
    if (tool === 'visible-tables') {
      await checkVisibleTablesFilled(english);
      await harness.evaluate(() => window.standardizationFixture.selectVisibleTableDetails());
      const selected = await checkPanel('visible-tables-local-selection');
      assert.deepEqual(selected.visibleTables.selection.map((item) => item.checked), [false, true]);
    }
    await capture(tool + '-desktop-en.png');
    await harness.evaluate(() => window.standardizationFixture.language('fr'));
    await harness.viewport(390, 700); await settled();
    const french = await checkPanel(tool + '-narrow-fr');
    assert.notEqual(french.text, english.text, tool + ': changing locale must update panel labels.');
    if (tool === 'time-template') {
      assert.equal(french.timeTemplate.hours, '7.5', 'Locale change must preserve the local hours draft.');
      assert.equal(french.timeTemplate.billable, false, 'Locale change must preserve the local billable draft.');
      assert.equal(french.timeTemplate.memo, 'Synthetic local draft / manually reviewed', 'Locale change must preserve the local memo draft.');
    }
    if (tool === 'visible-tables') {
      assert.deepEqual(french.visibleTables.selection.map((item) => item.checked), [false, true], 'Locale change must retain table selection.');
      assert(french.visibleTables.selectionNodesPreserved && french.visibleTables.previewNodesPreserved,
        'Locale change must preserve the real selection and preview nodes.');
      await checkVisibleTablesFilled(french);
    }
    await capture(tool + '-narrow-fr.png');
    if (tool === 'time-template') await checkTimeTemplateBottom();
    if (tool === 'visible-tables') { await checkVisibleTablesBottom(); await checkVisibleTablesRefresh(); }
    await closeAndCheck(tool + '-filled');
    await harness.viewport(1180, 940);
    await harness.evaluate(() => window.standardizationFixture.language('en'));
    await harness.evaluate((tool) => window.standardizationFixture.mount(tool, true), tool);
    const empty = await checkPanel(tool + '-empty-en');
    if (tool === 'visible-tables') {
      assert.equal(empty.visibleTables.state, 'empty');
      assert.equal(empty.visibleTables.previews.length, 0);
      assert(empty.visibleTables.exports.every((button) => button.disabled), 'Empty source must not be exportable.');
    }
    await capture(tool + '-empty-en.png');
    await closeAndCheck(tool + '-empty');
    if (tool === 'visible-tables') {
      await harness.evaluate(() => window.standardizationFixture.mount('visible-tables', false, true));
      const unsupported = await checkPanel('visible-tables-unsupported-en');
      assert.equal(unsupported.visibleTables.state, 'unsupported');
      assert.equal(unsupported.visibleTables.previews.length, 0, 'Non-NetSuite source must not become a valid table capture.');
      assert(unsupported.visibleTables.exports.every((button) => button.disabled));
      await capture('visible-tables-unsupported-en.png');
      await closeAndCheck('visible-tables-unsupported');
    }
  }
  for (const tool of selectedScenario ? [] : ['rest', 'bom']) {
    await harness.viewport(1180, 940);
    await harness.evaluate(() => window.standardizationFixture.language('en'));
    await harness.evaluate((tool) => window.standardizationFixture.mountInline(tool), tool);
    await checkInline(tool + '-inline-desktop-en'); await capture(tool + '-inline-desktop-en.png');
    await harness.viewport(390, 700);
    await harness.evaluate(() => window.standardizationFixture.language('fr'));
    await settled();
    await checkInline(tool + '-inline-narrow-fr'); await capture(tool + '-inline-narrow-fr.png');
    const cleanup = await harness.evaluate(() => window.standardizationFixture.closeInline());
    for (const [phase, state] of Object.entries(cleanup)) {
      assert(!state.mounted && state.claims === 0 && state.subscriptions === 0 && state.errors.length === 0,
        tool + ': modal cleanup failed during ' + phase + ': ' + JSON.stringify(state));
    }
    assert(cleanup.afterScopeClose.scopeAborted, tool + ': modal parent scope did not close.');
    report.checks.push({ scenario: tool + '-inline-close', result: 'passed', cleanup });
  }
  assert.deepEqual(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during qualification; rerun against stable sources.');
  assert.deepEqual(fingerprintPaths(process.cwd(), fixtureFiles), report.fixtureFingerprint, 'Fixture changed during qualification.');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = String(error?.stack ?? error); process.exitCode = 1;
  if (harness) { try { await capture('failure.png'); } catch { /* Original error remains primary. */ } }
} finally {
  try { await harness?.close(); } catch (error) { report.closeError = String(error); report.result = 'failed'; process.exitCode = 1; }
  if (server) await new Promise((done) => server.close(done));
  report.preservedOutputAfter = preservedOutputPaths.length ? fingerprintPaths(process.cwd(), preservedOutputPaths) : null;
  try { assert.deepEqual(report.preservedOutputAfter, preservedOutputFingerprint, 'Existing extension outputs changed.'); }
  catch (error) { report.outputError = String(error); report.result = 'failed'; process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ result: report.result, checks: report.checks.length, screenshots: report.screenshots.length, directory, error: report.error ?? report.outputError ?? report.closeError ?? null }, null, 2));
}
