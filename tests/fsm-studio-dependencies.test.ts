import { describe, expect, it } from 'vitest';
import { extractFsmDependencies } from '../src/modules/nextservice-config-json/studio-dependencies';

describe('FSM Document Dependency Scanner', () => {
  it('extracts custom fields from keys, string values, and template expressions', () => {
    const config = {
      'routes/mobile': {
        work: {
          element: {
            custbody_asset_serial: { label: 'Serial' },
            notes: { label: 'Notes', value: '${event.custbody_fsm_warranty_status}' },
          },
          filters: [
            ['custrecord_nx_asset_type', 'is', '1'],
            'and',
            ['custcol_line_status', 'anyof', '3'],
          ],
        },
      },
      sql: 'SELECT custentity_tax_id FROM customer',
    };

    const result = extractFsmDependencies(config);
    const fieldIds = result.dependencies.filter(d => d.category === 'customfield').map(d => d.identifier);

    expect(fieldIds).toContain('custbody_asset_serial');
    expect(fieldIds).toContain('custbody_fsm_warranty_status');
    expect(fieldIds).toContain('custrecord_nx_asset_type');
    expect(fieldIds).toContain('custcol_line_status');
    expect(fieldIds).toContain('custentity_tax_id');
  });

  it('extracts custom records, scripts, workflows, and file cabinet paths', () => {
    const config = {
      record: 'customrecord_nx_warranty_claim',
      action: {
        script: 'customscript_nx_fsm_mobile_api',
        deployment: 'customdeploy_nx_fsm_mobile_api',
        triggerWorkflow: 'customworkflow_fsm_auto_approval',
      },
      assets: {
        scriptFile: '/SuiteScripts/NextService/fsm-mobile-handler.js',
        bundleFile: 'suiteapp/com.nextservice/assets/icon.png',
      },
      search: 'customsearch_fsm_pending_cases',
      forms: {
        customform: 142,
      },
    };

    const result = extractFsmDependencies(config);
    const byCategory = result.dependencies.reduce((acc, d) => {
      acc[d.category] = (acc[d.category] || []).concat(d.identifier);
      return acc;
    }, {} as Record<string, string[]>);

    expect(byCategory.customrecord).toContain('customrecord_nx_warranty_claim');
    expect(byCategory.script).toContain('customscript_nx_fsm_mobile_api');
    expect(byCategory.scriptdeployment).toContain('customdeploy_nx_fsm_mobile_api');
    expect(byCategory.workflow).toContain('customworkflow_fsm_auto_approval');
    expect(byCategory.file).toContain('/suitescripts/nextservice/fsm-mobile-handler.js');
    expect(byCategory.file).toContain('suiteapp/com.nextservice/assets/icon.png');
    expect(byCategory.savedsearch).toContain('customsearch_fsm_pending_cases');
    expect(byCategory.customform).toContain('142');
  });

  it('tracks exact occurrence paths for visual navigation', () => {
    const config = {
      tab: {
        field: 'custbody_my_custom_field',
      },
    };
    const result = extractFsmDependencies(config);
    const item = result.dependencies.find(d => d.identifier === 'custbody_my_custom_field');

    expect(item).toBeDefined();
    expect(item?.occurrences[0].path).toEqual(['tab', 'field']);
  });

  it('handles null, undefined, primitives and circular-safe traversal without throwing', () => {
    expect(extractFsmDependencies(null).dependencies).toEqual([]);
    expect(extractFsmDependencies(undefined).dependencies).toEqual([]);
    expect(extractFsmDependencies('plain text without id').dependencies).toEqual([]);
    expect(extractFsmDependencies({ empty: {} }).dependencies).toEqual([]);
  });
});
