// Disposable localhost fixture of actual source; never uses a NetSuite session or installed extension.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox [report-directory]');
const directory = resolve(process.argv[3] ?? '.local/qualification/line-numbers-162', engine);
mkdirSync(directory, { recursive: true });
const report = {
  engine, environment: 'synthetic-browser-actual-source', sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-sublist-line-numbers-fixture.mjs']),
  checks: [], captures: [], limitations: [
    'Local synthetic Classic, embedded Classic and role-grid DOM; no authenticated NetSuite, installed extension or JET qualification.',
    'Rows are locally inserted/moved/removed by the fixture. No native account mutation is performed.',
    'Browser API transport is refused; the line-ID-shaped peer badge exercises DOM preservation only, not the peer lifecycle or clipboard.',
    'Screenshots require visual review; geometry assertions cover numbering-column left alignment and overflow only. Role-grid tracks are fixture CSS.',
    'The unstyled line-ID-shaped label may wrap across the narrow synthetic role-grid number track; peer visual coexistence is not qualified.',
  ],
};
const source = JSON.stringify(resolve('src/modules/sublist-line-numbers/module.entry.ts').replaceAll('\\', '/'));
const entry = `
import entry, {applySublistLineNumbers} from ${source};
window.fixtureErrors=[];
window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
let doc, container, a, b, c, input, nativeCell, ownedCell, inputEvents, observer, mutationCount, peerBadge, peerShadow, peerClicks;
const settle=()=>new Promise(resolve=>setTimeout(resolve,80));
const numbers=()=>Array.from(doc.querySelectorAll('.pt-line-number-cell'),cell=>cell.textContent);
window.fixture={
 async start(profile){
  entry.onDisable();document.body.replaceChildren();
  document.body.className='nsp-fixture';document.body.removeAttribute('data-page-theme');
  const title=document.createElement('h1');title.textContent='Synthetic sublist numbering — '+profile;document.body.append(title);
  doc=document;
  if(profile==='embedded-classic'){
   document.body.setAttribute('data-page-theme','next');
   const frame=document.createElement('iframe');frame.id='classicIframe';frame.style.width='100%';frame.style.height='280px';document.body.append(frame);doc=frame.contentDocument;
  }else if(profile==='role-grid')document.body.setAttribute('data-page-theme','redwood');
  const host=doc.createElement('div');host.className='nsp-fixture-surface';doc.body.append(host);
  host.innerHTML=profile==='role-grid'
   ? '<div role="grid" data-ns-sublist-id="item"><div role="row"><div role="columnheader">Item</div><div role="columnheader">Quantity</div></div><div role="row" id="a"><div role="gridcell">Synthetic A</div><div role="gridcell">2</div></div><div role="row" id="b"><div role="gridcell">Synthetic B</div><div role="gridcell">3</div></div><div role="row" id="c"><div role="gridcell">Synthetic C</div><div role="gridcell">4</div></div></div>'
   : '<table id="item_splits"><tbody><tr class="uir-machine-headerrow"><td>Item</td><td>Quantity</td></tr><tr id="a"><td>Synthetic A</td><td>2</td></tr><tr id="b"><td>Synthetic B</td><td>3</td></tr><tr id="c"><td>Synthetic C</td><td>4</td></tr></tbody></table>';
  const style=doc.createElement('style');style.textContent='.nsp-fixture-surface {font:14px Arial;color:#161514;background:#fff;padding:12px}.nsp-fixture-surface table {border-collapse:collapse;width:100%}.nsp-fixture-surface td,.nsp-fixture-surface [role="gridcell"],.nsp-fixture-surface [role="columnheader"] {padding:8px;border:1px solid #ddd}.nsp-fixture-surface [role="row"] {display:grid;grid-template-columns:minmax(120px,1fr) 90px}.nsp-fixture-surface [role="row"]:has(> [data-nsp-sublist-line-number-cell="1"]) {grid-template-columns:48px minmax(120px,1fr) 90px}.nsp-fixture-surface input {width:100px}';doc.head.append(style);
  a=doc.getElementById('a');b=doc.getElementById('b');c=doc.getElementById('c');container=a.parentElement;nativeCell=a.firstElementChild;
  input=doc.createElement('input');input.value='Unsaved fixture';nativeCell.append(input);inputEvents=0;input.addEventListener('input',()=>inputEvents++);
  entry.onPageLoad({url:'https://synthetic.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1'});await settle();
  ownedCell=a.firstElementChild;peerBadge=doc.createElement('span');peerBadge.className='nsp-line-id-badge';peerShadow=peerBadge.attachShadow({mode:'open'});peerShadow.innerHTML='<span>key synthetic123</span>';peerClicks=0;peerBadge.addEventListener('click',()=>peerClicks++);ownedCell.append(peerBadge);input.focus();return numbers();
 },
 async prepend(){
  const row=doc.createElement(a.tagName);if(a.tagName!=='TR')row.setAttribute('role','row');row.id='new';
  const cell=doc.createElement(nativeCell.tagName);if(a.tagName!=='TR')cell.setAttribute('role','gridcell');cell.textContent='Synthetic new';
  const quantity=cell.cloneNode();quantity.textContent='5';row.append(cell,quantity);container.insertBefore(row,a);await settle();
  input.dispatchEvent(new Event('input'));peerBadge.click();return {numbers:numbers(),references:a.children[1]===nativeCell&&a.firstElementChild===ownedCell,value:input.value,focused:doc.activeElement===input,inputEvents,peerPreserved:peerBadge.parentElement===ownedCell&&peerBadge.shadowRoot===peerShadow&&peerShadow.textContent==='key synthetic123'&&peerClicks===1};
 },
 async reorder(){container.insertBefore(c,doc.getElementById('new'));await settle();return {numbers:numbers(),first:c.firstElementChild.textContent};},
 async remove(){const before=[a.firstElementChild.textContent,b.firstElementChild.textContent];doc.getElementById('new').remove();await settle();return {before,numbers:numbers(),rows:Array.from(container.children).filter(row=>['c','a','b'].includes(row.id)).map(row=>row.id)};},
 geometry(){
  const rows=Array.from(container.children).filter(row=>['c','a','b'].includes(row.id));
  const header=doc.querySelector('.pt-line-number-header');
  const left=header.getBoundingClientRect().left;
  return {aligned:rows.every(row=>Math.abs(row.firstElementChild.getBoundingClientRect().left-left)<1),overflow:doc.documentElement.scrollWidth>doc.documentElement.clientWidth};
 },
 async quiet(){mutationCount=0;observer=new MutationObserver(records=>mutationCount+=records.length);observer.observe(doc.body,{childList:true,subtree:true,characterData:true});const inserted=applySublistLineNumbers(doc);await settle();observer.disconnect();return {inserted,mutationCount};},
 async cleanup(){entry.onDisable();await settle();return {residue:doc.querySelectorAll('.pt-line-number-header,.pt-line-number-cell,[data-nsp-placement-slot]').length,native:a.firstElementChild===nativeCell,value:input.value,rows:Array.from(container.children).filter(row=>['c','a','b'].includes(row.id)).map(row=>row.id)};},
};
`;
await build({ configFile: false, logLevel: 'error', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'line-number-fixture', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('/line-number-fixture') || id === 'line-number-fixture') return '\0fixture';
    if (id === 'wxt/browser') return '\0browser';
  }, load(id) {
    if (id === '\0fixture') return entry;
    if (id === '\0browser') return 'export const browser={i18n:{getMessage:()=>"",getUILanguage:()=>"en"},runtime:{sendMessage:async()=>{throw new Error("No fixture transport")}}};';
  } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'line-number-fixture', formats: ['iife'], name: 'LineNumberFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const server = createServer((request, response) => {
  response.writeHead(200, { 'content-type': request.url === '/fixture.js' ? 'text/javascript' : 'text/html' });
  response.end(request.url === '/fixture.js' ? bundle : '<!doctype html><html><head><meta charset="utf-8"></head><body><script src="/fixture.js"></script></body></html>');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let close, evaluate, screenshot;
try {
  const url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    const browser = await chromium.launch({ headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url); await page.waitForFunction(() => window.fixture);
    evaluate = (fn, argument) => page.evaluate(fn, argument);
    screenshot = path => page.screenshot({ path, fullPage: true });
  } else {
    const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
    close = () => driver.quit(); await driver.manage().window().setRect({ width: 1100, height: 720 }); await driver.get(url);
    evaluate = (fn, argument) => driver.executeScript('return (' + fn.toString() + ')(arguments[0]);', argument);
    screenshot = async path => writeFileSync(path, Buffer.from(await driver.takeScreenshot(), 'base64'));
    await driver.wait(async () => evaluate(() => Boolean(window.fixture)), 10000);
  }
  for (const profile of ['classic', 'embedded-classic', 'role-grid']) {
    assert.deepEqual(await evaluate(profile => window.fixture.start(profile), profile), ['1', '2', '3']);
    assert.deepEqual(await evaluate(() => window.fixture.prepend()), { numbers: ['1', '2', '3', '4'], references: true, value: 'Unsaved fixture', focused: true, inputEvents: 1, peerPreserved: true });
    assert.deepEqual(await evaluate(() => window.fixture.reorder()), { numbers: ['1', '2', '3', '4'], first: '1' });
    assert.deepEqual(await evaluate(() => window.fixture.remove()), { before: ['3', '4'], numbers: ['1', '2', '3'], rows: ['c', 'a', 'b'] });
    assert.deepEqual(await evaluate(() => window.fixture.quiet()), { inserted: 0, mutationCount: 0 });
    assert.deepEqual(await evaluate(() => window.fixture.geometry()), { aligned: true, overflow: false });
    const numbered = `${profile}-numbered.png`; await screenshot(join(directory, numbered)); report.captures.push(numbered);
    assert.deepEqual(await evaluate(() => window.fixture.cleanup()), { residue: 0, native: true, value: 'Unsaved fixture', rows: ['c', 'a', 'b'] });
    const cleaned = `${profile}-cleanup.png`; await screenshot(join(directory, cleaned)); report.captures.push(cleaned);
    assert.deepEqual(await evaluate(() => window.fixtureErrors), []);
    report.checks.push(`${profile}: lifecycle prepend/reorder/remove, native identity/value/focus/listener, no-op quiescence, numbering-column left alignment/overflow and cleanup`);
  }
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  console.log(`${engine}: ${report.checks.length} source-fixture profiles passed.`);
} catch (error) { report.failure = String(error); throw error; }
finally { await close?.(); await new Promise(done => server.close(done)); writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
