// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { ensureDocumentStyle } from '../src/core/dom/styles';

describe('ensureDocumentStyle', () => {
  it('installs a style in the supplied document only once', () => {
    const ownerDocument = document.implementation.createHTMLDocument('target');

    const initial = ensureDocumentStyle(ownerDocument, 'nsp-test-style', '.nsp-test { color: red; }');
    const repeated = ensureDocumentStyle(ownerDocument, 'nsp-test-style', '.nsp-test { color: blue; }');

    expect(repeated).toBe(initial);
    expect(ownerDocument.head.querySelectorAll('#nsp-test-style')).toHaveLength(1);
    expect(initial.textContent).toBe('.nsp-test { color: red; }');
    expect(document.getElementById('nsp-test-style')).toBeNull();
  });
});
