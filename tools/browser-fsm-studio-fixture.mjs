// Real Workbench and FSM source code on a synthetic local page. No browser is
// attached to an existing profile, extension installation or NetSuite session.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { createFsmPortablePlugin } from './fsm-portable-plugin.mjs';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const browserName = process.argv[2];
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Usage: node tools/browser-fsm-studio-fixture.mjs chrome|firefox [--build-only]');
const directory = resolve('.local/qualification', `${browserName}-fsm-studio`);
mkdirSync(directory, { recursive: true });
const path = (relative) => JSON.stringify(resolve(relative).replaceAll('\\', '/'));
const report = {
  schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-source-fixture',
  featureId: 'nextservice-config-json', coexistenceFeatureId: 'command-palette',
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-fsm-studio-fixture.mjs', 'tests/browser-fixtures/fsm-workbench.ts']),
  limitations: [
    'Synthetic non-record page and configuration only; no authenticated NetSuite session, customer data or native writes.',
    'Actual Workbench shell, lifecycle, registry metadata and FSM host/editor source; extension installation and packaged launcher are not qualified.',
    'Feature loading and launch authorization are fixture adapters; non-target entry loaders return a minimal coexisting panel.',
    'Storage and account replies are fixture stubs. The progress check confirms only an injected, deferred synthetic operation; every actual mutation message is rejected.',
    'Portable export has separate browser qualification; this fixture targets Workbench integration and cleanup.',
  ],
  startedAt: new Date().toISOString(), checks: [], screenshots: [],
};

await build({
  configFile: false, logLevel: 'error',
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
  plugins: [{
    name: 'fsm-workbench-fixture-adapters', enforce: 'pre',
    resolveId(id, importer) {
      const normalized = id.replaceAll('\\', '/');
      if (id === 'wxt/browser') return '\0fsm-fixture-browser';
      if (normalized.endsWith('/content-orchestrator')) return '\0fsm-fixture-launch';
      if (normalized.endsWith('/feature-launch-service')) return '\0fsm-fixture-authorization';
      if (normalized.endsWith('/feature-loader')) return '\0fsm-fixture-loader';
      if (normalized.endsWith('/storage/ui-language-preference')) return '\0fsm-fixture-language-storage';
      if (normalized.endsWith('/storage/feature-toggles')) return '\0fsm-fixture-feature-storage';
      // Preserve the real catalog/metadata while replacing only non-target
      // runtime entry loaders; no other feature implementation is exercised.
      if (/module\.entry(?:\.ts)?$/.test(normalized)
        && !normalized.includes('nextservice-config-json') && !importer?.replaceAll('\\', '/').includes('/nextservice-config-json/')) return '\0fsm-fixture-unused-entry';
    },
    load(id) {
      if (id === '\0fsm-fixture-browser') return `const storage={get:async()=>({}),set:async()=>{},remove:async()=>{}};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{id:'fsm-synthetic-fixture',sendMessage:request=>window.fsmFixtureBridge(request)},storage:{local:storage,session:storage,onChanged:{addListener(){},removeListener(){}}}};`;
      if (id === '\0fsm-fixture-language-storage') return `export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};`;
      if (id === '\0fsm-fixture-feature-storage') return `export const subscribeToFeatureStorage=()=>()=>{};export const getFeatureToggles=async()=>({});export const getFeatureSettings=async()=>({});`;
      if (id === '\0fsm-fixture-authorization') return `export const resolveFeatureLaunch=async()=>({});`;
      if (id === '\0fsm-fixture-launch') return `import{presentWorkbench}from ${path('src/core/ui-kit/workbench.tsx')};let generation=0;export const getLatestFeatureLaunchIntent=()=>({generation,pending:false});export const launchFeature=async(featureId,url,frame)=>{presentWorkbench({initialFeatureId:featureId,context:{url,frame},launchGeneration:++generation});return {ok:true};};`;
      if (id === '\0fsm-fixture-unused-entry') return 'export default {};';
      if (id === '\0fsm-fixture-loader') return `import{renderNextServiceConfigJsonPanel}from ${path('src/modules/nextservice-config-json/module.entry.ts')};export async function loadFeatureEntry(feature){return {renderPanel(container,context,helpers){window.fsmFixtureHelpers=helpers;if(feature.id==='nextservice-config-json')return renderNextServiceConfigJsonPanel(container,context,helpers,window.fsmWorkbenchFixture.hostOptions());const p=container.ownerDocument.createElement('p');p.dataset.testid='fsm-fixture-other';p.textContent='Coexisting fixture panel';container.append(p);context.scope.add(()=>{window.fsmFixtureDisposed=(window.fsmFixtureDisposed||0)+1;p.remove();});}};}`;
    },
  }, createFsmPortablePlugin()],
  build: { outDir: join(directory, 'fixture-bundle'), emptyOutDir: false,
    lib: { entry: resolve('tests/browser-fixtures/fsm-workbench.ts'), formats: ['iife'], name: 'FsmWorkbenchFixture', fileName: () => 'fixture.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
if (process.argv.includes('--build-only')) { console.log('FSM Workbench source fixture built; no browser was started.'); process.exit(0); }

const bundle = readFileSync(join(directory, 'fixture-bundle/fixture.js'));
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>FSM Workbench synthetic fixture</title><style>
body{margin:0;background:#f5f4f2;color:#312d2a;font:16px Arial,sans-serif}#fixture-native{height:112px;box-sizing:border-box;padding:24px;background:#183942;color:white}#fixture-native-focus{margin:24px;padding:8px 16px}
</style></head><body><header id="fixture-native">Synthetic native menu — preserved</header><button id="fixture-native-focus">Native reference control</button><script src="/errors.js"></script><script src="/fixture.js"></script></body></html>`;
const server = createServer((request, response) => {
  const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
  if (pathname === '/fixture.js') { response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end(bundle); return; }
  if (pathname === '/errors.js') { response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end(`window.fsmFixtureErrors=[];window.addEventListener('error',e=>window.fsmFixtureErrors.push(e.message||'Resource error'));window.addEventListener('unhandledrejection',e=>window.fsmFixtureErrors.push(String(e.reason)));`); return; }
  if (pathname !== '/') { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'" }); response.end(html);
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const url = `http://127.0.0.1:${server.address().port}/`;
let harness;
async function start() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    report.browserVersion = browser.version();
    return { navigate: () => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg), press: (key) => page.keyboard.press(key),
      resize: (width, height) => page.setViewportSize({ width, height }),
      screenshot: (name) => page.screenshot({ path: join(directory, name), fullPage: true }), close: () => browser.close() };
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  await driver.manage().window().setRect({ width: 1440, height: 1000 });
  return { navigate: () => driver.get(url), evaluate: (fn, arg) => driver.executeScript(fn, arg),
    press: (key) => driver.actions().sendKeys(key === 'Escape' ? Key.ESCAPE : key === 'Tab' ? Key.TAB : key).perform(),
    resize: (width, height) => driver.manage().window().setRect({ width, height }),
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'), close: () => driver.quit() };
}
async function waitFor(fn) { const until = Date.now() + 15000; while (Date.now() < until) { if (await harness.evaluate(fn)) return; await new Promise((ready) => setTimeout(ready, 60)); } throw new Error('Fixture did not settle within 15 seconds.'); }
async function screenshot(name) { await harness.screenshot(name); report.screenshots.push(name); }
async function state() { return harness.evaluate(() => window.fsmWorkbenchFixture.state()); }
async function check(name, action) { try { await action(); assert.deepEqual(await harness.evaluate(() => window.fsmFixtureErrors), []); assert.equal((await state()).writes, 0, 'No mutation message may be sent.'); report.checks.push({ name, result: 'passed' }); console.log(`PASS ${browserName}: ${name}`); } catch (error) { report.checks.push({ name, result: 'failed', message: String(error) }); throw error; } }
function withinViewport(value) { assert.ok(value.bounds.top >= 111.5, 'Native 112px menu strip must remain reserved.'); assert.ok(value.bounds.bottom <= value.viewport.height + 1); assert.ok(value.bounds.left >= 0 && value.bounds.right <= value.viewport.width + 1); assert.equal(value.bodyOverflow, false); }

try {
  harness = await start(); await harness.navigate(); await waitFor(() => !!window.fsmWorkbenchFixture);
  await harness.evaluate(() => window.fsmWorkbenchFixture.initialize());
  await check('unrelated page loads account catalogue and unique active configuration below native menu strip', async () => {
    await harness.evaluate(() => { document.getElementById('fixture-native-focus').focus(); window.fsmWorkbenchFixture.open(); });
    await waitFor(() => window.fsmWorkbenchFixture.state().mounted && window.fsmWorkbenchFixture.state().busy === 'false');
    await waitFor(() => window.fsmWorkbenchFixture.state().target?.includes('#101'));
    const value = await state(); assert.equal(value.expanded, true); assert.equal(value.hostCount, 1); assert.equal(value.apply, false); assert.deepEqual(value.catalogue.map(item => item.id), ['101','102','103']); assert.deepEqual(value.reads, ['listFsmConfigurations','readFsmConfiguration']); withinViewport(value);
    assert.equal(value.codeMirror, false); assert.equal(value.saveEnabled, false);
    assert.equal(value.catalogueVisible, true); assert.equal(value.selectedConfiguration, '101');
    assert.equal(value.themeSelector, false); assert.equal(value.theme, 'inherit');
    await harness.evaluate(() => window.fsmWorkbenchFixture.searchAccount('v002')); assert.deepEqual((await state()).catalogue.map(item => item.id), ['102']);
    await harness.evaluate(() => window.fsmWorkbenchFixture.searchAccount(''));
    assert.equal(value.nativeText, 'Synthetic native menu — preserved'); assert.equal(value.leakedStyles, 0); await screenshot('workbench-map-light.png');
  });
  await check('source editor retains node, value and focus through locale changes', async () => {
    await harness.evaluate(() => window.fsmWorkbenchFixture.source());
    await waitFor(() => window.fsmWorkbenchFixture.state().codeMirror);
    await harness.evaluate(() => window.fsmWorkbenchFixture.focusSource());
    const before = await state(); assert.equal(before.sameSource && before.sourceFocused, true);
    await harness.press(' '); const typed = await state(); assert.notEqual(typed.source, before.source);
    await harness.evaluate(() => window.fsmWorkbenchFixture.language('fr')); await waitFor(() => window.fsmWorkbenchFixture.state().locale === 'fr');
    const after = await state(); assert.equal(after.source, typed.source); assert.equal(after.sameSource && after.sourceFocused, true); assert.deepEqual(after.sourceSelection, typed.sourceSelection);
    await harness.press('Tab'); assert.equal((await state()).sourceFocused, false); await screenshot('workbench-source-fr.png');
  });
  await check('CodeMirror find, folding and exact formatting share undo and redo history', async () => {
    await harness.evaluate(() => window.fsmWorkbenchFixture.findSource('required'));
    assert.equal((await state()).selectedText, 'required');
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-fold-all')); assert.ok((await state()).folded > 0);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-unfold-all')); assert.equal((await state()).folded, 0);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-depth-one')); assert.ok((await state()).folded >= 3);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-depth-two')); assert.ok((await state()).folded > 0);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-unfold-all'));
    const before = (await state()).source;
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-source-format')); const formatted = (await state()).source;
    assert.notEqual(formatted, before); assert.ok(formatted.includes('9007199254740993')); assert.ok(formatted.includes('1e+400')); assert.ok(formatted.includes('\\u0061'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-undo')); assert.equal((await state()).source, before);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-redo')); assert.equal((await state()).source, formatted);
    assert.match((await state()).sourceFormatLabel, /Formater/);
  });
  await check('save and version reviews remain non-mutating and dirty selection requires an explicit decision', async () => {
    const draft = (await state()).source; assert.equal((await state()).saveEnabled, true);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-save')); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    assert.ok((await state()).exactDiff); await screenshot('workbench-save-review-fr.png');
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-cancel')); assert.equal((await state()).source, draft);
    await harness.evaluate(() => { window.fsmWorkbenchFixture.selectAccount('102'); window.fsmWorkbenchFixture.click('fsm-account-open'); });
    await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-cancel')); assert.ok((await state()).target.includes('#101')); assert.equal((await state()).source, draft);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-open')); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-discard')); await waitFor(() => window.fsmWorkbenchFixture.state().target?.includes('#102') && window.fsmWorkbenchFixture.state().busy === 'false');
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-create')); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    assert.match((await state()).accountDialog, /v003/); await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-cancel'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-activate')); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    assert.ok((await state()).accountDialog.includes('#101') && (await state()).accountDialog.includes('#102'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-cancel'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.source()); await waitFor(() => window.fsmWorkbenchFixture.state().codeMirror); await harness.evaluate(() => window.fsmWorkbenchFixture.focusSource());
  });
  await check('shell palette changes reach Studio and Source without a feature theme or draft reset', async () => {
    const before=await state();
    await harness.evaluate(() => { window.fsmWorkbenchFixture.language('en'); window.fsmWorkbenchFixture.theme('dark'); });
    await harness.resize(820, 760); await waitFor(() => window.fsmWorkbenchFixture.state().studioColor === 'rgb(244, 241, 236)');
    const after=await state();assert.equal(after.theme,'inherit');assert.equal(after.themeSelector,false);assert.equal(after.sourceBackground,'rgb(34, 34, 31)');assert.equal(after.source,before.source);assert.equal(after.sameSource,true);
    withinViewport(await state()); await screenshot('workbench-source-dark-narrow.png'); await harness.resize(1440, 1000);
    await harness.evaluate(() => window.fsmWorkbenchFixture.theme('light'));assert.notEqual((await state()).studioColor,after.studioColor);
  });
  await check('dirty close can be cancelled or discarded without a write', async () => {
    await harness.evaluate(() => window.fsmWorkbenchFixture.editSource()); const draft = (await state()).source;
    await harness.press('Escape'); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-cancel')); assert.equal((await state()).source, draft); assert.equal((await state()).hostCount, 1);
    await harness.press('Escape'); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-discard')); await waitFor(() => window.fsmWorkbenchFixture.state().hostCount === 0);
    assert.equal((await state()).nativeFocused, true);
    await harness.evaluate(() => window.fsmWorkbenchFixture.open()); await waitFor(() => window.fsmWorkbenchFixture.state().target?.includes('#101') && window.fsmWorkbenchFixture.state().busy === 'false');
  });
  await check('switching panels disposes editor styles and rejects stale expansion helpers', async () => {
    await harness.evaluate(() => { window.fsmWorkbenchFixture.capture(); window.fsmWorkbenchFixture.browse(); });
    await waitFor(() => !!document.getElementById('nsp-command-center').shadowRoot.querySelector('[data-feature-id="command-palette"]') && window.fsmWorkbenchFixture.state().busy === 'false');
    await harness.evaluate(() => window.fsmWorkbenchFixture.chooseOther()); await waitFor(() => window.fsmWorkbenchFixture.state().other && window.fsmWorkbenchFixture.state().busy === 'false');
    await harness.evaluate(() => window.fsmWorkbenchFixture.staleExpansion());
    const value = await state(); assert.equal(value.expanded, false); assert.equal(value.oldStudioConnected, false); assert.equal(value.studios, 0); assert.equal(value.editorStyles, 0); assert.equal(value.leakedStyles, 0); await screenshot('workbench-coexisting-panel.png');
  });
  await check('Escape closes shell, restores focus and reopening has no stale layout or editor', async () => {
    await harness.press('Escape'); await waitFor(() => window.fsmWorkbenchFixture.state().hostCount === 0);
    assert.equal((await state()).nativeFocused, true);
    await harness.evaluate(() => window.fsmWorkbenchFixture.open('command-palette')); await waitFor(() => window.fsmWorkbenchFixture.state().other);
    assert.equal((await state()).expanded, false);
    await harness.evaluate(() => window.fsmWorkbenchFixture.open()); await waitFor(() => window.fsmWorkbenchFixture.state().mounted && window.fsmWorkbenchFixture.state().busy === 'false');
    const value = await state(); assert.equal(value.expanded, true); assert.equal(value.studios, 1); assert.ok(value.disposed >= 2); withinViewport(value);
    await harness.press('Escape'); await waitFor(() => window.fsmWorkbenchFixture.state().hostCount === 0); assert.equal((await state()).leakedStyles, 0);
  });
  await check('Saved Search criteria preserve formula and expression through keyboard, locale, undo and narrow layout', async () => {
    await harness.evaluate(() => { window.fsmWorkbenchFixture.open(); });
    await waitFor(() => window.fsmWorkbenchFixture.state().mounted && window.fsmWorkbenchFixture.state().busy === 'false');
    await harness.evaluate(() => {window.fsmWorkbenchFixture.loadFilters();});
    await waitFor(() => [...document.getElementById('nsp-command-center').shadowRoot.querySelectorAll('.nsp-fsm-sidebar button')].some(button=>button.textContent==='filters'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.selectFilters());
    let criteria=await harness.evaluate(() => window.fsmWorkbenchFixture.filterState());assert.equal(criteria.inspectorHidden,true);assert.match(criteria.text,/No \(F\)/);await screenshot('workbench-filters-light.png');
    await harness.evaluate(() => {window.fsmWorkbenchFixture.editFilter();window.fsmWorkbenchFixture.filterValue('edited dynamic value');});
    await harness.evaluate(() => window.fsmWorkbenchFixture.language('fr'));
    criteria=await harness.evaluate(() => window.fsmWorkbenchFixture.filterState());assert.equal(criteria.value,'edited dynamic value');assert.equal(criteria.focused,true);assert.match(criteria.text,/Appliquer le critère/);assert.match(criteria.field,/NVL/);
    await harness.evaluate(() => window.fsmWorkbenchFixture.theme('dark'));await harness.resize(760,850);criteria=await harness.evaluate(() => window.fsmWorkbenchFixture.filterState());assert.equal(criteria.overflow,false);await screenshot('workbench-filters-editor-fr-dark.png');
    await harness.evaluate(() => {window.fsmWorkbenchFixture.click('fsm-filter-apply');window.fsmWorkbenchFixture.source();});
    await waitFor(() => window.fsmWorkbenchFixture.state().codeMirror);const edited=(await state()).source;assert.equal(JSON.parse(edited).filters[2][2],'edited dynamic value');
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-undo'));assert.match((await state()).source,/options.search/);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-redo'));assert.equal((await state()).source,edited);
    await harness.resize(1440,1000);await harness.evaluate(() => {window.fsmWorkbenchFixture.theme('light');window.fsmWorkbenchFixture.language('en');});
    await harness.evaluate(() => window.fsmWorkbenchFixture.focusSource());
    await harness.press('Escape');await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-discard'));await waitFor(() => window.fsmWorkbenchFixture.state().hostCount===0);
  });
  await check('identifier editing is visible and a pending save has localized accessible progress', async () => {
    await harness.evaluate(() => { window.fsmWorkbenchFixture.enableMutationFixture(); window.fsmWorkbenchFixture.open(); });
    await waitFor(() => window.fsmWorkbenchFixture.state().mounted && window.fsmWorkbenchFixture.state().busy === 'false');
    await harness.evaluate(() => window.fsmWorkbenchFixture.language('fr'));
    await harness.evaluate(() => window.fsmWorkbenchFixture.selectFirstSection());
    assert.equal((await state()).identifierVisible, true); await screenshot('workbench-identifier.png');
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-create')); await waitFor(() => !!window.fsmWorkbenchFixture.state().accountDialog);
    await harness.evaluate(() => window.fsmWorkbenchFixture.click('fsm-account-dialog-confirm'));
    await waitFor(() => window.fsmWorkbenchFixture.state().progressVisible && window.fsmWorkbenchFixture.state().progressText.includes('NetSuite'));
    assert.equal((await state()).busy, 'true'); assert.equal((await state()).progressRole, 'status'); await screenshot('workbench-save-progress-fr.png');
    await harness.evaluate(() => window.fsmWorkbenchFixture.language('en')); assert.match((await state()).progressText,/Creating and verifying/);
    await harness.resize(700,850); await harness.evaluate(() => window.fsmWorkbenchFixture.theme('dark')); withinViewport(await state()); await screenshot('workbench-save-progress-dark.png');
    await harness.evaluate(() => window.fsmWorkbenchFixture.finishMutationFixture()); await waitFor(() => window.fsmWorkbenchFixture.state().busy === 'false');
    assert.equal((await state()).progressVisible,false); assert.match((await state()).notice,/#104/); assert.match((await state()).notice,/saved JSON differs/); await screenshot('workbench-save-diagnostic.png');
  });
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = String(error); process.exitCode = 1;
  try { await screenshot('failure.png'); } catch { /* Preserve the original failure. */ }
  console.error(error);
} finally {
  try { await harness?.close(); } catch (error) { report.cleanupError = String(error); report.result = 'failed'; process.exitCode = 1; }
  await new Promise((closed) => server.close(closed)); report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'fixture.json'), JSON.stringify(report, null, 2) + '\n');
}
