// Isolated browser-source regression harness. Never connects to a NetSuite account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';
import { resolveQualificationReportDirectory, resolveQualificationReportRoot } from './qualified-output-root.mjs';

const [browserName, ...args] = process.argv.slice(2);
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Use: node tools/browser-integration-reporting.mjs chrome|firefox [--report-root <directory>]');
let reportRootValue = '.local/qualification/integration-log-reporting-fix';
let hasReportRoot = false;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] !== '--report-root') throw new Error('Unknown argument: ' + args[index]);
  if (hasReportRoot) throw new Error('--report-root may only be provided once.');
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error('--report-root requires a directory path.');
  reportRootValue = value; hasReportRoot = true; index += 1;
}
const reportRoot = resolveQualificationReportRoot(reportRootValue);
const directory = resolveQualificationReportDirectory(reportRoot, browserName + '-components');
const bundleDirectory = resolveQualificationReportDirectory(directory, 'bundle');
const fixtureFiles = ['tools/browser-integration-reporting.mjs', 'tools/qualified-output-root.mjs', 'tests/fixtures/integration-reporting-browser-entry.ts', 'tests/fixtures/integration-reporting-browser-entry.md'];
const sourcePath = (path) => JSON.stringify(resolve(path).replaceAll('\\', '/'));
// Extract only the current CSS return expression, never import the live Workbench
// implementation. Any additional statement, substitution or changed shape fails closed.
const workbenchSourcePath = 'src/core/ui-kit/workbench.tsx';
const workbenchSource = ts.createSourceFile(workbenchSourcePath, readFileSync(workbenchSourcePath, 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const styleFunctions = workbenchSource.statements.filter((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'getStyleText');
assert.equal(styleFunctions.length, 1, 'Expected one Workbench getStyleText function.');
const styleFunction = styleFunctions[0];
assert.equal(styleFunction.parameters.length, 0, 'Workbench stylesheet extraction requires a parameter-free function.');
assert.equal(styleFunction.body?.statements.length, 1, 'Workbench stylesheet extraction permits only its return statement.');
const styleReturn = styleFunction.body.statements[0];
assert(ts.isReturnStatement(styleReturn) && styleReturn.expression && ts.isTemplateExpression(styleReturn.expression), 'Expected a Workbench CSS template return.');
const styleTemplate = styleReturn.expression;
assert.equal(styleTemplate.head.text, '', 'Expected the shared primitives first in Workbench CSS.');
assert.equal(styleTemplate.templateSpans.length, 1, 'Unreviewed Workbench stylesheet substitution.');
assert(ts.isIdentifier(styleTemplate.templateSpans[0].expression) && styleTemplate.templateSpans[0].expression.text === 'redwoodPrimitiveCss', 'Only shared Redwood primitives may be interpolated.');
const workbenchStyleModule = `import { redwoodPrimitiveCss } from ${sourcePath('src/core/ui-kit/redwood-primitives.ts')};
  export const workbenchFixtureCss = ${styleTemplate.getText(workbenchSource)};`;
const preservedOutputPaths = ['.output/chrome-mv3', '.output/firefox-mv2', '.output/chrome-mv3-internal-staging', '.output/firefox-mv2-internal-staging'].filter(existsSync);
const preservedOutput = preservedOutputPaths.length ? fingerprintPaths(process.cwd(), preservedOutputPaths) : null;
mkdirSync(directory, { recursive: true });
const report = {
  schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-component-fixture',
  reportRoot: reportRootValue,
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), fixtureFiles),
  workbenchStylesheetSourceFingerprint: fingerprintPaths(process.cwd(), [workbenchSourcePath]),
  preservedOutputPaths, preservedOutputFingerprint: preservedOutput, startedAt: new Date().toISOString(), checks: [], screenshots: [],
  limitations: [
    'Synthetic source bundle in disposable unauthenticated browser profiles; not an installed extension or live NetSuite UAT.',
    'The actual renderer, reader, native-header parser, escaped machine decoder, transport validation, lifecycle, adapter, UI kit and EN/FR dictionaries run.',
    'fetch is intercepted in full; only exact synthetic integration list/record/native bootstrap/machine requests resolve, with base record and bootstrap required before ranges. No network request is forwarded.',
    'Workbench mounting is synthetic but its exact current getStyleText CSS runs inside the same ShadowRoot with workbench/feature-stage ancestry. Component mode removes shell geometry; opt-in viewport tests restore it around representative compact shell markup and a synthetic 96px native navigation band. Browser i18n discovery and preference persistence are explicit mocks; native clipboard, downloads and account permissions are not exercised.',
    'A real inert Document (location=null) and an explicit synthetic HTTPS context exercise the existing adapter URL fallback; localhost UI is not a native NetSuite document.',
    'Panel opening and integration selection start approved automatic reads; explicit refresh actions use browser driver controls. Select changes use synthetic DOM change events. No native NetSuite action is invoked.',
    'Header schemas and responses are synthetic regressions, not evidence of exhaustive service/role/account or native JET compatibility.',
  ],
};
const entry = `import { initializeIntegrationReportingFixture } from ${sourcePath('tests/fixtures/integration-reporting-browser-entry.ts')};
  import { workbenchFixtureCss } from 'virtual:integration-reporting-workbench-style';
  initializeIntegrationReportingFixture(workbenchFixtureCss).then(()=>{window.integrationReportingFixtureReady=true;});`;
await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'integration-reporting-local-fixture', enforce: 'pre', resolveId(id) {
    if (id.endsWith('integration-reporting-fixture')) return '\0integration-reporting-entry';
    if (id === 'virtual:integration-reporting-workbench-style') return '\0integration-reporting-workbench-style';
    if (id === 'wxt/browser') return '\0integration-reporting-browser';
    if (id.endsWith('/ui-language-preference')) return '\0integration-reporting-locale';
    if (id.endsWith('/ui-kit/workbench')) return '\0integration-reporting-workbench';
  }, load(id) {
    if (id === '\0integration-reporting-entry') return entry;
    if (id === '\0integration-reporting-workbench-style') return workbenchStyleModule;
    if (id === '\0integration-reporting-browser') return "export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};";
    if (id === '\0integration-reporting-locale') return "export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};";
    if (id === '\0integration-reporting-workbench') return 'export const openWorkbench=()=>{};';
  } }],
  build: { outDir: bundleDirectory, emptyOutDir: false,
    lib: { entry: 'integration-reporting-fixture', formats: ['iife'], name: 'IntegrationReportingFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
report.fixtureBundleFingerprint = fingerprintPaths(directory, ['bundle/fixture.js']);
const server = createServer((request, response) => {
  if (request.method !== 'GET') { response.writeHead(405); response.end(); return; }
  if (request.url === '/fixture.js') { response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); response.end(bundle); return; }
  if (request.url !== '/fixture') { response.writeHead(404); response.end(); return; }
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'",
  });
  response.end('<!doctype html><html lang="en"><head><title>Integration reporting synthetic fixture</title><style>'
    + '.fixture-page{font:16px Arial;margin:24px;background:#fbf9f8;color:#312d2a}.fixture-page h1{font-size:24px}.fixture-page #fixture-note{margin-bottom:24px}'
    + '</style></head><body class="fixture-page"><h1>Integration Log Reporting</h1><p id="fixture-note">Synthetic source fixture — no account, no request forwarding.</p>'
    + '<input id="native-sentinel" aria-label="Synthetic untouched native input" value="Native value unchanged"><script src="/fixture.js"></script></body></html>');
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${server.address().port}`;
let harness;
async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true });
    const page = await browser.newPage({ viewport: { width: 1180, height: 940 } });
    report.browserVersion = browser.version();
    return {
      navigate: (url) => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg),
      click: (selector) => page.locator(selector).click(), fill: (selector, value) => page.locator(selector).fill(value),
      pointer: async (x, y, click = false) => { await page.mouse.move(x, y); if (click) await page.mouse.click(x, y); },
      press: (selector, key) => page.locator(selector).press(key),
      reducedMotion: (reduced) => page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' }),
      viewport: (width, height = 940) => page.setViewportSize({ width, height }),
      screenshot: (name) => page.screenshot({ path: join(directory, name), caret: 'initial' }), close: () => browser.close(),
    };
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  await driver.manage().window().setRect({ width: 1180, height: 1040 });
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  const find = (selector) => driver.executeScript((value) => window.integrationReportingFixture.find(value), selector);
  return {
    navigate: (url) => driver.get(url), evaluate: (fn, arg) => driver.executeScript(fn, arg),
    reducedMotion: (reduced) => driver.executeScript((reduced) => window.integrationReportingFixture.reducedMotionForFixture(reduced), reduced),
    click: async (selector) => (await find(selector)).click(),
    pointer: async (x, y, click = false) => {
      const actions = driver.actions({ async: true }).move({ origin: 'viewport', x: Math.round(x), y: Math.round(y) });
      if (click) actions.click();
      await actions.perform();
    },
    press: async (selector, key) => {
      const button = await find(selector); const before = await button.getAttribute('aria-expanded');
      await button.sendKeys(key === 'Space' ? Key.SPACE : Key.ENTER);
      const inactive = await driver.executeScript(() => !document.hasFocus());
      if (inactive && before !== null && await button.getAttribute('aria-expanded') === before) {
        report.keyboardFocusChecks ??= [];
        report.keyboardFocusChecks.push({ selector, result: 'blocked-inactive-window', activation: 'not-delivered' });
        // Continue the remaining mouse/state/lifecycle checks, but this scenario
        // and the overall report stay partial. Never count this as keyboard UAT.
        await button.click();
      }
    },
    fill: async (selector, value) => {
      const element = await find(selector);
      // GeckoDriver.clear can empty the DOM value without delivering input.
      // Use ordinary editing keys so clearing exercises the real filter listener.
      await element.sendKeys(Key.CONTROL, 'a', Key.NULL, Key.BACK_SPACE);
      if (value) await element.sendKeys(value);
    },
    viewport: async (width, height = 940) => {
      const chromeHeight = await driver.executeScript(() => outerHeight - innerHeight);
      await driver.manage().window().setRect({ width, height: height + chromeHeight });
    },
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'), close: () => driver.quit(),
  };
}
async function waitFor(predicate) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) { if (await harness.evaluate(predicate)) return; await new Promise((done) => setTimeout(done, 50)); }
  throw new Error('Integration fixture did not settle within 10 seconds.');
}
async function capture(name) {
  report.screenshots.push({ name, viewport: await harness.evaluate(() => ({ width: innerWidth, height: innerHeight, devicePixelRatio })) });
  await harness.screenshot(name);
}
const idSelector = '[data-testid="integration-report-id"]';
const serviceSelector = '[data-testid="integration-report-service"]';
const filterSelector = '[data-testid="integration-report-filter"]';
async function select(selector, value) {
  await harness.evaluate(({ selector, value }) => {
    const control = window.integrationReportingFixture.find(selector);
    if (!(control instanceof HTMLSelectElement) || ![...control.options].some((option) => option.value === value)) throw new Error('Missing synthetic select option: ' + value);
    control.value = value; control.dispatchEvent(new Event('change', { bubbles: true }));
  }, { selector, value });
}
async function open(page = 'record', network = 'success') {
  await harness.navigate(base + '/fixture');
  await waitFor(() => window.integrationReportingFixtureReady === true);
  await harness.evaluate(({ page, network }) => window.integrationReportingFixture.mount(page, { network }), { page, network });
}
async function settled() {
  await waitFor(() => window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]')?.getAttribute('aria-busy') === 'false');
}
async function layoutSettled() {
  await harness.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function longShell() {
  await harness.viewport(1180, 940); await open('record', 'long'); await settled();
  await harness.evaluate(() => window.integrationReportingFixture.shellLayout()); await layoutSettled();
}
async function scrollService(service, position = 'middle', horizontal = 0) {
  await harness.evaluate(({ service, position, horizontal }) => {
    const stage = window.integrationReportingFixture.find('.feature-stage');
    const table = window.integrationReportingFixture.find('[data-service="' + service + '"] .nsp-integration-table');
    const scroll = table.closest('.nsp-integration-scroll');
    const stageTop = stage.getBoundingClientRect().top + stage.clientTop;
    const tableTop = stage.scrollTop + table.getBoundingClientRect().top - stageTop;
    const headerHeight = table.tHead.getBoundingClientRect().height;
    const offset = position === 'middle' ? table.getBoundingClientRect().height / 2
      : position === 'bottom' ? table.getBoundingClientRect().height - headerHeight / 2 : 0;
    stage.scrollTop = position === 'start' ? 0 : tableTop + offset;
    scroll.scrollLeft = horizontal;
  }, { service, position, horizontal });
  await layoutSettled();
}
async function headerGeometry(service) {
  return harness.evaluate((service) => {
    const fixture = window.integrationReportingFixture;
    const stage = fixture.find('.feature-stage');
    const table = fixture.find('[data-service="' + service + '"] .nsp-integration-table');
    const head = table.tHead; const headRect = head.getBoundingClientRect(); const tableRect = table.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect(); const scroll = table.closest('.nsp-integration-scroll');
    const saved = window.integrationFixtureHeaders?.find((entry) => entry.service === service);
    const expectedTop = Math.max(tableRect.top, Math.min(stageRect.top + stage.clientTop, tableRect.bottom - headRect.height));
    return { service, top: headRect.top, bottom: headRect.bottom, height: headRect.height, expectedTop,
      tableTop: tableRect.top, tableBottom: tableRect.bottom, stageTop: stageRect.top + stage.clientTop,
      stageScrollTop: stage.scrollTop, horizontal: scroll.scrollLeft, headerCount: table.querySelectorAll('thead').length,
      original: !saved || (saved.table === table && saved.head === head && saved.th === head.querySelector('th') && saved.button === head.querySelector('button')),
      cells: [...head.querySelectorAll('th')].map((cell, index) => {
        const header = cell.getBoundingClientRect(); const body = table.tBodies[0].rows[0]?.cells[index]?.getBoundingClientRect();
        return { left: header.left, width: header.width, bodyLeft: body?.left, bodyWidth: body?.width };
      }) };
  }, service);
}
async function assertTrackedHeader(service, state, requireOriginal = true) {
  const geometry = await headerGeometry(service);
  assert.equal(geometry.headerCount, 1, 'Tracking must use the actual semantic thead without a duplicate.');
  if (requireOriginal) assert(geometry.original, 'Scrolling must retain the original table, thead, cells and buttons.');
  assert(Math.abs(geometry.top - geometry.expectedTop) <= 2, 'Header must clamp to its table and stage: ' + JSON.stringify(geometry));
  for (const cell of geometry.cells) {
    assert(Math.abs(cell.left - cell.bodyLeft) <= 2 && Math.abs(cell.width - cell.bodyWidth) <= 2, 'Header cells must remain aligned with the real body after horizontal scrolling.');
  }
  report.trackedHeaders ??= []; report.trackedHeaders.push({ state, ...geometry });
  return geometry;
}
async function load() {
  await harness.click('[data-testid="integration-report-load"]');
  await settled();
}
const transparent = (color) => {
  const components = color.match(/[\d.]+/g)?.map(Number);
  return color === 'transparent' || (components?.length === 4 && components[3] === 0);
};
const luminance = (color) => {
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  assert.equal(channels?.length, 3, 'Expected an RGB computed color: ' + color);
  return channels.map((channel) => { const value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; })
    .reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);
};
async function assertCompactHostAppearance() {
  const appearance = await harness.evaluate(() => {
    const root = window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]');
    const load = root.querySelector('[data-testid="integration-report-load"]');
    const style = getComputedStyle(load);
    return {
      primary: { background: style.backgroundColor, color: style.color },
      tableOffset: root.querySelector('.nsp-integration-table').getBoundingClientRect().top - root.getBoundingClientRect().top,
      ghosts: [...root.querySelectorAll('.nsp-rds-button[data-variant="ghost"]')].map((button) => {
        const computed = getComputedStyle(button);
        return { name: button.getAttribute('aria-label') || button.textContent, background: computed.backgroundColor,
          accordion: button.classList.contains('nsp-integration-accordion'),
          sides: ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({ side, width: computed['border' + side + 'Width'],
            style: computed['border' + side + 'Style'], color: computed['border' + side + 'Color'] })) };
      }),
    };
  });
  assert(appearance.ghosts.length > 4, 'Exercise service accordions, show-empty and multiple column sort controls.');
  for (const button of appearance.ghosts) {
    assert(transparent(button.background), 'Ghost background must remain transparent under Workbench CSS: ' + button.name);
    for (const side of button.sides) {
      if (button.accordion && side.side === 'Bottom') continue;
      assert(parseFloat(side.width) === 0 || side.style === 'none' || transparent(side.color), 'Unexpected ghost border on ' + button.name + ' / ' + side.side);
    }
  }
  const background = luminance(appearance.primary.background); const foreground = luminance(appearance.primary.color);
  assert(background < 0.2, 'Load logs must retain its dark primary background under Workbench CSS.');
  assert((Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05) >= 4.5, 'Load logs must retain readable primary text contrast.');
  assert(appearance.tableOffset >= 0 && appearance.tableOffset <= 360, 'Loaded table should begin within 360px of the desktop panel top; got ' + appearance.tableOffset);
  report.compactLayout = { tableOffset: appearance.tableOffset, maximumTableOffset: 360 };
}
async function assertSortArrowAlignment(state) {
  const tables = await harness.evaluate(() => {
    const root = window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]');
    return [...root.querySelectorAll('.nsp-integration-table')].filter((table) => !table.closest('[hidden]')).map((table) =>
      [...table.querySelectorAll('th')].filter((cell) => cell.querySelector('.nsp-integration-sort')).map((cell) => {
        const arrow = cell.querySelector('.nsp-integration-sort > svg');
        const label = cell.querySelector('[data-nsp-button-label]');
        const headerRect = cell.getBoundingClientRect(); const arrowRect = arrow.getBoundingClientRect();
        const labelRect = label.getBoundingClientRect();
        return { label: label.textContent, direction: cell.getAttribute('aria-sort'),
          centerY: arrowRect.top + arrowRect.height / 2,
          centerOffset: arrowRect.top + arrowRect.height / 2 - (headerRect.top + headerRect.height / 2),
          rightInset: headerRect.right - arrowRect.right, expectedInset: parseFloat(getComputedStyle(cell).paddingRight),
          labelGap: arrowRect.left - labelRect.right, iconWidth: arrowRect.width,
          decorative: arrow.getAttribute('aria-hidden') === 'true',
          wrapped: labelRect.height > parseFloat(getComputedStyle(label).lineHeight) * 1.5 };
      }));
  });
  assert(tables.length > 0 && tables.every((columns) => columns.length > 1), 'Expected populated sortable tables.');
  const columns = tables.flat();
  assert(columns.some((column) => column.wrapped) && columns.some((column) => !column.wrapped), 'Exercise both wrapped and single-line headers.');
  for (const table of tables) for (const column of table) {
    assert(column.decorative && column.iconWidth > 0, 'Sort arrows must remain decorative SVGs.');
    assert(Math.abs(column.centerY - table[0].centerY) <= 1, 'Arrows must share one row center: ' + JSON.stringify(column));
    assert(Math.abs(column.centerOffset) <= 1, 'Arrow must center against the cell, not its label: ' + JSON.stringify(column));
    assert(Math.abs(column.rightInset - column.expectedInset) <= 1, 'Arrow must stay at the right cell inset: ' + JSON.stringify(column));
    assert(column.labelGap >= 4, 'Wrapped labels must leave room for the arrow: ' + JSON.stringify(column));
  }
  report.sortArrowAlignment ??= [];
  report.sortArrowAlignment.push({ state, tables });
}
async function assertKeyboardFocus(selector) {
  const focus = await harness.evaluate((selector) => {
    const button = window.integrationReportingFixture.find(selector); const style = getComputedStyle(button);
    return { active: button.getRootNode().activeElement === button, visible: button.matches(':focus-visible'),
      documentFocused: document.hasFocus(), focused: button.matches(':focus'),
      outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, outlineColor: style.outlineColor };
  }, selector);
  assert(focus.active, 'Keyboard navigation must focus the target control.');
  report.keyboardFocusChecks ??= [];
  if (!focus.documentFocused) {
    // Windows headless Firefox can keep its document inactive despite Tab and
    // window activation. Do not certify an invisible ring or change production
    // styles to simulate it; retain an explicit incomplete visual qualification.
    report.keyboardFocusChecks.push({ selector, result: 'blocked-inactive-window', ...focus });
    return;
  }
  assert(focus.focused && focus.outlineStyle !== 'none' && parseFloat(focus.outlineWidth) >= 2 && !transparent(focus.outlineColor),
    'Keyboard focus must stay visible with the real Workbench cascade: ' + selector + ' ' + JSON.stringify(focus));
  report.keyboardFocusChecks.push({ selector, result: 'passed', ...focus });
}
async function assertFullHeaderInteraction(key) {
  const selector = '[data-sort-machine="mcpwslog"][data-sort-key="' + key + '"]';
  const point = await harness.evaluate((selector) => {
    const button = window.integrationReportingFixture.find(selector); const cell = button.closest('th');
    const rect = cell.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.bottom - 6 };
  }, selector);
  await harness.pointer(point.x, point.y);
  const hovered = await harness.evaluate(({ selector, point }) => {
    const button = window.integrationReportingFixture.find(selector); const cell = button.closest('th');
    const hit = button.getRootNode().elementFromPoint(point.x, point.y);
    const style = getComputedStyle(cell); const hitArea = getComputedStyle(button, '::before');
    return { ownsHit: hit === button || button.contains(hit), buttonHover: button.matches(':hover'),
      cellShadow: style.boxShadow, buttonShadow: getComputedStyle(button).boxShadow,
      hitAreaHeight: parseFloat(hitArea.height), cellHeight: cell.getBoundingClientRect().height };
  }, { selector, point });
  assert(hovered.ownsHit && hovered.buttonHover, 'The bottom of a short header must belong to its sort action: ' + key);
  assert(hovered.cellShadow !== 'none' && hovered.buttonShadow === 'none', 'Hover must paint the full cell, not only the label-height button.');
  assert(hovered.hitAreaHeight >= hovered.cellHeight - 1, 'Sort hit area must stretch to the complete header height.');
  await capture('integration-header-' + key + '-hover.png');
  await harness.pointer(point.x, point.y, true);
  const focus = await harness.evaluate((selector) => {
    const button = window.integrationReportingFixture.find(selector); const cell = button.closest('th');
    const style = getComputedStyle(cell); const rect = cell.getBoundingClientRect();
    const scroll = cell.closest('.nsp-integration-scroll').getBoundingClientRect();
    return { active: button.getRootNode().activeElement === button, focused: button.matches(':focus'), documentFocused: document.hasFocus(),
      direction: cell.getAttribute('aria-sort'), outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth),
      outlineOffset: parseFloat(style.outlineOffset), outlineColor: style.outlineColor, top: rect.top, scrollTop: scroll.top };
  }, selector);
  assert(focus.active && focus.direction === 'ascending', 'Bottom-cell click must sort and retain focus.');
  if (focus.documentFocused) {
    assert(focus.focused && focus.outlineStyle === 'solid' && focus.outlineWidth >= 2 && !transparent(focus.outlineColor), 'Full-cell focus ring must be visible.');
    assert(focus.outlineOffset <= -focus.outlineWidth && focus.top >= focus.scrollTop - 1, 'The complete focus outline must stay inside the scroll boundary.');
  } else {
    report.keyboardFocusChecks ??= [];
    report.keyboardFocusChecks.push({ selector, result: 'blocked-inactive-window', ...focus });
  }
  report.headerInteraction ??= []; report.headerInteraction.push({ key, hovered, focus });
  await capture('integration-header-' + key + '-focus.png');
}
async function assertVisibleWarning(selector, expected) {
  const warning = await harness.evaluate(({ selector, expected }) => {
    const element = window.integrationReportingFixture.find(selector);
    if (!element || !element.textContent.includes(expected)) return false;
    const rect = element.getBoundingClientRect(); const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && !element.closest('[hidden]') && style.visibility !== 'hidden' && style.display !== 'none';
  }, { selector, expected });
  assert(warning, 'Expected a visible warning: ' + expected);
}
async function assertWorkbenchViewport(width, height, expanded) {
  await harness.viewport(width, height);
  await harness.evaluate((expanded) => window.integrationReportingFixture.shellLayout(expanded), expanded);
  const geometry = await harness.evaluate(() => {
    const fixture = window.integrationReportingFixture;
    const host = document.getElementById('integration-reporting-fixture');
    const workbench = fixture.find('.workbench'); const header = fixture.find('.workbench-header');
    const footer = fixture.find('.workbench > footer'); const close = fixture.find('.workbench-header .icon-button');
    const rect = (element) => { const box = element.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height, width: box.width }; };
    const closeRect = close.getBoundingClientRect();
    const hit = document.elementFromPoint(closeRect.left + closeRect.width / 2, closeRect.top + closeRect.height / 2);
    const nativeNavigation = document.getElementById('integration-reporting-fixture-native-nav');
    const before = { viewport: { width: innerWidth, height: innerHeight }, workbench: rect(workbench), header: rect(header),
      nativeNavigation: rect(nativeNavigation), nativeOnTop: document.elementFromPoint(24, 24) === nativeNavigation,
      footer: rect(footer), close: rect(close), closeUnobscured: hit === host, hostLayer: getComputedStyle(host).zIndex,
      shellOverflow: getComputedStyle(workbench).overflowY };
    workbench.scrollTop = workbench.scrollHeight;
    const footerAtEnd = rect(footer);
    workbench.scrollTop = 0;
    return { ...before, footerAtEnd, rows: fixture.state().rows, filter: fixture.find('[data-testid="integration-report-filter"]').value };
  });
  const { workbench, header, footerAtEnd, close, viewport } = geometry;
  assert(geometry.nativeOnTop && geometry.nativeNavigation.bottom === 96, 'Exercise a real higher-stacking mock native navigation band.');
  assert(workbench.top >= 112 - 1, 'Workbench must clear the synthetic 96px native navigation plus its breathing room.');
  assert(workbench.bottom <= viewport.height - 7 && workbench.left >= 7 && workbench.right <= viewport.width - 7, 'The full shell must fit the available viewport.');
  assert(header.top >= workbench.top && close.top >= header.top && close.bottom <= workbench.bottom && geometry.closeUnobscured, 'Header/close must be visible and unobscured by native navigation.');
  assert(footerAtEnd.bottom <= workbench.bottom + 1 && footerAtEnd.top >= workbench.top, 'The footer must be reachable inside the shell, including short-window scrolling.');
  if (viewport.height > 1150 && !expanded) assert(Math.abs(workbench.top - (viewport.height - workbench.height) / 2) <= 1, 'Large-screen centering must remain unchanged.');
  assert(Number(geometry.hostLayer) <= 99, 'Never move the shell above the native menu layer.');
  assert.equal(geometry.rows, 2); assert.equal(geometry.filter, 'tools/call');
  report.workbenchViewports ??= []; report.workbenchViewports.push({ requested: { width, height, expanded }, ...geometry });
  await capture('workbench-' + width + 'x' + height + (expanded ? '-expanded' : '') + '.png');
}
async function check(name, run) {
  const blockedBefore = report.keyboardFocusChecks?.filter((check) => check.result === 'blocked-inactive-window').length ?? 0;
  try {
    await run();
    const calls = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(calls.errors, []); assert.equal(calls.unexpectedRequests, 0);
    assert(calls.requests.every((request) => request.method === 'GET'));
    assert.equal(await harness.evaluate(() => window.integrationFixtureServerCodeExecuted), false);
    assert.equal(await harness.evaluate(() => document.getElementById('native-sentinel').value), 'Native value unchanged');
    const legacy = await harness.evaluate(() => window.integrationReportingFixture.legacyButton());
    if (legacy.after) {
      assert.deepEqual(legacy.after, legacy.before, 'Module styles must not alter the sibling Workbench button.');
      assert.equal(legacy.after.borderTopWidth, '1px', 'The real legacy Workbench button border must be present.');
      assert(!transparent(legacy.after.borderTopColor) && !transparent(legacy.after.backgroundColor), 'The sibling must exercise actual legacy button chrome.');
    }
    const blockedAfter = report.keyboardFocusChecks?.filter((check) => check.result === 'blocked-inactive-window').length ?? 0;
    const result = blockedAfter > blockedBefore ? 'partial' : 'passed';
    report.checks.push({ name, result }); console.log(`${result.toUpperCase()} ${browserName}: ${name}`);
  } catch (error) { report.checks.push({ name, result: 'failed', message: String(error) }); throw error; }
}
try {
  harness = await startBrowser();
  await check('Record opening starts list and logs independently; list completion and refresh preserve the selected report', async () => {
    await open('record', 'defer-list');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').tagName), 'SELECT');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').value), '42');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').selectedOptions[0].textContent), 'Synthetic Order Bridge (#42)');
    await waitFor(() => window.integrationReportingFixture.state().rows === 2
      && window.integrationReportingFixture.find('[data-testid="integration-report-status"]').getAttribute('aria-busy') === 'false');
    const automatic = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(automatic.requests.map((request) => request.kind).sort(), ['bootstrap', 'list', 'record']);
    assert.deepEqual(automatic.pendingReads, [{ kind: 'list', id: '' }], 'The report must complete while its automatic list is still pending.');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-integrations-load"]').disabled), true);
    await harness.evaluate(() => { window.integrationReportingFixture.network('success'); window.integrationReportingFixture.release('list'); });
    await settled();
    await waitFor(() => [...window.integrationReportingFixture.find('[data-testid="integration-report-id"]').options].some((option) => option.value === '43'));
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').value), '42');
    assert(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').textContent.includes('Synthetic Order Bridge')));
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, 3, 'Automatic list reconciliation must not reload the selected report.');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-integrations-load"]').textContent.trim()), 'Refresh integrations');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-load"]').textContent.trim()), 'Refresh logs');
    await harness.click('[data-testid="integration-report-integrations-load"]'); await settled();
    assert.deepEqual((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.map((request) => request.kind).sort(), ['bootstrap', 'list', 'list', 'record']);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
  });
  await check('Native bootstrap HTML renders every service with its own columns, including MCP tools/call', async () => {
    await settled(); await assertCompactHostAppearance(); await capture('integration-loaded-compact.png'); await select(serviceSelector, 'SOAP');
    const calls = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(calls.requests.filter((request) => request.path === '/app/common/integration/integrapp.nl').map((request) => request.kind), ['record', 'bootstrap']);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
    await select(serviceSelector, 'REST Web Services');
    let state = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(state.rows, 1); assert(state.headers.includes('Request URL')); assert(state.text.includes('read customer'));
    await select(serviceSelector, 'MCP');
    state = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(state.rows, 2);
    assert.deepEqual(state.headers, ['Time', 'Duration (Secs)', 'Status', 'User Email', 'HTTP Status Code', 'URL', 'Method', 'Name', 'Resource']);
    assert(state.text.includes('tools/call')); assert(state.text.includes('search-records'));
    assert(!state.headers.includes('Request URL')); await assertSortArrowAlignment('desktop-unsorted'); await capture('integration-mcp-en.png');
  });
  await check('Service sections, numeric sort, keyboard and locale state are local and accessible', async () => {
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    await select(serviceSelector, 'all');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="RESTlets"]')), null);
    await harness.click('[data-testid="integration-report-empty-services"]');
    assert(await harness.evaluate(() => Boolean(window.integrationReportingFixture.find('[data-service="RESTlets"]'))));
    await harness.click('[data-testid="integration-report-empty-services"]');
    await select(serviceSelector, 'MCP');
    // The arrow is anchored to the cell outside normal button layout. Clicking
    // it directly must still invoke its owning sort action, including short labels.
    await harness.click('[data-sort-machine="mcpwslog"][data-sort-key="time"] > svg');
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-sort-machine="mcpwslog"][data-sort-key="time"]').closest('th').getAttribute('aria-sort')), 'ascending');
    const sort = '[data-sort-machine="mcpwslog"][data-sort-key="duration-secs"]';
    const sortedState = () => harness.evaluate(() => {
      const button = window.integrationReportingFixture.find('[data-sort-machine="mcpwslog"][data-sort-key="duration-secs"]');
      const table = button.closest('table');
      return { values: [...table.querySelectorAll('tbody tr')].map((row) => row.children[1].textContent),
        direction: button.closest('th').getAttribute('aria-sort'), focused: button.getRootNode().activeElement === button };
    });
    await harness.click(sort);
    assert.deepEqual(await sortedState(), { values: ['2', '10'], direction: 'ascending', focused: true });
    await assertSortArrowAlignment('desktop-ascending');
    await harness.click(sort);
    assert.deepEqual(await sortedState(), { values: ['10', '2'], direction: 'descending', focused: true });
    await assertSortArrowAlignment('desktop-descending');
    const toggle = '[data-service="MCP"] [data-testid="integration-report-service-toggle"]';
    await harness.press(toggle, 'Space');
    await assertKeyboardFocus(toggle);
    assert.deepEqual(await harness.evaluate(() => {
      const button = window.integrationReportingFixture.find('[data-service="MCP"] [data-testid="integration-report-service-toggle"]');
      return [button.getAttribute('aria-expanded'), button.getRootNode().getElementById(button.getAttribute('aria-controls')).hidden,
        button.getRootNode().activeElement === button];
    }), ['false', true, true]);
    await harness.fill(filterSelector, 'tools/call'); await select(serviceSelector, 'SOAP'); await select(serviceSelector, 'MCP');
    await harness.evaluate(() => window.integrationReportingFixture.language('fr'));
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="MCP"] [data-testid="integration-report-service-toggle"]').getAttribute('aria-expanded')), 'false');
    assert.equal((await sortedState()).direction, 'descending');
    await harness.press(toggle, 'Enter');
    await assertKeyboardFocus(toggle);
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="MCP"] [data-testid="integration-report-service-toggle"]').getAttribute('aria-expanded')), 'true');
    await harness.evaluate(() => window.integrationReportingFixture.language('en')); await harness.fill(filterSelector, '');
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
  });
  await check('Full-height header hover, bottom-cell clicks and inset focus work for short and wrapped labels', async () => {
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    await assertFullHeaderInteraction('status');
    await assertFullHeaderInteraction('duration-secs');
    await assertSortArrowAlignment('full-cell-interaction');
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
  });
  await check('Missing bootstrap tables fall back to escaped slave-machine rows without executing server code', async () => {
    await harness.evaluate(() => { window.integrationReportingFixture.clearCalls(); window.integrationReportingFixture.network('range'); });
    await load();
    const calls = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(calls.requests.slice(0, 2).map((request) => request.kind), ['record', 'bootstrap']);
    assert.deepEqual(calls.requests.filter((request) => request.kind === 'range').map((request) => request.machine).sort(), ['mcpwslog', 'soaplog']);
    await select(serviceSelector, 'SOAP'); assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
    await select(serviceSelector, 'MCP'); assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
  });
  await check('Search explicitly filters loaded rows only and distinguishes no matches from an empty service', async () => {
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    await harness.fill(filterSelector, 'search-records');
    await waitFor(() => window.integrationReportingFixture.state().rows === 1);
    await harness.fill(filterSelector, 'no-synthetic-match');
    await waitFor(() => window.integrationReportingFixture.state().rows === 0);
    const noMatch = (await harness.evaluate(() => window.integrationReportingFixture.state())).serviceStatus;
    await harness.fill(filterSelector, ''); await select(serviceSelector, 'RESTlets');
    const empty = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(empty.rows, 0); assert.notEqual(empty.serviceStatus, noMatch);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
  });
  await check('EN/FR keeps selected integration/service and focused search input without loading again', async () => {
    await select(serviceSelector, 'MCP'); await harness.fill(filterSelector, 'tools/call');
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    await harness.evaluate(() => {
      const control = window.integrationReportingFixture.find('[data-testid="integration-report-filter"]');
      control.focus(); control.setSelectionRange(2, 7); window.integrationFixtureFocusedInput = control;
    });
    await harness.evaluate(() => window.integrationReportingFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(() => {
      const control = window.integrationReportingFixture.find('[data-testid="integration-report-filter"]');
      return [control === window.integrationFixtureFocusedInput, control.getRootNode().activeElement === control,
        control.selectionStart, control.selectionEnd, control.value,
        window.integrationReportingFixture.find('[data-testid="integration-report-id"]').value,
        window.integrationReportingFixture.find('[data-testid="integration-report-service"]').value];
    }), [true, true, 2, 7, 'tools/call', '42', 'MCP']);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).language, 'fr');
    await assertSortArrowAlignment('desktop-fr'); await capture('integration-mcp-fr.png');
    await harness.viewport(390); await assertSortArrowAlignment('narrow-fr'); await capture('integration-mcp-fr-narrow.png');
    assert(await harness.evaluate(() => {
      const root = window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]');
      const stage = root.closest('.feature-stage');
      return document.documentElement.scrollWidth <= innerWidth && root.scrollWidth <= root.clientWidth + 1 && stage.scrollWidth <= stage.clientWidth + 1;
    }), 'Narrow tables must scroll inside the module without overflowing the panel or outer Workbench stage.'); await harness.viewport(1180);
  });
  await check('A denied REST service is not presented as a confirmed empty service or a failed SOAP/MCP report', async () => {
    await harness.evaluate(() => { window.integrationReportingFixture.network('partial'); return window.integrationReportingFixture.language('en'); });
    await harness.fill(filterSelector, ''); await load(); await select(serviceSelector, 'REST Web Services');
    const denied = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(denied.rows, 0);
    await assertVisibleWarning('[data-service="REST Web Services"] .nsp-rds-status', 'Request failed');
    await select(serviceSelector, 'RESTlets'); const empty = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.notEqual(denied.serviceStatus, empty.serviceStatus);
    await select(serviceSelector, 'SOAP'); assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
    await select(serviceSelector, 'MCP'); assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 2);
    await select(serviceSelector, 'REST Web Services'); await capture('integration-service-denied.png');
  });
  await check('Native MCP range envelope loads the second page using the exact independent sort query', async () => {
    await harness.evaluate(() => { window.integrationReportingFixture.clearCalls(); window.integrationReportingFixture.network('native-range'); });
    await load(); await select(serviceSelector, 'MCP');
    const calls = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(calls.requests.map((request) => request.kind), ['record', 'bootstrap', 'range']);
    const query = new URLSearchParams(calls.requests[2].query);
    assert.deepEqual([...query.keys()].sort(), ['id', 'q', 'machine', 'f', 'si', 'si_mcpwslogsortfld', 'si_mcpwslogsortdir', 'si_mcpwslogsortfld2', 'si_mcpwslogsortdir2'].sort());
    assert.equal(query.get('si'), '1'); assert.equal(query.get('si_mcpwslogsortfld'), 'time');
    assert.equal(query.get('si_mcpwslogsortdir'), 'DOWN');
    assert.equal(query.get('si_mcpwslogsortfld2'), ''); assert.equal(query.get('si_mcpwslogsortdir2'), '');
    const state = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(state.rows, 2); assert(state.serviceStatus.includes('2 / 2 pages loaded.'));
    assert(!state.headers.includes('Details')); await capture('integration-native-range.png');
  });
  await check('An unrecognized later page preserves rows and warning while confirmed empty services stay hidden', async () => {
    await harness.evaluate(() => window.integrationReportingFixture.network('native-bad-range'));
    await load(); await select(serviceSelector, 'MCP');
    const state = await harness.evaluate(() => window.integrationReportingFixture.state());
    assert.equal(state.rows, 1); assert(state.serviceStatus.includes('1 / 2 pages loaded.'));
    assert(state.serviceStatus.includes('previously loaded rows are preserved'));
    await assertVisibleWarning('[data-service="MCP"] .nsp-rds-status', 'previously loaded rows are preserved');
    await select(serviceSelector, 'all');
    assert(await harness.evaluate(() => Boolean(window.integrationReportingFixture.find('[data-service="MCP"]'))));
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="RESTlets"]')), null);
    await capture('integration-native-page-warning.png');
    const toggle = '[data-service="MCP"] [data-testid="integration-report-service-toggle"]';
    await harness.press(toggle, 'Space'); await assertKeyboardFocus(toggle);
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="MCP"] [data-testid="integration-report-service-toggle"]').getAttribute('aria-expanded')), 'false');
    await assertVisibleWarning('[data-service="MCP"] .nsp-integration-accordion .nsp-rds-badge', 'Incomplete');
    await assertVisibleWarning('[data-testid="integration-report-status"]', 'Partial report');
    await capture('integration-native-page-warning-collapsed.png');
  });
  await check('Home and list contexts load only choices; selection loads logs and only a new integration resets filters', async () => {
    for (const page of ['home', 'list']) {
      await open(page); await settled();
      assert.deepEqual((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.map((request) => request.kind), ['list']);
      assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').value), '');
      assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-load"]').disabled), true);
      assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 0);
    }
    await select(idSelector, '42'); await settled();
    assert.deepEqual((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.map((request) => request.kind), ['list', 'record', 'bootstrap']);
    await select(serviceSelector, 'MCP'); await harness.fill(filterSelector, 'tools/call');
    const beforeSameId = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    await select(idSelector, '42'); await settled();
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, beforeSameId, 'Repeated change for the selected ID must not create another load.');
    await load();
    assert.deepEqual(await harness.evaluate(() => [window.integrationReportingFixture.find('[data-testid="integration-report-service"]').value,
      window.integrationReportingFixture.find('[data-testid="integration-report-filter"]').value]), ['MCP', 'tools/call']);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, beforeSameId + 2, 'Explicit refresh loads exactly one record/bootstrap pair.');
    await select(idSelector, '43'); await settled();
    assert.deepEqual(await harness.evaluate(() => [window.integrationReportingFixture.find('[data-testid="integration-report-service"]').value,
      window.integrationReportingFixture.find('[data-testid="integration-report-filter"]').value]), ['all', '']);
    const changed = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(changed.requests.filter((request) => request.id === '43').map((request) => request.kind), ['record', 'bootstrap']);
    await select(serviceSelector, 'MCP');
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 0);
    await capture('integration-empty.png');
  });
  await check('Selection supersedes a pending automatic read; closing cancels both automatic requests without late UI', async () => {
    await open('record', 'defer-logs');
    await waitFor(() => window.integrationReportingFixture.calls().pending === 1
      && [...window.integrationReportingFixture.find('[data-testid="integration-report-id"]').options].some((option) => option.value === '43'));
    assert.deepEqual((await harness.evaluate(() => window.integrationReportingFixture.calls())).pendingReads, [{ kind: 'record', id: '42' }]);
    await select(idSelector, '43');
    await waitFor(() => window.integrationReportingFixture.calls().abortedRequests === 1
      && window.integrationReportingFixture.calls().pendingReads.some((read) => read.id === '43'));
    const superseded = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(superseded.abortedReads, [{ kind: 'record', id: '42' }]);
    assert.deepEqual(superseded.requests.map((request) => [request.kind, request.id]).sort(), [['list', null], ['record', '42'], ['record', '43']]);
    await harness.evaluate(() => { window.integrationReportingFixture.network('success'); window.integrationReportingFixture.release('record', '43'); });
    await settled();
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-id"]').value), '43');
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).rows, 0);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.filter((request) => request.kind === 'bootstrap' && request.id === '42').length, 0);

    await open('record', 'defer');
    await waitFor(() => window.integrationReportingFixture.calls().pending === 2);
    assert.deepEqual((await harness.evaluate(() => window.integrationReportingFixture.calls())).pendingReads.map((read) => read.kind).sort(), ['list', 'record']);
    await harness.evaluate(() => window.integrationReportingFixture.close());
    await waitFor(() => window.integrationReportingFixture.calls().abortedRequests === 2);
    const calls = await harness.evaluate(() => window.integrationReportingFixture.calls());
    assert.deepEqual(calls.abortedReads.map((read) => read.kind).sort(), ['list', 'record']);
    await harness.evaluate(() => window.integrationReportingFixture.release());
    assert.equal(await harness.evaluate(() => document.getElementById('integration-reporting-fixture')), null);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).subscriptions, 0);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, calls.requests.length);
  });
  await check('Replacing the supplied native content identity makes the old report inapplicable', async () => {
    await open(); await settled(); await harness.evaluate(() => window.integrationReportingFixture.replaceTarget());
    await waitFor(() => window.integrationReportingFixture.find('[data-testid="integration-report-load"]').disabled);
    await capture('integration-stale-target.png');
    await harness.evaluate(() => window.integrationReportingFixture.close());
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).subscriptions, 0);
  });
  await check('Workbench stays below native navigation with reachable controls on laptop, narrow and short screens', async () => {
    await open(); await settled(); await select(serviceSelector, 'MCP'); await harness.fill(filterSelector, 'tools/call');
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    for (const [width, height] of [[1366, 768], [1280, 600], [390, 700], [800, 400], [1920, 1200]]) {
      await assertWorkbenchViewport(width, height, false);
      await assertWorkbenchViewport(width, height, true);
    }
    await layoutSettled();
    const shortContent = await harness.evaluate(() => {
      const stage = window.integrationReportingFixture.find('.feature-stage');
      const button = window.integrationReportingFixture.find('[data-nsp-workbench-back-top]');
      return { overflow: stage.scrollHeight - stage.clientHeight, hidden: button.hidden, disabled: button.disabled, tabIndex: button.tabIndex };
    });
    assert(shortContent.overflow <= 1, 'The large-screen two-row fixture must exercise genuinely short content.');
    assert(shortContent.hidden && shortContent.disabled && shortContent.tabIndex === -1, 'Back-to-top must be hidden, disabled and outside keyboard navigation for short content.');
    report.backTopShortContent = shortContent;
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
    await harness.click('[data-testid="integration-report-fixture-shell-close"]');
    await waitFor(() => !document.getElementById('integration-reporting-fixture'));
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).subscriptions, 0);
  });
  await check('Long service tables keep their original semantic headers aligned, clamped and restored while scrolling', async () => {
    await longShell();
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    const sizes = await harness.evaluate(() => {
      const root = window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]');
      window.integrationFixtureHeaders = [...root.querySelectorAll('[data-service]')].filter((section) => section.querySelector('table')).map((section) => {
        const table = section.querySelector('table'); const head = table.tHead;
        return { service: section.dataset.service, table, head, th: head.querySelector('th'), button: head.querySelector('button') };
      });
      return window.integrationFixtureHeaders.map((entry) => [entry.service, entry.table.tBodies[0].rows.length]);
    });
    assert.deepEqual(sizes, [['SOAP', 120], ['REST Web Services', 80], ['MCP', 120]]);
    await scrollService('SOAP'); await assertTrackedHeader('SOAP', 'soap-middle'); await capture('integration-long-soap-header.png');
    await scrollService('SOAP', 'bottom');
    const bottom = await assertTrackedHeader('SOAP', 'soap-bottom-clamped');
    assert(bottom.top < bottom.stageTop && Math.abs(bottom.bottom - bottom.tableBottom) <= 2, 'The outgoing header must stop at its own table bottom.');
    await scrollService('REST Web Services'); await assertTrackedHeader('REST Web Services', 'rest-middle');
    await assertTrackedHeader('SOAP', 'soap-behind-next-service');
    await scrollService('MCP', 'middle', 90); await assertTrackedHeader('MCP', 'mcp-middle-horizontal'); await capture('integration-long-mcp-header.png');
    await scrollService('SOAP', 'start'); await assertTrackedHeader('SOAP', 'restored-at-start');
    assert(await harness.evaluate(() => window.integrationFixtureHeaders.every((entry) => entry.head.style.transform === '')), 'Returning to the top must restore original header transforms.');
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
  });
  await check('Sorting long logs preserves both scroll axes and focus; locale, resize, filters and accordions update the real header', async () => {
    await longShell(); await select(serviceSelector, 'MCP'); await harness.viewport(900, 820); await layoutSettled();
    await harness.evaluate(() => window.integrationReportingFixture.observeSortFocus());
    await scrollService('MCP', 'middle', 90);
    const before = await headerGeometry('MCP'); assert(before.stageScrollTop > 160 && before.horizontal > 0);
    const requests = (await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length;
    const sort = '[data-sort-machine="mcpwslog"][data-sort-key="duration-secs"]';
    await harness.click(sort); await layoutSettled();
    const sorted = await assertTrackedHeader('MCP', 'sorted-without-scroll-jump', false);
    assert(Math.abs(sorted.stageScrollTop - before.stageScrollTop) <= 2 && Math.abs(sorted.horizontal - before.horizontal) <= 2,
      'Local sorting must preserve vertical stage and horizontal table positions.');
    const focus = await harness.evaluate((selector) => {
      const button = window.integrationReportingFixture.find(selector);
      return { focused: button.getRootNode().activeElement === button, direction: button.closest('th').getAttribute('aria-sort'),
        firstDuration: button.closest('table').tBodies[0].rows[0].cells[1].textContent,
        calls: window.integrationReportingFixture.sortFocusCalls() };
    }, sort);
    assert(focus.focused && focus.direction === 'ascending' && focus.firstDuration === '1');
    assert(focus.calls.length > 0 && focus.calls.at(-1).preventScroll === true, 'The real focus call must request preventScroll.');
    await capture('integration-long-sort-position.png');
    await harness.evaluate(() => { window.integrationFixtureLocaleHead = window.integrationReportingFixture.find('[data-service="MCP"] table').tHead; });
    await harness.evaluate(() => window.integrationReportingFixture.language('fr')); await layoutSettled();
    assert(await harness.evaluate(() => window.integrationFixtureLocaleHead === window.integrationReportingFixture.find('[data-service="MCP"] table').tHead), 'Locale updates retain the actual header nodes.');
    await assertTrackedHeader('MCP', 'long-fr', false);
    await harness.viewport(1000, 760); await layoutSettled(); await scrollService('MCP', 'middle', 90);
    await assertTrackedHeader('MCP', 'long-resized', false);
    await harness.evaluate(() => { window.integrationFixtureRetiredHead = window.integrationReportingFixture.find('[data-service="MCP"] table').tHead; });
    await harness.fill(filterSelector, 'no-long-fixture-match'); await layoutSettled();
    assert(await harness.evaluate(() => {
      const old = window.integrationFixtureRetiredHead; const root = window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]');
      return !root.querySelector('thead') && !old.isConnected && old.style.transform === '' && old.style.position === '' && old.style.zIndex === '';
    }), 'Filtering out a table must retire its real header and restore owned inline styles.');
    await harness.fill(filterSelector, ''); await layoutSettled();
    const toggle = '[data-service="MCP"] [data-testid="integration-report-service-toggle"]';
    await harness.click(toggle); await layoutSettled();
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-service="MCP"] table').tHead.getBoundingClientRect().height), 0);
    await harness.click(toggle); await scrollService('MCP', 'middle', 60); await assertTrackedHeader('MCP', 'reopened-after-filter', false);
    await harness.evaluate(() => window.integrationReportingFixture.language('en')); await select(serviceSelector, 'all'); await layoutSettled();
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-nsp-integration-log-reporting]').querySelectorAll('thead').length), 3);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, requests);
  });
  await check('The shared back-to-top control scrolls only its stage, supports reduced motion and cleans up across two consumers', async () => {
    await longShell(); await harness.reducedMotion(false); await select(serviceSelector, 'MCP'); await harness.fill(filterSelector, 'tools/call');
    const button = '[data-nsp-workbench-back-top]';
    await harness.evaluate(() => { window.integrationReportingFixture.find('.feature-stage').scrollTop = 160; }); await layoutSettled();
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-nsp-workbench-back-top]').hidden), true);
    await harness.evaluate(() => { window.integrationReportingFixture.find('.feature-stage').scrollTop = 161; }); await layoutSettled();
    const control = await harness.evaluate(() => {
      const fixture = window.integrationReportingFixture; const button = fixture.find('[data-nsp-workbench-back-top]');
      const stage = fixture.find('.feature-stage'); const box = button.getBoundingClientRect(); const viewport = stage.getBoundingClientRect();
      return { visible: !button.hidden && !button.disabled && button.tabIndex === 0, width: box.width, height: box.height,
        right: viewport.left + stage.clientLeft + stage.clientWidth - box.right,
        bottom: viewport.top + stage.clientTop + stage.clientHeight - box.bottom,
        label: button.getAttribute('aria-label'), title: button.title, svg: Boolean(button.querySelector('svg')), layer: getComputedStyle(button).zIndex };
    });
    assert(control.visible && control.svg && control.label && control.label === control.title);
    assert.equal(control.width, 44); assert.equal(control.height, 44);
    assert(Math.abs(control.right - 16) <= 2 && Math.abs(control.bottom - 16) <= 2 && Number(control.layer) <= 99);
    await scrollService('MCP', 'middle', 90);
    const before = await harness.evaluate(() => ({ pageX: scrollX, pageY: scrollY,
      horizontal: window.integrationReportingFixture.find('[data-service="MCP"] .nsp-integration-scroll').scrollLeft,
      requests: window.integrationReportingFixture.calls().requests.length }));
    await capture('integration-back-to-top.png'); await harness.click(button);
    await waitFor(() => window.integrationReportingFixture.find('.feature-stage').scrollTop === 0); await layoutSettled();
    assert.deepEqual(await harness.evaluate(() => ({ pageX: scrollX, pageY: scrollY,
      horizontal: window.integrationReportingFixture.find('[data-service="MCP"] .nsp-integration-scroll').scrollLeft,
      requests: window.integrationReportingFixture.calls().requests.length })), before);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.scrollCalls())).at(-1).behavior, 'smooth');
    assert(await harness.evaluate(() => window.integrationReportingFixture.find('.feature-header h2').getRootNode().activeElement === window.integrationReportingFixture.find('.feature-header h2')));
    assert.equal(await harness.evaluate(() => window.integrationReportingFixture.find('[data-testid="integration-report-filter"]').value), 'tools/call');

    await harness.reducedMotion(true); await scrollService('MCP', 'middle', 90);
    const callsBeforeKey = (await harness.evaluate(() => window.integrationReportingFixture.scrollCalls())).length;
    await harness.press(button, 'Space');
    const activation = await harness.evaluate(() => ({ active: document.hasFocus(), calls: window.integrationReportingFixture.scrollCalls().length }));
    if (!activation.active && activation.calls === callsBeforeKey) {
      report.keyboardFocusChecks ??= []; report.keyboardFocusChecks.push({ selector: button, result: 'blocked-inactive-window', activation: 'not-delivered' });
      await harness.click(button);
    } else assert(activation.calls > callsBeforeKey, 'Space must activate the shared control.');
    await waitFor(() => window.integrationReportingFixture.find('.feature-stage').scrollTop === 0);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.scrollCalls())).at(-1).behavior, 'auto');
    report.reducedMotion = { result: 'passed', source: browserName === 'chrome' ? 'browser-media-emulation' : 'fixture-document-matchMedia-branch' };
    await harness.evaluate(() => window.integrationReportingFixture.language('fr')); await layoutSettled();
    assert.notEqual(await harness.evaluate(() => window.integrationReportingFixture.find('[data-nsp-workbench-back-top]').getAttribute('aria-label')), control.label);
    await harness.evaluate(() => { window.integrationFixtureOldBackTop = window.integrationReportingFixture.find('[data-nsp-workbench-back-top]'); });
    await harness.evaluate(() => window.integrationReportingFixture.syntheticLongTool()); await layoutSettled();
    assert(await harness.evaluate(() => !window.integrationFixtureOldBackTop.isConnected && window.integrationFixtureOldBackTop.disabled));
    assert.equal(await harness.evaluate(() => document.getElementById('integration-reporting-fixture').shadowRoot.querySelectorAll('[data-nsp-workbench-back-top]').length), 1);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).subscriptions, 0, 'The replaced integration panel must release its observer subscriptions.');
    await harness.evaluate(() => { window.integrationReportingFixture.find('.feature-stage').scrollTop = 700; }); await layoutSettled();
    const scrollCount = (await harness.evaluate(() => window.integrationReportingFixture.scrollCalls())).length;
    await harness.evaluate(() => window.integrationFixtureOldBackTop.click());
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.scrollCalls())).length, scrollCount, 'Disposed controls must be inert.');
    await capture('synthetic-second-tool-back-to-top.png'); await harness.click(button);
    await waitFor(() => window.integrationReportingFixture.find('.feature-stage').scrollTop === 0);
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.calls())).requests.length, before.requests);
    await harness.evaluate(() => { window.integrationFixtureLastBackTop = window.integrationReportingFixture.find('[data-nsp-workbench-back-top]'); });
    await harness.evaluate(() => window.integrationReportingFixture.close());
    assert(await harness.evaluate(() => !window.integrationFixtureLastBackTop.isConnected && window.integrationFixtureLastBackTop.disabled));
    assert.equal((await harness.evaluate(() => window.integrationReportingFixture.state())).subscriptions, 0);
    if (browserName === 'chrome') await harness.reducedMotion(false);
  });
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Application sources changed during qualification.');
  assert.equal(fingerprintPaths(process.cwd(), fixtureFiles), report.fixtureFingerprint, 'Fixture sources changed during qualification.');
  if (preservedOutput !== null) assert.equal(fingerprintPaths(process.cwd(), preservedOutputPaths), preservedOutput, 'Preserved build directories changed during qualification.');
  report.result = report.keyboardFocusChecks?.some((check) => check.result === 'blocked-inactive-window') ? 'partial' : 'passed';
  if (report.result === 'partial') {
    report.limitations.push('The headless document remained inactive. Affected keyboard activation/focus checks remain blocked; mouse fallback only allows the remaining state checks to run. Keyboard behavior still requires verification in an active browser window.');
    console.log('LIMIT: visible keyboard focus qualification blocked by inactive headless window.');
  }
} catch (error) {
  report.result = 'failed'; report.error = String(error);
  if (harness) { try { await capture('failure.png'); } catch (captureError) { report.screenshotError = String(captureError); } }
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString(); writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
  try { await harness?.close(); } finally { await new Promise((done) => server.close(done)); }
}
