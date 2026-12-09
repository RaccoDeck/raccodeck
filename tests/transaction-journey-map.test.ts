// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { claimOverlay, disposeOverlayRuntime, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { transactionJourneyMapManifest } from '../src/modules/transaction-journey-map/module.manifest';
import {
  buildLightweightTransactionJourneyReport,
  buildTransactionJourneyReport,
  cleanupTransactionJourneyMap,
  collectTransactionJourneyLinks,
  detectTransactionFlowType,
  getFilteredStagesForFlow,
  inferRecordTypeFromText,
  inferTransactionRecordFromUrl,
  isTransactionJourneyPage,
  isTransactionJourneyUnavailableNotice,
  mergeTransactionJourneySearchResult,
  ORDER_TO_CASH_STAGES,
  PROCURE_TO_PAY_STAGES,
  renderTransactionJourneyMap,
  serializeTransactionJourneyMarkdown,
  sortTransactionsForDeletion,
  TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT,
  TRANSACTION_JOURNEY_LINK_LIMIT,
} from '../src/modules/transaction-journey-map/module.entry';

const SALES_ORDER_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
const PURCHASE_ORDER_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/purchord.nl?id=7707';

function mountDetailsFixture() {
  const view = new Window({ url: SALES_ORDER_URL });
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = '<span id="tranid">SO6606</span>';
  const report = buildTransactionJourneyReport(doc, SALES_ORDER_URL);
  const host = renderTransactionJourneyMap(doc, report, { currentUrl: SALES_ORDER_URL });
  const button = (label: string, root: ParentNode = host) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(node => node.textContent === label)!;
  const opener = button('Details');
  const status = host.querySelector<HTMLElement>('[role="status"]')!;
  const priorNodes = Array.from(status.childNodes);
  const open = () => { opener.focus(); opener.click(); return doc.getElementById('nsp-transaction-journey-map-details')!; };
  const escape = (target: Element = doc.activeElement!) => {
    const event = new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    target.dispatchEvent(event as unknown as Event);
    return event;
  };
  return { view, doc, report, host, button, opener, status, priorNodes, open, escape };
}

describe('Journey Details dismissal', () => {
  const fixtures: ReturnType<typeof mountDetailsFixture>[] = [];
  const setup = () => { const fixture = mountDetailsFixture(); fixtures.push(fixture); return fixture; };
  afterEach(() => { for (const fixture of fixtures.splice(0)) { cleanupTransactionJourneyMap(fixture.doc); disposeOverlayRuntime(fixture.doc); fixture.view.close(); } });

  it('focuses the safe Close control on open', () => {
    const f = setup(); const panel = f.open();
    expect(f.doc.activeElement).toBe(f.button('Close', panel));
  });

  it.each(['Close', 'Escape'])('restores evidence nodes and opener after %s', method => {
    const f = setup(); const panel = f.open();
    if (method === 'Close') f.button('Close', panel).click(); else expect(f.escape().defaultPrevented).toBe(true);
    expect(panel.isConnected).toBe(false);
    expect(Array.from(f.status.childNodes)).toEqual(f.priorNodes);
    expect(f.status.firstChild).toBe(f.priorNodes[0]);
    expect(f.doc.activeElement).toBe(f.opener);
  });

  it.each(['Newer async evidence', 'Details panel opened.'])('does not overwrite a newer status node when closing: %s', text => {
    const f = setup(); const panel = f.open(); f.status.textContent = text;
    const newerNode = f.status.firstChild;
    f.button('Close', panel).click();
    expect(f.status.textContent).toBe(text);
    expect(f.status.firstChild).toBe(newerNode);
  });

  it.each(['modal', 'later nonmodal', 'higher nonmodal'])('leaves Details open when a %s consumes the same Escape', kind => {
    const f = setup(); const panel = f.open();
    const peer = claimOverlay({ document: f.doc, owner: 'test-peer', slot: 'peer', layer: kind === 'modal' ? OVERLAY_LAYER.modal : OVERLAY_LAYER.overlay, depth: kind === 'higher nonmodal' ? 1 : 0, onRequestClose: () => peer.release() });
    const consumePeer = (event: KeyboardEvent) => { if (peer.consumeEscape(event)) { event.preventDefault(); peer.release(); } };
    f.doc.addEventListener('keydown', consumePeer, true);
    f.escape(kind === 'modal' ? peer.host : panel);
    expect(peer.released).toBe(true); expect(panel.isConnected).toBe(true);
    f.doc.removeEventListener('keydown', consumePeer, true);
    expect(f.escape(panel).defaultPrevented).toBe(true); expect(panel.isConnected).toBe(false);
  });

  it('does not steal focus from a peer during cleanup', () => {
    const f = setup(); f.open(); const peer = f.doc.createElement('button'); f.doc.body.append(peer); peer.focus();
    cleanupTransactionJourneyMap(f.doc); cleanupTransactionJourneyMap(f.doc);
    expect(f.doc.activeElement).toBe(peer); expect(f.doc.querySelector('[data-nsp-overlay-owner="transaction-journey-map"]')).toBeNull();
    expect(f.escape(peer).defaultPrevented).toBe(false);
  });

  it('closes from the opener and respects an already prevented Escape', () => {
    const f = setup(); const panel = f.open();
    const prevented = new f.view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    prevented.preventDefault(); panel.dispatchEvent(prevented as unknown as Event);
    expect(panel.isConnected).toBe(true);
    f.opener.focus();
    expect(f.escape(f.opener).defaultPrevented).toBe(true);
    expect(panel.isConnected).toBe(false);
    expect(f.doc.activeElement).toBe(f.opener);
  });

  it('does not steal peer focus on Close or modal focus on opening', () => {
    const f = setup(); const panel = f.open();
    const peer = f.doc.createElement('button'); f.doc.body.append(peer); peer.focus();
    f.button('Close', panel).click(); expect(f.doc.activeElement).toBe(peer);
    const modal = claimOverlay({ document: f.doc, owner: 'test-modal', slot: 'modal', layer: OVERLAY_LAYER.modal });
    const modalControl = f.doc.createElement('button'); modal.host.append(modalControl); modalControl.focus();
    f.opener.click(); expect(f.doc.activeElement).toBe(modalControl);
    const opened = f.doc.getElementById('nsp-transaction-journey-map-details')!;
    f.button('Close', opened).click(); expect(f.doc.activeElement).toBe(modalControl);
    modal.release();
  });

  it('cleans an open session when the ribbon is replaced', () => {
    const f = setup(); const panel = f.open();
    renderTransactionJourneyMap(f.doc, f.report, { currentUrl: SALES_ORDER_URL });
    expect(panel.isConnected).toBe(false);
    expect(f.doc.querySelector('[data-nsp-overlay-owner="transaction-journey-map"]')).toBeNull();
    const newOpener = Array.from(f.doc.querySelectorAll<HTMLButtonElement>('button')).find(node => node.textContent === 'Details')!;
    expect(f.escape(newOpener).defaultPrevented).toBe(false);
    newOpener.click();
    const currentPanel = f.doc.getElementById('nsp-transaction-journey-map-details');
    f.opener.click();
    expect(f.doc.getElementById('nsp-transaction-journey-map-details')).toBe(currentPanel);
  });

  it.each(['removed opener', 'replaced opener', 'new document root', 'new URL'])('avoids restoring stale focus after %s', change => {
    const f = setup(); const panel = f.open(); const focus = vi.spyOn(f.opener, 'focus');
    if (change === 'removed opener') f.opener.remove();
    if (change === 'replaced opener') f.opener.replaceWith(f.opener.cloneNode(true));
    if (change === 'new document root') {
      const replacement = f.doc.documentElement.cloneNode(true);
      f.doc.documentElement.remove(); f.doc.append(replacement);
    }
    if (change === 'new URL') f.view.happyDOM.setURL(SALES_ORDER_URL.replace('6606', '6607'));
    f.button('Close', panel).click(); expect(focus).not.toHaveBeenCalled();
  });

  it('releases repeated, collapsed and replaced sessions without orphan Escape handlers', () => {
    const f = setup();
    for (let i = 0; i < 3; i++) { const panel = f.open(); f.escape(); expect(panel.isConnected).toBe(false); }
    const oldPanel = f.open(); const newPanel = f.open(); expect(oldPanel.isConnected).toBe(false);
    f.button('Close', oldPanel).click(); expect(newPanel.isConnected).toBe(true);
    f.button('Close', newPanel).click(); expect(Array.from(f.status.childNodes)).toEqual(f.priorNodes);
    const collapsedPanel = f.open();
    f.button('Collapse').click(); expect(collapsedPanel.isConnected).toBe(false);
    expect(f.escape(f.host).defaultPrevented).toBe(false);
    renderTransactionJourneyMap(f.doc, f.report, { currentUrl: SALES_ORDER_URL });
    expect(f.doc.querySelector('[data-nsp-overlay-owner="transaction-journey-map"]')).toBeNull();
  });

  it('does not announce opening after the overlay runtime was disposed', () => {
    const f = setup(); disposeOverlayRuntime(f.doc); f.open();
    expect(f.doc.getElementById('nsp-transaction-journey-map-details')).toBeNull();
    expect(Array.from(f.status.childNodes)).toEqual(f.priorNodes);
  });

  it('does not open from an old ribbon after the document URL changes', () => {
    const f = setup();
    f.view.happyDOM.setURL(SALES_ORDER_URL.replace('6606', '6607'));
    f.opener.click();
    expect(f.doc.getElementById('nsp-transaction-journey-map-details')).toBeNull();
    expect(Array.from(f.status.childNodes)).toEqual(f.priorNodes);
  });
});

describe('transaction-journey-map', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    cleanupTransactionJourneyMap(document);
    document.documentElement.innerHTML = '';
  });

  it('ships default-off with configurable settings', () => {
    expect(transactionJourneyMapManifest).toMatchObject({
      defaultEnabled: false,
      id: 'transaction-journey-map',
      riskLevel: 'destructive',
      runtime: 'content',
      surface: 'inline',
      type: 'auto',
      version: '0.4.0',
    });
    expect(transactionJourneyMapManifest.settings?.length).toBe(17);
  });

  it('detects transaction record types from NetSuite transaction URLs', () => {
    expect(inferTransactionRecordFromUrl(SALES_ORDER_URL)).toMatchObject({
      recordId: '6606',
      recordType: 'salesorder',
    });
    expect(
      inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/itemship.nl?id=12'),
    ).toMatchObject({ recordType: 'itemfulfillment' });
    expect(
      inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=13'),
    ).toMatchObject({ recordType: 'customerpayment' });
  });

  it('requires a concrete transaction id before rendering on transaction URLs', () => {
    expect(isTransactionJourneyPage(SALES_ORDER_URL)).toBe(true);
    expect(isTransactionJourneyPage('https://td3050000.app.netsuite.com/app/accounting/transactions/opportunity.nl')).toBe(false);
    expect(isTransactionJourneyPage('https://td3050000.app.netsuite.com/app/accounting/transactions/cashsale.nl')).toBe(false);
  });

  it.each([
    'http://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    'https://example.com/app/accounting/transactions/salesord.nl?id=6606',
    'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=0',
    'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=abc',
    'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&e=T',
    'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&e=true',
  ])('rejects an unsafe or non-view transaction target: %s', (url) => {
    expect(isTransactionJourneyPage(url)).toBe(false);
    expect(inferTransactionRecordFromUrl(url)).not.toHaveProperty('recordId');
  });

  it('supports the canonical NetSuite opportunity file alias', () => {
    expect(inferTransactionRecordFromUrl(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/opprtnty.nl?id=11',
    )).toMatchObject({ recordId: '11', recordType: 'opportunity' });
  });

  it('builds a Sales Order-centered flow from visible upstream and downstream links', () => {
    document.body.innerHTML = `
      <span id="tranid_fs_lbl">Document Number</span><span id="tranid">SO6606</span>
      <span id="status_fs_lbl">Status</span><span id="status">Pending Fulfillment</span>
      <span id="createdfrom_fs_lbl">Created From</span>
      <span id="createdfrom"><a href="/app/accounting/transactions/estimate.nl?id=22">Estimate #EST22</a></span>
      <a href="/app/accounting/transactions/opportunity.nl?id=11">Opportunity #OPP11</a>
      <a href="/app/accounting/transactions/itemship.nl?id=33">Item Fulfillment #IF33</a>
      <a href="/app/accounting/transactions/custinvc.nl?id=44">Invoice #INV44</a>
      <a href="/app/accounting/transactions/custpymt.nl?id=55">Customer Payment #PAY55</a>
      <a href="/app/accounting/transactions/custcred.nl?id=66">Credit Memo #CM66</a>
      <a href="https://example.com/app/accounting/transactions/custinvc.nl?id=999">External Invoice</a>
    `;

    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
      currentRecord: {
        ok: true,
        data: {
          fields: [
            { id: 'tranid', text: 'SO6606', value: 'SO6606' },
            { id: 'status', text: 'Pending Fulfillment', value: 'Pending Fulfillment' },
          ],
          id: '6606',
          sublists: [],
          type: 'salesorder',
        },
      },
      now: '2026-05-19T12:00:00.000Z',
    });

    expect(report.current).toMatchObject({
      recordId: '6606',
      recordType: 'salesorder',
      statusText: 'Pending Fulfillment',
      tranId: 'SO6606',
    });
    expect(report.stages.map((stage) => [stage.id, stage.status])).toEqual([
      ['opportunity', 'observed'],
      ['estimate', 'observed'],
      ['salesorder', 'current'],
      ['fulfillment', 'observed'],
      ['invoice', 'observed'],
      ['payment', 'observed'],
      ['application', 'observed'],
    ]);
    expect(report.links.map((link) => link.recordType)).toEqual([
      'opportunity',
      'estimate',
      'itemfulfillment',
      'invoice',
      'customerpayment',
      'creditmemo',
    ]);
    expect(report.links.some((link) => link.url.includes('example.com'))).toBe(false);
    expect(report.enrichment.status).toBe('not-run');
  });

  it('marks partial Sales Order journeys as expected-missing instead of errors', () => {
    document.body.innerHTML = '<span id="tranid_fs_lbl">Document Number</span><span id="tranid">SO6606</span>';

    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });

    expect(report.warnings).toEqual([]);
    expect(report.stages.find((stage) => stage.id === 'salesorder')?.status).toBe('current');
    expect(report.stages.find((stage) => stage.id === 'estimate')?.status).toBe('expected-missing');
    expect(report.stages.find((stage) => stage.id === 'invoice')?.status).toBe('expected-missing');
  });

  it('detects NetSuite Notice pages where the transaction record is unavailable', () => {
    document.title = 'Notice';
    document.body.innerHTML = 'Notice That record does not exist.';

    expect(isTransactionJourneyUnavailableNotice(document)).toBe(true);

    document.title = 'Invoice';
    document.body.innerHTML = '<span id="tranid">INV001</span>';

    expect(isTransactionJourneyUnavailableNotice(document)).toBe(false);
  });

  it('treats generic NetSuite Notice documents as unavailable transaction surfaces', () => {
    document.title = 'Notice';
    document.body.innerHTML = 'Notice Go Back';

    expect(isTransactionJourneyUnavailableNotice(document)).toBe(true);
  });

  it('treats Cash Sale as a compressed Order-to-Cash flow', () => {
    const report = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/cashsale.nl?id=44',
      { now: '2026-05-19T12:00:00.000Z' },
    );

    expect(report.current.recordType).toBe('cashsale');
    expect(report.stages.find((stage) => stage.id === 'salesorder')?.status).toBe('current');
    expect(report.stages.find((stage) => stage.id === 'invoice')?.status).toBe('not-applicable');
    expect(report.stages.find((stage) => stage.id === 'payment')?.status).toBe('not-applicable');
    expect(report.warnings.join(' ')).toContain('compressed Order-to-Cash');
  });

  it('filters visible links to same-origin NetSuite transaction links only', () => {
    document.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001">Invoice 1001</a>
      <a href="https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312">Customer ACME</a>
      <a href="https://example.com/app/accounting/transactions/custinvc.nl?id=9999">Cross-origin fake transaction</a>
      <a href="/app/accounting/transactions/salesord.nl?id=6606">Current Sales Order</a>
      <a href="/app/accounting/transactions/salesord.nl?id=6606#quickfind">Current Sales Order quickfind</a>
      <a href="/app/accounting/transactions/salesord.nl?id=6606&whence=">Current Sales Order with whence</a>
    `;

    const links = collectTransactionJourneyLinks(document, SALES_ORDER_URL);

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ recordType: 'invoice', stageId: 'invoice' });
  });

  it('excludes hidden and RaccoDeck-owned links while minimizing accepted URLs', () => {
    document.body.innerHTML = `
      <a hidden href="/app/accounting/transactions/custinvc.nl?id=1">Hidden invoice</a>
      <div style="display:none"><a href="/app/accounting/transactions/custinvc.nl?id=2">Ancestor hidden</a></div>
      <div id="nsp-foreign-module"><a href="/app/accounting/transactions/custinvc.nl?id=3">Owned link</a></div>
      <a aria-label="Invoice 4" href="/app/accounting/transactions/custinvc.nl?id=4&amp;whence=%2Fsecret&amp;token=abc#private"></a>
    `;

    expect(collectTransactionJourneyLinks(document, SALES_ORDER_URL)).toEqual([expect.objectContaining({
      recordId: '4',
      text: 'Invoice 4',
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=4',
    })]);
  });

  it('bounds visible-link discovery and reports capture truncation', () => {
    document.body.innerHTML = Array.from(
      { length: TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT + 25 },
      (_, index) => `<a href="/app/accounting/transactions/custinvc.nl?id=${index + 1}">Invoice ${index + 1}</a>`,
    ).join('');

    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
      now: '2026-05-19T12:00:00.000Z',
    });

    expect(report.links).toHaveLength(TRANSACTION_JOURNEY_LINK_LIMIT);
    expect(report.capture).toMatchObject({
      linkCandidatesCaptured: TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT,
      linkCandidatesTotal: TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT + 25,
      linksCaptured: TRANSACTION_JOURNEY_LINK_LIMIT,
      truncated: true,
    });
  });

  it('ignores current-record evidence when the bridge identity does not match the URL', () => {
    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
      currentRecord: {
        fields: [{ id: 'tranid', text: 'INV999', value: 'INV999' }],
        id: '999',
        sublists: [],
        type: 'invoice',
      },
      now: '2026-05-19T12:00:00.000Z',
    });

    expect(report.current).toMatchObject({ recordId: '6606', recordType: 'salesorder' });
    expect(report.current.tranId).toBeUndefined();
    expect(report.evidence.some((item) => item.source === 'currentRecord')).toBe(false);
    expect(report.warnings).toContain('N/currentRecord returned a different transaction identity; its evidence was ignored.');
  });

  it('serializes Markdown with current stage and visible primary links', () => {
    document.body.innerHTML = '<a href="/app/accounting/transactions/custinvc.nl?id=44">Invoice #INV44</a>';
    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
      currentRecord: { fields: [{ id: 'tranid', text: 'SO6606', value: 'SO6606' }], id: '6606', sublists: [], type: 'salesorder' },
      now: '2026-05-19T12:00:00.000Z',
    });

    const markdown = serializeTransactionJourneyMarkdown(report);

    expect(markdown).toContain('# Transaction Journey');
    expect(markdown).toContain('| Sales Order / Cash Sale | current | 1 |');
    expect(markdown).toContain('[Invoice #INV44](https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=44)');
    expect(markdown).toContain('does not run SuiteQL');
  });

  it('mounts details in the shared overlay portal and releases it during cleanup', () => {
    document.body.innerHTML = '<a href="/app/accounting/transactions/custinvc.nl?id=44">Invoice #INV44</a>';
    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });

    const host = renderTransactionJourneyMap(document, report, { currentUrl: SALES_ORDER_URL });
    Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Details')
      ?.click();

    expect(document.getElementById('nsp-transaction-journey-map')).not.toBeNull();
    expect(document.getElementById('nsp-transaction-journey-map-style')).not.toBeNull();
    const details = document.getElementById('nsp-transaction-journey-map-details');
    const overlayHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="transaction-journey-map"][data-nsp-overlay-slot="details"]',
    );
    expect(details).not.toBeNull();
    expect(overlayHost?.contains(details)).toBe(true);
    expect(overlayHost?.dataset.nspOverlayLayer).toBe('overlay');
    expect(document.querySelectorAll('[data-nsp-overlay-owner="transaction-journey-map"]')).toHaveLength(1);
    expect(details?.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');

    cleanupTransactionJourneyMap(document);

    expect(document.getElementById('nsp-transaction-journey-map')).toBeNull();
    expect(document.getElementById('nsp-transaction-journey-map-style')).toBeNull();
    expect(document.getElementById('nsp-transaction-journey-map-details')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner="transaction-journey-map"]')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('uses Created From transaction hrefs before warning about unknown text', () => {
    document.body.innerHTML = `
      <span id="createdfrom_fs_lbl">Created From</span>
      <span id="createdfrom"><a href="/app/accounting/transactions/salesord.nl?id=6606">INVVSL45019 source</a></span>
    `;

    const report = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=45019',
      { now: '2026-05-19T12:00:00.000Z' },
    );

    expect(report.warnings.join(' ')).not.toContain('Created From was visible but its transaction type could not be inferred');
    expect(report.stages.find((stage) => stage.id === 'salesorder')?.status).toBe('observed');
    expect(report.links[0]).toMatchObject({ recordId: '6606', recordType: 'salesorder' });
    expect(report.evidence.some((item) => item.source === 'dom-field' && item.recordType === 'salesorder')).toBe(true);
  });

  it('merges explicit read-only search results into the journey', () => {
    const base = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=45019',
      { now: '2026-05-19T12:00:00.000Z' },
    );

    const enriched = mergeTransactionJourneySearchResult(base, {
      current: {
        recordId: '45019',
        recordType: 'invoice',
        relationship: 'current',
        statusText: 'Paid In Full',
        tranId: 'INVVSL45019',
      },
      relatedTransactions: [
        {
          recordId: '6606',
          recordType: 'salesorder',
          relationship: 'created-from',
          text: 'Sales Order SO6606',
          tranId: 'SO6606',
          url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
        },
        {
          recordId: '15003',
          recordType: 'itemfulfillment',
          relationship: 'created-from-source',
          source: 'N/query',
          text: 'Item Fulfillment IF0000273',
          tranId: 'IF0000273',
          url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/itemship.nl?id=15003',
        },
        {
          recordId: '7710',
          recordType: 'customerpayment',
          relationship: 'applied-to-current',
          source: 'N/search',
          text: 'Customer Payment PAY7710',
          tranId: 'PAY7710',
          url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=7710',
        },
      ],
      warnings: [],
    });

    expect(enriched.current).toMatchObject({ statusText: 'Paid In Full', tranId: 'INVVSL45019' });
    expect(enriched.enrichment.status).toBe('search-ok');
    expect(enriched.stages.find((stage) => stage.id === 'salesorder')?.status).toBe('observed');
    expect(enriched.stages.find((stage) => stage.id === 'fulfillment')?.status).toBe('observed');
    expect(enriched.stages.find((stage) => stage.id === 'payment')?.status).toBe('observed');
    expect(enriched.evidence.some((item) => item.source === 'read-search' && item.recordType === 'customerpayment')).toBe(true);
    expect(enriched.evidence.some((item) => item.source === 'read-query' && item.recordType === 'itemfulfillment')).toBe(true);
  });

  it('clears stale Created From inference warnings after read-only search resolves the source transaction', () => {
    document.body.innerHTML = `
      <span id="createdfrom_fs_lbl">Created From</span>
      <span id="createdfrom">IN00351 source</span>
    `;
    const base = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=15004',
      { now: '2026-05-19T12:00:00.000Z' },
    );

    expect(base.warnings.join(' ')).toContain('Created From was visible but its transaction type could not be inferred');

    const enriched = mergeTransactionJourneySearchResult(base, {
      current: {
        recordId: '15004',
        recordType: 'invoice',
        relationship: 'current',
        tranId: 'IN00351',
      },
      relatedTransactions: [
        {
          recordId: '6603',
          recordType: 'salesorder',
          relationship: 'created-from',
          text: 'Sales Order #SO0000330',
          tranId: 'SO0000330',
          url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6603',
        },
      ],
      warnings: [],
    });

    expect(enriched.warnings.join(' ')).not.toContain('Created From was visible but its transaction type could not be inferred');
    expect(enriched.stages.find((stage) => stage.id === 'salesorder')?.status).toBe('observed');
  });

  it('keeps read-only enrichment partial when N/query or N/search returns warnings', () => {
    document.body.innerHTML = `
      <span id="createdfrom_fs_lbl">Created From</span>
      <span id="createdfrom">IN00351 source</span>
    `;
    const base = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=15004',
      { now: '2026-05-19T12:00:00.000Z' },
    );

    const enriched = mergeTransactionJourneySearchResult(base, {
      current: {
        recordId: '15004',
        recordType: 'invoice',
        relationship: 'current',
        tranId: 'IN00351',
      },
      relatedTransactions: [
        {
          recordId: '6603',
          recordType: 'salesorder',
          relationship: 'created-from',
          source: 'N/query',
          text: 'Sales Order #SO0000330',
          tranId: 'SO0000330',
          url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6603',
        },
      ],
      warnings: ['N/search fallback unavailable: permission denied'],
    });

    expect(enriched.enrichment.status).toBe('search-partial');
    expect(enriched.warnings.join(' ')).not.toContain('Created From was visible but its transaction type could not be inferred');
    expect(enriched.warnings).toContain('N/search fallback unavailable: permission denied');
  });

  it('renders a dynamic pipeline summary instead of raw internal statuses', () => {
    document.body.innerHTML = '<a href="/app/accounting/transactions/salesord.nl?id=6606">Sales Order #SO6606</a>';
    const report = buildTransactionJourneyReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=45019',
      {
        currentRecord: {
          ok: false,
          error: 'Page bridge timed out.',
        },
        now: '2026-05-19T12:00:00.000Z',
      },
    );

    const host = renderTransactionJourneyMap(document, report, {
      currentUrl: 'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=45019',
    });

    expect(host.textContent).toContain('Invoice - 1 visible relation (1 upstream, 0 downstream)');
    expect(host.querySelector<HTMLElement>('[data-stage-id="salesorder"]')?.textContent).toContain('1 visible link');
    expect(host.querySelector<HTMLElement>('[data-stage-id="invoice"]')?.textContent).toContain('Current transaction');
    expect(host.textContent).toContain('Not visible yet');
    expect(host.textContent).toContain('Current record bridge timed out; using visible page evidence.');
    expect(host.textContent).not.toContain('expected-missing');
  });

  it('sets refresh busy state before rebuilding visible evidence', async () => {
    const initial = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });
    let resolveReport: (report: ReturnType<typeof buildTransactionJourneyReport>) => void = () => undefined;
    const refreshPromise = new Promise<ReturnType<typeof buildTransactionJourneyReport>>((resolve) => {
      resolveReport = resolve;
    });

    const host = renderTransactionJourneyMap(document, initial, {
      currentUrl: SALES_ORDER_URL,
      loadReport: () => refreshPromise,
    });
    const refreshButton = host.querySelector<HTMLButtonElement>('button')!;

    refreshButton.click();

    expect(refreshButton.disabled).toBe(true);
    expect(refreshButton.getAttribute('aria-busy')).toBe('true');
    expect(host.getAttribute('aria-busy')).toBe('true');
    expect(host.textContent).toContain('Refreshing visible evidence');

    resolveReport(buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:01:00.000Z' }));
    await refreshPromise;
    await Promise.resolve();

    expect(document.getElementById('nsp-transaction-journey-map')).not.toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('prevents a refresh while an explicit relationship read is in flight', async () => {
    const bridge = await import('../src/core/page-bridge/page-bridge');
    let resolveSearch: (value: Awaited<ReturnType<typeof bridge.runTransactionJourneySearch>>) => void = () => undefined;
    const searchPromise = new Promise<Awaited<ReturnType<typeof bridge.runTransactionJourneySearch>>>((resolve) => {
      resolveSearch = resolve;
    });
    vi.spyOn(bridge, 'runTransactionJourneySearch').mockReturnValue(searchPromise);
    const loadReport = vi.fn(async () => buildTransactionJourneyReport(document, SALES_ORDER_URL));
    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });
    const host = renderTransactionJourneyMap(document, report, { currentUrl: SALES_ORDER_URL, loadReport });
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
    const refresh = buttons.find((button) => button.textContent === 'Refresh visible evidence')!;
    const read = buttons.find((button) => button.textContent === 'Read related txns')!;

    read.click();
    refresh.click();

    expect(read.getAttribute('aria-busy')).toBe('true');
    expect(read.disabled).toBe(true);
    expect(refresh.disabled).toBe(true);
    expect(loadReport).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Searching related transactions read-only');

    resolveSearch({
      ok: true,
      data: {
        current: {
          recordId: '6606',
          recordType: 'salesorder',
          relationship: 'current',
          url: SALES_ORDER_URL,
        },
        relatedTransactions: [],
        warnings: [],
      },
    });
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
  });

  it('removes stale UI instead of rendering a refresh result after navigation', async () => {
    (window as any).happyDOM?.setURL(SALES_ORDER_URL);
    let resolveReport: (report: ReturnType<typeof buildTransactionJourneyReport>) => void = () => undefined;
    const refreshPromise = new Promise<ReturnType<typeof buildTransactionJourneyReport>>((resolve) => {
      resolveReport = resolve;
    });
    const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });
    const host = renderTransactionJourneyMap(document, report, {
      currentUrl: SALES_ORDER_URL,
      loadReport: () => refreshPromise,
    });

    host.querySelector<HTMLButtonElement>('button')?.click();
    (window as any).happyDOM?.setURL(SALES_ORDER_URL.replace('id=6606', 'id=6607'));
    resolveReport(buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:01:00.000Z' }));

    await vi.waitFor(() => expect(document.getElementById('nsp-transaction-journey-map')).toBeNull());
    (window as any).happyDOM?.setURL('https://example.test/');
  });

  it('restores copy buttons when clipboard writes hang', async () => {
    vi.useFakeTimers();
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(() => new Promise<void>(() => undefined)),
      },
    });

    try {
      const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });
      const host = renderTransactionJourneyMap(document, report, { currentUrl: SALES_ORDER_URL });
      const copyJson = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Copy JSON');

      expect(copyJson).toBeTruthy();
      copyJson?.click();

      expect(copyJson?.disabled).toBe(true);
      expect(copyJson?.getAttribute('aria-busy')).toBe('true');

      await vi.advanceTimersByTimeAsync(2500);
      await Promise.resolve();

      expect(copyJson?.disabled).toBe(false);
      expect(copyJson?.getAttribute('aria-busy')).toBe('false');
      expect(host.textContent).toContain('Unable to copy JSON; clipboard permission is unavailable.');
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  it('uses a removable selection fallback when the Clipboard API is unavailable', async () => {
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => true),
    });

    try {
      const report = buildTransactionJourneyReport(document, SALES_ORDER_URL, { now: '2026-05-19T12:00:00.000Z' });
      const host = renderTransactionJourneyMap(document, report, { currentUrl: SALES_ORDER_URL });
      const copyJson = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Copy JSON')!;

      copyJson.click();
      copyJson.click();
      await Promise.resolve();
      await Promise.resolve();

      expect(document.execCommand).toHaveBeenCalledTimes(1);
      expect(document.querySelector('textarea[readonly]')).toBeNull();
      expect(copyJson.disabled).toBe(false);
      expect(host.textContent).toContain('JSON copied.');
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard });
    }
  });

  describe('Procure-to-Pay (P2P / PTP) flow and strengthened Order-to-Cash (O2C)', () => {
    it('detects all standard P2P transaction URLs and record types', () => {
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/purchreq.nl?id=101')).toMatchObject({
        recordId: '101',
        recordType: 'purchaserequisition',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/purchord.nl?id=102')).toMatchObject({
        recordId: '102',
        recordType: 'purchaseorder',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/itemrcpt.nl?id=103')).toMatchObject({
        recordId: '103',
        recordType: 'itemreceipt',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/vendbill.nl?id=104')).toMatchObject({
        recordId: '104',
        recordType: 'vendorbill',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/vendpymt.nl?id=105')).toMatchObject({
        recordId: '105',
        recordType: 'vendorpayment',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/vendcred.nl?id=106')).toMatchObject({
        recordId: '106',
        recordType: 'vendorcredit',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/vendauth.nl?id=107')).toMatchObject({
        recordId: '107',
        recordType: 'vendorreturnauthorization',
      });
    });

    it('detects extended O2C return and refund record types', () => {
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/rtnauth.nl?id=201')).toMatchObject({
        recordId: '201',
        recordType: 'returnauthorization',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/custrfnd.nl?id=202')).toMatchObject({
        recordId: '202',
        recordType: 'customerrefund',
      });
      expect(inferTransactionRecordFromUrl('https://td3050000.app.netsuite.com/app/accounting/transactions/cashrfnd.nl?id=203')).toMatchObject({
        recordId: '203',
        recordType: 'cashrefund',
      });
    });

    it('identifies flow types accurately via detectTransactionFlowType', () => {
      expect(detectTransactionFlowType('purchaserequisition')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('purchord')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('purchaseorder')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('itemreceipt')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('vendorbill')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('vendorpayment')).toBe('procure-to-pay');
      expect(detectTransactionFlowType('vendorcredit')).toBe('procure-to-pay');

      expect(detectTransactionFlowType('opportunity')).toBe('order-to-cash');
      expect(detectTransactionFlowType('estimate')).toBe('order-to-cash');
      expect(detectTransactionFlowType('salesorder')).toBe('order-to-cash');
      expect(detectTransactionFlowType('cashsale')).toBe('order-to-cash');
      expect(detectTransactionFlowType('itemfulfillment')).toBe('order-to-cash');
      expect(detectTransactionFlowType('invoice')).toBe('order-to-cash');
      expect(detectTransactionFlowType('customerpayment')).toBe('order-to-cash');
      expect(detectTransactionFlowType('creditmemo')).toBe('order-to-cash');
      expect(detectTransactionFlowType('returnauthorization')).toBe('order-to-cash');
    });

    it('infers record types from various text expressions and labels', () => {
      expect(inferRecordTypeFromText('Purchase Order #PO-9001')).toBe('purchaseorder');
      expect(inferRecordTypeFromText('Item Receipt for PO-9001')).toBe('itemreceipt');
      expect(inferRecordTypeFromText('Vendor Bill #VB-101')).toBe('vendorbill');
      expect(inferRecordTypeFromText('Bill Payment Reference')).toBe('vendorpayment');
      expect(inferRecordTypeFromText('Requisition #PR-55')).toBe('purchaserequisition');
      expect(inferRecordTypeFromText('Vendor Return Authorization')).toBe('vendorreturnauthorization');
      expect(inferRecordTypeFromText('Vendor Credit #VC-09')).toBe('vendorcredit');

      expect(inferRecordTypeFromText('Sales Order #SO-101')).toBe('salesorder');
      expect(inferRecordTypeFromText('Quote #QT-202')).toBe('estimate');
      expect(inferRecordTypeFromText('Invoice #INV-303')).toBe('invoice');
      expect(inferRecordTypeFromText('Return Authorization #RMA-404')).toBe('returnauthorization');
      expect(inferRecordTypeFromText('Customer Refund #CR-505')).toBe('customerrefund');
    });

    it('builds a Purchase Order-centered P2P report with upstream and downstream links', () => {
      document.body.innerHTML = `
        <span id="tranid_fs_lbl">PO Number</span><span id="tranid">PO7707</span>
        <span id="status_fs_lbl">Status</span><span id="status">Pending Receipt</span>
        <span id="entity_fs_lbl">Vendor</span><span id="entity">Acme Supplies LLC</span>
        <span id="createdfrom_fs_lbl">Created From</span>
        <span id="createdfrom"><a href="/app/accounting/transactions/purchreq.nl?id=101">Requisition #PR101</a></span>
        <a href="/app/accounting/transactions/itemrcpt.nl?id=202">Item Receipt #IR202</a>
        <a href="/app/accounting/transactions/vendbill.nl?id=303">Vendor Bill #VB303</a>
        <a href="/app/accounting/transactions/vendpymt.nl?id=404">Bill Payment #BP404</a>
        <a href="/app/accounting/transactions/vendcred.nl?id=505">Vendor Credit #VC505</a>
      `;

      const report = buildTransactionJourneyReport(document, PURCHASE_ORDER_URL, {
        currentRecord: {
          ok: true,
          data: {
            fields: [
              { id: 'tranid', text: 'PO7707', value: 'PO7707' },
              { id: 'status', text: 'Pending Receipt', value: 'Pending Receipt' },
              { id: 'entity', text: 'Acme Supplies LLC', value: 'Acme Supplies LLC' },
            ],
            id: '7707',
            sublists: [],
            type: 'purchaseorder',
          },
        },
        now: '2026-08-15T12:00:00.000Z',
      });

      expect(report.flowType).toBe('procure-to-pay');
      expect(report.current).toMatchObject({
        entity: 'Acme Supplies LLC',
        recordId: '7707',
        recordType: 'purchaseorder',
        statusText: 'Pending Receipt',
        tranId: 'PO7707',
      });

      expect(report.stages.map((s) => ({ id: s.id, status: s.status }))).toEqual([
        { id: 'requisition', status: 'observed' },
        { id: 'purchaseorder', status: 'current' },
        { id: 'itemreceipt', status: 'observed' },
        { id: 'vendorbill', status: 'observed' },
        { id: 'vendorpayment', status: 'observed' },
        { id: 'vendorcredit', status: 'observed' },
      ]);

      const markdown = serializeTransactionJourneyMarkdown(report);
      expect(markdown).toContain('# Transaction Journey');
      expect(markdown).toContain('- Flow: Procure-to-Pay');
      expect(markdown).toContain('- Current: purchaseorder PO7707');
      expect(markdown).toContain('| Purchase Order | current | 1 |');
      expect(markdown).toContain('| Item Receipt | observed | 1 | [Item Receipt #IR202]');
      expect(markdown).toContain('| Vendor Bill | observed | 1 | [Vendor Bill #VB303]');
    });

    it('renders P2P host with proper theme overrides in CSS', () => {
      const report = buildTransactionJourneyReport(document, PURCHASE_ORDER_URL, {
        now: '2026-08-15T12:00:00.000Z',
      });
      const host = renderTransactionJourneyMap(document, report, { currentUrl: PURCHASE_ORDER_URL });

      expect(host.textContent).toContain('Transaction Journey (Procure-to-Pay)');
      expect(host.textContent).toContain('[P2P]');

      const style = document.getElementById('nsp-transaction-journey-map-style');
      expect(style).toBeTruthy();
      const css = style?.textContent ?? '';
      expect(css).toContain('1. Base / Common Styles');
      expect(css).toContain('2. Classic NetSuite Theme');
      expect(css).toContain('3. Redwood NetSuite Theme');
      expect(css).toContain('4. NetSuite Next / SuiteExperience Theme');
      expect(css).toContain('body.ns-redwood');
      expect(css).toContain('body.ns-next');
      expect(css).toContain('body.uir-classic');
    });

    it('filters stages dynamically when specific stage settings are disabled', () => {
      const allO2C = getFilteredStagesForFlow('order-to-cash', {});
      expect(allO2C.map((s) => s.id)).toEqual([
        'opportunity',
        'estimate',
        'salesorder',
        'fulfillment',
        'invoice',
        'payment',
        'application',
      ]);

      const customizedO2C = getFilteredStagesForFlow('order-to-cash', {
        o2cIncludeOpportunities: false,
        o2cIncludeEstimates: false,
      });
      expect(customizedO2C.map((s) => s.id)).toEqual([
        'salesorder',
        'fulfillment',
        'invoice',
        'payment',
        'application',
      ]);

      const customizedP2P = getFilteredStagesForFlow('procure-to-pay', {
        p2pIncludeRequisitions: false,
        p2pIncludeVendorCredits: false,
      });
      expect(customizedP2P.map((s) => s.id)).toEqual([
        'purchaseorder',
        'itemreceipt',
        'vendorbill',
        'vendorpayment',
      ]);
    });

    it('handles flow disabling via settings and skips rendering when flow is inactive', () => {
      const disabledReport = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
        settings: { enableOrderToCash: false },
      });
      expect(disabledReport.flowDisabled).toBe(true);

      const host = renderTransactionJourneyMap(document, disabledReport, { currentUrl: SALES_ORDER_URL });
      expect(host.hidden).toBe(true);
    });

    it('sorts transactions in reverse topological order for safe tree deletion', () => {
      const links = [
        { evidenceSource: 'visible-link' as const, recordId: '1', recordType: 'salesorder', stageId: 'salesorder', text: 'SO1', url: '' },
        { evidenceSource: 'visible-link' as const, recordId: '2', recordType: 'itemfulfillment', stageId: 'fulfillment', text: 'IF2', url: '' },
        { evidenceSource: 'visible-link' as const, recordId: '3', recordType: 'invoice', stageId: 'invoice', text: 'INV3', url: '' },
        { evidenceSource: 'visible-link' as const, recordId: '4', recordType: 'customerpayment', stageId: 'payment', text: 'PAY4', url: '' },
      ];

      const sorted = sortTransactionsForDeletion(links, 'order-to-cash');
      expect(sorted.map((l) => l.stageId)).toEqual([
        'payment',
        'invoice',
        'fulfillment',
        'salesorder',
      ]);
    });

    it('shows tree deletion options in details overlay only when allowTreeDeletion is true', () => {
      const safeReport = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
        settings: { allowTreeDeletion: false },
      });
      const safeHost = renderTransactionJourneyMap(document, safeReport, { currentUrl: SALES_ORDER_URL });
      const detailsBtnSafe = Array.from(safeHost?.querySelectorAll('button') ?? []).find((b) => b.textContent === 'Details');
      detailsBtnSafe?.click();

      const detailsPanelSafe = document.getElementById('nsp-transaction-journey-map-details');
      expect(detailsPanelSafe?.textContent).not.toContain('Tree Deletion (Destructive Action)');

      const deleteReport = buildTransactionJourneyReport(document, SALES_ORDER_URL, {
        settings: { allowTreeDeletion: true },
      });
      const deleteHost = renderTransactionJourneyMap(document, deleteReport, { currentUrl: SALES_ORDER_URL });
      const detailsBtnDelete = Array.from(deleteHost?.querySelectorAll('button') ?? []).find((b) => b.textContent === 'Details');
      detailsBtnDelete?.click();

      const detailsPanelDelete = document.getElementById('nsp-transaction-journey-map-details');
      expect(detailsPanelDelete?.textContent).toContain('Tree Deletion (Destructive Action)');
      expect(detailsPanelDelete?.textContent).toContain('Delete Selected Transactions');
    });

    it('builds a zero-footprint lightweight report for lazy initialization', () => {
      document.body.innerHTML = `
        <span id="tranid">SO-9999</span>
        <a href="/app/accounting/transactions/custinvc.nl?id=123">Ignored Link Before Expand</a>
      `;
      const report = buildLightweightTransactionJourneyReport(document, SALES_ORDER_URL);
      expect(report.current.recordId).toBe('6606');
      expect(report.current.recordType).toBe('salesorder');
      expect(report.current.tranId).toBe('SO-9999');
      expect(report.links).toHaveLength(0);
      expect(report.stages).toHaveLength(0);
      expect(report.enrichment.note).toContain('Lazy loading mode active');
    });

    it('renders a compact Redwood ribbon when defaultCollapsed is true', () => {
      const placeholder = buildLightweightTransactionJourneyReport(document, SALES_ORDER_URL);
      const host = renderTransactionJourneyMap(document, placeholder, {
        currentUrl: SALES_ORDER_URL,
        defaultCollapsed: true,
      });

      expect(host.classList.contains('nsp-tjm-collapsed')).toBe(true);
      const ribbon = host.querySelector('.nsp-tjm-ribbon');
      expect(ribbon).not.toBeNull();
      expect(ribbon?.getAttribute('aria-expanded')).toBe('false');

      // Verify strict Redwood SVG icons
      const routeIcon = host.querySelector('svg[data-nsp-icon="route"]');
      const chevronIcon = host.querySelector('svg[data-nsp-icon="chevron-right"]');
      expect(routeIcon).not.toBeNull();
      expect(chevronIcon).not.toBeNull();

      // Stages should not be mounted yet
      expect(host.querySelector('.nsp-tjm-stages')).toBeNull();
      expect(host.textContent).toContain('Transaction Journey');
      expect(host.textContent).toContain('Order-to-Cash');
    });

    it('lazy-loads full report and displays stages on expand click, then allows collapsing', async () => {
      document.body.innerHTML = `
        <span id="tranid">SO-6606</span>
        <a href="/app/accounting/transactions/custinvc.nl?id=44">Invoice #INV44</a>
      `;
      const placeholder = buildLightweightTransactionJourneyReport(document, SALES_ORDER_URL);

      let resolveLoaded: (rep: ReturnType<typeof buildTransactionJourneyReport>) => void = () => undefined;
      const loadPromise = new Promise<ReturnType<typeof buildTransactionJourneyReport>>((resolve) => {
        resolveLoaded = resolve;
      });
      const loadReport = vi.fn(() => loadPromise);

      const host = renderTransactionJourneyMap(document, placeholder, {
        currentUrl: SALES_ORDER_URL,
        defaultCollapsed: true,
        loadReport,
      });

      const expandBtn = host.querySelector<HTMLButtonElement>('.nsp-tjm-btn-toggle')!;
      expect(expandBtn).not.toBeNull();
      expandBtn.click();

      // Should show loading spinner and busy state
      expect(expandBtn.disabled).toBe(true);
      expect(expandBtn.getAttribute('aria-busy')).toBe('true');
      expect(host.querySelector('svg[data-nsp-icon="spinner"]')).not.toBeNull();
      expect(loadReport).toHaveBeenCalledTimes(1);

      // Resolve report
      const fullReport = buildTransactionJourneyReport(document, SALES_ORDER_URL);
      resolveLoaded(fullReport);
      await loadPromise;
      await Promise.resolve();

      // Should now be expanded
      expect(host.classList.contains('nsp-tjm-collapsed')).toBe(false);
      expect(host.querySelector('.nsp-tjm-stages')).not.toBeNull();
      expect(host.querySelector('[data-stage-id="salesorder"]')).not.toBeNull();
      expect(host.querySelector('[data-stage-id="invoice"]')).not.toBeNull();

      // Check toolbar icons
      expect(host.querySelector('svg[data-nsp-icon="refresh"]')).not.toBeNull();
      expect(host.querySelector('svg[data-nsp-icon="search"]')).not.toBeNull();
      expect(host.querySelector('svg[data-nsp-icon="copy"]')).not.toBeNull();
      expect(host.querySelector('svg[data-nsp-icon="clipboard"]')).not.toBeNull();
      expect(host.querySelector('svg[data-nsp-icon="list-tree"]')).not.toBeNull();

      // Click Collapse button
      const collapseBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent === 'Collapse',
      );
      expect(collapseBtn).not.toBeNull();
      collapseBtn?.click();

      // Should be back to collapsed ribbon
      expect(host.classList.contains('nsp-tjm-collapsed')).toBe(true);
      expect(host.querySelector('.nsp-tjm-stages')).toBeNull();

      // Re-expanding when already loaded should be instant without re-calling loadReport
      const reExpandBtn = host.querySelector<HTMLButtonElement>('.nsp-tjm-btn-toggle')!;
      reExpandBtn.click();

      expect(loadReport).toHaveBeenCalledTimes(1);
      expect(host.classList.contains('nsp-tjm-collapsed')).toBe(false);
      expect(host.querySelector('.nsp-tjm-stages')).not.toBeNull();
    });
  });
});

