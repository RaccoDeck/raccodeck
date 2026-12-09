import { copyTextToClipboard } from '../dom/clipboard';
import { beginExportCopy, waitForExportCopy } from './clipboard-write';
import type { LifecycleScope } from '../lifecycle-scope';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../ui-kit/redwood-primitives';
import { subscribeToLocale, t } from '../../ui/i18n';

export const GOOGLE_SHEETS_NEW_URL = 'https://sheets.new';

/** Quoted TSV for manual spreadsheet paste; untrusted cells must not be formulas. */
export function serializeCellForTsv(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[\t\r\n ]*[=+\-@]/.test(text) ? "'" + text : text;
  return /[\t\r\n"]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

export function serializeRowsToTsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [headers, ...rows].map((row) => row.map(serializeCellForTsv).join('\t')).join('\r\n');
}

export interface GoogleSheetsStreamOptions {
  headers: readonly string[];
  rows: readonly (readonly unknown[])[];
  /** Retained for source compatibility. No title or record data is sent to Google. */
  sheetTitle?: string;
  targetWindow?: Window;
  ownerDocument?: Document;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
}

export interface GoogleSheetsStreamResult {
  copiedBytes: number;
  rowCount: number;
  success: boolean;
  reason?: 'clipboard' | 'cancelled';
}

/** Compatibility name: local copying and a BLANK sheet, not an API stream.
 * Paste is manual; the browser may block the new tab. Cancelling cannot undo
 * a clipboard write already dispatched to the OS. */
export async function streamToGoogleSheets(options: GoogleSheetsStreamOptions): Promise<GoogleSheetsStreamResult> {
  const win = options.targetWindow ?? options.ownerDocument?.defaultView ?? window;
  const doc = options.ownerDocument ?? win.document;
  const current = () => !options.signal?.aborted && (!options.isCurrent || options.isCurrent());
  const failed = (reason: 'clipboard' | 'cancelled'): GoogleSheetsStreamResult =>
    ({ success: false, copiedBytes: 0, rowCount: 0, reason });
  if (!current()) return failed('cancelled');
  const tsv = serializeRowsToTsv(options.headers, options.rows);
  try {
    const pending = beginExportCopy(doc, () => copyTextToClipboard(tsv, doc, { allowFallback: false }));
    if (!pending) return failed('clipboard');
    await waitForExportCopy(pending.completion, doc, options.signal);
  } catch {
    return failed(current() ? 'clipboard' : 'cancelled');
  }
  if (!current()) return failed('cancelled');
  try { win.open(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer'); } catch { /* Manual link remains available. */ }
  return { copiedBytes: new TextEncoder().encode(tsv).byteLength, rowCount: options.rows.length, success: true };
}

export interface GoogleSheetsButtonOptions {
  scope?: LifecycleScope;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
  busy?: { isBusy(): boolean; setBusy(value: boolean): void };
}

export function appendGoogleSheetsButton(
  container: HTMLElement,
  getData: () => { headers: readonly string[]; rows: readonly (readonly unknown[])[] },
  disabled = false,
  label?: string,
  options: GoogleSheetsButtonOptions = {},
): HTMLButtonElement {
  const doc = container.ownerDocument;
  const button = createRedwoodButton(doc, {
    icon: 'external-link', label: '', disabled, className: 'nsp-google-sheets-btn', variant: 'ghost',
  });
  const status = createRedwoodStatus(doc, '', 'neutral', 'nsp-google-sheets-status', 'span');
  status.element.hidden = true;
  const retryLink = doc.createElement('a');
  retryLink.href = GOOGLE_SHEETS_NEW_URL;
  retryLink.target = '_blank';
  retryLink.rel = 'noopener noreferrer';
  retryLink.hidden = true;
  let state: 'idle' | 'busy' | 'copied' | 'error' = 'idle';
  const current = () => !options.signal?.aborted && !options.scope?.signal.aborted && button.isConnected && (!options.isCurrent || options.isCurrent());
  const update = () => {
    setRedwoodButtonLabel(button, label ?? t('googleSheetsCopyLabel', 'Copy for Google Sheets'));
    button.title = t('googleSheetsOpenTooltip', 'Copies data locally and opens a blank Google Sheet. Paste manually; no data is uploaded automatically.');
    retryLink.textContent = t('googleSheetsOpenBlank', 'Open blank sheet');
    status.setText(state === 'copied' ? t('googleSheetsPasteReady', 'Copied. Paste in Google Sheets; if no tab opened, use the link.')
      : state === 'error' ? t('googleSheetsCopyFailed', 'Copy failed. No sheet was opened. Try again.')
        : state === 'busy' ? t('copyInProgress', 'Copying…') : '');
    status.setTone(state === 'error' ? 'danger' : 'neutral');
    button.setAttribute('aria-busy', String(state === 'busy'));
    button.disabled = disabled || state === 'busy' || Boolean(options.busy?.isBusy() || options.signal?.aborted || options.scope?.signal.aborted);
    status.element.hidden = state === 'idle';
    retryLink.hidden = state !== 'copied';
  };
  const onClick = async (event: Event) => {
    event.preventDefault();
    if (!current() || disabled || state === 'busy' || options.busy?.isBusy()) return;
    options.busy?.setBusy(true);
    state = 'busy'; update();
    let success = false;
    try {
      const result = await streamToGoogleSheets({ ...getData(), ownerDocument: doc, signal: options.signal ?? options.scope?.signal, isCurrent: current });
      success = result.success;
    } catch { /* Data extraction failure is not successful copying. */ }
    options.busy?.setBusy(false);
    if (!current()) return;
    state = success ? 'copied' : 'error'; update();
  };
  button.addEventListener('click', onClick);
  // Legacy callers have no owner yet: no global subscriptions or private timers.
  if (options.scope) {
    options.scope.add(() => { button.removeEventListener('click', onClick); button.disabled = true; retryLink.hidden = true; });
    options.scope.add(subscribeToLocale(update));
    if (options.signal) options.scope.listen(options.signal, 'abort', update);
  }
  update();
  container.append(button, status.element, retryLink);
  return button;
}
