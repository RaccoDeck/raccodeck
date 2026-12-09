// Real source lifecycles on anonymous localhost DOM. Never opens an account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const argumentsWithoutProfile = process.argv.slice(2).filter(argument => !argument.startsWith('--profile='));
const profile = process.argv.slice(2).find(argument => argument.startsWith('--profile='))?.slice('--profile='.length) ?? 'script';
const [engine, output, driver] = argumentsWithoutProfile;
assert.ok(['chrome', 'firefox'].includes(engine) && output, 'Use chrome|firefox <fresh .local root> [existing Firefox driver] [--profile=script|customer-search-date-time]');
assert.ok(['script', 'customer-search-date-time'].includes(profile), `Unknown fixture profile: ${profile}`);
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Previous reports preserved');
if (engine === 'firefox') assert.ok(driver && existsSync(resolve(driver)), 'Existing driver only; no downloads');
mkdirSync(directory, { recursive: true });
const tools = ['tools/browser-date-counter-coexistence.mjs'];
const report = { engine, profile, result: 'running', environment: 'anonymous-localhost-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), tools), checks: [], errors: [],
  limitations: ['Actual counter/date entries, observer bus and UI adapter on authored DOM, not an installed extension or NetSuite UAT.',
    'HTTPS NetSuite context URL is explicit fixture input; browser stays localhost. No host guard replaced, API or positive write receiver provided.',
    'Input edits affect synthetic fields only; no business data, live module activation, storage/preferences, account date parsing or universal shell coverage qualified.',
    'CSS zoom is a declared synthetic rendering approximation, not browser UI zoom or authenticated NetSuite geometry.',
    'Firefox error streams unavailable; document error/CSP health checked. Screenshots require human review.'] };
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import counter from ${source('src/modules/field-maxlength-counter/module.entry.ts')};
import date from ${source('src/modules/datetime-format-assistant/module.entry.ts')};
import {resolveNetSuiteUiAdapter} from ${source('src/core/netsuite/ui-adapter.ts')};
import {getObserverBusDiagnostics} from ${source('src/core/observer/observer-bus.ts')};
import {setTestLocale,disposeLocaleRuntime} from ${source('src/ui/i18n.ts')};
const profile=${JSON.stringify(profile)};
const ctx={url:profile==='customer-search-date-time'?'https://1234567.app.netsuite.com/app/common/search/search.nl?searchtype=Customer':'https://1234567.app.netsuite.com/app/common/scripting/script.nl?id=1670',uiAdapter:resolveNetSuiteUiAdapter(document)};
const native=[...document.querySelectorAll('input')],calendar=document.getElementById('calendar');
setTestLocale('en');
if(profile==='script'){for(let i=0;i<4;i++){const old=document.createElement('span');old.dataset.nspMaxlengthCounter='1';native[0].parentElement.append(old);}native[0].setAttribute('data-nsp-mlc-field','1');}
let fixtureLocale='en',stressLabels=false;
function updateLabels(){const labels=[['Entity_DATECREATEDfrom_fs_lbl','FROM','DEPUIS'],['Entity_DATECREATEDto_fs_lbl','TO','À']];for(const [id,normal,french] of labels){const label=document.getElementById(id);if(label)label.textContent=stressLabels?(fixtureLocale==='fr'?french+' — libellé de filtre volontairement long':normal+' — deliberately long filter label'):normal;}}
window.fixture={
 counterOn(){counter.onEnable(ctx);},counterOff(){counter.onDisable(ctx);},dateOn(){date.onEnable(ctx);},dateOff(){date.onDisable(ctx);},
 reset(){counter.onDisable(ctx);date.onDisable(ctx);},
 activate(dateEnabled,counterEnabled,order='date-first'){this.reset();for(const owner of order==='date-first'?['date','counter']:['counter','date']){if(owner==='date'&&dateEnabled)this.dateOn();if(owner==='counter'&&counterEnabled)this.counterOn();}},
 locale(value){fixtureLocale=value;setTestLocale(value);updateLabels();},stress(value){stressLabels=Boolean(value);updateLabels();},scale(value){document.body.style.zoom=String(value);return document.body.style.zoom;},
 replace(){const old=native[0],next=old.cloneNode(true);next.value=old.value;old.replaceWith(next);native[0]=next;},
 state(){return {counters:document.querySelectorAll('[data-nsp-maxlength-counter]').length,hints:document.querySelectorAll('[data-nsp-datetime-format-assistant-hint]').length,
   values:native.map(e=>[e.id,e.value]),same:native.every(e=>document.getElementById(e.id)===e),calendar:document.getElementById('calendar')===calendar,
   fromCounter:document.getElementById('from_fs')?.querySelector('[data-nsp-maxlength-counter]')?.textContent??null,
   html:document.getElementById('fields').outerHTML,bus:getObserverBusDiagnostics(),health:window.health};},
 geometry(){const box=id=>{const element=document.getElementById(id),rect=element?.getBoundingClientRect();return element&&rect?{id,x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height,parent:element.parentElement?.id??'',parentTag:element.parentElement?.tagName??''}:null;};const fields=document.getElementById('fields');return {viewport:{width:innerWidth,height:innerHeight,cssZoom:document.body.style.zoom||'1'},overflow:{document:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth},fields:fields?{scrollWidth:fields.scrollWidth,clientWidth:fields.clientWidth}:null},fromDate:box('Entity_DATECREATEDfrom'),fromTime:box('Entity_DATECREATEDfromtime'),toDate:box('Entity_DATECREATEDto'),toTime:box('Entity_DATECREATEDtotime'),calendar:box('calendar'),hints:[...document.querySelectorAll('[data-nsp-datetime-format-assistant-hint]')].map(node=>{const rect=node.getBoundingClientRect();return {x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height,text:node.textContent,title:node.title};}),counters:[...document.querySelectorAll('[data-nsp-maxlength-counter]')].map(node=>{const rect=node.getBoundingClientRect();return {x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height,text:node.textContent};})};},
 bounds(){return [...document.querySelectorAll('#fields input,[data-nsp-maxlength-counter],[data-nsp-datetime-format-assistant-hint]')].map(e=>{const r=e.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width};});},
 cleanup(){counter.onDisable(ctx);date.onDisable(ctx);disposeLocaleRuntime();}
};if(profile==='script'){window.fixture.counterOn();window.fixture.dateOn();}`;
const health = `window.health={errors:[],policy:[]};window.addEventListener('error',e=>window.health.errors.push(String(e.error||e.message)));window.addEventListener('unhandledrejection',e=>window.health.errors.push(String(e.reason)));document.addEventListener('securitypolicyviolation',e=>window.health.policy.push(e.effectiveDirective));`;
let server, browser, evaluate, fill, screenshot, resize, close;
const delay = ms => new Promise(done => setTimeout(done, ms));
const settle = async (predicate, argument) => { const end = Date.now() + 10000; while (Date.now() < end) { if (await evaluate(predicate, argument)) return; await delay(30); } throw Error('Fixture did not settle'); };
async function check(name, action) {
  try { await action(); const state = await evaluate(() => window.fixture.state()); assert.deepEqual(state.health, { errors: [], policy: [] }); assert.equal(state.same, true); assert.equal(state.calendar, true); report.checks.push({ name, result: 'passed' }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
try {
  save();
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
    plugins: [{ name: 'date-counter-source-fixture', enforce: 'pre', resolveId(id) {
      if (id.endsWith('date-counter-source-fixture')) return '\0entry';
      if (id === 'wxt/browser') return '\0browser';
      if (id.endsWith('/ui-kit/workbench')) return '\0workbench';
    }, load(id) {
      if (id === '\0entry') return entry;
      if (id === '\0browser') return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};`;
      if (id === '\0workbench') return `export function openWorkbench(){throw Error('Fixture refuses launch');}`;
    } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'date-counter-source-fixture', formats: ['iife'], name: 'DateCounterFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const scriptFields = `<div id="fields">
    <div class="field"><label for="ScriptNote_DATEfrom">From Date</label><span id="from_fs" class="uir-field" data-fieldtype="date"><input id="ScriptNote_DATEfrom" name="ScriptNote_DATEfrom" maxlength="20" value="19/10/2026"><button type="button" id="calendar">Calendar</button></span></div>
    <div class="field"><label for="ScriptNote_DATEto">To Date</label><span id="to_fs" class="uir-field" data-fieldtype="date"><input id="ScriptNote_DATEto" name="ScriptNote_DATEto" maxlength="20" value="25/10/2026"></span></div>
    <div class="field"><label for="memo">Memo</label><input id="memo" name="memo" maxlength="70" value="Unchanged peer field"></div></div>`;
  const customerSearchCell = (suffix, label) => `<td class="customer-search-cell">
    <div class="uir-field-wrapper uir-inline-tag" data-field-type="date"><span id="Entity_DATECREATED${suffix}_fs_lbl_uir_label" class="smallgraytextnolink uir-label"><span id="Entity_DATECREATED${suffix}_fs_lbl" class="uir-label-span labelSpanEdit smallgraytextnolink"><a class="smallgraytextnolink uir-no-link">${label}</a></span></span><span class="uir-field" data-field-type="date"><span id="Entity_DATECREATED${suffix}_fs" class="effectStatic uir-field-input" data-fieldtype="date"><input id="Entity_DATECREATED${suffix}" name="Entity_DATECREATED${suffix}" class="input uir-field--auto-size uir-input-text" maxlength="20" value=""><span id="${suffix === 'from' ? 'calendar' : 'calendar-to'}" class="field_widget_pos uir-field-widget" role="img" aria-label="Calendar"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v4M17 3v4M4 9h16M5 5h14v15H5z"/></svg></span></span></span></div>
    <div class="uir-field-wrapper uir-inline-tag" data-field-type="timeofday"><span id="Entity_DATECREATED${suffix}time_fs_lbl_uir_label" class="smallgraytextnolink uir-label uir-label-empty"><span class="uir-label-span labelSpanEdit smallgraytextnolink"></span></span><span class="uir-field" data-field-type="timeofday"><span id="Entity_DATECREATED${suffix}time_fs" class="effectStatic uir-field-input" data-fieldtype="timeofday"><input id="Entity_DATECREATED${suffix}time" name="Entity_DATECREATED${suffix}time" class="input uir-field--auto-size uir-input-text" maxlength="10" value=""></span></span></div>
    <div class="uir-field-wrapper uir-inline-tag"><span class="smallgraytextnolink uir-label uir-label-empty"></span><span class="uir-field"><span class="uir-field-input nldropdown"><span class="uir-select-input-container uir-field--auto-size"><input id="inpt_Entity_DATECREATED${suffix}timepicker" name="inpt_Entity_DATECREATED${suffix}timepicker" class="dropdownInput selector-filter-input" role="combobox" value=""></span></span></span></div>
  </td>`;
  const customerSearchFields = `<form id="customer_search" class="uir-machine-form"><table id="fields"><tbody>
    <tr>${customerSearchCell('from', 'FROM')}</tr>
    <tr>${customerSearchCell('to', 'TO')}</tr>
  </tbody></table></form>`;
  const fixtureCss = profile === 'script'
    ? '.fixture{font:14px Arial;margin:24px;background:#fbf9f8;color:#312d2a}.fixture #fields{display:flex;gap:24px;flex-wrap:wrap;background:white;padding:16px;border:1px solid #ddd}.fixture .field{width:260px}.fixture label{display:block;margin-bottom:6px}.fixture input{height:24px;width:125px}.fixture #memo{width:180px}.fixture #calendar{margin-left:6px}.fixture h2{font-size:16px}'
    : '.fixture{font:13px Arial;margin:20px;background:#fbf9f8;color:#312d2a}.fixture #fields{border-collapse:collapse;background:white}.fixture .customer-search-cell{display:table-cell;width:1127.59375px;font-size:0;padding:0;vertical-align:middle}.fixture .uir-field-wrapper{display:inline-block;font-size:0;vertical-align:bottom;margin:0 10px 2px 0}.fixture .uir-label{display:block;font-size:10.6667px}.fixture .uir-label-span{display:inline-block;font-size:12px;margin-top:6px}.fixture .uir-label-empty{display:none}.fixture .uir-field,.fixture .effectStatic.uir-field-input{display:inline-block;font-size:13px}.fixture .effectStatic.uir-field-input{white-space:nowrap}.fixture .input.uir-input-text{box-sizing:border-box;height:25px;padding:3px}.fixture input[name$="from"],.fixture input[name$="to"]{width:115px}.fixture input[name$="time"]{width:94px}.fixture .field_widget_pos{display:inline-block;width:28px;height:25px;vertical-align:top}.fixture .selector-filter-input{box-sizing:border-box;width:99.5px;height:26px}.fixture h2{font-size:16px}';
  const html = `<!doctype html><html><head><title>${profile === 'script' ? 'Script date/counter source fixture' : 'Customer Search date/time source fixture'}</title><script src="/health.js"></script>
    <style>${fixtureCss}</style></head>
    <body class="fixture"><h1>${profile === 'script' ? 'Script' : 'Customer Search'} — source coexistence fixture</h1><p>Anonymous local DOM. No account or native execution.</p><h2>${profile === 'script' ? 'Execution Log filters' : 'Created date range'}</h2>${profile === 'script' ? scriptFields : customerSearchFields}<script src="/fixture.js"></script></body></html>`;
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : health); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.url !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'" }); res.end(html);
  });
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } }); report.version = browser.version();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort('blockedbyclient'));
    evaluate = (fn, ...args) => page.evaluate(fn, ...args); fill = (selector, value) => page.locator(selector).fill(value); resize = width => page.setViewportSize({ width, height: 900 }); screenshot = name => page.screenshot({ path: join(directory, name) }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driver))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); resize = width => browser.manage().window().setRect({ width, height: 1000 }); await resize(1200);
    evaluate = (fn, ...args) => browser.executeScript(fn, ...args); fill = async (selector, value) => { const input = await browser.findElement(By.css(selector)); await input.click(); await browser.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).sendKeys(value).perform(); };
    screenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  if (profile === 'customer-search-date-time') {
    report.cssZoomMechanism = 'document.body.style.zoom';
    report.compositeMeasurements = [];
    report.compositeOrderComparisons = [];
    const stableComposite = async () => {
      // The real Date Assistant debounces peer DOM changes for300ms. Counts
      // can be correct while its annotation budget still awaits that delivery.
      // Require a bounded quiet geometry window; do not wait for alignment or
      // otherwise turn a stable wrong layout into a passing result.
      const deadline = Date.now() + 10000;
      let previous, quietSince = Date.now();
      while (Date.now() < deadline) {
        const geometry = await evaluate(() => window.fixture.geometry());
        const signature = JSON.stringify(geometry);
        if (signature !== previous) { previous = signature; quietSince = Date.now(); }
        else if (Date.now() - quietSince >= 550) return geometry;
        await delay(50);
      }
      throw Error('Composite geometry did not reach a bounded fixed point');
    };
    const measureComposite = async (name, dateEnabled, counterEnabled, order, cssScale, baseline) => {
      await evaluate(options => window.fixture.activate(options.dateEnabled, options.counterEnabled, options.order), { dateEnabled, counterEnabled, order });
      await settle(options => window.fixture.state().hints === (options.dateEnabled ? 2 : 0) && window.fixture.state().counters === (options.counterEnabled ? 4 : 0), { dateEnabled, counterEnabled });
      const geometry = await stableComposite();
      const state = await evaluate(() => window.fixture.state());
      assert.equal(state.same, true);
      assert.equal(state.calendar, true);
      if (geometry.fromDate?.y !== geometry.fromTime?.y || geometry.toDate?.y !== geometry.toTime?.y) await screenshot(`customer-search-${name}-misaligned.png`);
      assert.equal(geometry.fromDate?.y, geometry.fromTime?.y, JSON.stringify(geometry));
      assert.equal(geometry.toDate?.y, geometry.toTime?.y, JSON.stringify(geometry));
      if (dateEnabled) {
        assert.equal(geometry.hints.length, 2);
        for (const hint of geometry.hints) {
          assert.equal(hint.title, hint.text);
          assert.ok(hint.width > 0 && hint.width <= 192 * cssScale, JSON.stringify(hint));
        }
      }
      const pairs = [
        { name: 'from', deltaY: geometry.fromDate.y - geometry.fromTime.y },
        { name: 'to', deltaY: geometry.toDate.y - geometry.toTime.y },
      ];
      const nativeDeltaFromOff = baseline ? Object.fromEntries(['fromDate', 'fromTime', 'toDate', 'toTime', 'calendar'].map(key => {
        const current = geometry[key], before = baseline[key];
        return [key, current && before ? { x: current.x - before.x, y: current.y - before.y, width: current.width - before.width, height: current.height - before.height } : null];
      })) : null;
      const overflow = {
        nativeBaseline: baseline?.overflow ?? null,
        current: geometry.overflow,
        introducedDocument: Boolean(baseline && geometry.overflow.document.scrollWidth > baseline.overflow.document.scrollWidth),
        introducedFields: Boolean(baseline?.overflow.fields && geometry.overflow.fields && geometry.overflow.fields.scrollWidth > baseline.overflow.fields.scrollWidth),
      };
      report.compositeMeasurements.push({ name, order, dateEnabled, counterEnabled, geometry, pairs, nativeDeltaFromOff, overflow });
      return geometry;
    };
    await check('customer-search composite baseline and owner combinations preserve date/time alignment', async () => {
      for (const variant of [{ name: 'normal', stress: false }, { name: 'long-label-stress', stress: true }]) {
        await evaluate(value => window.fixture.stress(value), variant.stress);
        for (const locale of ['en', 'fr']) {
          await evaluate(value => window.fixture.locale(value), locale);
          for (const layout of [{ width: 1200, scale: 1 }, { width: 700, scale: 1 }, { width: 700, scale: 1.25 }]) {
            await resize(layout.width);
            await evaluate(value => window.fixture.scale(value), layout.scale);
            const prefix = `${variant.name}-${locale}-${layout.width}-css${layout.scale}`;
            const baseline = await measureComposite(`${prefix}-off`, false, false, 'date-first', layout.scale);
            await measureComposite(`${prefix}-date`, true, false, 'date-first', layout.scale, baseline);
            await measureComposite(`${prefix}-counter`, false, true, 'counter-first', layout.scale, baseline);
            const dateFirst = await measureComposite(`${prefix}-both-date-first`, true, true, 'date-first', layout.scale, baseline);
            const counterFirst = await measureComposite(`${prefix}-both-counter-first`, true, true, 'counter-first', layout.scale, baseline);
            const controls = ['fromDate', 'fromTime', 'toDate', 'toTime'];
            const orderComparison = Object.fromEntries(controls.map(control => [control, {
              dateFirst: { x: dateFirst[control]?.x, y: dateFirst[control]?.y },
              counterFirst: { x: counterFirst[control]?.x, y: counterFirst[control]?.y },
            }]));
            report.compositeOrderComparisons.push({ name: prefix, controls: orderComparison });
            for (const control of controls) {
              assert.deepEqual(orderComparison[control].counterFirst, orderComparison[control].dateFirst,
                `Activation order changed ${control} geometry: ${JSON.stringify(orderComparison[control])}`);
            }
            await screenshot(`customer-search-${prefix}-both.png`);
          }
        }
      }
    });
    await check('customer-search active owners adapt to viewport changes without remounting', async () => {
      await resize(1200);
      await evaluate(() => { window.fixture.locale('en'); window.fixture.stress(false); window.fixture.scale(1); window.fixture.activate(true, true); });
      await settle(() => window.fixture.state().hints === 2 && window.fixture.state().counters === 4);
      await stableComposite();
      const before = await evaluate(() => window.fixture.state());
      await resize(700);
      await evaluate(() => window.fixture.scale(1.25));
      const geometry = await stableComposite();
      report.activeResize = geometry;
      await screenshot('customer-search-active-resize.png');
      assert.equal(geometry.fromDate.y, geometry.fromTime.y, JSON.stringify(geometry));
      assert.equal(geometry.toDate.y, geometry.toTime.y, JSON.stringify(geometry));
      const after = await evaluate(() => window.fixture.state());
      assert.deepEqual(after.values, before.values);
      assert.equal(after.same, true); assert.equal(after.calendar, true);
    });
    await check('customer-search composite cleanup restores the native date/time controls', async () => {
      await evaluate(() => window.fixture.reset());
      const state = await evaluate(() => window.fixture.state());
      assert.equal(state.counters, 0); assert.equal(state.hints, 0); assert.equal(state.same, true); assert.equal(state.calendar, true);
      assert.equal(state.bus.activeSubscriptions, 0);
      await screenshot('customer-search-disabled.png');
    });
    report.result = 'passed';
  } else {
  await settle(() => window.fixture?.state().counters === 3 && window.fixture.state().hints === 2);
  await check('real lifecycles recover duplicate residue and settle without feedback', async () => {
    await delay(450); const before = await evaluate(() => window.fixture.state()); await delay(1100); const after = await evaluate(() => window.fixture.state());
    assert.equal(after.html, before.html); assert.equal(after.bus.deliveryBatches, before.bus.deliveryBatches); assert.equal(after.bus.activeSubscriptions, 2);
    assert.deepEqual(after.values, [['ScriptNote_DATEfrom', '19/10/2026'], ['ScriptNote_DATEto', '25/10/2026'], ['memo', 'Unchanged peer field']]);
    await screenshot('date-counter-desktop.png'); report.stable = after;
  });
  await check('real input updates exactly one counter and preserves the date peer', async () => {
    await fill('#ScriptNote_DATEfrom', '01/02'); await settle(() => window.fixture.state().fromCounter === '5 / 20');
    const state = await evaluate(() => window.fixture.state()); assert.equal(state.counters, 3); assert.equal(state.hints, 2); assert.equal(state.values[1][1], '25/10/2026');
  });
  await check('disable and re-enable counter keeps hints and current listener updates', async () => {
    await evaluate(() => window.fixture.counterOff()); let state = await evaluate(() => window.fixture.state()); assert.equal(state.counters, 0); assert.equal(state.hints, 2);
    await evaluate(() => window.fixture.counterOn()); await fill('#ScriptNote_DATEfrom', '2026-10-23'); await settle(() => window.fixture.state().fromCounter === '10 / 20');
    state = await evaluate(() => window.fixture.state()); assert.equal(state.counters, 3); assert.equal(state.hints, 2);
  });
  await check('disable date keeps counters and narrow layout remains bounded', async () => {
    await evaluate(() => window.fixture.dateOff()); let state = await evaluate(() => window.fixture.state()); assert.equal(state.counters, 3); assert.equal(state.hints, 0);
    await evaluate(() => window.fixture.dateOn()); await resize(700); for (const box of await evaluate(() => window.fixture.bounds())) assert.ok(box.width > 0 && box.x >= 0 && box.right <= 700);
    await screenshot('date-counter-narrow.png'); await delay(1100); state = await evaluate(() => window.fixture.state()); assert.equal(state.counters, 3); assert.equal(state.hints, 2);
  });
  await check('partial native input replacement retires detached bindings without duplicates', async () => {
    await evaluate(() => window.fixture.replace()); await delay(450);
    await settle(() => window.fixture.state().counters === 3 && window.fixture.state().hints === 2);
    await fill('#ScriptNote_DATEfrom', 'new'); await settle(() => window.fixture.state().fromCounter === '3 / 20');
    const before = await evaluate(() => window.fixture.state()); await delay(1100); const after = await evaluate(() => window.fixture.state());
    assert.equal(after.html, before.html); assert.equal(after.bus.deliveryBatches, before.bus.deliveryBatches);
  });
  await check('final cleanup releases both subscriptions and leaves native current values', async () => {
    const before = await evaluate(() => window.fixture.state()); await evaluate(() => window.fixture.cleanup()); const after = await evaluate(() => window.fixture.state());
    assert.equal(after.counters, 0); assert.equal(after.hints, 0); assert.equal(after.bus.activeSubscriptions, 0); assert.deepEqual(after.values, before.values); await screenshot('date-counter-disabled.png');
  });
  report.result = 'passed';
  }
} catch (error) { report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(String(error)); process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(String(error)); process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), tools);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) { report.result = 'failed'; report.errors.push('Sources/tools changed'); process.exitCode = 1; }
  save();
}
