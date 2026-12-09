import { describe, expect, it } from 'vitest';
import { getSafeFundingLinks, isSafeFundingUrl } from '../src/core/funding';

describe('funding links', () => {
  it('only allows HTTPS URLs', () => {
    expect(isSafeFundingUrl('https://www.buymeacoffee.com/example')).toBe(true);
    expect(isSafeFundingUrl('http://www.buymeacoffee.com/example')).toBe(false);
    expect(isSafeFundingUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeFundingUrl('not-a-url')).toBe(false);
  });

  it('normalizes labels and removes unsafe or duplicate links', () => {
    expect(
      getSafeFundingLinks([
        { label: ' Buy me a coffee ', url: ' https://www.buymeacoffee.com/example ' },
        { label: 'Duplicate', url: 'https://www.buymeacoffee.com/example' },
        { label: '', url: 'https://github.com/sponsors/example' },
        { label: 'Unsafe', url: 'javascript:alert(1)' },
      ]),
    ).toEqual([{ label: 'Buy me a coffee', url: 'https://www.buymeacoffee.com/example' }]);
  });
});
