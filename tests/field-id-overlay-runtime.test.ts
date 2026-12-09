// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { collectNetSuiteFieldIdentityAnchors } from '../src/core/netsuite/field-identity-anchors';
import entry, { renderFieldIdOverlayPanel } from '../src/modules/field-id-overlay/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({
  browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } },
}));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const RECORD_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const HOST_SELECTOR = '[data-nsp-field-id-badge="1"]';
const scopes = new Set<LifecycleScope>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const execCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');

function createScope(): LifecycleScope {
  const scope = new LifecycleScope();
  scopes.add(scope);
  return scope;
}

function loadFixture(mode: 'classic' | 'redwood' | 'next-shell', target = document): void {
  target.documentElement.innerHTML = readFileSync(resolve('tests', 'fixtures', `fieldid-${mode}.html`), 'utf8');
}

function hosts(target = document): HTMLElement[] {
  return Array.from(target.querySelectorAll<HTMLElement>(HOST_SELECTOR));
}

function badge(id: string, target = document): HTMLButtonElement {
  const host = hosts(target).find((candidate) => candidate.dataset.nspFieldId === id);
  expect(host, `Missing owned ShadowRoot host for field ${id}`).toBeTruthy();
  const button = host!.shadowRoot?.querySelector<HTMLButtonElement>('button');
  expect(button, `Missing copy control for field ${id}`).toBeTruthy();
  return button!;
}

function findDeep<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T | null {
  const own = root.querySelector<T>(selector);
  if (own) return own;
  for (const child of root.querySelectorAll<HTMLElement>('*')) {
    if (!child.shadowRoot) continue;
    const match = findDeep<T>(child.shadowRoot, selector);
    if (match) return match;
  }
  return null;
}

function toastStatus(): HTMLElement | null {
  const toast = document.querySelector<HTMLElement>(
    '[data-nsp-overlay-owner="field-id-overlay"][data-nsp-overlay-slot="copy-toast"]',
  );
  if (!toast) return null;
  return toast.shadowRoot?.querySelector<HTMLElement>('[role="status"]') ?? findDeep(toast, '[role="status"]');
}

function visiblePanelRows(container: HTMLElement): HTMLTableRowElement[] {
  return Array.from(findDeep(container, 'tbody')?.querySelectorAll('tr') ?? []).filter((row) => !row.hidden);
}

function deferred() {
  let resolvePromise!: () => void;
  let rejectPromise!: (reason: Error) => void;
  const promise = new Promise<void>((resolve, reject) => { resolvePromise = resolve; rejectPromise = reject; });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

async function settle(): Promise<void> {
  for (let count = 0; count < 8; count += 1) await Promise.resolve();
}

describe('field ID overlay normalized runtime', () => {
  it('revalidates a native cell ID and own value before debounce and rejects a stale panel locate', async () => {
    document.documentElement.innerHTML = readFileSync(resolve('tests/fixtures/semantic-field-identity.html'), 'utf8');
    vi.useFakeTimers();
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    const cell = document.querySelector<HTMLElement>('td[data-field-id="grossamt"]')!;
    const host = cell.querySelector<HTMLElement>(HOST_SELECTOR)!;
    expect(host, 'Every explicit native cell has its own badge').toBeTruthy();
    const idButton = host.shadowRoot!.querySelector<HTMLButtonElement>('button')!;
    const valueButton = host.shadowRoot!.querySelector<HTMLButtonElement>('.nsp-field-id-val-btn')!;
    const panel = document.createElement('section'); document.body.append(panel);
    renderFieldIdOverlayPanel(panel, 'grossamt', { scope: createScope(), uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL });
    const go = visiblePanelRows(panel).filter((row) => row.textContent?.includes('Gross Amount'))[1].querySelector<HTMLButtonElement>('button')!;
    const scroll = vi.spyOn(cell, 'scrollIntoView').mockImplementation(() => undefined);
    go.click();
    expect(scroll).toHaveBeenCalledOnce();
    scroll.mockClear();
    cell.setAttribute('data-field-id', 'custcol_renamed');
    go.click();
    expect(scroll).not.toHaveBeenCalled();
    idButton.click(); await settle();
    expect(writeText).toHaveBeenLastCalledWith('custcol_renamed');
    valueButton.click(); await settle();
    expect(writeText).toHaveBeenLastCalledWith('GROSS_A');
    expect(writeText.mock.calls.flat()).not.toContain('BODY_ONLY');
    expect(writeText.mock.calls.flat()).not.toContain('grossamt');
  });
  beforeEach(async () => {
    entry.onDisable?.({ url: RECORD_URL });
    resetObserverBus();
    disposeLocaleRuntime();
    document.documentElement.lang = 'en';
    loadFixture('classic');
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await initializeLocale();
  });

  afterEach(async () => {
    entry.onDisable?.({ url: RECORD_URL });
    for (const scope of scopes) await scope.dispose();
    scopes.clear();
    resetObserverBus();
    disposeLocaleRuntime();
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
    if (execCommandDescriptor) Object.defineProperty(document, 'execCommand', execCommandDescriptor);
    else Reflect.deleteProperty(document, 'execCommand');
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it.each(['classic', 'redwood'] as const)('places isolated SVG copy controls after unchanged native labels in %s', async (mode) => {
    loadFixture(mode);
    const adapter = resolveNetSuiteUiAdapter(document);
    const fields = adapter.collectFields();
    expect(fields).toHaveLength(3);
    const nativeLabels = fields.map((field) => ({ element: field.labelElement, html: field.labelElement.innerHTML }));
    const memo = document.querySelector<HTMLInputElement>('#memo')!;
    memo.value = 'User draft must remain';
    const scope = createScope();
    const context = { scope, settings: { visibility: 'show_all' }, uiAdapter: adapter, url: RECORD_URL };

    await entry.onEnable?.(context);
    await entry.onPageLoad?.(context);

    expect(hosts()).toHaveLength(mode === 'classic' ? 5 : 3);
    if (mode === 'classic') {
      const headers = [...document.querySelectorAll<HTMLElement>('#item_splits th')];
      expect(collectNetSuiteFieldIdentityAnchors(adapter).items.filter(({ labelElement }) => headers.includes(labelElement))
        .map(({ id, value }) => [id, value])).toEqual([['custpage_MixedCase', ''], ['custpage_rate', '']]);
      expect(headers.map((header) => header.querySelector<HTMLElement>(HOST_SELECTOR)?.dataset.nspFieldId))
        .toEqual(['custpage_MixedCase', 'custpage_rate']);
    }
    for (const { element, html } of nativeLabels) {
      expect(element.innerHTML).toBe(html);
      expect(element.querySelector(HOST_SELECTOR)).toBeNull();
      const slot = element.nextElementSibling as HTMLElement;
      const host = (slot?.matches(HOST_SELECTOR) ? slot : slot?.querySelector<HTMLElement>(HOST_SELECTOR))!;
      expect(host.matches(HOST_SELECTOR)).toBe(true);
      expect(host.dataset.nspInjected).toBe('field-id-overlay');
      expect(host.dataset.nspShadowSurface).toBe('field-id-overlay');
      const button = host.shadowRoot!.querySelector<HTMLButtonElement>('button')!;
      expect(button.type).toBe('button');
      expect(button.getAttribute('aria-label')).toBe(`Copy field ID ${host.dataset.nspFieldId}`);
      expect(button.textContent).toBe(host.dataset.nspFieldId);
      expect(button.querySelector('svg')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }
    expect(document.querySelector('#memo')).toBe(memo);
    expect(memo.value).toBe('User draft must remain');
    expect(writeText).not.toHaveBeenCalled();
    await scope.dispose();
    expect(hosts()).toHaveLength(0);
    for (const { element, html } of nativeLabels) expect(element.innerHTML).toBe(html);
  });

  it.each(['td', 'th'] as const)('keeps badges inside native %s anchors without creating anonymous table columns', async (tag) => {
    const table = document.querySelector<HTMLTableElement>('#item_splits')!;
    table.innerHTML = `<tbody><tr><${tag} data-field-name="item"><a href="#native-item">Item</a></${tag}><${tag} data-field-name="quantity">Quantity</${tag}></tr></tbody>`;
    const row = table.rows[0];
    const cells = [...row.cells];
    const original = table.innerHTML;
    const link = table.querySelector('a')!;
    const click = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener('click', click);
    const context = { scope: createScope(), url: RECORD_URL, uiAdapter: resolveNetSuiteUiAdapter(document) };

    await entry.onEnable?.(context);
    await entry.onPageLoad?.(context);
    await settle();

    expect([...row.children]).toEqual(cells);
    expect(cells[0].querySelector(HOST_SELECTOR)).toBeTruthy();
    expect(cells[1].querySelector(HOST_SELECTOR)).toBeTruthy();
    expect(cells[0].querySelector('a')).toBe(link);
    link.click();
    expect(click).toHaveBeenCalledOnce();
    expect(writeText).not.toHaveBeenCalled();
    await context.scope.dispose();
    expect(table.innerHTML).toBe(original);
  });

  it('preserves ordinary label/help clicks and never submits the native form from a copy control', async () => {
    const help = document.querySelector<HTMLElement>('#native-priority-help')!;
    const label = document.querySelector<HTMLElement>('#custbody_priority_fs_lbl')!;
    const helpClick = vi.fn((event: Event) => event.preventDefault());
    const labelCapture = vi.fn();
    const submit = vi.fn((event: Event) => event.preventDefault());
    help.addEventListener('click', helpClick);
    label.addEventListener('click', labelCapture, true);
    document.querySelector('form')!.addEventListener('submit', submit);
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });

    help.click();
    expect(helpClick).toHaveBeenCalledOnce();
    expect(labelCapture).toHaveBeenCalledOnce();
    expect(writeText).not.toHaveBeenCalled();
    labelCapture.mockClear();
    badge('custbody_priority').click();
    await settle();

    expect(writeText).toHaveBeenCalledExactlyOnceWith('custbody_priority');
    expect(labelCapture).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('#custbody_priority')?.value).toBe('High');
  });

  it.each([
    { visibility: 'show_all', count: 5, copies: 1 },
    { visibility: 'shift_click_only', count: 0, copies: 1 },
    { visibility: 'hide', count: 0, copies: 0 },
  ])('honors $visibility for decoration and explicit modifier gestures', async ({ visibility, count, copies }) => {
    await entry.onEnable?.({ scope: createScope(), settings: { visibility }, url: RECORD_URL });
    expect(hosts()).toHaveLength(count);
    const label = document.querySelector('label[for="memo"]')!;
    label.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(writeText).toHaveBeenCalledTimes(copies);
    if (copies) expect(writeText).toHaveBeenCalledWith('memo');
    else expect(toastStatus()).toBeNull();
  });

  it('waits for clipboard completion before reporting success and copies only the exact identifier', async () => {
    const pending = deferred();
    writeText.mockReturnValueOnce(pending.promise);
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });

    badge('memo').click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('memo');
    expect(toastStatus()?.textContent ?? '').not.toContain('Copied');
    pending.resolve();
    await settle();

    expect(toastStatus()?.textContent).toBe('Copied: memo');
    expect(toastStatus()?.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector<HTMLInputElement>('#memo')?.value).toBe('Unsaved native draft');
  });

  it('localizes existing badge controls and success feedback without changing native language or identifiers', async () => {
    document.documentElement.lang = 'de';
    const nativeTitle = document.title;
    const memo = document.querySelector<HTMLInputElement>('#memo')!;
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
    const originalHost = hosts().find((host) => host.dataset.nspFieldId === 'memo')!;
    expect(badge('memo').getAttribute('aria-label')).toBe('Copy field ID memo');

    await setLocalePreference('fr');
    await settle();

    expect(hosts().find((host) => host.dataset.nspFieldId === 'memo')).toBe(originalHost);
    expect(badge('memo').getAttribute('aria-label')).toBe('Copier l’identifiant du champ memo');
    expect(badge('memo').textContent).toBe('memo');
    badge('memo').click();
    await settle();
    expect(toastStatus()?.textContent).toBe('Copié : memo');
    expect(document.documentElement.lang).toBe('de');
    expect(document.title).toBe(nativeTitle);
    expect(document.querySelector('#memo')).toBe(memo);
    expect(memo.value).toBe('Unsaved native draft');
  });

  it.each(['rejected', 'unavailable'] as const)('reports a truthful localized clipboard failure when %s', async (failure) => {
    await setLocalePreference('fr');
    if (failure === 'rejected') writeText.mockRejectedValueOnce(new Error('private clipboard failure detail'));
    else Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const execCommand = vi.fn();
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const memo = document.querySelector<HTMLInputElement>('#memo')!;
    memo.focus();
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });

    badge('memo').click();
    await settle();

    expect(toastStatus()?.textContent).toBe('Impossible de copier l’identifiant du champ.');
    expect(toastStatus()?.textContent).not.toContain('private clipboard failure detail');
    expect(execCommand).not.toHaveBeenCalled();
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(memo);
    expect(memo.value).toBe('Unsaved native draft');
    Reflect.deleteProperty(document, 'execCommand');
  });

  it.each(['disable', 'scope-abort'] as const)('ignores an asynchronous copy result and stale controls after %s', async (cleanup) => {
    const pending = deferred();
    writeText.mockReturnValueOnce(pending.promise);
    const scope = createScope();
    await entry.onEnable?.({ scope, url: RECORD_URL });
    const control = badge('memo');
    control.click();
    expect(writeText).toHaveBeenCalledTimes(1);

    if (cleanup === 'disable') await entry.onDisable?.({ url: RECORD_URL });
    else await scope.dispose();
    pending.resolve();
    await settle();
    control.click();
    await settle();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(toastStatus()).toBeNull();
    expect(hosts()).toHaveLength(0);
    expect(document.querySelector('[data-nsp-overlay-owner="field-id-overlay"]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('preserves explicit column identifiers and the custpage prefix for recognized native headers', async () => {
    await entry.onEnable?.({ scope: createScope(), settings: { visibility: 'shift_click_only' }, url: RECORD_URL });
    document.querySelector('[data-ns-column-id="custpage_MixedCase"]')!.dispatchEvent(
      new MouseEvent('click', { shiftKey: true, bubbles: true, cancelable: true }),
    );
    await settle();
    document.getElementById('custpage_rate_header')!.dispatchEvent(
      new MouseEvent('click', { shiftKey: true, bubbles: true, cancelable: true }),
    );
    await settle();

    expect(writeText.mock.calls.map(([value]) => value)).toEqual(['custpage_MixedCase', 'custpage_rate']);
  });

  it.each(['data-ns-column-id', 'data-column-id', 'data-field-name', 'data-nsps-id'] as const)(
    'refreshes the exact badge and panel row after an attribute-only %s identity change',
    async (attribute) => {
      vi.useFakeTimers();
      const table = document.getElementById('item_splits')!;
      const row = document.createElement('tr');
      const cell = document.createElement(attribute === 'data-field-name' ? 'td' : 'th');
      const nativeId = (id: string) => attribute === 'data-nsps-id' ? `columnheader_${id}` : id;
      cell.setAttribute(attribute, nativeId('custpage_Before'));
      cell.textContent = 'Native column label';
      row.append(cell);
      table.replaceChildren(row);
      const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
      const reportState = vi.fn();
      const adapter = resolveNetSuiteUiAdapter(document);
      await entry.onEnable?.({ scope: createScope(), reportState, uiAdapter: adapter, url: RECORD_URL });
      const panel = document.createElement('section'); document.body.append(panel);
      renderFieldIdOverlayPanel(panel, '', { scope: createScope(), uiAdapter: adapter, url: RECORD_URL });
      await vi.advanceTimersByTimeAsync(250);
      const host = cell.querySelector<HTMLElement>(HOST_SELECTOR)!;
      const control = badge('custpage_Before');
      const panelRow = visiblePanelRows(panel).find((item) => item.querySelector('code')?.textContent === 'custpage_Before')!;
      expect(host).toBeTruthy();
      expect(panelRow).toBeTruthy();
      const subscriptions = getObserverBusDiagnostics().activeSubscriptions;
      const observers = () => new Set(observe.mock.calls.flatMap(([target], index) =>
        target === document.documentElement ? [observe.mock.contexts[index]] : []));
      const originalObservers = observers();
      expect(originalObservers.size).toBe(1);

      cell.setAttribute(attribute, nativeId('custpage_After'));
      await vi.advanceTimersByTimeAsync(250);

      expect(host.dataset.nspFieldId).toBe('custpage_After');
      expect(control.textContent).toBe('custpage_After');
      expect(cell.querySelector(HOST_SELECTOR)).toBe(host);
      expect(panelRow.querySelector('code')?.textContent).toBe('custpage_After');
      expect(visiblePanelRows(panel).some((item) => item.querySelector('code')?.textContent === 'custpage_Before')).toBe(false);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptions);
      expect(observers()).toEqual(originalObservers);
      control.click(); await settle();
      expect(writeText).toHaveBeenLastCalledWith('custpage_After');
      await vi.advanceTimersByTimeAsync(250);
      const refreshes = reportState.mock.calls.length;
      const batches = getObserverBusDiagnostics().deliveryBatches;
      cell.style.color = 'red';
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reportState).toHaveBeenCalledTimes(refreshes);
      expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
      expect(observers()).toEqual(originalObservers);
    },
  );

  it.each(['tooltip-only', 'conflicting-column'] as const)(
    'uses the badge identity for every native header modifier gesture with %s attributes',
    async (kind) => {
      const table = document.getElementById('item_splits')!;
      table.innerHTML = '<thead><tr><th data-ns-tooltip-field="custpage_Tooltip"><a href="#native-help">Native header</a></th></tr></thead>';
      const header = table.querySelector('th')!;
      if (kind === 'conflicting-column') header.setAttribute('data-ns-column-id', 'custpage_Column');
      await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
      await settle();
      badge('custpage_Tooltip').click(); await settle();
      expect(writeText).toHaveBeenLastCalledWith('custpage_Tooltip');
      writeText.mockClear();
      const link = header.querySelector('a')!;
      for (const modifiers of [{ shiftKey: true }, { altKey: true }, { shiftKey: true, altKey: true }]) {
        const gesture = new MouseEvent('click', { ...modifiers, bubbles: true, cancelable: true });
        link.dispatchEvent(gesture); await settle();
        expect(gesture.defaultPrevented).toBe(true);
      }
      expect(writeText.mock.calls.map(([value]) => value)).toEqual([
        'custpage_Tooltip', "record.getValue({ fieldId: 'custpage_Tooltip' });", '',
      ]);
    },
  );

  it.each([
    { targetId: 'nested-parent-input', id: 'z_parent', value: 'OUTER_VALUE' },
    { targetId: 'nested-header-link', id: 'a_child', value: '' },
    { targetId: 'nested-data-link', id: 'b_child', value: 'INNER_VALUE' },
  ])('uses the nearest collected anchor for nested $id badge and modifier copies', async ({ targetId, id, value }) => {
    document.getElementById('item_splits')!.innerHTML = `<tbody><tr><td data-field-id="z_parent">
      <input id="nested-parent-input" value="OUTER_VALUE"><table><tbody>
        <tr><th data-field-id="a_child"><a id="nested-header-link" href="#native-header">Inner header</a></th></tr>
        <tr><td data-field-id="b_child"><a id="nested-data-link" href="#native-data">INNER_VALUE</a>
          <button type="button" data-nsp-injected="nested-test">Owned UI</button></td></tr>
      </tbody></table></td></tr></tbody>`;
    const headerLink = document.getElementById('nested-header-link')!;
    const dataLink = document.getElementById('nested-data-link')!;
    const nativeClick = vi.fn((event: Event) => event.preventDefault());
    headerLink.addEventListener('click', nativeClick);
    dataLink.addEventListener('click', nativeClick);
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
    await settle();
    const control = badge(id);
    const host = hosts().find((item) => item.dataset.nspFieldId === id)!;
    control.click(); await settle();
    host.shadowRoot!.querySelector<HTMLButtonElement>('.nsp-field-id-val-btn')!.click(); await settle();
    expect(writeText.mock.calls.map(([text]) => text)).toEqual([id, value]);
    const target = document.getElementById(targetId)!;
    for (const modifiers of [{ shiftKey: true }, { altKey: true }, { shiftKey: true, altKey: true }]) {
      const gesture = new MouseEvent('click', { ...modifiers, bubbles: true, cancelable: true });
      target.dispatchEvent(gesture); await settle();
      expect(gesture.defaultPrevented).toBe(true);
    }
    expect(writeText.mock.calls.map(([text]) => text)).toEqual([
      id, value, id, `record.getValue({ fieldId: '${id}' });`, value,
    ]);
    const copies = writeText.mock.calls.length;
    const ownedGesture = new MouseEvent('click', { shiftKey: true, bubbles: true, cancelable: true });
    document.querySelector('[data-nsp-injected="nested-test"]')!.dispatchEvent(ownedGesture); await settle();
    expect(ownedGesture.defaultPrevented).toBe(false);
    expect(writeText).toHaveBeenCalledTimes(copies);
    expect(nativeClick).not.toHaveBeenCalled();
    headerLink.click(); dataLink.click();
    expect(nativeClick).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledTimes(copies);
    expect(document.getElementById('nested-header-link')).toBe(headerLink);
    expect(document.getElementById('nested-data-link')).toBe(dataLink);
    expect(headerLink.getAttribute('href')).toBe('#native-header');
    expect(dataLink.getAttribute('href')).toBe('#native-data');
    expect(document.querySelector<HTMLInputElement>('#nested-parent-input')?.value).toBe('OUTER_VALUE');
  });

  it('does not treat another feature’s labeled form controls as NetSuite fields', async () => {
    document.body.insertAdjacentHTML('beforeend', `
      <aside data-nsp-injected="another-feature"><label for="nsp-search">RaccoDeck search</label><input id="nsp-search" value="Not a NetSuite field"></aside>`);
    await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
    expect(hosts()).toHaveLength(5);
    expect(document.querySelector('aside')?.querySelector(HOST_SELECTOR)).toBeNull();
  });

  it('does not change another consumer’s field value reading when the native value is a plain sibling', async () => {
    document.getElementById('native-record-form')!.insertAdjacentHTML('beforeend', `
      <div><span data-field-id="custbody_plain_sibling">Plain sibling field</span><span>Native sibling value</span></div>`);
    const adapter = resolveNetSuiteUiAdapter(document);
    const readValues = () => adapter.collectFields().map(({ id, label, value }) => ({ id, label, value }));
    const before = readValues();
    expect(before).toContainEqual({ id: 'custbody_plain_sibling', label: 'Plain sibling field', value: 'Native sibling value' });

    await entry.onEnable?.({ scope: createScope(), uiAdapter: adapter, url: RECORD_URL });

    expect(readValues()).toEqual(before);
    expect(hosts()).toHaveLength(6);
  });

  it('reattaches an independently removed badge once without creating an observer loop', async () => {
    vi.useFakeTimers();
    const reportState = vi.fn();
    await entry.onEnable?.({ scope: createScope(), reportState, url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    const label = document.querySelector<HTMLLabelElement>('label[for="memo"]')!;
    const slot = label.nextElementSibling!;
    const host = (slot.matches(HOST_SELECTOR) ? slot : slot.querySelector<HTMLElement>(HOST_SELECTOR))!;
    const nativeMarkup = label.innerHTML;

    slot.remove();
    await vi.advanceTimersByTimeAsync(250);

    expect(label.parentElement?.querySelector(HOST_SELECTOR)).toBeTruthy();
    expect(hosts()).toHaveLength(5);
    expect(label.innerHTML).toBe(nativeMarkup);
    const settledRefreshes = reportState.mock.calls.length;
    const settledBatches = getObserverBusDiagnostics().deliveryBatches;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reportState).toHaveBeenCalledTimes(settledRefreshes);
    expect(getObserverBusDiagnostics().deliveryBatches).toBe(settledBatches);
  });

  it('keeps dense-field observation constant and ignores style-only native churn', async () => {
    vi.useFakeTimers();
    const form = document.getElementById('native-record-form')!;
    form.insertAdjacentHTML('beforeend', Array.from({ length: 120 }, (_, index) =>
      `<div><label for="custbody_dense_${index}">Dense ${index}</label><input id="custbody_dense_${index}" value="Untouched ${index}"></div>`,
    ).join(''));
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const queryAll = vi.spyOn(document, 'querySelectorAll');
    const query = vi.spyOn(document, 'querySelector');
    const scope = createScope();
    await entry.onEnable?.({ scope, url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    expect(hosts()).toHaveLength(125);
    const documentObservers = new Set(observe.mock.calls.flatMap(([target], index) =>
      target === document.documentElement ? [observe.mock.contexts[index]] : []));
    expect(documentObservers.size).toBeLessThanOrEqual(1);
    queryAll.mockClear();
    query.mockClear();
    for (let index = 0; index < 120; index += 1) {
      document.getElementById(`custbody_dense_${index}`)!.style.color = 'red';
    }
    await vi.advanceTimersByTimeAsync(250);
    expect(queryAll).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(document.getElementById('custbody_dense_119')?.getAttribute('value')).toBe('Untouched 119');
    await scope.dispose();
    expect(hosts()).toHaveLength(0);
  });

  it('does not repeat document-wide anchor scans for every badge on native class changes', async () => {
    vi.useFakeTimers();
    document.getElementById('native-record-form')!.insertAdjacentHTML('beforeend',
      Array.from({ length: 120 }, (_, index) => `<label for="custbody_batch_${index}">Batch ${index}</label><input id="custbody_batch_${index}">`).join(''));
    const scope = createScope();
    await entry.onEnable?.({ scope, url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    expect(hosts()).toHaveLength(125);
    const queryAll = vi.spyOn(document, 'querySelectorAll');
    const query = vi.spyOn(document, 'querySelector');
    document.getElementById('native-record-form')!.classList.add('native-selected-row');
    await vi.advanceTimersByTimeAsync(250);
    // One module refresh may discover native fields, but must not rediscover
    // the whole document independently for each already-known label.
    expect(queryAll.mock.calls.length + query.mock.calls.length).toBeLessThan(120);
    expect(hosts()).toHaveLength(125);
    await scope.dispose();
  });

  it.each(['id', 'data-field-id', 'data-fieldid'] as const)(
    'updates the existing badge and copies the current identifier after a native %s change',
    async (attribute) => {
      vi.useFakeTimers();
      const label = document.getElementById('custbody_priority_fs_lbl')!;
      const value = document.querySelector<HTMLInputElement>('#custbody_priority')!;
      if (attribute !== 'id') label.setAttribute(attribute, 'custbody_priority');
      await entry.onEnable?.({ scope: createScope(), url: RECORD_URL });
      await vi.advanceTimersByTimeAsync(250);
      const slot = label.nextElementSibling as HTMLElement;
      const host = (slot?.matches(HOST_SELECTOR) ? slot : slot?.querySelector<HTMLElement>(HOST_SELECTOR))!;
      const control = badge('custbody_priority');

      label.setAttribute(attribute, attribute === 'id' ? 'custbody_renamed_fs_lbl' : 'custbody_renamed');
      value.id = 'custbody_renamed';
      // A click during the observer debounce must already read the current native ID.
      control.click();
      await settle();
      expect(writeText).toHaveBeenCalledExactlyOnceWith('custbody_renamed');
      await vi.advanceTimersByTimeAsync(250);

      expect(label.parentElement?.querySelector(HOST_SELECTOR)).toBeTruthy();
      expect(host.dataset.nspFieldId).toBe('custbody_renamed');
      expect(badge('custbody_renamed')).toBe(control);
      expect(control.textContent).toBe('custbody_renamed');
      expect(control.getAttribute('aria-label')).toBe('Copy field ID custbody_renamed');
      expect(hosts()).toHaveLength(5);
      expect(value.value).toBe('High');
    },
  );

  it('tracks delayed fields and an iframe replacement, removing decorations from the previous document', async () => {
    vi.useFakeTimers();
    loadFixture('next-shell');
    const firstFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const firstDocument = firstFrame.contentDocument!;
    loadFixture('classic', firstDocument);
    const scope = createScope();
    const context = { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: NEXT_URL };
    await entry.onEnable?.(context);
    await vi.advanceTimersByTimeAsync(250);
    expect(hosts()).toHaveLength(0);
    expect(hosts(firstDocument)).toHaveLength(5);
    firstDocument.getElementById('native-record-form')!.insertAdjacentHTML('beforeend', `
      <label for="custbody_delayed">Delayed field</label><input id="custbody_delayed" value="Newly loaded">`);
    await vi.advanceTimersByTimeAsync(250);
    expect(hosts(firstDocument)).toHaveLength(6);
    const firstHosts = hosts(firstDocument);
    const activeSubscriptions = getObserverBusDiagnostics().activeSubscriptions;

    const replacement = document.createElement('iframe');
    replacement.id = 'classicIframe';
    firstFrame.replaceWith(replacement);
    const replacementDocument = replacement.contentDocument!;
    replacementDocument.body.innerHTML = '<label for="custbody_replacement">Replacement field</label><input id="custbody_replacement" value="Preserved replacement">';
    replacement.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(250);

    expect(hosts(replacementDocument)).toHaveLength(1);
    expect(badge('custbody_replacement', replacementDocument).textContent).toBe('custbody_replacement');
    expect(firstHosts.every((host) => host.parentNode === null)).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(activeSubscriptions);
    await scope.dispose();
    expect(hosts(replacementDocument)).toHaveLength(0);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(replacementDocument.querySelector<HTMLInputElement>('#custbody_replacement')?.value).toBe('Preserved replacement');
  });

  it('keeps the panel search node, query and focus while filtering and changing the application language', async () => {
    const container = document.createElement('section');
    document.body.append(container);
    const scope = createScope();
    renderFieldIdOverlayPanel(container, '', { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL });
    const panel = findDeep(container, '[data-testid="field-id-overlay-panel"]')!;
    const search = findDeep<HTMLInputElement>(container, '[data-testid="field-id-overlay-search"]')!;
    expect(panel).toBeTruthy();
    expect(search).toBeTruthy();
    expect(hosts()).toHaveLength(0);
    search.focus();
    search.value = 'priority';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    search.setSelectionRange(1, 4);
    expect(findDeep(container, '[data-testid="field-id-overlay-search"]')).toBe(search);
    expect(visiblePanelRows(container)).toHaveLength(1);
    expect(visiblePanelRows(container)[0].textContent).toContain('custbody_priority');
    expect(visiblePanelRows(container)[0].textContent).not.toContain('entity');
    const englishName = search.getAttribute('aria-label');

    await setLocalePreference('fr');
    await settle();

    expect(findDeep(container, '[data-testid="field-id-overlay-panel"]')).toBe(panel);
    expect(findDeep(container, '[data-testid="field-id-overlay-search"]')).toBe(search);
    expect(search.value).toBe('priority');
    expect(search.selectionStart).toBe(1);
    expect(search.selectionEnd).toBe(4);
    expect((search.getRootNode() as ShadowRoot).activeElement).toBe(search);
    expect(search.getAttribute('aria-label')).not.toBe(englishName);
    expect(search.getAttribute('aria-label')).toBeTruthy();
    expect(findDeep(container, 'tbody')?.textContent).toContain('Priority');
    expect(document.documentElement.lang).toBe('en');
    await scope.dispose();
  });

  it('cleans the panel and suppresses its pending clipboard response when the module is disabled', async () => {
    const container = document.createElement('section');
    document.body.append(container);
    const scope = createScope();
    renderFieldIdOverlayPanel(container, 'memo', { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL });
    const row = visiblePanelRows(container)[0];
    const copy = Array.from(row.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Copy')!;
    expect(copy).toBeTruthy();
    const pending = deferred();
    writeText.mockReturnValueOnce(pending.promise);
    copy.click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('memo');

    await entry.onDisable?.({ url: RECORD_URL });
    pending.resolve();
    await setLocalePreference('fr');
    await settle();

    expect(findDeep(container, '[data-testid="field-id-overlay-panel"]')).toBeNull();
    expect(toastStatus()).toBeNull();
    copy.click();
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('clears pending panel feedback on iframe replacement even when collection availability is unchanged', async () => {
    vi.useFakeTimers();
    loadFixture('next-shell');
    const firstFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    loadFixture('classic', firstFrame.contentDocument!);
    const adapter = resolveNetSuiteUiAdapter(document);
    const initialAvailability = adapter.collectFieldsResult().status;
    expect(['available', 'partial']).toContain(initialAvailability);
    const container = document.createElement('section');
    document.body.append(container);
    renderFieldIdOverlayPanel(container, '', { scope: createScope(), uiAdapter: adapter, url: NEXT_URL });
    const status = findDeep(container, '[data-testid="field-id-overlay-status"]')!;
    const memoRow = visiblePanelRows(container).find((row) => row.querySelector('code')?.textContent === 'memo')!;
    const copy = memoRow.querySelector<HTMLButtonElement>('button[aria-label="Copy field ID memo"]')!;
    const pending = deferred();
    writeText.mockReturnValueOnce(pending.promise);
    copy.click();
    expect(status.textContent).toBe('Copying…');
    expect(status.getAttribute('aria-busy')).toBe('true');

    const replacement = document.createElement('iframe');
    replacement.id = 'classicIframe';
    firstFrame.replaceWith(replacement);
    replacement.contentDocument!.body.innerHTML = '<label for="custbody_replacement">Replacement field</label><input id="custbody_replacement" value="Unchanged">';
    replacement.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(250);

    expect(adapter.collectFieldsResult().status).toBe(initialAvailability);
    expect(visiblePanelRows(container)).toHaveLength(1);
    expect(visiblePanelRows(container)[0].querySelector('code')?.textContent).toBe('custbody_replacement');
    expect(status.getAttribute('aria-busy')).toBe('false');
    expect(status.textContent).not.toContain('Copying');
    expect(status.textContent).not.toContain('memo');
    const currentStatus = status.textContent;
    pending.resolve();
    await settle();
    expect(status.textContent).toBe(currentStatus);
    expect(status.getAttribute('aria-busy')).toBe('false');
  });

  it('locates a field with an owned temporary overlay without changing its native outline', async () => {
    vi.useFakeTimers();
    const label = document.getElementById('custbody_priority_fs_lbl')!;
    label.style.outline = '3px dotted purple';
    const originalStyle = label.getAttribute('style');
    vi.spyOn(label, 'getBoundingClientRect').mockReturnValue(new DOMRect(12, 15, 150, 20));
    vi.spyOn(label, 'scrollIntoView').mockImplementation(() => undefined);
    const container = document.createElement('section');
    document.body.append(container);
    const scope = createScope();
    renderFieldIdOverlayPanel(container, 'custbody_priority', { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL });
    const row = visiblePanelRows(container)[0];
    const go = Array.from(row.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Go')!;
    expect(go).toBeTruthy();

    go.click();

    expect(label.getAttribute('style')).toBe(originalStyle);
    expect(label.scrollIntoView).toHaveBeenCalled();
    expect(document.querySelector('[data-nsp-overlay-owner="field-id-overlay"]')).toBeTruthy();
    await scope.dispose();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(document.querySelector('[data-nsp-overlay-owner="field-id-overlay"]')).toBeNull();
    expect(label.getAttribute('style')).toBe(originalStyle);
  });

  it('does not present an unrecognized Next field structure as a successfully running overlay', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><oj-form-layout></oj-form-layout></body>';
    const reportState = vi.fn();
    await entry.onEnable?.({ scope: createScope(), reportState, uiAdapter: resolveNetSuiteUiAdapter(document), url: NEXT_URL });

    expect(reportState).toHaveBeenCalledWith('blocked', 'ui-unavailable');
    expect(hosts()).toHaveLength(0);
  });

  it('blocks column modifier copying after Next changes from readable fields to an unknown structure', async () => {
    vi.useFakeTimers();
    loadFixture('next-shell');
    const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    loadFixture('classic', frame.contentDocument!);
    const adapter = resolveNetSuiteUiAdapter(document);
    const reportState = vi.fn();
    await entry.onEnable?.({ scope: createScope(), reportState, uiAdapter: adapter, url: NEXT_URL });
    await vi.advanceTimersByTimeAsync(250);
    expect(hosts(frame.contentDocument!)).toHaveLength(5);

    document.body.innerHTML = '<oj-form-layout></oj-form-layout><table><thead><tr><th data-ns-column-id="custpage_unqualified">Unqualified header</th></tr></thead></table>';
    await vi.advanceTimersByTimeAsync(250);
    expect(adapter.collectFieldsResult().status).not.toBe('available');
    expect(adapter.collectFieldsResult().status).not.toBe('partial');
    expect(reportState).toHaveBeenLastCalledWith('blocked', 'ui-unavailable');
    const gesture = new MouseEvent('click', { altKey: true, bubbles: true, cancelable: true });
    document.querySelector('th')!.dispatchEvent(gesture);
    await settle();

    expect(writeText).not.toHaveBeenCalled();
    expect(gesture.defaultPrevented).toBe(false);
    expect(toastStatus()).toBeNull();
    expect(hosts()).toHaveLength(0);
  });
});
