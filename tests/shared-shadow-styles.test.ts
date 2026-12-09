// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { applySharedShadowStyles } from '../src/core/ui-kit/shared-shadow-styles';

describe('document-scoped shared shadow styles', () => {
  it('shares a parsed sheet between badge roots without injecting global CSS', () => {
    const a = document.createElement('span').attachShadow({ mode: 'open' });
    const b = document.createElement('span').attachShadow({ mode: 'open' });
    const css = ':host { display: inline-block; }';
    applySharedShadowStyles(a, css);
    applySharedShadowStyles(b, css);
    applySharedShadowStyles(a, css);
    expect(a.adoptedStyleSheets).toHaveLength(1);
    expect(b.adoptedStyleSheets[0]).toBe(a.adoptedStyleSheets[0]);
    expect(a.querySelector('style')).toBeNull();
    expect(document.head.querySelector('style')).toBeNull();
  });

  it('falls back to a root-local style if stylesheet construction is restricted', () => {
    const root = document.createElement('span').attachShadow({ mode: 'open' });
    const replace = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(() => { throw new Error('restricted'); });
    try {
      applySharedShadowStyles(root, ':host { color: inherit; }');
      expect(root.querySelector('style')?.textContent).toBe(':host { color: inherit; }');
      expect(root.adoptedStyleSheets).toHaveLength(0);
    } finally { replace.mockRestore(); }
  });

  it('uses a local style for documents without a stylesheet constructor', () => {
    const doc = document.implementation.createHTMLDocument('Detached fixture');
    const root = doc.createElement('span').attachShadow({ mode: 'open' });
    applySharedShadowStyles(root, ':host { display: block; }');
    expect(root.querySelector('style')?.ownerDocument).toBe(doc);
  });
});
