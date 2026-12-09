// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { FeatureInitializationLifetime } from '../src/core/netsuite/feature-initialization-lifetime';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const stops: Array<() => void> = [];
const lifetimes: FeatureInitializationLifetime[] = [];
async function admittedFrame() {
  document.body.dataset.pageTheme = 'next';
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  const child = frame.contentDocument!;
  const browserFrame = new WindowBrowserContext(child.defaultView as unknown as BrowserWindow).getBrowserFrame();
  browserFrame!.url = PAGE;
  child.body.innerHTML = '<form class="uir-classic"><input id="memo" value="unsaved"></form>';
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  return frame;
}
beforeEach(() => {
  (window as any).happyDOM.setURL(PAGE);
  document.documentElement.innerHTML = '<head></head><body></body>';
});
afterEach(async () => {
  stops.splice(0).forEach(stop => stop());
  lifetimes.splice(0).forEach(owner => owner.retire());
  vi.restoreAllMocks();
});
describe('admitted containing-frame generation', () => {
  it('notifies an unchanged-identity load synchronously and never revives its old lifetime', async () => {
    const frame = await admittedFrame(); const child = frame.contentDocument!;
    const owner = new FeatureInitializationLifetime({ url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }); lifetimes.push(owner);
    const changed = vi.fn(); stops.push(watchLocationChanges(changed));
    const memo = child.getElementById('memo');
    frame.dispatchEvent(new Event('load'));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith(PAGE, { documentChanged: true, urlChanged: false });
    expect(owner.current()).toBe(false);
    expect(frame.contentDocument).toBe(child); expect(child.getElementById('memo')).toBe(memo);
    expect((memo as HTMLInputElement).value).toBe('unsaved');
  });
  it('ignores captured removed/disposed callbacks and foreign/duplicate/non-admitted loads', async () => {
    const frame = await admittedFrame(); const changed = vi.fn();
    const add = vi.spyOn(frame, 'addEventListener'); const stop = watchLocationChanges(changed); stops.push(stop);
    const callback = add.mock.calls.find(([type]) => type === 'load')![1] as EventListener;
    const duplicate = document.createElement('iframe'); duplicate.id = 'classicIframe'; document.body.append(duplicate);
    frame.dispatchEvent(new Event('load')); expect(changed).toHaveBeenCalledTimes(1); // Lost admission retires, never starts a successor.
    duplicate.remove(); frame.remove(); callback(new Event('load')); expect(changed).toHaveBeenCalledTimes(1);
    document.body.append(frame); await new Promise<void>(resolve => setTimeout(resolve, 0));
    stop(); changed.mockClear(); callback(new Event('load')); expect(changed).not.toHaveBeenCalled();
  });
  it('does not invalidate on native rows, theme styles or arbitrary iframe loads', async () => {
    const frame = await admittedFrame(); const changed = vi.fn(); stops.push(watchLocationChanges(changed));
    frame.contentDocument!.body.append(frame.contentDocument!.createElement('div'));
    const foreign = document.createElement('iframe'); document.body.append(foreign); foreign.dispatchEvent(new Event('load'));
    await new Promise<void>(resolve => setTimeout(resolve, 0)); expect(changed).not.toHaveBeenCalled();
  });
  it.each(['body', 'frame'] as const)('observes %s removal/reinsertion ABA and rejects the former frame binding', async kind => {
    const frame = await admittedFrame(); const changed = vi.fn(); const add = vi.spyOn(frame, 'addEventListener');
    stops.push(watchLocationChanges(changed));
    const old = add.mock.calls.find(([type]) => type === 'load')![1] as EventListener;
    if (kind === 'body') { const body = frame.contentDocument!.body; body.remove(); frame.contentDocument!.documentElement.append(body); }
    else { frame.remove(); document.body.append(frame); }
    await new Promise<void>(resolve => setTimeout(resolve, 0)); expect(changed).toHaveBeenCalled();
    changed.mockClear(); old(new Event('load')); expect(changed).not.toHaveBeenCalled();
  });
});
