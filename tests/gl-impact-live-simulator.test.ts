// @vitest-environment happy-dom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  detectTransactionType,
  extractHeaderDetails,
  extractSublistRows,
  parseCurrencyAmount,
  simulateGlImpact,
  type HeaderDetails,
  type LiveGlRawLine,
} from '../src/modules/gl-impact-live-simulator/live-gl-engine';
import {
  computeLiveSimulation,
  entry,
  renderSimulationContent,
} from '../src/modules/gl-impact-live-simulator/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import * as i18n from '../src/ui/i18n';

describe('gl-impact-live-simulator engine', () => {
  it('detects transaction types from URL accurately', () => {
    expect(detectTransactionType('/app/accounting/transactions/custinvc.nl')).toBe('invoice');
    expect(detectTransactionType('/app/accounting/transactions/vendbill.nl')).toBe('vendor-bill');
    expect(detectTransactionType('/app/accounting/transactions/salesord.nl')).toBe('sales-order');
    expect(detectTransactionType('/app/accounting/transactions/estimate.nl')).toBe('estimate');
    expect(detectTransactionType('/app/accounting/transactions/check.nl')).toBe('check');
    expect(detectTransactionType('/app/accounting/transactions/journal.nl')).toBe('journal');
    expect(detectTransactionType('/app/accounting/transactions/custcred.nl')).toBe('credit-memo');
    expect(detectTransactionType('/app/accounting/transactions/vendcred.nl')).toBe('vendor-credit');
    expect(detectTransactionType('/app/accounting/transactions/customtran.nl')).toBe('generic');
  });

  it('parses currency strings cleanly into numeric amounts', () => {
    expect(parseCurrencyAmount('1 250,50 €', 'fr')).toBe(1250.5);
    expect(parseCurrencyAmount('$4,500.00', 'en')).toBe(4500);
    expect(parseCurrencyAmount('-150.25')).toBe(-150.25);
    expect(parseCurrencyAmount(null)).toBeUndefined();
    expect(parseCurrencyAmount('')).toBeUndefined();
  });

  it('simulates balanced Customer Invoice entries (AR debit vs Revenue and Tax credit)', () => {
    const header: HeaderDetails = {
      entity: 'Acme International',
      account: '411100 Clients Nationaux',
      total: 1200,
      subtotal: 1000,
      taxTotal: 200,
      taxAccount: '445710 Observed tax account',
      memo: 'Facture prestations T3',
      currency: 'EUR',
    };
    const lines: LiveGlRawLine[] = [
      {
        itemOrAccount: 'Consulting Services',
        account: '706000 Prestations de services',
        amount: 1000,
        department: 'Consulting',
        classification: 'Services',
        location: 'Paris',
        memo: 'Audit SI',
      },
    ];

    const result = simulateGlImpact('invoice', header, lines);
    expect(result.isBalanced).toBe(true);
    expect(result.totalDebit).toBe(1200);
    expect(result.totalCredit).toBe(1200);
    expect(result.variance).toBe(0);
    expect(result.lines).toHaveLength(3); // 1 AR + 1 Revenue + 1 Tax

    const arLine = result.lines.find((l) => l.lineType === 'receivable');
    expect(arLine).toBeDefined();
    expect(arLine?.debit).toBe(1200);
    expect(arLine?.account).toBe('411100 Clients Nationaux');

    const revLine = result.lines.find((l) => l.lineType === 'revenue');
    expect(revLine).toBeDefined();
    expect(revLine?.credit).toBe(1000);
    expect(revLine?.account).toBe('706000 Prestations de services');

    const taxLine = result.lines.find((l) => l.lineType === 'tax');
    expect(taxLine).toBeDefined();
    expect(taxLine?.credit).toBe(200);
  });

  it('simulates balanced Vendor Bill entries (Expense and Tax debit vs AP credit)', () => {
    const header: HeaderDetails = {
      entity: 'Fournisseur Logiciels SAS',
      account: '401100 Fournisseurs Divers',
      total: 2400,
      subtotal: 2000,
      taxTotal: 400,
      taxAccount: '445660 Observed input tax account',
      memo: 'Licences cloud annuelles',
      currency: 'EUR',
    };
    const lines: LiveGlRawLine[] = [
      {
        itemOrAccount: 'SaaS Subscription',
        account: '651000 Redevances pour concessions et brevets',
        amount: 2000,
        department: 'IT',
        location: 'Headquarters',
      },
    ];

    const result = simulateGlImpact('vendor-bill', header, lines);
    expect(result.isBalanced).toBe(true);
    expect(result.totalDebit).toBe(2400);
    expect(result.totalCredit).toBe(2400);

    const apLine = result.lines.find((l) => l.lineType === 'payable');
    expect(apLine?.credit).toBe(2400);

    const expLine = result.lines.find((l) => l.lineType === 'expense');
    expect(expLine?.debit).toBe(2000);

    const taxLine = result.lines.find((l) => l.lineType === 'tax');
    expect(taxLine?.debit).toBe(400);
  });

  it('detects journal entry imbalances with exact variance', () => {
    const header: HeaderDetails = {
      entity: 'General Operations',
      account: '',
      total: 0,
      subtotal: 0,
      taxTotal: 0,
      memo: 'Ajustement de fin de mois',
      currency: 'USD',
    };
    const lines: LiveGlRawLine[] = [
      { itemOrAccount: '601000 Stock', account: '601000 Stock', debit: 500, credit: 0, amount: 500 },
      { itemOrAccount: '401000 AP', account: '401000 AP', debit: 0, credit: 450, amount: 450 },
    ];

    const result = simulateGlImpact('journal', header, lines);
    expect(result.isBalanced).toBe(false);
    expect(result.totalDebit).toBe(500);
    expect(result.totalCredit).toBe(450);
    expect(result.variance).toBe(50);
  });
});

describe('gl-impact-live-simulator UI & DOM integration', () => {
  it('shows supplied simulation metadata, semantic headers and literal signed/zero rows', () => {
    const result = simulateGlImpact('journal', { entity: '', account: '', memo: '', currency: '' }, [
      { itemOrAccount: '<img src=x>', account: '<img src=x>', debit: -2, credit: -2, amount: 0 },
      { itemOrAccount: 'Zero', account: 'Zero', debit: 0, credit: 0, amount: 0 },
    ]);
    result.provenance = { source: '<script>form</script>', asOf: '2026-10-02T01:02:03.000Z', state: 'estimated' };
    const container = document.createElement('div');
    container.innerHTML = '<div class="nsp-gl-sim-subtitle"></div><div class="nsp-gl-sim-content"></div>';
    renderSimulationContent(container, result);
    const metadata = container.querySelector('[data-testid="gl-result-provenance"]');
    expect(metadata?.textContent).toContain('<script>form</script>');
    expect(metadata?.textContent).toContain('Estimate');
    expect(metadata?.querySelector('time')?.dateTime).toBe(result.provenance.asOf);
    expect(container.querySelector('caption')?.textContent).toContain('simulation');
    expect([...container.querySelectorAll('th')].every(th => th.scope === 'col')).toBe(true);
    expect(container.querySelector('tbody')?.textContent).toContain('-2.00');
    expect(container.querySelector('tbody')?.textContent).toContain('0.00');
    expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelector('.nsp-gl-sim-subtitle')?.textContent).toContain('Detected source lines: 2');
  });

  it.each([undefined, { source: '', asOf: 'invalid', state: 'unknown' as const }, { source: 'form', asOf: '2026-02-30T00:00:00.000Z', state: 'unknown' as const }])('keeps absent or invalid metadata unknown and names only missing simulation rows', provenance => {
    const result = simulateGlImpact('generic', { entity: '', account: '', memo: '', currency: '' }, []);
    result.provenance = provenance;
    const container = document.createElement('div');
    renderSimulationContent(container, result);
    expect(container.querySelector('[data-testid="gl-result-provenance"]')?.textContent).toContain('Unknown');
    expect(container.querySelector('time')).toBeNull();
    expect(container.textContent).toContain('No simulation rows are available from this capture.');
    expect(container.textContent).not.toContain('No transaction lines entered yet');
  });

  it('uses localized source-line labels without turning incomplete arithmetic equality into verification', () => {
    const original = i18n.t;
    const labels: Record<string, string> = { glDetectedSourceLines: 'Lignes source détectées', glResultIncomplete: 'Incomplet', glResultCapturedAt: 'Capture locale', observedValueUnknown: 'Inconnu' };
    const translation = vi.spyOn(i18n, 't').mockImplementation((key, fallback) => labels[key] ?? original(key, fallback));
    try {
      const result = simulateGlImpact('generic', { entity: '', account: '', memo: '', currency: '' }, [{ itemOrAccount: 'Unallocated', amount: 0 }]);
      result.provenance = { source: 'form', asOf: '', state: 'incomplete' };
      const container = document.createElement('div');
      container.innerHTML = '<div class="nsp-gl-sim-subtitle"></div><div class="nsp-gl-sim-content"></div>';
      renderSimulationContent(container, result);
      expect(container.querySelector('.nsp-gl-sim-subtitle')?.textContent).toContain('Lignes source détectées: 1');
      expect(container.querySelector('[data-testid="gl-result-provenance"]')?.textContent).toContain('Incomplet');
      expect(container.textContent).not.toMatch(/verified/i);
      expect(result.isBalanced).toBeNull();
    } finally { translation.mockRestore(); }
  });
  it('clipboard completion after disposal cannot announce success for the old panel', async () => {
    (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=999');
    document.body.innerHTML = '<input id="total_formattedValue" value="1500"><table id="item_splits" class="uir-machine-table"><tbody><tr class="uir-machine-row"><td><span class="item_display">Demo</span><input name="amount" value="1500"></td></tr></tbody></table>';
    let resolve!: () => void;
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
    const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope();
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    entry.renderPanel?.(container, { url: location.href, scope }, helpers);
    const button = container.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[1];
    const pending = button.onclick!.call(button, new PointerEvent('click'));
    expect(clipboard).toHaveBeenCalledOnce(); const count = helpers.setStatus.mock.calls.length;
    await scope.dispose(); resolve(); await pending;
    expect(helpers.setStatus).toHaveBeenCalledTimes(count); clipboard.mockRestore();
  });
  beforeEach(() => {
    (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=999');
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.documentElement.lang = 'en-US';
  });

  it('native clipboard rejection or timeout reports failure and changed data cannot receive success', async () => {
    document.body.innerHTML = '<input id="total" value="1500"><table id="item_splits"><tr class="uir-machine-row"><td data-field="item">Demo</td><td data-field="amount">1500</td></tr></table>';
    const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope();
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Denied'));
    entry.renderPanel?.(container, { url: location.href, scope }, helpers);
    const button = container.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[1]; button.click();
    await vi.waitFor(() => expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('failed'), tone: 'warning' })));
    let resolve!: () => void;
    clipboard.mockImplementationOnce(() => new Promise<void>(r => { resolve = r; })); const calls = helpers.setStatus.mock.calls.length;
    button.click(); document.querySelector<HTMLInputElement>('[data-field="amount"]')!.textContent = '2000'; resolve(); await Promise.resolve(); await Promise.resolve();
    expect(helpers.setStatus).toHaveBeenCalledTimes(calls);
    vi.useFakeTimers();
    try {
      clipboard.mockImplementationOnce(() => new Promise<void>(() => {})); button.click(); await vi.advanceTimersByTimeAsync(5001);
      expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('failed') }));
    } finally { vi.useRealTimers(); clipboard.mockRestore(); await scope.dispose(); }
  });

  it('clipboard API absence reports an honest failure', async () => {
    document.body.innerHTML = '<input id="total" value="1"><table id="item_splits"><tr class="uir-machine-row"><td data-field="item">Demo</td><td data-field="amount">1</td></tr></table>';
    const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope();
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    try {
      entry.renderPanel?.(container, { url: location.href, scope }, helpers);
      container.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[1].click();
      await vi.waitFor(() => expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('failed') })));
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor); else Reflect.deleteProperty(navigator, 'clipboard');
      await scope.dispose();
    }
  });

  it('extracts header details and sublist rows from transaction DOM', () => {
    document.body.innerHTML = `
      <div class="uir-page-title-firstline">
        <span id="entity_display">Globex Corp</span>
        <input id="total_formattedValue" value="3,600.00" />
        <input id="subtotal_formattedValue" value="3,000.00" />
        <input id="taxtotal_formattedValue" value="600.00" />
        <input id="memo" value="Facture récurrente" />
      </div>
      <table id="item_splits" class="uir-machine-table">
        <tr class="uir-machine-row">
          <td><span class="item_display">Serveur Rack 2U</span></td>
          <td><input name="amount" value="3000.00" /></td>
          <td><span class="department_display">Infrastructure</span></td>
          <td><span class="class_display">Hardware</span></td>
        </tr>
      </table>
    `;

    const header = extractHeaderDetails(document);
    expect(header.entity).toBe('Globex Corp');
    expect(header.total).toBe(3600);
    expect(header.subtotal).toBe(3000);
    expect(header.taxTotal).toBe(600);

    const rows = extractSublistRows(document);
    expect(rows).toHaveLength(1);
    expect(rows[0].itemOrAccount).toBe('Serveur Rack 2U');
    expect(rows[0].amount).toBe(3000);
    expect(rows[0].department).toBe('Infrastructure');
    expect(rows[0].classification).toBe('Hardware');

    const simulation = computeLiveSimulation(document, 'https://test.netsuite.com/app/accounting/transactions/custinvc.nl');
    expect(simulation.isBalanced).toBeNull();
    expect(simulation.arithmeticBalanced).toBe(true);
    expect(simulation.provenance?.state).toBe('incomplete');
    expect(rows[0].account).toBe('');
    expect(simulation.totalDebit).toBe(3600);
    expect(simulation.totalCredit).toBe(3600);
  });

  it('renders simulation panel cleanly inside Workbench container', () => {
    document.body.innerHTML = `
      <div class="uir-page-title-firstline">
        <span id="entity_display">Consulting Client</span>
        <input id="total_formattedValue" value="1,500.00" />
      </div>
      <table id="item_splits" class="uir-machine-table">
        <tr class="uir-machine-row">
          <td><span class="item_display">Consulting</span></td>
          <td><input name="amount" value="1500.00" /></td>
        </tr>
      </table>
    `;

    const pageUrl = 'https://test.netsuite.com/app/accounting/transactions/custinvc.nl';
    (window as any).happyDOM.setURL(pageUrl);
    const container = document.createElement('div');
    document.body.appendChild(container);

    const setStatus = vi.fn();
    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    };
    const context = {
      url: pageUrl,
    };

    entry.renderPanel?.(container, context, helpers);

    expect(container.querySelector('.nsp-gl-sim-panel')).not.toBeNull();
    expect(container.querySelector('[data-testid="gl-live-sim-table"]')).not.toBeNull();
    expect(setStatus).toHaveBeenCalledWith(expect.objectContaining({
      tone: 'warning',
    }));
    expect(container.querySelector('.nsp-gl-sim-balance-banner')?.textContent).toContain('unknown');
    expect(container.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[2].textContent).toContain('incomplete');
  });
});
