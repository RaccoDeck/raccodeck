// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard } from '../src/core/dom/clipboard';

describe('copyTextToClipboard', () => {
  it('can refuse the textarea fallback without moving native focus or selection', async () => {
    const target = document.implementation.createHTMLDocument('Target');
    const execCommand = vi.fn(() => true);
    const append = vi.spyOn(target.body, 'append');
    Object.defineProperty(target, 'execCommand', { configurable: true, value: execCommand });

    await expect(copyTextToClipboard('value', target, { allowFallback: false }))
      .rejects.toThrow('Clipboard is unavailable.');

    expect(append).not.toHaveBeenCalled();
    expect(execCommand).not.toHaveBeenCalled();
    append.mockRestore();
  });

  it('uses a textarea owned by the supplied document when async clipboard is unavailable', async () => {
    const target = document.implementation.createHTMLDocument('Target');
    const execCommand = vi.fn(() => true);
    Object.defineProperty(target, 'execCommand', { configurable: true, value: execCommand });

    await copyTextToClipboard('copied value', target);

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(target.body.querySelector('textarea')).toBeNull();
    expect(document.body.querySelector('textarea')).toBeNull();
  });

  it('honours an already aborted operation', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(copyTextToClipboard('value', document, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
