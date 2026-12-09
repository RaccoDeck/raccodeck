import { describe, expect, it, vi } from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createContext,runInContext} from 'node:vm';
import ts from 'typescript';
import {Window as FixtureWindow} from 'happy-dom';
import {
  DEFAULT_FSM_NAMING_TEMPLATE,
  evaluatePublishValidation,
  formatFsmVersionName,
  inferFsmVersionFromRecord,
  loadFsmPublishPreferences,
  saveFsmPublishPreferences,
} from '../src/modules/nextservice-config-json/studio-publish-dialog';
import type { FsmDependencyValidationReport } from '../src/modules/nextservice-config-json/studio-account-validator';

// Evaluate the real helper and its real host-policy modules with the build
// constant selected explicitly. No helper/policy receiver is mocked here.
function helperForBuild(profile:'production'|'internal-staging',pageUrl:string){
  const win=new FixtureWindow({url:pageUrl});
  const context=createContext({window:win,__NSP_NETSUITE_BUILD_PROFILE__:profile,URL,Response,AbortController,TextDecoder,setTimeout,clearTimeout});
  const modules=new Map<string,{exports:unknown}>();
  function load(path:string):unknown{
    const filename=path.endsWith('.ts')?path:path+'.ts';const existing=modules.get(filename);if(existing)return existing.exports;
    const module={exports:{}};modules.set(filename,module);
    const source=ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const execute=runInContext('(function(require,module,exports){'+source+'\n})',context) as (require:(name:string)=>unknown,module:{exports:unknown},exports:unknown)=>void;
    execute(name=>{if(!name.startsWith('.'))throw Error('Unexpected dependency '+name);return load(resolve(dirname(filename),name));},module,module.exports);
    return module.exports;
  }
  return load(resolve(process.cwd(),'src/modules/nextservice-config-json/studio-publish-dialog.ts')) as typeof import('../src/modules/nextservice-config-json/studio-publish-dialog');
}

describe('FSM Publish & Naming Logic', () => {
  it.each(['production','internal-staging'] as const)('reads same-origin bundle HTML under the actual %s build policy',async(profile)=>{
    const domain=profile==='production'?'netsuite.com':'netsuite-staging.com',page='https://test123.app.'+domain+'/app/center/card.nl';
    const helper=helperForBuild(profile,page),request=vi.fn<typeof fetch>(async()=>new Response('<tr><td>NextService</td><td>2024.2</td></tr>',{headers:{'content-type':'text/html'}}));
    expect(await helper.fetchInstalledFsmBundleVersion(request,'/app/bundler/bundlelist.nl?type=I')).toBe('2024.2');expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[1]).toMatchObject({credentials:'include',redirect:'error'});
  });
  it.each(['production','internal-staging'] as const)('keeps the opposite page profile and wrong native query unavailable in %s',async(profile)=>{
    const wrongDomain=profile==='production'?'netsuite-staging.com':'netsuite.com',wrong=helperForBuild(profile,'https://test123.app.'+wrongDomain+'/app/center/card.nl');
    const request=vi.fn<typeof fetch>(async()=>new Response('<tr><td>NextService</td><td>2024.2</td></tr>',{headers:{'content-type':'text/html'}}));
    expect(await wrong.fetchInstalledFsmBundleVersion(request,'/app/bundler/bundlelist.nl?type=I')).toBeNull();expect(request).not.toHaveBeenCalled();
    const domain=profile==='production'?'netsuite.com':'netsuite-staging.com',right=helperForBuild(profile,'https://test123.app.'+domain+'/app/center/card.nl');
    for(const path of ['/app/bundler/bundlelist.nl?type=I&action=save','/app/bundler/bundlelist.nl?type=I#fragment','/app/site/hosting/scriptlet.nl?type=I'])expect(await right.fetchInstalledFsmBundleVersion(request,path)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it.each([
    'https://other.app.netsuite.com/app/bundler/bundlelist.nl?type=I',
    'https://user:pass@test123.app.netsuite.com/app/bundler/bundlelist.nl?type=I',
    'https://test123.app.netsuite.com:8443/app/bundler/bundlelist.nl?type=I',
    'https://foreign.example/app/bundler/bundlelist.nl?type=I',
  ])('rejects an unsafe bundle target before a credentials request: %s',async(target)=>{
    const helper=helperForBuild('production','https://test123.app.netsuite.com/app/center/card.nl'),request=vi.fn(async()=>new Response('<tr><td>NextService</td><td>2024.2</td></tr>',{headers:{'content-type':'text/html'}}));
    expect(await helper.fetchInstalledFsmBundleVersion(request,target)).toBeNull();expect(request).not.toHaveBeenCalled();
  });
  it('keeps ambiguous bundle rows unknown and bounds the actual Response body',async()=>{
    const {parseInstalledBundleVersionFromHtml}=await import('../src/modules/nextservice-config-json/studio-publish-dialog');
    const {fetchInstalledFsmBundleVersion}=helperForBuild('production','https://test123.app.netsuite.com/app/center/card.nl');
    const row='<tr><td>NextService</td><td>2024.2</td></tr>',url='https://test123.app.netsuite.com/app/bundler/bundlelist.nl?type=I';
    expect(parseInstalledBundleVersionFromHtml(row+row)).toBeNull();expect(parseInstalledBundleVersionFromHtml('NextService version 2024.2')).toBeNull();
    const request=async()=>new Response(row,{headers:{'content-type':'text/html'}});
    expect(await fetchInstalledFsmBundleVersion(request,'https://foreign.example/app/bundler/bundlelist.nl?type=I')).toBeNull();
    expect(await fetchInstalledFsmBundleVersion(async()=>new Response(row,{headers:{'content-type':'application/json'}}),url)).toBeNull();
    expect(await fetchInstalledFsmBundleVersion(async()=>new Response('x'.repeat(2_000_001),{headers:{'content-type':'text/html'}}),url)).toBeNull();
    let cancelled=false;const stream=new ReadableStream<Uint8Array>({cancel(){cancelled=true;}});
    expect(await fetchInstalledFsmBundleVersion(async()=>new Response(stream,{headers:{'content-type':'text/html'}}),url,{timeoutMs:5})).toBeNull();
    expect(cancelled).toBe(true);
  });
  it('blocks strict validation when no report exists or references are unverifiable', () => {
    expect(evaluatePublishValidation(null,true).canPublish).toBe(false);
    const report:FsmDependencyValidationReport={items:[],summary:{total:1,activeCount:0,inactiveCount:0,missingCount:0,undeployedCount:0,unverifiableCount:1,hasWarnings:false,hasErrors:false}};
    expect(evaluatePublishValidation(report,true)).toMatchObject({canPublish:false,isBlockedByStrictValidation:true,warningCount:1});
    expect(evaluatePublishValidation({...report,summary:{...report.summary,total:0,unverifiableCount:0}},true).canPublish).toBe(true);
  });
  it('formats record names using standard template', () => {
    const formatted = formatFsmVersionName(DEFAULT_FSM_NAMING_TEMPLATE, {
      fsmVersion: '2024.2',
      date: '2026-09-29',
      initials: 'fl',
      note: 'Mobile warranty claim action',
    });

    expect(formatted).toBe('2024.2 - 2026-09-29 - FL - Mobile warranty claim action');
  });

  it('supports custom templates with custom delimiters and placeholders', () => {
    const template = '[{fsmVersion}] {date}_{initials} :: {note}';
    const formatted = formatFsmVersionName(template, {
      fsmVersion: 'v3.1',
      date: '2026-09-29',
      initials: 'jd',
      note: 'Update technician routing',
    });

    expect(formatted).toBe('[v3.1] 2026-09-29_JD :: Update technician routing');
  });

  it('truncates to NetSuite 300 character limit without control characters', () => {
    const longNote = 'A'.repeat(400);
    const formatted = formatFsmVersionName(DEFAULT_FSM_NAMING_TEMPLATE, {
      fsmVersion: '1.0',
      date: '2026-09-29',
      initials: 'FL',
      note: `Line 1\x00\x1f${longNote}`,
    });

    expect(formatted.length).toBeLessThanOrEqual(300);
    expect(formatted).not.toContain('\x00');
    expect(formatted).not.toContain('\x1f');
  });

  it('infers version and base name from existing record title', () => {
    const res1 = inferFsmVersionFromRecord('2024.2 - 2026-09-29 - FL - Notes');
    expect(res1.fsmVersion).toBe('2024.2');

    const res2 = inferFsmVersionFromRecord('v3.0.1 · Baseline Mobile');
    expect(res2.fsmVersion).toBe('v3.0.1');

    const res3 = inferFsmVersionFromRecord('Standard Configuration');
    expect(res3.fsmVersion).toBeUndefined();
    expect(res3.baseName).toBe('Standard Configuration');
  });

  it('evaluates pre-flight validation status for both non-strict and strict modes', () => {
    const dirtyReport: FsmDependencyValidationReport = {
      items: [],
      summary: {
        total: 5,
        activeCount: 3,
        inactiveCount: 1,
        missingCount: 1,
        undeployedCount: 0,
        unverifiableCount: 0,
        hasWarnings: true,
        hasErrors: true,
      },
    };

    // Non-strict mode: can publish with warnings
    const nonStrict = evaluatePublishValidation(dirtyReport, false);
    expect(nonStrict.canPublish).toBe(true);
    expect(nonStrict.isBlockedByStrictValidation).toBe(false);
    expect(nonStrict.warningCount).toBe(1);
    expect(nonStrict.errorCount).toBe(1);
    expect(nonStrict.warningMessage).toContain('1 inactive reference(s)');
    expect(nonStrict.warningMessage).toContain('1 missing object(s)');

    // Strict mode: blocked until resolved
    const strict = evaluatePublishValidation(dirtyReport, true);
    expect(strict.canPublish).toBe(false);
    expect(strict.isBlockedByStrictValidation).toBe(true);

    // Clean report
    const cleanReport: FsmDependencyValidationReport = {
      items: [],
      summary: {
        total: 3,
        activeCount: 3,
        inactiveCount: 0,
        missingCount: 0,
        undeployedCount: 0,
        unverifiableCount: 0,
        hasWarnings: false,
        hasErrors: false,
      },
    };
    const clean = evaluatePublishValidation(cleanReport, true);
    expect(clean.canPublish).toBe(true);
    expect(clean.isBlockedByStrictValidation).toBe(false);
  });

  it('loads and saves preferences in mock storage', () => {
    const memory = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => memory.set(k, v),
      removeItem: (k: string) => memory.delete(k),
      clear: () => memory.clear(),
      key: () => null,
      length: 0,
    };

    const initial = loadFsmPublishPreferences(mockStorage);
    expect(initial.initials).toBe('');
    expect(initial.namingTemplate).toBe(DEFAULT_FSM_NAMING_TEMPLATE);

    saveFsmPublishPreferences({
      initials: 'FL',
      lastFsmVersion: '2024.2',
      namingTemplate: '{fsmVersion} - {note}',
      strictValidation: true,
    }, mockStorage);

    const reloaded = loadFsmPublishPreferences(mockStorage);
    expect(reloaded.initials).toBe('FL');
    expect(reloaded.lastFsmVersion).toBe('2024.2');
    expect(reloaded.namingTemplate).toBe('{fsmVersion} - {note}');
    expect(reloaded.strictValidation).toBe(true);
  });

  it('sanitizes configuration name for file downloads across OS filesystems', async () => {
    const { sanitizeConfigurationFileName } = await import('../src/modules/nextservice-config-json/studio-publish-dialog');

    // Standard name with invalid filesystem characters (/ \ : * ? " < > |)
    const dirtyName = 'FSM 2024.2 / 2026-09-29 : FL * <Claim "Draft"> | final?';
    const sanitized = sanitizeConfigurationFileName(dirtyName);
    expect(sanitized).toBe('FSM 2024.2 _ 2026-09-29 _ FL _ _Claim _Draft__ _ final_.json');
    expect(sanitized).not.toMatch(/[/\\:*?"<>|]/);

    // Original flag
    const original = sanitizeConfigurationFileName('Custom Config', true);
    expect(original).toBe('Custom Config — original.json');

    // Fallback when name is empty or undefined
    expect(sanitizeConfigurationFileName(undefined)).toBe('fsm-configuration.json');
    expect(sanitizeConfigurationFileName(undefined, true)).toBe('fsm-configuration-original.json');
    expect(sanitizeConfigurationFileName('', false, 'draft-backup')).toBe('draft-backup.json');
  });

  it('parses installed FSM bundle version from NetSuite bundle list HTML', async () => {
    const { parseInstalledBundleVersionFromHtml } = await import('../src/modules/nextservice-config-json/studio-publish-dialog');
    const {fetchInstalledFsmBundleVersion}=helperForBuild('production','https://test123.app.netsuite.com/app/center/card.nl');

    const sampleHtml = `
      <table class="listtable">
        <tr class="uir-list-row-tr">
          <td>351234</td>
          <td>Field Service Management</td>
          <td>2024.2.0</td>
          <td>Installed</td>
        </tr>
      </table>
    `;

    const version = parseInstalledBundleVersionFromHtml(sampleHtml);
    expect(version).toBe('2024.2.0');

    // NextService alternative naming
    const nextServiceHtml = `
      <tr>
        <td>NextService Mobile App</td>
        <td>v3.1.5</td>
      </tr>
    `;
    expect(parseInstalledBundleVersionFromHtml(nextServiceHtml)).toBe('3.1.5');

    // Unrelated bundle list
    const unrelatedHtml = `<tr><td>Other Bundle</td><td>1.0.0</td></tr>`;
    expect(parseInstalledBundleVersionFromHtml(unrelatedHtml)).toBeNull();

    // fetch runner test
    const mockFetch = async () => new Response(sampleHtml,{headers:{'content-type':'text/html'}});

    const fetched = await fetchInstalledFsmBundleVersion(mockFetch,'https://test123.app.netsuite.com/app/bundler/bundlelist.nl?type=I');
    expect(fetched).toBe('2024.2.0');

    // fetch failure test
    const failingFetch = async () => new Response('',{status:403});
    const failed = await fetchInstalledFsmBundleVersion(failingFetch,'https://test123.app.netsuite.com/app/bundler/bundlelist.nl?type=I');
    expect(failed).toBeNull();
  });
});
