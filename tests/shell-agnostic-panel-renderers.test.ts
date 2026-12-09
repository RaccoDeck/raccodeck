// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { entry as exportHistoryEntry } from '../src/modules/export-history-audit/module.entry';
import { exportHistoryAuditManifest } from '../src/modules/export-history-audit/module.manifest';
import { renderQuickSearchPalettePanel } from '../src/modules/quick-search-palette/module.entry';
import { quickSearchPaletteManifest } from '../src/modules/quick-search-palette/module.manifest';
import { renderRecordDirectNavigatorPanel } from '../src/modules/record-direct-navigator/module.entry';
import { recordDirectNavigatorManifest } from '../src/modules/record-direct-navigator/module.manifest';
import { renderSplitViewShellPanel } from '../src/modules/split-view-shell/module.entry';
import { splitViewShellManifest } from '../src/modules/split-view-shell/module.manifest';
import { renderSnippetLibraryPanel } from '../src/modules/snippet-library/module.entry';
import { snippetLibraryManifest } from '../src/modules/snippet-library/module.manifest';
import { entry as suiteletForgeEntry } from '../src/modules/suitelet-forge-scaffold/module.entry';
import { suiteletForgeScaffoldManifest } from '../src/modules/suitelet-forge-scaffold/module.manifest';
import { renderSuiteScriptConverterPanel } from '../src/modules/suitescript-converter/module.entry';
import { suiteScriptConverterManifest } from '../src/modules/suitescript-converter/module.manifest';
import { renderFeatureCreditsCenterPanel } from '../src/modules/feature-credits-center/module.entry';
import { featureCreditsCenterManifest } from '../src/modules/feature-credits-center/module.manifest';
import suiteQlSchemaExplorerLiteEntry from '../src/modules/suiteql-schema-explorer-lite/module.entry';
import { suiteQlSchemaExplorerLiteManifest } from '../src/modules/suiteql-schema-explorer-lite/module.manifest';

const NEXT_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

function createPanelDocument(): { container: HTMLElement; panelDocument: Document } {
  document.body.innerHTML = '<iframe id="panel-frame"></iframe>';
  const panelDocument = document.querySelector<HTMLIFrameElement>('#panel-frame')!.contentDocument!;
  const container = panelDocument.createElement('section');
  panelDocument.body.append(container);
  return { container, panelDocument };
}

const panelHelpers = {
  close() {},
  async openFeature() {},
  setBusy() {},
  setStatus() {},
};

describe('shell-agnostic panel renderers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders Quick Search entirely in the panel document using the supplied route', () => {
    const { container, panelDocument } = createPanelDocument();

    renderQuickSearchPalettePanel(container, NEXT_URL);

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(container.querySelector<HTMLAnchorElement>('a')?.origin).toBe('https://td3050000.app.netsuite.com');
    expect(quickSearchPaletteManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(quickSearchPaletteManifest.requiredUiCapabilities).toEqual([]);
  });

  it('renders Direct Record Navigator entirely in the panel document', () => {
    const { container, panelDocument } = createPanelDocument();

    renderRecordDirectNavigatorPanel(container, { url: NEXT_URL });

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(recordDirectNavigatorManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(recordDirectNavigatorManifest.requiredUiCapabilities).toEqual([]);
  });

  it('renders Split View controls and panes entirely in the panel document', () => {
    const { container, panelDocument } = createPanelDocument();

    renderSplitViewShellPanel(container, NEXT_URL);

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(container.querySelectorAll('input')).toHaveLength(3);
    expect(container.querySelector('button')?.textContent).toBe('Load split view');
    expect(splitViewShellManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(splitViewShellManifest.requiredUiCapabilities).toEqual([]);
  });

  it('renders Export History entirely in the panel document', async () => {
    const { container, panelDocument } = createPanelDocument();

    await exportHistoryEntry.renderPanel?.(container, { url: NEXT_URL }, panelHelpers);

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(exportHistoryAuditManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(exportHistoryAuditManifest.requiredUiCapabilities).toEqual([]);
  });

  it('renders Suitelet Forge entirely in the panel document', async () => {
    const { container, panelDocument } = createPanelDocument();

    await suiteletForgeEntry.renderPanel?.(container, { url: NEXT_URL }, panelHelpers);

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(suiteletForgeScaffoldManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(suiteletForgeScaffoldManifest.requiredUiCapabilities).toEqual([]);
  });

  it.each([
    ['Snippet Library', renderSnippetLibraryPanel, snippetLibraryManifest],
    ['SuiteScript Converter', renderSuiteScriptConverterPanel, suiteScriptConverterManifest],
    ['Feature Credits Center', renderFeatureCreditsCenterPanel, featureCreditsCenterManifest],
  ] as const)('renders %s as a shell-agnostic owner-document panel', (_label, render, manifest) => {
    const { container, panelDocument } = createPanelDocument();

    render(container);

    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(manifest.netSuiteApis).toEqual([]);
    expect(manifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(manifest.requiredUiCapabilities).toEqual([]);
  });

  it('keeps SuiteQL Schema Explorer UI in the panel document and requests the supplied account origin', async () => {
    const { container, panelDocument } = createPanelDocument();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const action = new URL(String(input)).searchParams.get('action');
      const data = action === 'getRecordTypes'
        ? [{ type: 'RECORD_TYPE', id: 'transaction', label: 'Transaction', isAvailable: true }]
        : { id: 'transaction', label: 'Transaction', fields: [], joins: [] };
      return {
        headers: new Headers({ 'content-type': 'application/json' }),
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ status: 'ok', data }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    await suiteQlSchemaExplorerLiteEntry.renderPanel?.(container, { url: NEXT_URL }, panelHelpers);
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Load SuiteQL tables')
      ?.click();
    await new Promise((resolve) => panelDocument.defaultView?.setTimeout(resolve, 0));

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Transaction (transaction)')
      ?.click();
    await new Promise((resolve) => panelDocument.defaultView?.setTimeout(resolve, 0));

    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    expect(fetchMock.mock.calls.every(([input]) => new URL(String(input)).origin === 'https://td3050000.app.netsuite.com')).toBe(true);
    expect(suiteQlSchemaExplorerLiteManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(suiteQlSchemaExplorerLiteManifest.requiredUiCapabilities).toEqual([]);
  });
});
