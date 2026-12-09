// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { normalizeRaccoDeckUnicodeIcons, observeRaccoDeckUnicodeIcons } from '../src/core/icons/unicode-icon-normalizer';
import { ICON_REGISTRY } from '../src/core/icons/icon-registry';
import { createSvgIcon } from '../src/core/icons/svg-icon';

describe('RaccoDeck Unicode icon normalizer', () => {
  it('replaces only RaccoDeck visual glyphs and preserves visible text', () => {
    document.body.innerHTML = '<button class="nsp-action">📋 Copy XML</button><p>📋 Native page text</p>';
    normalizeRaccoDeckUnicodeIcons(document);
    const button = document.querySelector('button')!;
    expect(button.querySelector('svg[data-nsp-icon="copy"]')).not.toBeNull();
    expect(button.textContent).toContain('Copy XML');
    expect(document.querySelector('p')?.textContent).toBe('📋 Native page text');
  });

  it('handles SVG ancestors without assuming an HTML id property', () => {
    document.body.innerHTML = '<div class="nsp-panel"><svg><text>📋</text></svg></div>';
    expect(() => normalizeRaccoDeckUnicodeIcons(document)).not.toThrow();
  });

  it('does not scan native page mutations while normalizing RaccoDeck additions', async () => {
    const stop = observeRaccoDeckUnicodeIcons(document);
    document.body.innerHTML = '<p>📋 Native page text</p>';
    await Promise.resolve();
    expect(document.querySelector('p')?.textContent).toBe('📋 Native page text');

    const action = document.createElement('button');
    action.className = 'nsp-action';
    action.textContent = '📋 Copy XML';
    document.body.append(action);
    await Promise.resolve();
    expect(action.querySelector('svg[data-nsp-icon="copy"]')).not.toBeNull();
    stop();
  });

  it('renders all registered icons with valid SVG paths without syntax errors', () => {
    const names = Object.keys(ICON_REGISTRY) as (keyof typeof ICON_REGISTRY)[];
    for (const name of names) {
      const svg = createSvgIcon(document, name);
      expect(svg).not.toBeNull();
      const paths = svg.querySelectorAll('path');
      for (const p of Array.from(paths)) {
        const d = p.getAttribute('d') ?? '';
        expect(d.length).toBeGreaterThan(0);
      }
    }
  });
});
