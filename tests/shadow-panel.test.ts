// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { createShadowPanel } from '../src/core/ui-kit/shadow-panel';

describe('shadow panel', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('accepts nodes for body content without dynamic HTML parsing', () => {
    const panel = createShadowPanel({ id: 'panel', title: 'Panel' });
    const content = document.createElement('p');
    content.textContent = '<img src=x onerror=alert(1)>';

    panel.setBody(content);

    expect(panel.body.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(panel.body.querySelector('img')).toBeNull();
    expect(panel.host.dataset.nspOverlayOwner).toBe('shadow-panel');
    expect(panel.host.dataset.nspOverlaySlot).toBe('panel');
    expect(panel.host.dataset.nspOverlayLayer).toBe('panel');
    expect(panel.host.parentElement?.dataset.nspOverlayLane).toBe('bottom-end');

    panel.destroy();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('replaces the same panel slot without leaking a portal claim', () => {
    const first = createShadowPanel({ id: 'replaceable-panel', title: 'First' });
    const second = createShadowPanel({ id: 'replaceable-panel', title: 'Second' });

    expect(first.host.isConnected).toBe(false);
    expect(document.querySelectorAll('#replaceable-panel')).toHaveLength(1);
    expect(second.host.shadowRoot?.textContent).toContain('Second');

    second.destroy();
    second.destroy();

    expect(document.getElementById('replaceable-panel')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });
});
