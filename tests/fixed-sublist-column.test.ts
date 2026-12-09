// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import entry from '../src/modules/fixed-sublist-column/module.entry';

describe('fixed-sublist-column', () => {
  afterEach(async () => {
    await entry.onDisable?.();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('marks the native sublist container and restores its inline max height', async () => {
    document.body.innerHTML = '<div class="uir-machine-table-container" style="max-height:42px"><table><tbody><tr><td>Item</td></tr></tbody></table><div>Scroller</div></div>';
    await entry.onPageLoad?.({ url: location.href });
    const container = document.querySelector<HTMLElement>('.uir-machine-table-container')!;
    expect(container.hasAttribute('data-nsp-fixed-sublist-column')).toBe(true);
    expect(container.style.maxHeight).not.toBe('42px');
    expect(document.querySelector('[data-nsp-native-bridge="fixed-sublist-column"]')).not.toBeNull();

    await entry.onDisable?.();
    expect(container.hasAttribute('data-nsp-fixed-sublist-column')).toBe(false);
    expect(container.style.maxHeight).toBe('42px');
    expect(document.querySelector('[data-nsp-native-bridge="fixed-sublist-column"]')).toBeNull();
  });
});
