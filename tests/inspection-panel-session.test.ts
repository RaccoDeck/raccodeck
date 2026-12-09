// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { createInspectionPanelSession, type InspectionPanelSession } from '../src/core/ui-kit/inspection-panel-session';

const PAGE = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT = 'https://1234567.app.netsuite.com/next/sales-order/42';
const sessions: InspectionPanelSession[] = [];
const setUrl = (url: string) => (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
function mount(parent: HTMLElement | ShadowRoot = document.body) {
  const container = parent.ownerDocument.createElement('div');
  const root = parent.ownerDocument.createElement('section');
  parent.append(container); container.append(root);
  return { container, root };
}
function frame() {
  const element = document.createElement('iframe'); element.id = 'classicIframe';
  document.body.append(element);
  Object.defineProperty(element.contentDocument!, 'location', { configurable: true, value: new URL(PAGE) });
  element.contentDocument!.body.innerHTML = '<label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="Visible">';
  return element;
}
function createPanelFrame(parent: HTMLElement | ShadowRoot = document.body) {
  const element = parent.ownerDocument.createElement('iframe'); parent.append(element);
  // happy-dom exposes the child window's parent but does not implement
  // Window.frameElement. Model this browser relationship explicitly so these
  // tests exercise the captured ancestor chain, not unrelated DOM observers.
  Object.defineProperty(element.contentDocument!.defaultView!, 'frameElement', { configurable: true, value: element });
  return element;
}
function createShadowSurface(parent: HTMLElement | ShadowRoot = document.body) {
  const host = parent.ownerDocument.createElement('div'); parent.append(host);
  return { host, shadow: host.attachShadow({ mode: 'open' }) };
}
function own(session: InspectionPanelSession) { sessions.push(session); return session; }

describe('shared read-only inspection session', () => {
  beforeEach(() => { resetObserverBus(); setUrl(PAGE); document.body.innerHTML = ''; });
  afterEach(async () => {
    for (const session of sessions.splice(0)) { session.dispose(); await session.scope.dispose(); }
    resetObserverBus(); vi.restoreAllMocks(); document.body.innerHTML = '';
  });
  it('captures one current target and disposes idempotently with its parent', async () => {
    const { root } = mount(); const parent = new LifecycleScope(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE, scope: parent }, 'inspection-a', invalidated));
    expect(session.target.contentDocument).toBe(document); expect(session.isCurrent()).toBe(true);
    await parent.dispose(); await session.scope.dispose(); session.dispose();
    expect(root.isConnected).toBe(false); expect(session.signal.aborted).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); expect(invalidated).not.toHaveBeenCalled();
  });
  it('fails a stale initial context, aborts pending work and keeps an explanatory surface', () => {
    const { root } = mount(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE + '&e=T' }, 'inspection-b', invalidated));
    expect(session.isCurrent()).toBe(false); expect(session.signal.aborted).toBe(true);
    expect(root.isConnected).toBe(true); expect(session.scope.signal.aborted).toBe(false);
    expect(session.isCurrent()).toBe(false); expect(invalidated).toHaveBeenCalledOnce();
  });
  it('rejects an eventless host navigation before an action', () => {
    const { root } = mount(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-c', invalidated));
    setUrl(PAGE.replace('42', '43'));
    expect(session.isCurrent()).toBe(false); expect(invalidated).toHaveBeenCalledOnce();
  });
  it('keeps a hash-only move current', () => {
    const { root } = mount();
    const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-d', vi.fn()));
    setUrl(PAGE + '#items'); expect(session.isCurrent()).toBe(true);
  });
  it('invalidates when the live host URL becomes inaccessible', () => {
    const { root } = mount(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-protected', invalidated));
    expect(session.isCurrent()).toBe(true);
    const spy = vi.spyOn(document, 'location', 'get').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    expect(session.isCurrent()).toBe(false); expect(session.signal.aborted).toBe(true);
    expect(invalidated).toHaveBeenCalledOnce(); spy.mockRestore();
  });
  it('rejects a same-document content URL change while the host stays unchanged', () => {
    setUrl(NEXT); const embedded = frame(); const { root } = mount(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: NEXT, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-e', invalidated));
    expect(session.isCurrent()).toBe(true);
    Object.defineProperty(embedded.contentDocument!, 'location', { configurable: true, value: new URL(PAGE + '&e=T') });
    expect(session.isCurrent()).toBe(false); expect(invalidated).toHaveBeenCalledOnce();
  });
  it('rejects an iframe replacement even at the identical URL', async () => {
    setUrl(NEXT); const embedded = frame(); const { root } = mount(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: NEXT, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-f', invalidated));
    expect(session.isCurrent()).toBe(true);
    embedded.remove(); frame();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    expect(root.isConnected).toBe(true); expect(session.isCurrent()).toBe(false);
    expect(invalidated).toHaveBeenCalledOnce();
  });
  it('disposes a removed panel but leaves a sibling observer active', async () => {
    const sibling = vi.fn(); const removeSibling = subscribeDomMutations('inspection-sibling', sibling, document);
    const { root } = mount(); const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-g', vi.fn()));
    root.remove(); await vi.waitFor(() => expect(session.scope.signal.aborted).toBe(true));
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    document.body.append(document.createElement('p'));
    await vi.waitFor(() => expect(sibling).toHaveBeenCalled()); removeSibling();
  });
  it('replacing a renderer in the same container disposes its previous session', async () => {
    const { container, root } = mount(); const first = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-h', vi.fn()));
    const secondRoot = document.createElement('section'); container.replaceChildren(secondRoot);
    const second = own(createInspectionPanelSession(secondRoot, { url: PAGE }, 'inspection-h', vi.fn()));
    await first.scope.dispose(); expect(first.signal.aborted).toBe(true); expect(second.isCurrent()).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
  });
  it('closing an ancestor panel iframe disposes inner resources', async () => {
    const panelFrame = createPanelFrame();
    const panelDoc = panelFrame.contentDocument!; const { root } = mount(panelDoc.body);
    const session = own(createInspectionPanelSession(root, { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-i', vi.fn()));
    expect(session.isCurrent()).toBe(true); panelFrame.remove();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('rejects a removed panel iframe synchronously before queued observer delivery', async () => {
    const panelFrame = createPanelFrame();
    const { root } = mount(panelFrame.contentDocument!.body);
    const session = own(createInspectionPanelSession(root, { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-sync-frame', vi.fn()));
    expect(session.isCurrent()).toBe(true);
    panelFrame.remove();
    expect(session.isCurrent()).toBe(false); expect(session.signal.aborted).toBe(true);
    expect(root.isConnected).toBe(false);
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('disposes the old panel document when the same iframe loads another document at the same URL', async () => {
    const panelFrame = createPanelFrame();
    const oldDocument = panelFrame.contentDocument!;
    Object.defineProperty(oldDocument, 'location', { configurable: true, value: new URL(PAGE) });
    const { root } = mount(oldDocument.body);
    const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-document-replacement', invalidated));
    expect(session.isCurrent()).toBe(true);
    const replacement = document.implementation.createHTMLDocument('Replacement panel');
    Object.defineProperty(replacement, 'location', { configurable: true, value: new URL(PAGE) });
    Object.defineProperty(panelFrame, 'contentDocument', { configurable: true, value: replacement });
    expect(panelFrame.isConnected).toBe(true); expect(root.isConnected).toBe(true);
    expect(session.isCurrent()).toBe(false); expect(session.signal.aborted).toBe(true);
    expect(root.isConnected).toBe(false); expect(invalidated).not.toHaveBeenCalled();
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('checks every panel ancestor, including replacement of an outer frame document', async () => {
    const outer = createPanelFrame();
    const outerDocument = outer.contentDocument!;
    const inner = createPanelFrame(outerDocument.body);
    const { root } = mount(inner.contentDocument!.body);
    const session = own(createInspectionPanelSession(root, { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-nested-frame', vi.fn()));
    expect(session.isCurrent()).toBe(true);
    Object.defineProperty(outer, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument('Another outer panel') });
    expect(inner.isConnected).toBe(true); expect(outer.isConnected).toBe(true);
    expect(session.isCurrent()).toBe(false); expect(root.isConnected).toBe(false);
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('disposes a root removed inside a shadow surface without another action or parent disposal', async () => {
    const { shadow } = createShadowSurface(); const { root } = mount(shadow);
    const parent = new LifecycleScope(); const invalidated = vi.fn();
    const session = own(createInspectionPanelSession(root, { url: PAGE, scope: parent }, 'inspection-shadow-root', invalidated));
    expect(session.isCurrent()).toBe(true);
    root.remove();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    expect(parent.signal.aborted).toBe(false); expect(invalidated).not.toHaveBeenCalled();
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    await parent.dispose();
  });
  it('disposes a removed shadow wrapper while retaining a sibling subscription in that shadow root', async () => {
    const { shadow } = createShadowSurface(); const sibling = vi.fn();
    const removeSibling = subscribeDomMutations('inspection-shadow-sibling', sibling, shadow);
    const { root, container } = mount(shadow);
    const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-shadow-wrapper', vi.fn()));
    container.remove();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    sibling.mockClear(); shadow.append(document.createElement('span'));
    await vi.waitFor(() => expect(sibling).toHaveBeenCalled()); removeSibling();
  });
  it('observes outer shadow roots so removing a nested shadow host releases the inner panel', async () => {
    const outer = createShadowSurface(); const inner = createShadowSurface(outer.shadow);
    const { root } = mount(inner.shadow);
    const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-shadow-nested', vi.fn()));
    expect(session.isCurrent()).toBe(true);
    inner.host.remove();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    expect(outer.host.isConnected).toBe(true);
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('observes the shadow tree containing an ancestor panel iframe', async () => {
    const { shadow } = createShadowSurface();
    const panelFrame = createPanelFrame(shadow); const { root } = mount(panelFrame.contentDocument!.body);
    const session = own(createInspectionPanelSession(root, { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'inspection-shadow-frame', vi.fn()));
    expect(session.isCurrent()).toBe(true);
    panelFrame.remove();
    await vi.waitFor(() => expect(session.signal.aborted).toBe(true));
    expect(root.isConnected).toBe(false);
    await session.scope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('external session scope disposal releases subscriptions and root exactly once', async () => {
    const { root } = mount(); const session = own(createInspectionPanelSession(root, { url: PAGE }, 'inspection-j', vi.fn()));
    await session.scope.dispose(); session.dispose();
    expect(root.isConnected).toBe(false); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
});
