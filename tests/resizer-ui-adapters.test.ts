// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import multiselectResizerEntry, {
  renderMultiselectToolkitPanel,
} from '../src/modules/multiselect-resizer/module.entry';
import { multiselectResizerManifest } from '../src/modules/multiselect-resizer/module.manifest';
import reportColumnResizeHelperEntry from '../src/modules/report-column-resize-helper/module.entry';
import { reportColumnResizeHelperManifest } from '../src/modules/report-column-resize-helper/module.manifest';
import workflowPanelResizerEntry, {
  renderWorkflowPanelResizerPanel,
} from '../src/modules/workflow-panel-resizer/module.entry';
import { workflowPanelResizerManifest } from '../src/modules/workflow-panel-resizer/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
const REPORT_URL = 'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl?cr=1';
const WORKFLOW_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/workflowwizard.nl?id=1';

function setupDocuments(): { contentDocument: Document; panelDocument: Document } {
  document.documentElement.innerHTML = `
    <head><title>NetSuite Next</title></head>
    <body data-page-theme="next">
      <iframe id="classicIframe"></iframe>
      <iframe id="panelFrame"></iframe>
    </body>`;
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  contentDocument.body.innerHTML = `
    <div class="uir-field-wrapper" data-nsps-label="Selection" data-field-name="custpage_multi">
      <span class="uir-field-input uir-multiselect">
        <div class="ns-multi-dropdown" data-name="custpage_multi"
          data-options='[{"value":"1","text":"One"},{"value":"2","text":"Two"}]'
          data-selected="[0]"></div>
        <div tabindex="0" role="listbox" class="dropdownDiv" nlmultidropdown="custpage_multi_2"></div>
      </span>
    </div>
    <table class="uir-report-table">
      <thead><tr><th>Account</th><th>Amount</th></tr></thead>
      <tbody><tr><td>Sales</td><td>100</td></tr></tbody>
    </table>
    <section data-nsp-workflow-resize-container aria-label="Workflow desktop">
      <div data-nsp-workflow-resize-primary>Canvas</div>
      <aside data-nsp-workflow-resize-secondary>Properties</aside>
    </section>`;
  const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
  return { contentDocument, panelDocument };
}

describe('resizer UI adapters', () => {
  afterEach(async () => {
    await multiselectResizerEntry.onDisable?.({ url: RECORD_URL });
    await reportColumnResizeHelperEntry.onDisable?.({ url: REPORT_URL });
    await workflowPanelResizerEntry.onDisable?.({ url: WORKFLOW_URL });
    document.documentElement.innerHTML = '';
  });

  it('declares content-document contracts and targets embedded Classic from a Next shell', async () => {
    for (const manifest of [
      multiselectResizerManifest,
      reportColumnResizeHelperManifest,
      workflowPanelResizerManifest,
    ]) {
      expect(manifest.uiSupport).toEqual({
        classic: 'supported',
        redwood: 'needs-uat',
        next: 'needs-uat',
      });
      expect(manifest.requiredUiCapabilities).toEqual(['content-document']);
    }

    const { contentDocument, panelDocument } = setupDocuments();
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    await multiselectResizerEntry.onEnable?.({ uiAdapter, url: RECORD_URL });
    const multiselectHandle = contentDocument.querySelector<HTMLElement>('[data-nsp-multiselect-resizer-handle="1"]')!;
    expect(multiselectHandle).toBeTruthy();
    expect(document.querySelector('[data-nsp-multiselect-resizer-handle="1"]')).toBeNull();
    const multiselectTarget = contentDocument.querySelector<HTMLElement>('.dropdownDiv[role="listbox"]')!;
    const ContentMouseEvent = contentDocument.defaultView!.MouseEvent;
    multiselectHandle.dispatchEvent(new ContentMouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
    contentDocument.dispatchEvent(new ContentMouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 40 }));
    expect(multiselectTarget.style.width).toBe('220px');
    const multiselectPanel = panelDocument.createElement('div');
    renderMultiselectToolkitPanel(multiselectPanel, { uiAdapter, url: RECORD_URL });
    expect(multiselectPanel.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(multiselectPanel.textContent).toContain('1 NetSuite multiselect field');
    await multiselectResizerEntry.onDisable?.({ uiAdapter, url: RECORD_URL });

    await reportColumnResizeHelperEntry.onEnable?.({ uiAdapter, url: REPORT_URL });
    expect(contentDocument.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeNull();
    await reportColumnResizeHelperEntry.onDisable?.({ uiAdapter, url: REPORT_URL });

    await workflowPanelResizerEntry.onEnable?.({ uiAdapter, url: WORKFLOW_URL });
    expect(contentDocument.querySelector('[data-nsp-workflow-panel-resizer-handle="1"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-workflow-panel-resizer-handle="1"]')).toBeNull();
    const workflowPanel = panelDocument.createElement('div');
    renderWorkflowPanelResizerPanel(workflowPanel, { uiAdapter, url: WORKFLOW_URL });
    expect(workflowPanel.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(workflowPanel.textContent).toContain('workflow pane resize target');
  });
});
