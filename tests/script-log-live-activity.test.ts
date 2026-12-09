// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as controls from '../src/core/netsuite/script-log-controls';
import live from '../src/modules/script-log-live-mode/module.entry';

const url = 'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9001';
const fixture = readFileSync('tests/fixtures/script-log-controls.html', 'utf8');
type Activity = { read(): 'active' | 'stopped' | 'unknown' };
// The existing controls service loads normally before this new contract exists.
// This RED exercises the real producer, not a missing-module/import failure.
const capture = (doc: Document): Activity | undefined => (controls as unknown as {
  captureScriptLogLiveActivity?: (document: Document) => Activity | undefined;
}).captureScriptLogLiveActivity?.(doc);

beforeEach(() => {
  vi.useFakeTimers();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  document.body.innerHTML = fixture;
});
afterEach(async () => { await live.onDisable(); document.body.replaceChildren(); vi.useRealTimers(); });

describe('passive activity from the actual Script Log Live Mode owner', () => {
  it('observes known stopped state only after the real producer has mounted', async () => {
    expect(capture(document)).toBeUndefined();
    await live.onEnable({ url });
    expect(document.querySelector('#nsp-script-log-live-mode')).not.toBeNull();
    expect(capture(document)?.read()).toBe('stopped');
  });
  it('reads actual producer state rather than inferring stopped from checkbox markup', async () => {
    await live.onEnable({ url });
    const activity = capture(document)!;
    const toggle = document.querySelector<HTMLInputElement>('#nsp-script-log-live-mode input[type="checkbox"]')!;
    toggle.checked = true; toggle.dispatchEvent(new Event('change'));
    expect(activity.read()).toBe('active');
    toggle.checked = false; // No change event: the actual producer still runs.
    expect(activity.read()).toBe('active');
    toggle.dispatchEvent(new Event('change'));
    expect(activity.read()).toBe('stopped');
  });
  it('revokes on owner disposal and stops the actual refresh timer', async () => {
    const click = vi.spyOn(document.getElementById('refreshscriptnote')!, 'click');
    await live.onEnable({ url });
    const activity = capture(document)!;
    const toggle = document.querySelector<HTMLInputElement>('#nsp-script-log-live-mode input[type="checkbox"]')!;
    toggle.checked = true; toggle.dispatchEvent(new Event('change'));
    await live.onDisable();
    expect(activity.read()).toBe('unknown');
    expect(capture(document)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(click).not.toHaveBeenCalled();
  });
  it('does not retarget a captured owner to a replacement live lease', async () => {
    await live.onEnable({ url });
    const activity = capture(document)!;
    const replacement = controls.acquireScriptLogControls(document, 'live')!;
    try {
      expect(activity.read()).toBe('unknown');
      expect(capture(document)).toBeUndefined();
      replacement.setLiveActivityReader(() => false);
      expect(capture(document)?.read()).toBe('stopped');
      expect(activity.read()).toBe('unknown');
    } finally { replacement.dispose(); }
  });
  it('refuses a different record route and a replaced native form', async () => {
    await live.onEnable({ url });
    const activity = capture(document)!;
    history.replaceState(null, '', '/app/common/scripting/script.nl?id=9002');
    expect(activity.read()).toBe('unknown');
    history.replaceState(null, '', url);
    const form = document.getElementById('scriptnote_main_form')!;
    form.replaceWith(form.cloneNode(true));
    expect(activity.read()).toBe('unknown');
    expect(capture(document)).toBeUndefined();
  });
  it('does not accept activity from another owner or from a throwing reader', () => {
    const status = controls.acquireScriptLogControls(document, 'status')!;
    const owner = controls.acquireScriptLogControls(document, 'live')!;
    try {
      status.setLiveActivityReader(() => false);
      expect(capture(document)).toBeUndefined();
      owner.setLiveActivityReader(() => { throw new Error('Unavailable'); });
      expect(capture(document)?.read()).toBe('unknown');
    } finally { status.dispose(); owner.dispose(); }
  });
});
