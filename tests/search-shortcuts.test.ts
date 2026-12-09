// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { registerDocumentSearchShortcut } from '../src/core/dom/search-shortcuts';

it('grants a shared search key to only one eligible owner and restores the previous owner on cleanup', () => {
  const first = vi.fn(), second = vi.fn();
  let allowed = true;
  const removeFirst = registerDocumentSearchShortcut(document, { canFocus: () => true, focus: first });
  const removeSecond = registerDocumentSearchShortcut(document, { commandK: true, canFocus: () => allowed, focus: second });
  const key = (value: string, ctrlKey = false) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: value, ctrlKey, bubbles: true, cancelable: true }));
  key('/'); expect(second).toHaveBeenCalledTimes(1); expect(first).not.toHaveBeenCalled();
  allowed = false;
  key('/'); expect(first).toHaveBeenCalledTimes(1); expect(second).toHaveBeenCalledTimes(1);
  key('k', true); expect(first).toHaveBeenCalledTimes(1);
  removeSecond(); removeSecond();
  key('/'); expect(first).toHaveBeenCalledTimes(2);
  removeFirst();
  expect(key('/')).toBe(true); expect(first).toHaveBeenCalledTimes(2);
});
