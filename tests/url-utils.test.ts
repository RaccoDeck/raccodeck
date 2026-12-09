import { describe, expect, it } from 'vitest';
import { withoutUrlHash } from '../src/core/utils/url';

describe('withoutUrlHash', () => {
  it('preserves the URL while removing only its fragment', () => {
    expect(withoutUrlHash(new URL('https://12345.app.netsuite.com/app/common/search.nl?id=7#results')))
      .toBe('https://12345.app.netsuite.com/app/common/search.nl?id=7');
  });
});
