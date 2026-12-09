// Real XML parsers and fetch streams, using synthetic local records only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from '@playwright/test';
import {Builder} from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import {sourceFingerprint} from './qualification-fingerprint.mjs';
const browserName=process.argv[2];
if(!['chrome','firefox'].includes(browserName))throw Error('Usage: node tools/browser-fsm-exact-source.mjs chrome|firefox');
const reader=readFileSync('src/core/page-bridge/fsm-exact-source.js','utf8');
const encode=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const wrap=body=>`<?xml version="1.0"?><nsResponse><record id="12" recordType="customrecord_nx_configuration"><name>Fixture</name><isinactive>F</isinactive><custrecord_nx_json>${body}</custrecord_nx_json></record></nsResponse>`;
let xml='';
const server=createServer((request,response)=>{
 const url=new URL(request.url,'http://localhost');
 if(url.pathname==='/app/common/custom/custrecordentry.nl'&&url.searchParams.get('id')==='12'&&url.searchParams.get('rectype')==='842'&&url.searchParams.get('xml')==='T') {response.writeHead(200,{'Content-Type':'text/xml;charset=utf-8'});response.end(xml);return;}
 if(url.pathname==='/'){response.writeHead(200,{'Content-Type':'text/html'});response.end('<!doctype html><title>FSM exact source qualification</title><p>Synthetic read-only fixture</p>');return;}
 response.writeHead(404);response.end();
});
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
const origin=`http://127.0.0.1:${server.address().port}`;
let close,invoke,version;
const report={browser:browserName,sourceFingerprint:sourceFingerprint(process.cwd()),checks:[],limitations:['Synthetic record XML only. No authenticated mutation.']};
try{
 if(browserName==='chrome'){
  const browser=await chromium.launch({channel:'chrome',headless:true});close=()=>browser.close();version=browser.version();const page=await browser.newPage();await page.goto(origin);
  invoke=()=>page.evaluate(async reader=>{const read=(0,eval)(reader);try{return {ok:true,value:await read('12',{resolveRecord:()=>'/app/common/custom/custrecordentry.nl?rectype=842&id=12'},()=>{},Date.now()+5000),images:document.images.length};}catch(e){return{ok:false,error:e.message};}},reader);
 }else{
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();close=()=>driver.quit();version=String((await driver.getCapabilities()).get('browserVersion'));await driver.get(origin);
  invoke=()=>driver.executeAsyncScript(`const done=arguments[arguments.length-1];const read=${reader};read('12',{resolveRecord:()=>'/app/common/custom/custrecordentry.nl?rectype=842&id=12'},()=>{},Date.now()+5000).then(value=>done({ok:true,value,images:document.images.length}),error=>done({ok:false,error:error.message}));`);
 }
 const cases=[
  ['literal HTML and entities','{\r\n "formula":"<br>","entity":"&lt;br&gt;","x":"</script><img src=x onerror=alert(1)>","n":9007199254740993\r\n}'],
  ['mixed line endings','{\r "one":1,\r\n "two":2,\n "three":3\r}'],
  ['unicode','{"label":"Équipe — 🔧"}'],
 ];
 for(const [name,source] of cases){xml=wrap(encode(source));const result=await invoke();assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.value.source,source);assert.equal(result.images,0);report.checks.push({name,result:'passed'});}
 const cdata='{\r\n "literal":"</custrecord_nx_json><br>&amp;"\r}';xml=wrap('<![CDATA['+cdata+']]>');assert.equal((await invoke()).value.source,cdata);report.checks.push({name:'CDATA preserves text and CRLF',result:'passed'});
 xml=wrap('&#123;&#13;&#10;"x":"&amp;lt;br&amp;gt;"&#125;');assert.equal((await invoke()).value.source,'{\r\n"x":"&lt;br&gt;"}');report.checks.push({name:'numeric entities decode once',result:'passed'});
 xml=wrap('{}').replace('<custrecord_nx_json>','<!-- <custrecord_nx_json>fake</custrecord_nx_json> --><custrecord_nx_json>');assert.equal((await invoke()).value.source,'{}');report.checks.push({name:'comment spoof is inert',result:'passed'});
 xml=wrap('<img src="x"/>');assert.equal((await invoke()).ok,false);report.checks.push({name:'nested source markup rejected',result:'passed'});
 console.log(`${browserName} ${version}: ${report.checks.length} exact-source checks passed.`);
}finally{
 await close?.();await new Promise(done=>server.close(done));
 const output=resolve('.local/qualification/fsm-exact-source');mkdirSync(output,{recursive:true});writeFileSync(resolve(output,browserName+'.json'),JSON.stringify({...report,browserVersion:version},null,2)+'\n');
}
