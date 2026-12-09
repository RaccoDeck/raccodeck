// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createShadowSurface } from '../src/core/ui-kit/shadow-surface';

describe('closed shadow surfaces', () => {
  it('keeps a closed root private, reuses a leased slot and releases it completely', () => {
    const options = { document, owner: 'test-surface', slot: 'help', css: '', mode: 'closed' as const };
    const first = createShadowSurface(options);
    first.root.append(document.createElement('input'));
    expect(first.host.shadowRoot).toBeNull();
    const second = createShadowSurface(options);
    expect(second.root).toBe(first.root);
    expect(second.root.querySelector('input')).toBeNull();
    first.destroy();
    expect(second.host.isConnected).toBe(true);
    second.destroy();
    second.destroy();
    expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });

  it('rejects a different mode without releasing the existing owner', () => {
    const first = createShadowSurface({ document, owner: 'test-surface', slot: 'help', css: '', mode: 'closed' });
    expect(() => createShadowSurface({ document, owner: 'test-surface', slot: 'help', css: '' })).toThrow('cannot change mode');
    expect(first.host.isConnected).toBe(true);
    first.destroy();
    expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });
});
