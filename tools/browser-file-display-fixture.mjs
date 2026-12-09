// Actual source renderers on disposable synthetic documents; no NetSuite session.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox <report-directory>');
const directory = resolve(process.argv[3] ?? '.local/qualification/file-display', engine);
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const report = { engine, environment: 'browser-source-fixture', sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-file-display-fixture.mjs']), checks: [], captures: [],
  limitations: ['Synthetic data, source renderers, no authenticated NetSuite or packaged content-loader qualification.',
    'Dark and narrow captures document current appearance; they do not qualify theme or small-screen support.',
    'Clipboard and writes are unavailable; no account credentials, business data or remote endpoints.'] };
const entry = `
import {renderFileGridList} from ${modulePath('src/modules/file-cabinet-explorer/components/file-grid-list.ts')};
import {EXPLORER_CSS} from ${modulePath('src/modules/file-cabinet-explorer/explorer-style.ts')};
import {renderStockLensPopover,cleanupStockLensHover} from ${modulePath('src/modules/stock-lens-hover/module.entry.ts')};
window.fixtureErrors=[];window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.fixture={render(mode){
 cleanupStockLensHover(document);document.body.replaceChildren();
 const frame=document.createElement('iframe');frame.title='File Cabinet synthetic surface';frame.style.cssText='width:100%;height:280px;border:0';document.body.append(frame);
 const doc=frame.contentDocument;const style=doc.createElement('style');style.textContent=EXPLORER_CSS;doc.head.append(style);
 const container=doc.createElement('div');container.className='nsp-fc-explorer';container.style.cssText='height:auto;min-height:0';doc.body.append(container);
 const folder={id:'42',name:'R&D — Équipe 日本'};
 const file={id:'50',name:'Planning & integration.js',extension:'js',folderId:'42',size:1200,type:'JAVASCRIPT',url:'/synthetic',lastModified:'2026-09-30'};
 window.selected=[];renderFileGridList(container,{files:[file],subfolders:[folder],viewMode:mode,sortField:'name',sortDirection:'asc',onSelectFile:x=>window.selected.push(x.id),onOpenFile:x=>window.selected.push(x.id),onSelectFolder:x=>window.selected.push(x.id),onSortChange:()=>{}});
 renderStockLensPopover(document,{itemId:'50',itemNumber:'Synthetic item — R&D',totalAvailable:12,totalOnHand:14,totalCommitted:2,totalOnOrder:0,locations:[{locationName:'Île — R&D',onHand:14,committed:2,available:12,onOrder:0}]});
 return {literal:container.textContent.includes(folder.name),folderName:container.querySelector('.nsp-fc-grid-name,strong').textContent,ownDocument:[...container.querySelectorAll('*')].every(x=>x.ownerDocument===doc),icons:container.querySelectorAll('svg[data-nsp-icon]').length,stock:document.getElementById('nsp-stock-lens-popover').shadowRoot.textContent.includes('Île — R&D')};
},click(){const frame=document.querySelector('iframe');frame.contentDocument.querySelector('.nsp-fc-grid-card,tbody tr').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return window.selected;},
cleanup(){cleanupStockLensHover(document);return document.getElementById('nsp-stock-lens-popover')===null;}};`;
await build({ configFile: false, logLevel: 'error', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'synthetic-display', enforce: 'pre', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('display-fixture')) return '\0display';
    if (id === 'wxt/browser') return '\0browser';
  }, load(id) {
    if (id === '\0display') return entry;
    if (id === '\0browser') return 'export const browser={i18n:{getMessage:()=>"",getUILanguage:()=>"en-US"}};';
  } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'display-fixture', formats: ['iife'], name: 'DisplayFixture', fileName: () => 'fixture.js' } } });
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const server = createServer((req, res) => {
  if (req.url === '/fixture.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); res.end(bundle); }
  else { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><html><head><meta charset="utf-8"></head><body class="ns-redwood" style="margin:16px;font:14px Arial;background:Canvas;color:CanvasText"><script src="/fixture.js"></script></body></html>'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let evaluate, screenshot, viewport, theme, close;
try {
  const url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    const browser = await chromium.launch({ headless: true });
    close = () => browser.close();
    const page = await browser.newPage();
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url); await page.waitForFunction(() => window.fixture);
    evaluate = fn => page.evaluate(fn); screenshot = path => page.screenshot({ path, fullPage: true });
    viewport = (width, height) => page.setViewportSize({ width, height });
    theme = async value => { await page.emulateMedia({ colorScheme: value }); await page.evaluate(color => { document.documentElement.style.colorScheme = color; }, value); };
  } else {
    const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
    close = () => driver.quit();
    await driver.get(url);
    evaluate = fn => driver.executeScript('return (' + fn.toString() + ')();');
    screenshot = async path => writeFileSync(path, Buffer.from(await driver.takeScreenshot(), 'base64'));
    viewport = (width, height) => driver.manage().window().setRect({ width, height });
    theme = value => driver.executeScript('document.documentElement.style.colorScheme=arguments[0]', value);
    await driver.wait(async () => evaluate(() => Boolean(window.fixture)), 10000);
  }
  for (const [width, height, color] of [[1100, 760, 'light'], [1100, 760, 'dark'], [390, 720, 'light'], [390, 720, 'dark']]) {
    await viewport(width, height); await theme(color);
    for (const mode of ['list', 'grid']) {
      const state = await evaluate(mode === 'list' ? () => window.fixture.render('list') : () => window.fixture.render('grid'));
      assert.equal(state.literal, true); assert.equal(state.ownDocument, true); assert.equal(state.stock, true); assert.ok(state.icons >= 2);
      assert.equal(state.folderName, 'R&D — Équipe 日本');
      assert.deepEqual(await evaluate(() => window.fixture.click()), ['42']);
      assert.deepEqual(await evaluate(() => window.fixtureErrors), []);
      const name = `${mode}-${width}-${color}.png`;
      await screenshot(join(directory, name)); report.captures.push(name);
      assert.equal(await evaluate(() => window.fixture.cleanup()), true);
      report.checks.push(`${mode}/${width}/${color}: literal display, iframe ownership, callback and cleanup`);
    }
  }
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  console.log(`${engine}: ${report.checks.length} display checks passed.`);
} catch (error) { report.failure = String(error); throw error; }
finally { await close?.(); await new Promise(done => server.close(done)); writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
