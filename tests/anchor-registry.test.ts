// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultNetSuiteAnchorRegistry } from '../src/platform/netsuite/anchor-registry';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const RECORD_URL = 'https://1234567.app.netsuite.com/app/common/entity/custjob.nl?id=100';
const SEARCH_URL = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42';

afterEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>';
  delete (window as any).NS;
});

describe('NetSuite anchor registry clean-room extension', () => {
  it('resolves record.sublists with header, actions, and container variants', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div id="sublist_container" class="uir-machine-table-container">
          <div class="uir-machine-button-row">
            <button type="button">New Line</button>
          </div>
          <table class="uir-machine-table">
            <thead>
              <tr class="uir-machine-headerrow"><th>Item</th><th>Qty</th></tr>
            </thead>
          </table>
        </div>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const resolution = registry.resolve('record.sublists', context);
    expect(resolution.status).toBe('available');
    expect(resolution.variant).toBe('header');
    expect(resolution.element?.tagName).toBe('TR');

    // Test container variant in isolation
    document.querySelector('.uir-machine-headerrow')!.remove();
    document.querySelector('.uir-machine-button-row')!.remove();
    const containerRes = registry.resolve('record.sublists', context);
    expect(containerRes.status).toBe('available');
    expect(containerRes.variant).toBe('container');
    expect(containerRes.element?.id).toBe('sublist_container');

    // Test actions variant in isolation
    document.querySelector('.uir-machine-table-container')!.classList.remove('uir-machine-table-container');
    const actionsRow = document.createElement('div');
    actionsRow.className = 'uir-machine-button-row';
    document.body.appendChild(actionsRow);
    const actionsRes = registry.resolve('record.sublists', context);
    expect(actionsRes.status).toBe('available');
    expect(actionsRes.variant).toBe('actions');
    expect(actionsRes.element).toBe(actionsRow);
  });

  it('resolves record.tabs with tab-list and subtabs variants', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <ul class="uir-tab-list">
          <li class="formtabtext">Main</li>
        </ul>
        <div class="formsubtabtext">Sub Items</div>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const tabListRes = registry.resolve('record.tabs', context);
    expect(tabListRes.status).toBe('available');
    expect(tabListRes.variant).toBe('tabs');
    expect(tabListRes.element?.className).toBe('uir-tab-list');

    // Test subtabs variant when main tabs are not present
    document.querySelector('.uir-tab-list')!.remove();
    const subtabsRes = registry.resolve('record.tabs', context);
    expect(subtabsRes.status).toBe('available');
    expect(subtabsRes.variant).toBe('subtabs');
    expect(subtabsRes.element?.className).toBe('formsubtabtext');
  });

  it('resolves field.label with .uir-label > span and [data-field-name]', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-label"><span id="companyname_fs_lbl">Company Name</span></div>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const labelRes = registry.resolve('field.label', context);
    expect(labelRes.status).toBe('available');
    expect(labelRes.variant).toBe('field-label');
    expect(labelRes.element?.id).toBe('companyname_fs_lbl');

    // Test with data-field-name
    document.body.innerHTML = '<label data-field-name="subsidiary">Subsidiary</label>';
    const dataFieldRes = registry.resolve('field.label', context);
    expect(dataFieldRes.status).toBe('available');
    expect(dataFieldRes.variant).toBe('field-label');
    expect(dataFieldRes.element?.getAttribute('data-field-name')).toBe('subsidiary');
  });

  it('resolves search.results on saved-search results pages', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-button-bar">
          <button type="button">Edit Search</button>
        </div>
        <table id="div__bodytab" class="uir-list-table">
          <thead><tr><th>Entity</th></tr></thead>
          <tbody><tr><td>Customer 1</td></tr></tbody>
        </table>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: SEARCH_URL });

    const resultsRes = registry.resolve('search.results', context);
    expect(resultsRes.status).toBe('available');
    expect(resultsRes.variant).toBe('toolbar');
    expect(resultsRes.element?.className).toBe('uir-button-bar');
  });

  it('rejects record anchors on non-record page types', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-machine-table-container"></div>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: SEARCH_URL });

    expect(registry.resolve('record.sublists', context).status).toBe('unsupported');
    expect(registry.resolve('record.tabs', context).status).toBe('unsupported');
    expect(registry.resolve('record.actions.primary', context).status).toBe('unsupported');
    expect(registry.resolve('record.actions.secondary', context).status).toBe('unsupported');
    expect(registry.resolve('record.breadcrumb', context).status).toBe('unsupported');
  });

  it('resolves record.actions.primary across classic, redwood, and next UI', () => {
    // Classic
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <input id="submitter" type="button" value="Save" />
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const primaryClassic = registry.resolve('record.actions.primary', context);
    expect(primaryClassic.status).toBe('available');
    expect(primaryClassic.variant).toBe('classic-primary-action');
    expect(primaryClassic.element?.id).toBe('submitter');

    // Redwood
    document.documentElement.innerHTML = `
      <body data-page-theme="redwood">
        <button class="uir-button" data-button-type="primary">Save</button>
      </body>
    `;
    const redwoodContext = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });
    const primaryRedwood = registry.resolve('record.actions.primary', redwoodContext);
    expect(primaryRedwood.status).toBe('available');
    expect(primaryRedwood.variant).toBe('redwood-primary-action');
  });

  it('resolves record.actions.secondary and record.breadcrumb', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-page-title-firstline">Customer &gt; Acme Corp</div>
        <input id="secondarysubmitter" type="button" value="Save" />
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const breadcrumbRes = registry.resolve('record.breadcrumb', context);
    expect(breadcrumbRes.status).toBe('available');
    expect(breadcrumbRes.variant).toBe('classic-breadcrumb');

    const secondaryRes = registry.resolve('record.actions.secondary', context);
    expect(secondaryRes.status).toBe('available');
    expect(secondaryRes.variant).toBe('classic-secondary-action');
  });

  it('resolves page.errors for NetSuite error and alert banners', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-alert-box error">Please enter a value for Entity.</div>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const errorRes = registry.resolve('page.errors', context);
    expect(errorRes.status).toBe('available');
    expect(errorRes.variant).toBe('classic-error');
  });
});

describe('NetSuite native form lifecycle synchronization', () => {
  it('delays field and sublist collection when NS.form.isInited() is false', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <table>
          <tr>
            <td><span id="custbody_ref_fs_lbl_uir_label" class="uir-label">Ref</span></td>
            <td><input id="custbody_ref" value="REF-123" /></td>
          </tr>
        </table>
        <table id="item_splits" class="uir-machine-table">
          <thead>
            <tr class="uir-machine-headerrow"><th id="item_col">Item</th></tr>
          </thead>
        </table>
      </body>
    `;

    let inited = false;
    const listeners = new Map<string, Array<() => void>>();
    (window as any).NS = {
      form: { isInited: vi.fn(() => inited) },
      event: {
        type: { FORM_INITED: 'form_inited' },
        once: vi.fn((type: string, cb: () => void) => {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type)!.push(cb);
        }),
        off: vi.fn((type: string, cb: () => void) => {
          const list = listeners.get(type);
          if (list) {
            const idx = list.indexOf(cb);
            if (idx >= 0) list.splice(idx, 1);
          }
        }),
      },
    };

    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.isFormInited()).toBe(false);

    // Results are pending while form is not inited
    const fieldsRes = adapter.collectFieldsResult();
    expect(fieldsRes.status).toBe('pending');
    expect(fieldsRes.items).toEqual([]);

    const sublistsRes = adapter.collectSublistsResult();
    expect(sublistsRes.status).toBe('pending');
    expect(sublistsRes.items).toEqual([]);

    // Anchors are also pending
    const registry = createDefaultNetSuiteAnchorRegistry();
    const getContext = () => resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });
    expect(registry.resolve('record.sublists', getContext()).status).toBe('pending');

    // Simulate NetSuite FORM_INITED event firing
    inited = true;
    for (const cb of listeners.get('form_inited') ?? []) cb();

    expect(adapter.isFormInited()).toBe(true);
    expect(adapter.collectFields().map((f) => f.id)).toEqual(['custbody_ref']);
    expect(adapter.collectSublists().map((s) => s.id)).toEqual(['item']);
    expect(registry.resolve('record.sublists', getContext()).status).toBe('available');
  });

  it('waits for FORM_INITED event asynchronously in waitForFormInited and registry.waitFor', async () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <div class="uir-machine-table-container">
          <table class="uir-machine-table">
            <thead>
              <tr class="uir-machine-headerrow"><th>Item</th></tr>
            </thead>
          </table>
        </div>
      </body>
    `;

    let inited = false;
    const listeners = new Map<string, Array<() => void>>();
    (window as any).NS = {
      form: { isInited: vi.fn(() => inited) },
      event: {
        type: { FORM_INITED: 'form_inited' },
        once: vi.fn((type: string, cb: () => void) => {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type)!.push(cb);
        }),
      },
    };

    const adapter = resolveNetSuiteUiAdapter(document);
    const registry = createDefaultNetSuiteAnchorRegistry();
    const getContext = () => resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    const adapterWait = adapter.waitForFormInited({ timeoutMs: 500 });
    const anchorWait = registry.waitFor('record.sublists', getContext, { timeoutMs: 500 });

    expect(adapter.isFormInited()).toBe(false);

    // Trigger FORM_INITED
    inited = true;
    const callbacks = listeners.get('form_inited') ?? [];
    for (const cb of callbacks) cb();

    const adapterResult = await adapterWait;
    expect(adapterResult).toBe(true);

    const anchorResult = await anchorWait;
    expect(anchorResult.status).toBe('available');
    expect(anchorResult.variant).toBe('header');
  });

  it('gracefully degrades when window.NS is not defined', async () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="classic">
        <span id="field_fs_lbl_uir_label" class="uir-label">Field</span>
      </body>
    `;

    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.isFormInited()).toBe(true);
    await expect(adapter.waitForFormInited()).resolves.toBe(true);

    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });
    expect(registry.resolve('field.label', context).status).toBe('available');
  });
});

describe('NetSuite Next UI anchor resolution', () => {
  it('resolves Next UI anchors across sublists, tabs, labels, actions, and search', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="next" class="ns-ui-host-body">
        <main data-ns-next-ui>
          <div data-automation-id="page-title">Sales Order #12345</div>
          <div data-automation-id="header-actions">
            <button data-automation-id="header-action-save" class="oj-button-primary">Save</button>
          </div>
          <oj-form-layout>
            <oj-label data-automation-id="field-label-customer">Customer</oj-label>
            <input id="customer" value="Acme" />
          </oj-form-layout>
          <oj-tab-bar data-automation-id="tab-bar">
            <div class="oj-tabbar-item">Items</div>
          </oj-tab-bar>
          <oj-table data-automation-id="sublist-items" class="oj-table-container">
            <table class="oj-table-element">
              <thead class="oj-table-header">
                <tr class="oj-table-header-row">
                  <th class="oj-table-column-header-cell">Item</th>
                </tr>
              </thead>
            </table>
          </oj-table>
          <div data-automation-id="sublist-toolbar">
            <button type="button">Add Item</button>
          </div>
          <footer class="oj-footer">
            <div data-automation-id="footer-actions">
              <button data-automation-id="footer-save">Save</button>
            </div>
          </footer>
        </main>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: RECORD_URL });

    expect(registry.resolve('page.content', context).variant).toBe('next-main');
    expect(registry.resolve('record.title', context).variant).toBe('next-title');
    expect(registry.resolve('record.actions', context).variant).toBe('next-actions');
    expect(registry.resolve('record.actions.primary', context).variant).toBe('next-primary-action');
    expect(registry.resolve('record.actions.secondary', context).variant).toBe('next-secondary-action');
    expect(registry.resolve('field.label', context).variant).toBe('next-field-label');
    expect(registry.resolve('record.tabs', context).variant).toBe('next-tabs');
    expect(registry.resolve('record.sublists', context).variant).toBe('next-header');
  });

  it('resolves Next UI search editor and results anchors', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="next" class="ns-ui-host-body">
        <main data-ns-next-ui>
          <div data-automation-id="search-results-toolbar">
            <oj-toolbar data-automation-id="search-actions"></oj-toolbar>
          </div>
          <oj-table data-automation-id="search-results-table"></oj-table>
          <oj-form-layout data-automation-id="search-editor"></oj-form-layout>
        </main>
      </body>
    `;
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: SEARCH_URL });

    expect(registry.resolve('search.editor', context).variant).toBe('next-search-form');
    expect(registry.resolve('search.results', context).variant).toBe('next-results-toolbar');
  });
});

