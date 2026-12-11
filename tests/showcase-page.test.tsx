// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildShowcaseSourceTiles,
  getDownloadableExtensionTiles,
  ShowcasePage,
} from '../src/ui/components/ShowcasePage';

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn(() => ''),
  },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function buildWheelEvent(deltaY: number): WheelEvent {
  const event = new Event('wheel', { bubbles: true, cancelable: true }) as WheelEvent;
  Object.defineProperty(event, 'deltaX', { value: 0 });
  Object.defineProperty(event, 'deltaY', { value: deltaY });
  return event;
}

function buildPointerEvent(type: string, clientY: number): PointerEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperty(event, 'button', { value: 0 });
  Object.defineProperty(event, 'clientY', { value: clientY });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

async function render(element: React.ReactElement): Promise<{ container: HTMLDivElement; root: Root }> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
    await flush();
  });
  return { container, root };
}

describe('open-source showcase page', () => {
  beforeEach(() => {
    browserMock.i18n.getMessage.mockClear();
    browserMock.runtime.getURL.mockClear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('builds extension download tiles from central source profiles', () => {
    const tiles = buildShowcaseSourceTiles();
    const extensionTiles = getDownloadableExtensionTiles(tiles);
    const names = extensionTiles.map((tile) => tile.credit.name);

    expect(names).toContain('NetSuite Full Tools');
    expect(names).toContain('NetSuite Utils');
    expect(names).toContain('SuiteAdvanced for NetSuite');
    expect(extensionTiles.every((tile) => tile.credit.sourceType === 'chrome-extension')).toBe(true);
    expect(extensionTiles.find((tile) => tile.credit.name === 'NetSuite Utils')?.credit.funding).toEqual([
      { label: 'Buy me a coffee', platform: 'buy-me-a-coffee', url: 'https://buymeacoffee.com/georgeharr' },
    ]);
  });

  it('renders the trust pitch, citations, direct downloads, and coffee links', async () => {
    const { container, root } = await render(<ShowcasePage />);

    expect(container.textContent).toContain('RaccoDeck');
    const hero = container.querySelector('#mission')!;
    expect(hero.textContent).toContain('Turn a tangle of SuiteQL joins into a diagram');
    expect(hero.textContent).toContain('Follow a sales order from shipment to invoice and payment');
    expect(hero.textContent).toContain('Classic, Redwood, and Next');
    expect(hero.querySelector('.nsp-primary-link')?.getAttribute('href')).toMatch(/PARTICIPATE\.md#test-the-beta$/);
    expect(container.textContent).toContain('Trust you can inspect before you install');
    expect(container.textContent).toContain('support links never unlock paid-only RaccoDeck features');
    expect(container.textContent).toContain('George Harrington');
    expect(container.textContent).toContain('NetSuite Full Tools');
    expect(container.textContent).toContain('NetSuite Utils');
    expect(container.textContent).toContain('Support the ecosystem too');
    expect(container.querySelector('#authors .nsp-primary-link')?.getAttribute('href')).toBe('https://github.com/RaccoDeck/raccodeck/compare');
    expect(container.textContent).toContain('Inspect source');
    expect(container.textContent).toContain('Buy me a coffee');
    expect(container.textContent).toContain('One visual language for every RaccoDeck surface');
    expect(container.querySelector('[data-testid="showcase-component-gallery"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="showcase-component-gallery"] svg[data-nsp-icon="check"]')).toBeTruthy();

    const fullToolsLink = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find(
      (link) => link.href === 'https://chromewebstore.google.com/detail/netsuite-full-tools/fgldkomofdfcmkccjgalihlollndjmcc',
    );
    expect(fullToolsLink).toBeTruthy();
    expect(hero.querySelector('figure figcaption')?.textContent).toContain('Order-to-cash example');
    expect([...hero.querySelectorAll('figure li strong')].map(node => node.textContent)).toEqual([
      'Sales Order', 'Item Fulfillment', 'Invoice', 'Customer Payment',
    ]);
    expect(container.querySelector('.nsp-closing-shot')?.getAttribute('src')).toBe(
      'chrome-extension://nsp-test/guide/screenshots/options-redwood-redacted.svg',
    );
    expect(container.querySelectorAll('.nsp-funding-link.is-buy-me-a-coffee').length).toBeGreaterThanOrEqual(2);

    await act(async () => root.unmount());
  }, 15_000);

  it('renders all seven sections for readers without JavaScript or an installed extension', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<ShowcasePage documentMode imageUrl={path => `.${path}`} />);
    const links = [...container.querySelectorAll<HTMLAnchorElement>('.nsp-showcase-nav a')];
    expect(links).toHaveLength(7);
    for (const link of links) {
      expect(container.querySelector(link.hash)?.getAttribute('aria-hidden')).toBe('false');
    }
    expect(container.querySelector('.nsp-deck-controls')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelectorAll('img[src^="./"]')).toHaveLength(2);
    expect(container.querySelector('#mission figure ol')?.children).toHaveLength(4);
    expect(container.querySelector('#modules .nsp-feature-showcase-card p')?.textContent).toBeTruthy();
    const creditLink = container.querySelector<HTMLAnchorElement>('#sources .nsp-slide-heading p a')!;
    expect(creditLink.textContent).toBe('NetSuite Utils');
    expect(creditLink.href).toBe('https://chromewebstore.google.com/detail/netsuite-utils/jdecachbikbkppkpjjgdmdghgdfffibi');
    expect(creditLink.parentElement?.textContent).toContain('into one extension and shared it for free');
    const authorInvite = container.querySelector<HTMLAnchorElement>('#downloads .nsp-slide-heading p a')!;
    expect(authorInvite.href).toBe('https://github.com/RaccoDeck/raccodeck/compare');
    expect(authorInvite.parentElement?.textContent).toContain('A draft pull request with one feature');
    expect(container.querySelector('#downloads .nsp-download-actions .nsp-primary-link')?.textContent).toBe('Download / View');
  });

  it('navigates the showcase as a slideshow with explicit slide state', async () => {
    const { container, root } = await render(<ShowcasePage />);
    const next = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.getAttribute('aria-label') === 'Next slide',
    );
    const credits = Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-showcase-nav button')).find(
      (button) => button.textContent?.includes('Credits'),
    );

    expect(container.textContent).toContain('Slide 1 of 7');
    expect(container.querySelector('.nsp-showcase-nav button.is-active')?.textContent).toContain('Mission');
    expect(next).toBeTruthy();
    expect(credits).toBeTruthy();

    await act(async () => {
      next!.click();
      await flush();
    });

    expect(container.textContent).toContain('Slide 2 of 7');
    expect(container.querySelector('.nsp-showcase-nav button.is-active')?.textContent).toContain('Trust');

    await act(async () => {
      credits!.click();
      await flush();
    });

    expect(container.textContent).toContain('Slide 5 of 7');
    expect(credits?.getAttribute('aria-current')).toBe('step');
    expect(credits?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => root.unmount());
  });

  it('supports vertical wheel and drag navigation through the showcase', async () => {
    const { container, root } = await render(<ShowcasePage />);
    const viewport = container.querySelector<HTMLDivElement>('.nsp-slide-viewport');

    expect(viewport).toBeTruthy();
    Object.assign(viewport!, {
      hasPointerCapture: vi.fn(() => true),
      releasePointerCapture: vi.fn(),
      setPointerCapture: vi.fn(),
    });

    await act(async () => {
      viewport!.dispatchEvent(buildWheelEvent(140));
      await flush();
    });

    expect(container.textContent).toContain('Slide 2 of 7');
    expect(container.querySelector('.nsp-showcase-nav button.is-active')?.textContent).toContain('Trust');

    await act(async () => {
      viewport!.dispatchEvent(buildPointerEvent('pointerdown', 320));
      viewport!.dispatchEvent(buildPointerEvent('pointermove', 190));
      viewport!.dispatchEvent(buildPointerEvent('pointerup', 190));
      await flush();
    });

    expect(container.textContent).toContain('Slide 3 of 7');
    expect(container.querySelector('.nsp-showcase-nav button.is-active')?.textContent).toContain('Modules');

    await act(async () => root.unmount());
  });

  it('scrolls an overflowing active slide through its end runway before advancing', async () => {
    const { container, root } = await render(<ShowcasePage />);
    const viewport = container.querySelector<HTMLDivElement>('.nsp-slide-viewport');
    const activeSlide = container.querySelector<HTMLElement>('.nsp-showcase-slide.is-active');

    expect(viewport).toBeTruthy();
    expect(activeSlide).toBeTruthy();

    Object.defineProperty(activeSlide!, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(activeSlide!, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(activeSlide!, 'scrollTop', { configurable: true, value: 0, writable: true });
    const scrollBy = vi.fn((optionsOrX?: ScrollToOptions | number, y?: number) => {
      const top = typeof optionsOrX === 'number' ? y : optionsOrX?.top;
      activeSlide!.scrollTop += Number(top ?? 0);
    });
    activeSlide!.scrollBy = scrollBy as HTMLElement['scrollBy'];

    await act(async () => {
      viewport!.dispatchEvent(buildWheelEvent(180));
      await flush();
    });

    expect(container.textContent).toContain('Slide 1 of 7');
    expect(scrollBy).toHaveBeenCalledWith({ top: 180, left: 0, behavior: 'auto' });

    activeSlide!.scrollTop = 520;

    await act(async () => {
      viewport!.dispatchEvent(buildWheelEvent(80));
      await flush();
    });

    expect(container.textContent).toContain('Slide 1 of 7');
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 80, left: 0, behavior: 'auto' });

    await act(async () => {
      viewport!.dispatchEvent(buildWheelEvent(180));
      await flush();
    });

    expect(container.textContent).toContain('Slide 2 of 7');

    await act(async () => root.unmount());
  });
});
