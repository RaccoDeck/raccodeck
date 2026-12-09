// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  auditScriptIds,
  renderScriptIdAuditorPanel,
  SCRIPT_ID_NODE_LIMIT,
  SCRIPT_ID_OCCURRENCE_LIMIT,
  serializeScriptIdAuditToMarkdown,
  serializeScriptIdAuditToCsv,
} from '../src/modules/script-id-auditor/module.entry';
import { scriptIdAuditorManifest } from '../src/modules/script-id-auditor/module.manifest';

describe('script id auditor', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('collects visible customization IDs from fields, links, and text', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Sales Region" data-field-name="custbody_sales_region">
        <span class="uir-label-span">Sales Region</span>
        <input id="custbody_sales_region" name="custbody_sales_region" value="North" />
      </div>
      <table>
        <tr>
          <td>Script ID</td>
          <td>customscript_so_ue</td>
        </tr>
        <tr>
          <td>Deployment ID</td>
          <td>customdeploy_so_ue_main</td>
        </tr>
      </table>
      <a href="/app/common/custom/custrecordentry.nl?rectype=customrecord_partner_profile">Partner Profile</a>
    `;

    const report = auditScriptIds(document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312');

    expect(report.totalIds).toBe(4);
    expect([...new Set(report.occurrences.map((occurrence) => occurrence.id))]).toEqual([
      'custbody_sales_region',
      'customdeploy_so_ue_main',
      'customrecord_partner_profile',
      'customscript_so_ue',
    ]);
    expect(report.groups.map((group) => [group.prefix, group.count])).toEqual([
      ['custbody', 1],
      ['customdeploy', 1],
      ['customrecord', 1],
      ['customscript', 1],
    ]);
    expect(report.duplicateIds).toContain('custbody_sales_region');
  });

  it('extracts script IDs from NetSuite URL parameters', () => {
    document.body.innerHTML = `
      <a href="/app/site/hosting/scriptlet.nl?script=customscript_quote_suitelet&deploy=customdeploy_quote_suitelet">
        Suitelet URL
      </a>
      <a href="https://outside.example/app/site/hosting/scriptlet.nl?script=customscript_outside&deploy=customdeploy_outside">
        Outside URL
      </a>
    `;

    const report = auditScriptIds(document, 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12');

    expect(report.occurrences.map((occurrence) => [occurrence.id, occurrence.source])).toContainEqual([
      'customscript_quote_suitelet',
      'url-parameter',
    ]);
    expect(report.occurrences.map((occurrence) => [occurrence.id, occurrence.source])).toContainEqual([
      'customdeploy_quote_suitelet',
      'url-parameter',
    ]);
    expect(JSON.stringify(report)).not.toContain('customscript_outside');
  });

  it('recognizes NetSuite script IDs that omit an underscore after customscript/customdeploy', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Script ID">
        <span id="scriptid_fs">customscriptrecord_eradicator</span>
      </div>
      <a href="/app/site/hosting/scriptlet.nl?script=customscriptrecord_eradicator&deploy=customdeployrecord_eradicator">
        Suitelet URL
      </a>
    `;

    const report = auditScriptIds(document, 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1439');

    expect(report.groups.map((group) => [group.prefix, group.count])).toContainEqual(['customscript', 1]);
    expect(report.groups.map((group) => [group.prefix, group.count])).toContainEqual(['customdeploy', 1]);
    expect(report.occurrences.map((occurrence) => occurrence.id)).toContain('customscriptrecord_eradicator');
  });

  it('reports duplicate references without mutating the page', () => {
    document.body.innerHTML = `
      <span title="custrecord_status_flag">Status</span>
      <div>custrecord_status_flag</div>
    `;

    const report = auditScriptIds(document);

    expect(report.totalIds).toBe(1);
    expect(report.duplicateIds).toEqual(['custrecord_status_flag']);
    expect(document.body.textContent).toContain('custrecord_status_flag');
  });

  it('ignores hidden and sensitive evidence and sanitizes current/same-origin URLs', () => {
    document.body.innerHTML = `
      <style>.fixture-hidden { display: none; }</style>
      <div hidden><span>customscript_hidden</span></div>
      <div class="fixture-hidden"><span>customscript_css_hidden</span></div>
      <div class="uir-field-wrapper" data-nsps-label="API Token">
        <span id="apitoken_fs_lbl">API Token</span><span>customscript_sensitive</span>
      </div>
      <input type="password" value="customdeploy_password">
      <div data-nsp-workbench-host><span>customscript_powertoys_ui</span></div>
      <a href="/app/common/scripting/script.nl?script=customscript_linked&_csrf=secret#private">Linked script</a>
      <table><tr><td>Script ID</td><td>customscript_visible SecretCorp $1000</td></tr></table>
    `;
    const report = auditScriptIds(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?view=customscript_current&_csrf=secret#private',
    );
    const json = JSON.stringify(report);

    expect(report.url).toBe(
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?view=customscript_current',
    );
    expect(report.occurrences).toEqual(expect.arrayContaining([
      expect.objectContaining({
        context: 'Current page URL',
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?view=customscript_current',
        id: 'customscript_current',
        nodeIndex: -1,
        source: 'url-parameter',
      }),
      expect.objectContaining({
        context: 'Script ID',
        id: 'customscript_visible',
      }),
      expect.objectContaining({
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?script=customscript_linked',
        id: 'customscript_linked',
      }),
    ]));
    expect(json).not.toMatch(/customscript_(?:css_)?hidden|customscript_sensitive|customdeploy_password|customscript_powertoys_ui|SecretCorp|\$1000|csrf|private/i);
  });

  it('recognizes additional NetSuite customization prefixes', () => {
    document.body.innerHTML = `
      <span>custdataset_margin_analysis</span>
      <span>custworkbook_margin_dashboard</span>
      <span>custitemnumber_serial_grade</span>
      <span>custrole_regional_controller</span>
    `;
    const report = auditScriptIds(document, 'https://td3050000.app.netsuite.com/app/center/card.nl');
    expect(report.groups.map((group) => group.prefix).sort()).toEqual([
      'custdataset',
      'custitemnumber',
      'custrole',
      'custworkbook',
    ]);
  });

  it('counts the same ID only once per DOM node even when multiple sources expose it', () => {
    document.body.innerHTML = `
      <a
        data-field-name="customscript_same_node"
        href="/app/common/scripting/script.nl?script=customscript_same_node"
      >customscript_same_node</a>
    `;
    const report = auditScriptIds(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1',
    );

    expect(report.totalMatchedOccurrenceCount).toBe(1);
    expect(report.capturedOccurrenceCount).toBe(1);
    expect(report.occurrences[0]).toMatchObject({
      id: 'customscript_same_node',
      source: 'field-wrapper',
    });
  });

  it('bounds occurrence capture and reports truncation', () => {
    const evidence = document.createElement('span');
    evidence.textContent = 'custbody_bounded';
    const root = {
      querySelectorAll: () => Array.from({ length: SCRIPT_ID_OCCURRENCE_LIMIT + 1 }, () => evidence),
    } as unknown as ParentNode;
    const report = auditScriptIds(root, 'https://td3050000.app.netsuite.com/app/center/card.nl');

    expect(report.occurrences).toHaveLength(SCRIPT_ID_OCCURRENCE_LIMIT);
    expect(report.totalMatchedOccurrenceCount).toBe(SCRIPT_ID_OCCURRENCE_LIMIT + 1);
    expect(report.occurrenceLimit).toBe(SCRIPT_ID_OCCURRENCE_LIMIT);
    expect(report.nodeLimit).toBe(SCRIPT_ID_NODE_LIMIT);
    expect(report.truncated).toBe(true);
  });

  it('bounds the number of inspected DOM nodes', () => {
    const blank = document.createElement('span');
    const root = {
      querySelectorAll: () => Array.from({ length: SCRIPT_ID_NODE_LIMIT + 1 }, () => blank),
    } as unknown as ParentNode;
    const report = auditScriptIds(root, 'https://td3050000.app.netsuite.com/app/center/card.nl');

    expect(report.scannedNodeCount).toBe(SCRIPT_ID_NODE_LIMIT);
    expect(report.occurrences).toHaveLength(0);
    expect(report.truncated).toBe(true);
  });

  it('renders panel controls and Markdown export', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer Flag" data-field-name="custentity_customer_flag">
        <span>custentity_customer_flag</span>
      </div>
    `;
    const container = document.createElement('section');

    renderScriptIdAuditorPanel(container);
    const markdown = serializeScriptIdAuditToMarkdown(auditScriptIds(document, 'https://example.app.netsuite.com/app/test.nl'));
    const csv = serializeScriptIdAuditToCsv(auditScriptIds(document, 'https://example.app.netsuite.com/app/test.nl'));

    expect(container.textContent).toContain('unique script/customization ID');
    expect(container.textContent).toContain('custentity_customer_flag');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
      'Copy CSV',
    ]);
    expect(markdown).toContain('# Script ID audit');
    expect(markdown).toContain('| custentity | 1 | custentity_customer_flag |');
    expect(csv).toContain('id,prefix,source,attribute,context,url,nodeIndex');
    expect(csv).toContain('custentity_customer_flag,custentity');
  });

  it('stays default-off and export-scoped', () => {
    expect(scriptIdAuditorManifest.defaultEnabled).toBe(false);
    expect(scriptIdAuditorManifest.version).toBe('0.2.0');
    expect(scriptIdAuditorManifest.riskLevel).toBe('export');
    expect(scriptIdAuditorManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(scriptIdAuditorManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(scriptIdAuditorManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('scans cross-realm active content while rendering only in the panel owner document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <a href="https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12&script=customscript_embedded">Embedded script</a>
      <input type="text" value="custbody_embedded_flag">`;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderScriptIdAuditorPanel(container, {
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      uiAdapter: { contentDocument } as never,
    });

    expect(container.textContent).toContain('customscript_embedded');
    expect(container.textContent).toContain('custbody_embedded_flag');
    expect(panelDocument.querySelector('table')).toBeTruthy();
    expect(document.querySelector('table')).toBeNull();
  });
});
