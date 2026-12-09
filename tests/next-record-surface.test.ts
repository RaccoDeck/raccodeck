// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { LifecycleScope, type FeatureContext } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNextDensityTarget, sameNextDensityTarget } from '../src/core/netsuite/next-density-target';
import { installNextCompactDensity } from '../src/modules/next-compact-density/module.entry';
import { updateSalesOrderRowsHud, removeSalesOrderHuds } from '../src/modules/sales-order-quick-stock-hud/module.entry';
import { buildVisibleTableExport, serializeVisibleTablesToExcelHtml } from '../src/modules/visible-table-exporter/visible-table-export';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '' } } }));
const fixture = readFileSync('tests/fixtures/next-record-surface.html', 'utf8');
const HOST = 'https://fixture.app.netsuite.com/next/sales-order/123';
const CONTENT = 'https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123';
const MARKER = 'data-nsp-next-compact-density';
const STYLE = '[data-nsp-native-bridge="next-compact-density"]';
const scopes: LifecycleScope[] = [];
let frame: HTMLIFrameElement;
let child: Document;
function setUrl(doc: Document, url: string) {
  new WindowBrowserContext(doc.defaultView as unknown as BrowserWindow).getBrowserFrame()!.url = url;
}
function context(): FeatureContext {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { scope, url: location.href, uiAdapter: resolveNetSuiteUiAdapter(document), frame: { isTopFrame: true }, reportState: vi.fn() };
}
async function flush() { await new Promise(resolve => setTimeout(resolve, 0)); }
function addNativeTransport(id = 'server_commands', visibility = 'display:none'): HTMLIFrameElement {
  const transport = child.createElement('iframe');
  transport.id = id; transport.name = id; transport.setAttribute('src', 'javascript:false');
  transport.setAttribute('style', `${visibility};width:0;height:0;border:0`);
  child.body.append(transport);
  return transport;
}
function addViewTransactionsButton(): HTMLButtonElement {
  const button = child.createElement('button');
  button.id = button.name = 'viewalltransactions'; button.className = 'uir-button'; button.type = 'submit';
  button.textContent = 'Synthetic localized transaction navigation';
  child.querySelector('form#main_form')!.append(button);
  return button;
}
function modelMissingFormReference(button: HTMLButtonElement) {
  const ancestor = button.form;
  // happy-dom prefers the ancestor over form=; browsers return null for the
  // unknown explicit form references exercised by these two negative cases.
  vi.spyOn(button, 'form', 'get').mockImplementation(() => button.hasAttribute('form') ? null : ancestor);
}

describe('Next hybrid record view density', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(HOST);
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><main><iframe id="classicIframe"></iframe></main></body>';
    frame = document.querySelector('iframe')!; child = frame.contentDocument!;
    setUrl(child, CONTENT); frame.setAttribute('src', CONTENT);
    child.documentElement.innerHTML = fixture;
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus(); vi.restoreAllMocks(); document.documentElement.innerHTML = '';
  });
  it('admits the observed record view through the real adapter and preserves assistive content', async () => {
    const ctx = context();
    const before = child.body.innerHTML;
    expect(resolveNextDensityTarget(ctx)?.document === child).toBe(true);
    installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    expect(document.querySelector(STYLE)).toBeNull();
    expect(child.querySelectorAll(STYLE)).toHaveLength(1);
    expect(child.querySelector('.uir-required')?.textContent).toBe('Required');
    await ctx.scope!.dispose();
    expect(child.body.innerHTML).toBe(before);
    expect(child.querySelector(STYLE)).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('admits hidden native transport placeholders without inspecting or changing their documents', async () => {
    const transports = [addNativeTransport('server_commands', 'visibility:hidden'), addNativeTransport(), addNativeTransport('server_commands_1')];
    const before = transports.map(transport => transport.outerHTML);
    for (const transport of transports) {
      Object.defineProperty(transport, 'contentDocument', { get() { throw new Error('transport document must not be read'); } });
      Object.defineProperty(transport, 'contentWindow', { get() { throw new Error('transport window must not be read'); } });
    }
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)?.profile).toBe('hybrid-record-view');
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    expect(child.querySelectorAll(STYLE)).toHaveLength(1);
    expect(transports.map(transport => transport.outerHTML)).toEqual(before);
    await ctx.scope!.dispose();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    expect(transports.map(transport => transport.outerHTML)).toEqual(before);
  });
  it.each(['visible', 'sized', 'unknown-id', 'mismatched-name', 'missing-src', 'remote-src', 'script-src', 'srcdoc', 'field-content', 'extension-content', 'over-bound'])('rejects %s nested frames', kind => {
    const transport = addNativeTransport();
    if (kind === 'visible') transport.style.display = 'block';
    if (kind === 'sized') {
      transport.style.display = 'block'; transport.style.visibility = 'hidden';
      vi.spyOn(transport, 'getBoundingClientRect').mockReturnValue({ width: 1, height: 0 } as DOMRect);
    }
    if (kind === 'unknown-id') transport.id = transport.name = 'other_frame';
    if (kind === 'mismatched-name') transport.name = 'other_frame';
    if (kind === 'missing-src') transport.removeAttribute('src');
    if (kind === 'remote-src') transport.setAttribute('src', 'https://other.example/');
    if (kind === 'script-src') transport.setAttribute('src', 'javascript:void(0)');
    if (kind === 'srcdoc') transport.setAttribute('srcdoc', '');
    if (kind === 'field-content') child.querySelector('#view-field .inputreadonly')!.append(transport);
    if (kind === 'extension-content') transport.setAttribute('data-nsp-injected', 'other');
    if (kind === 'over-bound') for (let i = 0; i < 8; i++) addNativeTransport(`server_commands_${i + 1}`);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
  });
  it.each(['name', 'src', 'srcdoc', 'style', 'width', 'height'])('withdraws and resumes when a native transport changes %s', async attribute => {
    const transport = addNativeTransport();
    const dimension = attribute === 'width' || attribute === 'height';
    if (dimension) {
      transport.style.cssText = 'display:block;visibility:hidden;border:0';
      transport.width = '0'; transport.height = '0';
      // happy-dom has no layout; model the native iframe width/height attributes.
      vi.spyOn(transport, 'getBoundingClientRect').mockImplementation(() => ({
        width: Number(transport.getAttribute('width')), height: Number(transport.getAttribute('height')),
      } as DOMRect));
    }
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    const original = transport.getAttribute(attribute);
    transport.setAttribute(attribute, dimension ? '1' : attribute === 'style' ? 'display:block' : 'changed');
    await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    if (original === null) transport.removeAttribute(attribute); else transport.setAttribute(attribute, original);
    await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('revalidates inherited visibility and nested frame insertion without touching native transport elements', async () => {
    const transport = addNativeTransport('server_commands', 'display:block');
    const wrapper = child.createElement('div'); wrapper.style.visibility = 'hidden';
    child.body.append(wrapper); wrapper.append(transport);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    wrapper.style.visibility = 'visible'; await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    wrapper.style.visibility = 'hidden'; await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    const unknown = child.createElement('iframe'); child.body.append(unknown); await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    unknown.remove(); await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose();
    expect(transport.parentElement).toBe(wrapper);
    expect(transport.getAttribute('src')).toBe('javascript:false');
    expect(child.querySelector(STYLE)).toBeNull();
  });
  it('coexists with Stock HUD and Excel capture without altering native values or assistive content', async () => {
    child.querySelector('form')!.insertAdjacentHTML('beforeend', '<table id="item_splits"><thead><tr class="uir-machine-headerrow"><th>Item</th><th>Quantity</th><th>Available</th></tr></thead><tbody><tr id="item_row_1"><td>Synthetic widget</td><td>2</td><td>8</td></tr></tbody></table>');
    const assistive = child.querySelector('.uir-field-assistive-row');
    const before = buildVisibleTableExport(child, CONTENT);
    const nativeRows = before.tables.map(table => table.rows);
    const ctx = context(); installNextCompactDensity(ctx); updateSalesOrderRowsHud(child);
    const hud = child.querySelector<HTMLElement>('.nsp-so-stock-hud')!;
    expect(hud.dataset.stockStatus).toBe('in-stock');
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    const compactCapture = buildVisibleTableExport(child, CONTENT);
    expect(compactCapture.tables.map(table => table.rows)).toEqual(nativeRows);
    expect(serializeVisibleTablesToExcelHtml(compactCapture)).toBe(serializeVisibleTablesToExcelHtml(before));
    await ctx.scope!.dispose();
    expect(hud.isConnected).toBe(true);
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('.uir-field-assistive-row')).toBe(assistive);
    removeSalesOrderHuds(child);
    expect(buildVisibleTableExport(child, CONTENT).tables.map(table => table.rows)).toEqual(nativeRows);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('reports an unavailable surface rather than a successful no-op', () => {
    child.querySelector('#view-field')!.remove();
    const ctx = context(); installNextCompactDensity(ctx);
    expect(ctx.reportState).toHaveBeenLastCalledWith('not-applicable', 'anchor-unavailable');
  });
  it('accepts the exact redwood-next signature when the real context classifies it mixed', () => {
    child.body.insertAdjacentHTML('afterbegin', '<div class="ns-header"></div>');
    const ctx = context();
    expect(ctx.uiAdapter?.pageContext?.contentKind).toBe('mixed');
    expect(resolveNextDensityTarget(ctx)?.profile).toBe('hybrid-record-view');
    child.body.dataset.pageTheme = 'redwood';
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
  });
  it.each(['customer', 'entity'])('accepts a %s route only when its customer content has the same qualified shape', route => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', route));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    setUrl(child, url); frame.src = url;
    expect(resolveNextDensityTarget(context())?.profile).toBe('hybrid-record-view');
    child.querySelector('.uir-field-assistive-row')!.remove();
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });
  it.each(['customer', 'entity'])('admits the native transaction navigation button on a readonly %s view without invoking it', async route => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', route));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    frame.src = url; setUrl(child, url);
    const button = addViewTransactionsButton();
    const before = button.outerHTML;
    const interacted = vi.fn();
    button.addEventListener('click', interacted); button.closest('form')!.addEventListener('submit', interacted);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    expect(child.querySelectorAll(STYLE)).toHaveLength(1);
    expect(button.outerHTML).toBe(before);
    await ctx.scope!.dispose();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    expect(child.querySelector(STYLE)).toBeNull();
    expect(button.outerHTML).toBe(before);
    expect(interacted).not.toHaveBeenCalled();
  });
  it.each(['sales-route', 'edit-route', 'wrong-name', 'wrong-class', 'formaction', 'formmethod', 'duplicate', 'input-submit', 'extra-submit', 'implicit-submit', 'invalid-submit', 'image-submit', 'save-control', 'secondary-save-control', 'extension-control', 'field-control', 'form-owner'])('refuses %s despite a transaction navigation button identity', kind => {
    const hostUrl = HOST.replace('sales-order', 'customer');
    const url = kind === 'sales-route' ? CONTENT : CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    (window as any).happyDOM.setURL(kind === 'sales-route' ? HOST : kind === 'edit-route' ? `${hostUrl}?e=T` : hostUrl);
    frame.src = url; setUrl(child, url);
    const button = addViewTransactionsButton();
    if (kind === 'wrong-name') button.name = 'other';
    if (kind === 'wrong-class') button.className = 'other';
    if (kind === 'formaction' || kind === 'formmethod') button.setAttribute(kind, '');
    if (kind === 'duplicate') addViewTransactionsButton();
    if (kind === 'input-submit') {
      const input = child.createElement('input'); input.id = input.name = button.id;
      input.type = 'submit'; input.className = 'uir-button'; button.replaceWith(input);
    }
    if (kind === 'extra-submit' || kind === 'save-control' || kind === 'secondary-save-control') {
      const other = child.createElement('button'); other.type = kind === 'extra-submit' ? 'submit' : 'button';
      other.id = kind === 'extra-submit' ? 'other' : kind === 'save-control' ? 'submitter' : 'secondarysubmitter'; button.parentElement!.append(other);
    }
    if (kind === 'implicit-submit' || kind === 'invalid-submit' || kind === 'image-submit') {
      const other = child.createElement(kind === 'image-submit' ? 'input' : 'button');
      if (kind !== 'implicit-submit') other.setAttribute('type', kind === 'image-submit' ? 'image' : 'invalid');
      button.parentElement!.append(other);
    }
    if (kind === 'extension-control') button.setAttribute('data-nsp-injected', 'other');
    if (kind === 'field-control') child.querySelector('.inputreadonly')!.append(button);
    if (kind === 'form-owner') { modelMissingFormReference(button); button.setAttribute('form', 'other-form'); }
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)?.profile).toBeUndefined();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
  });
  it('withdraws customer density when an implicit submit control is inserted', async () => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', 'customer'));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    frame.src = url; setUrl(child, url); addViewTransactionsButton();
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    const other = child.createElement('button'); child.querySelector('form#main_form')!.append(other);
    await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    other.remove(); await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose();
    expect(child.querySelector(STYLE)).toBeNull();
  });
  it.each(['name', 'class', 'form', 'formaction', 'formmethod'])('withdraws customer density when navigation button %s changes and resumes after restoration', async attribute => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', 'customer'));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    frame.src = url; setUrl(child, url);
    const button = addViewTransactionsButton();
    if (attribute === 'form') modelMissingFormReference(button);
    const original = button.getAttribute(attribute);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    button.setAttribute(attribute, 'changed'); await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    if (original === null) button.removeAttribute(attribute); else button.setAttribute(attribute, original);
    await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose();
    expect(child.querySelector(STYLE)).toBeNull();
  });
  it.each(['vendor.nl', 'employee.nl', 'partner.nl', 'contact.nl'])('rejects entity content from %s even with matching identity and field shape', path => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', 'entity'));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', `/common/entity/${path}`);
    setUrl(child, url); frame.src = url;
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)?.profile).toBeUndefined();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
  });
  it.each(['document-id', 'source-id', 'source-type', 'document-edit', 'source-edit', 'host-edit', 'host-edit-path', 'duplicate-id', 'cross-origin'])('rejects an entity/customer pair with %s mismatch', kind => {
    const hostUrl = HOST.replace('sales-order', 'entity');
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    (window as any).happyDOM.setURL(kind === 'host-edit' ? `${hostUrl}?edit=T` : kind === 'host-edit-path' ? `${hostUrl}/edit` : hostUrl);
    frame.src = kind === 'source-id' ? url.replace('123', '124')
      : kind === 'source-type' ? url.replace('custjob.nl', 'vendor.nl')
      : kind === 'source-edit' ? `${url}&e=T` : url;
    // Set the live document URL last: assigning src synchronously updates it in happy-dom.
    const documentUrl = kind === 'document-id' ? url.replace('123', '124')
      : kind === 'document-edit' ? `${url}&e=T`
      : kind === 'duplicate-id' ? `${url}&id=123`
      : kind === 'cross-origin' ? url.replace('fixture.', 'other.') : url;
    setUrl(child, documentUrl);
    expect(child.location.href).toBe(documentUrl);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)?.profile).toBeUndefined();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
  });
  it('withdraws entity density when the embedded source stops qualifying as a customer', async () => {
    (window as any).happyDOM.setURL(HOST.replace('sales-order', 'entity'));
    const url = CONTENT.replace('/accounting/transactions/salesord.nl', '/common/entity/custjob.nl');
    setUrl(child, url); frame.src = url;
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    frame.src = url.replace('custjob.nl', 'vendor.nl'); await flush();
    expect(child.querySelector(STYLE)).toBeNull();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(false);
    frame.src = url; await flush();
    expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose();
    expect(child.querySelector(STYLE)).toBeNull();
  });
  it.each([
    ['wrong record', CONTENT.replace('123', '124')],
    ['wrong origin', CONTENT.replace('fixture.', 'other.')],
    ['http', CONTENT.replace('https:', 'http:')],
    ['wrong type', CONTENT.replace('salesord.nl', 'invoice.nl')],
    ['edit', `${CONTENT}&e=T`], ['edit alias', `${CONTENT}&edit=T`],
    ['ambiguous id', `${CONTENT}&id=123`], ['ambiguous mode', `${CONTENT}&e=F&e=F`],
    ['setup', 'https://fixture.app.netsuite.com/app/setup/company.nl?id=123'],
    ['pending', 'about:blank'],
  ])('refuses %s content without touching it', (_name, url) => {
    setUrl(child, url); frame.src = url;
    const ctx = context(); installNextCompactDensity(ctx);
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
    expect(child.querySelector(STYLE)).toBeNull();
  });
  it.each(['classic', 'redwood', 'refreshed'])('refuses standalone %s and an explicitly non-Next wrapper', theme => {
    document.body.dataset.pageTheme = theme;
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    frame.remove(); document.documentElement.innerHTML = fixture;
    document.body.dataset.pageTheme = theme;
    (window as any).happyDOM.setURL(CONTENT);
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });
  it('refuses mismatched source, stale adapter, child injection, multiple and nested frames', () => {
    frame.src = CONTENT.replace('123', '124');
    expect(resolveNextDensityTarget(context())).toBeUndefined(); frame.src = CONTENT;
    const ctx = context();
    Object.defineProperty(ctx.uiAdapter, 'contentDocument', { value: document });
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
    expect(resolveNextDensityTarget({ ...context(), frame: { isTopFrame: false } })).toBeUndefined();
    const extra = document.createElement('iframe'); extra.id = 'classicIframe'; document.body.append(extra);
    expect(resolveNextDensityTarget(context())).toBeUndefined(); extra.remove();
    child.body.append(child.createElement('iframe'));
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });
  it('refuses inaccessible content and save/edit controls even on a view URL', () => {
    const save = child.createElement('button'); save.id = 'submitter'; child.querySelector('form')!.append(save);
    expect(resolveNextDensityTarget(context())).toBeUndefined(); save.remove();
    const ctx = context();
    Object.defineProperty(frame, 'contentDocument', { configurable: true, get() { throw new Error('inaccessible'); } });
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
    expect(resolveNextDensityTarget({ url: location.href })).toBeUndefined();
  });
  it.each(['hidden', 'editable', 'dialog', 'extension', 'unknown-shape'])('refuses a %s wrapper', kind => {
    const field = child.querySelector<HTMLElement>('#view-field')!;
    if (kind === 'hidden') field.hidden = true;
    if (kind === 'editable') field.querySelector('.inputreadonly')!.append(child.createElement('input'));
    if (kind === 'dialog') field.parentElement!.setAttribute('role', 'dialog');
    if (kind === 'extension') field.querySelector('.uir-assistive-content')!.setAttribute('data-nsp-shadow-surface', 'other');
    if (kind === 'unknown-shape') field.querySelector('.inputreadonly')!.classList.remove('inputreadonly');
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });
  it('fails closed over the field bound', () => {
    const original = child.querySelector('#view-field')!;
    for (let i = 0; i < 512; i++) original.parentElement!.append(original.cloneNode(true));
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });
  it.each(['disable', 'admission-loss'])('overrides native important spacing only on owned fields and restores it on %s', async reason => {
    const nativeStyle = child.createElement('style');
    nativeStyle.textContent = '.uir-field-wrapper:not(.uir-onoff) { margin-bottom: 7px !important; }';
    child.head.append(nativeStyle);
    const field = child.querySelector<HTMLElement>('#view-field')!;
    const outside = child.createElement('div'); outside.className = 'uir-field-wrapper';
    const foreign = outside.cloneNode() as HTMLElement; foreign.setAttribute(MARKER, 'other-owner');
    child.body.append(outside, foreign);
    const spacing = (element: HTMLElement) => child.defaultView!.getComputedStyle(element).marginBottom;
    expect(spacing(field)).toBe('7px');
    const ctx = context(); installNextCompactDensity(ctx);
    expect(field.getAttribute(MARKER)).toBe('');
    expect(spacing(field)).toBe('4px');
    expect(spacing(outside)).toBe('7px');
    expect(spacing(foreign)).toBe('7px');
    // Native CSS can arrive after the density stylesheet during page loading.
    child.head.append(nativeStyle);
    expect(spacing(field)).toBe('4px');
    if (reason === 'admission-loss') {
      child.body.dataset.pageTheme = 'redwood'; await flush();
    } else await ctx.scope!.dispose();
    expect(spacing(field)).toBe('7px');
    expect(field.hasAttribute(MARKER)).toBe(false);
    expect(child.querySelector(STYLE)).toBeNull();
    expect(nativeStyle.textContent).toBe('.uir-field-wrapper:not(.uir-onoff) { margin-bottom: 7px !important; }');
    expect(foreign.getAttribute(MARKER)).toBe('other-owner');
  });
  it('only changes wrapper margin, preserving all field/assistive nodes and native event state', async () => {
    const field = child.querySelector<HTMLElement>('#view-field')!;
    const nodes = [...field.querySelectorAll('*')];
    const changed = vi.fn(); child.addEventListener('change', changed); child.addEventListener('input', changed);
    const ctx = context(); installNextCompactDensity(ctx);
    expect(child.defaultView!.getComputedStyle(field).marginBottom).toBe('4px');
    expect(field.getAttribute('style')).toBeNull();
    expect([...field.querySelectorAll('*')]).toEqual(nodes);
    const required = child.querySelector<HTMLElement>('.uir-required')!;
    required.hidden = false; required.textContent = 'Required now'; await flush();
    expect(required.textContent).toBe('Required now'); expect(required.hidden).toBe(false);
    field.style.marginBottom = '11px'; await flush();
    expect(child.defaultView!.getComputedStyle(field).marginBottom).toBe('4px');
    expect(field.style.marginBottom).toBe('11px');
    await ctx.scope!.dispose();
    expect(child.defaultView!.getComputedStyle(field).marginBottom).toBe('11px');
    expect(field.style.marginBottom).toBe('11px'); expect(changed).not.toHaveBeenCalled();
  });
  it('withdraws and resumes on signature/visibility changes, without removing another marker owner', async () => {
    const field = child.querySelector<HTMLElement>('#view-field')!;
    const ctx = context(); installNextCompactDensity(ctx);
    field.hidden = true; await flush(); expect(child.querySelector(STYLE)).toBeNull();
    field.hidden = false; await flush(); expect(field.hasAttribute(MARKER)).toBe(true);
    child.body.dataset.pageTheme = 'redwood'; await flush(); expect(child.querySelector(STYLE)).toBeNull();
    child.body.dataset.pageTheme = 'redwood-next'; await flush(); expect(field.hasAttribute(MARKER)).toBe(true);
    field.setAttribute(MARKER, 'other-owner');
    await ctx.scope!.dispose(); expect(field.getAttribute(MARKER)).toBe('other-owner');
  });
  it.each(['body', 'head', 'host-head', 'host-body', 'frame', 'load'])('retires old effects and captured identity on %s replacement/ABA', async kind => {
    const ctx = context(); installNextCompactDensity(ctx);
    const before = resolveNextDensityTarget(ctx)!;
    const oldStyle = child.querySelector(STYLE)!;
    if (kind === 'body') { const body = child.body; body.remove(); child.documentElement.append(body); }
    if (kind === 'head') { child.head.replaceWith(child.createElement('head')); }
    if (kind === 'host-head') { document.head.replaceWith(document.createElement('head')); }
    if (kind === 'host-body') { const body = document.body; body.remove(); document.documentElement.append(body); }
    if (kind === 'frame') { frame.remove(); document.querySelector('main')!.append(frame); }
    if (kind === 'load') frame.dispatchEvent(new Event('load'));
    await flush();
    expect(oldStyle.isConnected).toBe(false);
    expect(sameNextDensityTarget(before, resolveNextDensityTarget(ctx))).toBe(false);
    await ctx.scope!.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('cleans the former frame document before following a new one', async () => {
    const ctx = context(); installNextCompactDensity(ctx);
    const old = child; const field = old.querySelector('#view-field')!;
    const next = document.createElement('iframe'); next.id = 'classicIframe'; frame.replaceWith(next);
    const doc = next.contentDocument!; setUrl(doc, CONTENT); next.src = CONTENT;
    doc.documentElement.innerHTML = fixture; await flush();
    expect(old.querySelector(STYLE)).toBeNull(); expect(field.hasAttribute(MARKER)).toBe(false);
    expect(doc.querySelector('#view-field')!.hasAttribute(MARKER)).toBe(true);
    await ctx.scope!.dispose(); expect(doc.querySelector(STYLE)).toBeNull();
  });
  it('does not reapply during pagehide, and supports clean off/re-enable', async () => {
    const ctx = context(); installNextCompactDensity(ctx);
    child.defaultView!.dispatchEvent(new Event('pagehide')); await flush();
    child.body.append(child.createElement('div')); await flush(); expect(child.querySelector(STYLE)).toBeNull();
    child.defaultView!.dispatchEvent(new Event('pageshow')); await flush(); expect(child.querySelector(STYLE)).not.toBeNull();
    await ctx.scope!.dispose(); expect(child.querySelector(STYLE)).toBeNull();
    const next = context(); installNextCompactDensity(next); expect(child.querySelectorAll(STYLE)).toHaveLength(1);
    await next.scope!.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('cleans earlier subscriptions when frame listener acquisition throws', () => {
    const ctx = context();
    vi.spyOn(frame, 'addEventListener').mockImplementation(() => { throw new Error('listener failure'); });
    expect(() => installNextCompactDensity(ctx)).toThrow('listener failure');
    expect(child.querySelector(STYLE)).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('withdraws for a hidden host frame and rejects a retired load callback', async () => {
    const add = vi.spyOn(frame, 'addEventListener');
    const ctx = context(); installNextCompactDensity(ctx);
    const oldLoad = add.mock.calls.find(([type]) => type === 'load')![1] as EventListener;
    frame.hidden = true; await flush(); expect(child.querySelector(STYLE)).toBeNull();
    frame.hidden = false; await flush(); expect(child.querySelector(STYLE)).not.toBeNull();
    frame.dispatchEvent(new Event('load')); await flush();
    const currentStyle = child.querySelector(STYLE);
    oldLoad(new Event('load')); await flush();
    expect(child.querySelector(STYLE) === currentStyle).toBe(true);
  });
});
