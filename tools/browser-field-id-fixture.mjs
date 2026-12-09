// Source-level DOM qualification on synthetic pages, not installed-extension or live NetSuite UAT.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const browserName = process.argv[2];
if (!['chrome', 'firefox'].includes(browserName)) {
  throw new Error('Usage: node tools/browser-field-id-fixture.mjs chrome|firefox');
}

const root = process.cwd();
const directory = resolve('.local/qualification', `${browserName}-field-id-overlay`);
mkdirSync(directory, { recursive: true });
const report = {
  schemaVersion: 1,
  browser: browserName,
  browserVersion: '',
  environment: 'browser-source-fixture',
  featureId: 'field-id-overlay',
  coexistenceFeatureId: 'record-visual-tagger',
  sourceFingerprint: sourceFingerprint(root),
  fixtureFingerprint: fingerprintPaths(root, [
    'tools/browser-field-id-fixture.mjs',
    'tests/fixtures/fieldid-classic.html',
    'tests/fixtures/fieldid-redwood.html',
    'tests/fixtures/fieldid-next-shell.html',
  ]),
  limitations: [
    'Synthetic sanitized DOM only; no authenticated NetSuite account, records, or business data are accessed.',
    'Current source modules are bundled separately; this does not qualify installation, the packaged content loader, or a store artifact.',
    'Clipboard writeText is replaced by resolving and rejecting Promise mocks; native permissions and trusted-user-gesture behavior are not qualified.',
    'The Workbench launcher is stubbed to keep the source bundle narrow; the real Field ID panel renderer is exercised directly.',
    'Browser-language preference storage is stubbed; the real locale runtime and packaged English/French dictionaries are used.',
    'The Next checks cover fail-closed and same-origin embedded-document behavior only, not a live Next/JET profile.',
  ],
  startedAt: new Date().toISOString(),
  checks: [],
  screenshots: [],
};

const fixtureEntry = `
  import fieldEntry, { renderFieldIdOverlayPanel } from ${JSON.stringify(resolve('src/modules/field-id-overlay/module.entry.ts').replaceAll('\\', '/'))};
  import taggerEntry from ${JSON.stringify(resolve('src/modules/record-visual-tagger/module.entry.ts').replaceAll('\\', '/'))};
  import { resolveNetSuiteUiAdapter } from ${JSON.stringify(resolve('src/core/netsuite/ui-adapter.ts').replaceAll('\\', '/'))};
  import { getObserverBusDiagnostics, resetObserverBus } from ${JSON.stringify(resolve('src/core/observer/observer-bus.ts').replaceAll('\\', '/'))};
  import { initializeLocale, setLocalePreference } from ${JSON.stringify(resolve('src/ui/i18n.ts').replaceAll('\\', '/'))};

  const RECORD_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
  const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
  let fieldContext;
  let taggerContext;
  let fieldReports = [];
  let clipboardCalls = [];
  let clipboardMode = 'resolve';
  let capturedNative;
  let retainedPanelInput;

  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(text) {
        clipboardCalls.push(text);
        return Promise.resolve().then(() => {
          if (clipboardMode === 'reject') throw new Error('Synthetic clipboard rejection');
        });
      },
    },
  });

  function currentAdapter() {
    return resolveNetSuiteUiAdapter(document);
  }

  function findDeep(root, selector) {
    const direct = root.querySelector(selector);
    if (direct) return direct;
    for (const child of root.querySelectorAll('*')) {
      if (!child.shadowRoot) continue;
      const nested = findDeep(child.shadowRoot, selector);
      if (nested) return nested;
    }
    return null;
  }

  function fieldBadge(id, target = document) {
    const hosts = [...target.querySelectorAll('[data-nsp-field-id-badge="1"]')];
    return hosts.find((host) => host.getAttribute('data-nsp-field-id') === id);
  }

  function toastText() {
    const host = document.querySelector('[data-nsp-overlay-owner="field-id-overlay"][data-nsp-overlay-slot="copy-toast"]');
    return host?.shadowRoot?.querySelector('[role="status"]')?.textContent || '';
  }

  function panelRoot() {
    return document.getElementById('fixture-panel')?.querySelector('[data-nsp-shadow-surface="field-id-overlay"]')?.shadowRoot || null;
  }

  window.fieldIdFixture = {
    initialize: async () => {
      await initializeLocale();
      await setLocalePreference('en');
    },
    reset: async () => {
      fieldEntry.onDisable?.({ url: RECORD_URL });
      taggerEntry.onDisable?.({ url: RECORD_URL });
      resetObserverBus();
      fieldContext = undefined;
      taggerContext = undefined;
      fieldReports = [];
      clipboardCalls = [];
      clipboardMode = 'resolve';
      capturedNative = undefined;
      retainedPanelInput = undefined;
      await setLocalePreference('en');
    },
    captureNative: () => {
      const fields = currentAdapter().collectFields();
      capturedNative = {
        fields: fields.map((field) => ({ element: field.labelElement, html: field.labelElement.innerHTML })),
        memo: document.getElementById('memo'),
        memoValue: document.getElementById('memo')?.value,
        form: document.getElementById('native-record-form'),
      };
    },
    nativeIntact: () => Boolean(capturedNative
      && capturedNative.memo === document.getElementById('memo')
      && capturedNative.memoValue === document.getElementById('memo')?.value
      && capturedNative.form === document.getElementById('native-record-form')
      && capturedNative.fields.every(({ element, html }) => element.innerHTML === html)),
    startField: async (visibility = 'show_all') => {
      fieldReports = [];
      fieldContext = {
        url: document.body.dataset.pageTheme === 'next' ? NEXT_URL : RECORD_URL,
        settings: { visibility },
        uiAdapter: currentAdapter(),
        reportState: (...args) => fieldReports.push(args),
      };
      await fieldEntry.onEnable?.(fieldContext);
    },
    stopField: () => fieldEntry.onDisable?.(fieldContext || { url: RECORD_URL }),
    startTagger: async () => {
      taggerContext = {
        url: document.body.dataset.pageTheme === 'next' ? NEXT_URL : RECORD_URL,
        settings: { enableBuiltinRules: true },
        uiAdapter: currentAdapter(),
      };
      await taggerEntry.onEnable?.(taggerContext);
    },
    stopTagger: () => taggerEntry.onDisable?.(taggerContext || { url: RECORD_URL }),
    reports: () => fieldReports.map((entry) => [...entry]),
    diagnostics: getObserverBusDiagnostics,
    setClipboard: (mode) => { clipboardMode = mode; },
    clipboardCalls: () => [...clipboardCalls],
    clearClipboardCalls: () => { clipboardCalls = []; },
    clickBadge: (id) => fieldBadge(id)?.shadowRoot?.querySelector('button')?.click(),
    toastText,
    language: (value) => setLocalePreference(value),
    renderPanel: (query = '') => {
      const container = document.getElementById('fixture-panel');
      renderFieldIdOverlayPanel(container, query, { url: RECORD_URL, uiAdapter: currentAdapter() });
      retainedPanelInput = findDeep(container, '[data-testid="field-id-overlay-search"]');
    },
    setPanelQuery: (query, start = 0, end = query.length) => {
      retainedPanelInput.focus();
      retainedPanelInput.value = query;
      retainedPanelInput.dispatchEvent(new Event('input', { bubbles: true }));
      retainedPanelInput.setSelectionRange(start, end);
    },
    panelState: () => {
      const shadow = panelRoot();
      const input = shadow?.querySelector('[data-testid="field-id-overlay-search"]');
      const visibleRows = [...(shadow?.querySelectorAll('tbody tr') || [])].filter((row) => !row.hidden);
      return {
        exists: Boolean(shadow),
        sameInput: input === retainedPanelInput,
        query: input?.value || '',
        selectionStart: input?.selectionStart,
        selectionEnd: input?.selectionEnd,
        focused: shadow?.activeElement === input,
        ariaLabel: input?.getAttribute('aria-label') || '',
        visibleText: visibleRows.map((row) => row.textContent),
        status: shadow?.querySelector('[data-testid="field-id-overlay-status"]')?.textContent || '',
        language: shadow?.querySelector('[data-testid="field-id-overlay-panel"]')?.lang || '',
      };
    },
    clickPanelGo: (id) => {
      const shadow = panelRoot();
      const row = [...(shadow?.querySelectorAll('tbody tr') || [])]
        .find((candidate) => candidate.querySelector('code')?.textContent === id);
      row?.querySelector('button')?.click();
    },
  };
`;

await build({
  configFile: false,
  logLevel: 'error',
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{
    name: 'isolated-field-id-fixture',
    enforce: 'pre',
    resolveId(id) {
      const normalized = id.replaceAll('\\', '/');
      if (id === 'field-id-fixture' || normalized.endsWith('/field-id-fixture')) return '\0field-id-fixture';
      if (id === 'wxt/browser') return '\0wxt/browser';
      if (normalized.endsWith('/storage/ui-language-preference')) return '\0fixture-storage';
      if (normalized.endsWith('/core/ui-kit/workbench')) return '\0fixture-workbench';
      return undefined;
    },
    load(id) {
      if (id === '\0field-id-fixture') return fixtureEntry;
      if (id === '\0wxt/browser') {
        return 'export const browser = {i18n:{getMessage:()=>"",getUILanguage:()=>"en-US"}};';
      }
      if (id === '\0fixture-storage') {
        return `
          export const readUiLanguagePreference = async () => ({preference:'auto'});
          export const setUiLanguagePreference = async () => undefined;
          export const subscribeToUiLanguagePreference = () => () => undefined;`;
      }
      if (id === '\0fixture-workbench') return 'export const openWorkbench = () => {};';
      return undefined;
    },
  }],
  build: {
    outDir: join(directory, 'fixture-bundle'),
    emptyOutDir: false,
    lib: {
      entry: 'field-id-fixture',
      formats: ['iife'],
      name: 'FieldIdFixture',
      fileName: () => 'fixture.js',
    },
  },
});

const fixtureBundle = readFileSync(join(directory, 'fixture-bundle/fixture.js'));
const errorCollector = `window.fieldIdFixtureErrors = [];
  window.addEventListener('error', (event) => window.fieldIdFixtureErrors.push(event.message || 'Resource error'), true);
  window.addEventListener('unhandledrejection', (event) => window.fieldIdFixtureErrors.push(String(event.reason)));`;
const fixtureStyle = `<style>
  body{font:16px system-ui,sans-serif;background:#fbf9f8;color:#312d2a;margin:32px}
  .uir-page-title,[data-automation-id="header-title-wrapper"]{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:20px 0;border-bottom:1px solid #d6d1cd;margin-bottom:24px}
  .title{font:600 24px system-ui,sans-serif;margin:0}.uir-field-wrapper{display:flex;align-items:center;gap:8px;margin:12px 0}
  input{padding:8px;width:240px}button{padding:8px 16px}table{margin-top:24px;border-collapse:collapse}th,td{padding:8px;border:1px solid #d6d1cd}
  #fixture-panel{margin-top:28px;max-width:760px}
</style>`;

function withFixtureRuntime(html) {
  const withStyle = html.includes('</head>') ? html.replace('</head>', `${fixtureStyle}</head>`) : `<head>${fixtureStyle}</head>${html}`;
  const runtime = `<section id="fixture-panel"></section><script src="/fixture-errors.js"></script><script src="/fixture.js"></script>`;
  return withStyle.includes('</body>') ? withStyle.replace('</body>', `${runtime}</body>`) : `${withStyle}${runtime}`;
}

function fixtureResponse(response, html, includeRuntime = true) {
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; form-action 'none'",
  });
  response.end(`<!doctype html><html lang="en">${includeRuntime ? withFixtureRuntime(html) : html}</html>`);
}

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
  const path = requestUrl.pathname;
  if (path === '/fixture-errors.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end(errorCollector);
    return;
  }
  if (path === '/fixture.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end(fixtureBundle);
    return;
  }
  if (path === '/classic' || path === '/redwood') {
    const mode = path.slice(1);
    fixtureResponse(response, readFileSync(resolve(`tests/fixtures/fieldid-${mode}.html`), 'utf8'));
    return;
  }
  if (path === '/unknown-next') {
    fixtureResponse(response, '<head><title>Unknown Next fixture</title></head><body data-page-theme="next"><oj-form-layout><label>Generic UI label</label></oj-form-layout></body>');
    return;
  }
  if (path === '/next/sales-order/42') {
    const next = readFileSync(resolve('tests/fixtures/fieldid-next-shell.html'), 'utf8')
      .replace('<iframe id="classicIframe"></iframe>', '<iframe id="classicIframe" src="/app/accounting/transactions/salesord.nl?id=42"></iframe>');
    fixtureResponse(response, next);
    return;
  }
  if (path === '/app/accounting/transactions/salesord.nl' && requestUrl.searchParams.get('id') === '42') {
    fixtureResponse(response, readFileSync(resolve('tests/fixtures/fieldid-classic.html'), 'utf8'), false);
    return;
  }
  if (path === '/app/accounting/transactions/salesord.nl' && requestUrl.searchParams.get('id') === '43') {
    fixtureResponse(response, '<head><title>Replacement form</title></head><body><label for="custbody_replacement">Replacement field</label><input id="custbody_replacement" value="Preserved replacement"></body>', false);
    return;
  }
  response.writeHead(404);
  response.end();
});

await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
let harness;

async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    let pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    report.browserVersion = browser.version();
    return {
      navigate: async (url) => { pageErrors = []; await page.goto(url); },
      evaluate: (fn, arg) => page.evaluate(fn, arg),
      errors: () => [...pageErrors],
      screenshot: (name) => page.screenshot({ path: join(directory, name), fullPage: true }),
      close: () => browser.close(),
    };
  }
  const driver = await new Builder()
    .forBrowser('firefox')
    .setFirefoxOptions(new firefox.Options().addArguments('-headless'))
    .build();
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  await driver.manage().window().setRect({ width: 1280, height: 900 });
  return {
    navigate: (url) => driver.get(url),
    evaluate: (fn, arg) => driver.executeScript(fn, arg),
    errors: () => [],
    screenshot: async (name) => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64'),
    close: () => driver.quit(),
  };
}

async function waitFor(predicate, arg) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    if (await harness.evaluate(predicate, arg)) return;
    await new Promise((ready) => setTimeout(ready, 60));
  }
  throw new Error('Fixture condition did not settle.');
}

async function openFixture(path) {
  await harness.navigate(`${baseUrl}${path}`);
  await waitFor(() => Boolean(window.fieldIdFixture));
  await harness.evaluate(() => window.fieldIdFixture.initialize());
}

async function saveScreenshot(name) {
  await harness.screenshot(name);
  report.screenshots.push(name);
}

async function check(name, action) {
  try {
    await action();
    const inPageErrors = await harness.evaluate(() => window.fieldIdFixtureErrors || []);
    assert.deepEqual(inPageErrors, [], 'Unexpected window error or unhandled rejection.');
    assert.deepEqual(harness.errors(), [], 'Unexpected browser page error.');
    report.checks.push({ name, result: 'passed' });
    console.log(`PASS ${browserName}: ${name}`);
  } catch (error) {
    report.checks.push({ name, result: 'failed', message: String(error) });
    throw error;
  }
}

try {
  harness = await startBrowser();
  for (const mode of ['classic', 'redwood']) {
    await check(`${mode}: sibling Shadow badges preserve native form`, async () => {
      await openFixture(`/${mode}`);
      await harness.evaluate(async () => {
        window.fieldIdFixture.captureNative();
        await window.fieldIdFixture.startField('show_all');
      });
      await waitFor(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3);
      const result = await harness.evaluate(() => {
        const hosts = [...document.querySelectorAll('[data-nsp-field-id-badge="1"]')];
        // Literal native anchors from these independently authored fixtures,
        // not an expected placement computed by the production field reader.
        const anchors = new Map([
          ['entity', document.querySelector('#entity_fs_lbl, [data-ns-tooltip-field="entity"]')],
          ['memo', document.querySelector('label[for="memo"]')],
          ['custbody_priority', document.getElementById('custbody_priority_fs_lbl')],
        ]);
        return {
          count: hosts.length,
          intact: window.fieldIdFixture.nativeIntact(),
          isolated: hosts.every((host) => {
            const anchor = anchors.get(host.getAttribute('data-nsp-field-id'));
            const slot = host.closest('[data-nsp-placement-slot]');
            const besideLabel = slot?.getAttribute('data-nsp-placement-slot') === 'after' && anchor?.nextElementSibling === slot;
            const insideCell = slot?.getAttribute('data-nsp-placement-slot') === 'append'
              && anchor?.matches('td, th') && slot.parentElement === anchor;
            return anchor && slot && host.parentElement === slot && (besideLabel || insideCell)
              && host.getAttribute('data-nsp-injected') === 'field-id-overlay'
              && host.getAttribute('data-nsp-shadow-surface') === 'field-id-overlay'
              && host.shadowRoot?.querySelector('button[type="button"] svg');
          }),
          draft: document.getElementById('memo')?.value,
        };
      });
      assert.deepEqual(result, { count: 3, intact: true, isolated: true, draft: 'Unsaved native draft' });
      await saveScreenshot(`${mode}-badges.png`);
      await harness.evaluate(() => window.fieldIdFixture.stopField());
      assert.equal((await harness.evaluate(() => window.fieldIdFixture.diagnostics())).activeRoots, 0);
    });

    await check(`${mode}: clipboard resolution and rejection stay truthful`, async () => {
      await openFixture(`/${mode}`);
      await harness.evaluate(() => window.fieldIdFixture.startField('show_all'));
      await waitFor(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3);
      await harness.evaluate(() => window.fieldIdFixture.clickBadge('memo'));
      await waitFor(() => window.fieldIdFixture.toastText() === 'Copied: memo');
      assert.deepEqual(await harness.evaluate(() => window.fieldIdFixture.clipboardCalls()), ['memo']);

      await harness.evaluate(async () => {
        await window.fieldIdFixture.language('fr');
        window.fieldIdFixture.setClipboard('reject');
        window.fieldIdFixture.clearClipboardCalls();
        document.getElementById('memo').focus();
        window.fieldIdFixture.clickBadge('memo');
      });
      await waitFor(() => window.fieldIdFixture.toastText() === 'Impossible de copier l’identifiant du champ.');
      const failure = await harness.evaluate(() => ({
        calls: window.fieldIdFixture.clipboardCalls(),
        focused: document.activeElement === document.getElementById('memo'),
        draft: document.getElementById('memo').value,
        fallback: Boolean(document.querySelector('textarea')),
      }));
      assert.deepEqual(failure, { calls: ['memo'], focused: true, draft: 'Unsaved native draft', fallback: false });
      await harness.evaluate(() => window.fieldIdFixture.stopField());
      assert.equal((await harness.evaluate(() => window.fieldIdFixture.diagnostics())).activeSubscriptions, 0);
    });

    await check(`${mode}: panel keeps query and focus across English/French`, async () => {
      await openFixture(`/${mode}`);
      await harness.evaluate(() => {
        window.fieldIdFixture.renderPanel();
        window.fieldIdFixture.setPanelQuery('priority', 1, 4);
      });
      const english = await harness.evaluate(() => window.fieldIdFixture.panelState());
      assert.equal(english.sameInput && english.focused, true);
      assert.equal(english.query, 'priority');
      assert.deepEqual([english.selectionStart, english.selectionEnd], [1, 4]);
      assert.equal(english.visibleText.length, 1);
      assert.match(english.visibleText[0], /custbody_priority/i);
      assert.equal(await harness.evaluate(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length), 0);

      await harness.evaluate(() => window.fieldIdFixture.language('fr'));
      await waitFor(() => window.fieldIdFixture.panelState().language === 'fr');
      const french = await harness.evaluate(() => window.fieldIdFixture.panelState());
      assert.equal(french.sameInput && french.focused, true);
      assert.equal(french.query, 'priority');
      assert.deepEqual([french.selectionStart, french.selectionEnd], [1, 4]);
      assert.notEqual(french.ariaLabel, english.ariaLabel);
      assert.equal(await harness.evaluate(() => document.documentElement.lang), 'en');

      const nativeOutline = await harness.evaluate(() => document.getElementById('custbody_priority_fs_lbl').style.outline);
      await harness.evaluate(() => window.fieldIdFixture.clickPanelGo('custbody_priority'));
      await waitFor(() => Boolean(document.querySelector('[data-nsp-overlay-owner="field-id-overlay"]')));
      assert.equal(await harness.evaluate(() => document.getElementById('custbody_priority_fs_lbl').style.outline), nativeOutline);
      assert.equal(await harness.evaluate(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length), 0);
      await saveScreenshot(`${mode}-panel-fr.png`);
      await harness.evaluate(() => window.fieldIdFixture.stopField());
      assert.equal((await harness.evaluate(() => window.fieldIdFixture.diagnostics())).activeRoots, 0);
    });

    await check(`${mode}: both activation orders retain the other module`, async () => {
      await openFixture(`/${mode}`);
      await harness.evaluate(async () => {
        await window.fieldIdFixture.startField('show_all');
        await window.fieldIdFixture.startTagger();
      });
      await waitFor(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3
        && Boolean(document.getElementById('nsp-record-visual-tagger-container')));
      await harness.evaluate(() => window.fieldIdFixture.stopField());
      assert.equal(await harness.evaluate(() => Boolean(document.getElementById('nsp-record-visual-tagger-container'))
        && document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 0), true);
      await harness.evaluate(() => {
        const status = document.querySelector('#status_val,.uir-record-status');
        status.textContent = 'Pending Billing';
      });
      await waitFor(() => document.getElementById('nsp-record-visual-tagger-container')?.shadowRoot?.textContent.includes('Pending Billing'));
      await harness.evaluate(() => window.fieldIdFixture.stopTagger());
      assert.equal((await harness.evaluate(() => window.fieldIdFixture.diagnostics())).activeRoots, 0);

      await harness.evaluate(async () => {
        await window.fieldIdFixture.startTagger();
        await window.fieldIdFixture.startField('show_all');
      });
      await waitFor(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3
        && Boolean(document.getElementById('nsp-record-visual-tagger-container')));
      await harness.evaluate(() => window.fieldIdFixture.stopTagger());
      assert.equal(await harness.evaluate(() => !document.getElementById('nsp-record-visual-tagger-container')
        && document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3), true);
      await harness.evaluate(() => document.getElementById('native-record-form').insertAdjacentHTML('beforeend',
        '<div><label for="custbody_delayed">Delayed native field</label><input id="custbody_delayed" value="Retained"></div>'));
      await waitFor(() => document.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 4);
      assert.equal(await harness.evaluate(() => document.getElementById('memo').value === 'Unsaved native draft'
        && document.getElementById('custbody_delayed').value === 'Retained'), true);
      await harness.evaluate(() => window.fieldIdFixture.stopField());
      const diagnostics = await harness.evaluate(() => window.fieldIdFixture.diagnostics());
      assert.deepEqual({ roots: diagnostics.activeRoots, subscriptions: diagnostics.activeSubscriptions }, { roots: 0, subscriptions: 0 });
    });
  }

  await check('Next: unknown JET structure fails closed', async () => {
    await openFixture('/unknown-next');
    await harness.evaluate(async () => {
      await window.fieldIdFixture.startField('show_all');
      window.fieldIdFixture.renderPanel();
    });
    await waitFor(() => window.fieldIdFixture.reports().some(([state, reason]) => state === 'blocked' && reason === 'ui-unavailable'));
    const state = await harness.evaluate(() => ({
      reports: window.fieldIdFixture.reports(),
      badges: document.querySelectorAll('[data-nsp-field-id-badge="1"]').length,
      panel: window.fieldIdFixture.panelState(),
    }));
    assert.equal(state.badges, 0);
    assert.equal(state.panel.exists, true);
    assert.match(state.panel.status, /not recognized|still loading/i);
    await saveScreenshot('next-unknown-blocked.png');
    await harness.evaluate(() => window.fieldIdFixture.stopField());
    assert.equal((await harness.evaluate(() => window.fieldIdFixture.diagnostics())).activeRoots, 0);
  });

  await check('Next: embedded Classic replacement cleans detached documents', async () => {
    await harness.navigate(`${baseUrl}/next/sales-order/42`);
    await waitFor(() => Boolean(window.fieldIdFixture)
      && Boolean(document.getElementById('classicIframe')?.contentDocument?.getElementById('memo')));
    await harness.evaluate(() => window.fieldIdFixture.initialize());
    await harness.evaluate(() => window.fieldIdFixture.startField('show_all'));
    await waitFor(() => document.getElementById('classicIframe').contentDocument
      .querySelectorAll('[data-nsp-field-id-badge="1"]').length === 3);
    await harness.evaluate(async () => {
      const first = document.getElementById('classicIframe');
      window.detachedFieldDocument = first.contentDocument;
      window.detachedFieldHosts = [...first.contentDocument.querySelectorAll('[data-nsp-field-id-badge="1"]')];
      window.detachedDraft = first.contentDocument.getElementById('memo').value;
      const replacement = document.createElement('iframe');
      replacement.id = 'classicIframe';
      replacement.src = '/app/accounting/transactions/salesord.nl?id=43';
      const loaded = new Promise((resolve) => replacement.addEventListener('load', resolve, { once: true }));
      first.replaceWith(replacement);
      await loaded;
    });
    await waitFor(() => document.getElementById('classicIframe')?.contentDocument
      ?.querySelectorAll('[data-nsp-field-id-badge="1"]').length === 1);
    const replacement = await harness.evaluate(() => ({
      currentId: document.getElementById('classicIframe').contentDocument
        .querySelector('[data-nsp-field-id-badge="1"]')?.getAttribute('data-nsp-field-id'),
      currentValue: document.getElementById('classicIframe').contentDocument
        .getElementById('custbody_replacement')?.value,
      oldDisconnected: window.detachedFieldHosts.every((host) => !host.isConnected),
      oldDraft: window.detachedDraft,
      topBadges: document.querySelectorAll('[data-nsp-field-id-badge="1"]').length,
    }));
    assert.deepEqual(replacement, {
      currentId: 'custbody_replacement',
      currentValue: 'Preserved replacement',
      oldDisconnected: true,
      oldDraft: 'Unsaved native draft',
      topBadges: 0,
    });
    await saveScreenshot('next-embedded-replacement.png');
    await harness.evaluate(() => window.fieldIdFixture.stopField());
    const finalState = await harness.evaluate(() => ({
      currentBadges: document.getElementById('classicIframe').contentDocument.querySelectorAll('[data-nsp-field-id-badge="1"]').length,
      oldBadges: window.detachedFieldDocument.querySelectorAll('[data-nsp-field-id-badge="1"]').length,
      diagnostics: window.fieldIdFixture.diagnostics(),
    }));
    assert.equal(finalState.currentBadges, 0);
    assert.equal(finalState.oldBadges, 0);
    assert.deepEqual(
      { roots: finalState.diagnostics.activeRoots, subscriptions: finalState.diagnostics.activeSubscriptions },
      { roots: 0, subscriptions: 0 },
    );
  });

  report.result = 'passed';
} catch (error) {
  report.result = 'failed';
  report.error = String(error);
  process.exitCode = 1;
  try {
    await harness?.screenshot('failure.png');
    report.screenshots.push('failure.png');
  } catch {
    // The original failure remains authoritative when screenshot capture is unavailable.
  }
  console.error(error);
} finally {
  try {
    await harness?.close();
  } catch (error) {
    report.result = 'failed';
    report.cleanupError = String(error);
    process.exitCode = 1;
  }
  await new Promise((closed) => server.close(closed));
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'fixture.json'), `${JSON.stringify(report, null, 2)}\n`);
}
