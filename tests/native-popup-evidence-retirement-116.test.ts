// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
// Authored unit transport only: the actual consumer, typed broker and packaged
// producer execute below. These sender/executor fixtures prove no browser transport.
const transport = vi.hoisted(() => ({
  runtime: { id: 'unit-extension-116', sendMessage: vi.fn(), getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })) },
  userScripts: { execute: vi.fn() },
}));
vi.mock('wxt/browser', () => ({ browser: transport }));
import { readNativePopupEvidence } from '../src/core/netsuite/native-popup-evidence';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import type { PageReadOperationRequest } from '../src/core/messaging/page-read-operations';

const HOST_URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=116';
const DOC = 'data-nsp-native-popup-document', POPUP = 'data-nsp-native-popup-evidence';
type Phase = 'locate' | 'confirm';
let context: FeatureContext, caller: AbortController, active: boolean;
let afterReply: ((phase: Phase) => void | Promise<void>) | undefined;
let listenerSpies: Array<{
  signal: AbortSignal;
  add: MockInstance<AbortSignal['addEventListener']>;
  remove: MockInstance<AbortSignal['removeEventListener']>;
}>;
function register(doc: Document) {
  const nodes = ['first', 'second'].map(id => doc.getElementById(id)! as HTMLElement);
  Object.defineProperty(doc.defaultView!, 'dropdowns', { configurable: true, value: {
    one: { div: nodes[0], bOpen: true }, two: { div: nodes[1], bOpen: true },
  } });
  return nodes;
}
function capture() { return readNativePopupEvidence({ context, signal: caller.signal, isCurrent: () => active, timeoutMs: 2000 }); }
function clean(doc = document) { expect(doc.querySelectorAll(`[${DOC}],[${POPUP}]`)).toHaveLength(0); }
function removedListeners() {
  for (const { signal, add, remove } of listenerSpies) {
    const added = add.mock.calls.filter(([type]) => type === 'abort');
    expect(added).toHaveLength(1);
    const explicit = added.map(([type, listener]) => [type, listener]);
    // happy-dom also invokes removeEventListener for the once registration.
    expect(remove.mock.calls.filter(([type]) => type === 'abort')).toEqual(signal.aborted ? [...explicit, ...explicit] : explicit);
  }
}
function breakAttribute(node: Element, method: 'getAttribute' | 'removeAttribute', attribute: string) {
  if (method === 'getAttribute') {
    const read = node.getAttribute.bind(node);
    return vi.spyOn(node, 'getAttribute').mockImplementation((name: string) => {
      if (name === attribute) throw new Error('unit retired getAttribute');
      return read(name);
    });
  }
  const remove = node.removeAttribute.bind(node);
  return vi.spyOn(node, 'removeAttribute').mockImplementation((name: string) => {
    if (name === attribute) throw new Error('unit retired removeAttribute');
    remove(name);
  });
}
function breakQuery(doc: Document, attribute: string) {
  const original = doc.querySelectorAll.bind(doc);
  return vi.spyOn(doc, 'querySelectorAll').mockImplementation((selector: string) => {
    if (selector === `[${attribute}]`) throw new Error('unit retired Document query');
    return original(selector);
  });
}
function embed() {
  document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
  document.body.setAttribute('data-page-theme', 'next');
  const frame = document.querySelector('iframe')!, doc = frame.contentDocument!;
  doc.body.className = 'uir-classic'; doc.body.innerHTML = '<div id="first"></div><div id="second"></div><input value="preserve">';
  const nodes = register(doc); context.uiAdapter = resolveNetSuiteUiAdapter(document);
  expect(context.uiAdapter.contentDocument).toBe(doc);
  return { frame, doc, nodes };
}
function replaceFrame(frame: HTMLIFrameElement, doc: Document) {
  const saved = doc.documentElement.cloneNode(true);
  const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; replacement.src = 'about:blank';
  frame.replaceWith(replacement);
  const next = replacement.contentDocument!, copy = next.importNode(saved, true);
  next.removeChild(next.documentElement); next.appendChild(copy);
  return next;
}

describe('popup cleanup116: actual contracts with synthetic unit transport and exception seams', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(HOST_URL);
    document.documentElement.removeAttribute(DOC);
    document.documentElement.innerHTML = '<head></head><body class="uir-classic"><div id="first"></div><div id="second"></div><input value="preserve"><select><option value="a">A</option></select></body>';
    register(document); caller = new AbortController(); active = true; afterReply = undefined;
    context = { url: HOST_URL, scope: new LifecycleScope(), uiAdapter: resolveNetSuiteUiAdapter(document) };
    listenerSpies = [caller.signal, context.scope!.signal].map(signal => ({
      signal, add: vi.spyOn(signal, 'addEventListener'), remove: vi.spyOn(signal, 'removeEventListener'),
    }));
    transport.userScripts.execute.mockReset().mockImplementation(async ({ js, target, world }) => {
      expect(target).toEqual({ documentIds: ['unit-document-116'], tabId: 116 }); expect(world).toBe('MAIN');
      const result = await new Function('window', 'document', 'location', `return ${js[0].code}`)(window, document, window.location);
      return [{ documentId: 'unit-document-116', frameId: 0, result }];
    });
    transport.runtime.sendMessage.mockReset().mockImplementation(async (request: PageReadOperationRequest) => {
      expect(request.command).toBe('nativePopupEvidence');
      const response = await runPageReadOperationInBackground(request, {
        id: 'unit-extension-116', tab: { id: 116, url: HOST_URL }, url: HOST_URL, frameId: 0, documentId: 'unit-document-116',
      });
      await afterReply?.(request.payload.phase as Phase);
      return response;
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks(); await context.scope?.dispose(); Reflect.deleteProperty(window, 'dropdowns');
  });

  it.each(['host', 'iframe'])('keeps stable %s evidence and native values; removes both listeners', async target => {
    const doc = target === 'iframe' ? embed().doc : document;
    const nodes = ['first', 'second'].map(id => doc.getElementById(id));
    expect(await capture()).toMatchObject({ status: 'complete', popups: nodes, target: target === 'host' ? 'host' : 'classicIframe' });
    clean(doc); clean(); removedListeners(); expect(doc.querySelector('input')!.value).toBe('preserve');
    if (target === 'host') expect(document.querySelector('select')!.value).toBe('a');
    expect(transport.runtime.sendMessage).toHaveBeenCalledTimes(2);
  });

  it.each(['getAttribute', 'removeAttribute'] as const)('guards original %s before abort and continues accessible owned targets', async method => {
    const root = document.documentElement, nodes = register(document);
    let clone!: Element, foreign!: Element, fault!: ReturnType<typeof breakAttribute>;
    afterReply = phase => {
      if (phase !== 'confirm') return;
      clone = nodes[0].cloneNode(true) as Element; document.body.append(clone);
      foreign = nodes[1].cloneNode(true) as Element; foreign.setAttribute(POPUP, 'foreign-exact'); document.body.append(foreign);
      fault = breakAttribute(root, method, DOC);
      active = false; expect(() => caller.abort()).not.toThrow();
      expect(nodes[0].hasAttribute(POPUP)).toBe(false); expect(nodes[1].hasAttribute(POPUP)).toBe(false);
      expect(clone.hasAttribute(POPUP)).toBe(false); expect(foreign.getAttribute(POPUP)).toBe('foreign-exact');
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners();
    expect(fault).toHaveBeenCalled(); fault.mockRestore();
    expect(root.hasAttribute(DOC)).toBe(true); expect(clone.hasAttribute(POPUP)).toBe(false);
  });

  it.each(['getAttribute', 'removeAttribute'] as const)('does not report complete when final original %s is inaccessible', async method => {
    const nodes = register(document); let fault!: ReturnType<typeof breakAttribute>;
    afterReply = phase => { if (phase === 'confirm') fault = breakAttribute(document.documentElement, method, DOC); };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners();
    expect(nodes[0].hasAttribute(POPUP)).toBe(false); expect(nodes[1].hasAttribute(POPUP)).toBe(false); fault.mockRestore();
  });

  it.each([DOC, POPUP])('isolates a throwing Document query for %s and never claims complete cleanup', async attribute => {
    let fault!: ReturnType<typeof breakQuery>; const nodes = register(document);
    afterReply = phase => { if (phase === 'confirm') fault = breakQuery(document, attribute); };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners();
    expect(document.documentElement.hasAttribute(DOC)).toBe(false);
    expect(nodes.every(node => !node.hasAttribute(POPUP))).toBe(true); expect(fault).toHaveBeenCalled(); fault.mockRestore();
  });

  it.each(['getAttribute', 'removeAttribute'] as const)('isolates clone %s while later owned clone and foreign values survive correctly', async method => {
    let broken!: Element, good!: Element, foreign!: Element, fault!: ReturnType<typeof breakAttribute>;
    afterReply = phase => {
      if (phase !== 'confirm') return;
      const first = document.getElementById('first')!, second = document.getElementById('second')!;
      broken = first.cloneNode(true) as Element; good = second.cloneNode(true) as Element; foreign = second.cloneNode(true) as Element;
      foreign.setAttribute(POPUP, 'foreign-exact'); document.body.append(broken, good, foreign);
      fault = breakAttribute(broken, method, POPUP); active = false;
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners();
    expect(good.hasAttribute(POPUP)).toBe(false); expect(foreign.getAttribute(POPUP)).toBe('foreign-exact');
    expect(document.getElementById('first')!.hasAttribute(POPUP)).toBe(false); fault.mockRestore();
    expect(broken.hasAttribute(POPUP)).toBe(true);
  });

  it('continues replacement Document cleanup after retained Document and original become inaccessible', async () => {
    const { frame, doc } = embed(); let next!: Document, originalFault!: ReturnType<typeof breakAttribute>, queryFault!: ReturnType<typeof breakQuery>;
    afterReply = phase => {
      if (phase !== 'confirm') return;
      next = replaceFrame(frame, doc);
      originalFault = breakAttribute(doc.documentElement, 'getAttribute', DOC);
      queryFault = breakQuery(doc, DOC);
      active = false;
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] });
    clean(next); clean(); removedListeners(); expect(queryFault).toHaveBeenCalled(); originalFault.mockRestore(); queryFault.mockRestore();
  });

  it.each(['locate', 'confirm'] as const)('removes other attribute clones despite a %s retirement Document query failure', async phaseAt => {
    let clone!: Element, fault!: ReturnType<typeof breakQuery>;
    afterReply = phase => {
      if (phase !== phaseAt) return;
      clone = document.documentElement.cloneNode(false) as Element; document.body.append(clone);
      fault = breakQuery(document, POPUP); active = false;
      expect(() => caller.abort()).not.toThrow();
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] });
    expect(clone.hasAttribute(DOC)).toBe(false); removedListeners(); fault.mockRestore();
  });

  it.each([
    ['caller', 'locate'], ['caller', 'confirm'], ['scope', 'locate'], ['scope', 'confirm'],
  ] as const)('settles delayed %s retirement at %s without rejected Promise, remarks or listener leaks', async (owner, phaseAt) => {
      let release!: () => void, entered!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; }), waiting = new Promise<void>(resolve => { entered = resolve; });
      let fault!: ReturnType<typeof breakAttribute>;
      afterReply = async phase => {
        if (phase !== phaseAt) return;
        fault = breakAttribute(document.documentElement, 'getAttribute', DOC); entered(); await held;
      };
      const pending = capture();
      // Observe a rejection immediately even when the synchronous abort assertion
      // fails in RED; then release the actual response in all cases.
      const settled = pending.then(value => ({ value, error: undefined }), error => ({ value: undefined, error }));
      await waiting;
      let retirementError: unknown;
      try { if (owner === 'caller') caller.abort(); else await context.scope!.dispose(); }
      catch (error) { retirementError = error; }
      const nodes = ['first', 'second'].map(id => document.getElementById(id)!);
      const cleanedAtRetirement = nodes.every(node => !node.hasAttribute(POPUP));
      release(); const result = await settled;
      expect(retirementError).toBeUndefined(); expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({ status: 'unavailable', popups: [] });
      expect(cleanedAtRetirement).toBe(true); removedListeners(); fault.mockRestore();
      expect(nodes.every(node => !node.hasAttribute(POPUP))).toBe(true);
  });

  it('preserves foreign original and clone exact values while removing owned document evidence', async () => {
    afterReply = phase => {
      if (phase !== 'confirm') return;
      const node = document.getElementById('first')!; node.setAttribute(POPUP, 'foreign-exact');
      const clone = node.cloneNode(true) as Element; clone.id = 'foreign'; document.body.append(clone);
    };
    expect(await capture()).toMatchObject({ status: 'incomplete' }); removedListeners();
    expect(document.getElementById('first')!.getAttribute(POPUP)).toBe('foreign-exact');
    expect(document.getElementById('foreign')!.getAttribute(POPUP)).toBe('foreign-exact');
    expect(document.documentElement.hasAttribute(DOC)).toBe(false); expect(document.getElementById('second')!.hasAttribute(POPUP)).toBe(false);
  });

  it.each(['duplicate', 'foreign-origin'])('does not extend copied-token cleanup authority to %s replacement frames', async kind => {
    const { frame, doc } = embed(); let next!: Document;
    afterReply = phase => {
      if (phase !== 'confirm') return;
      next = replaceFrame(frame, doc);
      if (kind === 'duplicate') { const extra = document.createElement('iframe'); extra.id = 'classicIframe'; document.body.append(extra); }
      else vi.spyOn(next.defaultView!.location, 'href', 'get').mockReturnValue('https://foreign.example/app/record');
      active = false;
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners(); clean(doc);
    expect(next.querySelectorAll(`[${DOC}],[${POPUP}]`)).toHaveLength(3);
  });

  it('reports unavailable when discovering replacement cleanup targets throws', async () => {
    let fault!: MockInstance<Document['querySelectorAll']>;
    afterReply = phase => {
      if (phase !== 'confirm') return;
      const query = document.querySelectorAll.bind(document);
      fault = vi.spyOn(document, 'querySelectorAll').mockImplementation((selector: string) => {
        if (selector === 'iframe#classicIframe') throw new Error('unit inaccessible frame query');
        return query(selector);
      });
    };
    await expect(capture()).resolves.toMatchObject({ status: 'unavailable', popups: [] }); removedListeners(); fault.mockRestore(); clean();
  });
});
