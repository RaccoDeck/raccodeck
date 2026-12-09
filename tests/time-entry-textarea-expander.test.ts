// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import { timeEntryTextareaExpanderManifest } from '../src/modules/time-entry-textarea-expander/module.manifest';
import entry, {
  renderTimeEntryExpanderPanel,
  serializeTimeEntryTemplate,
} from '../src/modules/time-entry-textarea-expander/module.entry';

vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: vi.fn(async () => ({ preference: 'en' })),
  setUiLanguagePreference: vi.fn(async () => undefined),
  subscribeToUiLanguagePreference: vi.fn(() => () => undefined),
}));

const PAGE_URL = 'https://123456.app.netsuite.com/app/accounting/transactions/timebill.nl?id=41';
const scopes: LifecycleScope[] = [];
let clipboardDescriptor: PropertyDescriptor | undefined;
let execCommandDescriptor: PropertyDescriptor | undefined;

function setClipboard(writeText?: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: writeText ? { writeText } : undefined,
  });
}

function delayedClipboard() {
  let finish!: () => void;
  const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  setClipboard(writeText);
  return { writeText, finish: () => finish() };
}

function mountedPanel() {
  const container = document.createElement('div');
  document.body.append(container);
  const scope = new LifecycleScope();
  scopes.push(scope);
  const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
  renderTimeEntryExpanderPanel(container, { url: PAGE_URL, scope }, helpers);
  return {
    container, scope, helpers,
    hours: container.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-hours"]')!,
    memo: container.querySelector<HTMLTextAreaElement>('[data-testid="time-entry-tpl-memo"]')!,
    billable: container.querySelector<HTMLInputElement>('[data-testid="time-entry-tpl-billable"]')!,
    copy: container.querySelector<HTMLButtonElement>('[data-testid="time-entry-copy-btn"]')!,
    preview: container.querySelector<HTMLTextAreaElement>('[data-testid="time-entry-template-preview"]')!,
    status: container.querySelector<HTMLElement>('[data-testid="time-entry-status"]')!,
  };
}

function setTemplate(panel: ReturnType<typeof mountedPanel>) {
  panel.hours.value = '07.50';
  panel.memo.value = '  Project notes\n\nKeep this spacing.  \n';
  panel.billable.checked = false;
  panel.hours.dispatchEvent(new Event('input', { bubbles: true }));
  panel.memo.dispatchEvent(new Event('input', { bubbles: true }));
  panel.billable.dispatchEvent(new Event('change', { bubbles: true }));
  return 'Hours: 07.50\nBillable: false\nMemo:   Project notes\n\nKeep this spacing.  \n';
}

function guardedNativeFields() {
  const native = document.createElement('form');
  native.id = 'timebill_form';
  native.innerHTML = '<input id="hours" name="hours" value="1.25"><textarea id="memo" name="memo">Native memo</textarea><input id="isbillable" name="isbillable" type="checkbox"><input id="item" name="item" value="Native item">';
  document.body.append(native);
  const input = vi.fn(); const change = vi.fn();
  native.addEventListener('input', input);
  native.addEventListener('change', change);
  const accessors = Array.from(native.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).map((control) => {
    const property = control.id === 'isbillable' ? 'checked' : 'value';
    const prototype = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, property)!;
    const read = vi.fn(() => descriptor.get!.call(control));
    const write = vi.fn((value: unknown) => descriptor.set!.call(control, value));
    Object.defineProperty(control, property, { configurable: true, get: read, set: write });
    return { read, write };
  });
  return { input, change, accessors };
}

beforeEach(async () => {
  clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  execCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');
  window.location.href = PAGE_URL;
  document.body.replaceChildren();
  document.title = 'Time Entry';
  disposeLocaleRuntime();
  await initializeLocale();
});

afterEach(async () => {
  await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
  await entry.onDisable?.({ url: window.location.href });
  disposeLocaleRuntime();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
  else Reflect.deleteProperty(navigator, 'clipboard');
  if (execCommandDescriptor) Object.defineProperty(document, 'execCommand', execCommandDescriptor);
  else Reflect.deleteProperty(document, 'execCommand');
  vi.useRealTimers();
});

describe('time-entry-textarea-expander module', () => {
  it('declares attributed, default-off manual template copying without claiming prepopulation', () => {
    expect(timeEntryTextareaExpanderManifest.id).toBe('time-entry-textarea-expander');
    expect(timeEntryTextareaExpanderManifest.inspirations?.some((i) => i.sourceId === 'netsuite-daily-time-entry')).toBe(true);
    expect(timeEntryTextareaExpanderManifest).toMatchObject({ defaultEnabled: false, riskLevel: 'export', experimental: true });
    expect(timeEntryTextareaExpanderManifest.keywords).toContain('template');
    expect(timeEntryTextareaExpanderManifest.keywords?.join(' ')).toMatch(/manual.*copy|copy.*manual/);
    expect(timeEntryTextareaExpanderManifest.keywords).not.toContain('prepopulate');
  });

  it('serializes plain text while preserving exact hours and the complete memo', () => {
    expect(serializeTimeEntryTemplate({ hours: '07.50', isBillable: false, memo: '\n  A\r\n\r\nB  \n' }))
      .toBe('Hours: 07.50\nBillable: false\nMemo: \n  A\r\n\r\nB  \n');
    expect(serializeTimeEntryTemplate({ hours: '0', isBillable: true, memo: '=literal text\t<script>text</script>' }))
      .toBe('Hours: 0\nBillable: true\nMemo: =literal text\t<script>text</script>');
  });

  it('previews and copies manually without reading, writing, or firing events on native time fields', async () => {
    const native = guardedNativeFields();
    const { writeText, finish } = delayedClipboard();
    const panel = mountedPanel();
    expect(panel.container.querySelector('[data-nsp-time-entry-panel]')).not.toBeNull();
    expect(panel.copy.querySelector('svg[data-nsp-icon="copy"]')).not.toBeNull();
    expect(panel.container.querySelector('[data-testid="time-entry-apply-btn"]')).toBeNull();
    expect(panel.preview.readOnly).toBe(true);
    const expected = setTemplate(panel);
    expect(panel.preview.value).toBe(expected);
    panel.copy.click();
    panel.copy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expected);
    expect(panel.copy.disabled).toBe(true);
    expect(panel.status.textContent).not.toMatch(/copied/i);
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));

    finish();
    await vi.waitFor(() => expect(panel.status.textContent).toMatch(/copied/i));
    expect(panel.copy.disabled).toBe(false);
    expect(panel.preview.value).toBe(expected);
    expect(native.input).not.toHaveBeenCalled();
    expect(native.change).not.toHaveBeenCalled();
    native.accessors.forEach(({ read, write }) => {
      expect(read).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    });
  });

  it.each(['rejected', 'missing'] as const)('shows %s clipboard failure without native fallback and allows retry', async (kind) => {
    if (kind === 'missing') setClipboard();
    else setClipboard(vi.fn().mockRejectedValue(new Error('clipboard denied')));
    const native = guardedNativeFields();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const panel = mountedPanel();
    const expected = setTemplate(panel);
    panel.memo.focus();
    panel.copy.click();
    await vi.waitFor(() => expect(panel.status.textContent).toMatch(/failed|unavailable/i));
    expect(panel.copy.disabled).toBe(false);
    expect(document.activeElement).toBe(panel.memo);
    expect(execCommand).not.toHaveBeenCalled();
    expect(panel.status.textContent).not.toMatch(/copied/i);
    expect(native.input).not.toHaveBeenCalled(); expect(native.change).not.toHaveBeenCalled();

    const retry = vi.fn().mockResolvedValue(undefined);
    setClipboard(retry);
    panel.copy.click();
    await vi.waitFor(() => expect(panel.status.textContent).toMatch(/copied/i));
    expect(retry).toHaveBeenCalledOnce();
    expect(retry).toHaveBeenCalledWith(expected);
    expect(panel.copy.disabled).toBe(false);
  });

  it('resets the copied footer when editing the draft, without copying the new version automatically', async () => {
    const { writeText, finish } = delayedClipboard();
    const panel = mountedPanel();
    const copied = setTemplate(panel);
    panel.copy.click();
    finish();
    await vi.waitFor(() => expect(panel.status.textContent).toMatch(/copied/i));
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));

    panel.memo.value = '  Revised memo\nwith a second line.  ';
    panel.memo.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.preview.value).toBe('Hours: 07.50\nBillable: false\nMemo:   Revised memo\nwith a second line.  ');
    expect(panel.status.hidden).toBe(true);
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith({ text: 'Draft ready for manual copy.', tone: 'neutral' });
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledWith(copied);
    expect(panel.copy.disabled).toBe(false);
  });

  it('bounds a stuck clipboard request and ignores its completion after the failure', async () => {
    vi.useFakeTimers();
    const { writeText, finish } = delayedClipboard();
    const panel = mountedPanel();
    panel.copy.click();
    expect(panel.copy.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(5001);
    expect(panel.status.textContent).toMatch(/failed|unavailable/i);
    expect(panel.copy.disabled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(panel.status.textContent).not.toMatch(/copied/i);
    expect(writeText).toHaveBeenCalledOnce();
  });

  it.each(['scope disposal', 'detached panel', 'navigation'] as const)('ignores late clipboard completion after %s', async (end) => {
    const native = guardedNativeFields();
    const { writeText, finish } = delayedClipboard();
    const panel = mountedPanel();
    panel.copy.click();
    expect(writeText).toHaveBeenCalledOnce();
    if (end === 'scope disposal') await panel.scope.dispose();
    else if (end === 'detached panel') panel.container.remove();
    else {
      window.location.href = PAGE_URL.replace('id=41', 'id=42');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    await Promise.resolve();
    panel.helpers.setStatus.mockClear();
    finish();
    await vi.waitFor(() => expect(panel.copy.isConnected && !panel.copy.disabled).toBe(false));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(panel.status.textContent).not.toMatch(/copied/i);
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    panel.copy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(native.input).not.toHaveBeenCalled(); expect(native.change).not.toHaveBeenCalled();
  });

  it('translates the panel without replacing controls, changing user input, or moving focus', async () => {
    const native = guardedNativeFields();
    const panel = mountedPanel();
    const expected = setTemplate(panel);
    const english = panel.container.textContent;
    panel.memo.focus();
    panel.memo.setSelectionRange(2, 9);
    await setLocalePreference('fr');
    expect(panel.container.textContent).not.toBe(english);
    expect(panel.container.querySelector('[data-testid="time-entry-tpl-hours"]')).toBe(panel.hours);
    expect(panel.container.querySelector('[data-testid="time-entry-tpl-memo"]')).toBe(panel.memo);
    expect(panel.container.querySelector('[data-testid="time-entry-tpl-billable"]')).toBe(panel.billable);
    expect(panel.container.querySelector('[data-testid="time-entry-copy-btn"]')).toBe(panel.copy);
    expect(panel.hours.value).toBe('07.50');
    expect(panel.memo.value).toBe('  Project notes\n\nKeep this spacing.  \n');
    expect(panel.billable.checked).toBe(false);
    expect(panel.preview.value).toBe(expected);
    expect(document.activeElement).toBe(panel.memo);
    expect(panel.memo.selectionStart).toBe(2); expect(panel.memo.selectionEnd).toBe(9);
    await setLocalePreference('en');
    expect(panel.preview.value).toBe(expected);
    expect(document.activeElement).toBe(panel.memo);
    expect(native.input).not.toHaveBeenCalled(); expect(native.change).not.toHaveBeenCalled();
    native.accessors.forEach(({ read, write }) => {
      expect(read).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    });
  });

  it('keeps a navigation-invalidated draft disabled when translated or returned to its original URL', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    const panel = mountedPanel();
    const expected = setTemplate(panel);
    window.location.href = PAGE_URL.replace('id=41', 'id=42');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => expect(panel.copy.disabled).toBe(true));
    expect(panel.status.hidden).toBe(false);

    await setLocalePreference('fr');
    const frenchStale = 'La page a changé. Rouvrez cet outil pour copier un nouveau brouillon.';
    expect(panel.status.textContent).toBe(frenchStale);
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith({ text: frenchStale, tone: 'warning' });
    expect(panel.copy.disabled).toBe(true);
    expect(panel.hours.disabled).toBe(true);
    expect(panel.memo.disabled).toBe(true);
    expect(panel.billable.disabled).toBe(true);
    expect(panel.preview.value).toBe(expected);

    window.location.href = PAGE_URL;
    window.dispatchEvent(new PopStateEvent('popstate'));
    await setLocalePreference('en');
    expect(panel.status.textContent).toBe('The page changed. Reopen this tool to copy a new draft.');
    expect(panel.copy.disabled).toBe(true);
    expect(panel.preview.value).toBe(expected);
    panel.copy.click();
    panel.copy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('localizes and disposes the passive expander without editing values or losing external styles', async () => {
    document.body.innerHTML = '<textarea id="memo" name="memo" rows="2">Native memo</textarea>';
    const textarea = document.querySelector('textarea')!;
    const originalRows = textarea.rows;
    const input = vi.fn(); const change = vi.fn();
    textarea.addEventListener('input', input); textarea.addEventListener('change', change);
    const scope = new LifecycleScope(); scopes.push(scope);
    await entry.onEnable?.({ scope, url: PAGE_URL });
    expect(textarea.style.minHeight).toBe('120px');
    expect(textarea.nextElementSibling?.textContent).toBe('11 characters');
    await setLocalePreference('fr');
    expect(textarea.nextElementSibling?.textContent).toBe('11 caractères');
    expect(textarea.title).toBe('Redimensionnable avec RaccoDeck');
    textarea.style.minHeight = '180px';
    await scope.dispose();
    expect(textarea.style.minHeight).toBe('180px');
    expect(textarea.rows).toBe(originalRows);
    expect(textarea.value).toBe('Native memo');
    expect(textarea.nextElementSibling).toBeNull();
    expect(input).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
  });
});
