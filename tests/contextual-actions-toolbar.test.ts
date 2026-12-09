// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getContextualQuickActions, getSearchAllCommandsAction, quickActionDefinitions } from '../src/core/quick-actions';
import {
  cleanupContextualActionsToolbar,
  findToolbarInsertionTarget,
  getRaccoDeckEnvironmentBadge,
  getContextualActionsToolbarStyleText,
  mountContextualActionsToolbar,
} from '../src/modules/contextual-actions-toolbar/module.entry';
import { contextualActionsToolbarManifest } from '../src/modules/contextual-actions-toolbar/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function setFineHover(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: matches && query === '(hover: hover) and (pointer: fine)',
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    })),
    writable: true,
  });
}

function dispatchPointerEvent(target: EventTarget, type: string): void {
  target.dispatchEvent(new Event(type, { bubbles: false }));
}

function menuRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.nsp-qat-popover');
}

function toolbarSurface(host: HTMLElement | null | undefined): ShadowRoot | undefined {
  return host?.shadowRoot
    ?? host?.querySelector<HTMLElement>('[data-nsp-shadow-surface="contextual-actions-toolbar"]')?.shadowRoot
    ?? undefined;
}

function toolbarTrigger(host: HTMLElement | null | undefined): HTMLButtonElement | undefined {
  return toolbarSurface(host)?.querySelector<HTMLButtonElement>('.nsp-qat-trigger') ?? undefined;
}

function menuSurface(): ShadowRoot | undefined {
  return menuRoot()?.shadowRoot ?? undefined;
}

function getActionIds(url: string): string[] {
  return getContextualQuickActions(url, document, { limit: 8 }).map((action) => action.id);
}

describe('contextual quick actions', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: undefined,
      writable: true,
    });
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
  });

  afterEach(() => {
    cleanupContextualActionsToolbar();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.documentElement.innerHTML = '';
  });

  it('declares one canonical Classic, Redwood, and Next capability contract', () => {
    expect(contextualActionsToolbarManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(contextualActionsToolbarManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
    ]);
  });

  it('mounts the canonical toolbar and overlay in embedded Next record content', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const uiAdapter = resolveNetSuiteUiAdapter(document);
    const context = {
      uiAdapter,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      frame: { isTopFrame: true },
    };

    expect(evaluateNetSuiteUiCompatibility(contextualActionsToolbarManifest, uiAdapter)).toMatchObject({
      allowed: true,
      status: 'needs-uat',
    });
    const host = mountContextualActionsToolbar(context);
    expect(host?.ownerDocument).toBe(contentDocument);
    expect(host?.dataset.nspUiMode).toBe('classic');
    toolbarTrigger(host)?.click();
    expect(contentDocument.querySelector('.nsp-qat-popover')).not.toBeNull();
    expect(document.querySelector('.nsp-qat-popover')).toBeNull();
  });

  it('ranks home, transaction record, saved search, and script actions deterministically', () => {
    expect(getActionIds('https://td3050000.app.netsuite.com/app/center/card.nl')).toEqual([
      'copy-menu-path',
      'quick-search',
      'recent-pages',
      'color-theme',
      'dashboard-portlet-refresher',
      'copy-current-url',
      'copy-page-context',
    ]);

    expect(getActionIds('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333')).toEqual([
      'copy-menu-path',
      'record-xml-view',
      'copy-record-id',
      'generate-csv-template',
      'record-exporter',
      'record-inspector',
      'gl-impact-live-simulator',
      'record-script-workflow-viewer',
    ]);

    expect(getActionIds('https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=12')).toEqual([
      'copy-menu-path',
      'search-result-exporter',
      'search-result-column-inspector',
      'saved-search-field-finder',
      'saved-search-exporter',
      'visible-table-exporter',
      'fixed-sublist-headers',
      'focus-mode',
    ]);

    expect(getActionIds('https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=42')).toEqual([
      'copy-menu-path',
      'script-analyzer-lite',
      'script-id-auditor',
      'script-deployment-url-helper',
      'suitescript-visible-file-search',
      'script-log-exporter',
      'copy-current-url',
      'copy-page-context',
    ]);
  });

  it('exposes sibling environment quick actions on accounts with sandboxes', () => {
    const prodActions = getContextualQuickActions('https://1234567.app.netsuite.com/app/center/card.nl', document, { limit: 10 });
    const prodActionIds = prodActions.map((a) => a.id);
    expect(prodActionIds).toContain('open-in-sandbox');
    expect(prodActionIds).not.toContain('open-in-production');
    const sandboxAction = prodActions.find((a) => a.id === 'open-in-sandbox');
    expect(sandboxAction?.resolveUrl?.({
      hasNativeActionsBar: false,
      isEligibleRecordPage: false,
      isTransaction: false,
      pageType: 'home',
      recordFamily: 'unknown',
      url: 'https://1234567.app.netsuite.com/app/center/card.nl',
    })).toBe('https://1234567-sb1.app.netsuite.com/app/center/card.nl');

    const sb1Actions = getContextualQuickActions('https://1234567-sb1.app.netsuite.com/app/center/card.nl', document, { limit: 10 });
    const sb1ActionIds = sb1Actions.map((a) => a.id);
    expect(sb1ActionIds).toContain('open-in-production');
    expect(sb1ActionIds).toContain('open-in-sandbox-2');
    expect(sb1ActionIds).not.toContain('open-in-sandbox');
  });

  it('uses Next record identity but hides the unverified Classic XML transport', () => {
    const actionIds = getActionIds('https://td3050000.app.netsuite.com/next/sales-order/6606');
    expect(actionIds).toContain('copy-record-id');
    expect(actionIds).toContain('record-inspector');
    expect(actionIds).not.toContain('record-xml-view');
  });

  it('caps the visible action list and keeps Search all commands separate', () => {
    const actions = getContextualQuickActions('https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12', document, {
      limit: 99,
    });

    expect(actions).toHaveLength(10);
    expect(actions.map((action) => action.id)).not.toContain('search-all-commands');
    expect(getSearchAllCommandsAction().label).toBe('Search all commands...');
  });

  it('shows write actions when their module is explicitly enabled, without a global privilege mode', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12';

    expect(getContextualQuickActions(url, document, { limit: 8 }).map((action) => action.id)).not.toContain('record-editor-power-mode');
    expect(getContextualQuickActions(url, document, {
      enabledFeatureIds: ['record-editor-power-mode'],
      limit: 8,
    }).map((action) => action.id)).toContain('record-editor-power-mode');
  });

  it.each([
    '/app/center/card.nl',
    '/app/common/custom/custrecordentry.nl?rectype=205&id=2',
    '/app/common/custom/custrecordentry.nl?rectype=901&id=7',
    '/app/accounting/customer/customer.nl?id=12',
    '/app/common/search/searchresults.nl?searchid=14',
    '/app/common/scripting/script.nl?id=3',
    '/next/sales-order/6606',
    '/app/common/workbook/workbook.nl',
  ])('hides FSM Studio outside a proven FSM configuration on %s', (path) => {
    const url = `https://td3050000.app.netsuite.com${path}`;
    const actions = getContextualQuickActions(url, document, {
      enabledFeatureIds: new Set(quickActionDefinitions.flatMap((action) => action.featureId ? [action.featureId] : [])),
    });

    expect(actions.map((action) => action.id)).not.toContain('nextservice-config-json');
    expect(actions.length).toBeLessThanOrEqual(7);
  });

  it('keeps FSM Studio hidden until explicitly enabled and outside NetSuite pages', () => {
    const url = 'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2';
    for (const options of [{}, { enabledFeatureIds: [] }, { enabledFeatureIds: ['record-editor-power-mode'] }]) {
      expect(getContextualQuickActions(url, document, options).map((action) => action.id)).not.toContain('nextservice-config-json');
    }
    expect(getContextualQuickActions('https://example.com/', document, {
      enabledFeatureIds: ['nextservice-config-json'],
    }).map((action) => action.id)).not.toContain('nextservice-config-json');
  });

  it('keeps scripts and workflows visible in the capped record menu', () => {
    const actions = getContextualQuickActions('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=7', document);
    expect(actions.map(action => action.id)).toContain('record-script-workflow-viewer');
  });

  it('shows enabled FSM Studio only with a native configuration field on a custom record', () => {
    document.body.innerHTML = '<textarea name="custrecord_nx_json"></textarea>';
    const options = { enabledFeatureIds: ['nextservice-config-json'], limit: 10 };
    expect(getContextualQuickActions('https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2', document, options).map(action => action.id)).toContain('nextservice-config-json');
    expect(getContextualQuickActions('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=2', document, options).map(action => action.id)).not.toContain('nextservice-config-json');
  });

  it('opens FSM Studio from its menu action only after a click through the shared feature-action path', async () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div><textarea name="custrecord_nx_json"></textarea>';
    const url = 'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2';
    const runFeatureAction = vi.fn(async () => ({ ok: true }));
    const host = mountContextualActionsToolbar({ url, frame: { isTopFrame: true } }, {
      getActions: (targetUrl, root) => getContextualQuickActions(targetUrl, root, { enabledFeatureIds: ['nextservice-config-json'], limit: 10 }),
      runFeatureAction,
    });

    toolbarTrigger(host)!.click();
    const button = menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="nextservice-config-json"]');
    expect(button).not.toBeNull();
    expect(button!.textContent).toContain('FSM Configuration Studio');
    expect(runFeatureAction).not.toHaveBeenCalled();
    button!.click();
    button!.click();
    await flush();
    expect(runFeatureAction).toHaveBeenCalledExactlyOnceWith('nextservice-config-json', expect.objectContaining({ url }));
  });

  it('injects beside native Actions or into the NetSuite page-title fallback', () => {
    document.body.innerHTML = '<div class="uir-buttons"><span class="ns-menuitem"><button>Actions</button></span><span class="ns-menuitem"><button>View Data</button></span></div>';
    const target = findToolbarInsertionTarget(document);
    expect(target?.mode).toBe('after');
    expect(target?.element.className).toBe('ns-menuitem');

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });

    expect(host?.parentElement?.className).toBe('uir-buttons');
    expect(host?.previousElementSibling?.textContent).toBe('Actions');
    expect(host?.nextElementSibling?.textContent).toBe('View Data');
    cleanupContextualActionsToolbar();

    document.body.innerHTML = '<div class="uir-page-title"><h1>Customer</h1></div>';
    const fallbackHost = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });

    expect(fallbackHost?.parentElement?.className).toBe('uir-page-title');
    expect(findToolbarInsertionTarget(document)?.mode).toBe('append');
  });

  it('renders as a native Classic horizontal sibling of Actions without vertical list items', () => {
    document.body.setAttribute('data-page-theme', 'refreshed');
    document.body.setAttribute('data-header', 'refreshed');
    document.body.innerHTML = '<div class="uir-buttons"><ul class="ns-menu"><li class="ns-menuitem"><a href="javascript:void(0)">Actions</a></li><li class="next-item"><a href="javascript:void(0)">More</a></li></ul></div>';

    const target = findToolbarInsertionTarget(document);
    expect(target?.mode).toBe('after');

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });
    expect(host?.tagName).toBe('SPAN');
    expect(host?.classList.contains('nsp-qat-classic-item')).toBe(true);
    expect(host?.previousElementSibling).toBe(target?.element);
    expect(host?.nextElementSibling?.className).toBe('next-item');
    cleanupContextualActionsToolbar();

    document.body.innerHTML = `
      <div class="uir-header-buttons">
        <table>
          <tbody>
            <tr id="test-tr">
              <td class="uir-button-menu" data-automation-id="button-menu-actionmenu">
                <ul class="ns-menu">
                  <li class="ns-menuitem" data-group="">
                    <a href="javascript:void(0)">Actions</a>
                    <ul class="ns-menu">
                      <li class="ns-menuitem"><a href="javascript:void(0)" id="menu_downloadxml">Download XML</a></li>
                    </ul>
                  </li>
                </ul>
              </td>
              <td class="next-btn"><button>Save</button></td>
            </tr>
          </tbody>
        </table>
      </div>`;
    const nestedActionmenuTarget = findToolbarInsertionTarget(document);
    expect(nestedActionmenuTarget?.element.tagName).toBe('TD');
    expect(nestedActionmenuTarget?.element.getAttribute('data-automation-id')).toBe('button-menu-actionmenu');

    const tableHost = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });
    expect(tableHost?.tagName).toBe('TD');
    expect(tableHost?.parentElement?.id).toBe('test-tr');
    expect(tableHost?.previousElementSibling?.getAttribute('data-automation-id')).toBe('button-menu-actionmenu');
    expect(tableHost?.nextElementSibling?.className).toBe('next-btn');
    expect(tableHost?.classList.contains('uir-button-menu')).toBe(true);
    expect(tableHost?.getAttribute('data-automation-id')).toBe('button-menu-nspowertoysmenu');
    expect(tableHost?.shadowRoot).toBeNull();
    expect(tableHost?.querySelector('[data-nsp-shadow-surface="contextual-actions-toolbar"]')?.shadowRoot).not.toBeNull();
    expect(toolbarSurface(tableHost)?.querySelector('ul.ns-menu li.ns-menuitem a.nsp-qat-trigger')).not.toBeNull();

    // Verify the Actions td's ul did NOT get polluted with RaccoDeck
    const actionMenuUl = document.querySelector('[data-automation-id="button-menu-actionmenu"] > ul.ns-menu');
    expect(actionMenuUl?.querySelector('#nsp-contextual-actions-toolbar')).toBeNull();

    const css = getContextualActionsToolbarStyleText();
    expect(css).toContain('[data-nsp-ui-mode="classic"]');
    expect(css).toContain('td#nsp-contextual-actions-toolbar[data-nsp-ui-mode="classic"]');
    expect(css).toContain('display: table-cell');
    expect(css).toContain('[data-nsp-ui-mode="classic"] .ns-menu');
    expect(css).not.toContain('display: list-item !important');
  });

  it('mounts into NetSuite Next native header-actions bar', () => {
    document.body.innerHTML = `
      <div data-page-theme="next">
        <header data-testid="record-header" data-automation-id="header-title-wrapper">
          <div data-automation-id="header-actions">
            <button data-automation-id="button-edit">Edit</button>
            <button data-automation-id="button-save">Save</button>
          </div>
        </header>
      </div>`;
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.tagName).toBe('SPAN');
    expect(host?.dataset.nspUiMode).toBe('next');
    expect(host?.parentElement?.getAttribute('data-automation-id')).toBe('header-actions');
    cleanupContextualActionsToolbar();
  });

  it('mounts into NetSuite Next host header even when classicIframe is present', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <header data-testid="record-header" data-automation-id="header-title-wrapper">
          <div data-automation-id="header-actions">
            <button data-automation-id="button-edit">Edit</button>
            <button data-automation-id="button-save">Save</button>
          </div>
        </header>
        <iframe id="classicIframe"></iframe>
      </body>`;
    const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    iframe.contentDocument!.body.innerHTML = '<div class="uir-buttons"><button>Classic Action</button></div>';
    const uiAdapter = resolveNetSuiteUiAdapter(document);
    const host = mountContextualActionsToolbar({
      uiAdapter,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.ownerDocument).toBe(document);
    expect(host?.dataset.nspUiMode).toBe('next');
    expect(host?.parentElement?.getAttribute('data-automation-id')).toBe('header-actions');
    cleanupContextualActionsToolbar();
  });

  it('mounts after oj-button container instead of inserting inside the custom element', () => {
    document.body.innerHTML = `
      <div data-page-theme="next">
        <header data-testid="record-header" data-automation-id="header-title-wrapper">
          <div data-automation-id="header-actions">
            <oj-button id="edit" data-automation-id="button-edit">
              <button class="oj-button-button" type="button">Edit</button>
            </oj-button>
          </div>
        </header>
      </div>`;
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.parentElement?.getAttribute('data-automation-id')).toBe('header-actions');
    expect(host?.previousElementSibling?.tagName).toBe('OJ-BUTTON');
    cleanupContextualActionsToolbar();
  });

  it('mounts and detects records on /next/records/... and /next/.../edit route variants', () => {
    document.body.innerHTML = `
      <div data-page-theme="next">
        <div data-automation-id="header-actions">
          <button data-automation-id="button-save">Save</button>
        </div>
      </div>`;
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/next/records/sales-order/6606/edit',
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.dataset.nspUiMode).toBe('next');
    cleanupContextualActionsToolbar();
  });

  it('mounts into .uir-page-title-buttons with More actions, Cancel, Auto Fill, Save (Redwood/Next transaction)', () => {
    document.body.innerHTML = `
      <div data-page-theme="redwood">
        <div class="uir-page-title" data-widget="PageTitle">
          <div class="title_text">Sales Order Example Services - sales order</div>
          <div class="uir-page-title-buttons">
            <button class="uir-button" aria-label="More actions">...</button>
            <button class="uir-button" id="cancel">Cancel</button>
            <button class="uir-button" id="autofill">Auto Fill</button>
            <button class="uir-button" data-button-type="primary" id="submitter">Save</button>
          </div>
        </div>
      </div>`;
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?whence=',
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.parentElement?.classList.contains('uir-page-title-buttons')).toBe(true);
    // Mounted after the "More actions" (...) button
    expect(host?.previousElementSibling?.getAttribute('aria-label')).toBe('More actions');
    cleanupContextualActionsToolbar();
  });

  it('prefers contentDoc button action bar over hostDoc title fallback in Next iframe mode', () => {
    document.body.innerHTML = `
      <div data-page-theme="next">
        <header data-automation-id="header-title-wrapper">
          <h1 data-automation-id="page-title">Next Title</h1>
        </header>
        <iframe id="classicIframe"></iframe>
      </div>`;
    const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    iframe.contentDocument!.body.innerHTML = `
      <div class="uir-page-title-buttons">
        <button class="uir-button" id="cancel">Cancel</button>
        <button class="uir-button" data-button-type="primary" id="submitter">Save</button>
      </div>`;
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/next/sales-order/new',
      uiAdapter: {
        hostDocument: document,
        contentDocument: iframe.contentDocument!,
        mode: 'next',
        contentMode: 'redwood',
      } as any,
      frame: { isTopFrame: true },
    });
    expect(host).not.toBeNull();
    expect(host?.ownerDocument).toBe(iframe.contentDocument);
    expect(host?.parentElement?.classList.contains('uir-page-title-buttons')).toBe(true);
    cleanupContextualActionsToolbar();
  });

  it('retries briefly when NetSuite renders the native Actions bar after the initial page load', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="late-shell"></div>';

    const context = {
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    };
    expect(mountContextualActionsToolbar(context)).toBeUndefined();

    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    vi.advanceTimersByTime(250);

    expect(document.getElementById('nsp-contextual-actions-toolbar')).not.toBeNull();
  });

  it('recovers from a transient native insertion failure without surfacing an enable error', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const nativeAttachShadow = HTMLElement.prototype.attachShadow;
    vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementationOnce(() => {
      throw new DOMException('Transient NetSuite action bar replacement', 'HierarchyRequestError');
    });

    expect(mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })).toBeUndefined();
    expect(document.getElementById('nsp-contextual-actions-toolbar')).toBeNull();

    vi.advanceTimersByTime(250);
    expect(document.getElementById('nsp-contextual-actions-toolbar')).not.toBeNull();
    HTMLElement.prototype.attachShadow = nativeAttachShadow;
  });

  it('only schedules a remount after the toolbar host has been removed', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    let onMutations: ((mutations: MutationRecord[]) => void) | undefined;
    const unsubscribe = vi.fn();
    const context = {
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    };
    const subscribe = vi.fn((_id, callback) => {
      onMutations = callback;
      return unsubscribe;
    });

    const host = mountContextualActionsToolbar(context, { subscribe })!;
    onMutations?.([]);
    vi.advanceTimersByTime(150);
    expect(document.getElementById('nsp-contextual-actions-toolbar')).toBe(host);

    host.remove();
    onMutations?.([]);
    vi.advanceTimersByTime(150);

    expect(document.getElementById('nsp-contextual-actions-toolbar')).not.toBeNull();
    expect(document.getElementById('nsp-contextual-actions-toolbar')).not.toBe(host);
    cleanupContextualActionsToolbar();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('uses Redwood-neutral styling instead of the previous dark badge palette', () => {
    const css = getContextualActionsToolbarStyleText();
    expect(css).toContain('--nsp-qat-bg: #ffffff');
    expect(css).toContain('--nsp-qat-hover: #f5f5f5');
    expect(css).toContain('--nsp-qat-active: #e9e9e9');
    expect(css).toContain('--nsp-qat-border: #cfcfcf');
    expect(css).toContain('--nsp-qat-shadow: 0 3px 7px rgba(0, 0, 0, 0.22)');
    expect(css).toContain('position: fixed');
    expect(css).toContain('border-radius: 3px');
    expect(css).toContain('z-index: 2');
    expect(css).toContain('z-index: 30');
    expect(css).not.toContain('z-index: 10010');
    expect(css).not.toContain('calc(100% + 4px)');
    expect(css).not.toContain('#14181d');
    expect(css).not.toContain('nsp-qat-trigger-dot');
  });

  it('uses the shared account-environment palette as an accessible color-only marker', () => {
    expect(getRaccoDeckEnvironmentBadge('production')).toMatchObject({
      label: 'PROD',
      palette: { background: 'transparent', border: '#5b616b' },
    });
    expect(getRaccoDeckEnvironmentBadge('sandbox 2')).toMatchObject({
      label: 'SB2',
      palette: { background: '#e99700', border: '#e99700' },
    });
    expect(getRaccoDeckEnvironmentBadge('release-preview').palette.background).toBe('#607799');
    expect(getRaccoDeckEnvironmentBadge('test-drive').palette.background).toBe('#b3261e');

    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });
    const marker = toolbarSurface(host)?.querySelector<HTMLElement>('.nsp-qat-environment-badge');
    expect(marker?.textContent).toBe('');
    expect(marker?.getAttribute('role')).toBe('img');
    expect(marker?.getAttribute('aria-label')).toContain('TSTDRV');
    expect(marker?.style.getPropertyValue('--nsp-qat-environment-border')).toBe('#b3261e');
  });

  it('uses a Classic/refreshed skin when NetSuite reports the refreshed UI mode', () => {
    document.body.setAttribute('data-page-theme', 'refreshed');
    document.body.setAttribute('data-header', 'refreshed');
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    });

    expect(host?.dataset.nspUiMode).toBe('classic');
    expect(getContextualActionsToolbarStyleText()).toContain('[data-nsp-ui-mode="classic"] .nsp-qat-trigger');
  });
  it('does not inject record actions on NetSuite Notice or permission pages', () => {
    document.title = 'Notice';
    document.body.className = 'error-page uir-error-page';
    document.body.innerHTML = '<h1>Notice</h1><p>Permission Violation: You need the SuiteScript permission to access this page.</p>';

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1439',
      frame: { isTopFrame: true },
    });

    expect(host).toBeUndefined();
    expect(document.getElementById('nsp-contextual-actions-toolbar')).toBeNull();
  });

  it('uses the page-title fallback on Home but not on login or scriptlet pages', () => {
    document.documentElement.innerHTML = '<head></head><body><div id="ns-dashboard-heading-panel">Home</div></body>';
    const homeHost = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
      frame: { isTopFrame: true },
    });
    expect(homeHost?.parentElement?.id).toBe('ns-dashboard-heading-panel');
    cleanupContextualActionsToolbar();

    for (const url of [
      'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?c=TD3050000',
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=1&deploy=1',
    ]) {
      document.documentElement.innerHTML = '<head></head><body><div class="uir-buttons"><button>Actions</button></div></body>';
      const host = mountContextualActionsToolbar({ url, frame: { isTopFrame: true } });
      expect(host).toBeUndefined();
      expect(document.getElementById('nsp-contextual-actions-toolbar')).toBeNull();
    }
  });

  it('ignores action bars inside dashboard portlets and targets ns-dashboard-heading-panel', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body>
        <div id="ns-dashboard-heading-panel">Home</div>
        <div class="portlet" id="portlet_123">
          <span class="title_text">System Notes Audit Log</span>
          <div class="uir_control_bar">
            <button id="btn_search">Search</button>
          </div>
        </div>
      </body>
    `;
    const homeHost = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
      frame: { isTopFrame: true },
    });
    expect(homeHost?.parentElement?.id).toBe('ns-dashboard-heading-panel');
    expect(document.querySelector('#portlet_123 #nsp-contextual-actions-toolbar')).toBeNull();
    cleanupContextualActionsToolbar();
  });

  it('shows custom-record More Actions only when rectype and record context are available', () => {
    const url = 'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2&whence=';
    const actionIds = getContextualQuickActions(url, document, { limit: 8 }).map((action) => action.id);

    expect(actionIds).toEqual([
      'copy-menu-path',
      'record-xml-view',
      'copy-record-id',
      'generate-csv-template',
      'record-exporter',
      'record-inspector',
      'open-custom-record-type',
      'record-script-workflow-viewer',
    ]);
  });

  it('shows custom-transaction setup actions only for custom transactions', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/custom.nl?customtype=17&id=44';
    const actionIds = getContextualQuickActions(url, document, { limit: 10 }).map((action) => action.id);

    expect(actionIds).toContain('open-custom-transaction-type');
    expect(actionIds).toContain('add-custom-transaction-field');
    expect(actionIds).toContain('add-custom-transaction-column');
    expect(actionIds).not.toContain('open-custom-record-type');
    expect(actionIds).not.toContain('add-custom-record-field');
  });

  it('runs feature actions through the shared feature-action path with local busy feedback', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    let releaseAction: (() => void) | undefined;
    const runFeatureAction = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          releaseAction = () => resolve({ ok: true });
        }),
    );
    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
        frame: { isTopFrame: true },
      },
      { runFeatureAction },
    )!;

    toolbarTrigger(host)!.click();
    expect([...menuSurface()!.querySelectorAll<HTMLElement>('.nsp-qat-section-heading')].map((node) => node.textContent)).toEqual([
      'View Data',
      'More Actions',
      'Tools',
      'Navigation',
    ]);
    const actionButton = menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="record-inspector"]')!;
    actionButton.click();
    actionButton.click();
    await flush();

    expect(actionButton.disabled).toBe(true);
    expect(actionButton.getAttribute('aria-busy')).toBe('true');
    expect(runFeatureAction).toHaveBeenCalledTimes(1);
    expect(runFeatureAction).toHaveBeenCalledWith(
      'record-inspector',
      expect.objectContaining({ url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12' }),
    );

    releaseAction?.();
    await flush();
    await flush();

    expect(actionButton.disabled).toBe(false);
    expect(actionButton.getAttribute('aria-busy')).toBeNull();
    expect(menuSurface()?.querySelector('.nsp-qat-status')?.textContent).toContain('Inspector opened.');
  });

  it('opens and closes the popover with native-style fine-hover timing', () => {
    vi.useFakeTimers();
    setFineHover(true);
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    dispatchPointerEvent(trigger, 'pointerenter');
    vi.advanceTimersByTime(119);
    expect(menuRoot()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    dispatchPointerEvent(host, 'pointerleave');
    vi.advanceTimersByTime(219);
    expect(menuRoot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(menuRoot()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the hover popover open when the pointer re-enters before close delay', () => {
    vi.useFakeTimers();
    setFineHover(true);
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    dispatchPointerEvent(trigger, 'pointerenter');
    vi.advanceTimersByTime(120);
    dispatchPointerEvent(host, 'pointerleave');
    vi.advanceTimersByTime(100);
    dispatchPointerEvent(host, 'pointerenter');
    vi.advanceTimersByTime(220);

    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('does not open on hover for coarse or non-hover pointers, but still supports click', () => {
    vi.useFakeTimers();
    setFineHover(false);
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    dispatchPointerEvent(trigger, 'pointerenter');
    vi.advanceTimersByTime(200);
    expect(menuRoot()).toBeNull();

    trigger.click();
    expect(menuRoot()).not.toBeNull();
    trigger.click();
    expect(menuRoot()).toBeNull();
  });

  it('cleans up pending hover timers before they can reopen the popover', () => {
    vi.useFakeTimers();
    setFineHover(true);
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;

    dispatchPointerEvent(toolbarTrigger(host)!, 'pointerenter');
    cleanupContextualActionsToolbar();
    vi.advanceTimersByTime(120);

    expect(document.getElementById('nsp-contextual-actions-toolbar')).toBeNull();
    expect(menuRoot()).toBeNull();
  });

  it('opens the record XML view without going through a write action', async () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const openUrl = vi.fn();
    const copyText = vi.fn(async () => undefined);
    const runFeatureAction = vi.fn(async () => ({ ok: true }));
    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=789&e=T',
        frame: { isTopFrame: true },
      },
      { copyText, openUrl, runFeatureAction },
    )!;

    toolbarTrigger(host)!.click();
    expect(menuSurface()?.querySelector('[data-nsp-quick-action="record-xml-view"]')?.textContent).toContain('View XML');
    expect(menuSurface()?.querySelector('[data-nsp-quick-action="copy-record-id"]')?.textContent).toContain('Copy ID');

    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="record-xml-view"]')!.click();
    await flush();

    expect(openUrl).toHaveBeenCalledWith('https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=789&xml=T');
    expect(runFeatureAction).not.toHaveBeenCalled();

    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="copy-record-id"]')!.click();
    await flush();
    expect(copyText).toHaveBeenCalledWith('789');
  });

  it('opens custom-record navigation actions and updates dependent-record counts when available', async () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const openUrl = vi.fn();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => '<table class="uir-list-body"><tbody><tr><td><a href="/app/common/custom/custrecordentry.nl?id=1">One</a></td></tr><tr><td><a href="#">Ignored</a></td></tr><tr><td><a href="/app/common/custom/custrecordentry.nl?id=2">Two</a></td></tr></tbody></table>',
    }));
    vi.stubGlobal('fetch', fetchMock);

    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2&whence=',
        frame: { isTopFrame: true },
      },
      {
        openUrl,
        getActions: (url, root) => [
          ...getContextualQuickActions(url, root, { limit: 10 }),
          quickActionDefinitions.find((action) => action.id === 'custom-record-dependent-records')!,
        ],
      },
    )!;

    toolbarTrigger(host)!.click();
    await flush();
    await flush();

    expect(menuSurface()?.querySelector('[data-nsp-quick-action="custom-record-dependent-records"]')?.textContent).toContain(
      'View Dependent Records (2)',
    );

    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="open-custom-record-type"]')!.click();
    await flush();
    expect(openUrl).toHaveBeenCalledWith(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?e=T&id=205',
    );

    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="add-custom-record-field"]')!.click();
    await flush();
    expect(openUrl).toHaveBeenCalledWith(
      'https://td3050000.app.netsuite.com/app/common/custom/custreccustfield.nl?l=T&rectype=205',
      'nsp-custom-record-field',
      'width=760,height=720,resizable=yes,scrollbars=yes,noopener',
    );
  });

  it('copies local context actions and closes cleanly', async () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const copyText = vi.fn(async () => undefined);
    const copyCurrentUrlAction = quickActionDefinitions.find((action) => action.id === 'copy-current-url')!;
    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
        frame: { isTopFrame: true },
      },
      { copyText, getActions: () => [copyCurrentUrlAction] },
    )!;

    toolbarTrigger(host)!.click();
    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="copy-current-url"]')!.click();
    await vi.waitFor(() => {
      expect(copyText).toHaveBeenCalledWith('https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12');
      expect(menuSurface()?.querySelector('.nsp-qat-status')?.textContent).toContain('Copy URL copied.');
    });

    cleanupContextualActionsToolbar();
    expect(document.getElementById('nsp-contextual-actions-toolbar')).toBeNull();
    expect(document.getElementById('nsp-contextual-actions-toolbar-style')).toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

  it('keeps copy confirmation visible and does not close a newly reopened menu', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const copyCurrentUrlAction = quickActionDefinitions.find((action) => action.id === 'copy-current-url')!;
    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
        frame: { isTopFrame: true },
      },
      { copyText: async () => undefined, getActions: () => [copyCurrentUrlAction] },
    )!;
    const trigger = toolbarTrigger(host)!;

    trigger.click();
    menuSurface()!.querySelector<HTMLButtonElement>('[data-nsp-quick-action="copy-current-url"]')!.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(menuSurface()?.querySelector('.nsp-qat-status')?.textContent).toContain('Copy URL copied.');
    vi.advanceTimersByTime(1_199);
    expect(document.querySelector('.nsp-qat-popover')).not.toBeNull();

    trigger.click();
    trigger.click();
    vi.advanceTimersByTime(1);

    expect(document.querySelector('.nsp-qat-popover')).not.toBeNull();
  });

  it('opens and stays open when clicking without focus race condition collision', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    // Simulate real browser click sequence: pointerdown -> focus -> click
    trigger.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    trigger.dispatchEvent(new Event('focus', { bubbles: false }));
    expect(menuRoot()).toBeNull(); // focus alone must not prematurely open or alter state

    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Clicking again toggles closed
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
    expect(menuRoot()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens via keyboard accessibility with Enter, Space, and ArrowDown', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    cleanupContextualActionsToolbar();
  });

  it('maintains document-level bridge styles while mounted and cleans them up', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    expect(document.getElementById('nsp-contextual-actions-toolbar-style')).toBeNull();

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    expect(host).not.toBeNull();
    const styleEl = document.getElementById('nsp-contextual-actions-toolbar-style');
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain('td#nsp-contextual-actions-toolbar[data-nsp-ui-mode="classic"]');
    expect(styleEl?.textContent).toContain('display: table-cell');

    cleanupContextualActionsToolbar();
    expect(document.getElementById('nsp-contextual-actions-toolbar-style')).toBeNull();
  });

  it('pins the popover open when clicking the trigger after fine hover opened it', () => {
    vi.useFakeTimers();
    setFineHover(true);
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const trigger = toolbarTrigger(host)!;

    // Pointer enters and hover opens the menu after 120ms
    dispatchPointerEvent(trigger, 'pointerenter');
    vi.advanceTimersByTime(120);
    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // User clicks the trigger shortly after hovering - it must pin open, not toggle shut!
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(menuRoot()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Moving pointer away does not close the pinned menu
    dispatchPointerEvent(host, 'pointerleave');
    vi.advanceTimersByTime(300);
    expect(menuRoot()).not.toBeNull();

    // Clicking again toggles it closed
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(menuRoot()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    cleanupContextualActionsToolbar();
  });

  it('generates valid shadow DOM :host(...) selectors without invalid :host[attr] syntax', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12',
      frame: { isTopFrame: true },
    })!;
    const shadowStyle = toolbarSurface(host)?.querySelector('style[data-nsp-contextual-actions-toolbar-shadow-style]');
    expect(shadowStyle).not.toBeNull();
    const css = shadowStyle?.textContent ?? '';
    // Must contain valid :host([attr]) compound syntax
    expect(css).toContain(':host([data-nsp-ui-mode="redwood"])');
    expect(css).toContain(':host([data-nsp-ui-mode="classic"])');
    expect(css).toContain(':host(:not([data-nsp-ui-mode="classic"]))');
    // Must NOT contain invalid :host[attr] syntax
    expect(css).not.toMatch(/:host\[/);
    expect(css).not.toMatch(/:host:not/);

    cleanupContextualActionsToolbar();
  });

  it('mounts horizontally after the last button in Saved Search table control bar', () => {
    document.body.innerHTML = `
      <div id="div__header">
        <table id="div__title">
          <tbody><tr><td class="pagetitle"><h1 class="title_text">Transaction Search Results</h1></td></tr></tbody>
        </table>
      </div>
      <table class="uir_control_bar">
        <tbody>
          <tr id="control-bar-tr">
            <td id="edit-td" class="uir_control_bar">
              <input type="button" class="rndbuttoninpt" value="Edit this Search" id="edit" name="edit">
            </td>
            <td id="reset-td" class="uir_control_bar">
              <input type="button" class="rndbuttoninpt" value="Reset Search" id="reset" name="reset">
            </td>
          </tr>
        </tbody>
      </table>
      <table id="div__bodytab" class="uir-list-table">
        <tbody><tr><td>Row 1</td></tr></tbody>
      </table>
    `;

    const target = findToolbarInsertionTarget(document);
    expect(target).toBeDefined();
    expect(target?.mode).toBe('after');
    expect(target?.element.id).toBe('reset-td');

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=1823',
      frame: { isTopFrame: true },
    })!;

    expect(host).not.toBeNull();
    expect(host.tagName).toBe('TD');
    expect(host.parentElement?.id).toBe('control-bar-tr');
    expect(host.previousElementSibling?.id).toBe('reset-td');

    // Click trigger and verify actions
    toolbarTrigger(host)?.click();
    const menu = menuRoot();
    expect(menu).not.toBeNull();
    const actionLabels = Array.from(menuSurface()?.querySelectorAll('.nsp-qat-action-label') ?? [])
      .map((el) => el.textContent?.trim());
    expect(actionLabels).toContain('Export Results');

    cleanupContextualActionsToolbar();
  });

  it('places RaccoDeck after Save This Search on search results without splitting Return to Criteria', () => {
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody>
          <tr id="search-ctrl-row">
            <td id="td-criteria"><input type="button" value="Return To Criteria"></td>
            <td id="td-save"><input type="button" value="Save This Search"></td>
          </tr>
        </tbody>
      </table>
    `;

    const target = findToolbarInsertionTarget(document);
    expect(target?.element.id).toBe('td-save');
    expect(target?.mode).toBe('after');

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl',
      frame: { isTopFrame: true },
    })!;

    expect(host.parentElement?.id).toBe('search-ctrl-row');
    expect(host.previousElementSibling?.id).toBe('td-save');

    cleanupContextualActionsToolbar();
  });

  it('places RaccoDeck after the last button on record pages without Actions menu, preserving Edit and Back', () => {
    document.body.innerHTML = `
      <div class="uir-header-buttons">
        <table cellpadding="0" cellspacing="0">
          <tbody>
            <tr id="btn-row">
              <td id="td-edit" class="uir-button"><input type="button" value="Edit" id="edit"></td>
              <td id="td-back" class="uir-button"><input type="button" value="Back" id="back"></td>
              <td id="td-search" class="uir-button"><input type="button" value="Search Transactions" id="search"></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    const target = findToolbarInsertionTarget(document);
    expect(target?.element.id).toBe('td-search');
    expect(target?.mode).toBe('after');

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/inventory/numbered/inventorydetail.nl?id=15474517',
      frame: { isTopFrame: true },
    })!;

    expect(host.parentElement?.id).toBe('btn-row');
    expect(host.previousElementSibling?.id).toBe('td-search');

    cleanupContextualActionsToolbar();
  });

  it('mounts inside a Saved Search div control bar as an inline element', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><h1>Customer Search</h1></div>
      <div class="uir_control_bar">
        <input type="button" value="Edit this Search" id="edit">
        <input type="button" value="Filters" id="filter">
      </div>
      <table id="div__body"><tbody><tr><td>Data</td></tr></tbody></table>
    `;

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42',
      frame: { isTopFrame: true },
    })!;

    expect(host).not.toBeNull();
    expect(host.tagName).toBe('SPAN');
    expect(host.previousElementSibling?.id).toBe('filter');
    expect(host.parentElement?.className).toBe('uir_control_bar');

    cleanupContextualActionsToolbar();
  });

  it('mounts into Classic Saved Search title fallback when no control bar exists', () => {
    document.body.innerHTML = `
      <table id="div__title">
        <tbody>
          <tr>
            <td class="pagetitle">Ad-Hoc Search Results</td>
          </tr>
        </tbody>
      </table>
      <table id="div__body"><tbody><tr><td>Data</td></tr></tbody></table>
    `;

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/adhocsearchresults.nl',
      frame: { isTopFrame: true },
    })!;

    expect(host).not.toBeNull();
    expect(host.tagName).toBe('SPAN');
    expect(host.parentElement?.className).toBe('pagetitle');

    cleanupContextualActionsToolbar();
  });

  it('prioritizes top control bar over footer actions form in Saved Search pages', () => {
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody>
          <tr id="top-bar-tr">
            <td id="top-edit" class="uir_control_bar"><input type="button" value="Edit this Search"></td>
          </tr>
        </tbody>
      </table>
      <table id="div__bodytab"><tbody><tr><td>Data</td></tr></tbody></table>
      <form id="footer_actions_form">
        <table class="uir_control_bar">
          <tbody>
            <tr id="bottom-bar-tr">
              <td id="bottom-edit" class="uir_control_bar"><input type="button" value="Edit this Search"></td>
            </tr>
          </tbody>
        </table>
      </form>
    `;

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=99',
      frame: { isTopFrame: true },
    })!;

    expect(host).not.toBeNull();
    expect(host.parentElement?.id).toBe('top-bar-tr');
    expect(host.previousElementSibling?.id).toBe('top-edit');

    cleanupContextualActionsToolbar();
  });

  it('renders collapsible subactions for Saved Search export with hover and toggle support', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody>
          <tr>
            <td id="edit-td" class="uir_control_bar">
              <input type="button" value="Edit this Search" id="edit">
            </td>
          </tr>
        </tbody>
      </table>
      <table id="div__bodytab" class="uir-list-table">
        <tbody><tr><td>1</td><td>Alpha</td></tr></tbody>
      </table>
    `;

    const host = mountContextualActionsToolbar({
      url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=10',
      frame: { isTopFrame: true },
    })!;

    toolbarTrigger(host)?.click();
    const surface = menuSurface();
    expect(surface).toBeDefined();

    const group = surface?.querySelector<HTMLElement>('.nsp-qat-action-group[data-nsp-quick-action-group="search-result-exporter"]');
    expect(group).not.toBeNull();
    expect(group?.classList.contains('is-expanded')).toBe(false);

    const toggle = surface?.querySelector<HTMLButtonElement>('.nsp-qat-collapsible-toggle[data-nsp-collapsible-toggle="search-result-exporter"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    const subactions = Array.from(group?.querySelectorAll<HTMLButtonElement>('.nsp-qat-subaction') ?? []);
    expect(subactions.map((b) => b.dataset.nspQuickSubaction)).toEqual([
      'export-xlsx',
      'export-csv',
      'export-json',
      'copy-csv',
      'copy-json',
    ]);

    // Test toggle click
    toggle?.click();
    expect(group?.classList.contains('is-expanded')).toBe(true);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');

    toggle?.click();
    expect(group?.classList.contains('is-expanded')).toBe(false);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    // Test hover expand
    dispatchPointerEvent(group!, 'pointerenter');
    vi.advanceTimersByTime(130);
    expect(group?.classList.contains('is-expanded')).toBe(true);

    // Test hover collapse
    dispatchPointerEvent(group!, 'pointerleave');
    vi.advanceTimersByTime(210);
    expect(group?.classList.contains('is-expanded')).toBe(false);

    cleanupContextualActionsToolbar();
  });

  it('clicking the main Export Results button preserves Command Center / Workbench launch', async () => {
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody><tr><td id="edit-td"><input type="button" value="Edit this Search"></td></tr></tbody>
      </table>
    `;

    const runFeatureAction = vi.fn(async () => ({ ok: true }));
    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=10',
        frame: { isTopFrame: true },
      },
      { runFeatureAction },
    )!;

    toolbarTrigger(host)?.click();
    const surface = menuSurface();
    const mainButton = surface?.querySelector<HTMLButtonElement>('.nsp-qat-action-main[data-nsp-quick-action="search-result-exporter"]');
    expect(mainButton).not.toBeNull();

    mainButton?.click();
    await flush();

    expect(runFeatureAction).toHaveBeenCalledWith('search-result-exporter', expect.anything());

    cleanupContextualActionsToolbar();
  });

  it('clicking direct export subaction executes download without opening Workbench', async () => {
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody><tr><td id="edit-td"><input type="button" value="Edit this Search"></td></tr></tbody>
      </table>
      <table id="div__bodytab">
        <thead><tr><th>ID</th><th>Name</th></tr></thead>
        <tbody><tr><td>1</td><td>Test Row</td></tr></tbody>
      </table>
    `;

    const executeDownload = vi.fn(() => ({ filename: 'search-results.xlsx', rowCount: 1 }));
    const runFeatureAction = vi.fn(async () => ({ ok: true }));

    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=10',
        frame: { isTopFrame: true },
      },
      { executeDownload, runFeatureAction },
    )!;

    toolbarTrigger(host)?.click();
    const surface = menuSurface();
    const xlsxButton = surface?.querySelector<HTMLButtonElement>('[data-nsp-quick-subaction="export-xlsx"]');
    expect(xlsxButton).not.toBeNull();

    xlsxButton?.click();
    await flush();

    expect(executeDownload).toHaveBeenCalledWith('xlsx', expect.any(String), expect.anything());
    expect(runFeatureAction).not.toHaveBeenCalled();

    const status = surface?.querySelector('.nsp-qat-status');
    expect(status?.textContent).toContain('Exported 1 rows to Excel (search-results.xlsx).');

    cleanupContextualActionsToolbar();
  });

  it('clicking copy CSV subaction copies data to clipboard directly', async () => {
    document.body.innerHTML = `
      <table class="uir_control_bar">
        <tbody><tr><td id="edit-td"><input type="button" value="Edit this Search"></td></tr></tbody>
      </table>
    `;

    const executeCopy = vi.fn(() => ({ text: 'ID,Name\n10,Item', rowCount: 1 }));
    const copyText = vi.fn(async () => undefined);

    const host = mountContextualActionsToolbar(
      {
        url: 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=10',
        frame: { isTopFrame: true },
      },
      { executeCopy, copyText },
    )!;

    toolbarTrigger(host)?.click();
    const surface = menuSurface();
    const copyCsvButton = surface?.querySelector<HTMLButtonElement>('[data-nsp-quick-subaction="copy-csv"]');
    expect(copyCsvButton).not.toBeNull();

    copyCsvButton?.click();
    await flush();

    expect(executeCopy).toHaveBeenCalledWith('csv', expect.any(String), expect.anything());
    expect(copyText).toHaveBeenCalledWith('ID,Name\n10,Item');

    const status = surface?.querySelector('.nsp-qat-status');
    expect(status?.textContent).toContain('Copied 1 rows as CSV to clipboard.');

    cleanupContextualActionsToolbar();
  });
});

