// Synthetic source qualification only. Root orchestrator executes; never attach to a personal browser.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [browserName, ...args] = process.argv.slice(2);
const options = new Map();
for (let index = 0; index < args.length; index += 2) {
  if (!['--report-root', '--firefox-driver'].includes(args[index]) || !args[index + 1] || options.has(args[index])) {
    throw new Error('Expected chrome|firefox --report-root <fresh private directory> [--firefox-driver <existing local geckodriver>].');
  }
  options.set(args[index], args[index + 1]);
}
if (!['chrome', 'firefox'].includes(browserName) || !options.has('--report-root')) {
  throw new Error('Usage: node tools/browser-field-identity-fixture.mjs chrome|firefox --report-root .local/<fresh-run>');
}
const root = process.cwd();
const directory = resolve(options.get('--report-root'));
const privateRelative = relative(resolve('.local'), directory);
if (!privateRelative || privateRelative.startsWith(`..${sep}`) || privateRelative === '..' || isAbsolute(privateRelative)) {
  throw new Error('Report root must be a new directory below this checkout\'s .local/.');
}
if (existsSync(directory)) throw new Error('Report root already exists; preserve it and choose a fresh run directory.');
mkdirSync(dirname(directory), { recursive: true });
mkdirSync(directory); // Never empty or overwrite a previous run, even after a failed assertion.
const inputs = ['tools/browser-field-identity-fixture.mjs', 'tests/fixtures/semantic-field-identity.html', 'tools/qualification-fingerprint.mjs'];
const report = {
  schemaVersion: 1, environment: 'anonymous-synthetic-source-browser', browser: browserName,
  startedAt: new Date().toISOString(), result: 'running', checks: [], screenshots: [], errors: [], deniedRequests: [],
  sourceBefore: sourceFingerprint(root), fixtureBefore: fingerprintPaths(root, inputs),
  limitations: [
    'Synthetic localhost DOM and actual source modules; no installed extension, authenticated NetSuite, account schema, role, or native JET acceptance.',
    'Actual adapter, page context, collectors, module entries, lifecycle scopes, placement leases, observer bus, DOM Inspector and schema serializer are used without classification or host substitutions.',
    'Only browser i18n, locale preference persistence and unused Workbench launcher are narrow doubles. Actual EN/FR locale runtime is bundled.',
    'Clipboard is an in-memory transport in each fixture document; native clipboard permissions/trusted gestures are unqualified. Native execCommand copy is forbidden.',
    'Inspector API input is explicitly unavailable; no receiver is fabricated and no page-context API is invoked.',
    'Record Exporter rejects localhost through its unchanged HTTPS/NetSuite host guard. That negative does not qualify its accepted-host export path.',
    'Scroll instrumentation records exact nodes and forwards to native scrollIntoView. Browser-script clicks exercise module handlers, not OS-level input trust.',
    'Desktop fixtures only. Cleanup checks raw native style-attribute presence as well as owned properties; concurrent style checks cover controlled fixture changes, not arbitrary native page activity.',
    'Page CSP disallows external loads/connects; a loopback proxy rejects non-fixture destinations. Browser background requests may be attempted but are never forwarded by this server.',
    'Host/current same-origin iframe bootstrap forwards and captures JavaScript console.warn/error, window errors/rejections and securitypolicyviolation events after bootstrap installation. No console noise is allowlisted.',
    'Chromium also collects Playwright pageerror and warning/error console events. Firefox has no WebDriver browser-console collector here: null browser event arrays mean unavailable, never a clean-console claim. Firefox health asserts only the explicit document bootstrap channels.',
  ],
};
const sourcePath = (path) => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import overlay from ${sourcePath('src/modules/field-id-overlay/module.entry.ts')};
import highlighter from ${sourcePath('src/modules/field-highlighter/module.entry.ts')};
import { buildRecordInspection, buildRecordSchemaPayload } from ${sourcePath('src/modules/record-inspector/module.entry.ts')};
import { buildRecordExportSnapshot, evaluateRecordExportPage } from ${sourcePath('src/modules/record-exporter/module.entry.ts')};
import { collectNetSuiteFieldIdentityAnchors } from ${sourcePath('src/core/netsuite/field-identity-anchors.ts')};
import { collectNetSuiteSublistRows } from ${sourcePath('src/core/netsuite/dom-fields.ts')};
import { resolveNetSuiteUiAdapter } from ${sourcePath('src/core/netsuite/ui-adapter.ts')};
import { resolveNetSuitePageContext } from ${sourcePath('src/platform/netsuite/page-context.ts')};
import { LifecycleScope } from ${sourcePath('src/core/lifecycle-scope.ts')};
import { getObserverBusDiagnostics } from ${sourcePath('src/core/observer/observer-bus.ts')};
import { initializeLocale, setLocalePreference } from ${sourcePath('src/ui/i18n.ts')};

const copies = [], errors = window.identityFixtureErrors || [], scrolls = [], reports = [], scopes = [];
let native, adapter, overlayContext, content;
function installTransport(doc) {
  const win = doc.defaultView;
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: {
    writeText: async text => { copies.push(String(text)); },
  } });
  doc.execCommand = () => { throw new Error('Native clipboard fallback forbidden in fixture'); };
  const original = win.Element.prototype.scrollIntoView;
  win.Element.prototype.scrollIntoView = function(options) {
    scrolls.push(this);
    return original.call(this, options);
  };
}
function context() {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { url: location.href, uiAdapter: adapter, scope, settings: { visibility: 'show_all' }, reportState: (...values) => reports.push(values) };
}
const key = element => element?.id || '';
const serialized = field => ({ id: field.id, label: field.label, value: field.value,
  anchor: key(field.labelElement), valueTarget: key(field.valueElement),
  own: field.valueElement === field.labelElement || field.labelElement.contains(field.valueElement),
});
function overlayRoot() { return document.getElementById('fixture-overlay').firstElementChild?.shadowRoot; }
function highRoot() { return document.getElementById('fixture-highlighter').shadowRoot; }
function badge(cell) { return cell.querySelector('[data-nsp-field-id-badge="1"]'); }
function input(root, query) {
  const control = root.querySelector('input[type="search"]');
  control.value = query;
  control.dispatchEvent(new Event('input', { bubbles: true }));
}
window.identityFixture = {
  async initialize() {
    await initializeLocale(); await setLocalePreference('en');
    adapter = resolveNetSuiteUiAdapter(document); content = adapter.contentDocument;
    installTransport(document); if (content !== document) installTransport(content);
    const nativeForm = content.getElementById('main_form');
    if (nativeForm && content.getElementById('item_splits')) {
      const cells = [...content.querySelectorAll('#item_splits th, #item_splits td, #other_splits td')];
      const names = ['fixture-head-gross', 'fixture-head-tax', 'fixture-gross-a', 'fixture-tax-a', 'fixture-gross-b', 'fixture-tax-b', 'fixture-other'];
      cells.forEach((cell, index) => { cell.id = names[index]; });
      const link = content.createElement('a'); link.href = '/app/accounting/transactions/salesord.nl?id=42#native-link';
      link.id = 'fixture-native-link'; link.textContent = 'GROSS_A';
      cells[2].replaceChildren(link);
      const ownInput = content.createElement('input'); ownInput.id = 'fixture-own-input'; ownInput.value = 'OTHER_GRID';
      cells[6].replaceChildren(ownInput);
      const styleTargets=[...cells, content.getElementById('grossamt_fs_lbl'), content.getElementById('grossamt'), ownInput].filter(Boolean);
      native = { form: nativeForm, cells, link, ownInput, body: content.getElementById('grossamt'), styleTargets,
        parents: cells.map(cell => cell.parentElement),
        styleAttributes: styleTargets.map(cell => cell.getAttribute('style')),
        styles: styleTargets.map(cell => ['outline','box-shadow','background-color'].map(name => [name,cell.style.getPropertyValue(name),cell.style.getPropertyPriority(name)])),
        geometry: cells.map(cell => { const box=cell.getBoundingClientRect(); return { x:box.x,width:box.width }; }),
        events: [] };
      nativeForm.addEventListener('input', event => native.events.push('input:' + key(event.target)));
      nativeForm.addEventListener('change', event => native.events.push('change:' + key(event.target)));
    }
    return this.state();
  },
  state() {
    const page = resolveNetSuitePageContext(document), semantic = adapter.collectFieldsResult(), ui = collectNetSuiteFieldIdentityAnchors(adapter);
    return { hostUrl: location.href, contextUrl: overlayContext?.url || location.href,
      contentUrl: content.location.href, actualContent: adapter.contentDocument === content,
      page: { shell: page.shellMode, kind: page.contentKind, route:page.route.pageType, transport:page.transport },
      semantic: { status:semantic.status, complete:semantic.complete, items:semantic.items.map(serialized) },
      ui: { status:ui.status, complete:ui.complete, items:ui.items.map(serialized) },
      badges: [...content.querySelectorAll('[data-nsp-field-id-badge="1"]')].map(host => ({
        id:host.getAttribute('data-nsp-field-id'), cell:key(host.closest('td,th')),
        inside: host.parentElement?.getAttribute('data-nsp-placement-slot') === 'append',
        svg: Boolean(host.shadowRoot?.querySelector('button svg')),
      })), reports:[...reports], diagnostics:getObserverBusDiagnostics(),
      errors:[...errors,...(content!==document ? content.defaultView.identityFixtureErrors || [] : [])],
      health:[...new Set([document,content])].map(doc=>({url:doc.location.href,
        installed:Boolean(doc.defaultView.identityFixtureHealth),
        ...(doc.defaultView.identityFixtureHealth || {})})), copies:[...copies] };
  },
  readers() {
    const inspection = buildRecordInspection(content.location.href, content);
    const schema = buildRecordSchemaPayload(inspection, { ok:false, error:'Synthetic fixture: page API not invoked' });
    const sublists = adapter.collectSublists().map(list => ({id:list.id,columns:list.columns,rows:collectNetSuiteSublistRows(list)}));
    const eligibility = evaluateRecordExportPage(content, content.location.href);
    const exported = buildRecordExportSnapshot(content.location.href, content);
    return { fields:inspection.fields.map(serialized), schema, sublists, eligibility, exportFields:exported.fields };
  },
  async start() { overlayContext=context(); await overlay.onEnable(overlayContext); },
  panels(query='grossamt') {
    const overlayPanel=document.getElementById('fixture-overlay');
    overlay.renderPanel(overlayPanel,context()); input(overlayRoot(),query);
    const panel=document.getElementById('fixture-highlighter');
    if(!panel.shadowRoot) panel.attachShadow({mode:'open'}).append(document.createElement('div'));
    highlighter.renderPanel(panel.shadowRoot.firstElementChild,context()); input(highRoot(),query);
  },
  rows() { return { overlay:[...overlayRoot().querySelectorAll('tbody tr')].filter(row=>!row.hidden).map(row=>row.textContent),
    high:[...highRoot().querySelectorAll('tbody tr')].map(row=>[...row.cells].slice(0,4).map(cell=>cell.textContent)),
    highlighted:[...content.querySelectorAll('[data-nsp-field-highlight]')].map(key) }; },
  highQuery(query) { input(highRoot(),query); },
  nativeStyleRemovalProbe() {
    // Native CSSOM characterization only: do not invoke either feature here.
    const host=content.createElement('section'), table=content.createElement('table');
    host.setAttribute('data-nsp-injected','fixture-cssom-probe');
    const body=content.createElement('tbody'), row=content.createElement('tr');
    body.append(row);table.append(body);host.append(table);content.body.append(host);
    const results=[], properties=[['background-color','rgba(250, 204, 21, 0.24)'],
      ['box-shadow','0 0 0 2px rgba(234, 179, 8, 0.45)'],['outline','1px solid rgba(202, 138, 4, 0.65)']];
    const snapshot=target=>['background-color','box-shadow','outline','color'].map(name=>[name,target.style.getPropertyValue(name),target.style.getPropertyPriority(name)]);
    try {
      for(const reuse of [false,true]) for(const flushGetters of [false,true]) {
        let target;
        for(let cycle=0;cycle<5;cycle++) {
          if(!reuse || !target) {target=content.createElement('td');target.textContent='Native CSSOM probe';row.append(target);}
          const before=target.getAttribute('style'), appliedProperties=[];
          target.setAttribute('data-nsp-field-highlight','1');
          for(const [name,value] of properties) {
            const baselineValue=target.style.getPropertyValue(name), baselinePriority=target.style.getPropertyPriority(name);
            target.style.setProperty(name,value,baselinePriority);
            appliedProperties.push([name,target.style.getPropertyValue(name),target.style.getPropertyPriority(name),baselineValue,baselinePriority]);
          }
          if(target.getAttribute('data-nsp-field-highlight')!=='1') throw new Error('Native probe marker setup failed');
          let flushed;
          if(flushGetters) flushed={attribute:target.getAttribute('style'),properties:snapshot(target)};
          target.removeAttribute('style');
          const afterNativeRemoval=target.getAttribute('style'); // First read after native removal; no feature cleanup.
          const afterProperties=snapshot(target), afterPropertyReads=target.getAttribute('style');
          results.push({reuse,flushGetters,cycle,before,appliedProperties,flushed,afterNativeRemoval,afterProperties,afterPropertyReads});
          // Match the controlled fixture's reset sequence before reusing a target.
          for(const name of ['outline','box-shadow','background-color','color']) target.style.removeProperty(name);
          target.removeAttribute('style');target.removeAttribute('data-nsp-field-highlight');
          if(!reuse) target.remove();
        }
        target.remove();
      }
      return results;
    } finally {host.remove();}
  },
  async concurrentStyles() {
    const target=native.cells[2], results=[];
    if(target.getAttribute('style')!==null) throw new Error('Concurrent-style fixture requires its native absent baseline');
    this.panels('');
    for(const change of ['absent','preexisting-empty','priority-baseline','clear-one','clear-all','empty-attribute','remove-attribute','flushed-remove-attribute','replace','add-property','replace-marker']) {
      if(change==='preexisting-empty') target.setAttribute('style','');
      if(change==='priority-baseline') target.style.setProperty('background-color','navy','important');
      const before=target.getAttribute('style');
      this.highQuery('GROSS_A');
      if(target.getAttribute('data-nsp-field-highlight')!=='1') throw new Error('Controlled native target was not highlighted');
      if(change==='clear-one') target.style.removeProperty('outline');
      if(change==='clear-all') for(const name of ['outline','box-shadow','background-color']) target.style.removeProperty(name);
      if(change==='empty-attribute') target.setAttribute('style','');
      if(change==='remove-attribute') target.removeAttribute('style');
      if(change==='flushed-remove-attribute') {
        // The native-only probe establishes that flushing first makes native
        // removal observably absent in both engines; cleanup must retain it.
        target.getAttribute('style');
        for(const name of ['background-color','box-shadow','outline','color']) {
          target.style.getPropertyValue(name);target.style.getPropertyPriority(name);
        }
        target.removeAttribute('style');
      }
      if(change==='replace') target.style.setProperty('outline','4px dashed red','important');
      if(change==='add-property') target.style.setProperty('color','purple','important');
      if(change==='replace-marker') target.setAttribute('data-nsp-field-highlight','peer');
      const concurrent=target.getAttribute('style');
      [...highRoot().querySelectorAll('button')].find(button=>button.textContent==='Clear highlights').click();
      results.push({change,before,concurrent,after:target.getAttribute('style'),marker:target.getAttribute('data-nsp-field-highlight'),
        outlineColor:target.style.outlineColor,outlineWidth:target.style.outlineWidth,
        properties:['background-color','box-shadow','outline','color'].map(name=>[name,target.style.getPropertyValue(name),target.style.getPropertyPriority(name)])});
      // Reset only this controlled fixture target after recording the evidence.
      for(const name of ['outline','box-shadow','background-color','color']) target.style.removeProperty(name);
      target.removeAttribute('style'); target.removeAttribute('data-nsp-field-highlight');
    }
    await this.close(); return results;
  },
  goHigh(value) {
    const row=[...highRoot().querySelectorAll('tbody tr')].find(row=>row.cells[3]?.textContent===value);
    if(!row) throw new Error('Missing exact Highlighter row: '+value);
    scrolls.length=0; row.querySelector('button').click();
    const expected=value==='GROSS_B'?native.cells[4]:value==='OTHER_GRID'?native.ownInput:undefined;
    return { exact:Boolean(expected) && scrolls.length===1 && scrolls[0]===expected, target:key(scrolls[0]) };
  },
  goOverlayOther() {
    const rows=[...overlayRoot().querySelectorAll('tbody tr')].filter(row=>!row.hidden);
    // Body, header, repeated rows and second grid must remain distinct in collector order.
    const row=rows.find(row=>row.cells[1]?.textContent==='grossamt');
    if(!row) throw new Error('Missing second-grid technical-label row');
    scrolls.length=0; row.querySelector('button').click();
    return { exact:scrolls.length===1 && scrolls[0]===native.cells[6], target:key(scrolls[0]) };
  },
  copy(action, anchorIndex=2) {
    copies.length=0;
    const host=badge(native.cells[anchorIndex]); if(!host) throw new Error('Exact native cell has no badge: '+anchorIndex);
    host.shadowRoot.querySelectorAll('button')[action].click();
  },
  mutateAndCopy() {
    copies.length=0;
    const cell=native.cells[4], host=badge(cell);
    if(!host) throw new Error('Exact second gross cell has no badge');
    cell.setAttribute('data-ns-column-id','custcol_Fresh');
    // Before the existing 50ms observer debounce, click the retained badge.
    const oldRow=[...overlayRoot().querySelectorAll('tbody tr')].filter(row=>row.cells[0]?.textContent==='grossamt')[3];
    if(!oldRow) throw new Error('Missing previously asserted fourth grossamt row');
    scrolls.length=0;oldRow.querySelector('button').click();
    const staleGoBlocked=scrolls.length===0;
    host.shadowRoot.querySelector('button').click();
    return {staleGoBlocked};
  },
  modifier() {
    copies.length=0;
    const Mouse=content.defaultView.MouseEvent;
    native.cells[4].dispatchEvent(new Mouse('click',{bubbles:true,cancelable:true,shiftKey:true}));
  },
  prepareNested() {
    const form=content.getElementById('main_form');
    const links=['fixture-nested-header-link','fixture-nested-data-link'].map(id=>content.getElementById(id));
    native={links,events:[],input:content.getElementById('fixture-nested-parent-input'),
      before:links.map(link=>({href:link.getAttribute('href'),text:link.textContent}))};
    for(const type of ['input','change','submit']) form.addEventListener(type,event=>native.events.push(type+':'+key(event.target)));
    links.forEach(link=>link.addEventListener('click',()=>native.events.push('click:'+key(link))));
  },
  nestedCopy(index,action) {
    copies.length=0;
    const cell=content.getElementById(['fixture-nested-parent','fixture-nested-header','fixture-nested-data'][index]);
    const host=[...cell.querySelectorAll('[data-nsp-field-id-badge="1"]')].find(item=>item.closest('td,th')===cell);
    if(!host) throw new Error('Missing exact nested badge '+index);
    if(action==='badge-id'||action==='badge-value') {
      host.shadowRoot.querySelectorAll('button')[action==='badge-id'?0:2].click();
      return {badge:host.getAttribute('data-nsp-field-id'),cell:key(cell)};
    }
    const target=action==='owned'?content.getElementById('fixture-nested-owned'):
      content.getElementById(['fixture-nested-parent-input','fixture-nested-header-link','fixture-nested-data-link'][index]);
    const Mouse=content.defaultView.MouseEvent;
    const event=new Mouse('click',{bubbles:true,cancelable:true,shiftKey:action!=='alt',altKey:action==='alt'||action==='value'});
    target.dispatchEvent(event);
    return {prevented:event.defaultPrevented,target:key(target)};
  },
  nestedNativeState() {
    return {value:native.input.value,events:[...native.events],
      linksIntact:native.links.every((link,index)=>content.getElementById(link.id)===link&&
        link.getAttribute('href')===native.before[index].href&&link.textContent===native.before[index].text),
      owned:content.querySelectorAll('[data-nsp-field-id-badge], [data-nsp-placement-slot], [data-nsp-overlay-owner="field-id-overlay"]').length};
  },
  nativeState() {
    return { cellsIntact:native.cells.every((cell,index)=>cell===content.getElementById(cell.id) && cell.parentElement===native.parents[index]),
      linkIntact:native.link===content.getElementById('fixture-native-link') && native.link.parentElement===native.cells[2]
        && native.link.getAttribute('href')==='/app/accounting/transactions/salesord.nl?id=42#native-link' && native.link.textContent==='GROSS_A',
      values:[native.body.value,native.ownInput.value], events:[...native.events],
      columnsStable:native.cells.every((cell,index)=> { const box=cell.getBoundingClientRect(),before=native.geometry[index];
        return Math.abs(box.x-before.x)<1 && Math.abs(box.width-before.width)<1; }),
      stylesRestored:native.styleTargets.every((cell,index)=>native.styles[index].every(([name,value,priority])=>cell.style.getPropertyValue(name)===value && cell.style.getPropertyPriority(name)===priority)),
      styleAttributesRestored:native.styleTargets.every((cell,index)=>cell.getAttribute('style')===native.styleAttributes[index]),
      styleAttributes:native.styleTargets.map((cell,index)=>({id:key(cell),before:native.styleAttributes[index],after:cell.getAttribute('style')})),
      highlights:content.querySelectorAll('[data-nsp-field-highlight]').length,
      owned:content.querySelectorAll('[data-nsp-field-id-badge], [data-nsp-placement-slot], [data-nsp-overlay-owner="field-id-overlay"]').length,
    };
  },
  async stopOverlay() { overlay.onDisable(overlayContext || context()); },
  async stopHigh() { highlighter.onDisable(context()); },
  async close() {
    overlay.onDisable(overlayContext || context()); highlighter.onDisable(context());
    for(const scope of scopes.splice(0)) await scope.dispose();
    return this.state();
  },
};
`;

let harness, server, baseUrl;
const writeReport = () => writeFileSync(join(directory, 'checks.json'), `${JSON.stringify(report, null, 2)}\n`);
writeReport();
async function screenshot(name) { await harness.screenshot(name); report.screenshots.push(name); }
async function waitFor(predicate, argument) {
  const deadline=Date.now()+10_000;
  while(Date.now()<deadline) { if(await harness.evaluate(predicate,argument)) return; await new Promise(done=>setTimeout(done,60)); }
  throw new Error('Fixture condition did not settle within 10 seconds.');
}
async function check(name, callback) {
  try {
    const evidence=await callback();
    const state=await harness.evaluate(()=>window.identityFixture.state());
    const browserHealth=harness.health();
    assert.deepEqual(state.errors,[],'Unexpected fixture error');
    for(const doc of state.health) {
      assert.equal(doc.installed,true,`Health bootstrap missing in ${doc.url}`);
      assert.deepEqual(doc.errors,[],`Document errors in ${doc.url}`);
      assert.deepEqual(doc.console,[],`JavaScript console warning/error in ${doc.url}`);
      assert.deepEqual(doc.policyViolations,[],`CSP violation in ${doc.url}`);
    }
    if(browserHealth.pageErrors!==null) assert.deepEqual(browserHealth.pageErrors,[],'Unexpected browser page error');
    if(browserHealth.console!==null) assert.deepEqual(browserHealth.console,[],'Unexpected browser console warning/error');
    report.checks.push({name,result:'passed',evidence,health:{documents:state.health,browser:browserHealth}});
    console.log(`PASS ${browserName}: ${name}`);
  } catch(error) { report.checks.push({name,result:'failed',error:String(error)}); throw error; }
  finally { writeReport(); }
}
async function open(mode) {
  const path=mode==='embedded'?'/next/sales-order/42':`/app/accounting/transactions/salesord.nl?id=42&mode=${mode}`;
  await harness.navigate(baseUrl+path);
  await waitFor(()=>Boolean(window.identityFixture) && (!document.getElementById('classicIframe') || Boolean(document.getElementById('classicIframe').contentDocument?.getElementById('main_form'))));
  return harness.evaluate(()=>window.identityFixture.initialize());
}
function existingDriver() {
  const explicit=options.get('--firefox-driver');
  const candidates=explicit?[resolve(explicit)]:(process.env.PATH||'').split(delimiter).map(path=>join(path,process.platform==='win32'?'geckodriver.exe':'geckodriver'));
  const found=candidates.find(path=>existsSync(path));
  if(!found) throw new Error('No existing local geckodriver found. Supply --firefox-driver; runner never downloads a driver.');
  return found;
}
async function startBrowser() {
  const proxy=`127.0.0.1:${server.address().port}`;
  if(browserName==='chrome') {
    const browser=await chromium.launch({channel:'chromium',headless:true,
      proxy:{server:`http://${proxy}`,bypass:'<-loopback>'},args:['--disable-background-networking','--disable-component-update']});
    try {
    const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===baseUrl?route.continue():route.abort('blockedbyclient'));
    const page=await context.newPage(), pageErrors=[], browserConsole=[];
    page.on('pageerror',error=>pageErrors.push(String(error)));
    page.on('console',message=>{
      if(['warning','error'].includes(message.type())) browserConsole.push({level:message.type(),message:message.text(),location:message.location()});
    });
    report.browserVersion=browser.version(); report.profile='Playwright fresh anonymous browser context';
    return {navigate:async url=>{pageErrors.length=0;browserConsole.length=0;await page.goto(url);},evaluate:(fn,arg)=>page.evaluate(fn,arg),
      screenshot:name=>page.screenshot({path:join(directory,name),caret:'initial',fullPage:false}),
      health:()=>({capture:{pageerror:true,console:true},pageErrors:[...pageErrors],console:[...browserConsole]}),close:()=>browser.close()};
    } catch(error) { await browser.close(); throw error; }
  }
  const firefoxOptions=new firefox.Options().addArguments('-headless')
    .setPreference('network.proxy.allow_hijacking_localhost',true)
    .setPreference('ui.prefersReducedMotion',1)
    .setPreference('datareporting.healthreport.uploadEnabled',false)
    .setPreference('toolkit.telemetry.enabled',false)
    .setPreference('app.update.auto',false)
    .setPreference('extensions.update.enabled',false)
    .setPreference('network.dns.disablePrefetch',true)
    .setPreference('network.prefetch-next',false)
    .setPreference('network.http.speculative-parallel-limit',0)
    .setProxy({proxyType:'manual',httpProxy:proxy,sslProxy:proxy,noProxy:[]});
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(firefoxOptions)
    .setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();
  try {
  report.browserVersion=String((await driver.getCapabilities()).get('browserVersion'));
  report.profile='WebDriver fresh temporary anonymous profile (no supplied profile/preferences path)';
  await driver.manage().window().setRect({width:1280,height:1000});
  return {navigate:url=>driver.get(url),evaluate:(fn,arg)=>driver.executeScript(fn,arg),
    health:()=>({capture:{pageerror:false,console:false},pageErrors:null,console:null,
      limitation:'WebDriver browser event streams are not collected; document bootstrap is the explicit Firefox error/JavaScript-console/CSP evidence channel.'}),
    screenshot:async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64'),close:()=>driver.quit()};
  } catch(error) { await driver.quit(); throw error; }
}

try {
  const built=await build({configFile:false,logLevel:'error',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},
    plugins:[{name:'identity-source-fixture',enforce:'pre',resolveId(id) {
      const normalized=id.replaceAll('\\','/');
      if(id==='identity-fixture' || normalized.endsWith('/identity-fixture')) return '\0identity-fixture';
      if(id==='wxt/browser') return '\0identity-browser';
      if(normalized.endsWith('/storage/ui-language-preference')) return '\0identity-locale';
      if(normalized.endsWith('/core/ui-kit/workbench')) return '\0identity-workbench';
    },load(id) {
      if(id==='\0identity-fixture') return entry;
      if(id==='\0identity-browser') return "export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};";
      if(id==='\0identity-locale') return "export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};";
      if(id==='\0identity-workbench') return 'export const openWorkbench=()=>{};';
    }}],build:{write:false,lib:{entry:'identity-fixture',formats:['iife'],name:'IdentityFixture',fileName:()=> 'fixture.js'}}});
  const chunks=(Array.isArray(built)?built:[built]).flatMap(result=>result.output).filter(output=>output.type==='chunk');
  assert.equal(chunks.length,1,'Expected one self-contained fixture bundle');
  const bundle=chunks[0].code;
  writeFileSync(join(directory,'fixture.js'),bundle);
  report.bundleSha256=createHash('sha256').update(bundle).digest('hex');
  const nativeHtml=readFileSync(resolve('tests/fixtures/semantic-field-identity.html'),'utf8');
  const fixtureBody=nativeHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1];
  assert.ok(fixtureBody,'Expected an actual fixture body');
  const nestedBody='<form id="main_form"><table><tbody><tr><td id="fixture-nested-parent" data-field-id="z_parent">'+
    '<input id="fixture-nested-parent-input" value="OUTER_VALUE"><table><tbody>'+
    '<tr><th id="fixture-nested-header" data-field-id="a_child"><a id="fixture-nested-header-link" href="#native-header">Inner header</a></th></tr>'+
    '<tr><td id="fixture-nested-data" data-field-id="b_child"><a id="fixture-nested-data-link" href="#native-data">INNER_VALUE</a>'+
    '<button id="fixture-nested-owned" type="button" data-nsp-injected="fixture-nested">Owned UI</button></td></tr>'+
    '</tbody></table></td></tr></tbody></table></form>';
  const css='body{font:15px Arial;margin:24px;color:#312d2a;background:#fbf9f8}table{border-collapse:collapse;table-layout:fixed;width:760px;margin:16px 0}th,td{border:1px solid #c9c2ba;padding:8px;vertical-align:top;box-sizing:border-box}#item_splits th,#item_splits td{width:380px}#other_splits td{width:760px}#classicIframe{width:100%;height:420px;border:1px solid #c9c2ba}#fixture-panels{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:20px}#fixture-panels>div{min-width:0}';
  const errorBootstrap=`
    const health=window.identityFixtureHealth={errors:[],console:[],policyViolations:[]};
    window.identityFixtureErrors=health.errors;
    const describe=value=>{
      try {
        if(typeof value==='string') return value;
        if(value instanceof Error) return String(value.stack || value.message);
        return JSON.stringify(value) ?? String(value);
      } catch { return '[unserializable console value]'; }
    };
    window.addEventListener('error',event=>health.errors.push(String(event.error?.stack||event.message)));
    window.addEventListener('unhandledrejection',event=>health.errors.push(describe(event.reason)));
    for(const level of ['warn','error']) {
      const original=console[level];
      console[level]=function(...values) {
        health.console.push({level,message:values.map(describe).join(' ')});
        return Reflect.apply(original,this,values);
      };
    }
    document.addEventListener('securitypolicyviolation',event=>health.policyViolations.push({
      effectiveDirective:event.effectiveDirective,violatedDirective:event.violatedDirective,
      blockedURI:event.blockedURI,disposition:event.disposition,sourceFile:event.sourceFile,
      lineNumber:event.lineNumber,columnNumber:event.columnNumber,statusCode:event.statusCode,
    }));
  `;
  const html=(body,mode,runtime=true)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Semantic identity — ${mode} synthetic fixture</title><style>${css}</style><script src="/fixture-errors.js"></script></head><body ${mode==='classic'?'class="uir-classic"':mode==='embedded'||mode==='unknown'?'data-page-theme="next"':''}>${body}${runtime?'<section id="fixture-panels" data-nsp-injected="fixture"><div id="fixture-overlay"></div><div id="fixture-highlighter" data-nsp-shadow-surface="fixture"></div></section><script src="/fixture.js"></script>':''}</body></html>`;
  server=createServer((req,res)=>{
    const target=new URL(req.url||'/',baseUrl||'http://127.0.0.1');
    if(baseUrl && target.origin!==baseUrl) {report.deniedRequests.push({method:req.method,origin:target.origin});res.writeHead(403);res.end();return;}
    if(req.method!=='GET') {res.writeHead(405);res.end();return;}
    if(target.pathname==='/favicon.ico') {res.writeHead(204);res.end();return;}
    if(target.pathname==='/fixture.js') {res.writeHead(200,{'content-type':'text/javascript'});res.end(bundle);return;}
    if(target.pathname==='/fixture-errors.js') {res.writeHead(200,{'content-type':'text/javascript'});res.end(errorBootstrap);return;}
    let markup;
    if(target.pathname==='/next/sales-order/42') markup=html('<h1>Embedded Classic identity fixture</h1><iframe id="classicIframe" src="/app/accounting/transactions/salesord.nl?id=42&content=1"></iframe>','embedded');
    if(target.pathname==='/app/accounting/transactions/salesord.nl') {
      const mode=target.searchParams.get('mode')||'classic';
      markup=mode==='nested'?html(nestedBody,'classic'):
        html(mode==='unknown'?'<h1>Unknown Next/JET negative</h1><oj-form-layout><label>Generic unsupported label</label></oj-form-layout>':`<h1>Classic identity fixture</h1>${mode==='grid'?fixtureBody.replace(/<span id="grossamt_fs_lbl">[\s\S]*?<input id="grossamt"[^>]*>/,''):fixtureBody}`,mode==='grid'?'classic':mode,!target.searchParams.has('content'));
    }
    if(!markup) {res.writeHead(404);res.end();return;}
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; frame-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'"});res.end(markup);
  });
  server.on('connect',(request,socket)=>{report.deniedRequests.push({method:'CONNECT',target:request.url});socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');});
  await new Promise((ready,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',ready);});
  baseUrl=`http://127.0.0.1:${server.address().port}`;
  report.origin=baseUrl;
  harness=await startBrowser();
  for(const mode of ['classic','embedded']) {
    await check(`${mode}: actual context, semantic/schema exclusion and sublist retention`,async()=>{
      const state=await open(mode);assert.equal(state.contextUrl,state.hostUrl);assert.equal(state.actualContent,true);
      assert.equal(state.page.route,'record');assert.equal(state.page.kind,mode==='embedded'?'embedded-classic':'classic-dom');
      assert.equal(state.semantic.status,'available');assert.equal(state.semantic.complete,false);
      assert.deepEqual(state.semantic.items.map(field=>[field.id,field.value]),[['grossamt','BODY_ONLY']]);
      assert.equal(state.ui.items.length,8);assert.equal(state.ui.complete,false);
      const expected=[['fixture-head-gross','grossamt','Gross Amount',''],['fixture-head-tax','tax1amt','Tax Amount',''],
        ['fixture-gross-a','grossamt','Gross Amount','GROSS_A'],['fixture-tax-a','tax1amt','Tax Amount','TAX_A'],
        ['fixture-gross-b','grossamt','Gross Amount','GROSS_B'],['fixture-tax-b','tax1amt','Tax Amount','TAX_B'],['fixture-other','grossamt','grossamt','OTHER_GRID']];
      for(const [anchor,id,label,value] of expected) {const field=state.ui.items.find(item=>item.anchor===anchor);assert.ok(field,anchor);assert.deepEqual([field.id,field.label,field.value],[id,label,value]);if(value)assert.equal(field.own,true);}
      assert.equal(state.ui.items.find(field=>field.anchor==='fixture-other').valueTarget,'fixture-own-input');
      const readers=await harness.evaluate(()=>window.identityFixture.readers());
      assert.doesNotMatch(JSON.stringify(readers.fields),/GROSS_A|TAX_A|GROSS_B|TAX_B|OTHER_GRID/);
      assert.doesNotMatch(JSON.stringify(readers.schema),/GROSS_A|TAX_A|GROSS_B|TAX_B|OTHER_GRID|BODY_ONLY/);
      assert.equal(readers.schema.valuesOmitted,true);
      const list=readers.sublists.find(item=>item.id==='item');assert.ok(list);
      assert.deepEqual(list.columns.map(column=>column.id),['grossamt','tax1amt']);
      assert.deepEqual(list.rows.map(row=>[row.values.grossamt.value,row.values.tax1amt.value]),[['GROSS_A','TAX_A'],['GROSS_B','TAX_B']]);
      assert.equal(readers.eligibility.allowed,false);assert.match(readers.eligibility.reason,/HTTPS NetSuite/);assert.deepEqual(readers.exportFields,[]);
      return {state,readers};
    });
    await check(`${mode}: exact native badges, own copy and stable grid geometry`,async()=>{
      await harness.evaluate(()=>window.identityFixture.start());
      await waitFor(()=>window.identityFixture.state().badges.length===8);
      await new Promise(done=>setTimeout(done,150));
      const idleBefore=await harness.evaluate(()=>window.identityFixture.state().diagnostics);
      await new Promise(done=>setTimeout(done,300));
      const idleAfter=await harness.evaluate(()=>window.identityFixture.state().diagnostics);
      assert.deepEqual(idleAfter,idleBefore,'Active inline badges should become observer-quiescent');
      assert.ok(idleAfter.activeSubscriptions>0);
      const state=await harness.evaluate(()=>window.identityFixture.state());
      assert.equal(state.badges.filter(badge=>badge.cell).length,7);assert.equal(state.badges.every(badge=>badge.svg),true);
      assert.equal(state.badges.filter(badge=>badge.cell).every(badge=>badge.inside),true);
      for(const [action,value,anchorIndex] of [[0,'grossamt',2],[2,'GROSS_A',2],[3,'Gross Amount',2],[2,'',0],[2,'OTHER_GRID',6]]) {
        await harness.evaluate(({action,anchorIndex})=>window.identityFixture.copy(action,anchorIndex),{action,anchorIndex});
        await waitFor(()=>window.identityFixture.state().copies.length===1);
        assert.deepEqual(await harness.evaluate(()=>window.identityFixture.state().copies),[value]);
      }
      const native=await harness.evaluate(()=>window.identityFixture.nativeState());
      assert.equal(native.cellsIntact&&native.linkIntact&&native.columnsStable,true);assert.deepEqual(native.events,[]);assert.deepEqual(native.values,['BODY_ONLY','OTHER_GRID']);
      await screenshot(`${mode}-native-badges.png`);return {state,native,idleBefore,idleAfter};
    });
    await check(`${mode}: Overlay and Highlighter preserve repeated exact Go targets`,async()=>{
      await harness.evaluate(()=>window.identityFixture.panels());
      const rows=await harness.evaluate(()=>window.identityFixture.rows());
      assert.equal(rows.overlay.length,5);assert.equal(rows.high.length,5);
      assert.equal(rows.highlighted.includes('fixture-gross-b'),true);assert.equal(rows.highlighted.includes('fixture-tax-b'),false);
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.goHigh('GROSS_B')),{exact:true,target:'fixture-gross-b'});
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.goHigh('OTHER_GRID')),{exact:true,target:'fixture-own-input'});
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.goOverlayOther()),{exact:true,target:'fixture-other'});
      const state=await harness.evaluate(()=>window.identityFixture.state());assert.equal(state.badges.length,8);
      await screenshot(`${mode}-coexistence-panels.png`);
      await harness.evaluate(()=>window.identityFixture.stopHigh());
      assert.equal((await harness.evaluate(()=>window.identityFixture.nativeState())).highlights,0);
      assert.equal((await harness.evaluate(()=>window.identityFixture.state())).badges.length,8);
      return {rows,state};
    });
    await check(`${mode}: new identity attribute refresh, pre-debounce copy/Go and modifier click`,async()=>{
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.mutateAndCopy()),{staleGoBlocked:true});
      await waitFor(()=>window.identityFixture.state().copies.length===1);
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.state().copies),['custcol_Fresh']);
      await waitFor(()=>window.identityFixture.state().badges.some(badge=>badge.cell==='fixture-gross-b'&&badge.id==='custcol_Fresh'));
      await harness.evaluate(()=>window.identityFixture.modifier());
      await waitFor(()=>window.identityFixture.state().copies.length===1);
      assert.deepEqual(await harness.evaluate(()=>window.identityFixture.state().copies),['custcol_Fresh']);
      return harness.evaluate(()=>window.identityFixture.state());
    });
    await check(`${mode}: disable isolation, full cleanup and observer quiescence`,async()=>{
      await harness.evaluate(()=>window.identityFixture.panels('GROSS_A'));
      await harness.evaluate(()=>window.identityFixture.stopOverlay());
      const isolated=await harness.evaluate(()=>window.identityFixture.nativeState());assert.equal(isolated.owned,0);assert.ok(isolated.highlights>0);
      await harness.evaluate(()=>window.identityFixture.close());
      await new Promise(done=>setTimeout(done,200));
      const before=await harness.evaluate(()=>window.identityFixture.state().diagnostics);
      await new Promise(done=>setTimeout(done,300));
      const after=await harness.evaluate(()=>window.identityFixture.state().diagnostics);
      assert.deepEqual(after,before);assert.equal(after.activeRoots,0);assert.equal(after.activeSubscriptions,0);assert.equal(after.callbackFailures,0);
      const native=await harness.evaluate(()=>window.identityFixture.nativeState());
      assert.equal(native.owned,0);assert.equal(native.highlights,0);assert.equal(native.stylesRestored,true);
      assert.equal(native.styleAttributesRestored,true,'Highlighter must restore originally absent native style attributes');
      assert.equal(native.cellsIntact&&native.linkIntact&&native.columnsStable,true);assert.deepEqual(native.events,[]);assert.deepEqual(native.values,['BODY_ONLY','OTHER_GRID']);
      await screenshot(`${mode}-cleaned.png`);return {before,after,native};
    });
    await check(`${mode}: Highlighter Clear preserves controlled concurrent native styles`,async()=>{
      const nativeOnly=await harness.evaluate(()=>window.identityFixture.nativeStyleRemovalProbe());
      (report.nativeStyleRemovalProbeDiagnostics ??= []).push({mode,results:nativeOnly});
      writeReport(); // Keep native-only evidence even when a later assertion fails.
      for(const result of nativeOnly) {
        const label=`${mode}: native-only CSSOM reuse=${result.reuse} flush=${result.flushGetters} cycle=${result.cycle}`;
        assert.ok(result.afterNativeRemoval===null || result.afterNativeRemoval==='',label+' removal must leave no declaration text');
        if(result.flushGetters) assert.equal(result.afterNativeRemoval,null,label+' flushed native removal must be absent');
      }
      const results=await harness.evaluate(()=>window.identityFixture.concurrentStyles());
      (report.highlighterConcurrentStyleDiagnostics ??= []).push({mode,results});
      writeReport(); // Preserve every raw snapshot even if a later assertion fails.
      for(const result of results) {
        const property=name=>result.properties.find(item=>item[0]===name).slice(1);
        const label=`${mode}: concurrent native style case ${result.change}`;
        if(['absent','flushed-remove-attribute'].includes(result.change)) assert.equal(result.after,null,label+' must preserve absence');
        if(result.change==='flushed-remove-attribute') assert.equal(result.concurrent,null,label+' native removal must be absent before Clear');
        if(result.change==='remove-attribute') {
          // The no-module probe proves native removal can already expose an
          // empty attribute. Preserve that result, and prove true absence in
          // the separate flushed-removal case instead of assuming it here.
          assert.ok(result.concurrent===null || result.concurrent==='',label+' native removal must leave no declaration text');
          assert.equal(result.after,result.concurrent,label+' must preserve native empty/absent result');
        }
        if(['preexisting-empty','clear-one','empty-attribute','replace-marker'].includes(result.change)) assert.equal(result.after,'',label+' must preserve empty attribute');
        if(result.change==='clear-all') assert.equal(result.after,result.concurrent,label+' must keep native CSSOM empty/absent result');
        if(result.change==='priority-baseline') assert.deepEqual(property('background-color'),['navy','important'],label+' must restore baseline and priority');
        if(result.change==='replace') {assert.equal(result.outlineColor,'red',label+' color');assert.equal(result.outlineWidth,'4px',label+' width');assert.equal(property('outline')[1],'important',label+' priority');}
        if(result.change==='add-property') assert.deepEqual(property('color'),['purple','important'],label+' must retain unrelated property and priority');
        assert.equal(result.marker,result.change==='replace-marker'?'peer':null,label+' marker');
      }
      const native=await harness.evaluate(()=>window.identityFixture.nativeState());
      assert.equal(native.styleAttributesRestored,true);assert.equal(native.highlights,0);
      return {results,native};
    });
  }
  await check('grid only: real capability readable, semantic empty and UI identity retained',async()=>{
    const state=await open('grid');assert.equal(state.semantic.status,'available');assert.deepEqual(state.semantic.items,[]);assert.equal(state.ui.items.length,7);
    await harness.evaluate(()=>window.identityFixture.start());await waitFor(()=>window.identityFixture.state().badges.length===7);
    const final=await harness.evaluate(()=>window.identityFixture.close());assert.equal(final.diagnostics.activeSubscriptions,0);return state;
  });
  await check('unknown Next/JET: negative only, unchanged classifier and no forced mount',async()=>{
    const state=await open('unknown');assert.equal(state.page.shell,'next');assert.ok(!['available','partial'].includes(state.ui.status));assert.deepEqual(state.ui.items,[]);
    await harness.evaluate(()=>window.identityFixture.start());
    const blocked=await harness.evaluate(()=>window.identityFixture.state());assert.equal(blocked.badges.length,0);assert.ok(blocked.reports.some(([status,reason])=>status==='blocked'&&reason==='ui-unavailable'));
    await screenshot('unknown-next-negative.png');await harness.evaluate(()=>window.identityFixture.close());return blocked;
  });
  await check('nested identities: nearest native anchor agrees with its own badge for every modifier',async()=>{
    const state=await open('nested');
    assert.equal(state.semantic.status,'available');assert.deepEqual(state.semantic.items,[]);
    assert.deepEqual(state.ui.items.map(field=>[field.anchor,field.id,field.value]),[
      ['fixture-nested-parent','z_parent','OUTER_VALUE'],['fixture-nested-header','a_child',''],['fixture-nested-data','b_child','INNER_VALUE'],
    ]);
    await harness.evaluate(()=>window.identityFixture.prepareNested());
    await harness.evaluate(()=>window.identityFixture.start());
    await waitFor(()=>window.identityFixture.state().badges.length===3);
    const results=[];
    for(const [index,id,value,cell] of [[0,'z_parent','OUTER_VALUE','fixture-nested-parent'],[1,'a_child','','fixture-nested-header'],[2,'b_child','INNER_VALUE','fixture-nested-data']]) {
      for(const [action,want] of [['badge-id',id],['badge-value',value],['shift',id],['alt',"record.getValue({ fieldId: '"+id+"' });"],['value',value]]) {
        const actionResult=await harness.evaluate(({index,action})=>window.identityFixture.nestedCopy(index,action),{index,action});
        if(action.startsWith('badge')) assert.deepEqual(actionResult,{badge:id,cell});
        else assert.equal(actionResult.prevented,true);
        await waitFor(()=>window.identityFixture.state().copies.length===1);
        const copies=await harness.evaluate(()=>window.identityFixture.state().copies);
        assert.deepEqual(copies,[want]);results.push({id,action,copies});
      }
    }
    assert.deepEqual(await harness.evaluate(()=>window.identityFixture.nestedCopy(2,'owned')),{prevented:false,target:'fixture-nested-owned'});
    assert.deepEqual(await harness.evaluate(()=>window.identityFixture.state().copies),[]);
    const before=await harness.evaluate(()=>window.identityFixture.nestedNativeState());
    assert.equal(before.value,'OUTER_VALUE');assert.equal(before.linksIntact,true);assert.deepEqual(before.events,[]);
    await screenshot('nested-native-identities.png');
    const final=await harness.evaluate(()=>window.identityFixture.close());
    assert.equal(final.diagnostics.activeSubscriptions,0);assert.equal(final.diagnostics.activeRoots,0);
    const after=await harness.evaluate(()=>window.identityFixture.nestedNativeState());
    assert.equal(after.owned,0);assert.equal(after.value,'OUTER_VALUE');assert.equal(after.linksIntact,true);assert.deepEqual(after.events,[]);
    return {state,results,before,after};
  });
  report.result='passed';
} catch(error) {
  report.result='failed';report.errors.push(String(error?.stack||error));process.exitCode=1;
  try { if(harness) report.failureState=await harness.evaluate(()=>({url:location.href,title:document.title,
    bootstrapErrors:window.identityFixtureErrors || [], health:window.identityFixtureHealth,
    state:window.identityFixture?.state()}));
    if(harness) report.failureBrowserHealth=harness.health(); }
  catch(stateError) {report.errors.push('Failure state: '+String(stateError));}
  try {if(harness)await screenshot('failure.png');} catch(captureError) {report.errors.push('Failure screenshot: '+String(captureError));}
  console.error(error);
} finally {
  try {await harness?.close();} catch(error) {report.result='failed';report.errors.push('Browser close: '+String(error));process.exitCode=1;}
  if(server?.listening) await new Promise(done=>server.close(done));
  report.sourceAfter=sourceFingerprint(root);report.fixtureAfter=fingerprintPaths(root,inputs);
  if(report.sourceAfter!==report.sourceBefore || report.fixtureAfter!==report.fixtureBefore) {
    report.result='failed';report.errors.push('Source or fixture fingerprint changed during run.');process.exitCode=1;
  }
  report.finishedAt=new Date().toISOString();writeReport();
}
