import { describe, expect, it } from 'vitest';
import { getSavedSearchPreviewUrl } from '../src/modules/saved-search-split-view/lifecycle-entry';

describe('Saved Search preview URL boundary', () => {
  const current = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';

  it('targets the same-origin Saved Search results route when an id is available', () => {
    expect(getSavedSearchPreviewUrl(current, current)).toBe(
      'https://123.app.netsuite.com/app/common/search/searchresults.nl?searchid=42',
    );
    expect(
      getSavedSearchPreviewUrl(
        'https://123.app.netsuite.com/app/common/search/search.nl?id=42&run=F',
        current,
      ),
    ).toContain('searchid=42');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/app/common/search/search.nl?id=42',
    'https://456.app.netsuite.com/app/common/search/search.nl?id=42',
    'https://123.app.netsuite.com/app/common/search/savedsearchresults.nl?id=42',
    'not a url',
  ])('rejects an unsafe preview target: %s', (candidate) => {
    expect(getSavedSearchPreviewUrl(candidate, current)).toBeUndefined();
  });
});
