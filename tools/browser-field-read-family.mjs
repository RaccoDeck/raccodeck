// Real browser rendering of local synthetic source fixtures. No NetSuite session.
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
if (!['chrome', 'firefox'].includes(browserName)) throw new Error('Use chrome|firefox.');
const directory = resolve('.local/qualification/field-read-family', browserName + '-components');
mkdirSync(directory, { recursive: true });
const sourcePath = (path) => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const inputs = ['tools/browser-field-read-family.mjs'];
const report = { schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'browser-component-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), inputs),
  startedAt: new Date().toISOString(), checks: [], limitations: [
    'Synthetic localhost sources and Workbench ShadowRoots, not authenticated NetSuite or an installed content-script world.',
    'The NetSuite URL allowlist is substituted only for this exact localhost origin. Production host rejection is unit-tested, not qualified by this UI fixture.',
    'The actual target session, adapter, collectors, lifecycle, renderers and locale dictionaries run. Clipboard and language preference persistence are explicit mocks.',
    'No request is forwarded, no native write API is available, and no real clipboard or NetSuite permission is exercised.',
    'An embedded synthetic Classic document does not qualify native JET components or real account schemas.',
  ] };
const entry = `
  import { renderJsonFieldInspectorPanel } from ${sourcePath('src/modules/json-field-inspector/module.entry.ts')};
  import { renderFormFieldDocumentationGeneratorPanel } from ${sourcePath('src/modules/form-field-documentation-generator/module.entry.ts')};
  import { LifecycleScope } from ${sourcePath('src/core/lifecycle-scope.ts')};
  import { resolveNetSuiteUiAdapter } from ${sourcePath('src/core/netsuite/ui-adapter.ts')};
  import { getObserverBusDiagnostics } from ${sourcePath('src/core/observer/observer-bus.ts')};
  import { initializeLocale, setLocalePreference } from ${sourcePath('src/ui/i18n.ts')};
  let jsonScope, formScope;
  window.fixtureErrors = []; window.fixtureCopies = []; window.fixtureRequests = 0;
  window.addEventListener('error', e => window.fixtureErrors.push(e.message));
  window.addEventListener('unhandledrejection', e => window.fixtureErrors.push(String(e.reason)));
  window.fetch = async () => { window.fixtureRequests++; throw new Error('No fixture network forwarding'); };
  let clipboardMode = 'success', resolveClipboard;
  Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText:async text => {
    if (clipboardMode === 'error') throw new Error('Synthetic clipboard refusal');
    if (clipboardMode === 'pending') await new Promise(resolve => { resolveClipboard = resolve; });
    window.fixtureCopies.push(text);
  }}});
  window.fieldReadFixture = {
    async start() {
      await initializeLocale(); await setLocalePreference('en');
      jsonScope = new LifecycleScope(); formScope = new LifecycleScope();
      const context = {url:location.href, uiAdapter:resolveNetSuiteUiAdapter(document)};
      for (const id of ['json-panel','form-panel']) { const host=document.getElementById(id); host.attachShadow({mode:'open'}).append(document.createElement('div')); }
      renderJsonFieldInspectorPanel(document.getElementById('json-panel').shadowRoot.firstElementChild, {...context,scope:jsonScope});
      renderFormFieldDocumentationGeneratorPanel(document.getElementById('form-panel').shadowRoot.firstElementChild, {...context,scope:formScope});
    },
    language: setLocalePreference,
    clipboard: mode => { clipboardMode=mode; },
    resolveClipboard: () => resolveClipboard?.(),
    closeJson: () => jsonScope.dispose(),
    close: async () => { await jsonScope?.dispose(); await formScope?.dispose(); },
    subscriptions: () => getObserverBusDiagnostics().activeSubscriptions,
  };
`;
await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'field-read-local-fixture', enforce: 'pre', resolveId(id) {
    if (id.endsWith('field-read-fixture')) return '\0field-read-entry';
    if (id === 'wxt/browser') return '\0field-read-browser';
    if (id.endsWith('/ui-language-preference')) return '\0field-read-locale';
    if (id.endsWith('/ui-kit/workbench')) return '\0field-read-workbench';
    if (id.endsWith('/hosts')) return '\0field-read-hosts';
  }, load(id) {
    if (id === '\0field-read-entry') return entry;
    if (id === '\0field-read-browser') return "export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};";
    if (id === '\0field-read-locale') return "export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};";
    if (id === '\0field-read-workbench') return 'export const openWorkbench=()=>{};';
    if (id === '\0field-read-hosts') return `export * from ${sourcePath('src/core/netsuite/hosts.ts')};
      export function resolveSameOriginNetSuiteHttpsUrl(value,base) { try { const target=new URL(value,base);return target.origin===location.origin && new URL(base).origin===location.origin ? target : undefined; } catch { return undefined; } }`;
  } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'field-read-fixture', formats: ['iife'], name: 'FieldReadFixture', fileName: () => 'fixture.js' } } });
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
report.fixtureBundleFingerprint = fingerprintPaths(directory, ['bundle/fixture.js']);
const sourceMarkup = `<fieldset><legend>Order information</legend>
  <div class="uir-field-wrapper" data-nsps-label="Order payload"><label id="custbody_payload_fs_lbl" for="custbody_payload">Order payload</label><textarea id="custbody_payload">{"order":"SO-042","token":"synthetic-do-not-copy","lines":[{"item":"Copper cable","quantity":4}]}</textarea></div>
  <div class="uir-field-wrapper" data-nsps-label="Shipping payload"><label id="custbody_shipping_fs_lbl" for="custbody_shipping">Shipping payload</label><textarea id="custbody_shipping">{"method":"Ground","packages":2}</textarea></div>
  <div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo *</label><input id="memo" required value="Deliver before Friday"></div>
  </fieldset><table id="item_splits" class="uir-machine-table" aria-label="Items"><thead><tr><th id="item_col">Item</th><th id="quantity_col">Quantity</th></tr></thead><tbody><tr><td>Copper cable</td><td>4</td></tr></tbody></table>`;
const server = createServer((req, res) => {
  if (req.url === '/fixture.js') { res.writeHead(200, {'content-type':'text/javascript'}); res.end(bundle); return; }
  if (!req.url?.startsWith('/app/')) { res.writeHead(404); res.end(); return; }
  const embedded = req.url.includes('embedded=1'); const content = req.url.includes('content=1');
  res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><html lang="en"><head><title>Order inspection fixture</title><style>body{font:16px Arial;margin:24px;background:#fbf9f8;color:#312d2a}#source{margin-bottom:24px}#source textarea{max-width:260px}#panels{display:grid;gap:24px}#classicIframe{width:100%;height:240px}fieldset{border:1px solid #d6d1cd}h1{font-size:24px}</style></head><body ${embedded?'data-page-theme="next"':''}>${content ? sourceMarkup : `<h1>Read-only field tools — source fixture</h1><p>No NetSuite account. Clipboard results are synthetic.</p><div id="source">${embedded ? '<iframe id="classicIframe" src="/app/accounting/transactions/salesord.nl?id=42&content=1"></iframe>' : sourceMarkup}</div><div id="panels"><div id="json-panel" data-nsp-shadow-surface="fixture-workbench"></div><div id="form-panel" data-nsp-shadow-surface="fixture-workbench"></div></div><script src="/fixture.js"></script>`}</body></html>`);
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${server.address().port}`;
let harness;
function deepFind(selector) {
  const search = root => { const found=root.querySelector(selector); if(found)return found; for(const el of root.querySelectorAll('*')) {if(el.shadowRoot){const child=search(el.shadowRoot);if(child)return child;}} return null; };
  return search(document);
}
async function startBrowser() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({channel:'chromium',headless:true}); const page = await browser.newPage({viewport:{width:1100,height:950}});
    report.browserVersion=browser.version();
    return {navigate:url=>page.goto(url),evaluate:(fn,arg)=>page.evaluate(fn,arg),click:selector=>page.locator(selector).click(),
      // Default caret hiding temporarily edits native input styles and would
      // correctly invalidate the read-only snapshot we are observing.
      screenshot:name=>page.screenshot({path:join(directory,name),caret:'initial'}),viewport:width=>page.setViewportSize({width,height:950}),close:()=>browser.close()};
  }
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
  await driver.manage().window().setRect({width:1100,height:1050});report.browserVersion=String((await driver.getCapabilities()).get('browserVersion'));
  return {navigate:url=>driver.get(url),evaluate:(fn,arg)=>driver.executeScript(fn,arg),click:async selector=>(await driver.executeScript(deepFind,selector)).click(),
    screenshot:async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64'),viewport:width=>driver.manage().window().setRect({width,height:1050}),close:()=>driver.quit()};
}
async function waitFor(fn) { const end=Date.now()+10000;while(Date.now()<end){if(await harness.evaluate(fn))return;await new Promise(done=>setTimeout(done,50));}throw new Error('Fixture did not settle.'); }
async function open(embedded=false) {
  await harness.navigate(base+'/app/accounting/transactions/salesord.nl?id=42'+(embedded?'&embedded=1':''));
  await waitFor(()=>Boolean(window.fieldReadFixture));
  await harness.evaluate(()=>window.fieldReadFixture.start());
}
async function check(name,run) { try {await run();assert.deepEqual(await harness.evaluate(()=>window.fixtureErrors),[]);report.checks.push({name,result:'passed'});console.log(`PASS ${browserName}: ${name}`);}catch(error){report.checks.push({name,result:'failed',message:String(error)});throw error;} }
try {
  harness=await startBrowser();
  await check('Both panels capture nonempty visible evidence without modifying native inputs',async()=>{
    await open();assert(await harness.evaluate(()=>document.getElementById('json-panel').shadowRoot.textContent.includes('SO-042')));
    assert(await harness.evaluate(()=>document.getElementById('form-panel').shadowRoot.querySelector('textarea').value.includes('Deliver before Friday')));
    assert.equal(await harness.evaluate(()=>document.getElementById('custbody_payload').value.includes('synthetic-do-not-copy')),true);
    assert.equal(await harness.evaluate(()=>window.fixtureRequests),0);
  });
  await check('French retains JSON selection and focused Markdown preview selection',async()=>{
    await harness.click('[data-testid="json-field-select"][data-field-id="custbody_shipping"]');
    await harness.evaluate(()=>{const input=document.getElementById('form-panel').shadowRoot.querySelector('textarea');input.focus();input.setSelectionRange(4,18);window.fixturePreview=input;window.fixturePreviewValue=input.value;});
    await harness.evaluate(()=>window.fieldReadFixture.language('fr'));
    assert.deepEqual(await harness.evaluate(()=>{const root=document.getElementById('form-panel').shadowRoot;const input=root.querySelector('textarea');return [input===window.fixturePreview,input.value===window.fixturePreviewValue,input.selectionStart,input.selectionEnd,root.activeElement===input,input.lang];}),[true,true,4,18,true,'en']);
    assert(await harness.evaluate(()=>document.getElementById('json-panel').shadowRoot.querySelector('pre').textContent.includes('Ground')));
    await harness.screenshot('field-read-family-fr.png');
    await harness.evaluate(()=>document.getElementById('form-panel').scrollIntoView());
    await harness.screenshot('form-documentation-fr.png');
  });
  await check('JSON copy exports sanitized data only and reports confirmed success',async()=>{
    await harness.click('[data-testid="json-field-copy-report"]');
    await waitFor(()=>window.fixtureCopies.length===1);
    assert(await harness.evaluate(()=>window.fixtureCopies[0].includes('[redacted]')&&!window.fixtureCopies[0].includes('synthetic-do-not-copy')));
  });
  await check('Form copy failure and changed evidence are visible, then explicit refresh recaptures',async()=>{
    await harness.evaluate(()=>window.fieldReadFixture.clipboard('error'));await harness.click('[data-testid="form-doc-copy-json"]');
    await waitFor(()=>document.getElementById('form-panel').shadowRoot.querySelector('[role="status"]').textContent.includes('échoué'));
    await harness.evaluate(()=>{window.fieldReadFixture.clipboard('success');document.getElementById('memo').value='Updated delivery note';});
    await harness.click('[data-testid="form-doc-copy-json"]');
    await waitFor(()=>document.getElementById('form-panel').shadowRoot.querySelector('[role="status"]').textContent.includes('ont changé'));
    await harness.click('[data-testid="form-doc-refresh"]');
    await waitFor(()=>document.getElementById('form-panel').shadowRoot.querySelector('textarea').value.includes('Updated delivery note'));
    await harness.viewport(390);await harness.evaluate(()=>document.getElementById('json-panel').scrollIntoView());
    await harness.screenshot('field-read-family-fr-narrow.png');
    await harness.evaluate(()=>document.getElementById('form-panel').scrollIntoView());
    await harness.screenshot('form-documentation-fr-narrow.png');
    assert(await harness.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));await harness.viewport(1100);
  });
  await check('Closing JSON during copy leaves Form active and prevents late JSON UI updates',async()=>{
    await harness.evaluate(()=>window.fieldReadFixture.clipboard('pending'));await harness.click('[data-testid="json-field-copy-report"]');
    // Changed native memo is not a JSON source, so the pending JSON operation is valid.
    await harness.evaluate(()=>window.fieldReadFixture.closeJson());
    assert.equal(await harness.evaluate(()=>document.getElementById('json-panel').shadowRoot.querySelector('[data-nsp-json-field-inspector]')),null);
    assert(await harness.evaluate(()=>window.fieldReadFixture.subscriptions()>0));
    await harness.evaluate(()=>{window.fieldReadFixture.resolveClipboard();window.fieldReadFixture.clipboard('success');});
    await harness.click('[data-testid="form-doc-copy-json"]');
    await waitFor(()=>document.getElementById('form-panel').shadowRoot.querySelector('[role="status"]').textContent.includes('copié'));
    await harness.evaluate(()=>window.fieldReadFixture.close());await waitFor(()=>window.fieldReadFixture.subscriptions()===0);
  });
  await check('Replacing embedded Classic at the same URL invalidates both captures',async()=>{
    await open(true);assert(await harness.evaluate(()=>document.getElementById('json-panel').shadowRoot.querySelector('pre').textContent.includes('SO-042')));
    await harness.evaluate(()=>{const old=document.getElementById('classicIframe');const next=document.createElement('iframe');next.id=old.id;next.src=old.src;old.replaceWith(next);});
    await waitFor(()=>document.getElementById('json-panel').shadowRoot.querySelector('[role="status"]').textContent.includes('target changed'));
    assert(await harness.evaluate(()=>[...document.getElementById('form-panel').shadowRoot.querySelectorAll('button')].every(button=>button.disabled)));
    await harness.screenshot('field-read-family-stale-frame.png');
    await harness.evaluate(()=>window.fieldReadFixture.close());await waitFor(()=>window.fieldReadFixture.subscriptions()===0);
  });
  await check('Removing a panel inside Shadow DOM disposes its subscriptions without closing its parent scope',async()=>{
    await open();
    const before=await harness.evaluate(()=>window.fieldReadFixture.subscriptions());
    await harness.evaluate(()=>{
      window.fixtureSubscriptionsBeforeRemoval=window.fieldReadFixture.subscriptions();
      window.removedPanel=document.getElementById('json-panel').shadowRoot.querySelector('[data-nsp-json-field-inspector]');
      window.removedPanelText=window.removedPanel.textContent;
      window.removedPanel.remove();
    });
    await waitFor(()=>window.fieldReadFixture.subscriptions()<window.fixtureSubscriptionsBeforeRemoval);
    assert(await harness.evaluate(()=>window.fieldReadFixture.subscriptions()>0));
    await harness.evaluate(()=>window.fieldReadFixture.language('fr'));
    assert.equal(await harness.evaluate(()=>window.removedPanel.textContent===window.removedPanelText),true);
    await harness.click('[data-testid="form-doc-copy-json"]');await waitFor(()=>window.fixtureCopies.length===1);
    assert((await harness.evaluate(()=>window.fieldReadFixture.subscriptions()))<before);
    await harness.evaluate(()=>window.fieldReadFixture.close());await waitFor(()=>window.fieldReadFixture.subscriptions()===0);
  });
  assert.equal(sourceFingerprint(process.cwd()),report.sourceFingerprint,'Sources changed during qualification.');
  assert.equal(fingerprintPaths(process.cwd(),inputs),report.fixtureFingerprint,'Fixture changed during qualification.');
  report.result='passed';
} catch(error) { report.result='failed';report.error=String(error);if(harness)await harness.screenshot('failure.png');throw error; }
finally { report.finishedAt=new Date().toISOString();writeFileSync(join(directory,'checks.json'),JSON.stringify(report,null,2)+'\n');await harness?.close();await new Promise(done=>server.close(done)); }
