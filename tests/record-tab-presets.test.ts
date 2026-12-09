// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PRESETS,
  entry,
  loadPresets,
  openPreset,
  savePresets,
  type TabPreset,
} from '../src/modules/record-tab-presets/module.entry';
import { recordTabPresetsManifest } from '../src/modules/record-tab-presets/module.manifest';

describe('record-tab-presets module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('loads default presets when storage is empty', async () => {
    const presets = await loadPresets();
    expect(presets.length).toBeGreaterThanOrEqual(2);
    expect(presets[0].name).toContain('Month-End');
  });

  it('opens preset tabs with window.open for valid NetSuite URLs', () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    const testPreset: TabPreset = {
      id: 'test-1',
      name: 'Test Preset',
      createdAt: new Date().toISOString(),
      tabs: [
        { id: 't1', title: 'Search', url: 'https://123456.app.netsuite.com/app/common/search/search.nl' },
        { id: 't2', title: 'Customer', url: 'https://123456.app.netsuite.com/app/common/entity/cust.nl' },
      ],
    };

    const count = openPreset(
      testPreset,
      'https://123456.app.netsuite.com/app/common/search/search.nl',
      window,
    );
    expect(count).toBe(2);
    expect(openSpy).toHaveBeenCalledTimes(2);

    openSpy.mockRestore();
  });

  it('renders interactive panel with saved presets list and action buttons', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    await entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="record-tab-presets-panel"]');
    expect(panel).not.toBeNull();

    const addBtn = container.querySelector('[data-testid="tab-presets-add-active-btn"]');
    expect(addBtn).not.toBeNull();

    const openBtn = container.querySelector('[data-testid="tab-preset-open-preset-month-end-billing"]');
    expect(openBtn).not.toBeNull();
  });

  it('renders active content and stored labels safely in the panel owner document', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = '<h1>Embedded Sales Order</h1>';
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    const originalName = DEFAULT_PRESETS[0].name;
    DEFAULT_PRESETS[0].name = '<img src=x onerror=alert(1)>Unsafe';
    try {
      await entry.renderPanel?.(container, {
        url: 'https://123456.app.netsuite.com/next/sales-order/6606',
        uiAdapter: { contentDocument } as never,
      }, {
        close: vi.fn(),
        openFeature: vi.fn().mockResolvedValue(undefined),
        setBusy: vi.fn(),
        setStatus: vi.fn(),
      });
    } finally {
      DEFAULT_PRESETS[0].name = originalName;
    }

    expect(container.textContent).toContain('Embedded Sales Order');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>Unsafe');
    expect(container.querySelector('img')).toBeNull();
    expect(panelDocument.querySelector('[data-testid="record-tab-presets-panel"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="record-tab-presets-panel"]')).toBeNull();
  });

  it('declares explicit support across Classic, Redwood, and Next', () => {
    expect(recordTabPresetsManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(recordTabPresetsManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('operates as a dedicated Workbench launcher without injecting into NetSuite record subtabs', () => {
    document.body.dataset.pageTheme = 'classic';
    document.body.innerHTML = `
      <div class="uir-tab-list">
        <span class="formtabtext">Items</span>
      </div>
    `;

    entry.onEnable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    });

    const injected = document.querySelector('[data-nsp-injected="record-tab-presets"]');
    expect(injected).toBeNull();

    entry.onDisable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    });

    expect(document.querySelector('[data-nsp-injected="record-tab-presets"]')).toBeNull();
  });
});

