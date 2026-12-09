// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  evaluateRecordScriptWorkflowPage,
  renderRecordScriptWorkflowPanel,
  renderRecordScriptWorkflowSummary,
  type RecordScriptWorkflowSummary,
} from '../src/modules/record-script-workflow-viewer/module.entry';
import { recordScriptWorkflowViewerManifest } from '../src/modules/record-script-workflow-viewer/module.manifest';

const BASE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';

function makeSummary(): RecordScriptWorkflowSummary {
  return {
    capture: {
      deploymentLimit: 200,
      deploymentsCaptured: 2,
      deploymentsTruncated: false,
      truncated: false,
      workflowLimit: 100,
      workflowsCaptured: 1,
      workflowsTruncated: false,
    },
    recordId: '6606',
    recordType: 'salesorder',
    workflows: [
      {
        id: '12',
        name: 'Approval Workflow',
        releaseStatus: 'Released',
        url: 'https://td3050000.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=12&e=T&h=secret',
      },
    ],
    scriptDeployments: [
      {
        deployed: 'T',
        id: '501',
        name: 'Sales Order UE',
        scriptFile: 'sales_order_ue.js',
        scriptId: '1001',
        status: 'Released',
        type: 'User Event',
        url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1001&csrf=secret',
      },
      {
        deployed: 'F',
        id: '502',
        name: 'Legacy Client Script',
        scriptFile: 'legacy_client.js',
        scriptId: '1002',
        status: 'Testing',
        type: 'Client',
        url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1002',
      },
    ],
  };
}

function makeHelpers() {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

describe('record script workflow viewer', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL(BASE_URL);
    document.documentElement.innerHTML = '<head><title>Sales Order</title></head><body></body>';
  });

  it('fails closed outside an authenticated record view target', () => {
    expect(evaluateRecordScriptWorkflowPage(document, BASE_URL)).toMatchObject({
      allowed: true,
      recordId: '6606',
    });
    expect(evaluateRecordScriptWorkflowPage(document, `${BASE_URL}&e=T`).allowed).toBe(true);
    expect(evaluateRecordScriptWorkflowPage(document, 'https://example.com/app/accounting/transactions/salesord.nl?id=6606').allowed).toBe(false);
    expect(evaluateRecordScriptWorkflowPage(document, 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79').allowed).toBe(false);

    document.title = 'NetSuite Login';
    expect(evaluateRecordScriptWorkflowPage(document, BASE_URL).allowed).toBe(false);
  });

  it('accepts an exact Next record route while ignoring hidden translation messages', () => {
    const hiddenMessages = document.createElement('script');
    hiddenMessages.type = 'application/json';
    hiddenMessages.textContent = JSON.stringify({
      failed: 'An unexpected error occurred',
      permissions: 'You do not have permissions to set this value',
    });
    document.body.append(hiddenMessages);

    expect(evaluateRecordScriptWorkflowPage(
      document,
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    )).toMatchObject({
      allowed: true,
      recordId: '6606',
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });
  });

  it('rejects a Next record route when an expired-session message is visible', () => {
    document.body.innerHTML = '<main>Your session has timed out.</main>';

    expect(evaluateRecordScriptWorkflowPage(
      document,
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    ).allowed).toBe(false);
  });

  it('filters deployed scripts and supports compact display', () => {
    const container = document.createElement('div');
    document.body.append(container);

    renderRecordScriptWorkflowSummary(container, makeSummary());

    expect(container.textContent).toContain('Current record type: salesorder, internal ID 6606.');
    expect(container.textContent).toContain('Approval Workflow');
    expect(container.textContent).toContain('Sales Order UE');
    expect(container.textContent).toContain('Legacy Client Script');
    expect(container.textContent).toContain('File');
    expect(container.textContent).toContain('1/100 workflows and 2/200 deployments (complete).');
    expect(container.querySelector<HTMLAnchorElement>('a')?.href).not.toContain('h=secret');

    const deployedOnly = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find((input) =>
      input.parentElement?.textContent?.includes('Deployed only'),
    );
    expect(deployedOnly).toBeDefined();
    deployedOnly!.checked = true;
    deployedOnly!.dispatchEvent(new Event('change', { bubbles: true }));

    expect(container.textContent).toContain('Sales Order UE');
    expect(container.textContent).not.toContain('Legacy Client Script');

    const compact = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find((input) =>
      input.parentElement?.textContent?.includes('Compact'),
    );
    expect(compact).toBeDefined();
    compact!.checked = true;
    compact!.dispatchEvent(new Event('change', { bubbles: true }));

    expect(container.textContent).toContain('Sales Order UE');
    expect(container.textContent).not.toContain('File');
  });

  it('renders the version 2 six-group dossier with native actions', () => {
    const container = document.createElement('div');
    document.body.append(container);
    renderRecordScriptWorkflowSummary(container, {
      schemaVersion: 2,
      record: { type: 'salesorder', id: '6606', mode: 'edit' },
      nativeUrls: { editor: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptedrecord.nl?id=SALESORDER&e=T' },
      groups: ['userEventScripts', 'clientScripts', 'customForms', 'workflows', 'serverScriptsLocalized', 'clientScriptsLocalized'].map((id, index) => ({
        id: id as any,
        label: id,
        source: 'native' as const,
        truncated: false,
        warnings: [],
        rows: index === 0
          ? [{ kind: 'script' as const, sequence: 1, name: 'Before Submit', deployed: true }]
          : index === 2
            ? [{ kind: 'form' as const, sequence: 1, name: 'Sales Order Form', deployed: false }]
            : [],
      })),
      capture: makeSummary().capture,
      scriptDeployments: [],
      workflows: [],
    });
    expect(container.textContent).toContain('Before Submit');
    expect(container.textContent).toContain('Client Scripts (0)');
    expect(container.textContent).toContain('1 scripts · 0 workflows · 1 deployed · 0 not deployed');
    expect(container.textContent).not.toContain('1 not deployed');
    expect(container.querySelector('a')?.href).toContain('scriptedrecord.nl?id=SALESORDER&e=T');

    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(search.getAttribute('aria-label')).toBe('Search scripts, forms, and workflows');
    search.value = 'sales order form';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(container.textContent).toContain('Sales Order Form');
    expect(container.textContent).not.toContain('Before Submit');

    search.value = 'before submit';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(container.textContent).toContain('Before Submit');
    expect(container.textContent).not.toContain('Sales Order Form');
  });

  it('renders localized scripts with accessible context and native function order', () => {
    const container = document.createElement('div');
    document.body.append(container);
    renderRecordScriptWorkflowSummary(container, {
      schemaVersion: 2,
      record: { type: 'salesorder', id: '6606', mode: 'view' },
      nativeUrls: { editor: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptedrecord.nl?id=SALESORDER&e=T' },
      groups: [
        {
          id: 'userEventScripts',
          label: 'User Event Scripts',
          source: 'native',
          truncated: false,
          warnings: [],
          rows: [],
        },
        {
          id: 'serverScriptsLocalized',
          label: 'Server Scripts Localized',
          source: 'native',
          truncated: false,
          warnings: [],
          rows: [{
            kind: 'script',
            sequence: 1,
            name: 'FL UE Transaction',
            deployed: true,
            localizationContexts: ['FR'],
            details: {
              'After Submit Function': 'afterSubmit',
              'Before Submit Function': 'beforeSubmit',
              'Before Load Function': 'beforeLoad',
              'API Version': '2.1',
            },
          }],
        },
      ],
      capture: makeSummary().capture,
      scriptDeployments: [],
      workflows: [],
    });

    const localizedIcon = container.querySelector<HTMLElement>('[role="img"]');
    expect(localizedIcon?.title).toBe('Localization: FR');
    expect(localizedIcon?.getAttribute('aria-label')).toContain('Localization: FR');

    const rowText = Array.from(container.querySelectorAll('tr'))
      .find((row) => row.textContent?.includes('FL UE Transaction'))?.textContent ?? '';
    expect(rowText.indexOf('Before Load')).toBeLessThan(rowText.indexOf('Before Submit'));
    expect(rowText.indexOf('Before Submit')).toBeLessThan(rowText.indexOf('After Submit'));

    const apiBadge = Array.from(container.querySelectorAll<HTMLElement>('span'))
      .find((element) => element.textContent === '2.1');
    expect(['#15803d', 'rgb(21, 128, 61)']).toContain(apiBadge?.style.background);
  });

  it('uses a fixed full-width grid, stable function slots, compact status values, and safe file actions', () => {
    const container = document.createElement('div');
    document.body.append(container);
    renderRecordScriptWorkflowSummary(container, {
      schemaVersion: 2,
      record: { type: 'salesorder', id: '6606', mode: 'view' },
      groups: [{
        id: 'userEventScripts',
        label: 'User Event Scripts',
        source: 'native',
        truncated: false,
        warnings: [],
        rows: [{
          kind: 'script', sequence: 1, name: 'Sales Order UE', deployed: true, locked: true,
          details: { 'API Version': '2.0', Status: 'Released', 'Before Submit Function': 'beforeSubmit', Options: 'Background Processing for Invoice: YesBackground Processing for Sales Order: No\nRUN_SERVER_SUITE_SCRIPT_WITH_A_LONG_UNBROKEN_VALUE' },
          scriptFile: {
            id: '9001', name: 'sales_order_ue.js', viewable: true, downloadable: true, editable: true, locked: true,
            url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9001&token=secret',
            contentUrl: 'https://td3050000.app.netsuite.com/core/media/media.nl?id=9001&c=TD3050000&h=abcdefghijklmnop9001&mv=version2&_xt=.js&fcts=20260821202149',
            downloadUrl: 'https://td3050000.app.netsuite.com/core/media/media.nl?id=9001&c=TD3050000&h=abcdefghijklmnop9001&_xt=.js&fcts=20260821202149&_xd=T',
            editUrl: 'https://td3050000.app.netsuite.com/app/common/media/edittextmediaitem.nl?id=9001&token=secret',
          },
        }],
      }],
      capture: makeSummary().capture,
      scriptDeployments: [],
      workflows: [],
    });

    const table = container.querySelector('table')!;
    expect(table.style.width).toBe('100%');
    expect(table.style.tableLayout).toBe('fixed');
    expect(table.querySelectorAll('colgroup col')).toHaveLength(8);
    const row = Array.from(table.querySelectorAll('tbody tr')).find((candidate) => candidate.textContent?.includes('Sales Order UE'))!;
    const cells = row.querySelectorAll('td');
    expect(cells[5].textContent).toContain('Released');
    expect(cells[5].textContent).toContain('Deployed');
    expect(cells[5].textContent).not.toContain('Status:');
    expect(cells[5].textContent).not.toContain('Deployment:');
    expect(cells[1].textContent).toContain('Script locked');
    expect(cells[6].textContent).toContain('Before Load—');
    expect(cells[6].textContent).toContain('Before SubmitbeforeSubmit');
    expect(cells[6].textContent).toContain('After Submit—');
    expect(cells[7].style.overflowWrap).toBe('anywhere');
    expect(cells[7].querySelectorAll(':scope > div')).toHaveLength(3);
    expect(cells[7].children[0]?.textContent).toBe('Background Processing for Invoice: Yes');
    expect(cells[7].children[1]?.textContent).toBe('Background Processing for Sales Order: No');
    const api20Badge = Array.from(cells[3].querySelectorAll<HTMLElement>('[data-nsp-semantic-badge]'))
      .find((element) => element.textContent === '2.0');
    expect(['#f59e0b', 'rgb(245, 158, 11)']).toContain(api20Badge?.style.background);
    expect(cells[1].querySelectorAll('svg').length).toBeGreaterThan(0);
    expect(cells[1].textContent).not.toContain('Viewable');
    expect(cells[1].textContent).not.toContain('Downloadable');
    expect(cells[1].textContent).not.toContain('Locked');
    expect(cells[1].textContent).not.toContain('Read only');
    expect(cells[1].querySelector('[style*="border-radius: 999px"]')).toBeNull();
    const fileLinks = Array.from(cells[1].querySelectorAll<HTMLAnchorElement>('a'));
    expect(fileLinks.find((link) => link.textContent === 'sales_order_ue.js')?.href).toBe('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9001');
    expect(fileLinks.find((link) => link.getAttribute('aria-label') === 'View file')?.href).toContain('/core/media/media.nl?id=9001&c=TD3050000&h=abcdefghijklmnop9001');
    expect(fileLinks.find((link) => link.getAttribute('aria-label') === 'Download file')?.href).toContain('_xd=T');
    expect(fileLinks.find((link) => link.getAttribute('aria-label') === 'Edit file')?.href).toBe('https://td3050000.app.netsuite.com/app/common/media/edittextmediaitem.nl?id=9001&e=T&l=T&target=filesize&syntaxHighlighting=T');
    expect(fileLinks.filter((link) => link.closest('.nsp-script-file-actions')).every((link) => link.target === '_blank' && link.rel === 'noopener noreferrer')).toBe(true);
    expect(cells[1].querySelector('[role="img"][aria-label="Locked"]')).not.toBeNull();
  });

  it('auto-loads scripts and workflows when the panel renders', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    const fetchSummary = vi.fn(async () => ({ ok: true as const, data: makeSummary() }));

    await renderRecordScriptWorkflowPanel(container, helpers, fetchSummary);

    expect(fetchSummary).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Approval Workflow');
    expect(container.textContent).toContain('Sales Order UE');
    expect(container.textContent).not.toContain('Load scripts and workflows');
    expect(helpers.setBusy).toHaveBeenNthCalledWith(1, true);
    expect(helpers.setBusy).toHaveBeenLastCalledWith(false);
    expect(helpers.setStatus).toHaveBeenCalledWith('Loading scripts and workflows...');
    expect(helpers.setStatus).toHaveBeenCalledWith({ text: 'Scripts and workflows loaded.', tone: 'success' });
  });

  it('surfaces bounded truncation as a warning result', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    const summary = makeSummary();
    summary.capture = {
      ...summary.capture,
      deploymentsTruncated: true,
      truncated: true,
    };

    await renderRecordScriptWorkflowPanel(
      container,
      helpers,
      vi.fn(async () => ({ ok: true as const, data: summary })),
    );

    expect(container.textContent).toContain('(truncated).');
    expect(helpers.setStatus).toHaveBeenCalledWith({
      text: 'Scripts and workflows loaded with bounded truncation.',
      tone: 'warning',
    });
  });

  it('does not invoke the bridge on an unsupported page', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    const fetchSummary = vi.fn(async () => ({ ok: true as const, data: makeSummary() }));

    await renderRecordScriptWorkflowPanel(container, helpers, fetchSummary, {
      url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79',
    });

    expect(fetchSummary).not.toHaveBeenCalled();
    expect(container.textContent).toContain('only on record view pages');
    expect(helpers.setBusy).not.toHaveBeenCalled();
  });

  it('rejects a mismatched record identity after the lookup', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    const fetchSummary = vi.fn(async () => ({
      ok: true as const,
      data: { ...makeSummary(), recordId: '9999' },
    }));

    await renderRecordScriptWorkflowPanel(container, helpers, fetchSummary);

    expect(container.textContent).toContain('different record identity');
    expect(container.querySelector('button')?.textContent).toBe('Retry');
    expect(helpers.setStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' }));
  });

  it('shows retry only when the auto-load fails', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    const fetchSummary = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Bridge unavailable' })
      .mockResolvedValueOnce({ ok: true, data: makeSummary() });

    await renderRecordScriptWorkflowPanel(container, helpers, fetchSummary);

    expect(container.textContent).toContain('Could not load scripts and workflows: Bridge unavailable');
    const retry = container.querySelector<HTMLButtonElement>('button')!;
    expect(retry.textContent).toBe('Retry');

    retry.click();
    await flush();
    await flush();

    expect(fetchSummary).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Sales Order UE');
    expect(container.textContent).not.toContain('Retry');
  });

  it('retains Classic/Redwood support and limits Next evidence to embedded Classic records', () => {
    expect(recordScriptWorkflowViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'limited',
    });
    expect(recordScriptWorkflowViewerManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('qualifies embedded Classic content and renders the summary only in the panel document', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    contentDocument.body.innerHTML = '<div id="record-body">Sales Order</div>';
    const panel = panelDocument.createElement('section');
    panelDocument.body.append(panel);
    const helpers = makeHelpers();
    const adapter = resolveNetSuiteUiAdapter(document);

    await renderRecordScriptWorkflowPanel(
      panel,
      helpers,
      vi.fn(async () => ({ ok: true as const, data: makeSummary() })),
      {
        getCurrentUrl: () => BASE_URL,
        root: adapter.contentDocument,
        url: BASE_URL,
      },
    );

    expect(panel.textContent).toContain('Approval Workflow');
    expect(panel.textContent).toContain('Sales Order UE');
    expect(contentDocument.querySelector('table')).toBeNull();
    expect(document.querySelector('table')).toBeNull();
    expect(helpers.setStatus).toHaveBeenCalledWith({ text: 'Scripts and workflows loaded.', tone: 'success' });
  });
});
