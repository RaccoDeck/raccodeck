export interface CopyTextOptions {
  /** Disable the legacy textarea fallback when native focus must remain untouched. */
  allowFallback?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Copies text through the supplied document's window, then falls back to a
 * document-owned textarea. This never silently targets the host document.
 */
export async function copyTextToClipboard(
  text: string,
  ownerDocument: Document,
  options: CopyTextOptions = {},
): Promise<void> {
  const ownerWindow = ownerDocument.defaultView;
  if (options.signal?.aborted) throw new DOMException('Clipboard copy aborted.', 'AbortError');

  const writeText = ownerWindow?.navigator.clipboard?.writeText;
  if (writeText) {
    let timeoutId: number | undefined;
    let abortListener: (() => void) | undefined;
    try {
      const pending: Promise<void>[] = [writeText.call(ownerWindow!.navigator.clipboard, text)];
      if (options.timeoutMs !== undefined && ownerWindow) {
        pending.push(new Promise<never>((_, reject) => {
          timeoutId = ownerWindow.setTimeout(() => reject(new Error('Clipboard timed out.')), options.timeoutMs);
        }));
      }
      if (options.signal) {
        pending.push(new Promise<never>((_, reject) => {
          abortListener = () => reject(new DOMException('Clipboard copy aborted.', 'AbortError'));
          options.signal?.addEventListener('abort', abortListener, { once: true });
        }));
      }
      await Promise.race(pending);
      return;
    } finally {
      if (timeoutId !== undefined) ownerWindow?.clearTimeout(timeoutId);
      if (abortListener) options.signal?.removeEventListener('abort', abortListener);
    }
  }

  if (options.allowFallback === false) throw new Error('Clipboard is unavailable.');
  const textarea = ownerDocument.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  ownerDocument.body.append(textarea);
  textarea.select();
  try {
    if (!ownerDocument.execCommand?.('copy')) throw new Error('Clipboard is unavailable.');
  } finally {
    textarea.remove();
    ownerDocument.getSelection()?.removeAllRanges();
  }
}
