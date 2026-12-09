// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRedwoodButton,
  createRedwoodField,
  createRedwoodStatus,
  redwoodPrimitiveCss,
} from '../src/core/ui-kit/redwood-primitives';
import { createSvgIcon } from '../src/core/icons/svg-icon';
import { RefreshCw, RotateCcw } from '../src/ui/icons';
import { RedwoodBadge, RedwoodButton, RedwoodField, RedwoodStatus } from '../src/ui/components/RedwoodPrimitives';

vi.mock('wxt/browser', () => ({
  browser: { i18n: { getMessage: vi.fn(() => '') } },
}));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('shared Redwood UI kit', () => {
  it.each([12, 14, 16, 18, 20, 24])('shares the Redwood-style refresh arrow across DOM/React and aliases at %ipx', async (size) => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<>
        <RedwoodButton icon="refresh">Refresh logs</RedwoodButton>
        <RefreshCw size={size} />
        <RotateCcw size={size} />
      </>));
      const domIcon = createSvgIcon(document, 'refresh', { size });
      const paths = (svg: Element) => Array.from(svg.querySelectorAll('path'), (path) => path.getAttribute('d'));
      // Geometry regression: an open clockwise arc with a two-arm arrowhead.
      expect(paths(domIcon)).toEqual([
        'M15 18.93A8 8 0 1 1 19 12', 'm16 9 3 3 3-3',
      ]);
      const icons = container.querySelectorAll('svg');
      expect(icons).toHaveLength(3);
      for (const svg of [domIcon, ...icons]) {
        expect(paths(svg)).toEqual(paths(domIcon));
        expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
        expect(svg.getAttribute('stroke')).toBe('currentColor');
        expect(svg.getAttribute('stroke-width')).toBe('1.8');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(svg.textContent).toBe('');
        expect(svg.querySelector('text, use, image, animate, script')).toBeNull();
      }
      expect(icons[1].getAttribute('width')).toBe(String(size));
      expect(icons[2].getAttribute('width')).toBe(String(size));
      expect(container.querySelector('button')?.textContent).toBe('Refresh logs');
      expect(paths(createSvgIcon(document, 'spinner'))).toEqual(['M12 3a9 9 0 1 0 9 9']);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('keeps tokens scoped to RaccoDeck surfaces and does not package a font', () => {
    expect(redwoodPrimitiveCss).toContain(':host, .nsp-rds-scope');
    expect(redwoodPrimitiveCss).not.toContain(':root,');
    expect(redwoodPrimitiveCss).not.toContain('@font-face');
    expect(redwoodPrimitiveCss).toContain('--nsp-rds-space-8xl: 48px');
    expect(redwoodPrimitiveCss).toContain('--nsp-rds-shadow-xl:');
  });

  it('creates accessible DOM button, field and status primitives', () => {
    const button = createRedwoodButton(document, {
      busy: true,
      icon: 'copy',
      label: 'Copy result',
      variant: 'primary',
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.querySelector('svg')?.dataset.nspIcon).toBe('spinner');

    const input = document.createElement('input');
    const field = createRedwoodField(document, { control: input, label: 'Query' });
    field.setError('Required');
    expect(field.element.textContent).toContain('Query');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(field.element.querySelector('.nsp-rds-field-error')?.textContent).toBe('Required');

    const status = createRedwoodStatus(document, 'Ready', 'success');
    expect(status.element.getAttribute('role')).toBe('status');
    expect(status.element.getAttribute('aria-atomic')).toBe('true');
    expect(status.element.dataset.tone).toBe('success');
  });

  it('uses the same core SVG geometry from DOM and React buttons', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <div className="nsp-rds-scope">
          <RedwoodButton icon="copy" variant="primary">Copy</RedwoodButton>
          <RedwoodField error="Required" label="Name"><input /></RedwoodField>
          <RedwoodBadge tone="warning">Incomplete</RedwoodBadge>
          <RedwoodStatus tone="success">Ready</RedwoodStatus>
        </div>,
      );
    });

    const reactIcon = container.querySelector<SVGSVGElement>('svg[data-nsp-icon="copy"]');
    const domIcon = createSvgIcon(document, 'copy');
    expect(reactIcon?.getAttribute('viewBox')).toBe(domIcon.getAttribute('viewBox'));
    expect(reactIcon?.querySelector('path')?.getAttribute('d')).toBe(domIcon.querySelector('path')?.getAttribute('d'));
    expect(container.querySelector('input')?.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    await act(async () => root.unmount());
  });
});
