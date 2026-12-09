// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import fieldIdOverlayEntry from '../src/modules/field-id-overlay/module.entry';
import scriptNoteRangeStickyControlEntry, {
  ensureScriptNoteRangeStickyControl,
} from '../src/modules/script-note-range-sticky-control/module.entry';

const RECORD_URL =
  'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const SCRIPT_RECORD_URL =
  'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777';

describe('managed floating feature controls', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    fieldIdOverlayEntry.onDisable?.({ url: RECORD_URL });
    scriptNoteRangeStickyControlEntry.onDisable?.({ url: SCRIPT_RECORD_URL });
    resetObserverBus();
    vi.useRealTimers();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('owns the Field ID toast in the bottom-center lane and removes it on disable', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <label class="uir-label" for="entity">Entity</label>
      <input id="entity" value="Acme">
    `;
    fieldIdOverlayEntry.onEnable?.({
      settings: { visibility: 'shift_click_only' },
      url: RECORD_URL,
    });

    document.querySelector<HTMLElement>('label')!.dispatchEvent(
      new MouseEvent('click', { shiftKey: true, bubbles: true, cancelable: true }),
    );
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();

    const toastHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="field-id-overlay"][data-nsp-overlay-slot="copy-toast"]',
    )!;
    expect(toastHost.dataset.nspOverlayLayer).toBe('panel');
    expect(toastHost.dataset.nspOverlayLane).toBe('bottom-center');
    expect(toastHost.shadowRoot?.querySelector('[role="status"]')?.textContent).toBe('Copied: entity');

    fieldIdOverlayEntry.onDisable?.({ url: RECORD_URL });
    expect(document.querySelector('[data-nsp-overlay-owner="field-id-overlay"]')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();

    vi.runAllTimers();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('owns the Script Note proxy in the bottom-end lane and remounts after native DOM replacement', () => {
    document.body.innerHTML = `
      <div id="scriptnote_scriptnoterange_fs">
        <select id="ScriptNote_RANGE"><option value="TODAY">Today</option></select>
      </div>
    `;

    expect(ensureScriptNoteRangeStickyControl(document, SCRIPT_RECORD_URL)).toBe(true);
    const firstHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="script-note-range-sticky-control"][data-nsp-overlay-slot="control"]',
    )!;
    expect(firstHost.dataset.nspOverlayLayer).toBe('panel');
    expect(firstHost.dataset.nspOverlayLane).toBe('bottom-end');
    expect(firstHost.querySelector('#nsp-script-note-range-sticky-control')).not.toBeNull();

    document.body.innerHTML = `
      <div id="scriptnote_scriptnoterange_fs">
        <select id="ScriptNote_RANGE"><option value="ALL">All</option></select>
      </div>
    `;
    expect(ensureScriptNoteRangeStickyControl(document, SCRIPT_RECORD_URL)).toBe(true);

    const secondHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="script-note-range-sticky-control"][data-nsp-overlay-slot="control"]',
    )!;
    expect(secondHost).not.toBe(firstHost);
    expect(document.querySelectorAll('#nsp-script-note-range-sticky-control')).toHaveLength(1);
    expect(secondHost.querySelector('select')?.value).toBe('ALL');

    scriptNoteRangeStickyControlEntry.onDisable?.({ url: SCRIPT_RECORD_URL });
    expect(document.querySelector('[data-nsp-overlay-owner="script-note-range-sticky-control"]')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('releases the Script Note control when its wrapper disappears or SPA navigation leaves the page', () => {
    document.body.innerHTML = '<div id=scriptnote_scriptnoterange_fs><select><option value=TODAY>Today</option></select></div>';

    scriptNoteRangeStickyControlEntry.onEnable?.({ url: SCRIPT_RECORD_URL });
    expect(document.querySelector('[data-nsp-overlay-owner=script-note-range-sticky-control]')).not.toBeNull();

    document.getElementById('scriptnote_scriptnoterange_fs')?.remove();
    expect(ensureScriptNoteRangeStickyControl(document, SCRIPT_RECORD_URL)).toBe(false);
    expect(document.querySelector('[data-nsp-overlay-owner=script-note-range-sticky-control]')).toBeNull();

    document.body.innerHTML = '<div id=scriptnote_scriptnoterange_fs><select><option value=ALL>All</option></select></div>';
    scriptNoteRangeStickyControlEntry.onPageLoad?.({ url: SCRIPT_RECORD_URL });
    expect(document.querySelector('[data-nsp-overlay-owner=script-note-range-sticky-control]')).not.toBeNull();

    scriptNoteRangeStickyControlEntry.onPageLoad?.({ url: RECORD_URL });

    expect(document.getElementById('nsp-script-note-range-sticky-control')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner=script-note-range-sticky-control]')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal=1]')).toBeNull();
  });
});
