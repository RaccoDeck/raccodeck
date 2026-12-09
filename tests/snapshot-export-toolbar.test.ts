// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_SHEETS_NEW_URL } from '../src/core/export/google-sheets-stream';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { appendSnapshotExportToolbar } from '../src/core/ui-kit/snapshot-export-toolbar';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: vi.fn(async () => ({ preference: 'en' })),
  setUiLanguagePreference: vi.fn(async () => undefined),
  subscribeToUiLanguagePreference: vi.fn(() => () => undefined),
}));

const CSV = 'Item,Qty\nFixture part,2';
const TSV = 'Item\tQty\r\nFixture part\t2';
const scopes: LifecycleScope[] = [];
let clipboardDescriptor: PropertyDescriptor | undefined;

function deferredClipboard() {
  const requests: { text: string; finish: () => void }[] = [];
  const writeText = vi.fn((text: string) => new Promise<void>((resolve) => {
    requests.push({ text, finish: resolve });
  }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return { writeText, requests };
}

function mountToolbar() {
  const scope = new LifecycleScope();
  scopes.push(scope);
  const activity = new AbortController();
  scope.add(() => activity.abort());
  const isCurrent = vi.fn(() => !activity.signal.aborted);
  const toolbar = appendSnapshotExportToolbar(document.body, scope, isCurrent, [
    { key: 'snapshotCopyCsv', label: 'Copy CSV', icon: 'file-csv', text: () => CSV },
  ], () => ({ headers: ['Item', 'Qty'], rows: [['Fixture part', 2]] }), activity.signal);
  const csv = toolbar.querySelector<HTMLButtonElement>('button')!;
  const sheets = toolbar.querySelector<HTMLButtonElement>('.nsp-google-sheets-btn')!;
  return { toolbar, csv, sheets, scope, activity };
}

function buttonLabel(button: HTMLButtonElement): string | null | undefined {
  // File-format SVGs contain decorative text; inspect the shared label node.
  return button.querySelector('[data-nsp-button-label]')?.textContent;
}

describe('snapshot export toolbar ownership', () => {
  beforeEach(async () => {
    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    document.body.replaceChildren();
    disposeLocaleRuntime();
    await initializeLocale();
  });

  afterEach(async () => {
    await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
    disposeLocaleRuntime();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
    vi.useRealTimers();
  });

  it.each(['csv', 'sheets'] as const)('shares one clipboard lock when %s starts first, then allows the other format', async (first) => {
    const { writeText, requests } = deferredClipboard();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountToolbar();
    const second = first === 'csv' ? 'sheets' : 'csv';

    panel[first].click();
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);
    panel[second].click();
    // Even a dispatched event cannot bypass the shared lock on disabled UI.
    panel[second].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    panel[first].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(requests[0].text).toBe(first === 'csv' ? CSV : TSV);
    expect(open).not.toHaveBeenCalled();

    requests[0].finish();
    await vi.waitFor(() => {
      expect(panel.csv.disabled).toBe(false);
      expect(panel.sheets.disabled).toBe(false);
    });
    expect(open).toHaveBeenCalledTimes(first === 'sheets' ? 1 : 0);

    panel[second].click();
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(requests[1].text).toBe(second === 'csv' ? CSV : TSV);
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);
    requests[1].finish();
    await vi.waitFor(() => {
      expect(panel.csv.disabled).toBe(false);
      expect(panel.sheets.disabled).toBe(false);
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer');
  });

  it.each(['csv', 'sheets'] as const)('cancels pending %s activity without waiting for the clipboard timeout or disposing the panel', async (format) => {
    vi.useFakeTimers();
    const { writeText, requests } = deferredClipboard();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountToolbar();

    panel[format].click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    panel.activity.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(panel.scope.signal.aborted).toBe(false);
    expect(panel.toolbar.isConnected).toBe(true);
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(open).not.toHaveBeenCalled();
    expect(panel.toolbar.textContent).not.toContain('Copied');

    // The OS write may still finish; it must not announce success or open a tab.
    requests[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    panel.csv.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    panel.sheets.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(panel.toolbar.textContent).not.toContain('Copied');
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['idle', 'copied'] as const)('keeps an invalidated %s toolbar disabled across real EN/FR locale changes', async (state) => {
    const { writeText, requests } = deferredClipboard();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountToolbar();
    expect(buttonLabel(panel.csv)).toBe('Copy CSV');
    expect(buttonLabel(panel.sheets)).toBe('Copy for Google Sheets');
    if (state === 'copied') {
      panel.sheets.click();
      requests[0].finish();
      await vi.waitFor(() => expect(panel.sheets.disabled).toBe(false));
    }

    panel.activity.abort();
    expect(panel.scope.signal.aborted).toBe(false);
    await setLocalePreference('fr');
    expect(buttonLabel(panel.csv)).toBe('Copier en CSV');
    expect(buttonLabel(panel.sheets)).toBe('Copier pour Google Sheets');
    expect(panel.toolbar.querySelector('button')).toBe(panel.csv);
    expect(panel.toolbar.querySelector('.nsp-google-sheets-btn')).toBe(panel.sheets);
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);

    await setLocalePreference('en');
    expect(buttonLabel(panel.csv)).toBe('Copy CSV');
    expect(buttonLabel(panel.sheets)).toBe('Copy for Google Sheets');
    expect(panel.csv.disabled).toBe(true);
    expect(panel.sheets.disabled).toBe(true);
    panel.csv.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    panel.sheets.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledTimes(state === 'copied' ? 1 : 0);
  });
});
