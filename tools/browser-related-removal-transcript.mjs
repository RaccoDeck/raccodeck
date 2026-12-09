// Synthetic source fixture only. Disposable Chromium, no installed extension,
// authenticated profile, account request or connector/CDP endpoint.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import ts from 'typescript';

const directory = resolve('.local/qualification/related-removal', new Date().toISOString().replaceAll(':', '-'));
mkdirSync(directory, { recursive: true });
const sourcePaths = ['tools/browser-related-removal-transcript.mjs', 'src/core/write/saved-search-removal-transition.ts',
  'src/core/write/saved-search-draft.ts', 'src/core/page-bridge/saved-search-draft-contract.ts', 'public/page-write-runner.js'];
const report = { environment: 'disposable-chromium-source-fixture', startedAt: new Date().toISOString(), fingerprints:
  Object.fromEntries(sourcePaths.map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')])), cases: [],
  limitations: ['Synthetic routed page only; no authenticated NetSuite or native acceptance.', 'Browser/storage IO and native widget SDK are synthetic.',
    'Matching DOM clones do not establish author, listener/expando or off-tree history. Trusted MAIN/intrinsics.'] };
let browser;
try {
  const mirror = readFileSync('public/page-write-runner.js', 'utf8');
  const mirrorStart = mirror.indexOf('/** One-shot public DOM transition witness.');
  const mirrorEnd = mirror.indexOf('  async function runSavedSearchDraft(operation) {', mirrorStart);
  const compiled = ts.transpileModule(readFileSync('src/core/write/saved-search-removal-transition.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace('export function ', 'function ');
  assert.ok(mirrorStart >= 0 && mirrorEnd > mirrorStart);
  assert.equal(mirror.slice(mirrorStart, mirrorEnd).trim(), compiled.trim(), 'MAIN and CONTENT codecs differ');
  report.cases.push({ name: 'packaged MAIN codec equals the compiled CONTENT factory', result: 'passed' });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  report.browserVersion = browser.version();
  const context = await browser.newContext();
  await context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  const page = await context.newPage();
  await page.goto('https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T');
  report.records = await page.evaluate(() => {
    document.body.innerHTML = '<table><tbody><tr id="a"><td>A</td></tr><tr id="b"><td>B</td></tr><tr id="c"><td>C</td></tr></tbody></table>';
    const parent = document.querySelector('tbody');
    const observers = [new MutationObserver(() => {}), new MutationObserver(() => {})];
    const options = { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true };
    observers.forEach(observer => observer.observe(parent, options));
    const read = () => observers.map(observer => observer.takeRecords().map(record => ({ type: record.type, target: record.target.nodeName,
      removed: [...record.removedNodes].map(node => node.id), added: [...record.addedNodes].map(node => node.id),
      previous: record.previousSibling?.id ?? null, next: record.nextSibling?.id ?? null })));
    try {
      const first = document.getElementById('a'); first.replaceWith(first.cloneNode(true)); const replace = read();
      document.getElementById('c').remove(); const remove = read();
      parent.replaceChildren(...[...parent.children].map(row => row.cloneNode(true))); const group = read();
      return { replace, remove, group };
    } finally { observers.forEach(observer => observer.disconnect()); }
  });
  for (const [name, pair] of Object.entries(report.records)) { assert.deepEqual(pair[0], pair[1]); assert.equal(pair[0].length, 1, name); }
  assert.deepEqual(report.records.replace[0][0], { type: 'childList', target: 'TBODY', removed: ['a'], added: ['a'], previous: null, next: 'b' });
  report.cases.push({ name: 'two independent real MutationObservers / replaceWith, remove, replaceChildren', result: 'passed' });
  writeFileSync(resolve(directory, 'evidence.json'), JSON.stringify(report, null, 2));
  const codecBundle = await build({ stdin: { contents: `import {createSavedSearchRemovalTransition} from './src/core/write/saved-search-removal-transition.ts'; import {sha256Hex} from './src/core/security/hash.ts'; window.codec={createSavedSearchRemovalTransition,sha256Hex};`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022' });
  await page.addScriptTag({ content: codecBundle.outputFiles[0].text });
  report.controlBudgets = await page.evaluate(() => ['input dirty', 'textarea dirty', 'aggregate dirty Unicode'].map(kind => {
    document.body.innerHTML = '<form><table id="returnfields_splits"><tbody><tr id="returnfields_row_1" data-line-number="1" data-line-id="00000000-0000-4000-8000-000000000001"><td>First</td><td>Field1</td></tr><tr id="returnfields_row_2" data-line-number="2" data-line-id="00000000-0000-4000-8000-000000000002"><td>Last</td><td>Field2</td></tr><tr data-editor><td></td></tr></tbody></table></form>';
    const table = document.querySelector('table'), cell = document.querySelector('[data-editor] td');
    const count = kind === 'aggregate dirty Unicode' ? 600 : 1;
    let bytes = 0;
    for (let index = 0; index < count; index++) { const input = document.createElement(kind === 'textarea dirty' ? 'textarea' : 'input'); input.value = 'é'.repeat(count === 1 ? 600000 : 1000); bytes += new TextEncoder().encode(input.value).length; cell.append(input); }
    const markupBytes = new TextEncoder().encode(table.outerHTML).length;
    let hashCalls = 0, error;
    try { const witness = window.codec.createSavedSearchRemovalTransition(table, document.getElementById('returnfields_row_2'), value => { hashCalls++; return window.codec.sha256Hex(value); }, '00000000-0000-4000-8000-000000000001'); witness.dispose(); }
    catch (failure) { error = failure.message; }
    return { kind, propertyBytes: bytes, markupBytes, hashCalls, error };
  }));
  for (const budget of report.controlBudgets) {
    assert.equal(budget.propertyBytes, 1200000); assert.ok(budget.markupBytes < 10000); assert.equal(budget.hashCalls, 0);
    assert.equal(budget.error, 'Removal control byte bounds');
    report.cases.push({ name: budget.kind + ' refused before hashing (not a write bypass claim)', result: 'passed' });
  }
  report.codec = await page.evaluate(() => {
    document.body.innerHTML = '<form><table id="returnfields_splits"><tbody data-results></tbody><tbody><tr data-editor><td><input value="editor"><input type="button" value="Remove"></td></tr></tbody></table></form>';
    const table = document.querySelector('table'), parent = document.querySelector('[data-results]');
    const row = line => `<tr id="returnfields_row_${line}" data-line-number="${line}" data-line-id="00000000-0000-4000-8000-${String(line).padStart(12, '0')}"><td>${line}</td><td>Field${line}</td></tr>`;
    parent.innerHTML = row(1) + row(2) + row(3);
    const candidate = document.getElementById('returnfields_row_3');
    const main = window.codec.createSavedSearchRemovalTransition(table, candidate, window.codec.sha256Hex, '00000000-0000-4000-8000-000000000001');
    const content = window.codec.createSavedSearchRemovalTransition(table, candidate, window.codec.sha256Hex, '00000000-0000-4000-8000-000000000001');
    try {
      if (!content.start()) throw Error('Content start refused');
      main.invoke('delete', () => { const first = document.getElementById('returnfields_row_1'); first.replaceWith(first.cloneNode(true)); candidate.remove(); }, {}, []);
      main.strict();
      main.invoke('build', () => { const template = document.createElement('template'); template.innerHTML = `<table><tbody>${row(1) + row(2)}</tbody></table>`; parent.replaceChildren(...template.content.querySelectorAll('tr')); }, {}, []);
      const segments = main.transcript();
      return { counts: segments.map(segment => segment.records.length), accepted: content.accept(segments), current: content.isCurrent() };
    } finally { main.dispose(); content.dispose(); }
  });
  assert.deepEqual(report.codec, { counts: [0, 2, 0, 1, 0], accepted: true, current: true });
  report.cases.push({ name: 'same production codec / two observers / sealed editor / clone then group redraw', result: 'passed' });
  // Browser/storage APIs are fixture IO; all service, audit, dispatcher, typed
  // transport and raw receiver logic below is the actual production code.
  const integration = await build({ stdin: { contents: String.raw`
import background from './entrypoints/background.ts';
import {runAuditedSavedSearchDraft} from './src/core/write/saved-search-draft.ts';
import {registerSavedSearchDraftRuntime} from './src/core/write/saved-search-draft-authorization.ts';
import {LifecycleScope} from './src/core/lifecycle-scope.ts';
import {installLocalAuditStorageMutationExecutor} from './src/core/storage/audit-storage-client.ts';
import {FEATURE_TOGGLES_STORAGE_KEY} from './src/core/storage/feature-storage-keys.ts';
try { background(); } catch(error) { if(error!==window.fixtureStop)throw error; }
installLocalAuditStorageMutationExecutor(async()=>{})();
window.fixtureState[FEATURE_TOGGLES_STORAGE_KEY]={'field-option-inspector':true,'saved-search-draft-editor':true};
window.serviceFixture=async function(mode='survivor-first'){
 window.fixtureMode=mode;const writeBase=window.fixtureWrites;let alive=true;let retiredRow;
 document.body.innerHTML='<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Customer"><input name="searchtitle" value="Custom Customer Search"></form><form id="returnfields_form" name="returnfields_form"><div class="ns-dropdown" data-name="rffield" data-options=\'[{"value":"SN","text":"System Notes Fields..."},{"value":"date","text":"Date"}]\'></div><table id="returnfields_splits"><tbody data-results></tbody><tbody><tr data-editor><td colspan="10"><input id="inpt_rffield_15" name="inpt_rffield" type="text"><input type="hidden" id="rffield_hidden" name="rffield" value=""><input type="button" name="clear" value="Clear"><input type="button" name="remove" value="Remove"></td></tr></tbody></table></form>';
 const scope=new LifecycleScope();registerSavedSearchDraftRuntime(document,location.href,scope);
 const target=document.getElementById('inpt_rffield_15'),hidden=document.getElementById('rffield_hidden'),parent=document.querySelector('[data-results]');
 const editor=document.querySelector('[data-editor]');for(const name of ['addedit','insert','up','down','totop','tobottom']){const button=document.createElement('input');button.type='button';button.name=name;button.value=name;editor.cells[0].append(button);}const controls=[...editor.querySelectorAll('input')];
 const lines=Array.from({length:18},(_,i)=>['FIXTURE_CUSTOMER_'+(i+1)]);let deletes=0;
 const row=(field,i)=>'<tr id="returnfields_row_'+(i+1)+'" data-line-number="'+(i+1)+'" data-line-id="00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')+'"><td></td><td data-field-name="rffield">'+(field==='FIXTURE_SN_DATE'?'Date':'Fixture field '+(i+1))+'</td>'+'<td>&nbsp;</td>'.repeat(8)+'</tr>';
 const render=()=>{const template=document.createElement('template');template.innerHTML='<table><tbody>'+lines.map(([field],i)=>row(field,i)).join('')+'</tbody></table>';parent.replaceChildren(...template.content.querySelectorAll('tr'));};
 let deleted=false,getterChanged=false,methodGetterCalls=0,expectedReceipt;
 const cloneFirst=()=>{const first=document.getElementById('returnfields_row_1');const clone=first.cloneNode(true);first.replaceWith(clone);return clone;};
 const machine={name:'returnfields',currentRowNum:19,dataManager:{getLineArray:()=>{if(deleted&&mode==='sdk-getter'&&!getterChanged){getterChanged=true;cloneFirst();}return lines;}},getLineCount:()=>lines.length,
 insertdata:(field,line)=>lines.splice(line-1,0,[field]),clearline:()=>{
 if(deleted&&mode==='clear-clone')cloneFirst();
 if(deleted&&mode==='editor-value')target.value='Changed';
 if(deleted&&mode==='editor-aba'){target.setAttribute('title','Changed');target.removeAttribute('title');}
 if(deleted&&mode==='method-replaced')machine.buildtable=()=>{throw Error('Must not invoke replacement');};
 },buildtable:()=>{render();if(deleted&&mode==='throw-build')throw Error('Synthetic build exit');
 if(deleted&&mode==='dismantle')retiredRow.replaceChildren();
 if(deleted&&mode==='microtask')queueMicrotask(()=>{const cell=document.querySelector('#returnfields_row_1 td');const old=cell.textContent;cell.textContent='Changed';cell.textContent=old;});},
 deleteline:line=>{deletes++;if(mode==='page-event-only'){const marker=document.querySelector('[data-nsp-draft-lifetime]');marker.dispatchEvent(new CustomEvent('nsp-saved-search-draft-current',{cancelable:true,detail:JSON.stringify({phase:'after-remove',revision:expectedReceipt.revision,line:expectedReceipt.line,fieldId:expectedReceipt.fieldId})}));return;}deleted=true;lines.splice(line-1,1);
 if(mode!=='candidate-first')retiredRow=cloneFirst();
 if(mode==='held-return-drain-text-aba')document.querySelector('[data-nsp-draft-lifetime]').dispatchEvent(new Event('nsp-saved-search-draft-current',{cancelable:true}));
 if(mode==='double-clone')cloneFirst();
 if(mode==='semantic-aba'){const cell=document.querySelector('#returnfields_row_1 td');const old=cell.textContent;cell.textContent='Changed';cell.textContent=old;}
 if(mode==='wrong-key')document.getElementById('returnfields_row_1').setAttribute('data-line-id','00000000-0000-4000-8000-000000000099');
 if(mode==='wrong-order')parent.prepend(document.getElementById('returnfields_row_2'));
 if(mode==='target-clone'){const node=document.getElementById('returnfields_row_'+line);node.replaceWith(node.cloneNode(true));}
 const candidate=document.getElementById('returnfields_row_'+line);if(mode!=='candidate-delayed')candidate.remove();
 if(mode==='target-reinsert'){parent.append(candidate);candidate.remove();}
 if(mode==='throw-delete')throw Error('Synthetic delete exit');
 }};
 const dropdown={name:'rffield',inpt:target,hddn:hidden,valueArray:['SN','date'],getIndexForValue:value=>dropdown.valueArray.indexOf(value),addOption:(_label,value,index)=>dropdown.valueArray.splice(index,0,value),setAndClose:index=>{hidden.value=dropdown.valueArray[index];}};
 hidden.machine=machine;window.machines={returnfields:machine};window.dropdowns={rffield:dropdown};window.setRfType=()=>{};render();
 const matrix=()=>[...parent.rows].map(row=>[row.id,...[...row.cells].map(cell=>cell.textContent)]);const before=matrix();
 const isCurrent=()=>target.isConnected&&alive;
 try{
 const added=await runAuditedSavedSearchDraft({request:{action:'add',dropdownName:'rffield',inputId:target.id,fieldValues:['FIXTURE_SN_DATE'],joinId:'SN',fieldLabel:'Date'},target,isCurrent});
 if(added.outcome!=='applied'||!added.occurrence)throw Error('Addition rejected: '+JSON.stringify(added));
 expectedReceipt=added.occurrence.receipt;
 window.fixtureRetiredABA=()=>{if(!retiredRow||retiredRow.isConnected)throw Error('Expected detached intermediate R1');if(mode==='held-return-untouched')return;const text=retiredRow.cells[1].firstChild;const old=text.data;
 if(mode.includes('text')){text.data='Changed before accept';text.data=old;}
 else{retiredRow.setAttribute('title','Changed before accept');retiredRow.removeAttribute('title');}};
 const editorState=()=>controls.map(node=>[node.value,node.checked,node.disabled]);const sealedEditorState=JSON.stringify(editorState());
 if(mode==='method-accessor')Object.defineProperty(machine,'deleteline',{configurable:true,get(){methodGetterCalls++;throw Error('Must not invoke accessor');}});
 window.fixtureBeforeSet=()=>{if(window.fixtureWrites!==writeBase+4)return;
 if(mode==='audit-aba'||mode==='audit-old-aba'){const node=mode==='audit-old-aba'?retiredRow:document.getElementById('returnfields_row_1');const cell=node.cells[1];const old=cell.firstChild.data;cell.firstChild.data='Changed';cell.firstChild.data=old;}
 if(mode==='off')scope.dispose();if(mode==='close')alive=false;
 if(mode==='audit-reject')throw Error('Synthetic durable audit failure');
 };
 const request={action:'remove',dropdownName:'rffield',inputId:target.id,line:18,expectedOccurrence:added.occurrence.receipt};
 const pending=runAuditedSavedSearchDraft({request,target,isCurrent,occurrence:added.occurrence,onDiagnostic:value=>{
 if(mode==='final-callback'&&value.stage==='final'){const text=document.querySelector('#returnfields_row_1 td').firstChild;if(text){const old=text.data;text.data='Changed';text.data=old;}else{const cell=document.querySelector('#returnfields_row_1 td');cell.textContent='Changed';cell.textContent='';}}
 }});
 const second=mode==='double-click'?await runAuditedSavedSearchDraft({request,target,isCurrent,occurrence:added.occurrence}):undefined;
 const removed=await pending;
 return {added:added.outcome,removed,second,deletes,methodGetterCalls,controls:controls.length,editorStateSame:JSON.stringify(editorState())===sealedEditorState,restored:JSON.stringify(matrix())===JSON.stringify(before),editorSame:document.querySelector('[data-editor]')===editor&&controls.every((node,i)=>editor.querySelectorAll('input')[i]===node),raw:window.fixtureResults.at(-1),auditWrites:window.fixtureWrites-writeBase};
 }finally{window.fixtureBeforeSet=undefined;window.fixtureRetiredABA=undefined;await scope.dispose();delete window.machines;delete window.dropdowns;delete window.setRfType;}
};`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022', define: { __NSP_NETSUITE_BUILD_PROFILE__: '"production"' }, plugins: [{ name: 'fixture-io', setup(builder) {
      builder.onResolve({ filter: /^wxt\/browser$/ }, () => ({ path: 'browser', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const browser=globalThis.fixtureBrowser;', loader: 'js' }));
      builder.onResolve({ filter: /\?raw$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'raw' }));
      builder.onLoad({ filter: /.*/, namespace: 'raw' }, args => ({ contents: readFileSync(args.path, 'utf8'), loader: 'text' }));
    } }] });
  await page.evaluate(() => {
    window.fixtureState = {}; window.fixtureWrites = 0; window.fixtureResults = []; window.fixtureStop = Error('captured dispatcher');
    window.defineBackground = setup => setup;
    const event = { addListener() {} };
    window.fixtureBrowser = { runtime: { id: 'synthetic-related-removal', onInstalled: event,
      onMessage: { addListener(listener) { window.fixtureListener = listener; throw window.fixtureStop; } },
      sendMessage: message => new Promise(resolve => {
        let answered = false; const respond = value => { if (!answered) { answered = true; resolve(value); } };
        const result = window.fixtureListener(message, { id: 'synthetic-related-removal', frameId: 0, tab: { id: 41, url: location.href }, url: location.href }, respond);
        if (result !== true) { if (result instanceof Promise) result.then(respond); else respond(undefined); }
      }) }, tabs: { onUpdated: event, onRemoved: event, onActivated: event },
      scripting: { async executeScript(injection) { const result = await injection.func(...injection.args); window.fixtureResults.push(structuredClone(result));
        if (result?.data?.kind === 'savedSearchDraftApply' && result.data.action === 'remove') {
          const receipt = result.data.removalReceipt;
          if (window.fixtureMode.startsWith('held-return-')) {
            if (!receipt || receipt.segments[1].records.length !== 2 || receipt.segments[3].records.length !== 1) throw Error('Expected actual R0-R1-R2 receipt');
            // The REAL return is held. A task checkpoint delivers CONTENT's
            // callbacks and expires its transient subtree registrations.
            await new Promise(resolve => setTimeout(resolve, 0));
            window.fixtureRetiredABA();
            await new Promise(resolve => setTimeout(resolve, 0));
          }
          if (window.fixtureMode === 'lost-return') throw Error('Synthetic lost actual return');
          if (window.fixtureMode === 'missing-receipt') delete result.data.removalReceipt;
          if (window.fixtureMode === 'wrong-binding' && receipt) receipt.auditId += '-wrong';
          if (window.fixtureMode === 'wrong-version' && receipt) receipt.v = 2;
          if (window.fixtureMode === 'unknown-field' && receipt) receipt.extra = true;
          if (window.fixtureMode === 'transcript-omitted' && receipt) { receipt.segments[1].records.shift(); receipt.transcriptHash = window.codec.sha256Hex(JSON.stringify(receipt.segments)); }
          if (window.fixtureMode === 'transcript-reordered' && receipt) { receipt.segments[1].records.reverse(); receipt.transcriptHash = window.codec.sha256Hex(JSON.stringify(receipt.segments)); }
          if (window.fixtureMode === 'replay-receipt') result.data.removalReceipt = window.fixturePreviousReceipt;
          if (receipt) window.fixturePreviousReceipt = structuredClone(receipt);
        }
        return [{ frameId: 0, result }]; } },
      storage: { local: { async get(keys) { return Object.fromEntries((Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(window.fixtureState)).map(key => [key, structuredClone(window.fixtureState[key])])); },
        async set(values) { window.fixtureWrites++; window.fixtureBeforeSet?.(); Object.assign(window.fixtureState, structuredClone(values)); } } } };
    const actualFetch = window.fetch;
    window.fetch = (url, options) => {
      const parsed = new URL(url, location.href);
      if (parsed.origin !== location.origin || parsed.pathname !== '/app/common/search/search.nl') throw Error('Fixture network disabled');
      return Promise.resolve(new Response('<div class="ns-dropdown" data-name="rffield" data-options=\'[{"value":"FIXTURE_SN_DATE","text":"Date"}]\'></div>'));
    };
    window.fixtureOriginalFetch = actualFetch;
  });
  await page.addScriptTag({ content: integration.outputFiles[0].text });
  report.service = await page.evaluate(() => window.serviceFixture());
  assert.equal(report.service.removed.outcome, 'applied', JSON.stringify(report.service));
  assert.equal(report.service.deletes, 1); assert.equal(report.service.restored, true); assert.equal(report.service.editorSame, true);
  assert.equal(report.service.controls, 10); assert.equal(report.service.editorStateSame, true);
  assert.equal(report.service.raw.data.removalReceipt.v, 1);
  report.cases.push({ name: 'actual service / audit dispatcher / typed transport / packaged receiver', result: 'passed' });
  for (const mode of ['candidate-first', 'candidate-delayed', 'double-click', 'editor-value', 'editor-aba', 'double-clone', 'semantic-aba', 'wrong-key', 'wrong-order', 'target-clone', 'target-reinsert',
    'held-return-text-aba', 'held-return-attribute-aba', 'held-return-drain-text-aba', 'held-return-untouched', 'throw-delete', 'throw-build', 'clear-clone', 'sdk-getter', 'method-accessor', 'method-replaced', 'dismantle', 'microtask', 'audit-aba', 'audit-old-aba', 'final-callback', 'off', 'close', 'lost-return', 'missing-receipt', 'wrong-binding', 'wrong-version', 'unknown-field', 'transcript-omitted', 'transcript-reordered', 'page-event-only', 'replay-receipt', 'audit-reject'].filter(mode => !process.argv[2] || mode === process.argv[2])) {
    const result = await page.evaluate(mode => window.serviceFixture(mode), mode);
    assert.equal(result.deletes, mode === 'method-accessor' ? 0 : 1, mode);
    assert.equal(result.methodGetterCalls, 0, mode);
    if (['candidate-first', 'candidate-delayed', 'double-click', 'held-return-untouched'].includes(mode)) { assert.equal(result.removed.outcome, 'applied', mode); assert.equal(result.restored, true, mode); }
    else assert.notEqual(result.removed.outcome, 'applied', mode);
    if (mode === 'double-click') assert.equal(result.second.outcome, 'blocked');
    report.cases.push({ name: mode, result: 'passed', observed: { outcome: result.removed.outcome, deletes: result.deletes, auditWrites: result.auditWrites } });
  }
  report.result = 'passed';
} catch (error) { report.result = 'failed'; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally {
  try { if (browser) await browser.close(); }
  catch (error) { report.cleanupError = String(error); report.result = 'failed'; process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  writeFileSync(resolve(directory, 'evidence.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ directory, result: report.result, cases: report.cases, fingerprints: report.fingerprints, error: report.error }, null, 2));
}
