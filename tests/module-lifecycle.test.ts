// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
const browserMock = vi.hoisted(() => ({
  storage: {
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { resetObserverBus } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { collectNetSuiteFieldIdentityAnchors } from '../src/core/netsuite/field-identity-anchors';
import { presentWorkbench } from '../src/core/ui-kit/workbench';
import fieldIdOverlayEntry from '../src/modules/field-id-overlay/module.entry';
import pageDiagnosticsEntry from '../src/modules/page-diagnostics/module.entry';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

describe('manual content module lifecycle', () => {
  afterEach(() => {
    fieldIdOverlayEntry.onDisable?.({ url: NETSUITE_URL });
    pageDiagnosticsEntry.onDisable?.({ url: NETSUITE_URL });
    resetObserverBus();
    document.documentElement.innerHTML = '';
  });

  it('keeps field badges lightweight until the Command Center renderer is opened explicitly', () => {
    loadFixture('netsuite-redwood-record.html');

    fieldIdOverlayEntry.onEnable?.({ url: NETSUITE_URL });

    expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(4);
    const headers = [...document.querySelectorAll<HTMLElement>('[role="columnheader"]')];
    expect(headers.map((header) => {
      const slot = header.nextElementSibling as HTMLElement;
      const host = slot.matches('[data-nsp-field-id-badge="1"]') ? slot : slot.querySelector<HTMLElement>('[data-nsp-field-id-badge="1"]');
      return host?.dataset.nspFieldId;
    }))
      .toEqual(['item', 'quantity']);
    expect(collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document)).items
      .filter(({ labelElement }) => headers.includes(labelElement)).map(({ id, value }) => [id, value]))
      .toEqual([['item', ''], ['quantity', '']]);
    expect(document.getElementById('nsp-field-id-overlay-panel')).toBeNull();

    const container = document.createElement('div');
    fieldIdOverlayEntry.renderPanel?.(container, { url: NETSUITE_URL }, {
      close: () => undefined,
      openFeature: async () => undefined,
      setBusy: () => undefined,
      setStatus: () => undefined,
    });
    const panelShadow = container.querySelector<HTMLElement>('[data-nsp-shadow-surface="field-id-overlay"]')?.shadowRoot;
    expect(panelShadow?.querySelector('[data-testid="field-id-overlay-panel"]')?.textContent).toContain('entity');

    presentWorkbench({ initialFeatureId: 'field-id-overlay', context: { url: NETSUITE_URL } });
    expect(document.getElementById('nsp-command-center')).not.toBeNull();

    fieldIdOverlayEntry.onDisable?.({ url: NETSUITE_URL });
    expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(0);
    expect(document.getElementById('nsp-field-id-overlay-panel')).toBeNull();
  });

  it('renders diagnostics inside a Command Center panel', () => {
    loadFixture('netsuite-redwood-record.html');
    const container = document.createElement('div');

    pageDiagnosticsEntry.renderPanel?.(container, { url: NETSUITE_URL }, {
      close: () => undefined,
      openFeature: async () => undefined,
      setBusy: () => undefined,
      setStatus: () => undefined,
    });
    expect(container.textContent).toContain('Page type');
    expect(container.textContent).toContain('UI mode');
  });
});
