// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { recursiveBomTreeManifest } from '../src/modules/recursive-bom-tree/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  buildBomTreeReport,
  cleanupBomTree,
  closeBomTreeModal,
  isItemPage,
  mountBomTreeButton,
  parseBomMembersFromDom,
  renderBomTreeModal,
  renderRecursiveBomTreePanel,
  serializeBomTreeCsv,
  serializeBomTreeMarkdown,
  serializeBomTreeTsv,
} from '../src/modules/recursive-bom-tree/module.entry';

describe('recursive-bom-tree', () => {
  const initialUrl = window.location.href;
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupBomTree(document);
    document.documentElement.innerHTML = '';
    window.location.href = initialUrl;
  });

  it('declares expected manifest configuration', () => {
    expect(recursiveBomTreeManifest).toMatchObject({
      categoryKey: 'categoryRecordViewing',
      defaultEnabled: false,
      id: 'recursive-bom-tree',
      pack: 'record-fields',
      riskLevel: 'export',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(recursiveBomTreeManifest.settings?.length).toBe(2);
    expect(recursiveBomTreeManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(recursiveBomTreeManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'host-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('detects NetSuite assembly and inventory item pages', () => {
    expect(isItemPage('https://td3050000.app.netsuite.com/app/common/item/item.nl?id=123')).toBe(true);
    expect(isItemPage('https://td3050000.app.netsuite.com/app/accounting/inventory/assemblyitem.nl?id=456')).toBe(true);
    expect(isItemPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=789')).toBe(false);
    expect(isItemPage('https://google.com/item.nl')).toBe(false);
  });

  it('parses BOM members from DOM member rows', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Item : Master Assembly 1000</div>
      <table id="member_splits">
        <tr id="member_row_1" class="uir-list-row-tr">
          <td>1</td>
          <td data-label="Item"><a href="/app/common/item/item.nl?id=501">Bolt M6</a></td>
          <td data-label="Quantity">4</td>
          <td data-label="Description">High tensile steel bolt</td>
        </tr>
        <tr id="member_row_2" class="uir-list-row-tr">
          <td>2</td>
          <td data-label="Item"><a href="/app/common/item/item.nl?id=502">Sub-Assembly Bracket</a></td>
          <td data-label="Quantity">2</td>
          <td data-label="Description">Pre-assembled bracket</td>
        </tr>
      </table>
    `;

    const members = parseBomMembersFromDom(document);
    expect(members.length).toBe(2);
    expect(members[0]).toMatchObject({
      bomQuantity: 4,
      calculatedQuantity: 4,
      description: 'High tensile steel bolt',
      itemNumber: 'Bolt M6',
    });
    expect(members[1]).toMatchObject({
      bomQuantity: 2,
      calculatedQuantity: 2,
      description: 'Pre-assembled bracket',
      itemNumber: 'Sub-Assembly Bracket',
    });
  });

  it('does not fabricate stock, item types or missing quantities and preserves zero', () => {
    document.body.innerHTML = '<table id="member_splits"><tr id="member_row_1"><td data-label="Item">Unknown part</td><td data-label="Quantity">0</td></tr><tr id="member_row_2"><td data-label="Item">Other part</td></tr></table>';
    const report = buildBomTreeReport(document);
    expect(report.rootItem.available).toBeUndefined();
    expect(report.rootItem.onHand).toBeUndefined();
    expect(report.rootItem.children[0]).toMatchObject({ bomQuantity: 0, calculatedQuantity: 0, itemType: '' });
    expect(report.rootItem.children[1].bomQuantity).toBeNull();
    expect(report.rootItem.children.every((node) => node.available === undefined && node.onHand === undefined)).toBe(true);
    expect(report.warnings.join(' ')).toContain('Direct DOM components only');
  });

  it('builds a complete BOM tree report from page', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Item : Drone Chassis Assembly</div>
      <table id="member_splits">
        <tr id="member_row_1">
          <td data-label="Item">Carbon Plate</td>
          <td data-label="Quantity">2</td>
          <td data-label="Description">3mm carbon fiber plate</td>
        </tr>
      </table>
    `;

    const report = buildBomTreeReport(document, 'https://td3050000.app.netsuite.com/app/common/item/item.nl?id=99', {
      maxExplosionDepth: 5,
    });

    expect(report.rootItem.itemNumber).toBe('Drone Chassis Assembly');
    expect(report.totalComponentsCount).toBe(1);
    expect(report.rootItem.children[0].itemNumber).toBe('Carbon Plate');
    expect(report.maxDepth).toBe(5);
  });

  it('serializes BOM tree to markdown and csv', () => {
    const report = {
      generatedAt: '2026-08-15T12:00:00.000Z',
      maxDepth: 10,
      rootItem: {
        available: 10,
        bomQuantity: 1,
        calculatedQuantity: 1,
        children: [
          {
            available: 20,
            bomQuantity: 4,
            calculatedQuantity: 4,
            children: [],
            depth: 1,
            description: 'Screw M4',
            id: 'node-2',
            itemNumber: 'Screw M4',
            itemType: 'Inventory Item',
            onHand: 25,
          },
        ],
        depth: 0,
        description: 'Robot Arm',
        id: 'node-1',
        itemNumber: 'Robot Arm',
        itemType: 'Assembly',
        onHand: 10,
      },
      totalComponentsCount: 1,
      warnings: [],
    };

    const markdown = serializeBomTreeMarkdown(report);
    expect(markdown).toContain('# Visible BOM Components: Robot Arm');
    expect(markdown).toContain('Screw M4');

    const csv = serializeBomTreeCsv(report);
    expect(csv).toContain('Level,Item,Description,Type,QtyPerParent,TotalCalculatedQty,OnHand,Available');
    expect(csv).toContain('1,Screw M4,Screw M4,Inventory Item,4,4,25,20');
  });

  it('mounts explode BOM tree button and renders interactive modal with segregated CSS', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Item : Motor Assembly</div>
    `;

    mountBomTreeButton(document);
    const btn = document.getElementById('nsp-bom-tree-launcher-btn');
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain('Inspect visible BOM');

    btn?.click();
    const modal = document.getElementById('nsp-bom-tree-modal')?.shadowRoot?.querySelector('section');
    expect(modal).toBeTruthy();
    expect(modal?.querySelector('h3')?.textContent).toBe('BOM Hierarchy: Motor Assembly');
    expect(buildBomTreeReport(document).rootItem.itemNumber).toBe('Motor Assembly');
    expect(document.getElementById('nsp-bom-tree-modal')?.style.left).toBe('50%');

    const style = document.getElementById('nsp-bom-tree-style');
    expect(style).toBeTruthy();
    expect(style?.textContent).not.toContain('#nsp-bom-tree-modal');
    closeBomTreeModal(document);
    expect(document.getElementById('nsp-bom-tree-modal')).toBeNull();
  });

  it('mounts the trigger in active content and the tree modal in the host shell', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Item : Embedded Assembly</div>
      <table id="member_splits"><tr id="member_row_1"><td data-label="Item">Embedded Part</td><td data-label="Quantity">3</td></tr></table>`;

    mountBomTreeButton(
      contentDocument,
      { showStockAvailability: true },
      document,
      'https://td3050000.app.netsuite.com/app/accounting/inventory/assemblyitem.nl?id=456',
    );
    contentDocument.getElementById('nsp-bom-tree-launcher-btn')!.click();

    expect(contentDocument.getElementById('nsp-bom-tree-launcher-btn')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-bom-tree-modal')).toBeNull();
    expect(document.getElementById('nsp-bom-tree-modal')?.shadowRoot?.textContent).toContain('Embedded Part');
  });

  it('invalidates a host modal when its captured Classic iframe is replaced', async () => {
    const hostUrl = 'https://1234567.app.netsuite.com/next/item/42';
    const contentUrl = 'https://1234567.app.netsuite.com/app/common/item/item.nl?id=42';
    window.location.href = hostUrl;
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new URL(contentUrl) });
    content.body.innerHTML = '<h1>Item: Captured assembly</h1>';
    const scope = new LifecycleScope();
    const context = { url: hostUrl, scope, uiAdapter: resolveNetSuiteUiAdapter(document) };
    mountBomTreeButton(content, {}, document, contentUrl, context);
    content.getElementById('nsp-bom-tree-launcher-btn')!.click();
    const shadow = document.getElementById('nsp-bom-tree-modal')!.shadowRoot!;
    expect(shadow.querySelector('h3')?.textContent).toBe('BOM Hierarchy: Captured assembly');
    frame.remove();
    await vi.waitFor(() => expect(shadow.textContent).toContain('Page changed. Reopen'));
    const exports = shadow.querySelectorAll('.nsp-inspection-panel__toolbar button');
    expect(exports.length).toBeGreaterThan(0);
    expect([...exports].every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    await scope.dispose();
  });

  it('serializes BOM tree to TSV format for manual Google Sheets paste', () => {
    const report = {
      generatedAt: '2026-08-15T12:00:00.000Z',
      maxDepth: 10,
      rootItem: {
        available: 10,
        bomQuantity: 1,
        calculatedQuantity: 1,
        children: [
          {
            available: 20,
            bomQuantity: 4,
            calculatedQuantity: 4,
            children: [],
            depth: 1,
            description: 'Screw M4',
            id: 'node-2',
            itemNumber: 'Screw M4',
            itemType: 'Inventory Item',
            onHand: 25,
          },
        ],
        depth: 0,
        description: 'Robot Arm',
        id: 'node-1',
        itemNumber: 'Robot Arm',
        itemType: 'Assembly',
        onHand: 10,
      },
      totalComponentsCount: 1,
      warnings: [],
    };

    const tsv = serializeBomTreeTsv(report);
    expect(tsv).toContain("Level\tItem\tDescription\tType\tQtyPerParent\tTotalCalculatedQty\tOnHand\tAvailable");
    expect(tsv).toContain("1\tScrew M4\tScrew M4\tInventory Item\t4\t4\t25\t20");
  });

  it('uses Redwood vector SVG icons without raw emojis on trigger and modal', () => {
    document.body.innerHTML = '<div id="div__title">Item : Precision Motor</div>';

    mountBomTreeButton(document);
    const btn = document.getElementById('nsp-bom-tree-launcher-btn')!;
    expect(btn).toBeTruthy();

    // Verify SVG icon inside button and no raw tree emoji
    const svgIcon = btn.querySelector('svg');
    expect(svgIcon).toBeTruthy();
    expect(btn.textContent).not.toContain('🌲');
    expect(btn.textContent).toContain('Inspect visible BOM');

    btn.click();
    const modal = document.getElementById('nsp-bom-tree-modal')!.shadowRoot!.querySelector('section')!;
    expect(modal).toBeTruthy();

    // Verify Google Sheets button and SVG icons inside modal toolbar
    expect(modal.textContent).toContain('Copy for Google Sheets');
    const modalSvgs = modal.querySelectorAll('svg');
    expect(modalSvgs.length).toBeGreaterThanOrEqual(4);
  });

  it('renders interactive BOM tree panel in RaccoDeck workbench', () => {
    const container = document.createElement('div');
    document.body.innerHTML = `
      <div id="div__title">Item : Turbine Hub</div>
      <table id="member_splits">
        <tr id="member_row_1">
          <td data-label="Item">Blade Fan 300</td>
          <td data-label="Quantity">6</td>
        </tr>
      </table>
    `;

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    const context = {
      url: 'https://td3050000.app.netsuite.com/app/common/item/item.nl?id=777',
      uiAdapter: {
        contentDocument: document,
        hostDocument: document,
      } as any,
    };

    renderRecursiveBomTreePanel(container, context, helpers);

    expect(container.textContent).toContain('BOM Hierarchy: Turbine Hub');
    expect(container.textContent).toContain('Blade Fan 300');
    expect(container.textContent).toContain('Qty: 6');
    expect(container.textContent).toContain('Copy for Google Sheets');
    expect(helpers.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'warning' }),
    );
  });
});
