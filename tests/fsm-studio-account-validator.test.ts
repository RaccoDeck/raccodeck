import { describe, expect, it, vi } from 'vitest';
import { validateFsmDependencies } from '../src/modules/nextservice-config-json/studio-account-validator';
import type { FsmExtractedDependency } from '../src/modules/nextservice-config-json/studio-dependencies';

describe('FSM Account Dependencies Validator', () => {
  it('does not interpret unknown activity or empty deployment status as active',async()=>{
    for(const [category,columns,row] of [
      ['customrecord',['scriptid','name','isinactive'],{scriptid:'customrecord_a',name:'A',isinactive:null}],
      ['scriptdeployment',['scriptid','title','isdeployed','status'],{scriptid:'customdeploy_a',title:'A',isdeployed:'T',status:''}],
    ] as const){
      const report=await validateFsmDependencies([{identifier:row.scriptid,category,occurrences:[]}],{runQuery:async()=>({ok:true,data:{columns:[...columns],rows:[row]}})});
      expect(report.summary).toMatchObject({activeCount:0,unverifiableCount:1});
    }
  });
  it('bounds a hanging query and never starts a later chunk after context changes',async()=>{
    const deps:FsmExtractedDependency[]=Array.from({length:41},(_,i)=>({identifier:'custbody_'+i,category:'customfield',occurrences:[]}));
    let current=true;
    const query=vi.fn(async()=>{current=false;return {ok:true as const,data:{columns:['scriptid','name','fieldtype'],rows:[]}};});
    const stale=await validateFsmDependencies(deps,{runQuery:query,isCurrent:()=>current});
    expect(query).toHaveBeenCalledTimes(1);expect(stale.summary.unverifiableCount).toBe(41);
    const timed=await validateFsmDependencies(deps.slice(0,1),{runQuery:()=>new Promise(()=>{}),timeoutMs:5});
    expect(timed.items[0].details).toContain('timed out');expect(timed.summary.activeCount).toBe(0);
  });
  it('rejects saturated or malformed coverage while a genuine zero-reference report is clean',async()=>{
    const dep:FsmExtractedDependency={identifier:'custbody_a',category:'customfield',occurrences:[]};
    for(const rows of [Array.from({length:100},(_,i)=>({scriptid:'custbody_'+i,name:'N',fieldtype:'TEXT'})),[{scriptid:'custbody_a'}]]){
      const report=await validateFsmDependencies([dep],{runQuery:async()=>({ok:true,data:{columns:['scriptid','name','fieldtype'],rows}})});
      expect(report.summary).toMatchObject({unverifiableCount:1,activeCount:0,missingCount:0});
    }
    expect((await validateFsmDependencies([],{runQuery:vi.fn()})).summary).toMatchObject({total:0,unverifiableCount:0,hasErrors:false});
  });
  it('keeps syntax-only file/form/search references unverifiable',async()=>{
    const deps:FsmExtractedDependency[]=['file','customform','savedsearch'].map(category=>({identifier:'123',category:category as FsmExtractedDependency['category'],occurrences:[]}));
    const query=vi.fn();const report=await validateFsmDependencies(deps,{runQuery:query});
    expect(report.summary).toMatchObject({activeCount:0,unverifiableCount:3});expect(query).not.toHaveBeenCalled();
  });
  it('correctly classifies active, inactive and missing custom fields and records', async () => {
    const mockQuery = vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM customfield')) {
        return {
          ok: true,
          data: {
            columns: ['scriptid','name','fieldtype'],
            rows: [
              { scriptid: 'custbody_active_field', name: 'Active Field', fieldtype: 'TEXT' },
            ],
          },
        };
      }
      if (sql.includes('FROM customrecordtype')) {
        return {
          ok: true,
          data: {
            columns: ['scriptid','name','isinactive'],
            rows: [
              { scriptid: 'customrecord_asset', name: 'Asset Record', isinactive: 'F' },
              { scriptid: 'customrecord_inactive_asset', name: 'Old Inactive Asset', isinactive: 'T' },
            ],
          },
        };
      }
      return { ok: true, data: { rows: [] } };
    });

    const deps: FsmExtractedDependency[] = [
      { identifier: 'custbody_active_field', category: 'customfield', occurrences: [{ path: ['f1'] }] },
      { identifier: 'custbody_missing_field', category: 'customfield', occurrences: [{ path: ['f2'] }] },
      { identifier: 'customrecord_asset', category: 'customrecord', occurrences: [{ path: ['r1'] }] },
      { identifier: 'customrecord_inactive_asset', category: 'customrecord', occurrences: [{ path: ['r2'] }] },
      { identifier: 'customrecord_missing', category: 'customrecord', occurrences: [{ path: ['r3'] }] },
    ];

    const report = await validateFsmDependencies(deps, { runQuery: mockQuery });

    expect(report.summary.total).toBe(5);
    expect(report.summary.activeCount).toBe(2);
    expect(report.summary.inactiveCount).toBe(1);
    expect(report.summary.missingCount).toBe(2);
    expect(report.summary.hasWarnings).toBe(true);
    expect(report.summary.hasErrors).toBe(true);

    const activeField = report.items.find(i => i.identifier === 'custbody_active_field');
    expect(activeField?.status).toBe('active');
    expect(activeField?.details).toContain('TEXT');

    const inactiveRecord = report.items.find(i => i.identifier === 'customrecord_inactive_asset');
    expect(inactiveRecord?.status).toBe('inactive');
    expect(inactiveRecord?.details).toContain('INACTIVE');

    const missingRecord = report.items.find(i => i.identifier === 'customrecord_missing');
    expect(missingRecord?.status).toBe('missing');
  });

  it('detects unreleased or non-deployed script deployments', async () => {
    const mockQuery = vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM scriptdeployment')) {
        return {
          ok: true,
          data: {
            columns: ['scriptid','title','isdeployed','status'],
            rows: [
              { scriptid: 'customdeploy_test_mode', title: 'Testing Deploy', isdeployed: 'T', status: 'TESTING' },
              { scriptid: 'customdeploy_not_deployed', title: 'Off Deploy', isdeployed: 'F', status: 'RELEASED' },
            ],
          },
        };
      }
      return { ok: true, data: { rows: [] } };
    });

    const deps: FsmExtractedDependency[] = [
      { identifier: 'customdeploy_test_mode', category: 'scriptdeployment', occurrences: [{ path: ['d1'] }] },
      { identifier: 'customdeploy_not_deployed', category: 'scriptdeployment', occurrences: [{ path: ['d2'] }] },
    ];

    const report = await validateFsmDependencies(deps, { runQuery: mockQuery });

    const testing = report.items.find(i => i.identifier === 'customdeploy_test_mode');
    expect(testing?.status).toBe('undeployed');

    const off = report.items.find(i => i.identifier === 'customdeploy_not_deployed');
    expect(off?.status).toBe('inactive');
  });

  it('handles query failures gracefully without throwing', async () => {
    const mockQuery = vi.fn().mockRejectedValue(new Error('Permission denied'));
    const deps: FsmExtractedDependency[] = [
      { identifier: 'custbody_some_field', category: 'customfield', occurrences: [{ path: ['p'] }] },
    ];

    const report = await validateFsmDependencies(deps, { runQuery: mockQuery });
    expect(report.summary.unverifiableCount).toBe(1);
    expect(report.items[0].status).toBe('unverifiable');
    expect(report.items[0].details).toContain('Permission denied');
  });

  it('falls back safely to unverifiable when offline or runQuery is omitted', async () => {
    const deps: FsmExtractedDependency[] = [
      { identifier: 'custbody_offline_field', category: 'customfield', occurrences: [{ path: ['p'] }] },
    ];
    const report = await validateFsmDependencies(deps);
    expect(report.summary.unverifiableCount).toBe(1);
    expect(report.summary.hasErrors).toBe(false);
    expect(report.items[0].status).toBe('unverifiable');
  });
});
