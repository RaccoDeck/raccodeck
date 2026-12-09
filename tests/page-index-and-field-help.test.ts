// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWorkbench } from '../src/core/ui-kit/workbench';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { collectNetSuiteFields } from '../src/core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { advancedFieldHelpPanelManifest } from '../src/modules/advanced-field-help-panel/module.manifest';
import {
  attachAdvancedFieldHelpEnhancer,
  collectAdvancedFieldHelpRows,
  detachAdvancedFieldHelpEnhancer,
  loadCustomFieldRelations,
  parseCustomFieldRelations,
  qualifyAdvancedFieldHelpTarget,
  renderAdvancedFieldHelpPanel,
  setAdvancedFieldHelpMandatory,
} from '../src/modules/advanced-field-help-panel/module.entry';
import { pageLocalIndexManifest } from '../src/modules/page-local-index/module.manifest';
import {
  collectPageLocalIndex,
  PAGE_INDEX_BUTTON_LIMIT,
  PAGE_INDEX_VALUE_LENGTH_LIMIT,
  renderPageLocalIndexPanel,
} from '../src/modules/page-local-index/module.entry';

vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(() => Promise.resolve({ ok: false, error: 'Page bridge not mocked.' })),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({
  runRecordWriteOperation: vi.fn(() => Promise.resolve({ ok: false, error: 'Write runner not mocked.' })),
}));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(() => Promise.resolve(undefined)),
  completeHighRiskAction: vi.fn(() => Promise.resolve(undefined)),
}));

function advancedFieldHelpSurface(host: HTMLElement | null | undefined): ShadowRoot | undefined {
  return host?.shadowRoot ?? undefined;
}

describe('local page index and advanced field help', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333&e=T',
    );
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      text: async () => '',
    })));
    vi.mocked(runPageBridgeCommand).mockResolvedValue({ ok: false, error: 'Page bridge not mocked.' });
    vi.mocked(runRecordWriteOperation).mockResolvedValue({ ok: false, error: 'Write runner not mocked.' });
    vi.mocked(beginHighRiskAction).mockImplementation(async input => createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: 'Intent recorded; execution pending.' }));
    vi.mocked(completeHighRiskAction).mockImplementation(async (intent, outcome) => createHighRiskAuditEntryV2({
      actionId: intent.actionId, featureId: intent.featureId, id: intent.id, operation: intent.operation, pageUrl: intent.pageUrl,
      target: intent.targetLabel, targetUrl: intent.targetUrl, role: intent.role, riskLevel: intent.riskLevel,
      status: outcome.status, result: outcome.result, safeguards: outcome.safeguards ?? intent.safeguards,
    }));
  });

  afterEach(() => {
    detachAdvancedFieldHelpEnhancer();
    vi.mocked(openWorkbench).mockClear();
    vi.mocked(runPageBridgeCommand).mockReset();
    vi.mocked(runRecordWriteOperation).mockReset();
    vi.mocked(beginHighRiskAction).mockReset();
    vi.mocked(completeHighRiskAction).mockReset();
    vi.unstubAllGlobals();
    document.documentElement.innerHTML = '';
  });

  it('indexes visible fields, sublists, buttons, tabs, and links', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Memo">
        <span id="memo_fs_lbl">Memo</span><textarea id="memo">Text</textarea>
      </div>
      <table id="item_splits"><thead><tr><th>Item</th></tr></thead><tbody><tr><td>Widget</td></tr></tbody></table>
      <button id="save">Save</button>
      <a id="systemnotes_lnk" href="#systemnotes">System Notes</a>
      <a href="/app/common/entity/custjob.nl?id=312">Customer</a>
    `;

    const index = collectPageLocalIndex(document);

    expect(index.some((item) => item.kind === 'field' && item.id === 'memo')).toBe(true);
    expect(index.some((item) => item.kind === 'sublist' && item.id === 'item')).toBe(true);
    expect(index.some((item) => item.kind === 'button' && item.label === 'Save')).toBe(true);
    expect(index.some((item) => item.kind === 'tab' && item.label === 'System Notes')).toBe(true);
    expect(index.some((item) => item.kind === 'link' && item.label === 'Customer')).toBe(true);
  });

  it('bounds large Next command collections and excludes RaccoDeck-owned controls', () => {
    const owned = document.createElement('div');
    owned.setAttribute('data-nsp-workbench-host', '');
    owned.innerHTML = '<button id="owned-command">Owned command</button>';
    document.body.append(owned);
    for (let index = 0; index < PAGE_INDEX_BUTTON_LIMIT + 1; index += 1) {
      const button = document.createElement('button');
      button.id = `command-${index}`;
      button.textContent = index === 0 ? 'x'.repeat(PAGE_INDEX_VALUE_LENGTH_LIMIT + 25) : `Command ${index}`;
      document.body.append(button);
    }

    const index = collectPageLocalIndex(
      document,
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    );
    const buttons = index.filter((item) => item.kind === 'button');

    expect(buttons).toHaveLength(PAGE_INDEX_BUTTON_LIMIT - 1);
    expect(buttons.some((item) => item.id === 'owned-command')).toBe(false);
    expect(buttons.find((item) => item.id === 'command-0')?.label).toHaveLength(PAGE_INDEX_VALUE_LENGTH_LIMIT);
  });

  it('excludes the SVG-only Field Finder launcher inside a native filter wrapper without changing native items', () => {
    document.body.innerHTML = `
      <div id="filters_filterfilter_fs" class="uir-field-wrapper">
        <label for="inpt_filterfilter_3">Filter</label><input id="inpt_filterfilter_3" value="Amount">
        <button type="button" class="nsp-field-finder-launcher" aria-label="Open Field Finder"
          data-nsp-field-finder-launcher="1" data-nsp-field-finder-target="inpt_filterfilter_3"
          data-nsp-field-finder-version="2026.10.23.19"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6"/></svg></button>
        <button id="native-finder" type="button" aria-label="Open Field Finder"></button>
      </div>
      <table id="item_splits" aria-label="Items"><tr><th>Item</th></tr><tr><td>Widget</td></tr></table>
      <a id="systemnotes_lnk" href="#systemnotes">System Notes</a>
      <a id="customer" href="/app/common/entity/custjob.nl?id=312">Customer</a>`;
    const nativeInput = document.querySelector<HTMLInputElement>('#inpt_filterfilter_3')!;
    const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!;
    expect(launcher.id).toBe('');
    expect(launcher.name).toBe('');
    let events = 0;
    for (const type of ['input', 'change', 'click', 'submit']) {
      document.body.addEventListener(type, () => events++);
    }
    const html = document.body.innerHTML;

    const index = collectPageLocalIndex(document);

    expect(index.filter(item => item.kind === 'button')).toEqual([
      { kind: 'button', id: 'native-finder', label: 'Open Field Finder' },
    ]);
    expect(index.filter(item => item.kind === 'field')).toEqual([
      { kind: 'field', id: 'inpt_filterfilter_3', label: 'Filter', value: 'Amount' },
    ]);
    expect(index.filter(item => item.kind === 'sublist')).toEqual([
      { kind: 'sublist', id: 'item', label: 'Items', value: '1 rows, 1 columns' },
    ]);
    expect(index.filter(item => item.kind === 'tab')).toEqual([
      { kind: 'tab', id: 'systemnotes_lnk', label: 'System Notes', href: `${location.href.split('#')[0]}#systemnotes` },
    ]);
    expect(index.filter(item => item.kind === 'link')).toEqual([
      { kind: 'link', id: 'customer', label: 'Customer', href: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' },
      { kind: 'link', id: 'systemnotes_lnk', label: 'System Notes', href: `${location.href.split('#')[0]}#systemnotes` },
    ]);
    expect(document.body.innerHTML).toBe(html);
    expect(document.getElementById('inpt_filterfilter_3')).toBe(nativeInput);
    expect(nativeInput.value).toBe('Amount');
    expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBe(launcher);
    expect(events).toBe(0);
  });

  it('indexes the Next content document and renders only in the workbench document', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <div data-nsps-type="field" data-nsps-label="Memo"><label for="memo">Memo</label><input id="memo" value="Next memo"></div>
      <button id="print">Print</button>
      <a href="/next/customer/42">Customer</a>`;
    const panel = panelDocument.createElement('section');
    panelDocument.body.append(panel);

    renderPageLocalIndexPanel(panel, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(panel.textContent).toContain('Memo');
    expect(panel.textContent).toContain('Print');
    expect(panel.textContent).toContain('Customer');
    expect(panel.querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(3);
    expect(contentDocument.querySelector('table')).toBeNull();
    expect(document.querySelector('table')).toBeNull();
  });

  it('collects native field help markers without opening help popups', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Description">
        <span id="description_fs_lbl">
          <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'description', this, 'account')">Description</a>
        </span>
        <textarea id="description">Text</textarea>
      </div>
    `;

    const rows = collectAdvancedFieldHelpRows(document);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fieldId: 'description',
      fieldKind: 'textarea',
      hasNativeHelp: true,
      recordHint: 'account',
      source: 'native',
    });
  });

  it('does not treat a RaccoDeck control inside a field wrapper as native Field Help', async () => {
    const { findHelpMarkerFromClick } = await import('../src/modules/advanced-field-help-panel/module.entry');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Content">
        <span id="mchardata_fs_lbl">
          <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'mchardata', this, 'file')">Content</a>
        </span>
        <div id="nsp-file-cabinet-editor-panel" class="nsp-file-cabinet-editor-panel">
          <button type="button">Refresh modules</button>
        </div>
      </div>
    `;

    const button = document.querySelector('button');
    if (!button) throw new Error('Missing RaccoDeck control fixture');
    let resolvedMarker: HTMLElement | undefined;
    button.addEventListener('click', (event) => {
      resolvedMarker = findHelpMarkerFromClick(event);
    });

    button.click();

    expect(resolvedMarker).toBeUndefined();
  });

  it('does not infer Field Help from an arbitrary rich-field control', async () => {
    const { findHelpMarkerFromClick } = await import('../src/modules/advanced-field-help-panel/module.entry');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Content">
        <span id="mchardata_fs_lbl">
          <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'mchardata', this, 'file')">Content</a>
        </span>
        <div data-widget="Code"><button type="button">Editor action</button></div>
      </div>
    `;

    const button = document.querySelector('button');
    if (!button) throw new Error('Missing rich-field control fixture');
    let resolvedMarker: HTMLElement | undefined;
    button.addEventListener('click', (event) => {
      resolvedMarker = findHelpMarkerFromClick(event);
    });

    button.click();

    expect(resolvedMarker).toBeUndefined();
  });

  it('still resolves a native help control clicked in a field label', async () => {
    const { findHelpMarkerFromClick } = await import('../src/modules/advanced-field-help-panel/module.entry');
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label" id="mchardata_fs_lbl">
          <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'mchardata', this, 'file')">Content</a>
        </span>
      </div>
    `;

    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing field help fixture');
    let resolvedMarker: HTMLElement | undefined;
    help.addEventListener('click', (event) => {
      resolvedMarker = findHelpMarkerFromClick(event);
    });

    help.click();

    expect(resolvedMarker).toBe(help);
  });

  it('detects current NetSuite help markers on the field label itself', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer">
        <span id="entity_fs_lbl" data-ns-tooltip-field="entity" data-ns-record-type="salesorder">Customer</span>
        <input id="entity" value="Acme" />
      </div>
    `;

    const rows = collectAdvancedFieldHelpRows(document);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fieldId: 'entity',
      fieldKind: 'input',
      hasNativeHelp: true,
      recordHint: 'salesorder',
      source: 'native',
    });
  });

  it('detects sibling help markers in the same field wrapper', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="West" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;

    const rows = collectAdvancedFieldHelpRows(document);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fieldId: 'custbody_region',
      fieldKind: 'input',
      hasNativeHelp: true,
      recordHint: 'salesorder',
      source: 'custom',
    });
  });

  it('reads NetSuite edit-mode dropdown display values without dropdown chrome', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer" data-field-type="select" data-field-name="entity">
        <span id="entity_fs_lbl_uir_label" class="uir-label">
          <span id="entity_fs_lbl">Customer</span>
        </span>
        <span class="uir-field" data-nsps-type="field_input" data-field-type="select">
          <span id="entity_fs" data-fieldtype="select" class="uir-field-input nldropdown">
            <input name="inpt_entity" type="text" value="34 Technic" class="dropdownInput textbox" role="combobox" id="inpt_entity_1" title="34 Technic" />
            <span class="ddarrowSpan"><svg><title>More Options</title></svg></span>
          </span>
          <input id="hddn_entity_1" name="entity" type="hidden" value="932" class="nldropdown" />
        </span>
      </div>
    `;

    const field = collectNetSuiteFields(document).find((candidate) => candidate.id === 'entity');

    expect(field).toMatchObject({
      fieldKind: 'select',
      value: '34 Technic',
    });
    expect(field?.value).not.toContain('More Options');
  });

  it('retains definition and identity-bound formula without guessing a source route from a number', () => {
    const relations = parseCustomFieldRelations(
      '<table><tr><td>Transaction Body</td><td><a href="/app/common/custom/bodycustfield.nl?id=91">Project field</a></td><td>custbody_project</td><td>List/Record</td></tr></table>',
      '<record id="91"><scriptid>custbody_project</scriptid><selectrecordtype>123</selectrecordtype><staticlistrecordtype></staticlistrecordtype><isformula>T</isformula><defaultvalue>{customer.entityid}</defaultvalue></record>',
      'custbody_project',
    );

    expect(relations.customField?.href).toContain('/app/common/custom/bodycustfield.nl?id=91');
    expect(relations.fieldType).toBe('List/Record');
    expect(relations.sourceList).toBeUndefined();
    expect(relations.sourceStatus).toBe('unresolved');
    expect(relations.formula).toBe('{customer.entityid}');
  });

  it('fails closed outside the exact authenticated NetSuite application target', () => {
    const currentUrl = location.href;
    expect(qualifyAdvancedFieldHelpTarget(currentUrl)).toEqual(expect.objectContaining({ allowed: true }));

    expect(qualifyAdvancedFieldHelpTarget('http://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333'))
      .toEqual(expect.objectContaining({ allowed: false }));
    expect(qualifyAdvancedFieldHelpTarget('https://example.com/app/accounting/transactions/salesord.nl?id=333'))
      .toEqual(expect.objectContaining({ allowed: false }));

    document.title = 'NetSuite Login';
    expect(qualifyAdvancedFieldHelpTarget(currentUrl)).toEqual(expect.objectContaining({ allowed: false }));
    document.title = '';
  });

  it('loads bounded same-target custom-field relations and rejects response redirects', async () => {
    const definition = '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=91">Project</a></td><td>custbody_project</td><td>List/Record</td></tr></table>';
    const metadata = '<record id="91"><selectrecordtype>123</selectrecordtype></record>';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(definition, { headers: { 'content-type': 'text/html' }, status: 200 }))
      .mockResolvedValueOnce(new Response(metadata, { headers: { 'content-type': 'text/xml' }, status: 200 })));

    await expect(loadCustomFieldRelations('custbody_project', location.href)).resolves.toMatchObject({
      fieldType: 'List/Record',
      definitionStatus: 'resolved', metadataStatus: 'recognized', sourceStatus: 'unresolved',
    });

    const redirected = new Response(definition, { headers: { 'content-type': 'text/html' }, status: 200 });
    Object.defineProperty(redirected, 'url', { value: 'https://example.com/redirected' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(redirected));
    await expect(loadCustomFieldRelations('custbody_project', location.href)).resolves.toMatchObject({ definitionStatus: 'unavailable', metadataStatus: 'not-read' });
  });

  it('aborts an outstanding custom-field relation request during cleanup', async () => {
    let observedSignal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      observedSignal = init?.signal ?? undefined;
      observedSignal?.addEventListener(
        'abort',
        () => reject(new DOMException('aborted', 'AbortError')),
        { once: true },
      );
    })));

    const pending = loadCustomFieldRelations('custbody_project', location.href);
    await Promise.resolve();
    detachAdvancedFieldHelpEnhancer();

    await expect(pending).resolves.toBeUndefined();
    expect(observedSignal?.aborted).toBe(true);
  });

  it('caps the visible Field Help index at 500 fields', () => {
    const fixture = document.createDocumentFragment();
    for (let index = 0; index < 520; index += 1) {
      const wrapper = document.createElement('div');
      wrapper.className = 'uir-field-wrapper';
      wrapper.dataset.nspsLabel = `Field ${index}`;
      const label = document.createElement('span');
      label.id = `custbody_field_${index}_fs_lbl`;
      label.textContent = `Field ${index}`;
      const input = document.createElement('input');
      input.id = `custbody_field_${index}`;
      wrapper.append(label, input);
      fixture.append(wrapper);
    }
    document.body.append(fixture);

    expect(collectAdvancedFieldHelpRows(document)).toHaveLength(500);
  });

  it('renders source and type columns in the advanced field help panel', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="West" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
      <div id="panel"></div>
    `;
    const panel = document.getElementById('panel');
    if (!(panel instanceof HTMLElement)) throw new Error('Missing panel fixture');

    renderAdvancedFieldHelpPanel(panel);

    expect(panel.textContent).toContain('Source');
    expect(panel.textContent).toContain('Type');
    expect(panel.textContent).toContain('custom');
    expect(panel.textContent).toContain('input');
  });

  it('indexes embedded Classic fields while rendering only in the Next panel document', () => {
    const classicUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333&e=T';
    const nextUrl = 'https://td3050000.app.netsuite.com/next/sales-order/333';
    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    document.body.append(classicFrame, panelFrame);
    const contentDocument = classicFrame.contentDocument!;
    Object.defineProperty(contentDocument, 'location', {
      configurable: true,
      value: new URL(classicUrl),
    });
    contentDocument.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="West">
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>`;
    const panelDocument = panelFrame.contentDocument!;
    const panel = panelDocument.createElement('div');
    panelDocument.body.append(panel);

    renderAdvancedFieldHelpPanel(panel, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: nextUrl,
    });

    expect(panel.textContent).toContain('1 fields indexed; 1 expose native field help markers.');
    expect(panel.textContent).toContain('custbody_region');
    expect(panel.querySelector('[data-nsp-advanced-field-help-panel]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-advanced-field-help-panel]')).toBeNull();
  });

  it('acknowledges panel copy immediately and suppresses duplicate clicks', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    let resolveCopy: (() => void) | undefined;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <label id="custbody_region_fs_lbl" for="custbody_region">Region</label>
        <input id="custbody_region" value="West" />
      </div>
      <div id="panel"></div>
    `;
    const panel = document.getElementById('panel') as HTMLElement;

    try {
      renderAdvancedFieldHelpPanel(panel);
      const copy = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Copy JSON');
      copy?.click();
      copy?.click();

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(copy?.getAttribute('aria-busy')).toBe('true');
      expect(panel.textContent).toContain('Copying Field Help JSON');

      resolveCopy?.();
      await vi.waitFor(() => expect(copy?.getAttribute('aria-busy')).toBeNull());
      expect(copy?.getAttribute('aria-busy')).toBeNull();
      expect(panel.textContent).toContain('Field Help JSON copied.');
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('adds advanced field help actions when native field help is opened', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({ ok: true, data: {
      fieldId: 'custbody_region', canSetValue: true, options: [], value: 'west', text: 'West',
    } });
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <select id="custbody_region">
          <option value="east">East</option>
          <option value="west" selected>West</option>
        </select>
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_region"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Native Field Help content';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));

    const nativeHelp = document.querySelector<HTMLElement>('.uir-field-help');
    const advancedBlock = nativeHelp?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(document.querySelector('[data-nsp-advanced-field-help-card="1"]')).toBeNull();
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('custbody_region');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('west');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('West');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Transaction body field');

    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Internal ID');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('east');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('East');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('tr.is-current')?.textContent).toContain('west');
    expect(runPageBridgeCommand).toHaveBeenCalledWith('fieldHelpSnapshot', { fieldId: 'custbody_region' }, 4500);

    vi.mocked(runPageBridgeCommand).mockClear();
    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      data: { afterValue: 'east', beforeValue: 'west', capabilityPath: 'nlapi', fieldId: 'custbody_region', kind: 'fieldHelpSetValue', text: 'East', value: 'east' },
      ok: true,
    });
    const eastRow = Array.from(advancedFieldHelpSurface(advancedBlock)?.querySelectorAll<HTMLTableRowElement>('tbody tr') ?? [])
      .find((row) => row.textContent?.includes('east'));
    eastRow?.querySelector<HTMLButtonElement>('button')?.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fieldHelpScopedWrite', mutation: expect.objectContaining({
      beforeValue: 'west',
      fieldId: 'custbody_region',
      kind: 'fieldHelpSetValue',
      text: 'East',
      value: 'east',
      }),
    }), 6000);
    expect(beginHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'set-live-value',
      featureId: 'advanced-field-help-panel',
      operation: 'fieldHelpSetValue',
      riskLevel: 'write',
      target: 'custbody_region',
    }));
    expect(completeHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({ status: 'intent-recorded' }), expect.objectContaining({ status: 'success' }));
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Updated via nlapi');
  });

  it('rebuilds the native field help body into one Redwood popup surface', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Shipping Method">
        <span id="shipmethod_fs_lbl">Shipping Method</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'shipmethod', this, 'salesorder', 'NA')">Shipping Method</a>
        <span id="shipmethod_val">DIRECT (Robert Bury & Co.)</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write(`
        <body>
          <div id="body_div">
            <button>Customize</button>
            <p>Field ID: shipmethod</p>
            <p>Select which type of shipping service to use.</p>
          </div>
        </body>
      `);
      frame?.contentDocument?.close();
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const fieldHelpBody = document.querySelector<HTMLIFrameElement>('#fieldhelp_frame')?.contentDocument?.getElementById('body_div');
    const advancedBlock = fieldHelpBody?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(fieldHelpBody?.children).toHaveLength(1);
    expect(fieldHelpBody?.firstElementChild).toBe(advancedBlock);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh')?.classList.contains('nsp-afh')).toBe(true);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__banner')?.textContent).toContain('Shipping Method');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__script-id')?.textContent).toContain('shipmethod');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__native-help')?.textContent).toContain('Select which type of shipping service');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__native-help')?.textContent).not.toContain('Field ID:');
    const body = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__body');
    const banner = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__banner');
    const dock = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__help-dock');
    expect(banner?.nextElementSibling).toBe(dock);
    expect(dock?.textContent).toContain('Select which type of shipping service');
    expect(body?.contains(dock!)).toBe(false);
    expect(body?.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-overview"]')?.hidden).toBe(false);
    expect(body?.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-help"]')?.hidden).toBe(true);
    expect(body?.querySelector('[data-testid="advanced-field-help-panel-overview"] details')).toBeNull();
    expect(body?.querySelector('[data-testid="advanced-field-help-panel-options"]')).toBeTruthy();
    const styleText = advancedFieldHelpSurface(advancedBlock)
      ?.querySelector('[data-nsp-advanced-field-help-shadow-style]')?.textContent ?? '';
    expect(styleText).toContain('.nsp-afh__body');
    expect(styleText).toContain('overflow: auto');
    expect(styleText).toContain('min-height: 0');
    expect(styleText).toContain('var(--nsp-rds-space-sm)');
    expect(styleText).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('keeps the native Customise action live while removing it from help text', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Custom Project">
        <span id="custbody_project_fs_lbl">Custom Project</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'custbody_project', this, 'salesorder', 'NA')">Custom Project</a>
        <input id="custbody_project" value="" />
      </div>
    `;
    let customizeClicks = 0;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = '<div data-widget="WindowTitleBar">Field Help</div><div data-widget="WindowBody"><iframe id="fieldhelp_frame" srcdoc=""></iframe></div>';
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write('<body><div id="body_div"><button id="native-customize">Customise</button><p>Field ID: custbody_project</p><p>Open this custom field setup.</p></div></body>');
      frame?.contentDocument?.close();
      frame?.contentDocument?.getElementById('native-customize')?.addEventListener('click', () => { customizeClicks += 1; });
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const surface = advancedFieldHelpSurface(document.querySelector<HTMLIFrameElement>('#fieldhelp_frame')
      ?.contentDocument?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]'));
    const customize = surface?.querySelector<HTMLButtonElement>('.nsp-afh__native-action');
    expect(surface?.querySelector('.nsp-afh__help-preview')?.textContent).not.toMatch(/customi[sz]e/i);
    expect(surface?.querySelector('.nsp-afh__native-help')?.textContent).not.toMatch(/customi[sz]e/i);
    expect(customize?.closest('.nsp-afh__native-action-shell')?.querySelector('svg')).toBeTruthy();
    customize?.click();
    expect(customizeClicks).toBe(1);
  });
  it('captures native help text from the full field help iframe before replacing the body', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Location">
        <span id="location_fs_lbl">Location</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'location', this, 'salesorder', 'NA')">Location</a>
        <input id="location" value="6" />
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write(`
        <body>
          <div id="body_div"><p>Field ID: location</p></div>
          <div id="native-help-payload">Choose the warehouse or business location for this transaction.</div>
        </body>
      `);
      frame?.contentDocument?.close();
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const frameDocument = document.querySelector<HTMLIFrameElement>('#fieldhelp_frame')?.contentDocument;
    const advancedBlock = frameDocument?.body?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(frameDocument?.body?.children).toHaveLength(1);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__native-help')?.textContent).toContain('Choose the warehouse');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__native-help')?.textContent).not.toContain('Field ID:');
  });

  it('does not treat the surrounding NetSuite page shell as native field help', async () => {
    let nativeBaselines: Array<{ node: HTMLElement; style: string | null }> = [];
    let originalHelpNodes: Node[] = [];
    document.body.innerHTML = `
      <div id="global-actions">Help Feedback NetSuite Role List Search Activities Transactions Lists Reports Analytics Documents Setup Customization</div>
      <div class="uir-field-wrapper" data-nsps-label="Center Type" data-field-type="select">
        <span id="centertype_fs_lbl">Center Type</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'centertype', this, 'role', 'NA')">Center Type</a>
        <input id="centertype" name="centertype" type="hidden" value="PROJECTCENTER" />
        <span class="uir-field inputreadonly">Project Center</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody" style="height: 28px; margin: 20px; padding: 20px; resize: horizontal;">
          <p>Field ID: centertype</p>
          <p>A role's center type determines the way tasks are organized on tabs.</p>
        </div>
      `;
      document.body.append(modal);
      const body = modal.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
      nativeBaselines = [modal, body].map((node) => ({ node, style: node.getAttribute('style') }));
      originalHelpNodes = Array.from(body.childNodes);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    const nativeHelpText = advancedFieldHelpSurface(advancedBlock)?.querySelector('.nsp-afh__native-help')?.textContent ?? '';
    expect(nativeHelpText).toContain('center type determines');
    expect(nativeHelpText).not.toContain('Activities Transactions');
    expect(nativeHelpText).not.toContain('NetSuite Role List Search');
    const modal = document.querySelector<HTMLElement>('[data-widget="Modal"]')!;
    const body = modal.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
    const marker = 'data-nsp-advanced-field-help-native-container';
    expect(modal.querySelector('iframe')).toBeNull();
    expect(modal.getAttribute(marker)).toBe('');
    expect(body.getAttribute(marker)).toBe('content');
    expect(advancedBlock?.parentElement).toBe(body);
    expect(modal.querySelector('[data-widget="WindowTitleBar"]')?.textContent).toBe('Field Help');
    expect(modal.style.resize).toBe('both');
    expect(body.style.resize).toBe('none');
    expect(body.style.height).toBe('var(--nsp-afh-available-height)');
    expect(Number.parseFloat(body.style.getPropertyValue('--nsp-afh-available-height'))).toBeGreaterThan(0);
    expect(body.style.margin).toBe('0px');
    expect(body.style.padding).toBe('0px');

    detachAdvancedFieldHelpEnhancer();

    for (const { node, style } of nativeBaselines) {
      expect(node.getAttribute('style')).toBe(style);
      expect(node.hasAttribute(marker)).toBe(false);
    }
    expect(Array.from(body.childNodes)).toEqual(originalHelpNodes);
    originalHelpNodes.forEach((node, index) => expect(body.childNodes[index]).toBe(node));
    expect(document.querySelector('[data-nsp-native-bridge="advanced-field-help-native-container"]')).toBeNull();
    expect(document.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
  });

  it('shows visible text for hidden select fields and explains unavailable options in view mode', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Centre Type" data-field-type="select" data-field-name="centertype" data-mode="view">
        <span id="centertype_lbl_uir_label" class="uir-label">
          <span id="centertype_lbl">
            <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'centertype', this, 'role', 'NA')">Centre Type</a>
          </span>
        </span>
        <input name="centertype" id="centertype" type="hidden" value="PROJECTCENTER" />
        <span class="uir-field inputreadonly">Project Center</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Field ID: centertype A role center type controls tabs.';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    const rows = Array.from(advancedFieldHelpSurface(advancedBlock)?.querySelectorAll<HTMLElement>('.nsp-afh__field-row') ?? [])
      .map((row) => row.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows.some((row) => row?.includes('Value') && row.includes('PROJECTCENTER'))).toBe(true);
    expect(rows.some((row) => row?.includes('Text') && row.includes('Project Center'))).toBe(true);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__options')?.hidden).toBe(false);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__options-empty')?.hidden).toBe(false);
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Select options are not exposed by this NetSuite page mode.');
  });

  it('renders select options returned by the page dropdown runtime fallback', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'shipmethod',
        options: [
          { text: 'Delivery Truck', value: '74' },
          { text: 'Direct', value: '31576' },
          { text: 'Pickup', value: '11093' },
          { text: 'Third Party', value: '41790' },
          { text: 'Freight Collect', value: '42001' },
          { text: 'Customer Carrier', value: '42002' },
          { text: 'Courier', value: '42003' },
          { text: 'Air', value: '42004' },
          { text: 'Ground', value: '42005' },
          { text: 'Warehouse Pickup', value: '42006' },
          { text: 'Drop Ship', value: '42007' },
          { text: 'White Glove', value: '42008' },
        ],
        recordType: 'salesorder',
        required: true,
        text: 'Direct',
        value: '31576',
      },
      ok: true,
    });
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Shipping Method">
        <span id="shipmethod_fs_lbl">Shipping Method</span>
        <input id="shipmethod" value="31576" />
        <button data-help-field="shipmethod" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="shipmethod"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Field ID: shipmethod Select a shipping method.';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__options')?.hidden).toBe(false);
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__options-scroll')).toBeTruthy();
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Delivery Truck');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('31576');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('White Glove');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('tr.is-current')?.textContent).toContain('Direct');
    const styleText = advancedFieldHelpSurface(advancedBlock)?.querySelector('[data-nsp-advanced-field-help-shadow-style]')?.textContent ?? '';
    expect(styleText).toContain('.nsp-afh__options-scroll { overflow-x: auto; overflow-y: hidden;');
    expect(styleText).toContain('.nsp-afh__options th { background: var(--nsp-rds-surface-subtle);');
    const mandatoryToggle = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('[data-testid="advanced-field-help-set-mandatory"]');
    const disabledToggle = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('[data-testid="advanced-field-help-set-disabled"]');
    expect(mandatoryToggle?.closest('.nsp-afh__flag-bar')).toBe(disabledToggle?.closest('.nsp-afh__flag-bar'));
    expect(mandatoryToggle?.textContent?.replace(/\s+/g, '')).toBe('MandatoryTF');
    expect(disabledToggle?.textContent?.replace(/\s+/g, '')).toBe('DisabledTF');
    expect(mandatoryToggle?.querySelector('[aria-pressed="true"]')?.textContent).toBe('T');
    expect(disabledToggle?.querySelector('[aria-pressed="true"]')?.textContent).toBe('F');

    const optionsSearch = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLInputElement>('.nsp-afh__options-search');
    expect(optionsSearch).toBeTruthy();
    const optionsCount = advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLElement>('.nsp-afh__options-count');
    expect(optionsCount?.textContent).toBe('12 options');

    optionsSearch!.value = 'Glove';
    optionsSearch!.dispatchEvent(new Event('input'));
    expect(optionsCount?.textContent).toBe('1 of 12');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('White Glove');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).not.toContain('Delivery Truck');
  });

  it('reads complete details without exposing mutation controls in View mode', async () => {
    (window as any).happyDOM?.setURL('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333');
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'custbody_view_field',
        options: [],
        recordType: 'salesorder',
        required: true,
        text: 'Runtime View Text',
        value: 'runtime-view-id',
      },
      ok: true,
    });

    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="View Field">
        <span id="custbody_view_field_fs_lbl">View Field</span>
        <span id="custbody_view_field_val">Initial View Value</span>
        <button data-help-field="custbody_view_field" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_view_field"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Field ID: custbody_view_field Custom view field.';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    const surface = advancedFieldHelpSurface(advancedBlock);
    const overview = surface?.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-overview"]');
    await vi.waitFor(() => expect(surface?.textContent).toContain('runtime-view-id'));
    expect(overview?.hidden).toBe(false);
    expect(overview?.querySelector('.nsp-afh__field-list')?.textContent).toContain('Custom field');
    expect(surface?.querySelector('.nsp-afh__current-value')?.textContent).toContain('runtime-view-id');
    expect(surface?.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-actions"]')?.hidden).toBe(false);
    expect(surface?.querySelector('[data-testid="advanced-field-help-view-edit"]')).toBeTruthy();
    expect(surface?.querySelector('.nsp-afh__status')?.textContent).toMatch(/read-only/i);
    expect(runPageBridgeCommand).toHaveBeenCalledWith('fieldHelpSnapshot', { fieldId: 'custbody_view_field' }, 4500);
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('updates mandatory and disabled state from the Redwood popup when NetSuite exposes setters', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'custbody_region',
        options: [],
        required: false,
        text: 'West',
        value: 'west',
      },
      ok: true,
    });
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="west" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_region"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Native Field Help content';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      data: { beforeRequired: false, capabilityPath: 'nlapi', fieldId: 'custbody_region', kind: 'fieldHelpSetMandatory', required: true },
      ok: true,
    });
    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-mandatory-true"]')?.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fieldHelpScopedWrite', mutation: expect.objectContaining({
      beforeRequired: false,
      fieldId: 'custbody_region',
      kind: 'fieldHelpSetMandatory',
      required: true,
      }),
    }), 4500);
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Mandatory state updated via nlapi');

    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      data: { beforeDisabled: false, capabilityPath: 'nlapi', disabled: true, fieldId: 'custbody_region', kind: 'fieldHelpSetDisabled' },
      ok: true,
    });
    advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-disabled-true"]')?.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fieldHelpScopedWrite', mutation: expect.objectContaining({
      beforeDisabled: false,
      disabled: true,
      fieldId: 'custbody_region',
      kind: 'fieldHelpSetDisabled',
      }),
    }), 4500);
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Disabled state updated via nlapi');
  });

  it('does not render a per-operation confirmation and runs the typed field operation once', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'custbody_region',
        options: [],
        required: false,
        text: 'West',
        value: 'west',
      },
      ok: true,
    });
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="west" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_region"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const nativeHelp = document.createElement('div');
      nativeHelp.className = 'uir-field-help';
      nativeHelp.textContent = 'Native Field Help content';
      document.body.append(nativeHelp);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      data: { beforeRequired: false, capabilityPath: 'nlapi', fieldId: 'custbody_region', kind: 'fieldHelpSetMandatory', required: true },
      ok: true,
    });
    const advancedBlock = document.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('[data-testid="advanced-field-help-confirmation"]')).toBeNull();
    expect(advancedFieldHelpSurface(advancedBlock)?.querySelector('[data-testid="advanced-field-help-confirmation-phrase"]')).toBeNull();
    advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-mandatory-true"]')?.click();
    advancedFieldHelpSurface(advancedBlock)?.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-mandatory-false"]')?.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fieldHelpScopedWrite', mutation: expect.objectContaining({
      fieldId: 'custbody_region',
      kind: 'fieldHelpSetMandatory',
      required: true,
      }),
    }), 4500);
    expect(runRecordWriteOperation).toHaveBeenCalledTimes(1);
    expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.not.objectContaining({ confirmation: expect.anything() }), 4500);
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Mandatory state updated via nlapi');
  });

  it('writes and audits Advanced Field Help changes without a Power Mode gate', async () => {
    document.body.innerHTML = '<span data-role-name="Custom Field Administrator">Custom Field Administrator</span><input id="custbody_region" value="west">';
    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      data: { beforeRequired: false, capabilityPath: 'nlapi', fieldId: 'custbody_region', kind: 'fieldHelpSetMandatory', required: true },
      ok: true,
    });

    const result = await setAdvancedFieldHelpMandatory('custbody_region', true, {
      contextUrl: location.href,
    });

    expect(result.ok).toBe(true);
    expect(runRecordWriteOperation).toHaveBeenCalled();
    expect(beginHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'set-mandatory',
      featureId: 'advanced-field-help-panel',
      operation: 'fieldHelpSetMandatory',
      riskLevel: 'write',
      role: 'Custom Field Administrator',
      target: 'custbody_region',
    }));
    expect(completeHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({ status: 'intent-recorded' }), expect.objectContaining({ status: 'success' }));
    const highRiskInput = vi.mocked(beginHighRiskAction).mock.calls.at(-1)?.[0];
    expect(highRiskInput?.safeguards.backup).toMatchObject({
      hash: 'not-applicable',
      state: 'not-created',
    });
    expect(highRiskInput?.safeguards.payload).toMatchObject({
      hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      marker: 'field:custbody_region',
    });
    expect(highRiskInput).not.toHaveProperty('confirmationPhrase');
  });

  it('does not mutate when the field-help audit intent cannot be stored', async () => {
    document.body.innerHTML = '<input id="custbody_region" value="west">';
    vi.mocked(beginHighRiskAction).mockRejectedValueOnce(new Error('storage unavailable'));

    const result = await setAdvancedFieldHelpMandatory('custbody_region', true, {
      beforeRequired: false,
      contextUrl: location.href,
    });

    expect(result).toEqual(expect.objectContaining({ ok: false }));
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
    expect(completeHighRiskAction).not.toHaveBeenCalled();
  });

  it('returns the true field-help result when audit finalization fails', async () => {
    document.body.innerHTML = '<input id="custbody_region" value="west">';
    vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
      ok: true,
      data: {
        beforeRequired: false,
        capabilityPath: 'nlapi',
        fieldId: 'custbody_region',
        kind: 'fieldHelpSetMandatory',
        required: true,
      },
    });
    vi.mocked(completeHighRiskAction).mockRejectedValueOnce(new Error('storage unavailable'));

    const result = await setAdvancedFieldHelpMandatory('custbody_region', true, {
      beforeRequired: false,
      contextUrl: location.href,
    });

    expect(result.ok).toBe(true);
    expect(runRecordWriteOperation).toHaveBeenCalledTimes(1);
  });

  it('does not create a second advanced popup while waiting for native field help', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="West" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_region"]');
    if (!help) throw new Error('Missing help fixture');

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));

    expect(document.querySelector('[data-nsp-advanced-field-help-card="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
  });

  it('injects into a generic Redwood popover when native field help has dynamic classes', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Region">
        <span id="custbody_region_fs_lbl">Region</span>
        <input id="custbody_region" value="West" />
        <button data-help-field="custbody_region" data-record-type="salesorder">?</button>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-help-field="custbody_region"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const popover = document.createElement('div');
      popover.setAttribute('data-widget', 'Popover');
      popover.style.height = '120px';
      popover.style.left = '20px';
      popover.style.position = 'absolute';
      popover.style.top = '20px';
      popover.style.width = '300px';
      popover.style.zIndex = '1000';
      popover.textContent = 'Native help body without a stable fieldhelp class.';
      document.body.append(popover);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));

    const popover = document.querySelector<HTMLElement>('[data-widget="Popover"]');
    expect(document.querySelector('[data-nsp-advanced-field-help-card="1"]')).toBeNull();
    expect(advancedFieldHelpSurface(popover?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]'))?.textContent).toContain('custbody_region');
  });

  it('ignores NetSuite summary helper popups when choosing the native field help modal', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Company Name">
        <span id="companyname_fs_lbl">Company Name</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'companyname', this, 'customer', 'NA')">Company Name</a>
        <span id="companyname_val">Technic</span>
      </div>
      <span id="addressbookaddress_helper_popup" class="always-visible field_widget_boxpos uir-summary-field-helper">
        Address summary helper
      </span>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.style.position = 'absolute';
      modal.style.zIndex = '1102';
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write('<body><div id="body_div">Field ID: companyname</div></body>');
      frame?.contentDocument?.close();
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const summaryHelper = document.getElementById('addressbookaddress_helper_popup');
    const frameDocument = document.querySelector<HTMLIFrameElement>('#fieldhelp_frame')?.contentDocument;
    const advancedBlock = frameDocument
      ?.getElementById('body_div')
      ?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(summaryHelper?.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('companyname');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('Technic');
  });

  it('injects into the native Redwood field help body without overflowing the modal root', async () => {
    let nativeBaselines: Array<{ node: HTMLElement; style: string | null }> = [];
    let originalHelpNodes: Node[] = [];
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer">
        <span id="entity_fs_lbl">Customer</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'entity', this, 'salesorder', 'NA')">Customer</a>
        <span id="entity_val">34 Technic</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.setAttribute('style', 'left: 24px; top: 423px; z-index: 1102; height: 235px; width: 420px;');
      modal.innerHTML = `
        <div class="uif1455" style="height: 80px; overflow: hidden;">
          <div data-widget="WindowTitleBar">Field Help</div>
          <div data-widget="WindowBody" style="height: 28px; margin: 20px; overflow: visible; padding: 20px;">
            <iframe id="fieldhelp_frame" srcdoc="" style="left: 20px; margin: 20px; padding: 20px; top: 20px;"></iframe>
          </div>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write('<body style="margin: 12px; padding: 8px;"><div id="body_div" style="height: 160px; max-height: 200px; min-height: 120px; max-width: 420px; resize: horizontal;"><p>Native Field Help content</p></div></body>');
      frame?.contentDocument?.close();
      const frameDocument = frame!.contentDocument!;
      const body = frameDocument.getElementById('body_div')!;
      nativeBaselines = [
        modal,
        modal.querySelector<HTMLElement>('.uif1455')!,
        modal.querySelector<HTMLElement>('[data-widget="WindowBody"]')!,
        frame!,
        frameDocument.documentElement,
        frameDocument.body,
        body,
      ].map((node) => ({ node, style: node.getAttribute('style') }));
      originalHelpNodes = Array.from(body.childNodes);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));

    const modal = document.querySelector<HTMLElement>('[data-widget="Modal"]');
    const nativeShell = modal?.querySelector<HTMLElement>('.uif1455');
    const windowBody = modal?.querySelector<HTMLElement>('[data-widget="WindowBody"]');
    const frame = modal?.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
    const frameDocument = frame?.contentDocument;
    const fieldHelpBody = frameDocument?.getElementById('body_div');
    const advancedBlock = fieldHelpBody?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('entity');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('RaccoDeck');
    expect(windowBody?.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    expect(modal?.children[1]).toBeUndefined();
    expect(Number.parseFloat(modal?.style.height ?? '0')).toBeGreaterThanOrEqual(520);
    expect(Number.parseFloat(modal?.style.height ?? '0')).toBeLessThanOrEqual(680);
    expect(modal?.style.getPropertyValue('min-height')).toBe('min(520px, calc(100vh - 48px))');
    expect(modal?.style.getPropertyValue('resize')).toBe('both');
    expect(windowBody?.style.display).toBe('block');
    expect(windowBody?.style.overflow).toBe('hidden');
    expect(Number.parseFloat(windowBody?.style.height ?? '0')).toBeGreaterThanOrEqual(360);
    expect(Number.parseFloat(frame?.style.height ?? '0')).toBeGreaterThanOrEqual(360);
    expect(frame?.style.height).toBe(windowBody?.style.height);
    expect(frame?.style.left).toBe('0px');
    expect(frame?.style.margin).toBe('0px');
    expect(frame?.style.padding).toBe('0px');
    expect(frame?.style.top).toBe('0px');
    expect(windowBody?.style.margin).toBe('0px');
    expect(windowBody?.style.padding).toBe('0px');
    expect(windowBody?.style.maxHeight).toBe(frame?.style.height);
    expect(nativeShell?.style.overflow).toBe('hidden');
    expect(Number.parseFloat(nativeShell?.style.height ?? '0')).toBeGreaterThan(Number.parseFloat(frame?.style.height ?? '0'));
    const marker = 'data-nsp-advanced-field-help-native-container';
    expect(modal?.getAttribute(marker)).toBe('');
    expect(fieldHelpBody?.getAttribute(marker)).toBe('content');
    expect(fieldHelpBody?.style.height).toBe('var(--nsp-afh-available-height)');
    expect(fieldHelpBody?.style.resize).toBe('none');
    expect(Number.parseFloat(fieldHelpBody?.style.minHeight ?? '')).toBe(0);
    expect(fieldHelpBody?.style.maxHeight).toBe('none');
    expect(fieldHelpBody?.style.width).toBe('100%');
    expect(fieldHelpBody?.style.boxSizing).toBe('border-box');
    expect(fieldHelpBody?.style.margin).toBe('0px');
    expect(fieldHelpBody?.style.padding).toBe('0px');
    for (const element of [frameDocument?.documentElement, frameDocument?.body, fieldHelpBody]) {
      expect(element?.style.getPropertyValue('--nsp-afh-available-height')).toBe(frame?.style.height);
    }

    if (modal && windowBody && frame) {
      modal.style.width = '420px';
      modal.style.height = '235px';
      modal.style.minHeight = '0px';
      modal.style.minWidth = '0px';
      windowBody.style.height = '16px';
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      expect(modal.style.getPropertyValue('min-width')).toBe('min(620px, calc(100vw - 48px))');
      expect(modal.style.getPropertyValue('min-height')).toBe('min(520px, calc(100vh - 48px))');
      expect(modal.style.width).toBe('420px');
      expect(modal.style.height).toBe('235px');
      expect(Number.parseFloat(windowBody.style.height)).toBeGreaterThanOrEqual(360);
      expect(Number.parseFloat(frame.style.height)).toBeGreaterThanOrEqual(360);
      expect(frame.style.height).toBe(windowBody.style.height);
      expect(windowBody.style.maxHeight).toBe(frame.style.height);

      modal.style.width = '900px';
      modal.style.height = '700px';
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      expect(modal.style.width).toBe('900px');
      expect(modal.style.height).toBe('700px');
      expect(Number.parseFloat(frame.style.height)).toBeGreaterThan(600);
      expect(frame.style.height).toBe(windowBody.style.height);
      expect(fieldHelpBody?.style.getPropertyValue('--nsp-afh-available-height')).toBe(frame.style.height);
      expect(fieldHelpBody?.style.height).toBe('var(--nsp-afh-available-height)');
      expect(fieldHelpBody?.getAttribute(marker)).toBe('content');
    }

    detachAdvancedFieldHelpEnhancer();

    expect(document.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    expect(frameDocument?.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    expect(modal?.getAttribute('style')).toBe('left: 24px; top: 423px; z-index: 1102; height: 235px; width: 420px;');
    for (const { node, style } of nativeBaselines) {
      expect(node.getAttribute('style')).toBe(style);
      expect(node.hasAttribute(marker)).toBe(false);
    }
    expect(Array.from(fieldHelpBody!.childNodes)).toEqual(originalHelpNodes);
    originalHelpNodes.forEach((node, index) => expect(fieldHelpBody!.childNodes[index]).toBe(node));
    expect(document.querySelector('[data-nsp-native-bridge="advanced-field-help-native-container"]')).toBeNull();
    expect(frameDocument?.querySelector('[data-nsp-native-bridge="advanced-field-help-native-container"]')).toBeNull();
  });

  it('waits for delayed native field help iframe content instead of injecting into the modal body', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer">
        <span id="entity_fs_lbl">Customer</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'entity', this, 'salesorder', 'NA')">Customer</a>
        <span id="entity_val">34 Technic</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      window.setTimeout(() => {
        frame?.contentDocument?.open();
        frame?.contentDocument?.write('<body><div id="body_div">Native Field Help content loaded later</div></body>');
        frame?.contentDocument?.close();
      }, 80);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 220));

    const modal = document.querySelector<HTMLElement>('[data-widget="Modal"]');
    const windowBody = modal?.querySelector<HTMLElement>('[data-widget="WindowBody"]');
    const frameDocument = modal?.querySelector<HTMLIFrameElement>('#fieldhelp_frame')?.contentDocument;
    const fieldHelpBody = frameDocument?.getElementById('body_div');
    expect(advancedFieldHelpSurface(fieldHelpBody?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]'))?.textContent).toContain('entity');
    expect(windowBody?.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
  });

  it('uses nlFieldHelp metadata when a view-mode field has no direct value id', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer" data-field-type="select" data-field-name="entity">
        <span class="uir-label">
          <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'entity', this, 'salesorder', 'NA')">Customer</a>
        </span>
        <span class="uir-field inputreadonly" aria-labelledby="entity_fs_lbl">
          <span class="inputreadonly uir-field-input"><a href="/app/common/entity/custjob.nl?id=932">34 Technic</a></span>
        </span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
      const frame = modal.querySelector<HTMLIFrameElement>('#fieldhelp_frame');
      frame?.contentDocument?.open();
      frame?.contentDocument?.write('<body><div id="body_div">Native Field Help content</div></body>');
      frame?.contentDocument?.close();
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const frameDocument = document.querySelector<HTMLIFrameElement>('#fieldhelp_frame')?.contentDocument;
    const advancedBlock = frameDocument
      ?.getElementById('body_div')
      ?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('entity');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('34 Technic');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('select');
  });

  it('falls back inside the native modal body when the field help frame is not ready', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Customer">
        <span id="entity_fs_lbl">Customer</span>
        <a data-flh-available="true" onclick="return nlFieldHelp('Field Help', 'entity', this, 'salesorder', 'NA')">Customer</a>
        <span id="entity_val">34 Technic</span>
      </div>
    `;
    const help = document.querySelector<HTMLElement>('[data-flh-available="true"]');
    if (!help) throw new Error('Missing help fixture');
    help.addEventListener('click', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-widget', 'Modal');
      modal.innerHTML = `
        <div data-widget="WindowTitleBar">Field Help</div>
        <div data-widget="WindowBody">
          <iframe id="fieldhelp_frame" srcdoc=""></iframe>
        </div>
      `;
      document.body.append(modal);
    });

    attachAdvancedFieldHelpEnhancer({ url: location.href });
    help.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 1300));

    const windowBody = document.querySelector<HTMLElement>('[data-widget="WindowBody"]');
    const advancedBlock = windowBody?.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('entity');
    expect(advancedFieldHelpSurface(advancedBlock)?.textContent).toContain('34 Technic');
  });

  it('keeps page-index default-off and classifies Advanced Field Help as write-gated', () => {
    expect(pageLocalIndexManifest.defaultEnabled).toBe(false);
    expect(pageLocalIndexManifest.uiSupport).toEqual({
      classic: 'needs-uat', redwood: 'needs-uat', next: 'supported',
    });
    expect(advancedFieldHelpPanelManifest.defaultEnabled).toBe(false);
    expect(pageLocalIndexManifest.riskLevel).toBe('export');
    expect(advancedFieldHelpPanelManifest.riskLevel).toBe('write');
    expect(advancedFieldHelpPanelManifest.netSuiteApis).toEqual(expect.arrayContaining(['nlapi', 'N/currentRecord']));
  });
});
