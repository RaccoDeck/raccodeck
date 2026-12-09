/** Copy text without assuming that the modern Clipboard API is available. */
export async function writeClipboardText(text: string, root: Document = document): Promise<void> {
  const clipboard = root.defaultView?.navigator.clipboard;
  if (clipboard?.writeText) {
    await clipboard.writeText(text);
    return;
  }

  const textarea = root.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  (root.body ?? root.documentElement).append(textarea);
  textarea.select();
  const copied = root.execCommand?.('copy') ?? false;
  textarea.remove();
  if (!copied) throw new Error('Clipboard is not available on this page.');
}
