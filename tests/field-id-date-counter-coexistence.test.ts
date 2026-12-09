// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import dateEntry, { cleanupDateTimeFormatAssistant } from '../src/modules/datetime-format-assistant/module.entry';
import fieldIdEntry from '../src/modules/field-id-overlay/module.entry';
import counterEntry, { teardownCounters } from '../src/modules/field-maxlength-counter/module.entry';

const URL = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1670';
const BADGE = '[data-nsp-field-id-badge="1"]';
const COUNTER = '[data-nsp-maxlength-counter="1"]';
const HINT = '[data-nsp-datetime-format-assistant-hint="1"]';

function waitForReconciliation(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

function dateField(): HTMLInputElement {
  return document.getElementById('trandate') as HTMLInputElement;
}

function fieldBadge(id: string): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>(BADGE))
    .find((candidate) => candidate.dataset.nspFieldId === id);
}

describe('field ID, date-format, and maxlength lifecycle coexistence', () => {
  const scopes: LifecycleScope[] = [];

  beforeEach(() => {
    document.documentElement.innerHTML = readFileSync(resolve('tests', 'fixtures', 'fieldid-classic.html'), 'utf8');
    document.body.insertAdjacentHTML('beforeend', '<div id="native-date-wrapper" class="uir-field-wrapper"><label for="trandate">Transaction Date</label><input id="trandate" name="trandate" maxlength="20" value="19/10/2026"><a id="native-calendar">Calendar</a></div>');
  });

  afterEach(async () => {
    await fieldIdEntry.onDisable?.({ url: URL });
    await dateEntry.onDisable?.({ url: URL });
    await counterEntry.onDisable?.({ url: URL });
    cleanupDateTimeFormatAssistant();
    teardownCounters(document);
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('settles after native replacement and independently disables every owner', async () => {
    const fieldScope = new LifecycleScope();
    const counterScope = new LifecycleScope();
    scopes.push(fieldScope, counterScope);
    const context = { url: URL, uiAdapter: resolveNetSuiteUiAdapter(document) };
    const fieldContext = { ...context, scope: fieldScope };
    const counterContext = { ...context, scope: counterScope };
    const subscriptions = getObserverBusDiagnostics().activeSubscriptions;
    const calendar = document.getElementById('native-calendar');
    const originalHeaders = Array.from(document.querySelectorAll('#item_splits th'));

    await fieldIdEntry.onEnable?.(fieldContext);
    await counterEntry.onEnable?.(counterContext);
    await dateEntry.onEnable?.(context);
    await waitForReconciliation(450);

    expect(fieldBadge('memo')).toBeTruthy();
    expect(document.querySelectorAll(COUNTER)).toHaveLength(1);
    expect(document.querySelectorAll(HINT)).toHaveLength(1);
    expect(dateField().value).toBe('19/10/2026');
    expect(document.getElementById('native-calendar')).toBe(calendar);
    expect(Array.from(document.querySelectorAll('#item_splits th'))).toEqual(originalHeaders);

    const settledHtml = document.body.innerHTML;
    const settledBatches = getObserverBusDiagnostics().deliveryBatches;
    await waitForReconciliation(700);
    expect(document.body.innerHTML).toBe(settledHtml);
    expect(getObserverBusDiagnostics().deliveryBatches).toBe(settledBatches);

    const formerField = dateField();
    const formerCounter = document.querySelector<HTMLElement>(COUNTER)!;
    const formerHint = document.querySelector<HTMLElement>(HINT)!;
    const replacement = formerField.cloneNode(true) as HTMLInputElement;
    formerField.replaceWith(replacement);
    await waitForReconciliation(450);

    expect(formerCounter.isConnected).toBe(false);
    expect(formerHint.isConnected).toBe(false);
    expect(formerField.hasAttribute('data-nsp-mlc-field')).toBe(false);
    expect(formerField.hasAttribute('data-nsp-datetime-format-assistant')).toBe(false);
    expect(document.querySelectorAll(COUNTER)).toHaveLength(1);
    expect(document.querySelectorAll(HINT)).toHaveLength(1);
    const retiredCounterText = formerCounter.textContent;
    formerField.value = 'retired';
    formerField.dispatchEvent(new Event('input', { bubbles: true }));
    expect(formerCounter.textContent).toBe(retiredCounterText);

    const liveHint = document.querySelector<HTMLElement>(HINT)!;
    const liveCounter = document.querySelector<HTMLElement>(COUNTER)!;
    await fieldIdEntry.onDisable?.(fieldContext);
    expect(document.querySelector(BADGE)).toBeNull();
    expect(document.querySelector(HINT)).toBe(liveHint);
    expect(document.querySelector(COUNTER)).toBe(liveCounter);

    await fieldIdEntry.onEnable?.(fieldContext);
    expect(fieldBadge('memo')).toBeTruthy();
    await dateEntry.onDisable?.(context);
    expect(document.querySelector(HINT)).toBeNull();
    expect(document.querySelector(COUNTER)).toBe(liveCounter);
    await counterEntry.onDisable?.(counterContext);
    expect(document.querySelector(COUNTER)).toBeNull();
    expect(dateField().value).toBe('19/10/2026');

    await fieldIdEntry.onDisable?.(fieldContext);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptions);
  }, 4_000);
});
