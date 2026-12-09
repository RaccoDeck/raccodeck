// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  WORKFLOW_PANE_MAX_WIDTH,
  WORKFLOW_PANE_CANDIDATE_LIMIT,
  WORKFLOW_PANE_MIN_WIDTH,
  WORKFLOW_TARGET_LIMIT,
  attachWorkflowPanelResizers,
  buildWorkflowPanelResizeReport,
  cleanupWorkflowPanelResizer,
  findWorkflowPanelResizeTargets,
  isLikelyWorkflowPage,
  isSupportedWorkflowResizePage,
  resizeWorkflowPanel,
} from '../src/modules/workflow-panel-resizer/module.entry';
import { workflowPanelResizerManifest } from '../src/modules/workflow-panel-resizer/module.manifest';

const WORKFLOW_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/workflowwizard.nl?id=1';

describe('workflow panel resizer', () => {
  afterEach(() => {
    cleanupWorkflowPanelResizer();
    document.documentElement.innerHTML = '';
  });

  it('adds a reversible handle to explicit RaccoDeck-owned workflow pane targets', () => {
    document.body.innerHTML = `
      <section data-nsp-workflow-resize-container aria-label="Workflow desktop">
        <div data-nsp-workflow-resize-primary id="workflow-canvas" style="width: 320px;">Canvas</div>
        <aside data-nsp-workflow-resize-secondary id="workflow-properties">Properties</aside>
      </section>
    `;

    const attached = attachWorkflowPanelResizers(document, WORKFLOW_URL, 240);
    const primary = document.querySelector<HTMLElement>('#workflow-canvas')!;
    const handle = document.querySelector<HTMLButtonElement>('[data-nsp-workflow-panel-resizer-handle="1"]')!;

    expect(attached).toBe(1);
    expect(handle).toBeInstanceOf(HTMLButtonElement);
    expect(handle.getAttribute('aria-label')).toBeTruthy();
    expect(handle.getAttribute('role')).toBe('separator');
    expect(handle.getAttribute('aria-valuemin')).toBe('240');

    resizeWorkflowPanel(primary, 420, 240);
    expect(primary.style.width).toBe('420px');
    expect(primary.style.flexBasis).toBe('420px');

    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    expect(primary.style.width).toBe('436px');
    expect(handle.getAttribute('aria-valuenow')).toBe('436');

    primary.style.borderColor = 'red';

    cleanupWorkflowPanelResizer();

    expect(document.querySelector('[data-nsp-workflow-panel-resizer-handle="1"]')).toBeNull();
    expect(primary.style.width).toBe('320px');
    expect(primary.style.minWidth).toBe('');
    expect(primary.style.flexBasis).toBe('');
    expect(primary.style.borderColor).toBe('red');
  });

  it('detects generic workflow containers but fails closed on non-workflow URLs', () => {
    document.title = 'Workflow Manager';
    document.body.innerHTML = `
      <main id="workflow-manager">
        <div class="workflow-canvas-pane">States</div>
        <aside class="workflow-detail-panel">Action details</aside>
      </main>
    `;

    expect(isLikelyWorkflowPage(document, WORKFLOW_URL)).toBe(true);
    expect(findWorkflowPanelResizeTargets(document, WORKFLOW_URL)).toHaveLength(1);
    expect(attachWorkflowPanelResizers(document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1')).toBe(0);

    cleanupWorkflowPanelResizer();
    document.title = 'Customer';
    document.body.innerHTML = `
      <main id="customer-manager">
        <div class="customer-canvas-pane">Customer</div>
        <aside class="customer-detail-panel">Details</aside>
      </main>
    `;

    expect(isLikelyWorkflowPage(document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1')).toBe(false);
    expect(attachWorkflowPanelResizers(document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1')).toBe(0);
  });

  it('requires an authenticated HTTPS NetSuite workflow route', () => {
    document.body.innerHTML = `
      <section data-nsp-workflow-resize-container>
        <div data-nsp-workflow-resize-primary>Canvas</div>
        <aside data-nsp-workflow-resize-secondary>Properties</aside>
      </section>
    `;

    expect(isSupportedWorkflowResizePage(document, WORKFLOW_URL)).toBe(true);
    expect(isSupportedWorkflowResizePage(document, WORKFLOW_URL.replace('https:', 'http:'))).toBe(false);
    expect(isSupportedWorkflowResizePage(
      document,
      'https://outside.example/app/common/workflow/workflowwizard.nl?id=1',
    )).toBe(false);
    expect(isSupportedWorkflowResizePage(
      document,
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?workflow=1',
    )).toBe(false);

    document.title = 'Notice';
    expect(findWorkflowPanelResizeTargets(document, WORKFLOW_URL)).toEqual([]);

    document.title = 'Workflow Manager';
    document.body.innerHTML = '<p>Permission Violation: You do not have permission.</p>';
    expect(isSupportedWorkflowResizePage(document, WORKFLOW_URL)).toBe(false);
    document.body.innerHTML = '<input type="password">';
    expect(isSupportedWorkflowResizePage(document, WORKFLOW_URL)).toBe(false);
  });

  it('is idempotent and reports detected targets for the Workbench panel', () => {
    document.body.innerHTML = `
      <section data-nsp-workflow-resize-container>
        <div data-nsp-workflow-resize-primary id="state-diagram">Diagram</div>
        <aside data-nsp-workflow-resize-secondary id="action-inspector">Inspector</aside>
      </section>
    `;

    expect(attachWorkflowPanelResizers(document, WORKFLOW_URL)).toBe(1);
    expect(attachWorkflowPanelResizers(document, WORKFLOW_URL)).toBe(0);
    expect(document.querySelectorAll('[data-nsp-workflow-panel-resizer-handle="1"]')).toHaveLength(1);

    const report = buildWorkflowPanelResizeReport(document, WORKFLOW_URL);
    expect(report.isWorkflowPage).toBe(true);
    expect(report.targets).toHaveLength(1);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/workflow/workflowwizard.nl');
  });

  it('retains the chosen width when the primary pane is replaced', () => {
    document.body.innerHTML = `
      <section data-nsp-workflow-resize-container>
        <div data-nsp-workflow-resize-primary id="old-canvas" style="width: 300px">Canvas</div>
        <aside data-nsp-workflow-resize-secondary>Properties</aside>
      </section>
    `;
    expect(attachWorkflowPanelResizers(document, WORKFLOW_URL)).toBe(1);
    const container = document.querySelector('section')!;
    const oldPane = document.querySelector<HTMLElement>('#old-canvas')!;
    const handle = oldPane.querySelector<HTMLButtonElement>('[data-nsp-workflow-panel-resizer-handle="1"]')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowRight',
      shiftKey: true,
    }));
    expect(oldPane.style.width).toBe('364px');

    const replacement = document.createElement('div');
    replacement.id = 'new-canvas';
    replacement.setAttribute('data-nsp-workflow-resize-primary', '');
    replacement.textContent = 'Replacement canvas';
    oldPane.replaceWith(replacement);

    expect(attachWorkflowPanelResizers(document, WORKFLOW_URL)).toBe(1);
    expect(replacement.style.width).toBe('364px');
    expect(container.querySelectorAll('[data-nsp-workflow-panel-resizer-handle="1"]')).toHaveLength(1);
    expect(oldPane.querySelector('[data-nsp-workflow-panel-resizer-handle="1"]')).toBeNull();
    expect(oldPane.style.width).toBe('300px');
  });

  it('bounds widths and the number of decorated pane pairs', () => {
    const target = document.createElement('div');
    expect(resizeWorkflowPanel(target, 1, WORKFLOW_PANE_MIN_WIDTH)).toBe(WORKFLOW_PANE_MIN_WIDTH);
    expect(resizeWorkflowPanel(target, 9_999, WORKFLOW_PANE_MIN_WIDTH)).toBe(WORKFLOW_PANE_MAX_WIDTH);

    document.body.innerHTML = Array.from(
      { length: WORKFLOW_TARGET_LIMIT + 2 },
      (_, index) => `<section data-nsp-workflow-resize-container><div data-nsp-workflow-resize-primary>Canvas ${index}</div><aside data-nsp-workflow-resize-secondary>Properties</aside></section>`,
    ).join('');
    expect(attachWorkflowPanelResizers(document, WORKFLOW_URL)).toBe(WORKFLOW_TARGET_LIMIT);
    expect(document.querySelectorAll('[data-nsp-workflow-panel-resizer-handle="1"]')).toHaveLength(WORKFLOW_TARGET_LIMIT);
  });

  it('cleans hidden and detached pane targets during reconciliation', () => {
    document.body.innerHTML = `
      <section data-nsp-workflow-resize-container>
        <div data-nsp-workflow-resize-primary id="canvas" style="width: 300px">Canvas</div>
        <aside data-nsp-workflow-resize-secondary>Properties</aside>
      </section>
    `;
    attachWorkflowPanelResizers(document, WORKFLOW_URL);
    const pane = document.querySelector<HTMLElement>('#canvas')!;
    pane.hidden = true;
    attachWorkflowPanelResizers(document, WORKFLOW_URL);
    expect(pane.hasAttribute('data-nsp-workflow-panel-resizer')).toBe(false);
    expect(pane.style.width).toBe('300px');

    pane.hidden = false;
    attachWorkflowPanelResizers(document, WORKFLOW_URL);
    pane.parentElement?.remove();
    attachWorkflowPanelResizers(document, WORKFLOW_URL);
    expect(pane.querySelector('[data-nsp-workflow-panel-resizer-handle="1"]')).toBeNull();
    expect(pane.style.width).toBe('300px');
  });

  it('keeps the manifest default-off, read-only, and frame-enabled for workflow iframes', () => {
    expect(workflowPanelResizerManifest.defaultEnabled).toBe(false);
    expect(workflowPanelResizerManifest.riskLevel).toBe('read');
    expect(workflowPanelResizerManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(workflowPanelResizerManifest.frameSupport).toBe('all');
    expect(workflowPanelResizerManifest.version).toBe('0.2.0');
    expect(WORKFLOW_PANE_CANDIDATE_LIMIT).toBe(50);
  });
});
