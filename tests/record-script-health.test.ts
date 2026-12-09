// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyScriptHealth,
  renderRecordScriptWorkflowSummary,
  type RecordScriptWorkflowRow,
  type RecordScriptWorkflowSummary,
} from '../src/modules/record-script-workflow-viewer/module.entry';

describe('record script health indicators and review queue', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606');
    document.documentElement.innerHTML = '<head><title>Sales Order</title></head><body></body>';
  });

  it('classifies script health accurately', () => {
    const healthyRow: RecordScriptWorkflowRow = {
      kind: 'script',
      name: 'Prod Script',
      sequence: 1,
      deployed: true,
      status: 'Released',
      details: { Status: 'Released', 'API Version': '2.1' },
    };
    expect(classifyScriptHealth(healthyRow)).toBe('no-warning');

    const testingRow: RecordScriptWorkflowRow = {
      kind: 'script',
      name: 'Testing Script',
      sequence: 2,
      deployed: true,
      status: 'Testing',
      details: { Status: 'Testing' },
    };
    expect(classifyScriptHealth(testingRow)).toBe('review');

    const debugRow: RecordScriptWorkflowRow = {
      kind: 'script',
      name: 'Debug Script',
      sequence: 3,
      deployed: true,
      status: 'Released',
      details: { Status: 'Released', loglevel: 'DEBUG' },
    };
    expect(classifyScriptHealth(debugRow)).toBe('review');

    const inactiveRow: RecordScriptWorkflowRow = {
      kind: 'script',
      name: 'Inactive Script',
      sequence: 4,
      deployed: false,
      status: 'Not Deployed',
    };
    expect(classifyScriptHealth(inactiveRow)).toBe('inactive');
    expect(classifyScriptHealth({ kind: 'script', sequence: 5, name: 'Unknown' })).toBe('unknown');
    expect(classifyScriptHealth({ kind: 'script', sequence: 6, name: 'Released without deployment evidence', status: 'Released' })).toBe('unknown');
  });

  it('renders health KPI cards and badges in the panel', () => {
    const container = document.createElement('div');
    const summary: RecordScriptWorkflowSummary = {
      schemaVersion: 2,
      record: { type: 'salesorder', id: '6606', mode: 'view' },
      groups: [
        {
          id: 'userEventScripts',
          label: 'User Event Scripts',
          source: 'native',
          truncated: false,
          warnings: [],
          rows: [
            {
              kind: 'script',
              sequence: 1,
              name: 'Healthy UE',
              deployed: true,
              status: 'Released',
              details: {
                'Deployment ID': 'customdeploy_healthy_ue',
                'Before Submit Function': 'beforeSubmit',
                Status: 'Released',
              },
            },
            {
              kind: 'script',
              sequence: 2,
              name: 'Review Needed UE',
              deployed: true,
              status: 'Testing',
              details: {
                'Deployment ID': 'customdeploy_review_ue',
                'Before Load Function': 'beforeLoad',
                Status: 'Testing',
                loglevel: 'DEBUG',
              },
            },
            {
              kind: 'script',
              sequence: 3,
              name: 'Inactive UE',
              deployed: false,
              status: 'Not Deployed',
              details: {
                Status: 'Not Deployed',
              },
            },
          ],
        },
      ],
      capture: {
        deploymentLimit: 200,
        deploymentsCaptured: 3,
        deploymentsTruncated: false,
        truncated: false,
        workflowLimit: 100,
        workflowsCaptured: 0,
        workflowsTruncated: false,
      },
      scriptDeployments: [],
      workflows: [],
    };

    renderRecordScriptWorkflowSummary(container, summary);

    // Verify KPI bar chips
    const kpiBar = container.querySelector('.nsp-script-health-kpi-bar');
    expect(kpiBar).toBeTruthy();
    expect(kpiBar?.textContent).toContain('1 No flagged condition');
    expect(kpiBar?.textContent).toContain('1 Needs Review');
    expect(kpiBar?.textContent).toContain('1 Inactive');

    // Verify SVG icons inside KPI cards
    const kpiSvgs = kpiBar?.querySelectorAll('svg');
    expect(kpiSvgs?.length).toBeGreaterThanOrEqual(3);

    // Verify Status cell has badges
    expect(container.textContent).toContain('Needs Review');
    expect(container.textContent).toContain('Inactive');

    // Verify Deployment ID copy button is present
    const copyIdBtns = container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Copy ID"]');
    expect(copyIdBtns.length).toBeGreaterThanOrEqual(2);

    // Verify Function copy button is present
    const copyFnBtns = container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Copy function name: before"]');
    expect(copyFnBtns.length).toBeGreaterThanOrEqual(2);
  });

  it('filters table rows with Review Queue Only checkbox and KPI click', async () => {
    let clipboardText = '';
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: vi.fn().mockImplementation((text: string) => {
          clipboardText = text;
          return Promise.resolve();
        }),
      },
      configurable: true,
    });

    const container = document.createElement('div');
    document.body.append(container);
    const summary: RecordScriptWorkflowSummary = {
      schemaVersion: 2,
      record: { type: 'salesorder', id: '6606', mode: 'view' },
      groups: [
        {
          id: 'userEventScripts',
          label: 'User Event Scripts',
          source: 'native',
          truncated: false,
          warnings: [],
          rows: [
            {
              kind: 'script',
              sequence: 1,
              name: 'Healthy UE',
              deployed: true,
              status: 'Released',
              details: {
                'Deployment ID': 'customdeploy_healthy_ue',
                Status: 'Released',
              },
            },
            {
              kind: 'script',
              sequence: 2,
              name: 'Testing Script UE',
              deployed: true,
              status: 'Testing',
              details: {
                'Deployment ID': 'customdeploy_testing_ue',
                'Before Submit Function': 'executeOnSubmit',
                Status: 'Testing',
              },
            },
          ],
        },
      ],
      capture: {
        deploymentLimit: 200,
        deploymentsCaptured: 2,
        deploymentsTruncated: false,
        truncated: false,
        workflowLimit: 100,
        workflowsCaptured: 0,
        workflowsTruncated: false,
      },
      scriptDeployments: [],
      workflows: [],
    };

    renderRecordScriptWorkflowSummary(container, summary);

    // Both scripts are visible initially
    expect(container.textContent).toContain('Healthy UE');
    expect(container.textContent).toContain('Testing Script UE');

    // Find the Review queue checkbox
    const reviewCheckbox = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
      (input) => input.parentElement?.textContent?.includes('Review queue only'),
    );
    expect(reviewCheckbox).toBeDefined();

    // Check review queue
    reviewCheckbox!.checked = true;
    reviewCheckbox!.dispatchEvent(new Event('change', { bubbles: true }));

    // Only testing script should remain
    expect(container.textContent).not.toContain('Healthy UE');
    expect(container.textContent).toContain('Testing Script UE');

    // Uncheck and verify both return
    reviewCheckbox!.checked = false;
    reviewCheckbox!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(container.textContent).toContain('Healthy UE');
    expect(container.textContent).toContain('Testing Script UE');

    // Clicking the Needs Review KPI chip activates review queue
    const reviewChip = container.querySelector<HTMLElement>('[data-kpi="needs review"]');
    expect(reviewChip).toBeTruthy();
    expect(reviewChip?.tagName).toBe('BUTTON');
    reviewChip!.click();

    expect(reviewCheckbox!.checked).toBe(true);
    expect(container.textContent).not.toContain('Healthy UE');
    expect(container.textContent).toContain('Testing Script UE');

    // Test clipboard copy on deployment ID
    const copyDeployBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Copy ID: customdeploy_testing_ue"]');
    expect(copyDeployBtn).toBeTruthy();
    copyDeployBtn!.click();
    expect(clipboardText).toBe('customdeploy_testing_ue');

    // Test clipboard copy on function name
    const copyFnBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Copy function name: executeOnSubmit"]');
    expect(copyFnBtn).toBeTruthy();
    copyFnBtn!.click();
    expect(clipboardText).toBe('executeOnSubmit');
  });
});
