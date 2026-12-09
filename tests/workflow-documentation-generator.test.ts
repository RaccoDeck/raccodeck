// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowExplorerData } from '../src/modules/workflow-field-finder/workflow-explorer';
import {
  buildWorkflowDocumentationReport,
  buildWorkflowDocumentationReportFromExplorer,
  renderWorkflowDocumentationGeneratorPanel,
  serializeWorkflowDocumentationMarkdown,
  serializeWorkflowTransitionsCsv,
} from '../src/modules/workflow-documentation-generator/module.entry';
import { workflowDocumentationGeneratorManifest } from '../src/modules/workflow-documentation-generator/module.manifest';

const WORKFLOW_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42&_csrf=secret&h=secret';

function loadVisibleWorkflow(): void {
  document.documentElement.innerHTML = `
    <head><title>Workflow</title></head>
    <body>
      <h1>Workflow</h1>
      <div class="uir-field-wrapper" data-nsps-label="Workflow Status">
        <span id="workflowstatus_fs_lbl">Workflow Status</span><span id="workflowstatus">Released</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Workflow Help URL">
        <span id="workflowhelp_fs_lbl">Workflow Help URL</span><span id="workflowhelp">https://td3050000.app.netsuite.com/app/help.nl?id=42&amp;_csrf=hidden</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Workflow Token">
        <span id="workflowtoken_fs_lbl">Workflow Token</span><span id="workflowtoken">must-not-export</span>
      </div>
      <a id="state_draft" href="/app/common/workflow/setup/workflowstate.nl?workflow=42&id=1">State Draft</a>
      <a id="state_approved" href="/app/common/workflow/setup/workflowstate.nl?workflow=42&id=2">State Approved</a>
      <table>
        <caption>Workflow transitions</caption>
        <thead><tr><th>From State</th><th>Action</th><th>To State</th></tr></thead>
        <tbody><tr><td>Draft</td><td>Approve | review</td><td>Approved</td></tr></tbody>
      </table>
      <table>
        <caption>Audit history</caption>
        <thead><tr><th>Date</th><th>Event</th></tr></thead>
        <tbody><tr><td>Today</td><td>Workflow state changed</td></tr></tbody>
      </table>
    </body>
  `;
}

function explorerData(): WorkflowExplorerData {
  return {
    workflowId: '42',
    items: [],
    states: [
      {
        actionName: '',
        actions: [{
          actionId: '10',
          actionType: 'SETFIELDVALUE',
          conditionFormula: '',
          conditionText: '',
          details: {},
          executionContexts: ['USERINTERFACE'],
          field: 'memo',
          fieldType: 'TEXT',
          inactive: false,
          label: 'Set approval memo',
          scriptId: '',
          stateId: '1',
          stateLabel: 'Draft',
          triggerType: 'ONENTRY',
          value: 'Reviewed',
        }],
        details: {},
        id: '1',
        label: 'Draft',
        startState: true,
        url: 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?workflow=42&id=1',
      },
      {
        actionName: '',
        actions: [],
        details: {},
        id: '2',
        label: 'Approved',
        startState: false,
        url: 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?workflow=42&id=2',
      },
    ],
    transitions: [{
      details: {},
      fromState: '1',
      id: '20',
      label: 'Approve',
      toState: '2',
    }],
  };
}

describe('workflow documentation generator', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('builds a JSON-safe visible report with graph diagnostics and sanitized evidence', () => {
    loadVisibleWorkflow();
    const report = buildWorkflowDocumentationReport(document, WORKFLOW_URL);

    expect(report.isLikelyWorkflowPage).toBe(true);
    expect(report.workflowId).toBe('42');
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42');
    expect(report.evidenceSource).toBe('visible-dom');
    expect(report.tables.map((table) => table.caption)).toEqual(['Workflow transitions']);
    expect(report.states).toEqual(['Approved', 'Draft']);
    expect(report.graph).toEqual({
      incompleteTransitionCount: 0,
      isolatedStates: [],
      rootStates: ['Draft'],
      terminalStates: ['Approved'],
    });
    expect(report.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'workflowhelp',
        label: 'Workflow Help URL',
        value: 'https://td3050000.app.netsuite.com/app/help.nl?id=42',
      }),
      expect.objectContaining({ id: 'workflowstatus', label: 'Workflow Status', value: 'Released' }),
    ]));

    const json = JSON.stringify(report);
    expect(json).not.toContain('must-not-export');
    expect(json).not.toContain('_csrf');
    expect(json).not.toContain('labelElement');
    expect(serializeWorkflowDocumentationMarkdown(report)).toContain('| Draft | Approve \\| review | Approved |');
    expect(serializeWorkflowTransitionsCsv(report)).toContain('Draft,Approve | review,Approved,Workflow transitions');
  });

  it('rejects non-workflow pages instead of exporting generic state tables', () => {
    document.body.innerHTML = `
      <h1>Sales Order</h1>
      <table><thead><tr><th>State</th><th>Action</th></tr></thead><tbody><tr><td>Pending</td><td>Approve</td></tr></tbody></table>
    `;
    const report = buildWorkflowDocumentationReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    );
    expect(report.isLikelyWorkflowPage).toBe(false);
    expect(report.states).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
    expect(report.fields).toHaveLength(0);
  });

  it('reports explicit truncation when visible state evidence exceeds its bound', () => {
    document.body.innerHTML = Array.from(
      { length: 501 },
      (_, index) => `<a id="state_${index}" href="/app/common/workflow/setup/workflowstate.nl?workflow=42&id=${index + 1}">State ${index + 1}</a>`,
    ).join('');

    const report = buildWorkflowDocumentationReport(document, WORKFLOW_URL);

    expect(report.states).toHaveLength(500);
    expect(report.limits.stateLimit).toBe(500);
    expect(report.truncated).toBe(true);
    expect(document.querySelectorAll('a')).toHaveLength(501);
  });

  it('reuses bounded Workflow Explorer data and rejects stale targets', () => {
    loadVisibleWorkflow();
    const report = buildWorkflowDocumentationReportFromExplorer(explorerData(), WORKFLOW_URL, document);

    expect(report.evidenceSource).toBe('workflow-explorer');
    expect(report.states).toEqual(['Approved', 'Draft']);
    expect(report.actions).toEqual([{
      label: 'Set approval memo',
      source: 'Workflow Explorer bounded state/action detail',
      state: 'Draft',
    }]);
    expect(report.transitions).toEqual([{
      action: 'Approve',
      from: 'Draft',
      source: 'Workflow Explorer bounded structure',
      to: 'Approved',
    }]);
    expect(report.mermaid).toContain('S2 -->|Approve| S1');
    expect(() => buildWorkflowDocumentationReportFromExplorer(
      explorerData(),
      'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=99',
      document,
    )).toThrow('target changed');
  });

  it('loads complete structure only after the explicit panel action', async () => {
    loadVisibleWorkflow();
    const report = buildWorkflowDocumentationReport(document, WORKFLOW_URL);
    const loadExplorer = vi.fn(async () => explorerData());
    const container = document.createElement('section');

    renderWorkflowDocumentationGeneratorPanel(container, {
      currentUrl: () => report.url,
      loadExplorer,
      report,
    });

    expect(loadExplorer).not.toHaveBeenCalled();
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
      'Copy Mermaid',
      'Copy transitions CSV',
      'Read bounded workflow structure',
    ]);

    container.querySelector<HTMLButtonElement>('button:last-of-type')?.click();
    await vi.waitFor(() => expect(loadExplorer).toHaveBeenCalledWith('42', report.url, undefined));
    await vi.waitFor(() => expect(container.textContent).toContain('Evidence source: workflow-explorer'));
    expect(container.textContent).not.toContain('Read bounded workflow structure');
  });

  it('refuses the explicit read when the active workflow target changed', async () => {
    loadVisibleWorkflow();
    const report = buildWorkflowDocumentationReport(document, WORKFLOW_URL);
    const loadExplorer = vi.fn(async () => explorerData());
    const container = document.createElement('section');
    renderWorkflowDocumentationGeneratorPanel(container, {
      currentUrl: () => 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=99',
      loadExplorer,
      report,
    });

    container.querySelector<HTMLButtonElement>('button:last-of-type')?.click();

    await vi.waitFor(() => expect(container.textContent).toContain('target changed'));
    expect(loadExplorer).not.toHaveBeenCalled();
  });

  it('keeps transition colouring in the shared Workflow Explorer owner', () => {
    loadVisibleWorkflow();
    const container = document.createElement('section');
    renderWorkflowDocumentationGeneratorPanel(container, {
      report: buildWorkflowDocumentationReport(document, WORKFLOW_URL),
    });
    expect(document.querySelector('[data-nsp-workflow-transition-tone]')).toBeNull();
    expect(document.getElementById('nsp-workflow-transition-colors')).toBeNull();
    expect(workflowDocumentationGeneratorManifest.version).toBe('0.2.0');
    expect(workflowDocumentationGeneratorManifest.riskLevel).toBe('export');
    expect(workflowDocumentationGeneratorManifest.defaultEnabled).toBe(false);
  });
});
