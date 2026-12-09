// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'extension-id', sendMessage: vi.fn(), getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })) },
  userScripts: { execute: vi.fn() },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));
import { readNativePopupEvidence, readNativePopupAdmission } from '../src/core/netsuite/native-popup-evidence';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import type { PageReadOperationRequest } from '../src/core/messaging/page-read-operations';

const URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';
const DOC_ATTR = 'data-nsp-native-popup-document', POPUP_ATTR = 'data-nsp-native-popup-evidence';
let context: FeatureContext, controller: AbortController, active: boolean, phase: string;
let beforeMain: ((phase: string) => void) | undefined, afterMain: ((phase: string) => void) | undefined;
let afterReply: ((phase: string, response: any) => void) | undefined;
function popup(doc = document) { return doc.getElementById('popup')! as HTMLElement; }
function registry(doc = document) {
  const value = { one: { div: popup(doc), bOpen: true } };
  Object.defineProperty(doc.defaultView!, 'dropdowns', { configurable: true, value });
  return value;
}
function capture() { return readNativePopupEvidence({ context, signal: controller.signal, isCurrent: () => active, timeoutMs: 2000 }); }
function clean(doc = document) { expect(doc.querySelectorAll(`[${DOC_ATTR}],[${POPUP_ATTR}]`)).toHaveLength(0); }
describe('native popup evidence consumer through actual typed broker and packaged producer', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(URL);
    document.documentElement.removeAttribute(DOC_ATTR);
    document.documentElement.innerHTML = '<head></head><body class="uir-classic"><div id="popup"></div><div id="other"></div><input value="preserve"><select><option value="a">A</option></select></body>';
    registry(); active = true; controller = new AbortController(); beforeMain = undefined; afterMain = undefined; afterReply = undefined;
    context = { url: URL, scope: new LifecycleScope(), uiAdapter: resolveNetSuiteUiAdapter(document) };
    browserMock.userScripts.execute.mockReset().mockImplementation(async ({ js, target, world }) => {
      expect(target).toEqual({ documentIds: ['document-fixture'], tabId: 42 });
      expect(world).toBe('MAIN');
      beforeMain?.(phase);
      const result = await new Function('window', 'document', 'location', `return ${js[0].code}`)(window, document, window.location);
      afterMain?.(phase);
      return [{ documentId: 'document-fixture', frameId: 0, result }];
    });
    browserMock.runtime.sendMessage.mockReset().mockImplementation(async (request: PageReadOperationRequest) => {
      expect(request.command).toBe('nativePopupEvidence');
      phase = String(request.payload.phase);
      const response = await runPageReadOperationInBackground(request, { id: 'extension-id', tab: { id: 42, url: URL }, url: URL, frameId: 0, documentId: 'document-fixture' });
      afterReply?.(phase, response);
      return response;
    });
  });
  afterEach(async () => { await context.scope?.dispose(); Reflect.deleteProperty(window, 'dropdowns'); });
  it.each(['empty', 'candidate'] as const)('admission locate-only always reads %s and never confirms or paints', async kind => {
    if (kind === 'empty') Object.defineProperty(window, 'dropdowns', { configurable: true, value: {} });
    const token = '0123456789abcdef0123456789abcdef';
    const marker = { token, set: () => { document.documentElement.setAttribute(DOC_ATTR, token); return true; },
      remove: () => { document.documentElement.removeAttribute(DOC_ATTR); return true; } };
    const diagnostic = vi.fn(() => { throw Error('diagnostic sink failure'); });
    const result = await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: performance.now() + 2000, marker, onDiagnostic: diagnostic });
    expect(result).toEqual({ outcome: kind === 'empty' ? 'empty' : 'blocked', cleanup: 'verified' });
    if (kind === 'candidate') expect(diagnostic).toHaveBeenCalledExactlyOnceWith('reader-blocked', 'ge1500');
    else expect(diagnostic).not.toHaveBeenCalled();
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1); expect(phase).toBe('locate'); clean();
    expect(popup().hasAttribute('style')).toBe(false);
  });
  it('refuses admission before IO when remaining budget cannot contain the real transport minimum plus grace', async () => {
    const diagnostic = vi.fn();
    const marker = { token: '0123456789abcdef0123456789abcdef', set: vi.fn(() => true), remove: vi.fn(() => true) };
    const result = await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: performance.now() + 1499, marker, onDiagnostic: diagnostic });
    expect(result.outcome).toBe('unavailable'); expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled(); expect(marker.set).not.toHaveBeenCalled();
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith('budget-insufficient', 'lt1500');
  });
  it('dispatches exactly at1500 remaining with the unchanged1000 transport minimum and refuses a deadline result', async () => {
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: {} });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const token = '0123456789abcdef0123456789abcdef';
    const marker = { token, set: () => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }, remove: () => { document.documentElement.removeAttribute(DOC_ATTR); return true; } };
    try {
      expect(await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 1600, marker }))
        .toEqual({ outcome: 'empty', cleanup: 'verified' });
      expect(browserMock.runtime.sendMessage.mock.calls[0][0].timeoutMs).toBe(1000);
      afterReply = () => { clock.mockReturnValue(1600); };
      const diagnostic = vi.fn();
      expect((await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 1600, marker, onDiagnostic: diagnostic })).outcome).toBe('unavailable');
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith('deadline', 'ge1500');
    } finally { clock.mockRestore(); }
    clean();
  });
  it('does not turn an empty locate into admission when cleanup cannot be verified', async () => {
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: {} });
    const token = '0123456789abcdef0123456789abcdef';
    const marker = { token, set: () => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }, remove: () => { throw Error('cleanup refused'); } };
    const diagnostic = vi.fn();
    expect(await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: performance.now() + 2000, marker, onDiagnostic: diagnostic }))
      .toEqual({ outcome: 'unavailable', cleanup: 'uncertain' });
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith('cleanup-unverified', 'ge1500');
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    clean();
  });
  it('reports budget refusal immediately before IO using the existing clock read and cleans its marker', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValue(101);
    const token = '0123456789abcdef0123456789abcdef', diagnostic = vi.fn();
    const marker = { token, set: vi.fn(() => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }),
      remove: vi.fn(() => { document.documentElement.removeAttribute(DOC_ATTR); return true; }) };
    try {
      expect((await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 1600, marker, onDiagnostic: diagnostic })).outcome).toBe('unavailable');
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith('budget-insufficient', 'lt1500');
      expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
      expect(marker.set).toHaveBeenCalledTimes(1); expect(marker.remove).toHaveBeenCalledTimes(1);
      expect(clock).toHaveBeenCalledTimes(3); clean();
    } finally { clock.mockRestore(); }
  });
  it.each(['deadline', 'cleanup', 'both'] as const)('retains the first pre-IO budget refusal after later %s veto', async mode => {
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValue(101);
    const token = '0123456789abcdef0123456789abcdef', diagnostic = vi.fn();
    const marker = { token, set: vi.fn(() => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }),
      remove: vi.fn(() => {
        document.documentElement.removeAttribute(DOC_ATTR);
        if (mode !== 'cleanup') clock.mockReturnValue(1600);
        return mode === 'deadline';
      }) };
    try {
      expect(await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 1600, marker, onDiagnostic: diagnostic }))
        .toEqual({ outcome: 'unavailable', cleanup: mode === 'deadline' ? 'verified' : 'uncertain' });
      expect(marker.set).toHaveBeenCalledTimes(1); expect(marker.remove).toHaveBeenCalledTimes(1);
      expect(clock).toHaveBeenCalledTimes(3); expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
      expect(browserMock.userScripts.execute).not.toHaveBeenCalled(); clean();
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith('budget-insufficient', 'lt1500');
    } finally { clock.mockRestore(); }
  });
  it('retains the actual candidate observation before a later cleanup veto', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const token = '0123456789abcdef0123456789abcdef', diagnostic = vi.fn();
    const marker = { token, set: vi.fn(() => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }),
      remove: vi.fn(() => { document.documentElement.removeAttribute(DOC_ATTR); return false; }) };
    try {
      expect(await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 2100, marker, onDiagnostic: diagnostic }))
        .toEqual({ outcome: 'unavailable', cleanup: 'uncertain' });
      expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1); expect(browserMock.userScripts.execute).toHaveBeenCalledTimes(1);
      expect(phase).toBe('locate'); expect(marker.set).toHaveBeenCalledTimes(1); expect(marker.remove).toHaveBeenCalledTimes(1);
      expect(clock).toHaveBeenCalledTimes(4); clean(); expect(popup().hasAttribute('style')).toBe(false);
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith('reader-blocked', 'ge1500');
    } finally { clock.mockRestore(); }
  });
  it('observes the cleanup veto before a later wrapper deadline when no earlier cause exists', async () => {
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: {} });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const token = '0123456789abcdef0123456789abcdef', diagnostic = vi.fn();
    const marker = { token, set: vi.fn(() => { document.documentElement.setAttribute(DOC_ATTR, token); return true; }),
      remove: vi.fn(() => { document.documentElement.removeAttribute(DOC_ATTR); clock.mockReturnValue(2100); return false; }) };
    try {
      expect(await readNativePopupAdmission({ context, signal: controller.signal, isCurrent: () => active, deadline: 2100, marker, onDiagnostic: diagnostic }))
        .toEqual({ outcome: 'unavailable', cleanup: 'uncertain' });
      expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1); expect(browserMock.userScripts.execute).toHaveBeenCalledTimes(1);
      expect(marker.set).toHaveBeenCalledTimes(1); expect(marker.remove).toHaveBeenCalledTimes(1); expect(clock).toHaveBeenCalledTimes(4); clean();
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith('cleanup-unverified', 'ge1500');
    } finally { clock.mockRestore(); }
  });
  it('returns the retained node, provenance and time; removes temporary markers', async () => {
    const node = popup();
    expect(await capture()).toMatchObject({ status: 'complete', source: 'native-registry-data-descriptors', capturedAt: expect.any(Number), target: 'host', contentUrl: URL, popups: [node] });
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(2);
    clean(); expect(document.querySelector('input')!.value).toBe('preserve'); expect(document.querySelector('select')!.value).toBe('a');
  });
  it('makes no read and no marker when already aborted', async () => {
    controller.abort(); expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] });
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled(); clean();
  });
  it('refuses a foreign document marker without overwriting it', async () => {
    document.documentElement.setAttribute(DOC_ATTR, 'foreign');
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] });
    expect(document.documentElement.getAttribute(DOC_ATTR)).toBe('foreign'); expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
    document.documentElement.removeAttribute(DOC_ATTR);
  });
  it('rejects a native controller close before confirmation without claiming success', async () => {
    const native = registry(); beforeMain = currentPhase => { if (currentPhase === 'confirm') native.one.bOpen = false; };
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] }); clean();
  });
  it('keeps partial registry uncertainty visible beside a confirmed node', async () => {
    const node = popup(); Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: node, bOpen: true }, unknown: {} } });
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [node] }); clean();
  });
  it('returns unavailable and cleans owned evidence after executor failure', async () => {
    browserMock.userScripts.execute.mockRejectedValue(Error('executor unavailable'));
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
  });
  it('does not turn an unknown registry into known empty success', async () => {
    Reflect.deleteProperty(window, 'dropdowns');
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('keeps a supported closed entry known without reading its div', async () => {
    const calls = vi.fn(); const entry = { bOpen: false };
    Object.defineProperty(entry, 'div', { get: calls });
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { entry } });
    expect(await capture()).toMatchObject({ status: 'complete', popups: [] }); expect(calls).not.toHaveBeenCalled(); clean();
  });
  it('rejects a path ABA substitution rather than accepting the node at its old slot', async () => {
    afterMain = currentPhase => {
      if (currentPhase !== 'locate') return;
      const a = popup(), b = document.getElementById('other')!;
      a.before(b);
    };
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] }); clean();
  });
  it.each(['before', 'after'])('rejects a cloned popup %s MAIN confirmation', async timing => {
    const clone = (currentPhase: string) => { if (currentPhase === 'confirm') popup().replaceWith(popup().cloneNode(true)); };
    if (timing === 'before') beforeMain = clone; else afterMain = clone;
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] }); clean();
  });
  it.each(['before', 'after'])('rejects duplicate markers %s MAIN confirmation and cleans both', async timing => {
    const duplicate = (currentPhase: string) => { if (currentPhase === 'confirm') document.body.append(popup().cloneNode(true)); };
    if (timing === 'before') beforeMain = duplicate; else afterMain = duplicate;
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] }); clean();
  });
  it('preserves foreign popup evidence and returns incomplete', async () => {
    popup().setAttribute(POPUP_ATTR, 'foreign');
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] });
    expect(popup().getAttribute(POPUP_ATTR)).toBe('foreign'); expect(document.documentElement.hasAttribute(DOC_ATTR)).toBe(false);
  });
  it('preserves a foreign replacement marker during cleanup', async () => {
    afterMain = currentPhase => { if (currentPhase === 'confirm') popup().setAttribute(POPUP_ATTR, 'foreign'); };
    expect(await capture()).toMatchObject({ status: 'incomplete', popups: [] }); expect(popup().getAttribute(POPUP_ATTR)).toBe('foreign');
  });
  it.each(['locate', 'confirm'])('cleans immediately when aborted during %s and never remarks on late reply', async at => {
    let markerCountAtAbort = -1;
    afterMain = currentPhase => { if (currentPhase === at) { controller.abort(); markerCountAtAbort = document.querySelectorAll(`[${DOC_ATTR}],[${POPUP_ATTR}]`).length; } };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
    expect(markerCountAtAbort).toBe(0);
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(at === 'locate' ? 1 : 2);
  });
  it('also observes the actual FeatureContext scope retirement', async () => {
    afterMain = currentPhase => { if (currentPhase === 'confirm') void context.scope!.dispose(); };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
  });
  it.each(['locate', 'confirm'])('rejects caller deactivation after %s', async at => {
    afterMain = currentPhase => { if (currentPhase === at) active = false; };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
  });
  it.each(['adapter', 'scope'])('rejects replacement of the captured context %s while waiting', async part => {
    const previousScope = context.scope;
    afterMain = currentPhase => {
      if (currentPhase !== 'locate') return;
      if (part === 'adapter') context.uiAdapter = resolveNetSuiteUiAdapter(document);
      else context.scope = new LifecycleScope();
    };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean(); await previousScope?.dispose();
  });
  it.each(['locate', 'confirm'])('rejects route changes after %s', async at => {
    afterMain = currentPhase => { if (currentPhase === at) (window as any).happyDOM.setURL(URL + '&route=2'); };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
  });
  it('cleans retained original and owned markers on a replaced document root', async () => {
    const original = document.documentElement;
    let replacement: Node | undefined, copiedCount = -1;
    afterMain = currentPhase => {
      if (currentPhase !== 'confirm') return;
      replacement = original.cloneNode(true); document.removeChild(original); document.appendChild(replacement);
      copiedCount = document.querySelectorAll(`[${DOC_ATTR}],[${POPUP_ATTR}]`).length;
    };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
    expect(document.documentElement).toBe(replacement); expect(replacement).not.toBe(original); expect(copiedCount).toBe(2);
    expect(original.hasAttribute(DOC_ATTR)).toBe(false); expect(original.querySelector(`[${POPUP_ATTR}]`)).toBeNull();
  });
  it('rejects mismatched echoed identity at the real response boundary', async () => {
    afterReply = (_phase, response) => { response.result.data.documentToken = 'b'.repeat(32); };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean();
  });
  it('keeps confirmed appearance evidence distinct from later JS-only controller retarget', async () => {
    const original = popup(); const native = registry();
    afterMain = currentPhase => { if (currentPhase === 'confirm') native.one.div = document.getElementById('other')! as HTMLElement; };
    expect(await capture()).toMatchObject({ status: 'complete', popups: [original] });
    expect(native.one.div).not.toBe(original); clean();
  });
  it('supports the adapter-selected inherited blank child by parent DOM access without forging a child receiver', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>'; document.body.setAttribute('data-page-theme', 'next');
    const frame = document.querySelector('iframe')!;
    frame.contentDocument!.body.className = 'uir-classic'; frame.contentDocument!.body.innerHTML = '<div id="popup"></div>';
    registry(frame.contentDocument!); context.uiAdapter = resolveNetSuiteUiAdapter(document);
    expect(context.uiAdapter.contentDocument).toBe(frame.contentDocument);
    expect(await capture()).toMatchObject({ status: 'complete', target: 'classicIframe', contentUrl: 'about:blank', popups: [popup(frame.contentDocument!)] });
    clean(); clean(frame.contentDocument!);
  });
  it('rejects an iframe replacement while the locate read is pending', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>'; document.body.setAttribute('data-page-theme', 'next');
    const frame = document.querySelector('iframe')!, child = frame.contentDocument!;
    child.body.className = 'uir-classic'; child.body.innerHTML = '<div id="popup"></div>'; registry(child);
    context.uiAdapter = resolveNetSuiteUiAdapter(document);
    afterMain = currentPhase => { if (currentPhase === 'locate') frame.replaceWith(frame.cloneNode()); };
    expect(await capture()).toMatchObject({ status: 'unavailable', popups: [] }); clean(child); clean();
  });
  it('cleans owned connected clones in a replacement iframe Document', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>'; document.body.setAttribute('data-page-theme', 'next');
    const frame = document.querySelector('iframe')!, child = frame.contentDocument!;
    child.body.className = 'uir-classic'; child.body.innerHTML = '<div id="popup"></div>'; registry(child);
    context.uiAdapter = resolveNetSuiteUiAdapter(document);
    let replacement: HTMLIFrameElement | undefined, replacementDoc: Document | undefined, copiedCount = -1, hookError = '';
    afterMain = currentPhase => {
      if (currentPhase !== 'confirm') return;
      try {
        const savedRoot = child.documentElement.cloneNode(true);
        replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; replacement.src = 'about:blank'; frame.replaceWith(replacement);
        const nextDoc = replacement.contentDocument!; replacementDoc = nextDoc;
        const copiedRoot = nextDoc.importNode(savedRoot, true);
        nextDoc.removeChild(nextDoc.documentElement); nextDoc.appendChild(copiedRoot);
        copiedCount = nextDoc.querySelectorAll(`[${DOC_ATTR}],[${POPUP_ATTR}]`).length;
      } catch (error) { hookError = String(error); throw error; }
    };
    const captured = await capture();
    expect(captured).toMatchObject({ status: 'unavailable', popups: [] });
    expect(hookError).toBe(''); expect(replacementDoc).not.toBe(child); expect(copiedCount).toBe(2);
    clean(child); clean(); clean(replacementDoc!);
  });
});
