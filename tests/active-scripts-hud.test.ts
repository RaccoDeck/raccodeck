// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  entry,
  openScriptsHudDrawer,
  closeActiveDrawer,
  OWNER,
} from '../src/modules/active-scripts-hud/module.entry';
import {
  fetchScriptedRecordMetadata,
  introspectActiveScripts,
  introspectClientScriptsFromWindow,
  parseScriptedRecordHtml,
  resolveRecordTypeFromDoc,
  type ActiveScriptsData,
} from '../src/modules/active-scripts-hud/services/script-introspection';
import { OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { NETSUITE_MENU_SAFE_Z_INDEX_MAX, Z_INDEX } from '../src/core/ui-kit/z-index';
import * as introspection from '../src/modules/active-scripts-hud/services/script-introspection';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const MOCK_SCRIPTED_RECORD_HTML = `
<!DOCTYPE html>
<html>
<head><title>Scripted Record</title></head>
<body>
  <!-- Client Scripts Table -->
  <table id="client_splits">
    <thead>
      <tr>
        <th>#</th>
        <th>Script</th>
        <th>Owner</th>
        <th>API Version</th>
        <th>Bundle</th>
        <th>Status</th>
        <th>Page Init Function</th>
        <th>Field Changed Function</th>
        <th>Save Record Function</th>
        <th>Options</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td><a href="/app/common/scripting/script.nl?id=101">Sales Order Validation CS</a></td>
        <td>John Doe</td>
        <td>2.1</td>
        <td>Bundle 1234</td>
        <td>Released</td>
        <td>pageInit</td>
        <td>fieldChanged</td>
        <td>saveRecord</td>
        <td>Yes</td>
      </tr>
      <tr>
        <td>2</td>
        <td><a href="/app/common/scripting/script.nl?id=102">Discount Helper CS</a></td>
        <td>Jane Smith</td>
        <td>2.0</td>
        <td></td>
        <td>Testing</td>
        <td></td>
        <td>applyDiscount</td>
        <td></td>
        <td></td>
      </tr>
    </tbody>
  </table>

  <!-- User Event Scripts Table -->
  <table id="server_splits">
    <thead>
      <tr>
        <th>#</th>
        <th>Script</th>
        <th>Owner</th>
        <th>API Version</th>
        <th>Bundle</th>
        <th>Status</th>
        <th>Before Load Function</th>
        <th>Before Submit Function</th>
        <th>After Submit Function</th>
        <th>Options</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td><a href="/app/common/scripting/script.nl?id=201">Sales Order Audit UE</a></td>
        <td>System Admin</td>
        <td>2.1</td>
        <td></td>
        <td>Released</td>
        <td>beforeLoad</td>
        <td>beforeSubmit</td>
        <td>afterSubmit</td>
        <td></td>
      </tr>
      <tr>
        <td>2</td>
        <td><a href="/app/common/scripting/script.nl?id=202">Inventory Allocation UE</a></td>
        <td>Ops Admin</td>
        <td>1.0</td>
        <td></td>
        <td>Testing</td>
        <td></td>
        <td>checkInventory</td>
        <td></td>
        <td></td>
      </tr>
    </tbody>
  </table>

  <!-- Workflows Table -->
  <table id="workflows_splits">
    <thead>
      <tr>
        <th>#</th>
        <th>Workflow</th>
        <th>Description & owner</th>
        <th>Bundle</th>
        <th>Status & trigger</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td><a href="/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=301&e=T">Approval Routing Workflow</a></td>
        <td>Routes high value sales orders for approval</td>
        <td></td>
        <td>Released</td>
      </tr>
    </tbody>
  </table>
</body>
</html>
`;

describe('active-scripts-hud module', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902');
    document.body.replaceChildren();
    document.head.replaceChildren();
    closeActiveDrawer();
  });

  it('old drawer success and finally cannot overwrite the drawer opened after close', async () => {
    let resolve!: (data: ActiveScriptsData) => void;
    vi.spyOn(introspection, 'introspectActiveScripts')
      .mockImplementationOnce(() => new Promise(r => { resolve = r; }))
      .mockResolvedValueOnce({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Current B' });
    openScriptsHudDrawer(document, document, window); closeActiveDrawer();
    openScriptsHudDrawer(document, document, window); await Promise.resolve(); await Promise.resolve();
    const root = document.querySelector(`[data-nsp-shadow-surface="${OWNER}"]`)!.shadowRoot!;
    expect(root.textContent).toContain('Current B');
    resolve({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Obsolete A' }); await Promise.resolve(); await Promise.resolve();
    expect(root.textContent).toContain('Current B'); expect(root.textContent).not.toContain('Obsolete A');
  });

  it('workbench disposed during read ignores late resolution without remounting its React root', async () => {
    let resolve!: (data: ActiveScriptsData) => void;
    vi.spyOn(introspection, 'introspectActiveScripts').mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope();
    const pending = entry.renderPanel?.(container, { url: location.href, scope }, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
    await scope.dispose(); resolve({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Old result' });
    await expect(pending).resolves.toBeUndefined(); expect(container.textContent).not.toContain('Old result');
  });

  it('latest refresh survives a previous read rejection and finally', async () => {
    let reject!: (error: Error) => void;
    vi.spyOn(introspection, 'introspectActiveScripts')
      .mockResolvedValueOnce({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Initial' })
      .mockImplementationOnce(() => new Promise((_, r) => { reject = r; }))
      .mockResolvedValueOnce({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Latest' });
    openScriptsHudDrawer(); await Promise.resolve(); await Promise.resolve();
    const shadow = document.querySelector(`[data-nsp-shadow-surface="${OWNER}"]`)!.shadowRoot!;
    shadow.querySelector<HTMLButtonElement>('[data-testid="hud-refresh-btn"]')!.click();
    shadow.querySelector<HTMLButtonElement>('[data-testid="hud-refresh-btn"]')!.click();
    await Promise.resolve(); await Promise.resolve(); reject(new Error('Obsolete read failed')); await Promise.resolve(); await Promise.resolve();
    expect(shadow.textContent).toContain('Latest'); expect(shadow.textContent).not.toContain('Obsolete read failed');
  });

  it('a replaced actual Classic iframe invalidates the pending HUD while its host remains connected', async () => {
    document.body.innerHTML = '<iframe id="classicIframe" src="/app/accounting/transactions/salesord.nl?id=45902"></iframe>';
    const iframe = document.querySelector<HTMLIFrameElement>('iframe')!;
    const target = iframe.contentDocument!;
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.contentDocument).toBe(target);
    let resolve!: (data: ActiveScriptsData) => void;
    const read = vi.spyOn(introspection, 'introspectActiveScripts').mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const scope = new LifecycleScope();
    openScriptsHudDrawer(document, target, target.defaultView!, { url: location.href, scope, uiAdapter: adapter });
    expect(read).toHaveBeenCalledWith(target, target.defaultView);
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; replacement.src = iframe.src; iframe.replaceWith(replacement);
    resolve({ clientScripts: [], userEventScripts: [], workflows: [], recordType: 'Old iframe result' }); await Promise.resolve(); await Promise.resolve();
    expect(document.querySelector(`[data-nsp-shadow-surface="${OWNER}"]`)).toBeNull(); await scope.dispose();
  });

  afterEach(() => {
    entry.onDisable?.({} as any);
    closeActiveDrawer();
    document.body.replaceChildren();
    document.head.replaceChildren();
    vi.restoreAllMocks();
  });

  describe('script-introspection service', () => {
    describe('parseScriptedRecordHtml', () => {
      it('correctly parses client scripts, user event scripts, and workflows from HTML tables', () => {
        const data = parseScriptedRecordHtml(MOCK_SCRIPTED_RECORD_HTML, 'https://123456.app.netsuite.com');

        // Client Scripts
        expect(data.clientScripts).toHaveLength(2);
        const cs1 = data.clientScripts[0];
        expect(cs1.name).toBe('Sales Order Validation CS');
        expect(cs1.type).toBe('client');
        expect(cs1.version).toBe('2.1');
        expect(cs1.status).toBe('Released');
        expect(cs1.url).toBe('https://123456.app.netsuite.com/app/common/scripting/script.nl?id=101');
        expect(cs1.functions).toContain('Page Init: pageInit');
        expect(cs1.functions).toContain('Field Changed: fieldChanged');
        expect(cs1.functions).toContain('Save Record: saveRecord');

        const cs2 = data.clientScripts[1];
        expect(cs2.name).toBe('Discount Helper CS');
        expect(cs2.status).toBe('Testing');
        expect(cs2.version).toBe('2.0');

        // User Event Scripts
        expect(data.userEventScripts).toHaveLength(2);
        const ue1 = data.userEventScripts[0];
        expect(ue1.name).toBe('Sales Order Audit UE');
        expect(ue1.type).toBe('user-event');
        expect(ue1.version).toBe('2.1');
        expect(ue1.status).toBe('Released');
        expect(ue1.functions).toContain('Before Load: beforeLoad');
        expect(ue1.functions).toContain('Before Submit: beforeSubmit');
        expect(ue1.functions).toContain('After Submit: afterSubmit');

        const ue2 = data.userEventScripts[1];
        expect(ue2.name).toBe('Inventory Allocation UE');
        expect(ue2.status).toBe('Testing');
        expect(ue2.version).toBe('1.0');

        // Workflows
        expect(data.workflows).toHaveLength(1);
        const wf1 = data.workflows[0];
        expect(wf1.name).toBe('Approval Routing Workflow');
        expect(wf1.type).toBe('workflow');
        expect(wf1.url).toContain('workflowdesktop.nl');
      });

      it('filters out empty or loading rows gracefully', () => {
        const emptyHtml = `
          <table id="client_splits">
            <thead><tr><th>Script</th><th>Status</th></tr></thead>
            <tbody>
              <tr><td>Loading...</td><td></td></tr>
              <tr><td>No records to show.</td><td></td></tr>
            </tbody>
          </table>
        `;
        const data = parseScriptedRecordHtml(emptyHtml);
        expect(data.clientScripts).toHaveLength(0);
        expect(data.userEventScripts).toHaveLength(0);
        expect(data.workflows).toHaveLength(0);
      });
    });

    describe('fetchScriptedRecordMetadata', () => {
      it('sends mandatory NetSuite internal headers and returns parsed metadata', async () => {
        const mockFetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
          expect(url).toContain('/app/common/scripting/scriptedrecord.nl?id=SALESORDER&e=T');
          const headers = init?.headers as Headers;
          expect(headers.get('nsxmlhttprequest')).toBe('NSXMLHttpRequest');
          return Promise.resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve(MOCK_SCRIPTED_RECORD_HTML),
          } as Response);
        });

        const data = await fetchScriptedRecordMetadata('salesorder', {
          fetchFn: mockFetch as unknown as typeof fetch,
          baseUrl: 'https://123456.app.netsuite.com',
        });

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(data.clientScripts).toHaveLength(2);
        expect(data.userEventScripts).toHaveLength(2);
        expect(data.workflows).toHaveLength(1);
        expect(data.recordType).toBe('salesorder');
      });

      it('returns error when server responds with non-ok HTTP status', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
          ok: false,
          status: 403,
        } as Response);

        const data = await fetchScriptedRecordMetadata('customrecord_test', {
          fetchFn: mockFetch as unknown as typeof fetch,
        });

        expect(data.error).toContain('HTTP status 403');
        expect(data.clientScripts).toHaveLength(0);
      });

      it('handles network failure gracefully without throwing unhandled exceptions', async () => {
        const mockFetch = vi.fn().mockRejectedValue(new Error('Network disconnected'));

        const data = await fetchScriptedRecordMetadata('salesorder', {
          fetchFn: mockFetch as unknown as typeof fetch,
        });

        expect(data.error).toContain('Network disconnected');
      });
    });

    describe('introspectClientScriptsFromWindow', () => {
      it('extracts client script functions from window.NS.form.clientScript', () => {
        const mockWindow = {
          NS: {
            form: {
              clientScript: {
                customPageInit: () => {},
                customFieldChanged: () => {},
              },
            },
          },
        } as unknown as Window;

        const scripts = introspectClientScriptsFromWindow(mockWindow);
        expect(scripts).toHaveLength(1);
        expect(scripts[0].name).toBe('Form Client Script');
        expect(scripts[0].functions).toContain('customPageInit');
        expect(scripts[0].functions).toContain('customFieldChanged');
      });

      it('extracts client script items from window.NS.form.clientScripts array', () => {
        const mockWindow = {
          NS: {
            form: {
              clientScripts: [
                { id: 'cs_101', name: 'Custom Dynamic Pricing', status: 'Released', version: '2.1' },
              ],
            },
          },
        } as unknown as Window;

        const scripts = introspectClientScriptsFromWindow(mockWindow);
        expect(scripts).toHaveLength(1);
        expect(scripts[0].name).toBe('Custom Dynamic Pricing');
        expect(scripts[0].id).toBe('cs_101');
      });
    });

    describe('resolveRecordTypeFromDoc', () => {
      it('extracts recordType and recordId from URL and DOM', () => {
        document.body.innerHTML = `
          <input type="hidden" name="id" id="id" value="8821" />
          <div class="uir-record-type">Sales Order</div>
        `;
        const res = resolveRecordTypeFromDoc(
          document,
          'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=8821',
        );
        expect(res.recordId).toBe('8821');
        expect(res.recordType).toBe('Sales Order');
      });
    });

    describe('introspectActiveScripts', () => {
      it('merges backend metadata with window client scripts', async () => {
        document.body.innerHTML = `
          <input type="hidden" name="id" id="id" value="45902" />
          <span class="uir-record-type">salesorder</span>
        `;
        const mockWindow = {
          location: { href: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902' },
          NS: {
            form: {
              clientScripts: [
                { id: 'cs_window_only', name: 'Window Client Hook', status: 'Released' },
              ],
            },
          },
        } as unknown as Window;

        const mockFetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          text: () => Promise.resolve(MOCK_SCRIPTED_RECORD_HTML),
        } as Response);

        const data = await introspectActiveScripts(document, mockWindow, {
          fetchFn: mockFetch as unknown as typeof fetch,
          baseUrl: 'https://123456.app.netsuite.com',
        });

        expect(data.recordId).toBe('45902');
        expect(data.clientScripts.some((cs) => cs.name === 'Window Client Hook')).toBe(true);
        expect(data.clientScripts.some((cs) => cs.name === 'Sales Order Validation CS')).toBe(true);
      });
    });
  });

  describe('Placement Lease & Shadow Surface Lifecycle', () => {
    it('injects compact trigger button into record.actions anchor', async () => {
      vi.spyOn(introspection, 'introspectActiveScripts').mockResolvedValue({ clientScripts: [], userEventScripts: [], workflows: [] });
      // Setup NetSuite record DOM with actions button bar
      document.body.innerHTML = `
        <div class="uir-page-title">
          <span class="title">Sales Order</span>
          <span class="name">#SO1042</span>
        </div>
        <div class="uir-button-bar">
          <button type="button" class="uir-button" data-button-type="save" id="btn_save">Save</button>
        </div>
      `;

      await entry.onPageLoad?.({
        url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902',
      });

      const trigger = document.querySelector<HTMLButtonElement>('[data-testid="active-scripts-hud-trigger"]');
      expect(trigger).not.toBeNull();
      expect(trigger?.textContent).toContain('Scripts HUD');

      // Verify Redwood vector SVG icon
      const svgIcon = trigger?.querySelector('svg[data-nsp-icon="script"]');
      expect(svgIcon).not.toBeNull();

      // Click trigger to open drawer under ShadowRoot
      trigger?.click();

      const shadowHost = document.querySelector<HTMLElement>(`[data-nsp-shadow-surface="${OWNER}"]`);
      expect(shadowHost).not.toBeNull();
      expect(shadowHost?.shadowRoot).not.toBeNull();

      // Verify layer and z-index safety
      expect(OVERLAY_LAYER.panel).toBe('panel');
      expect(Z_INDEX.panel).toBeLessThanOrEqual(NETSUITE_MENU_SAFE_Z_INDEX_MAX);

      const shadowRoot = shadowHost?.shadowRoot!;
      const drawer = shadowRoot.querySelector('[data-testid="active-scripts-drawer"]');
      expect(drawer).not.toBeNull();

      // Verify header and elements inside ShadowRoot
      const closeBtn = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="hud-close-btn"]');
      expect(closeBtn).not.toBeNull();

      const kpiBar = shadowRoot.querySelector('[data-testid="hud-kpi-bar"]');
      expect(kpiBar).not.toBeNull();

      const searchInput = shadowRoot.querySelector<HTMLInputElement>('[data-testid="hud-search-input"]');
      expect(searchInput).not.toBeNull();

      // Verify tabs
      expect(shadowRoot.querySelector('[data-testid="tab-all"]')).not.toBeNull();
      expect(shadowRoot.querySelector('[data-testid="tab-client"]')).not.toBeNull();
      expect(shadowRoot.querySelector('[data-testid="tab-user-event"]')).not.toBeNull();
      expect(shadowRoot.querySelector('[data-testid="tab-workflow"]')).not.toBeNull();

      // Close drawer via close button
      closeBtn?.click();
      expect(document.querySelector(`[data-nsp-shadow-surface="${OWNER}"]`)).toBeNull();

      // Disable module - must achieve 100% clean teardown
      entry.onDisable?.({} as any);

      expect(document.querySelector('[data-testid="active-scripts-hud-trigger"]')).toBeNull();
      expect(document.querySelector(`[data-nsp-shadow-surface="${OWNER}"]`)).toBeNull();
      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    });

    it('toggles drawer open and closed cleanly', () => {
      document.body.innerHTML = `<div>NetSuite Container</div>`;
      openScriptsHudDrawer(document, document, window);

      let shadowHost = document.querySelector<HTMLElement>(`[data-nsp-shadow-surface="${OWNER}"]`);
      expect(shadowHost).not.toBeNull();

      // Calling open again toggles it closed
      openScriptsHudDrawer(document, document, window);
      shadowHost = document.querySelector<HTMLElement>(`[data-nsp-shadow-surface="${OWNER}"]`);
      expect(shadowHost).toBeNull();
    });
  });
});
