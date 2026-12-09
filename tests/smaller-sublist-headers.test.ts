// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import entry from '../src/modules/smaller-sublist-headers/module.entry';

describe('smaller-sublist-headers', () => {
  afterEach(async () => {
    await entry.onDisable?.();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('marks sublist headers and restores them on disable', async () => {
    document.body.innerHTML = '<table><tbody><tr class="uir-machine-headerrow" style="display:table-row"><th>Item</th></tr></tbody></table>';
    await entry.onPageLoad?.({ url: location.href });
    const header = document.querySelector<HTMLElement>('tr')!;
    expect(header.hasAttribute('data-nsp-smaller-sublist-headers')).toBe(true);
    expect(document.querySelector('[data-nsp-native-bridge="smaller-sublist-headers"]')).not.toBeNull();

    await entry.onDisable?.();
    expect(header.hasAttribute('data-nsp-smaller-sublist-headers')).toBe(false);
    expect(header.getAttribute('style')).toBe('display:table-row');
    expect(document.querySelector('[data-nsp-native-bridge="smaller-sublist-headers"]')).toBeNull();
  });
});
