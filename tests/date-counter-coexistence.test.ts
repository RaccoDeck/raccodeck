// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import counterEntry, { attachCounterToField, scanAndAttachCounters, teardownCounters, updateFieldCounter } from '../src/modules/field-maxlength-counter/module.entry';
import dateEntry, { attachDateTimeFormatAssistant, calculateCompositeHintMaxWidth, calculateRenderedScale, cleanupDateTimeFormatAssistant } from '../src/modules/datetime-format-assistant/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const url = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1670';
const counterSelector = '[data-nsp-maxlength-counter="1"]';
const hintSelector = '[data-nsp-datetime-format-assistant-hint="1"]';
let field: HTMLInputElement;

describe('date hints and maxlength counters share native fields', () => {
  beforeEach(() => {
    document.body.innerHTML = '<label for="ScriptNote_DATEfrom">From Date</label><span id="from_fs" class="uir-field" data-fieldtype="date"><input id="ScriptNote_DATEfrom" name="ScriptNote_DATEfrom" maxlength="20" value="19/10/2026"><a id="calendar">Calendar</a></span><div id="relocated"></div>';
    field = document.getElementById('ScriptNote_DATEfrom') as HTMLInputElement;
  });
  afterEach(() => {
    cleanupDateTimeFormatAssistant();
    teardownCounters(document);
    document.body.innerHTML = '';
  });

  it.each(['counter-first', 'date-first'])('settles to one decoration per owner without changing native value or focus (%s)', (order) => {
    const calendar = document.getElementById('calendar');
    field.focus();
    for (let i = 0; i < 12; i++) {
      if (order === 'date-first') attachDateTimeFormatAssistant(document, url);
      scanAndAttachCounters(document);
      attachDateTimeFormatAssistant(document, url);
    }
    expect(document.querySelectorAll(counterSelector)).toHaveLength(1);
    expect(document.querySelectorAll(hintSelector)).toHaveLength(1);
    expect(field.value).toBe('19/10/2026');
    expect(document.activeElement).toBe(field);
    expect(document.getElementById('calendar')).toBe(calendar);
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    try {
      for (let i = 0; i < 12; i++) {
        scanAndAttachCounters(document);
        attachDateTimeFormatAssistant(document, url);
      }
      expect(observer.takeRecords()).toHaveLength(0);
    } finally { observer.disconnect(); }
  });

  it('does not move a date hint past a newly inserted peer decoration', () => {
    attachDateTimeFormatAssistant(document, url);
    const hint = document.querySelector(hintSelector);
    const peer = document.createElement('span');
    peer.textContent = 'Peer';
    field.after(peer);
    attachDateTimeFormatAssistant(document, url);
    expect(field.nextElementSibling).toBe(peer);
    expect(peer.nextElementSibling).toBe(hint);
  });

  it('does not rewrite unchanged counter text, title or styles', () => {
    const counter = attachCounterToField(field)!;
    const observer = new MutationObserver(() => {});
    observer.observe(counter, { subtree: true, childList: true, attributes: true, characterData: true });
    try {
      updateFieldCounter(field, counter, 20);
      updateFieldCounter(field, counter, 20);
      expect(observer.takeRecords()).toHaveLength(0);
    } finally { observer.disconnect(); }
  });

  it('budgets the date hint to the remaining native date/time/picker row width', () => {
    expect(calculateCompositeHintMaxWidth(700, 182.5, 0, [170, 140], 6, 1.25)).toBe(160);
    expect(calculateCompositeHintMaxWidth(700, 660, 0, [], 6, 1.25)).toBeLessThan(32);
    expect(calculateCompositeHintMaxWidth(700, 100, 0, [100], 6, 1.25)).toBe(192);
    expect(calculateCompositeHintMaxWidth(0, 100, 0, [], 6, 1)).toBeUndefined();
  });

  it('uses a fractional cell CSS width rather than rounded annotation width for zoom scale', () => {
    expect(calculateRenderedScale(875.3125, 700.25)).toBe(1.25);
    expect(calculateCompositeHintMaxWidth(875.3125, 225.3125, 0, [212.5, 230], 6, 1.25)).toBe(160);
    expect(calculateRenderedScale(875.3125, 0)).toBeUndefined();
  });

  it('uses the intrinsic label as a stable capacity floor instead of a widened wrapper', () => {
    expect(calculateCompositeHintMaxWidth(875, 200, 260, [500], 6, 1.25)).toBe(134);
    expect(calculateCompositeHintMaxWidth(700, 100, 650, [100], 6, 1.25)).toBe(0);
  });

  it('keeps an unknown date-format hint inline and bounded beside a sibling time field', () => {
    document.body.innerHTML = `
      <td>
        <div class="uir-field-wrapper uir-inline-tag" style="display:inline-block;vertical-align:bottom">
          <label for="Entity_DATECREATEDfrom">Date Created</label><span class="uir-field"><span class="effectStatic uir-field-input" style="white-space:nowrap"><input id="Entity_DATECREATEDfrom" name="Entity_DATECREATEDfrom" maxlength="20"><span id="calendar" class="field_widget_pos uir-field-widget"></span></span></span>
        </div>
        <div class="uir-field-wrapper uir-inline-tag" style="display:inline-block;vertical-align:bottom">
          <span class="uir-field"><span class="effectStatic uir-field-input" style="white-space:nowrap"><input id="Entity_DATECREATEDfromtime" name="Entity_DATECREATEDfromtime" maxlength="10"></span></span>
        </div>
      </td>`;
    const date = document.getElementById('Entity_DATECREATEDfrom') as HTMLInputElement;
    const time = document.getElementById('Entity_DATECREATEDfromtime') as HTMLInputElement;
    const calendar = document.getElementById('calendar');
    date.focus();

    attachDateTimeFormatAssistant(document, url);
    scanAndAttachCounters(document);

    const hint = document.querySelector<HTMLElement>(hintSelector)!;
    expect(hint.textContent).toContain('Format could not be determined');
    expect(hint.title).toBe(hint.textContent);
    expect(hint.style.display).toBe('inline-block');
    expect(hint.style.verticalAlign).toBe('middle');
    expect(hint.style.maxWidth).toBe('12rem');
    expect(hint.style.overflow).toBe('hidden');
    expect(hint.style.textOverflow).toBe('ellipsis');
    expect(hint.style.whiteSpace).toBe('nowrap');
    expect(document.querySelectorAll(counterSelector)).toHaveLength(2);
    expect(date.value).toBe('');
    expect(time.value).toBe('');
    expect(document.activeElement).toBe(date);
    expect(document.getElementById('calendar')).toBe(calendar);
  });

  it('rebinds current input listeners after a previous activation signal aborts', () => {
    const first = new AbortController();
    const counter = attachCounterToField(field, first.signal);
    first.abort();
    const second = new AbortController();
    try {
      expect(attachCounterToField(field, second.signal)).toBe(counter);
      field.value = '01/02';
      field.dispatchEvent(new Event('input'));
      expect(counter?.textContent).toBe('5 / 20');
    } finally { second.abort(); }
  });

  it('recalculates the active date hint on its owner window resize and releases that listener on disable', async () => {
    field.value = '05/06';
    const context = { url, uiAdapter: resolveNetSuiteUiAdapter(document) };
    await dateEntry.onEnable?.(context);
    expect(document.querySelector(hintSelector)?.textContent).toContain('Format could not be determined');

    field.value = '19/10/2026';
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(document.querySelector(hintSelector)?.textContent).toContain('2026-10-19');

    await dateEntry.onDisable?.(context);
    field.value = '05/06';
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(document.querySelector(hintSelector)).toBeNull();
  });

  it('queues a connected-layout reconciliation after Date Assistant activation', async () => {
    field.value = '05/06';
    const context = { url, uiAdapter: resolveNetSuiteUiAdapter(document) };
    await dateEntry.onEnable?.(context);

    field.value = '19/10/2026';
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(document.querySelector(hintSelector)?.textContent).toContain('2026-10-19');
  });

  it('moves only the owned decoration when the native field moves to a different parent', () => {
    const counter = attachCounterToField(field);
    attachDateTimeFormatAssistant(document, url);
    const hint = document.querySelector(hintSelector);
    document.getElementById('relocated')!.append(field);
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, url);
    expect(document.querySelectorAll(counterSelector)).toHaveLength(1);
    expect(document.querySelector(counterSelector)).toBe(counter);
    expect(counter?.parentElement).toBe(field.parentElement);
    expect(hint?.parentElement).toBe(field.parentElement);
    expect(document.getElementById('calendar')?.parentElement?.id).toBe('from_fs');
  });

  it('retires the former counter and listeners when a native input is replaced', () => {
    const old = field;
    const oldCounter = attachCounterToField(old)!;
    attachDateTimeFormatAssistant(document, url);
    const replacement = old.cloneNode(true) as HTMLInputElement;
    old.replaceWith(replacement);
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, url);
    expect(document.querySelectorAll(counterSelector)).toHaveLength(1);
    expect(oldCounter.isConnected).toBe(false);
    old.value = 'old';
    old.dispatchEvent(new Event('input'));
    expect(oldCounter.textContent).toBe('10 / 20');
    replacement.value = 'new';
    replacement.dispatchEvent(new Event('input'));
    expect(document.querySelector(counterSelector)?.textContent).toBe('3 / 20');
    expect(document.querySelectorAll(hintSelector)).toHaveLength(1);
  });

  it('disabling either decoration owner preserves the peer and native field', () => {
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, url);
    const hint = document.querySelector(hintSelector);
    teardownCounters(document);
    expect(document.querySelector(hintSelector)).toBe(hint);
    expect(field.value).toBe('19/10/2026');
    scanAndAttachCounters(document);
    const counter = document.querySelector(counterSelector);
    cleanupDateTimeFormatAssistant();
    expect(document.querySelector(counterSelector)).toBe(counter);
    expect(field.value).toBe('19/10/2026');
  });

  it('recovers previous duplicate own residue on activation without removing date hints', async () => {
    attachDateTimeFormatAssistant(document, url);
    const hint = document.querySelector(hintSelector);
    for (let i = 0; i < 4; i++) {
      const oldCounter = document.createElement('span');
      oldCounter.setAttribute('data-nsp-maxlength-counter', '1');
      field.parentElement!.append(oldCounter);
    }
    field.setAttribute('data-nsp-mlc-field', '1');
    const context = { url, uiAdapter: resolveNetSuiteUiAdapter(document) };
    try {
      await counterEntry.onEnable?.(context);
      expect(document.querySelectorAll(counterSelector)).toHaveLength(1);
      expect(document.querySelector(hintSelector)).toBe(hint);
      expect(field.value).toBe('19/10/2026');
    } finally { await counterEntry.onDisable?.(context); }
  });

  it('settles real lifecycle observers and independently disables/re-enables each owner', async () => {
    const context = { url, uiAdapter: resolveNetSuiteUiAdapter(document) };
    const subscriptions = getObserverBusDiagnostics().activeSubscriptions;
    try {
      await counterEntry.onEnable?.(context);
      await dateEntry.onEnable?.(context);
      await new Promise(resolve => setTimeout(resolve, 450));
      const html = document.getElementById('from_fs')!.outerHTML;
      const batches = getObserverBusDiagnostics().deliveryBatches;
      await new Promise(resolve => setTimeout(resolve, 700));
      expect(document.getElementById('from_fs')!.outerHTML).toBe(html);
      expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
      expect(document.querySelectorAll(counterSelector)).toHaveLength(1);
      expect(document.querySelectorAll(hintSelector)).toHaveLength(1);
      const hint = document.querySelector(hintSelector);
      await counterEntry.onDisable?.(context);
      expect(document.querySelector(hintSelector)).toBe(hint);
      await counterEntry.onEnable?.(context);
      field.value = '01/02';
      field.dispatchEvent(new Event('input'));
      expect(document.querySelector(counterSelector)?.textContent).toBe('5 / 20');
      const counter = document.querySelector(counterSelector);
      await dateEntry.onDisable?.(context);
      expect(document.querySelector(counterSelector)).toBe(counter);
      expect(field.value).toBe('01/02');
    } finally {
      await counterEntry.onDisable?.(context);
      await dateEntry.onDisable?.(context);
    }
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptions);
  });
});
