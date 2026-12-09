// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import definition from '../src/modules/customization-quick-finder/module.definition';
import {
  buildCustomizationQuery,
  escapeSqlString,
  executeCustomizationSearch,
  exportCustomizationsToCsv,
  getCustomFieldUrl,
  mapRowToCustomizationItem,
  renderCustomizationFinderPanel,
  type CustomizationItem,
} from '../src/modules/customization-quick-finder/module.entry';
import type { FeatureContext, FeaturePanelHelpers } from '../src/core/feature-contract';

describe('customization-quick-finder', () => {
  it('has valid manifest configuration', () => {
    const { manifest } = definition;
    expect(manifest.id).toBe('customization-quick-finder');
    expect(manifest.surface).toBe('launcher');
    expect(manifest.type).toBe('manual');
    expect(manifest.riskLevel).toBe('read');
    expect(manifest.iconKey).toBe('search');
    expect(manifest.requiredFeatureIds).toContain('command-palette');
  });

  describe('query construction', () => {
    it('builds queries without filters', () => {
      const sql = buildCustomizationQuery('script');
      expect(sql).toContain('SELECT id, name, scriptid, scripttype FROM script');
      expect(sql).not.toContain('WHERE');
      expect(sql).toContain('FETCH FIRST 50 ROWS ONLY');
    });

    it('builds queries with search filters and escapes SQL literals', () => {
      const sql = buildCustomizationQuery('script', "test'value");
      expect(sql).toContain("LIKE '%test''value%'");
      expect(sql).toContain('LOWER(name)');
      expect(sql).toContain('LOWER(scriptid)');
    });

    it('builds script deployment query targeting title and scriptid', () => {
      const sql = buildCustomizationQuery('scriptdeployment', 'invoice');
      expect(sql).toContain('SELECT id, title, scriptid, status FROM scriptdeployment');
      expect(sql).toContain("LOWER(title) LIKE '%invoice%'");
      expect(sql).toContain("LOWER(scriptid) LIKE '%invoice%'");
    });

    it('builds file cabinet query targeting name', () => {
      const sql = buildCustomizationQuery('file', 'bundle.js');
      expect(sql).toContain('SELECT id, name, filetype FROM file');
      expect(sql).toContain("LOWER(name) LIKE '%bundle.js%'");
      expect(sql).not.toContain('scriptid');
    });
  });

  describe('URL resolution and mapping', () => {
    it('resolves field URLs based on field type and scriptid prefix', () => {
      expect(getCustomFieldUrl('BODY', 'custbody_my_field', 101)).toBe('/app/common/custom/bodycustfield.nl?id=101');
      expect(getCustomFieldUrl('COLUMN', 'custcol_item_desc', 102)).toBe('/app/common/custom/columncustfield.nl?id=102');
      expect(getCustomFieldUrl('ENTITY', 'custentity_tax_id', 103)).toBe('/app/common/custom/entitycustfield.nl?id=103');
      expect(getCustomFieldUrl('ITEM', 'custitem_code', 104)).toBe('/app/common/custom/itemcustfield.nl?id=104');
      expect(getCustomFieldUrl('ITEMNUMBER', 'custitemnumber_sn', 105)).toBe('/app/common/custom/itemnumbercustfield.nl?id=105');
      expect(getCustomFieldUrl('EVENT', 'custevent_reminder', 106)).toBe('/app/common/custom/crmcustfield.nl?id=106');
      expect(getCustomFieldUrl('OTHER', 'custrecord_custom', 107)).toBe('/app/common/custom/othercustfield.nl?id=107');
    });

    it('maps database rows to normalized customization items', () => {
      const scriptItem = mapRowToCustomizationItem('script', {
        id: '12',
        name: 'Order Sync Script',
        scriptid: 'customscript_order_sync',
        scripttype: 'SCHEDULED',
      });
      expect(scriptItem.id).toBe('12');
      expect(scriptItem.name).toBe('Order Sync Script');
      expect(scriptItem.scriptId).toBe('customscript_order_sync');
      expect(scriptItem.kindDetail).toBe('SCHEDULED · customscript_order_sync');
      expect(scriptItem.url).toBe('/app/common/scripting/script.nl?id=12');

      const wfItem = mapRowToCustomizationItem('workflow', {
        internalid: '45',
        name: 'Lead Qualification',
        scriptid: 'customworkflow_lead_qual',
        releasestatus: 'RELEASED',
      });
      expect(wfItem.id).toBe('45');
      expect(wfItem.status).toBe('RELEASED');
      expect(wfItem.url).toContain('workflowdesktop.nl?id=45');
    });
  });

  describe('search execution and CSV export', () => {
    it('executes search across multiple tables with runner mock', async () => {
      const mockRunner = vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('FROM script ')) {
          return {
            ok: true,
            data: {
              columns: ['id', 'name', 'scriptid', 'scripttype'],
              rows: [{ id: '1', name: 'Script 1', scriptid: 'customscript_1', scripttype: 'RESTLET' }],
            },
          };
        }
        if (sql.includes('FROM workflow ')) {
          return {
            ok: true,
            data: {
              columns: ['internalid', 'name', 'scriptid', 'releasestatus'],
              rows: [{ internalid: '2', name: 'WF 1', scriptid: 'customworkflow_1', releasestatus: 'TESTING' }],
            },
          };
        }
        return { ok: true, data: { columns: [], rows: [] } };
      });

      const results = await executeCustomizationSearch('all', '1', mockRunner);
      expect(results.status).toBe('complete');
      expect(results.items.length).toBe(2);
      expect(results.items[0].scriptId).toBe('customscript_1');
      expect(results.items[1].scriptId).toBe('customworkflow_1');
    });

    it('recovers gracefully from individual table permission errors', async () => {
      const mockRunner = vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('FROM script ')) {
          return {
            ok: true,
            data: {
              columns: ['id', 'name', 'scriptid', 'scripttype'],
              rows: [{ id: '1', name: 'Script 1', scriptid: 'customscript_1', scripttype: 'RESTLET' }],
            },
          };
        }
        throw new Error('Permission Denied on workflow');
      });

      const results = await executeCustomizationSearch('all', '1', mockRunner);
      expect(results.status).toBe('partial');
      expect(results.issues).toHaveLength(8);
      expect(results.items.length).toBe(1);
      expect(results.items[0].name).toBe('Script 1');
    });

    it('exports customizations to valid CSV', () => {
      const items: CustomizationItem[] = [
        {
          id: '10',
          kind: 'script',
          kindDetail: 'RESTLET · customscript_api',
          name: 'API Handler, "v2"',
          scriptId: 'customscript_api',
          url: '/app/common/scripting/script.nl?id=10',
        },
      ];

      const csv = exportCustomizationsToCsv(items);
      expect(csv).toContain('Category,Name,Script ID,Internal ID,Details,URL');
      expect(csv).toContain('"API Handler, ""v2"""');
      expect(csv).toContain('customscript_api');
    });
  });

  describe('UI Panel Rendering', () => {
    it('renders search input, category tabs, and responds to tab clicks', async () => {
      const container = document.createElement('div');
      const helpers: FeaturePanelHelpers = {
        close: vi.fn(),
        openFeature: vi.fn(async () => undefined),
        setStatus: vi.fn(),
        setBusy: vi.fn(),
      };
      const context: FeatureContext = {
        url: 'https://123.app.netsuite.com/app/center/card.nl',
      };

      await renderCustomizationFinderPanel(container, context, helpers);

      const searchInput = container.querySelector('input[type="search"]') as HTMLInputElement;
      expect(searchInput).not.toBeNull();

      const tabs = container.querySelectorAll('[data-kind]');
      expect(tabs.length).toBe(10); // 'all' + 9 categories

      const scriptsTab = container.querySelector('[data-kind="script"]') as HTMLButtonElement;
      expect(scriptsTab).not.toBeNull();
      scriptsTab.click();

      // Ensure active styling applied
      expect(scriptsTab.getAttribute('aria-pressed')).toBe('true');
    });
  });
});
