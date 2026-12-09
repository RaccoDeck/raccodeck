// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { collectBoundedVisiblePageText } from '../src/core/netsuite/visible-page-text';

describe('bounded visible page text', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('keeps visible text while excluding scripts, hidden content, and PowerToys-owned UI', () => {
    document.body.innerHTML = `
      <script>throw new Error('Unexpected error')</script>
      <p hidden>Page not found</p>
      <p aria-hidden="true">Permission violation</p>
      <div style="display: none">Your session has timed out</div>
      <div data-nsp-overlay-portal><p>You do not have permission</p></div>
      <main>Visible NetSuite content</main>`;

    expect(collectBoundedVisiblePageText(document)).toBe('Visible NetSuite content');
  });

  it('preserves visible error text across nested elements', () => {
    document.body.innerHTML = '<main>Your session has <strong>timed out</strong>.</main>';

    expect(collectBoundedVisiblePageText(document)).toBe('Your session has timed out .');
  });

  it('excludes injected and shadow surfaces without consuming the native text budget', () => {
    document.body.innerHTML = '<div data-nsp-injected><p>Unexpected error</p><p>Noise</p></div>'
      + '<div data-nsp-shadow-surface><p>Permission violation</p></div><main>Native content</main>';

    expect(collectBoundedVisiblePageText(document, { nodeLimit: 1 })).toBe('Native content');
  });

  it('excludes an owned traversal root and roots inside an owned surface', () => {
    document.body.innerHTML = '<div data-nsp-injected><main>Unexpected error</main></div>';

    expect(collectBoundedVisiblePageText(document.querySelector('div')!)).toBe('');
    expect(collectBoundedVisiblePageText(document.querySelector('main')!)).toBe('');
  });

  it('honours bare-element CSS visibility without requiring an id or class', () => {
    document.body.innerHTML = '<style>aside { display:none; }</style><aside>Unexpected error</aside><main>Visible content</main>';
    expect(collectBoundedVisiblePageText(document)).toBe('Visible content');
  });

  it('can omit caller-selected data regions without spending the text budget on them', () => {
    document.body.innerHTML = '<table><tr><td>Unexpected error</td></tr></table><main>Native notice</main>';
    expect(collectBoundedVisiblePageText(document, { excludeSelector: 'table', nodeLimit: 1 })).toBe('Native notice');
    expect(collectBoundedVisiblePageText(document.querySelector('table')!, { excludeSelector: 'table' })).toBe('');
  });

  it('bounds collected text by node and character limits', () => {
    document.body.innerHTML = '<p>Alpha</p><p>Bravo</p><p>Charlie</p>';

    expect(collectBoundedVisiblePageText(document, { nodeLimit: 2 })).toBe('Alpha Bravo');
    expect(collectBoundedVisiblePageText(document, { characterLimit: 8 })).toBe('Alpha Br');
  });
});
