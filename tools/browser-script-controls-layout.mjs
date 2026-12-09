// Render actual module lifecycles against anonymous, authored native Script DOM.
// Never loads an extension/profile/account or clicks a refresh/navigation control.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, ...argumentsAfterOutput] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output,
  'Use chrome|firefox <fresh .local output root> [existing geckodriver path] [--filter-shape=direct|wrapped] [--fixture-profile=default|native-wide]');
let driver;
let filterShape = 'direct';
let filterShapeSeen = false;
let fixtureProfile = 'default';
let nativeOffset = 30;
let validatorSelfTest = false;
for (const argument of argumentsAfterOutput) {
  if (argument.startsWith('--filter-shape=')) {
    assert.equal(filterShapeSeen, false, 'Duplicate --filter-shape flag');
    filterShapeSeen = true;
    filterShape = argument.slice('--filter-shape='.length);
    assert.ok(['direct', 'wrapped'].includes(filterShape), 'Use --filter-shape=direct|wrapped');
  } else if (argument.startsWith('--fixture-profile=')) {
    fixtureProfile = argument.slice('--fixture-profile='.length);
    assert.ok(['default', 'native-wide'].includes(fixtureProfile), 'Use --fixture-profile=default|native-wide');
  } else if (argument === '--validator-self-test') {
    validatorSelfTest = true;
  } else if (argument.startsWith('--native-offset=')) {
    nativeOffset = Number(argument.slice('--native-offset='.length));
    assert.ok([30, 96].includes(nativeOffset), 'Use --native-offset=30|96');
  } else {
    assert.equal(driver, undefined, `Unknown or duplicate argument: ${argument}`);
    assert.ok(!argument.startsWith('--'), `Unknown argument: ${argument}`);
    driver = argument;
  }
}
const filterTableSelector = filterShape === 'direct'
  ? '#scriptnote_main_form > table'
  : '#scriptnote_main_form > div.uir-list-filters > table';
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Previous receipts must be preserved');
mkdirSync(directory, { recursive: true });
const files = ['tools/browser-script-controls-layout.mjs', 'tools/qualification-fingerprint.mjs', 'tests/fixtures/script-log-controls.html'];
const report = {
  engine, filterShape, fixtureProfile, nativeOffset, result: 'running', environment: 'anonymous-localhost-real-source-authored-native-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), toolFingerprint: fingerprintPaths(process.cwd(), files),
  checks: [], errors: [], measurements: [], layoutBlocks: [], scrollNotApplicable: [],
  limitations: [
    'Actual entries, observer bus, UI adapter and packaged i18n on authored DOM; not installed extension or authenticated NetSuite UAT.',
    'HTTPS NetSuite route is an explicit context input; browser is restricted to anonymous localhost, no account navigation or positive write receiver.',
    'CSS zoom on body at 1 and 1.25 approximates page scaling; this is not actual browser UI zoom and does not qualify its browser-chrome/visualViewport behavior.',
    'Native style metrics are authored representative fixture values, not extracted account styles. Structure/IDs/values are observed native facts.',
    'Controls stay contained; annotations fit the client when their native anchor is horizontally visible, otherwise retain native flow plus remaining geometry guarantees.',
    'Workbench launch explicitly refused; no native API fabricated. Status existing autostart preference false; Live unchecked throughout.',
    'Screenshots require human review by coordinator. Firefox console stream unavailable; document error/rejection/CSP health is checked.',
    'Annotation-to-anchor mapping is fixture-authored DOM order (two date slots/inputs), not a claimed production identity.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import date from ${source('src/modules/datetime-format-assistant/module.entry.ts')};
import counter from ${source('src/modules/field-maxlength-counter/module.entry.ts')};
import status,{STORAGE_KEY_AUTOSTART} from ${source('src/modules/status-page-auto-refresh/module.entry.ts')};
import shortcut from ${source('src/modules/script-execution-log-shortcut/module.entry.ts')};
import live from ${source('src/modules/script-log-live-mode/module.entry.ts')};
import {resolveNetSuiteUiAdapter} from ${source('src/core/netsuite/ui-adapter.ts')};
import {getObserverBusDiagnostics} from ${source('src/core/observer/observer-bus.ts')};
import {setTestLocale,disposeLocaleRuntime} from ${source('src/ui/i18n.ts')};
const entries={date,counter,status,shortcut,live};
const ctx={url:'https://1234567.app.netsuite.com/app/common/scripting/script.nl?id=1670',uiAdapter:resolveNetSuiteUiAdapter(document)};
const native=[...document.querySelectorAll('input')],parents=native.map(e=>e.parentElement);
const calendars=[...document.querySelectorAll('[data-fixture-calendar]')];
const calendarAnchors=calendars.map(e=>[e.parentElement,e.previousElementSibling]);
const bar=document.querySelector('.uir-list-control-bar'),barMarkup=bar.outerHTML;
const table=document.querySelector(${JSON.stringify(filterTableSelector)}),tableStyle=table.getAttribute('style');
const nativeStyles=[table,...table.querySelectorAll('*')].map(e=>[e,e.getAttribute('style')]);
const ids=['ScriptNote_DATEfrom','ScriptNote_DATEto','period','otherfilter','calendar-from','calendar-to','refreshscriptnote'];
const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
const box=e=>({tag:e.tagName,id:e.id,text:e.textContent,title:e.getAttribute('title'),rect:rect(e),scrollWidth:e.scrollWidth,scrollHeight:e.scrollHeight,clientLeft:e.clientLeft,clientTop:e.clientTop,clientWidth:e.clientWidth,clientHeight:e.clientHeight,offsetWidth:e.offsetWidth,offsetHeight:e.offsetHeight,style:{overflowX:getComputedStyle(e).overflowX,overflowY:getComputedStyle(e).overflowY,textOverflow:getComputedStyle(e).textOverflow,whiteSpace:getComputedStyle(e).whiteSpace,maxWidth:e.style.maxWidth}});
window.fixture={
 async off(){for(const name of Object.keys(entries))await entries[name].onDisable?.(ctx);},
 locale(value){setTestLocale(value);document.documentElement.lang=value;},
 scale(value){document.body.style.zoom=String(value);},
 focus(){document.getElementById('ScriptNote_DATEfrom').focus({preventScroll:true});window.scrollTo(0,0);},
 nativeScroll(left){const port=document.getElementById('fixture-native-scrollport');if(!port)return null;port.scrollLeft=left;return {left:port.scrollLeft,max:Math.max(0,port.scrollWidth-port.clientWidth)};},
 async enable(names){localStorage.setItem(STORAGE_KEY_AUTOSTART,'false');for(const name of names)await entries[name].onEnable?.(ctx);},
 async disable(name){await entries[name].onDisable?.(ctx);},
 async cleanup(){await this.off();disposeLocaleRuntime();},
 state(){
  const reserve=document.querySelector('[data-nsp-script-filter-decorations]');
  const host=document.querySelector('[data-nsp-script-log-controls]');
  const slots=[...document.querySelectorAll('[data-nsp-script-filter-decoration-slot]')];
  const dateAnchors=['ScriptNote_DATEfrom','ScriptNote_DATEto'];
  const annotations=[...document.querySelectorAll('[data-nsp-script-filter-annotation]')];
  const controls=[...document.querySelectorAll('[data-nsp-script-log-owner]')];
  return {native:Object.fromEntries(ids.map(id=>[id,rect(document.getElementById(id))])),
   values:native.map(e=>[e.id,e.value]),same:native.every((e,i)=>e.isConnected&&(!e.id||document.getElementById(e.id)===e)&&e.parentElement===parents[i]),
   calendars:calendars.every((e,i)=>e.isConnected&&document.getElementById(e.id)===e&&e.parentElement===calendarAnchors[i][0]&&e.previousElementSibling===calendarAnchors[i][1]),focus:document.activeElement.id,
   nativeMarkupUnchanged:bar.outerHTML===barMarkup,tableStyleUnchanged:table.getAttribute('style')===tableStyle&&nativeStyles.every(([e,style])=>e.getAttribute('style')===style),
   nativeMarkupDelta:bar.outerHTML===barMarkup?null:{before:barMarkup,after:bar.outerHTML},
   nativeStyleDeltas:nativeStyles.filter(([e,style])=>e.getAttribute('style')!==style).map(([e,style])=>({tag:e.tagName,id:e.id,before:style,after:e.getAttribute('style')})),
   nativeTable:box(table),bar:box(bar),reserve:reserve?box(reserve):null,host:host?box(host):null,
   slots:slots.map((e,index)=>({...box(e),anchorId:dateAnchors[index]??null})),annotations:annotations.map(e=>({...box(e),kind:e.matches('[data-nsp-datetime-format-assistant-hint]')||!!e.querySelector('[data-nsp-datetime-format-assistant-hint]')?'date-hint':'other',slot:slots.indexOf(e.parentElement),
    textRects:[...(()=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects();})()].map(r=>({x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}))})),
   controls:controls.map(e=>({...box(e),owner:e.getAttribute('data-nsp-script-log-owner'),children:[...e.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().width&&n.getBoundingClientRect().height).map(box)})),
   hints:document.querySelectorAll('[data-nsp-datetime-format-assistant-hint]').length,
   counters:document.querySelectorAll('[data-nsp-maxlength-counter]').length,
   periodHint:!!document.querySelector('#period[data-nsp-datetime-format-assistant]'),
   liveChecked:document.querySelector('#nsp-script-log-live-mode input[type=checkbox]')?.checked??false,
   html:document.getElementById('scriptnote_main_form').outerHTML,bus:getObserverBusDiagnostics(),health:window.health,
   scrollport:document.getElementById('fixture-native-scrollport')?box(document.getElementById('fixture-native-scrollport')):null,nativeScrollLeft:document.getElementById('fixture-native-scrollport')?.scrollLeft??0,nativeScrollMax:Math.max(0,(document.getElementById('fixture-native-scrollport')?.scrollWidth??0)-(document.getElementById('fixture-native-scrollport')?.clientWidth??0)),viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scale:visualViewport?.scale??null},
   computedZoom:getComputedStyle(document.body).zoom};
 }
};`;
const health = `window.health={errors:[],policy:[],refreshClicks:0,openNavigations:0};
window.addEventListener('error',e=>window.health.errors.push(String(e.error||e.message)));
window.addEventListener('unhandledrejection',e=>window.health.errors.push(String(e.reason)));
document.addEventListener('securitypolicyviolation',e=>window.health.policy.push(e.effectiveDirective));
document.addEventListener('click',e=>{if(e.target.id==='refreshscriptnote')window.health.refreshClicks++;});
window.open=()=>{window.health.openNavigations++;return null;};`;
const calendar = suffix => `<span id="calendar-${suffix}" data-fixture-calendar class="field_widget_pos uir-field-widget" style="display:inline-block;width:18px;height:18px;vertical-align:middle;margin-left:4px"><svg role="img" aria-label="Calendar ${suffix}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg></span>`;
const field = (suffix, label, value) => `<td style="padding:0 16px 4px 0"><div class="uir-field-wrapper" style="width:172px"><label for="ScriptNote_DATE${suffix}" style="display:block;margin-bottom:5px">${label}</label><span class="uir-field"><span id="scriptnote_ScriptNote_DATE${suffix}_fs" class="effectStatic uir-field-input"><input id="ScriptNote_DATE${suffix}" name="ScriptNote_DATE${suffix}" class="input uir-field--auto-size uir-input-text" type="text" maxlength="20" value="${value}" style="width:128px;height:24px;box-sizing:border-box">${calendar(suffix)}</span></span></div></td>`;
const nativeFixture = readFileSync('tests/fixtures/script-log-controls.html', 'utf8');
const filterTable = `<table><tbody><tr style="display:flex">${field('from','From Date','19/10/2026')}${field('to','To Date','25/10/2026')}
<td style="padding:0 16px 4px 0"><div class="uir-field-wrapper" style="width:150px"><label for="period" style="display:block;margin-bottom:5px">Date</label><input id="period" name="period" class="dropdownInput selector-filter-input" type="text" value="this week" style="width:140px;height:24px;box-sizing:border-box"></div></td>
<td style="padding:0 16px 4px 0"><div class="uir-field-wrapper" style="width:150px"><label for="otherfilter" style="display:block;margin-bottom:5px">Unrelated native filter</label><input id="otherfilter" name="otherfilter" type="text" value="All levels" style="width:140px;height:24px;box-sizing:border-box"></div></td></tr></tbody></table>`;
const filterMarkup = filterShape === 'direct' ? filterTable : `<div class="uir-list-filters">${filterTable}</div>`;
const wideNativeStyle=fixtureProfile==='native-wide'?'width:940px;min-width:940px;margin-left:'+nativeOffset+'px;':'';
const nativeForm=nativeFixture.replace('<form id="scriptnote_main_form" class="uir-machine-form">','<form id="scriptnote_main_form" class="uir-machine-form" style="'+wideNativeStyle+'">'+filterMarkup);
const nativeMarkup=fixtureProfile==='native-wide'?'<div id="fixture-native-scrollport" style="max-width:calc(100vw - 32px);overflow-x:auto;overflow-y:visible">'+nativeForm+'</div>':nativeForm;
const html = `<!doctype html><html lang="en"><head><title>Script controls rendered source fixture</title><script src="/health.js"></script>
<style>body{font:14px Arial,sans-serif;margin:16px;background:#fbf9f8;color:#312d2a}#fixture-heading{font-size:20px}#fixture-intro{max-width:65ch}</style></head><body>
<h1 id="fixture-heading">Script — real source layout fixture</h1><p id="fixture-intro">Anonymous localhost. Native metrics are authored; no account or native action execution.</p>
${nativeMarkup}
<script src="/fixture.js"></script></body></html>`;
let server, browser, evaluate, resize, screenshot, close;
const delay = ms => new Promise(done => setTimeout(done, ms));
const tolerance = 1.1; // CSS pixel rounding only, not a permit for layout movement.
const inside = (child, parent) => child.x >= parent.x - tolerance && child.y >= parent.y - tolerance && child.right <= parent.right + tolerance && child.bottom <= parent.bottom + tolerance;
const overlaps = (a,b) => Math.min(a.right,b.right)-Math.max(a.x,b.x)>tolerance && Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>tolerance;
const requireThat = (condition, message, failures) => { if (!condition) failures.push(message); };
const slim = state => { const { html, ...rest } = state; return rest; };
const isIntentionalDateEllipsis = annotation => annotation.kind === 'date-hint' && annotation.style.overflowX === 'hidden' && annotation.style.textOverflow === 'ellipsis'
  && annotation.style.whiteSpace === 'nowrap' && !!annotation.title && annotation.title === annotation.text && annotation.scrollWidth > annotation.clientWidth;
const isTextVerticallyContained = (text, annotation, slot) => text.y >= slot.rect.y-tolerance && text.bottom <= slot.rect.bottom+tolerance
  && text.y >= annotation.rect.y-tolerance && text.bottom <= annotation.rect.bottom+tolerance;
const visiblePortRect = port => {
  if (!port) return null;
  const scaleX=port.rect.width/port.offsetWidth,scaleY=port.rect.height/port.offsetHeight;
  if (!Number.isFinite(scaleX)||!Number.isFinite(scaleY)||scaleX<=0||scaleY<=0)return null;
  const x=port.rect.x+port.clientLeft*scaleX,y=port.rect.y+port.clientTop*scaleY;
  return {x,y,right:x+port.clientWidth*scaleX,bottom:y+port.clientHeight*scaleY};
};
const isVisibleInPortAndViewport = (rect, port, viewport) => {const visible=visiblePortRect(port)??{x:0,y:0,right:viewport.width,bottom:viewport.height};return rect.x >= Math.max(visible.x,0)-tolerance && rect.right <= Math.min(visible.right,viewport.width)+tolerance
  && rect.y >= Math.max(visible.y,0)-tolerance && rect.bottom <= Math.min(visible.bottom,viewport.height)+tolerance;};
const isHorizontallyVisible = (rect, port, viewport) => {const visible=visiblePortRect(port)??{x:0,right:viewport.width};return rect.x>=Math.max(visible.x,0)-tolerance&&rect.right<=Math.min(visible.right,viewport.width)+tolerance;};
const verifyAnnotationGeometry = (state, failures) => {
  for(const slot of state.slots) {
    requireThat(!!state.reserve&&inside(slot.rect,state.reserve.rect),'Annotation slot outside reserve',failures);
    requireThat(slot.rect.width>0&&slot.rect.height>0,'Annotation slot has no rendered area',failures);
  }
  for (const annotation of state.annotations) {
    const slot=state.slots[annotation.slot],anchor=slot?.anchorId?state.native[slot.anchorId]:null;
    if (!slot || !anchor) { failures.push('Annotation slot/native-anchor mapping unavailable in authored fixture'); continue; }
    const visible=visiblePortRect(state.scrollport)??{x:0,y:0,right:state.viewport.width,bottom:state.viewport.height};
    const vertical=annotation.rect.y>=Math.max(visible.y,0)-tolerance&&annotation.rect.bottom<=Math.min(visible.bottom,state.viewport.height)+tolerance;
    requireThat(vertical,'Annotation vertically clips port/viewport client',failures);
    const expectedX=Math.min(Math.max(anchor.x,state.reserve?.rect.x??anchor.x),state.reserve?.rect.right??anchor.x);
    requireThat(Math.abs(slot.rect.x-expectedX)<=tolerance,'Annotation slot lost native-anchor flow origin',failures);
    requireThat(inside(annotation.rect,slot.rect),'Annotation element outside its slot',failures);
    requireThat(annotation.rect.width>0&&annotation.rect.height>0,'Annotation has no rendered area',failures);
    for(const text of annotation.textRects??[]) {
      requireThat(isTextVerticallyContained(text,annotation,slot),'Annotation text vertically clips its slot',failures);
      const horizontal=text.x>=slot.rect.x-tolerance&&text.right<=slot.rect.right+tolerance;
      requireThat(horizontal||isIntentionalDateEllipsis(annotation),'Annotation text horizontally overflows its slot without matching full-title ellipsis',failures);
    }
    requireThat(!state.bar||!overlaps(annotation.rect,state.bar.rect),'Annotation collides with native control bar',failures);
    const anchorVisible=isHorizontallyVisible(anchor,state.scrollport,state.viewport);
    if (anchorVisible) requireThat(isVisibleInPortAndViewport(annotation.rect,state.scrollport,state.viewport),'Visible native anchor has clipped annotation',failures);
    else requireThat(annotation.rect.width>0&&annotation.rect.height>0&&annotation.rect.y>=slot.rect.y-tolerance&&annotation.rect.bottom<=slot.rect.bottom+tolerance,'Offscreen native anchor lost positive aligned annotation flow',failures);
  }
};
if (validatorSelfTest) {
  const valid={kind:'date-hint',style:{overflowX:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},title:'full',text:'full',scrollWidth:20,clientWidth:10};
  assert.equal(isIntentionalDateEllipsis(valid),true);
  for (const invalid of [{...valid,style:{...valid.style,overflowX:'visible'}},{...valid,title:null},{...valid,title:'other'},{...valid,kind:'other'}]) assert.equal(isIntentionalDateEllipsis(invalid),false);
  const slot={rect:{y:0,bottom:20}},annotation={rect:{y:4,bottom:12}};
  assert.equal(isTextVerticallyContained({y:5,bottom:11},annotation,slot),true);
  assert.equal(isTextVerticallyContained({y:5,bottom:16},annotation,slot),false);
  const port={rect:{x:0,y:0,width:100,height:100},offsetWidth:100,offsetHeight:100,clientLeft:0,clientTop:0,clientWidth:85,clientHeight:85};
  assert.equal(Math.min(100,visiblePortRect(port).right),85);
  assert.equal(isVisibleInPortAndViewport({x:3,right:8,y:3,bottom:8},port,{width:100,height:100}),true);
  assert.equal(isVisibleInPortAndViewport({x:3,right:95,y:3,bottom:8},port,{width:100,height:100}),false);
  const moved=42.400001525878906,requested=42;
  assert.equal(Math.abs(moved-requested)<=tolerance&&moved>tolerance,true);
  assert.equal(Math.abs(0-requested)<=tolerance&&0>tolerance,false);
  const geometry={native:{a:{x:0,right:10,y:0,bottom:10}},reserve:{rect:{x:0,right:10,y:0,bottom:10}},bar:{rect:{x:0,right:10,y:20,bottom:30}},slots:[{anchorId:'a',rect:{x:0,right:10,y:0,bottom:10,width:10,height:10}}],annotations:[{slot:0,kind:'other',textRects:[],rect:{x:0,right:10,y:0,bottom:10,width:10,height:10}}],scrollport:null,viewport:{width:10,height:10}};
  const failures=[];verifyAnnotationGeometry(geometry,failures);assert.equal(failures.length,0);
  geometry.annotations[0].rect={x:0,right:14,y:0,bottom:10,width:14,height:10};verifyAnnotationGeometry(geometry,failures);assert.ok(failures.length>0);
  geometry.native.a={x:12,right:22,y:0,bottom:10};geometry.reserve.rect={x:12,right:22,y:0,bottom:10};geometry.slots[0].rect={x:12,right:22,y:0,bottom:10,width:10,height:10};geometry.annotations[0].rect={x:12,right:18,y:0,bottom:10,width:6,height:10};failures.length=0;verifyAnnotationGeometry(geometry,failures);assert.equal(failures.length,0);
  geometry.annotations[0].rect={x:12,right:18,y:12,bottom:22,width:6,height:10};failures.length=0;verifyAnnotationGeometry(geometry,failures);assert.ok(failures.length>0);
  process.stdout.write('validator-self-test: passed\n');process.exit(0);
}
function verify(state, baseline, dateMask, refreshMask, enabled, failures) {
  const check = (ok,message) => requireThat(ok,message,failures);
  check(state.same && state.calendars, 'Native identity/parent/calendar changed');
  check(state.focus === 'ScriptNote_DATEfrom', 'Native input focus changed');
  check(state.nativeMarkupUnchanged && state.tableStyleUnchanged, 'Native Refresh markup or filter table style changed');
  check(JSON.stringify(state.values) === JSON.stringify(baseline.values), 'Native values changed');
  check(!state.periodHint, 'Period selector acquired date hint');
  check(state.hints === ((dateMask & 1) ? 2 : 0), 'Expected exactly two date hints or none');
  check(state.counters === ((dateMask & 2) ? 2 : 0), 'Expected exactly two date counters or none');
  check(!state.liveChecked, 'Live mode became checked');
  check(state.health.errors.length === 0 && state.health.policy.length === 0, 'Document errors/CSP violations');
  check(state.health.refreshClicks === 0 && state.health.openNavigations === 0, 'Unexpected native Refresh/navigation');
  check(state.bus.callbackFailures === 0, 'Observer callback failure');
  check(state.bus.activeSubscriptions === enabled.length, 'Observer subscription count disagrees with active entries');
  const reserveHeight = state.reserve?.rect.height ?? 0;
  for (const [id,before] of Object.entries(baseline.native)) {
    const after=state.native[id];
    // Owned reserve is a normal-flow sibling ABOVE the native control bar.
    // Refresh must retain its x/size and its exact baseline offset from that bar.
    const expectedY=before.y+(id==='refreshscriptnote'?reserveHeight:0);
    for(const key of ['x','width','height']) check(Math.abs(after[key]-before[key])<=tolerance, id+' native '+key+' moved');
    check(Math.abs(after.y-expectedY)<=tolerance,id+' native y moved beyond explicit owned reserve');
  }
  check(Math.abs((state.native.refreshscriptnote.y-state.bar.rect.y)-(baseline.native.refreshscriptnote.y-baseline.bar.rect.y))<=tolerance,'Native Refresh offset inside bar changed');
  check(state.viewport.scrollWidth <= Math.max(baseline.viewport.scrollWidth, baseline.viewport.width)+tolerance,'Owned UI introduced document overflow');
  for(const slot of state.slots) {
    check(!!state.reserve && inside(slot.rect,state.reserve.rect),'Annotation slot outside reserve');
    check(slot.rect.width>0 && slot.rect.height>0,'Annotation slot has no rendered area');
  }
  for(let i=0;i<state.slots.length;i++)for(let j=i+1;j<state.slots.length;j++)check(!overlaps(state.slots[i].rect,state.slots[j].rect),'Annotation slots overlap');
  for(const annotation of state.annotations) {
    const slot=state.slots[annotation.slot];
    check(!!slot && inside(annotation.rect,slot.rect),'Annotation element outside its slot');
    check(annotation.rect.width>0 && annotation.rect.height>0,'Annotation has no rendered area');
    const dateEllipsis=isIntentionalDateEllipsis(annotation);
    for(const text of annotation.textRects) {
      const vertical=!!slot&&isTextVerticallyContained(text,annotation,slot);
      const horizontal=!!slot&&text.x>=slot.rect.x-tolerance&&text.right<=slot.rect.right+tolerance;
      check(vertical,'Annotation text vertically clips its slot');
      check(horizontal||dateEllipsis,'Annotation text horizontally overflows its slot without matching full-title ellipsis');
    }
    check(!overlaps(annotation.rect,state.bar.rect),'Annotation collides with native control bar');
  }
  verifyAnnotationGeometry(state,failures);
  check(!!state.host === !!refreshMask,'Controls host presence');
  const expectedOwners=['status','shortcut','live'].filter((_,i)=>(refreshMask&(1<<i))!==0);
  check(JSON.stringify(state.controls.map(c=>c.owner))===JSON.stringify(expectedOwners),'Control owner order/presence');
  if(state.host) {
    check(state.host.rect.right<=state.viewport.width+tolerance&&state.host.rect.x>=-tolerance,'Controls host outside viewport');
    check(state.host.rect.y>=state.bar.rect.bottom-tolerance,'Controls host collides with native bar');
    for(const control of state.controls) {
      check(inside(control.rect,state.host.rect),'Control owner outside host');
      for(const child of control.children)check(inside(child.rect,control.rect),'Control descendant overflows owner '+control.owner+' '+child.tag+' '+child.id);
      for(const child of control.children)check(isVisibleInPortAndViewport(child.rect,state.scrollport,state.viewport),'Control descendant clips outside scrollport visible content');
    }
    for(let i=0;i<state.controls.length;i++)for(let j=i+1;j<state.controls.length;j++)check(!overlaps(state.controls[i].rect,state.controls[j].rect),'Control owners overlap');
  }
}
try {
  save();
  if(engine==='firefox')assert.ok(driver&&existsSync(resolve(driver)),'blocked-existing-geckodriver-absent: no install/download allowed');
  await build({ configFile:false,logLevel:'warn',esbuild:{tsconfigRaw:'{}'},define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},
    plugins:[{name:'script-controls-source-fixture',enforce:'pre',resolveId(id){
      if(id.endsWith('script-controls-source-fixture'))return '\0fixture';
      if(id==='wxt/browser')return '\0browser';
      if(id.endsWith('/ui-kit/workbench'))return '\0workbench';
    },load(id){
      if(id==='\0fixture')return entry;
      if(id==='\0browser')return "export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};";
      if(id==='\0workbench')return "export function openWorkbench(){throw Error('Fixture refuses launch');}";
    }}],build:{outDir:join(directory,'bundle'),emptyOutDir:false,lib:{entry:'script-controls-source-fixture',formats:['iife'],name:'ScriptControlsFixture',fileName:()=> 'fixture.js'}}});
  const bundle=readFileSync(join(directory,'bundle/fixture.js'));
  server=createServer((req,res)=>{
    if(req.method!=='GET'){res.writeHead(405);res.end();return;}
    if(req.url==='/fixture.js'||req.url==='/health.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(req.url==='/fixture.js'?bundle:health);return;}
    if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(req.url!=='/'){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'"});res.end(html);
  });
  await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});
  report.url=`http://127.0.0.1:${server.address().port}/`;
  if(engine==='chrome') {
    browser=await chromium.launch({channel:'chromium',headless:true});close=()=>browser.close();
    report.version=browser.version();const page=await browser.newPage({viewport:{width:1200,height:1000}});
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(report.url).origin?route.continue():route.abort('blockedbyclient'));
    page.on('pageerror',error=>report.errors.push(String(error)));
    evaluate=(fn,arg)=>page.evaluate(fn,arg);resize=width=>page.setViewportSize({width,height:1000});
    // Playwright's default caret hiding can leave empty native style attributes.
    // Keep caret intact so screenshot tooling cannot mutate our exact baseline.
    screenshot=name=>page.screenshot({path:join(directory,name),caret:'initial'});await page.goto(report.url);
  } else {
    browser=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless'))
      .setFirefoxService(new firefox.ServiceBuilder(resolve(driver))).build();close=()=>browser.quit();
    report.version=String((await browser.getCapabilities()).get('browserVersion'));
    evaluate=(fn,arg)=>browser.executeScript(fn,arg);
    resize=async width=>{await browser.manage().window().setRect({width,height:1100});
      const inner=await evaluate(()=>innerWidth);if(inner!==width)await browser.manage().window().setRect({width:width+(width-inner),height:1100});};
    screenshot=async name=>writeFileSync(join(directory,name),await browser.takeScreenshot(),'base64');await browser.get(report.url);
  }
  for(let i=0;i<100;i++){if(await evaluate(()=>!!window.fixture))break;await delay(50);}
  assert.equal(await evaluate(()=>!!window.fixture),true,'Source fixture initialized');
  const orders=[['date','counter','status','shortcut','live'],['live','shortcut','status','counter','date']];
  let ordinal=0;
  // Targeted families: date4 x order2 with all Refresh owners, and Refresh8 x
  // order2 with both annotation owners. EN normal / FR CSS-scaled, three widths.
  // Duplicate all-on cases are retained to make both family receipts explicit.
  for(const {locale,scale} of [{locale:'en',scale:1},{locale:'fr',scale:1.25}])for(const width of [1200,700,420]) {
    await evaluate(()=>window.fixture.off());await resize(width);
    await evaluate(({locale,scale})=>{window.fixture.locale(locale);window.fixture.scale(scale);window.fixture.focus();},{locale,scale});
    await delay(250);const baseline=await evaluate(()=>window.fixture.state());
    assert.ok(baseline.same&&baseline.calendars&&baseline.nativeMarkupUnchanged&&baseline.tableStyleUnchanged,'Native baseline invariants must pass before qualification');
    assert.deepEqual(baseline.health,{errors:[],policy:[],refreshClicks:0,openNavigations:0},'Baseline health');
    if(baseline.viewport.width!==width) {
      report.layoutBlocks.push({locale,scale,requestedWidth:width,actualWidth:baseline.viewport.width,blockedStates:24,
        reason:'WebDriver window sizing could not reach requested innerWidth; layout not qualified'});save();continue;
    }
    report.measurements.push({name:`baseline/${locale}/${width}/${scale}`,state:slim(baseline)});
    const combinations=[...Array.from({length:4},(_,dateMask)=>({family:'annotations',dateMask,refreshMask:7})),
      ...Array.from({length:8},(_,refreshMask)=>({family:'controls',dateMask:3,refreshMask}))];
    for(const {family,dateMask,refreshMask} of combinations)for(let order=0;order<2;order++) {
      const name=`${family}/${locale}/${width}/scale${scale}/date${dateMask}/refresh${refreshMask}/order${order}`;
      const enabled=orders[order].filter(n=>n==='date'?dateMask&1:n==='counter'?dateMask&2:refreshMask&({status:1,shortcut:2,live:4}[n]));
      await evaluate(()=>window.fixture.off());await evaluate(()=>window.fixture.focus());
      await evaluate(names=>window.fixture.enable(names),enabled);await delay(450);
      const before=await evaluate(()=>window.fixture.state());await delay(400);const state=await evaluate(()=>window.fixture.state());
      const failures=[];verify(state,baseline,dateMask,refreshMask,enabled,failures);
      if(fixtureProfile==='native-wide'&&refreshMask) {
        const scroll=await evaluate(()=>window.fixture.nativeScroll(120));await delay(250);const moved=await evaluate(()=>window.fixture.state());
        await evaluate(()=>window.fixture.nativeScroll(0));await delay(250);const restored=await evaluate(()=>window.fixture.state());
        report.measurements.push({name:`scroll/${name}`,moved:slim(moved),restored:slim(restored)});
        const requested=Math.min(120,scroll?.max??0);
        requireThat(Math.abs(moved.nativeScrollLeft-requested)<=tolerance&&Math.abs(restored.nativeScrollLeft)<=tolerance&&(requested===0||moved.nativeScrollLeft>tolerance),'Native scrollport did not complete real away/back cycle',failures);
        if(requested===0) {
          const detail={name:`scroll/${name}`,reason:'native scroll not applicable: maxScroll=0'};
          if(moved.viewport.width<=700) failures.push('Native-wide scroll is required at constrained viewport');
          else report.scrollNotApplicable.push(detail);
        }
        if(requested>0&&moved.host) {
          const scale=moved.host.rect.width/moved.host.offsetWidth;
          const portRight=visiblePortRect(moved.scrollport)?.right??moved.viewport.width;
          const expected=(Math.min(moved.viewport.width,portRight)-moved.host.rect.x)/scale;
          requireThat(Math.abs(parseFloat(moved.host.style.maxWidth)-expected)<=tolerance,'Internal scroll did not refresh owned host cap',failures);
        }
        requireThat(JSON.stringify(restored.controls.map(c=>c.rect))===JSON.stringify(state.controls.map(c=>c.rect)),'Controls did not restore after internal scroll',failures);
        verifyAnnotationGeometry(moved,failures);verifyAnnotationGeometry(restored,failures);
        for(const control of restored.controls)for(const child of control.children)requireThat(inside(child.rect,control.rect)&&isVisibleInPortAndViewport(child.rect,restored.scrollport,restored.viewport),'Restored control child is unreachable',failures);
      }
      requireThat(state.html===before.html,'DOM did not settle',failures);
      requireThat(state.bus.deliveryBatches===before.bus.deliveryBatches,'Observer deliveries did not settle',failures);
      const measurement={name,state:slim(state)};report.measurements.push(measurement);
      const check={name,result:failures.length?'failed':'passed',failures};report.checks.push(check);
      if(family==='controls'&&dateMask===3&&refreshMask===7&&order===0)await screenshot(`all-${locale}-${width}-scale${scale}.png`);
      if(failures.length&&report.checks.filter(c=>c.result==='failed').length<=3)await screenshot(`failure-${ordinal}.png`);
      // Independent owner cleanup: removing each leaves every still-active peer.
      const remaining=[...enabled];
      for(const name of enabled) {
        await evaluate(name=>window.fixture.disable(name),name);remaining.splice(remaining.indexOf(name),1);
        const current=await evaluate(()=>window.fixture.state());
        requireThat(current.hints===(remaining.includes('date')?2:0)&&current.counters===(remaining.includes('counter')?2:0),'Independent annotation cleanup removed peer',failures);
        requireThat(JSON.stringify(current.controls.map(c=>c.owner))===JSON.stringify(['status','shortcut','live'].filter(n=>remaining.includes(n))),'Independent controls cleanup removed peer',failures);
      }
      await delay(50);const cleaned=await evaluate(()=>window.fixture.state());
      requireThat(cleaned.bus.activeSubscriptions===0&&!cleaned.reserve&&!cleaned.host,'Final owner cleanup left host/subscription',failures);
      requireThat(cleaned.nativeMarkupUnchanged&&cleaned.same&&JSON.stringify(cleaned.values)===JSON.stringify(baseline.values),'Cleanup changed native markup/identity/values',failures);
      for(const id of Object.keys(baseline.native))for(const key of ['x','y','width','height'])requireThat(Math.abs(cleaned.native[id][key]-baseline.native[id][key])<=tolerance,'Cleanup native geometry changed '+id+' '+key,failures);
      check.result=failures.length?'failed':'passed';ordinal++;
      if(ordinal%16===0){save();process.stdout.write(JSON.stringify({engine,completed:ordinal,failed:report.checks.filter(c=>c.result==='failed').length})+'\n');}
    }
    await screenshot(`disabled-${locale}-${width}-scale${scale}.png`);save();
  }
  await evaluate(()=>window.fixture.cleanup());await delay(1100);
  report.final=slim(await evaluate(()=>window.fixture.state()));
  assert.equal(report.final.bus.activeSubscriptions,0);
  assert.deepEqual(report.final.health,{errors:[],policy:[],refreshClicks:0,openNavigations:0});
  report.result=report.checks.some(c=>c.result==='failed')||report.errors.length?'failed':report.layoutBlocks.length?'blocked':'passed';
  if(report.result!=='passed')process.exitCode=1;
} catch(error) {
  report.result=String(error).includes('blocked-existing-geckodriver-absent')?'blocked':'failed';
  report.errors.push(String(error?.stack??error));process.exitCode=1;
} finally {
  try{if(close){await close();report.browserClosed=true;}}catch(error){report.errors.push(String(error));report.result='failed';process.exitCode=1;}
  try{if(server?.listening){await new Promise((done,reject)=>server.close(error=>error?reject(error):done()));report.serverClosed=true;}}catch(error){report.errors.push(String(error));report.result='failed';process.exitCode=1;}
  report.sourceFingerprintAfter=sourceFingerprint(process.cwd());report.toolFingerprintAfter=fingerprintPaths(process.cwd(),files);
  if(report.sourceFingerprintAfter!==report.sourceFingerprint||report.toolFingerprintAfter!==report.toolFingerprint){report.result='failed';report.errors.push('Source/tool fingerprint changed during run');process.exitCode=1;}
  report.counts={requestedStates:144,total:report.checks.length,passed:report.checks.filter(c=>c.result==='passed').length,failed:report.checks.filter(c=>c.result==='failed').length,blockedStates:report.layoutBlocks.reduce((n,b)=>n+b.blockedStates,0)};save();
  process.stdout.write(JSON.stringify({engine,result:report.result,counts:report.counts,receipt:join(directory,'checks.json')})+'\n');
}
