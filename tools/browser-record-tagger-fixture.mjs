// Source-level DOM qualification on synthetic pages, not installed-extension or live NetSuite UAT.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const browserName = process.argv[2];
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Usage: node tools/browser-record-tagger-fixture.mjs chrome|firefox');
const root = process.cwd();
const directory = resolve('.local/qualification', `${browserName}-record-tagger`);
mkdirSync(directory, { recursive: true });
const report = {
  schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-source-fixture',
  featureId: 'record-visual-tagger', sourceFingerprint: sourceFingerprint(root),
  fixtureFingerprint: fingerprintPaths(root, ['tools/browser-record-tagger-fixture.mjs',
    'tests/fixtures/record-visual-tagger-classic.html', 'tests/fixtures/record-visual-tagger-redwood.html']),
  limitations: ['Synthetic Classic and Redwood DOM, not authenticated NetSuite.',
    'Source module bundled separately; this does not qualify installation or the packaged content loader.',
    'Browser-language and preference persistence edges are stubbed; real locale service and dictionaries are used.',
    'No Next/JET, native sidebar, permission, update or combined-feature browser qualification.'],
  startedAt: new Date().toISOString(), checks: [],
};
const fixtureEntry = `
  import { entry } from ${JSON.stringify(resolve('src/modules/record-visual-tagger/module.entry.ts').replaceAll('\\', '/'))};
  import { resolveNetSuiteUiAdapter } from ${JSON.stringify(resolve('src/core/netsuite/ui-adapter.ts').replaceAll('\\', '/'))};
  import { initializeLocale, setLocalePreference } from ${JSON.stringify(resolve('src/ui/i18n.ts').replaceAll('\\', '/'))};
  import { getObserverBusDiagnostics, subscribeDomMutations } from ${JSON.stringify(resolve('src/core/observer/observer-bus.ts').replaceAll('\\', '/'))};
  const context = { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    uiAdapter: resolveNetSuiteUiAdapter(document), settings: { enableBuiltinRules: true } };
  let stopOther;
  const otherRecords = [];
  window.taggerFixture = {
    start: async () => {
      await initializeLocale();
      stopOther = subscribeDomMutations('fixture-independent-reader', (records) => otherRecords.push(...records.map(r => r.type)));
      entry.onEnable(context);
    },
    language: (value) => setLocalePreference(value),
    stop: () => entry.onDisable(context),
    stopOther: () => stopOther(),
    otherRecords: () => [...otherRecords],
    diagnostics: getObserverBusDiagnostics,
  };
`;
await build({ configFile: false, logLevel: 'error',
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'isolated-record-tagger-fixture', enforce: 'pre',
    resolveId(id) {
      if (id === 'tagger-fixture' || id.replaceAll('\\', '/').endsWith('/tagger-fixture')) return '\0tagger-fixture';
      if (id === 'wxt/browser') return '\0wxt/browser';
      if (id.replaceAll('\\', '/').endsWith('/storage/ui-language-preference')) return '\0fixture-storage';
    },
    load(id) {
      if (id === '\0tagger-fixture') return fixtureEntry;
      if (id === '\0wxt/browser') return 'export const browser = {i18n:{getMessage:()=>"",getUILanguage:()=>"en-US"}};';
      if (id === '\0fixture-storage') return `
        export const readUiLanguagePreference = async () => ({preference:'auto'});
        export const setUiLanguagePreference = async () => undefined;
        export const subscribeToUiLanguagePreference = () => () => undefined;`;
    },
  }],
  build: { outDir: join(directory, 'fixture-bundle'), emptyOutDir: false,
    lib: { entry: 'tagger-fixture', formats: ['iife'], name: 'TaggerFixture', fileName: () => 'fixture.js' } },
});
const fixtureBundle = readFileSync(join(directory, 'fixture-bundle/fixture.js'));
const server = createServer((request, response) => {
  if (request.url === '/fixture-errors.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end(`window.taggerFixtureErrors = [];
      window.addEventListener('error', (event) => window.taggerFixtureErrors.push(event.message || 'Resource error'), true);
      window.addEventListener('unhandledrejection', (event) => window.taggerFixtureErrors.push(String(event.reason)));`);
    return;
  }
  if (request.url === '/fixture.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end(fixtureBundle); return;
  }
  const mode = request.url === '/classic' ? 'classic' : request.url === '/redwood' ? 'redwood' : undefined;
  if (!mode) { response.writeHead(404); response.end(); return; }
  const html = readFileSync(resolve(`tests/fixtures/record-visual-tagger-${mode}.html`), 'utf8');
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'none'" });
  response.end(`<!doctype html><html lang="en">${html.replace('</head>', `<style>
    body{font:16px system-ui,sans-serif;background:#fbf9f8;color:#312d2a;margin:32px}
    .uir-page-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:20px 0;border-bottom:1px solid #d6d1cd;margin-bottom:24px}
    .title{font:600 24px system-ui,sans-serif;margin:0} form{margin-top:32px} input{padding:8px;width:240px}
    button{padding:8px 16px} .uir-record-status,#status_val{margin:16px 0}
    </style></head>`)}<script src="/fixture-errors.js"></script><script src="/fixture.js"></script></html>`);
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
let harness;
async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', (error) => console.error(`Fixture page error: ${error.message}`));
    report.browserVersion = browser.version();
    return { navigate: (url) => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg),
      resize: (width) => page.setViewportSize({ width, height: 800 }),
      screenshot: (name) => page.screenshot({ path: join(directory, name) }), close: () => browser.close() };
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  await driver.manage().window().setRect({ width: 1280, height: 800 });
  return { navigate: (url) => driver.get(url), evaluate: (fn, arg) => driver.executeScript(fn, arg),
    resize: (width) => driver.manage().window().setRect({ width, height: 800 }),
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'), close: () => driver.quit() };
}
async function waitFor(predicate) {
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    if (await harness.evaluate(predicate)) return;
    await new Promise((ready) => setTimeout(ready, 60));
  }
  throw new Error('Fixture condition did not settle.');
}
async function check(name, action) {
  try {
    await action();
    assert.deepEqual(await harness.evaluate(() => window.taggerFixtureErrors), [], 'Unexpected fixture runtime error.');
    report.checks.push({ name, result: 'passed' }); console.log(`PASS ${browserName}: ${name}`);
  }
  catch (error) { report.checks.push({ name, result: 'failed', message: String(error) }); throw error; }
}
try {
  harness = await startBrowser();
  for (const mode of ['classic', 'redwood']) {
    await check(`${mode}: native status, shared badges and SVGs`, async () => {
      await harness.navigate(`${baseUrl}/${mode}`);
      await waitFor(() => Boolean(window.taggerFixture));
      await harness.evaluate(() => window.taggerFixture.start());
      await waitFor(() => document.getElementById('nsp-record-visual-tagger-container')?.shadowRoot?.querySelectorAll('.nsp-rds-badge').length === 2);
      const result = await harness.evaluate(() => {
        const shadow = document.getElementById('nsp-record-visual-tagger-container').shadowRoot;
        return { labels: [...shadow.querySelectorAll('.nsp-rds-badge')].map((el) => el.textContent), icons: shadow.querySelectorAll('svg').length,
          color: getComputedStyle(shadow.querySelector('.nsp-rds-badge')).color };
      });
      assert.deepEqual(result.labels, [mode === 'classic' ? 'Paid In Full' : 'Credit Hold', 'VIP Customer']);
      assert.equal(result.icons, 2); assert.notEqual(result.color, 'rgba(0, 0, 0, 0)');
      await harness.screenshot(`${mode}-en.png`);
    });
    await check(`${mode}: French without replacing the host or changing native draft/language`, async () => {
      await harness.evaluate(() => {
        window.retainedTaggerHost = document.getElementById('nsp-record-visual-tagger-container');
        window.taggerFixture.language('fr');
      });
      await waitFor(() => window.retainedTaggerHost.shadowRoot.textContent.includes('Client VIP'));
      assert.equal(await harness.evaluate(() => window.retainedTaggerHost === document.getElementById('nsp-record-visual-tagger-container')
        && document.documentElement.lang === 'en' && document.getElementById('memo').value === 'Unsaved native draft'
        && window.retainedTaggerHost.shadowRoot.querySelector('[role="status"]').getAttribute('aria-label') === 'Repères de la fiche'), true);
      await harness.resize(500);
      assert.equal(await harness.evaluate(() => {
        const box = window.retainedTaggerHost.getBoundingClientRect();
        return box.width > 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
      }), true);
      await harness.screenshot(`${mode}-fr-narrow.png`);
      await harness.resize(1280);
    });
    await check(`${mode}: characterData and native header replacement`, async () => {
      await harness.evaluate(() => { document.querySelector('#status_val,.uir-record-status').firstChild.data = 'Closed'; });
      await waitFor(() => window.retainedTaggerHost.shadowRoot.querySelector('[data-testid="record-tag-status-approved"]')?.textContent === 'Closed');
      await harness.evaluate(() => {
        const old = document.querySelector('.uir-page-title');
        const next = document.createElement('div'); next.className = old.className;
        const title = document.createElement('span'); title.className = 'title'; title.textContent = 'Replacement native title';
        next.append(title); old.replaceWith(next);
      });
      await waitFor(() => document.querySelector('.uir-page-title').contains(window.retainedTaggerHost));
    });
    await check(`${mode}: disable removes owned UI and subscriptions only`, async () => {
      await harness.evaluate(() => window.taggerFixture.stop());
      assert.equal(await harness.evaluate(() => !document.getElementById('nsp-record-visual-tagger-container')
        && !document.querySelector('[data-nsp-placement-slot]') && Boolean(document.getElementById('native-save'))
        && document.getElementById('memo').value === 'Unsaved native draft'), true);
      const diagnostics = await harness.evaluate(() => window.taggerFixture.diagnostics());
      assert.equal(diagnostics.activeSubscriptions, 1);
      assert.equal(diagnostics.activeRoots, 1);
      const records = await harness.evaluate(() => window.taggerFixture.otherRecords());
      assert(records.length > 0); assert(records.every((type) => type === 'childList'));
      await harness.evaluate(() => window.taggerFixture.stopOther());
      assert.equal((await harness.evaluate(() => window.taggerFixture.diagnostics())).activeRoots, 0);
    });
  }
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = String(error); process.exitCode = 1;
  await harness?.screenshot('failure.png').catch(() => undefined); console.error(error);
} finally {
  try { await harness?.close(); }
  catch (error) { report.result = 'failed'; report.cleanupError = String(error); process.exitCode = 1; }
  await new Promise((closed) => server.close(closed));
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'fixture.json'), `${JSON.stringify(report, null, 2)}\n`);
}
