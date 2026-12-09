// Browser DOM/component qualification only. No installed extension or account UAT.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const browserName = process.argv[2];
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Use chrome|firefox.');
const directory = resolve('.local/qualification', `${browserName}-native-consolidation`);
mkdirSync(directory, { recursive: true });
const modulePath = (path) => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const fixtureInputs = ['tools/browser-native-consolidation.mjs', 'tests/fixtures/reporting-browser-entry.ts', 'tests/fixtures/customization-quick-finder-results.json'];
const report = { schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-component-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), fixtureInputs),
  startedAt: new Date().toISOString(), checks: [], limitations: [
    'Synthetic localhost DOM, not authenticated NetSuite or an installed content-script world.',
    'Native-control document/URL resolution and lifecycle watching are fixture adapters; production iframe/SPA/URL checks are covered separately by unit tests.',
    'Native handlers are synthetic counters. Tests do not establish real NetSuite filter serialization, navigation or isolated-world attribute restoration.',
    'Field Help snapshot and write transports are unavailable stubs: no writes or execution are performed.',
    'Field Help View uses visible synthetic fields and an explicit route context; definition links are never opened and lookup/network permissions require separate NetSuite UAT.',
    'REPL uses the real audited facade but intentionally mismatched localhost/NetSuite targets; only refusal-before-dispatch and UI behavior are qualified.',
    'Locale preference storage is stubbed; shared translation runtime and EN/FR dictionaries are real.',
    'Reporting SuiteQL execution, fetch responses and clipboard writes are explicit mocks; no network request is forwarded and native clipboard permissions are not qualified.',
    'Reporting uses real renderers, payload validation and lifecycle scopes in a simulated Workbench ShadowRoot; metadata schemas and native integration routes remain unqualified.',
  ] };
const entry = `
  import { mountBatchFilters } from ${modulePath('src/modules/saved-search-batch-filters/module.entry.ts')};
  import { attachCancelButtonOverride } from ${modulePath('src/modules/cancel-button-override/module.entry.ts')};
  import { renderAdvancedFieldHelpRedwoodPopup, renderAdvancedFieldHelpPanel, detachAdvancedFieldHelpEnhancer } from ${modulePath('src/modules/advanced-field-help-panel/module.entry.ts')};
  import { resolveNetSuiteUiAdapter } from ${modulePath('src/core/netsuite/ui-adapter.ts')};
  import { resolveNetSuitePageContext } from ${modulePath('src/platform/netsuite/page-context.ts')};
  import { LifecycleScope } from ${modulePath('src/core/lifecycle-scope.ts')};
  import { renderReplStudioPanel } from ${modulePath('src/modules/suitescript-repl-studio/module.entry.ts')};
  import { initializeReportingFixture } from ${modulePath('tests/fixtures/reporting-browser-entry.ts')};
  import { initializeLocale, setLocalePreference } from ${modulePath('src/ui/i18n.ts')};
  const recordUrl = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
  const searchUrl = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=7';
  let scope;
  window.fixtureErrors = [];
  window.addEventListener('error', e => window.fixtureErrors.push(e.message));
  window.addEventListener('unhandledrejection', e => window.fixtureErrors.push(String(e.reason)));
  window.nativeCount = 0; window.otherCount = 0; window.navCount = 0;
  window.nativeFixture = {
    async initializeReportingFixture() {
      await initializeReportingFixture();
      document.querySelector('#reporting-close').addEventListener('click', () => void window.reportingFixture.close());
    },
    async start(mode) {
      if (scope) await scope.dispose();
      scope = new LifecycleScope();
      await initializeLocale(); await setLocalePreference('en');
      window.nativeCount = 0; window.otherCount = 0; window.navCount = 0;
      if (mode === 'batch') {
        document.querySelector('#region').addEventListener('change', () => window.otherCount++);
        mountBatchFilters({ url: searchUrl, scope });
      } else if (mode === 'cancel') {
        document.querySelector('#_cancel').addEventListener('click', () => window.otherCount++);
        attachCancelButtonOverride({ url: recordUrl, scope }, () => window.navCount++);
      } else if (mode === 'repl') {
        const host = document.querySelector('#repl-panel');
        const shadow = host.attachShadow({mode:'open'});
        const panel = document.createElement('div'); shadow.append(panel);
        renderReplStudioPanel(panel, {url:recordUrl,scope});
      } else if (mode === 'view') {
        window.fieldHelpRequests = 0;
        window.fetch = async () => { window.fieldHelpRequests++; throw new Error('No fixture network forwarding'); };
        const host = document.querySelector('#field-help-index');
        const shadow = host.attachShadow({mode:'open'});
        const panel = document.createElement('div'); shadow.append(panel);
        const url = recordUrl.replace('&e=T', '');
        // Explicit fixture route: localhost HTML is not a real NetSuite target.
        const uiAdapter = resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, {hostUrl:url}));
        renderAdvancedFieldHelpPanel(panel, { url, uiAdapter, scope });
      } else {
        const label = document.querySelector('#memo_fs_lbl');
        const host = renderAdvancedFieldHelpRedwoodPopup(document, {
          id:'memo', label:'Memo', fieldKind:'text', value:'Unsaved draft', uiMode:'classic',
          labelElement:label, valueElement:document.querySelector('#memo'),
        }, document.querySelector('#help'), { url:recordUrl.replace('&e=T',''), scope });
        document.querySelector('#popup').append(host);
      }
    },
    stop: () => scope.dispose(),
    language: (language) => setLocalePreference(language),
    dispose: async () => { await scope?.dispose(); detachAdvancedFieldHelpEnhancer(); },
  };
`;
await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'explicit-local-fixture-boundaries', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('native-consolidation-fixture')) return '\0fixture-entry';
      if (id === 'wxt/browser') return '\0fixture-browser';
      if (id.endsWith('/native-control-page')) return '\0fixture-target';
      if (id.endsWith('/ui-language-preference')) return '\0fixture-locale-storage';
      if (id.endsWith('/ui-kit/workbench')) return '\0fixture-workbench';
      if (id.endsWith('/page-bridge/page-bridge')) return '\0fixture-read';
      if (id.endsWith('/page-bridge/page-write-runner')) return '\0fixture-write';
      if (id.endsWith('/storage/write-power-mode')) return '\0fixture-audit';
    },
    load(id) {
      if (id === '\0fixture-entry') return entry;
      if (id === '\0fixture-browser') return `export const browser = {i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};`;
      if (id === '\0fixture-target') return `export { deferAfterNativeControlEvent, isNativeHandlerSlotVacant } from ${modulePath('src/core/netsuite/native-control-page.ts')}; export const resolveNativeControlPage = context => context.scope?.signal.aborted ? undefined : {document,url:context.url}; export const watchNativeControlPage = (context,owner,refresh) => {refresh(resolveNativeControlPage(context));return ()=>{};};`;
      if (id === '\0fixture-locale-storage') return `export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};`;
      if (id === '\0fixture-workbench') return 'export const openWorkbench=()=>{};';
      if (id === '\0fixture-read') return `export const runPageBridgeCommand=async()=>({ok:false,error:'Unavailable fixture transport'}); export const runReadOnlySuiteQl=(query)=>window.reportingFixture.query(query);`;
      if (id === '\0fixture-write') return `export const runRecordWriteOperation=async()=>{throw new Error('Writes prohibited in this fixture');};`;
      if (id === '\0fixture-audit') return `export const beginHighRiskAction=async()=>{throw new Error('Writes prohibited in this fixture');};export const completeHighRiskAction=async()=>{};`;
    },
  }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'native-consolidation-fixture', formats: ['iife'], name: 'NativeConsolidationFixture', fileName: () => 'fixture.js' } } });
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
report.fixtureBundleFingerprint = fingerprintPaths(directory, ['bundle/fixture.js']);
const pages = {
  reporting: '<h1>Reporting source fixtures</h1><p>All network and clipboard calls are synthetic. No NetSuite data.</p><button type="button" id="reporting-close">Close panel fixture</button>',
  batch: `<h1>Native filter coexistence fixture</h1><form id="searchfilters" action="/app/common/search/savedsearchresults.nl"><div class="uir-filters-body"><label>Region <select id="region" name="region" onchange="window.nativeCount++"><option value="west">West</option><option value="east">East</option></select></label></div></form>`,
  cancel: `<h1 class="uir-page-title">Existing record fixture</h1><form id="main_form" action="/app/accounting/transactions/salesord.nl"><input type="hidden" name="id" value="42"><label>Memo <input value="Unsaved draft"></label><button type="button" id="_cancel" onclick="window.nativeCount++">Cancel</button></form>`,
  help: `<h1>Field Help capability fixture</h1><label id="memo_fs_lbl">Memo</label><span id="memo">Unsaved draft</span><button id="help">Native help fixture</button><div id="popup"></div>`,
  view: `<h1>Field Help — View source fixture</h1><p>No editable inputs or native help. Definition links are synthetic and never opened.</p><div class="uir-field-wrapper"><label id="memo_fs_lbl">Memo</label><span id="memo_val">Visible View note</span></div><div class="uir-field-wrapper"><span id="custbody_priority_fs_lbl">Priority <a href="https://1234567.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12">Customize</a></span><span id="custbody_priority_val">High</span></div><div id="field-help-index" data-nsp-shadow-surface="fixture-workbench"></div>`,
  repl: `<h1>REPL fail-closed fixture</h1><p>No NetSuite target, no script execution.</p><div id="repl-panel"></div>`,
};
const server = createServer((req, res) => {
  if (req.url === '/fixture.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(bundle); return; }
  const mode = req.url.slice(1);
  if (!(mode in pages)) { res.writeHead(404); res.end(); return; }
  // Inline handlers are intentional synthetic native behavior, never extension code.
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="en"><head><title>Local consolidation fixture</title><style>body{font:16px Arial;margin:24px;background:#fbf9f8;color:#312d2a}form{display:flex;gap:16px;align-items:center;flex-wrap:wrap;padding:20px;border:1px solid #d6d1cd}select,input,button{font:inherit;padding:8px}#popup{max-width:760px;margin-top:20px}</style></head><body>${pages[mode]}<script src="/fixture.js"></script></body></html>`);
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${server.address().port}`;
let harness;
function deepFind(selector) {
  function search(root) { const found = root.querySelector(selector); if (found) return found; for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) { const nested = search(el.shadowRoot); if (nested) return nested; } } return null; }
  return search(document);
}
async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true });
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    report.browserVersion = browser.version();
    return { navigate: (url) => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg),
      click: (selector) => page.locator(selector).click(), select: (selector, value) => page.locator(selector).selectOption(value),
      fill: (selector, value) => page.locator(selector).fill(value),
      screenshot: (name) => page.screenshot({ path: join(directory, name), fullPage: false }), viewport: (width) => page.setViewportSize({width,height:900}), close: () => browser.close() };
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  await driver.manage().window().setRect({ width: 1100, height: 1000 });
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  return { navigate: (url) => driver.get(url), evaluate: (fn, arg) => driver.executeScript(fn, arg),
    click: async (selector) => (await driver.executeScript(deepFind, selector)).click(),
    select: async (selector, value) => (await driver.executeScript(deepFind, `${selector} option[value="${value}"]`)).click(),
    fill: async (selector, value) => { const el = await driver.executeScript(deepFind, selector); await el.clear(); await el.sendKeys(value); },
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'), viewport: (width) => driver.manage().window().setRect({width,height:1000}), close: () => driver.quit() };
}
async function waitFor(fn) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (await harness.evaluate(fn)) return; await new Promise((done) => setTimeout(done, 50)); }
  throw new Error('Fixture did not settle.');
}
async function open(mode) {
  await harness.navigate(`${base}/${mode}`);
  await waitFor(() => Boolean(window.nativeFixture));
  if (mode === 'reporting') await harness.evaluate(() => window.nativeFixture.initializeReportingFixture());
  else await harness.evaluate((mode) => window.nativeFixture.start(mode), mode);
}
async function check(name, run) {
  try { await run(); assert.deepEqual(await harness.evaluate(() => window.fixtureErrors), []); report.checks.push({ name, result: 'passed' }); console.log(`PASS ${browserName}: ${name}`); }
  catch (error) { report.checks.push({ name, result: 'failed', message: String(error) }); throw error; }
}
try {
  harness = await startBrowser();
  await check('Batch ordinary listeners coexist; apply and disable restore native behavior', async () => {
    await open('batch');
    await harness.select('#region', 'east');
    assert.deepEqual(await harness.evaluate(() => [window.nativeCount, window.otherCount]), [0, 1]);
    await harness.click('#nsp-sfb-apply-button');
    assert.deepEqual(await harness.evaluate(() => [window.nativeCount, window.otherCount]), [1, 2]);
    await harness.evaluate(() => window.nativeFixture.language('fr'));
    await harness.screenshot('batch-fr.png');
    assert.equal(await harness.evaluate(() => document.querySelector('#region').value), 'east');
    await harness.evaluate(() => window.nativeFixture.stop());
    assert.equal(await harness.evaluate(() => document.querySelector('#region').getAttribute('onchange')), 'window.nativeCount++');
    await harness.select('#region', 'west');
    assert.deepEqual(await harness.evaluate(() => [window.nativeCount, window.otherCount]), [2, 3]);
  });
  await check('Cancel suppresses only native inline behavior and leaves sibling listeners intact', async () => {
    await open('cancel'); await harness.click('#_cancel');
    assert.deepEqual(await harness.evaluate(() => [window.nativeCount, window.otherCount, window.navCount]), [0, 1, 1]);
    await waitFor(() => document.querySelector('#_cancel').getAttribute('onclick') === 'window.nativeCount++');
    assert.equal(await harness.evaluate(() => document.querySelector('#_cancel').getAttribute('onclick')), 'window.nativeCount++');
    await harness.evaluate(() => window.nativeFixture.stop()); await harness.click('#_cancel');
    assert.deepEqual(await harness.evaluate(() => [window.nativeCount, window.otherCount, window.navCount]), [1, 2, 1]);
    await harness.screenshot('cancel-restored.png');
  });
  await check('Field Help unavailable setter stays disabled; French preserves draft input', async () => {
    await open('help');
    await harness.fill('[data-testid="advanced-field-help-live-value"]', 'Draft retained');
    await harness.evaluate(() => window.nativeFixture.language('fr'));
    const state = await harness.evaluate(() => {
      const host = document.querySelector('[data-nsp-shadow-surface="advanced-field-help-panel"]');
      return { language: host.lang, disabled: host.shadowRoot.querySelector('[data-testid="advanced-field-help-live-set"]').disabled,
        value: host.shadowRoot.querySelector('input').value, width: host.getBoundingClientRect().right <= innerWidth };
    });
    assert.deepEqual(state, { language: 'fr', disabled: true, value: 'Draft retained', width: true });
    await harness.screenshot('field-help-fr.png');
  });
  await check('Field Help View index opens read-only detail and verified definition; FR and narrow layout retain context', async () => {
    await open('view');
    await harness.fill('[data-testid="advanced-field-help-filter"]', 'priority');
    await harness.evaluate(() => window.nativeFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(() => {
      const root = document.querySelector('#field-help-index').shadowRoot;
      const filter = root.querySelector('input[type="search"]');
      return { value: filter.value, focused: root.activeElement === filter, count: root.querySelectorAll('[data-testid="advanced-field-help-inspect"]').length };
    }), { value: 'priority', focused: true, count: 1 });
    await harness.click('[data-testid="advanced-field-help-inspect"]');
    assert.deepEqual(await harness.evaluate(() => {
      const host = document.querySelector('#field-help-index').shadowRoot.querySelector('[data-nsp-afh-inspection]');
      return { language: host.lang, value: host.shadowRoot.querySelector('.nsp-afh__field-value').textContent,
        editingHidden: host.shadowRoot.querySelector('.nsp-afh__editor').hidden,
        definition: host.shadowRoot.querySelector('[data-testid="advanced-field-help-customization-link"]').href,
        requests: window.fieldHelpRequests };
    }), { language: 'fr', value: 'High', editingHidden: true, definition: 'https://1234567.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12', requests: 0 });
    await harness.screenshot('field-help-view-fr.png');
    await harness.viewport(390);
    assert.equal(await harness.evaluate(() => {
      const host = document.querySelector('#field-help-index').shadowRoot.querySelector('[data-nsp-afh-inspection]');
      return host.getBoundingClientRect().right <= innerWidth && host.shadowRoot.querySelector('.nsp-afh').scrollWidth <= host.clientWidth + 1;
    }), true);
    await harness.screenshot('field-help-view-fr-narrow.png');
    await harness.click('[data-testid="advanced-field-help-back"]');
    assert.equal(await harness.evaluate(() => document.querySelector('#field-help-index').shadowRoot.querySelector('input[type="search"]').value), 'priority');
    await harness.evaluate(() => window.nativeFixture.stop());
    assert.equal(await harness.evaluate(() => document.querySelector('#field-help-index').shadowRoot.querySelector('[data-nsp-advanced-field-help-panel]')), null);
    await harness.viewport(1100);
  });
  await check('Quick Finder nonempty and partial results; French preserves focused search', async () => {
    await open('reporting');
    await harness.evaluate(() => window.reportingFixture.mount('quick-finder'));
    await harness.fill('[data-testid="quick-finder-search"]', 'Order');
    await harness.click('[data-testid="quick-finder-search-button"]');
    await waitFor(() => window.reportingFixture.state().quickFinderRows === 1 && window.reportingFixture.state().quickFinderStatus.includes('Search complete'));
    assert.equal(await harness.evaluate(() => window.reportingFixture.find('.nsp-qf-table a').textContent), 'Order synchronization');
    await harness.fill('[data-testid="quick-finder-search"]', 'Order retained');
    await harness.evaluate(() => window.reportingFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(() => {
      const input = window.reportingFixture.find('[data-testid="quick-finder-search"]');
      return { value: input.value, focused: input.getRootNode().activeElement === input,
        language: window.reportingFixture.state().language,
        label: input.closest('label').querySelector('.nsp-rds-field-label').textContent };
    }), { value: 'Order retained', focused: true, language: 'fr', label: 'Nom ou ID de script' });
    await harness.screenshot('quick-finder-fr.png');
    await harness.evaluate(() => window.reportingFixture.network('partial'));
    await harness.click('[data-testid="quick-finder-search-button"]');
    await waitFor(() => /partiels/i.test(window.reportingFixture.state().quickFinderStatus));
    assert.equal(await harness.evaluate(() => window.reportingFixture.state().quickFinderRows), 1);
    await harness.screenshot('quick-finder-partial-fr.png');
    await harness.click('#reporting-close');
    assert.equal(await harness.evaluate(() => document.getElementById('fixture-reporting')), null);
  });
  await check('Integration report rows and detail-to-payload; partial pages and closed-panel cancellation', async () => {
    await open('reporting');
    await harness.evaluate(() => window.reportingFixture.mount('integration'));
    assert.equal(await harness.evaluate(() => window.reportingFixture.calls().requests.length), 0);
    await harness.select('[data-testid="integration-report-id"]', '42');
    await harness.click('[data-testid="integration-report-load"]');
    await waitFor(() => window.reportingFixture.state().integrationRows === 2 && window.reportingFixture.state().integrationStatus.includes('Log report ready'));
    await harness.click('.nsp-integration-table tbody tr:first-child button');
    await harness.click('[data-testid="integration-payload-load"]');
    await waitFor(() => window.reportingFixture.state().payload.includes('Fixture response 2'));
    assert.equal(await harness.evaluate(() => window.reportingFixture.calls().requests.filter((request) => request.value.includes('soapresponse.nl')).length), 1);
    await harness.fill('[data-testid="integration-report-filter"]', 'Fixture');
    await harness.evaluate(() => window.reportingFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(() => {
      const input = window.reportingFixture.find('[data-testid="integration-report-filter"]');
      return { value: input.value, focused: input.getRootNode().activeElement === input, language: window.reportingFixture.state().language };
    }), { value: 'Fixture', focused: true, language: 'fr' });
    await harness.screenshot('integration-payload-fr.png');
    await harness.evaluate(() => window.reportingFixture.find('.nsp-integration-payload-text').scrollIntoView({block:'center'}));
    await harness.screenshot('integration-payload-detail-fr.png');
    await harness.evaluate(() => window.reportingFixture.network('partial'));
    await harness.click('[data-testid="integration-report-load"]');
    await waitFor(() => /partiel/i.test(window.reportingFixture.state().integrationStatus));
    assert.equal(await harness.evaluate(() => window.reportingFixture.state().integrationRows), 2);
    assert.equal(await harness.evaluate(() => window.reportingFixture.state().payload), '');
    await harness.screenshot('integration-partial-fr.png');
    await harness.evaluate(() => { window.reportingFixture.network('defer'); window.reportingFixture.clearCalls(); });
    await harness.click('[data-testid="integration-report-load"]');
    await waitFor(() => window.reportingFixture.calls().requests.length === 1);
    await harness.click('#reporting-close');
    await waitFor(() => window.reportingFixture.calls().abortedRequests === 1);
    await harness.evaluate(() => window.reportingFixture.release());
    await harness.evaluate(async () => { await Promise.resolve(); await Promise.resolve(); });
    assert.equal(await harness.evaluate(() => window.reportingFixture.calls().requests.length), 1);
    assert.equal(await harness.evaluate(() => document.getElementById('fixture-reporting')), null);
  });
  await check('SOAP real copy controls report success and refusal; French and close preserve isolation', async () => {
    await open('reporting');
    await harness.evaluate(() => window.reportingFixture.mount('soap'));
    await harness.click('[data-testid="soap-copy-btn"]');
    await waitFor(() => window.reportingFixture.state().soapStatus === 'Copied');
    assert.equal(await harness.evaluate(() => window.reportingFixture.calls().copies.length), 1);
    assert.equal(await harness.evaluate(() => document.querySelector('[data-testid="soap-xml-modal"]')), null);
    await harness.evaluate(() => window.reportingFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(() => {
      const button = window.reportingFixture.find('[data-testid="soap-copy-btn"]');
      return { language: window.reportingFixture.state().language, label: button.textContent,
        focused: button.getRootNode().activeElement === button };
    }), { language: 'fr', label: 'Copier XML', focused: true });
    await harness.evaluate(() => window.reportingFixture.clipboard('reject'));
    await harness.click('[data-testid="soap-copy-btn"]');
    await waitFor(() => window.reportingFixture.state().soapStatus.includes('La copie a échoué'));
    assert.equal(await harness.evaluate(() => window.reportingFixture.calls().copies.length), 2);
    await harness.screenshot('soap-copy-rejected-fr.png');
    await harness.click('[data-testid="soap-close-btn"]');
    assert.equal(await harness.evaluate(() => window.reportingFixture.state().overlayCount), 0);
  });
  await check('REPL French retains source; mismatched page prevents execution', async () => {
    await open('repl');
    await harness.select('[data-testid="repl-studio-runtime"]', '1.0');
    await harness.fill('[data-testid="repl-studio-editor"]', 'return 42;');
    await harness.evaluate(() => window.nativeFixture.language('fr'));
    const retained = await harness.evaluate(() => {
      const root = document.querySelector('#repl-panel').shadowRoot;
      const editor = root.querySelector('textarea');
      return { source:editor.value, focused:root.activeElement === editor,
        language:root.querySelector('[data-nsp-repl-studio]').lang };
    });
    assert.deepEqual(retained, { source:'return 42;', focused:true, language:'fr' });
    await harness.click('[data-testid="repl-studio-run"]');
    await waitFor(() => document.querySelector('#repl-panel').shadowRoot.querySelector('[data-testid="repl-studio-status"]').textContent.includes('annulée'));
    await harness.screenshot('repl-blocked-fr.png');
    await harness.click('[data-testid="repl-studio-clear"]');
    assert.equal(await harness.evaluate(() => document.querySelector('#repl-panel').shadowRoot.querySelector('textarea').value), 'return 42;');
    await harness.evaluate(() => window.nativeFixture.stop());
    assert.equal(await harness.evaluate(() => Boolean(document.querySelector('#repl-panel').shadowRoot.querySelector('[data-nsp-repl-studio]'))), false);
  });
  await check('final fixture cleanup completes without errors', async () => {
    await harness.evaluate(async () => { await window.nativeFixture?.dispose(); await window.reportingFixture?.close(); });
  });
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during component qualification.');
  assert.equal(fingerprintPaths(process.cwd(), fixtureInputs), report.fixtureFingerprint, 'Fixture changed during component qualification.');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; process.exitCode = 1; console.error(error);
  await harness?.screenshot('failure.png').catch(() => undefined);
} finally {
  if (harness && report.result !== 'passed') await harness.evaluate(async () => { await window.nativeFixture?.dispose(); await window.reportingFixture?.close(); }).catch((error) => { report.cleanupError = String(error); });
  try { await harness?.close(); }
  catch (error) { report.result = 'failed'; report.cleanupError = String(error); process.exitCode = 1; }
  await new Promise((done) => server.close(done));
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
}
