// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { presentWorkbench as openWorkbench } from '../src/core/ui-kit/workbench';
import { disposeLocaleRuntime } from '../src/ui/i18n';

const browserMock = vi.hoisted(() => ({
  runtime: {
    sendMessage: vi.fn(async (message: { correlationId?: string }) => ({
      correlationId: message.correlationId,
      ok: true,
      schemaVersion: 1,
      source: 'netsuite-powertoys-feature-storage',
    })),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 10);
  });
}

function pressEscape(target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key: 'Escape',
  });
  target.dispatchEvent(event);
  return event;
}

describe('Workbench Dock Mode (Solution 1: Pin to side)', () => {
  afterEach(async () => {
    pressEscape(document);
    await nextTick();
    document.getElementById('nsp-command-center')?.remove();
    document.documentElement.innerHTML = '';
    disposeLocaleRuntime();
    vi.clearAllMocks();
  });

  it('renders dock button in header and supports toggling dock mode', async () => {
    openWorkbench({
      initialFeatureId: 'command-palette',
      context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
    });
    await nextTick();

    const host = document.getElementById('nsp-command-center')!;
    const shadow = host.shadowRoot!;
    const workbench = shadow.querySelector<HTMLElement>('.workbench')!;
    const backdrop = shadow.querySelector<HTMLElement>('.backdrop')!;
    const dockBtn = shadow.querySelector<HTMLButtonElement>('[data-nsp-workbench-dock]')!;

    expect(dockBtn).not.toBeNull();
    expect(workbench.classList.contains('is-docked')).toBe(false);
    expect(backdrop.classList.contains('is-docked')).toBe(false);
    expect(workbench.getAttribute('aria-modal')).toBe('true');
    expect(dockBtn.title).toBe('Dock to side');

    // Click to dock
    dockBtn.click();
    await nextTick();

    const dockedWorkbench = shadow.querySelector<HTMLElement>('.workbench')!;
    const dockedBackdrop = shadow.querySelector<HTMLElement>('.backdrop')!;
    const activeDockBtn = shadow.querySelector<HTMLButtonElement>('[data-nsp-workbench-dock]')!;

    expect(dockedWorkbench.classList.contains('is-docked')).toBe(true);
    expect(dockedBackdrop.classList.contains('is-docked')).toBe(true);
    expect(dockedWorkbench.getAttribute('aria-modal')).toBe('false');
    expect(activeDockBtn.title).toBe('Center modal');
    expect(activeDockBtn.classList.contains('is-docked-active')).toBe(true);

    // Clicking backdrop in docked mode must NOT close workbench
    dockedBackdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await nextTick();
    expect(document.getElementById('nsp-command-center')).not.toBeNull();

    // Click to undock back to centered modal
    activeDockBtn.click();
    await nextTick();

    const undockedWorkbench = shadow.querySelector<HTMLElement>('.workbench')!;
    expect(undockedWorkbench.classList.contains('is-docked')).toBe(false);
    expect(undockedWorkbench.getAttribute('aria-modal')).toBe('true');
  });

  it('opens directly in docked mode when option is specified', async () => {
    openWorkbench({
      initialFeatureId: 'command-palette',
      context: { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      docked: true,
    });
    await nextTick();

    const host = document.getElementById('nsp-command-center')!;
    const shadow = host.shadowRoot!;
    const workbench = shadow.querySelector<HTMLElement>('.workbench')!;
    const backdrop = shadow.querySelector<HTMLElement>('.backdrop')!;

    expect(workbench.classList.contains('is-docked')).toBe(true);
    expect(backdrop.classList.contains('is-docked')).toBe(true);
    expect(workbench.getAttribute('aria-modal')).toBe('false');

    // Closes cleanly on Escape
    pressEscape(document);
    await nextTick();
    expect(document.getElementById('nsp-command-center')).toBeNull();
  });
});
