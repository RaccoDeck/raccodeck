// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { renderBundleSuiteAppInventoryPanel } from '../src/modules/bundle-suiteapp-inventory/module.entry';
import { renderConfigPageExporterPanel } from '../src/modules/config-page-exporter/module.entry';
import customizationDependencyEntry from '../src/modules/customization-dependency-map/module.entry';
import massUpdateDocumenterEntry from '../src/modules/mass-update-documenter/module.entry';
import fieldIdOverlayEntry, { renderFieldIdOverlayPanel } from '../src/modules/field-id-overlay/module.entry';
import { renderFieldOptionInspectorPanel } from '../src/modules/field-option-inspector/module.entry';
import { renderFieldSublistMetadataPanel } from '../src/modules/field-sublist-metadata/module.entry';
import { renderJsonFieldInspectorPanel } from '../src/modules/json-field-inspector/module.entry';
import { renderPageDiagnosticsPanel } from '../src/modules/page-diagnostics/module.entry';
import { renderPageLocalIndexPanel } from '../src/modules/page-local-index/module.entry';
import { renderPageSnapshotExporterPanel } from '../src/modules/page-snapshot-exporter/module.entry';
import recordInspectorEntry from '../src/modules/record-inspector/module.entry';
import relatedRecordsEntry from '../src/modules/related-records-tree-lite/module.entry';
import { renderRolePermissionExporterPanel } from '../src/modules/role-permission-exporter/module.entry';
import { renderSavedSearchExporterPanel } from '../src/modules/saved-search-exporter/module.entry';
import { renderScriptDeploymentSummaryPanel } from '../src/modules/script-deployment-summary/module.entry';
import { renderScriptDeploymentUrlHelperPanel } from '../src/modules/script-deployment-url-helper/module.entry';

const NEXT_URL = 'https://12345.app.netsuite.com/next/embedded-test';

function mountNextFixture(childUrl: string, childHtml: string, title: string) {
  document.documentElement.innerHTML = `
    <head><title>Next host marker</title></head>
    <body data-page-theme="next">
      <p>Host decoy marker</p>
      <iframe id="classicIframe"></iframe>
      <section id="panel"></section>
    </body>
  `;
  const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
  Object.defineProperty(frame, 'src', { configurable: true, value: childUrl });
  const childDocument = frame.contentDocument!;
  childDocument.title = title;
  childDocument.body.innerHTML = childHtml;
  const panel = document.getElementById('panel') as HTMLElement;
  return {
    childDocument,
    context: {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_URL,
    },
    panel,
  };
}

function expectPanelOwnedByHost(panel: HTMLElement): void {
  expect(Array.from(panel.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
  expect(panel.textContent).not.toContain('Host decoy marker');
}

describe('Next read-only export panel targets', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(NEXT_URL);
  });

  afterEach(() => {
    fieldIdOverlayEntry.onDisable?.({ url: NEXT_URL });
  });

  it('reads Config Page Exporter data from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/setup/companyinformation.nl',
      `<h1>Company Information</h1>
       <h2>General</h2>
       <div class="uir-field-wrapper">
         <span id="companyname_fs_lbl" class="uir-label">Company Name</span>
         <span class="uir-field"><input id="companyname" value="Embedded Company Marker"></span>
       </div>`,
      'Company Information - NetSuite',
    );

    renderConfigPageExporterPanel(panel, context);

    expect(panel.textContent).toContain('Embedded Company Marker');
    expectPanelOwnedByHost(panel);
  });

  it('reads Page Diagnostics from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<h1>Sales Order</h1>
       <div class="uir-field-wrapper">
         <span id="entity_fs_lbl" class="uir-label">Customer</span>
         <span class="uir-field"><input id="entity" value="Embedded Diagnostics Marker"></span>
       </div>`,
      'Sales Order - NetSuite',
    );

    renderPageDiagnosticsPanel(panel, context);

    expect(panel.textContent).toContain('Fields: entity');
    expect(panel.textContent).toContain('Page type');
    expectPanelOwnedByHost(panel);
  });

  it('reads Field ID Overlay rows from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<h1>Sales Order</h1>
       <div class="uir-field-wrapper">
         <span id="custbody_embedded_marker_fs_lbl" class="uir-label">Embedded Overlay Marker</span>
         <span class="uir-field"><input id="custbody_embedded_marker" value="Marker"></span>
       </div>`,
      'Sales Order - NetSuite',
    );

    renderFieldIdOverlayPanel(panel, '', context);

    const shadow = panel.querySelector<HTMLElement>('[data-nsp-shadow-surface="field-id-overlay"]')!.shadowRoot!;
    const panelRoot = shadow.querySelector<HTMLElement>('[data-testid="field-id-overlay-panel"]')!;
    expect(panelRoot.textContent).toContain('custbody_embedded_marker');
    expect(panelRoot.textContent).toContain('Embedded Overlay Marker');
    expect(panelRoot.textContent).not.toContain('Host decoy marker');
    expect(Array.from(shadow.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
    expect(context.uiAdapter.contentDocument.querySelector('[data-nsp-field-id-badge]')).toBeNull();
    expectPanelOwnedByHost(panel);
  });

  it('reads Record Inspector DOM fields from embedded Classic without waiting on the host-frame bridge', async () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<h1>Sales Order</h1>
       <div class="uir-field-wrapper">
         <span id="entity_fs_lbl" class="uir-label">Customer</span>
         <span class="uir-field"><input id="entity" value="Embedded Inspector Marker"></span>
       </div>`,
      'Sales Order - NetSuite',
    );

    await recordInspectorEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.textContent).toContain('Embedded Inspector Marker');
    expect(panel.textContent).toContain('Record XML is unavailable from the Next host frame');
    expectPanelOwnedByHost(panel);
  });

  it('reads Related Records links from embedded Classic when its location is protected', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<h1>Sales Order</h1>
       <a href="/app/accounting/transactions/custinvc.nl?id=7001">Embedded Invoice Marker</a>`,
      'Sales Order - NetSuite',
    );

    relatedRecordsEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.textContent).toContain('Embedded Invoice Marker');
    expectPanelOwnedByHost(panel);
  });

  it('qualifies and reads visible JSON from the embedded Classic URL', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      '<textarea id="custbody_payload">{"embeddedJsonMarker":true}</textarea>',
      'Sales Order - NetSuite',
    );

    renderJsonFieldInspectorPanel(panel, context);

    expect(panel.textContent).toContain('"embeddedJsonMarker": true');
    expect(panel.textContent).not.toContain('Open a supported NetSuite application page');
    expectPanelOwnedByHost(panel);
  });

  it('indexes local page controls from embedded Classic with Classic-relative links', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<button id="embedded_action">Embedded Action Marker</button>
       <a href="/app/accounting/transactions/custinvc.nl?id=7001">Embedded Local Link</a>`,
      'Sales Order - NetSuite',
    );

    renderPageLocalIndexPanel(panel, context);

    expect(panel.textContent).toContain('Embedded Action Marker');
    expect(panel.textContent).toContain('Embedded Local Link');
    expect(panel.querySelector<HTMLAnchorElement>('a')?.href).toContain('/app/accounting/transactions/custinvc.nl?id=7001');
    expectPanelOwnedByHost(panel);
  });

  it('reads field and sublist metadata from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<span id="custbody_metadata_marker_fs_lbl">Embedded Metadata Marker</span>
       <input id="custbody_metadata_marker" value="Metadata Value">`,
      'Sales Order - NetSuite',
    );

    renderFieldSublistMetadataPanel(panel, context);

    expect(panel.textContent).toContain('custbody_metadata_marker');
    expect(panel.textContent).toContain('Embedded Metadata Marker');
    expectPanelOwnedByHost(panel);
  });

  it('reads select options from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<div data-nsps-type="field" data-nsps-label="Embedded Status Marker">
         <label for="orderstatus">Embedded Status Marker</label>
         <select id="orderstatus"><option value="B" selected>Pending Fulfillment</option></select>
       </div>`,
      'Sales Order - NetSuite',
    );

    renderFieldOptionInspectorPanel(panel, context);

    expect(panel.textContent).toContain('Embedded Status Marker (orderstatus)');
    expect(panel.textContent).toContain('Pending Fulfillment');
    expectPanelOwnedByHost(panel);
  });

  it('reads customization dependencies from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      '<a href="/app/common/scripting/script.nl?id=44">Embedded Script Dependency Marker</a>',
      'Sales Order - NetSuite',
    );

    customizationDependencyEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.textContent).toContain('Embedded Script Dependency Marker');
    expectPanelOwnedByHost(panel);
  });

  it('builds Page Snapshot from the embedded Classic record target', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
      `<span id="custbody_snapshot_marker_fs_lbl">Embedded Snapshot Marker</span>
       <input id="custbody_snapshot_marker" value="Snapshot Value">`,
      'Sales Order - NetSuite',
    );

    renderPageSnapshotExporterPanel(panel, context);

    expect(panel.textContent).toContain('Embedded Snapshot Marker');
    expect(panel.textContent).toContain('Snapshot Value');
    expectPanelOwnedByHost(panel);
  });

  it('reads the saved-search id from the embedded Classic URL', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/common/search/search.nl?id=1823&e=T',
      '<h1>Embedded Saved Search Marker</h1>',
      'Saved Transaction Search - NetSuite',
    );

    renderSavedSearchExporterPanel(panel, context);

    expect(panel.textContent).toContain('Detected search id "1823"');
    expectPanelOwnedByHost(panel);
  });

  it('reads Mass Update documentation from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/common/bulk/massupdate.nl',
      `<h1>Mass Update</h1>
       <div class="uir-field-wrapper" data-nsps-label="Mass Update Name">
         <span id="massupdate_name_fs_lbl" class="uir-label">Mass Update Name</span>
         <span class="uir-field"><input id="massupdate_name" value="Embedded Mass Marker"></span>
       </div>`,
      'Mass Update - NetSuite',
    );

    void massUpdateDocumenterEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.textContent).toContain('Embedded Mass Marker');
    expectPanelOwnedByHost(panel);
  });

  it('reads Role Permission Exporter data from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/setup/role.nl?id=3',
      `<h1>Role</h1>
       <table aria-label="Permissions">
         <thead><tr><th>Permission</th><th>Level</th></tr></thead>
         <tbody><tr><td>Embedded Role Permission</td><td>Full</td></tr></tbody>
       </table>`,
      'Role - NetSuite',
    );

    renderRolePermissionExporterPanel(panel, context);

    expect(panel.querySelector('textarea')?.value).toContain('Embedded Role Permission');
    expectPanelOwnedByHost(panel);
  });

  it('reads Bundle and SuiteApp inventory from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/bundler/installedbundles.nl',
      `<h1>Installed Bundles</h1>
       <table aria-label="Installed Bundles">
         <thead><tr><th>Bundle Name</th><th>Status</th></tr></thead>
         <tbody><tr><td>Embedded Bundle Marker</td><td>Installed</td></tr></tbody>
       </table>`,
      'Installed Bundles - NetSuite',
    );

    renderBundleSuiteAppInventoryPanel(panel, context);

    expect(panel.querySelector('textarea')?.value).toContain('Embedded Bundle Marker');
    expectPanelOwnedByHost(panel);
  });

  it('reads Script Deployment Summary data from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=7',
      `<h1>Script Deployment</h1>
       <table aria-label="Script Deployments">
         <thead><tr><th>Script Name</th><th>Status</th><th>Deployment ID</th></tr></thead>
         <tbody><tr><td>Embedded Deployment Marker</td><td>Released</td><td>customdeploy_embedded</td></tr></tbody>
       </table>`,
      'Script Deployment - NetSuite',
    );

    renderScriptDeploymentSummaryPanel(panel, context);

    expect(panel.querySelector('textarea')?.value).toContain('Embedded Deployment Marker');
    expectPanelOwnedByHost(panel);
  });

  it('reads Script Deployment URL identifiers from embedded Classic', () => {
    const { context, panel } = mountNextFixture(
      'https://12345.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=7',
      `<h1>Script Deployment</h1>
       <div class="uir-field-wrapper">
         <span id="scriptid_fs_lbl" class="uir-label">Script ID</span>
         <span class="uir-field"><input id="scriptid" value="customscript_embedded"></span>
       </div>
       <div class="uir-field-wrapper">
         <span id="deploymentid_fs_lbl" class="uir-label">Deployment ID</span>
         <span class="uir-field"><input id="deploymentid" value="customdeploy_embedded"></span>
       </div>`,
      'Script Deployment - NetSuite',
    );

    renderScriptDeploymentUrlHelperPanel(panel, context);

    expect(panel.textContent).toContain('customscript_embedded');
    expect(panel.textContent).toContain('customdeploy_embedded');
    expectPanelOwnedByHost(panel);
  });
});
