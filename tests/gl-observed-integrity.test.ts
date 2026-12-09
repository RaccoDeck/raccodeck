// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractHeaderDetails, extractSublistRows, simulateGlImpact, type HeaderDetails, type LiveGlRawLine } from '../src/modules/gl-impact-live-simulator/live-gl-engine';
import { computeLiveSimulation, entry as liveEntry } from '../src/modules/gl-impact-live-simulator/module.entry';
import { parseGlImpactHtml, renderGlContent } from '../src/modules/gl-impact-quick-view/module.entry';
import { setTestLocale } from '../src/ui/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.innerHTML = '<head></head><body></body>';
  document.documentElement.removeAttribute('lang');
  setTestLocale('en');
});
const header: HeaderDetails = { entity: 'Synthetic entity', account: 'Observed control account', total: 1200, subtotal: 1000, taxTotal: 200, taxAccount: 'Observed tax account', memo: '', currency: 'EUR' };
const raw: LiveGlRawLine = { itemOrAccount: 'Synthetic item', account: 'Observed allocation', amount: 1000, taxAmount: 200 };
const drawer = () => {
  const el = document.createElement('div');
  el.innerHTML = '<div class="nsp-gl-content"></div><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div>';
  document.body.append(el);
  return el;
};

describe('GL observed cent integrity 0.4.95', () => {
  const transactions = [
    { type: 'invoice', path: 'custinvc.nl', allocation: 'revenue', control: 'receivable', allocationSide: 'credit', controlSide: 'debit' },
    { type: 'vendor-bill', path: 'vendbill.nl', allocation: 'expense', control: 'payable', allocationSide: 'debit', controlSide: 'credit' },
    { type: 'credit-memo', path: 'custcred.nl', allocation: 'revenue', control: 'receivable', allocationSide: 'debit', controlSide: 'credit' },
  ] as const;
  const locales = ['en', 'fr'] as const;
  interface FormValues {
    total?: string;
    subtotal?: string;
    tax?: string;
    rows?: Array<{ amount?: string; tax?: string; account?: string; quantity?: string; rate?: string }>;
  }
  const observe = (path: string, locale: typeof locales[number], values: FormValues = {}) => {
    setTestLocale(locale);
    document.documentElement.lang = locale;
    const amount = (value: string) => locale === 'fr' ? value.replace('.', ',') + ' €' : '$' + value;
    const field = (id: string, value: string | undefined) => value === undefined ? '' : `<input id="${id}" value="${amount(value)}">`;
    const rows = values.rows ?? [{ amount: '100.00', tax: '20.00', account: 'Observed allocation' }];
    document.body.innerHTML = '<span id="account_display">Observed control</span><span id="taxaccount_display">Observed tax</span>'
      + field('total', values.total) + field('subtotal', values.subtotal) + field('taxtotal', values.tax)
      + '<table id="item_splits">' + rows.map(row => '<tr class="uir-machine-row">'
        + (row.account === undefined ? '' : `<td data-field="account">${row.account}</td>`)
        + (row.amount === undefined ? '' : `<td data-field="amount">${amount(row.amount)}</td>`)
        + (row.tax === undefined ? '' : `<td data-field="tax1amt">${amount(row.tax)}</td>`)
        + (row.quantity === undefined ? '' : `<td data-field="quantity">${locale === 'fr' ? row.quantity.replace('.', ',') : row.quantity}</td>`)
        + (row.rate === undefined ? '' : `<td data-field="rate">${amount(row.rate)}</td>`)
        + '</tr>').join('') + '</table>';
    return computeLiveSimulation(document, `https://test123.app.netsuite.com/app/accounting/transactions/${path}`);
  };

  it('rejects a cent boundary mismatch through the real DOM computeLiveSimulation path', () => {
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<input id="total" value="0.03"><input id="subtotal" value="0.02"><input id="taxtotal" value="0"><span id="account_display">Observed receivable</span><table id="item_splits"><tr class="uir-machine-row"><td data-field="account">Observed revenue</td><td data-field="amount">0.02</td></tr></table>';
    const result = computeLiveSimulation(document, 'https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl');
    expect(result).toMatchObject({ totalDebit: 0.03, totalCredit: 0.02, variance: 0.01 });
    expect(result.arithmeticBalanced).toBe(false);
    expect(result.isBalanced).toBeNull();
    expect(result.issues).toContain('total-conflict');
  });

  it.each(locales.flatMap(locale => ['tax', 'subtotal', 'total'].map(comparison => ({ locale, comparison }))))(
    'flags the $comparison cent conflict from $locale DOM observations', ({ locale, comparison }) => {
      const result = observe('custinvc.nl', locale, {
        total: comparison === 'tax' ? '0.05' : comparison === 'total' ? '0.03' : '0.02',
        subtotal: comparison === 'subtotal' ? '0.03' : '0.02',
        tax: comparison === 'tax' ? '0.03' : '0.00',
        rows: [{ amount: '0.02', tax: comparison === 'tax' ? '0.02' : '0.00', account: 'Observed allocation' }],
      });
      expect(result.issues).toContain(`${comparison}-conflict`);
      expect(result.isBalanced).toBeNull();
      expect(result.provenance?.state).toBe('incomplete');
      expect(result.arithmeticBalanced).toBe(comparison !== 'total');
      expect(result.variance).toBe(comparison === 'total' ? 0.01 : 0);
    },
  );

  it.each(transactions.flatMap(transaction => locales.map(locale => ({ ...transaction, locale }))))(
    'estimates $type 120/120 with correct sides and one tax allocation in $locale', transaction => {
      const result = observe(transaction.path, transaction.locale, { total: '120.00', subtotal: '100.00', tax: '20.00' });
      expect(result).toMatchObject({ transactionType: transaction.type, totalDebit: 120, totalCredit: 120, variance: 0, isBalanced: true, arithmeticBalanced: true, detectedLinesCount: 1, issues: [] });
      expect(result.lines).toHaveLength(3);
      expect(result.lines.find(line => line.lineType === transaction.control)?.[transaction.controlSide]).toBe(120);
      expect(result.lines.find(line => line.lineType === transaction.allocation)?.[transaction.allocationSide]).toBe(100);
      const tax = result.lines.filter(line => line.lineType === 'tax');
      expect(tax).toHaveLength(1); expect(tax[0][transaction.allocationSide]).toBe(20);
      const opposite = transaction.allocationSide === 'debit' ? 'credit' : 'debit';
      expect(tax[0][opposite]).toBe(0);
      expect(result.provenance).toMatchObject({ source: 'netsuite-form-dom', state: 'estimated' });
      expect(result.notice).toContain(transaction.locale === 'fr' ? 'GL estimé' : 'Estimated GL');
      expect(tax[0].memo).toBe(transaction.locale === 'fr' ? 'Affectation de taxe estimée' : 'Estimated tax allocation');
      expect(extractHeaderDetails(document).currency).toBe(''); // Adornment is never evidence of account currency.
    },
  );

  const taxCases = ['header-absent', 'consistent', 'conflicting', 'partial', 'header-with-partial-lines'] as const;
  it.each(transactions.flatMap(transaction => locales.flatMap(locale => taxCases.map(taxCase => ({ ...transaction, locale, taxCase })))))(
    'keeps two-line $type tax evidence $taxCase distinct in $locale', transaction => {
      const partial = transaction.taxCase === 'partial' || transaction.taxCase === 'header-with-partial-lines';
      const conflicting = transaction.taxCase === 'conflicting';
      const result = observe(transaction.path, transaction.locale, {
        total: conflicting ? '121.00' : '120.00', subtotal: '100.00',
        tax: ['header-absent', 'partial'].includes(transaction.taxCase) ? undefined : conflicting ? '21.00' : '20.00',
        rows: [{ amount: '60.00', tax: '12.00', account: 'Observed first allocation' }, { amount: '40.00', tax: partial ? undefined : '8.00', account: 'Observed second allocation' }],
      });
      expect(result.detectedLinesCount).toBe(2);
      expect(result.lines.filter(line => line.lineType === transaction.allocation).map(line => line[transaction.allocationSide])).toEqual([60, 40]);
      const tax = result.lines.filter(line => line.lineType === 'tax'); expect(tax).toHaveLength(1);
      expect(tax[0][transaction.allocationSide]).toBe(transaction.taxCase === 'partial' ? undefined : conflicting ? 21 : 20);
      if (transaction.taxCase === 'partial') {
        expect(result.isBalanced).toBeNull(); expect(result.arithmeticBalanced).toBeNull();
        expect(result.issues).toContain('tax-unavailable'); expect(result.provenance?.state).toBe('incomplete');
        expect(transaction.allocationSide === 'debit' ? result.totalDebit : result.totalCredit).toBeUndefined();
      } else {
        expect(result).toMatchObject({ totalDebit: conflicting ? 121 : 120, totalCredit: conflicting ? 121 : 120, variance: 0, arithmeticBalanced: true });
        expect(result.isBalanced).toBe(conflicting ? null : true);
        expect(result.provenance?.state).toBe(conflicting ? 'incomplete' : 'estimated');
        expect(result.issues).toEqual(conflicting ? ['tax-conflict'] : []);
      }
    },
  );

  it.each(locales.flatMap(locale => ['line-sum', 'quantity-rate', 'fractional-tax'].map(fraction => ({ locale, fraction }))))(
    'keeps $fraction arithmetic and displayed cent variance consistent in $locale', ({ locale, fraction }) => {
      const taxed = fraction === 'fractional-tax';
      const result = observe('custinvc.nl', locale, {
        total: taxed ? '120.00' : '0.30', subtotal: taxed ? '100.00' : '0.30', tax: taxed ? '20.00' : '0.00',
        rows: fraction === 'quantity-rate'
          ? [{ quantity: '3', rate: '0.10', tax: '0.00', account: 'Observed fractional allocation' }]
          : taxed
            ? [{ amount: '60.125', tax: '12.025', account: 'Observed first allocation' }, { amount: '39.875', tax: '7.975', account: 'Observed second allocation' }]
            : [{ amount: '0.10', tax: '0.00', account: 'Observed first allocation' }, { amount: '0.20', tax: '0.00', account: 'Observed second allocation' }],
      });
      expect(result).toMatchObject({ totalDebit: taxed ? 120 : 0.3, totalCredit: taxed ? 120 : 0.3, variance: 0, isBalanced: true, arithmeticBalanced: true, issues: [] });
      expect(result.lines.filter(line => line.lineType === 'tax')).toHaveLength(taxed ? 1 : 0);
    },
  );

  it.each(locales.flatMap(locale => ['total', 'amount', 'tax', 'control-account', 'allocation-account', 'tax-account'].map(missing => ({ locale, missing }))))(
    'keeps absent $missing evidence unknown or incomplete in $locale', ({ locale, missing }) => {
      observe('custinvc.nl', locale, {
        total: missing === 'total' ? undefined : '120.00', subtotal: '100.00', tax: missing === 'tax' ? undefined : '20.00',
        rows: [{ amount: missing === 'amount' ? undefined : '100.00', tax: missing === 'tax' ? undefined : '20.00', account: missing === 'allocation-account' ? undefined : 'Observed allocation' }],
      });
      if (missing === 'control-account') document.querySelector('#account_display')!.remove();
      if (missing === 'tax-account') document.querySelector('#taxaccount_display')!.remove();
      const result = computeLiveSimulation(document, 'https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl');
      expect(result.isBalanced).toBeNull(); expect(result.provenance?.state).toBe('incomplete');
      expect(result.issues).toContain(missing === 'total' ? 'total-unavailable' : missing === 'tax' ? 'tax-unavailable' : missing === 'amount' ? 'amount-unavailable' : 'account-unavailable');
      if (missing === 'total') expect(result.totalDebit).toBeUndefined();
      if (missing === 'amount' || missing === 'tax') expect(result.totalCredit).toBeUndefined();
      if (missing === 'control-account') expect(result.postingAccount).toBe('');
      if (missing === 'allocation-account') expect(result.lines.find(line => line.lineType === 'revenue')?.account).toBe('');
      if (missing === 'tax-account') expect(result.lines.find(line => line.lineType === 'tax')?.account).toBe('');
      expect(extractHeaderDetails(document).currency).toBe('');
    },
  );
});

describe('independent GL form observations', () => {
  it('retains header total/subtotal zero and leaves absent business fields unknown', () => {
    document.documentElement.lang = 'fr';
    document.body.innerHTML = '<input id="total_formattedValue" value="0,00 €"><input id="subtotal_formattedValue" value="0,00 €">';
    const details = extractHeaderDetails(document);
    expect(details).toMatchObject({ total: 0, subtotal: 0, entity: '', account: '', currency: '' });
    expect(details.taxTotal).toBeUndefined();
    document.querySelector('#subtotal_formattedValue')!.remove();
    expect(extractHeaderDetails(document).subtotal).toBeUndefined();
  });

  it('uses genuine numeric input values independently of document decimal separators', () => {
    document.documentElement.lang = 'fr';
    document.body.innerHTML = '<input id="total" type="number" value="12.5"><input id="subtotal" type="number" value="0"><input id="taxtotal" value="bad12.5">';
    const details = extractHeaderDetails(document);
    expect(details.total).toBe(12.5);
    expect(details.subtotal).toBe(0);
    expect(details.taxTotal).toBeUndefined();
  });

  it('collects item, expense and journal sublists once and does not use item names as accounts', () => {
    document.body.innerHTML = '<div id="item_splits"><table id="item_table"><tr class="uir-machine-row"><td data-ns-field="item">Synthetic item</td><td data-ns-field="amount">0</td><td data-ns-field="quantity">5</td><td data-ns-field="rate">10</td></tr><tr id="item_row_blank" class="uir-machine-row-blank"><td>placeholder</td></tr></table></div><table id="expense_splits"><tr class="uir-machine-row"><td data-field="account">Observed expense</td><td data-field="amount">-20</td></tr></table><table id="line_splits"><tr class="uir-machine-row"><td data-field="account">Observed journal</td><td data-field="debit">0</td><td data-field="credit">0</td></tr></table><table class="uir-machine-table"><tr class="uir-machine-row"><td>Unrelated row</td></tr></table>';
    const rows = extractSublistRows(document);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ itemOrAccount: 'Synthetic item', account: '', amount: 0, quantity: 5, rate: 10 });
    expect(rows[1]).toMatchObject({ account: 'Observed expense', amount: -20 });
    expect(rows[2]).toMatchObject({ account: 'Observed journal', debit: 0, credit: 0 });
    expect(rows.some((row) => row.itemOrAccount === 'Unrelated row')).toBe(false);
  });

  it('keeps observed amount zero, estimates only absent amount from two known operands, and rejects malformed amount', () => {
    const zero = simulateGlImpact('invoice', { ...header, total: 0, subtotal: 0, taxTotal: 0 }, [{ ...raw, amount: 0, quantity: 5, rate: 10, taxAmount: 0 }]);
    expect(zero.lines.find((line) => line.lineType === 'revenue')?.credit).toBe(0);
    expect(zero.totalCredit).toBe(0);
    expect(zero.isBalanced).toBe(true);
    const derived = simulateGlImpact('invoice', { ...header, total: 50, subtotal: 50, taxTotal: 0 }, [{ ...raw, amount: undefined, quantity: 5, rate: 10, taxAmount: 0 }]);
    expect(derived.lines.find((line) => line.lineType === 'revenue')?.credit).toBe(50);
    expect(derived.provenance?.state).toBe('estimated');
    document.body.innerHTML = '<table id="item_splits"><tr class="uir-machine-row"><td data-ns-field="item">Synthetic</td><td data-ns-field="amount">bad50</td><td data-ns-field="quantity">5</td><td data-ns-field="rate">10</td></tr></table>';
    const malformed = extractSublistRows(document)[0];
    expect(malformed.amountSource).toBe('invalid');
    const result = simulateGlImpact('invoice', header, [malformed]);
    expect(result.lines.find((line) => line.lineType === 'revenue')?.credit).toBeUndefined();
    expect(result.isBalanced).toBeNull();
    expect(simulateGlImpact('invoice', header, [{ ...raw, amount: undefined, quantity: undefined, rate: 10 }]).totalCredit).toBeUndefined();
  });
});

describe('GL tax and allocation completeness', () => {
  it('counts header and line observations of the same tax once', () => {
    const result = simulateGlImpact('invoice', header, [raw]);
    expect(result.lines.filter((line) => line.lineType === 'tax')).toHaveLength(1);
    expect(result.lines.find((line) => line.lineType === 'tax')?.credit).toBe(200);
    expect(result.totalCredit).toBe(1200);
    expect(result.isBalanced).toBe(true);
    expect(result.provenance?.state).toBe('estimated');
  });

  it('uses the known header tax but flags contradictory complete line observations', () => {
    const result = simulateGlImpact('invoice', { ...header, taxTotal: 300, total: 1300 }, [raw]);
    expect(result.lines.find((line) => line.lineType === 'tax')?.credit).toBe(300);
    expect(result.arithmeticBalanced).toBe(true);
    expect(result.isBalanced).toBeNull();
    expect(result.issues).toContain('tax-conflict');
  });

  it('uses line tax only for complete coverage and never defaults missing tax to zero', () => {
    expect(simulateGlImpact('invoice', { ...header, taxTotal: undefined }, [raw]).lines.find((line) => line.lineType === 'tax')?.credit).toBe(200);
    const missing = simulateGlImpact('invoice', { ...header, taxTotal: undefined }, [{ ...raw, taxAmount: undefined }]);
    expect(missing.lines.find((line) => line.lineType === 'tax')?.credit).toBeUndefined();
    expect(missing.totalCredit).toBeUndefined();
    expect(missing.isBalanced).toBeNull();
    const partial = simulateGlImpact('invoice', { ...header, taxTotal: undefined }, [raw, { ...raw, amount: 0, taxAmount: undefined }]);
    expect(partial.lines.find((line) => line.lineType === 'tax')?.credit).toBeUndefined();
  });

  it('leaves a missing total and unresolved accounts unknown without inventing a balancing counterpart', () => {
    const result = simulateGlImpact('invoice', { ...header, total: undefined, account: '', taxAccount: '' }, [{ ...raw, account: '' }]);
    expect(result.lines.find((line) => line.lineType === 'receivable')?.debit).toBeUndefined();
    expect(result.totalDebit).toBeUndefined();
    expect(result.isBalanced).toBeNull();
    expect(result.lines.every((line) => line.account === '')).toBe(true);
    expect(simulateGlImpact('journal', { ...header, total: undefined }, []).isBalanced).toBeNull();
    expect(simulateGlImpact('journal', header, []).totalDebit).toBeUndefined();
  });

  it('keeps nonfinite supplied inputs and overflowing arithmetic unknown', () => {
    for (const invalid of [NaN, Infinity, -Infinity]) {
      const result = simulateGlImpact('invoice', { ...header, total: invalid }, [{ ...raw, amount: invalid }]);
      expect(result.totalDebit).toBeUndefined();
      expect(result.totalCredit).toBeUndefined();
      expect(result.isBalanced).toBeNull();
      expect(result.provenance?.state).toBe('incomplete');
    }
    const overflow = simulateGlImpact('invoice', { ...header, total: 10, taxTotal: 0, subtotal: undefined }, [{ ...raw, amount: 1e308, taxAmount: 0 }, { ...raw, amount: 1e308, taxAmount: 0 }]);
    expect(overflow.totalCredit).toBeUndefined();
    expect(overflow.isBalanced).toBeNull();
    expect(overflow.provenance?.state).toBe('incomplete');
    const differenceOverflow = simulateGlImpact('journal', header, [{ ...raw, debit: 1e308, credit: -1e308 }]);
    expect(differenceOverflow.totalDebit).toBe(1e308);
    expect(differenceOverflow.totalCredit).toBe(-1e308);
    expect(differenceOverflow.variance).toBeUndefined();
    expect(differenceOverflow.arithmeticBalanced).toBeNull();
    expect(differenceOverflow.isBalanced).toBeNull();
    expect(differenceOverflow.issues).toContain('totals-unavailable');
    expect(differenceOverflow.provenance?.state).toBe('incomplete');
  });

  it('preserves a finite observed invoice amount when cent rounding would overflow', () => {
    const amount = 1e307;
    const result = simulateGlImpact('invoice', { ...header, total: amount, subtotal: amount, taxTotal: 0 }, [{ ...raw, amount, taxAmount: 0 }]);
    expect(result.totalDebit).toBe(amount);
    expect(result.totalCredit).toBe(amount);
    expect(result.variance).toBe(0);
    expect(result.arithmeticBalanced).toBe(true);
    expect(result.isBalanced).toBe(true);
    expect(result.provenance?.state).toBe('estimated');
    expect([result.totalDebit, result.totalCredit, result.variance, ...result.lines.flatMap((line) => [line.debit, line.credit])].every(Number.isFinite)).toBe(true);
    const unbalanced = simulateGlImpact('journal', header, [{ ...raw, debit: amount, credit: 0 }]);
    expect(unbalanced.variance).toBe(amount);
    expect(unbalanced.isBalanced).toBe(false);
    expect(unbalanced.provenance?.state).toBe('estimated');
  });

  it('inverts vendor bills for vendor credits and keeps signed journal amounts', () => {
    const simple = { ...header, total: 100, subtotal: 100, taxTotal: 0 };
    const line = { ...raw, amount: 100, taxAmount: 0 };
    const bill = simulateGlImpact('vendor-bill', simple, [line]);
    const credit = simulateGlImpact('vendor-credit', simple, [line]);
    expect(bill.lines.find((row) => row.lineType === 'expense')?.debit).toBe(100);
    expect(credit.lines.find((row) => row.lineType === 'expense')?.credit).toBe(100);
    expect(credit.lines.find((row) => row.lineType === 'payable')?.debit).toBe(100);
    expect(credit.isBalanced).toBe(true);
    const journal = simulateGlImpact('journal', header, [{ ...raw, debit: -5, credit: -5 }]);
    expect(journal.totalDebit).toBe(-5);
    expect(journal.totalCredit).toBe(-5);
    expect(journal.isBalanced).toBe(true);
  });
});

describe('native GL table coverage', () => {
  it('retains negative and genuine zero rows without an account-word filter', () => {
    const result = parseGlImpactHtml('<html lang="en"><table id="glimpact_splits"><tr class="uir-machine-row"><td>Cash</td><td>-5.00</td><td>0.00</td><td>Yes</td><td></td><td>negative</td></tr><tr class="uir-machine-row"><td>Revenue</td><td>0.00</td><td>-5.00</td><td>Yes</td></tr><tr class="uir-machine-row"><td>Zero</td><td>0.00</td><td>0.00</td><td>No</td></tr></table></html>');
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0].debit).toBe(-5);
    expect(result.rows[2]).toMatchObject({ debit: 0, credit: 0 });
    expect(result).toMatchObject({ totalDebit: -5, totalCredit: -5, isBalanced: true });
    expect(result.provenance?.state).toBe('estimated');
  });

  it('retains short or unknown rows and never supplies missing posting Yes', () => {
    const result = parseGlImpactHtml('<table id="glimpact_splits"><tr class="uir-machine-row"><td>Zero</td><td>0</td><td>0</td></tr><tr class="uir-machine-row"><td>Short row</td></tr></table>');
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].posting).toBe('');
    expect(result.rows[1].debit).toBeUndefined();
    expect(result.isBalanced).toBeNull();
    expect(result.totalDebit).toBeUndefined();
    expect(result.provenance?.state).toBe('incomplete');
    expect(parseGlImpactHtml('<table id="glimpact_splits"><tr><td>Zero</td><td>0</td><td>0</td><td>Maybe</td></tr></table>').isBalanced).toBeNull();
  });

  it('does not accept an unrelated machine table or an empty capture as balanced zero', () => {
    for (const html of ['', '<table class="uir-machine-table"><tr class="uir-machine-row"><td>Customer</td><td>0</td><td>0</td></tr></table>', '<table id="glimpact_splits"></table>']) {
      const result = parseGlImpactHtml(html);
      expect(result.rows).toHaveLength(0);
      expect(result.isBalanced).toBeNull();
      expect(result.totalDebit).toBeUndefined();
      expect(result.totalCredit).toBeUndefined();
      expect(result.provenance?.state).toBe('unknown');
    }
  });

  it('respects reordered FR headers and rejects ambiguous or malformed numeric cells', () => {
    const result = parseGlImpactHtml('<html lang="fr"><table id="glimpact_splits"><thead><tr><th>Crédit</th><th>Compte</th><th>Débit</th><th>Comptabilisation</th><th>Entité</th><th>Mémo</th></tr></thead><tbody><tr><td>0,00 €</td><td>Cash</td><td>(1 234,50 €)</td><td>Oui</td><td>Example</td><td>Memo</td></tr></tbody></table></html>');
    expect(result.rows[0]).toMatchObject({ account: 'Cash', debit: -1234.5, credit: 0, posting: 'Oui', entity: 'Example' });
    expect(parseGlImpactHtml('<table id="glimpact_splits"><tr><td>Cash</td><td>1,234</td><td>0</td><td>Yes</td></tr></table>').rows[0].debit).toBeUndefined();
    expect(parseGlImpactHtml('<table id="glimpact_splits"><tr><td>Cash</td><td>bad12.50</td><td>0</td><td>Yes</td></tr></table>', 'en').rows[0].debit).toBeUndefined();
  });
});

describe('transparent GL output actions', () => {
  it('marks incomplete Quick View actions and exports every captured row with typed signed values and unknown cells', async () => {
    const el = drawer();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:fixture'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const data = parseGlImpactHtml('<table id="glimpact_splits"><tr><td>=1+1</td><td>-5</td><td>0</td><td></td><td>Example</td><td>+memo</td></tr><tr><td>Unknown</td><td>invalid</td><td>0</td><td>Yes</td></tr></table>', 'en');
    renderGlContent(el, data, 'synthetic-42');
    expect(el.querySelector('.nsp-gl-balance-status')?.textContent).toContain('unknown');
    expect(el.querySelector('.nsp-gl-copy-tsv')?.textContent).toContain('incomplete');
    expect(el.querySelector('.nsp-gl-export-csv')?.textContent).toContain('incomplete');
    expect(el.querySelector('tbody')?.textContent).toContain('-5.00');
    expect(el.querySelector('tbody')?.textContent).toContain('0.00');
    el.querySelector<HTMLButtonElement>('.nsp-gl-copy-tsv')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const tsv = writeText.mock.calls[0][0];
    expect(tsv.split('\n')).toHaveLength(4);
    expect(tsv.split('\n').every((row) => row.split('\t').length === 5)).toBe(true);
    expect(tsv).toContain("'=1+1\t-5\t0\tExample\t'+memo");
    expect(tsv).toContain('Unknown\tUnknown\t0');
    el.querySelector<HTMLButtonElement>('.nsp-gl-export-csv')!.click();
    expect(await blobs[0].text()).toContain('"Unknown","Unknown","0"');
    expect(el.querySelector('.nsp-gl-balance-status')?.textContent).toContain('Incomplete');
  });

  it('blocks empty or unrecognized Quick View exports without retaining an old balance', () => {
    const el = drawer();
    el.querySelector('.nsp-gl-balance-status')!.textContent = 'Balanced';
    renderGlContent(el, parseGlImpactHtml('<table class="uir-machine-table"></table>'), '42');
    expect(el.querySelector('.nsp-gl-balance-status')?.textContent).not.toBe('Balanced');
    expect(el.querySelector<HTMLButtonElement>('.nsp-gl-copy-tsv')!.disabled).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('.nsp-gl-export-csv')!.disabled).toBe(true);
    expect(el.textContent).toContain('GL capture unavailable');
    expect(el.textContent).not.toContain('No GL Impact postings');
  });

  it.each(['copy', 'export'] as const)('requires a second explicit %s gesture when a complete displayed simulation becomes incomplete', async (action) => {
    (window as any).happyDOM.setURL('https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl');
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<input id="total" value="10"><input id="subtotal" value="10"><input id="taxtotal" value="0"><span id="account_display">Observed control</span><table id="item_splits"><tr class="uir-machine-row"><td data-field="item">Synthetic item</td><td data-field="account">Observed allocation</td><td data-field="amount">10</td></tr></table>';
    const el = document.createElement('div'); document.body.append(el);
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:fixture'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    liveEntry.renderPanel!(el, { url: 'https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl' }, helpers);
    const button = el.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[action === 'copy' ? 1 : 2];
    expect(button.textContent).not.toContain('incomplete');
    document.querySelector('#total')!.remove();
    button.click();
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(blobs).toHaveLength(0);
    expect(button.textContent).toContain('incomplete');
    expect(el.querySelector('.nsp-gl-sim-balance-banner')?.textContent).toContain('unknown');
    expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
    button.click();
    if (action === 'copy') {
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      expect(writeText.mock.calls[0][0].split('\n')).toHaveLength(4);
      expect(writeText.mock.calls[0][0]).toContain('Unknown\tUnknown');
    } else {
      expect(blobs).toHaveLength(1);
      expect((await blobs[0].text()).split('\n')).toHaveLength(4);
      expect(await blobs[0].text()).toContain('"Unknown","Unknown"');
    }
  });

  it('preserves signed native journal values in actual simulator TSV and CSV actions', async () => {
    (window as any).happyDOM.setURL('https://test123.app.netsuite.com/app/accounting/transactions/journal.nl');
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<table id="line_splits"><tr class="uir-machine-row"><td data-field="account">=literal account</td><td data-field="debit">-5</td><td data-field="credit">-5</td><td data-field="memo">@memo</td></tr><tr class="uir-machine-row"><td data-field="account">Zero</td><td data-field="debit">0</td><td data-field="credit">0</td></tr></table>';
    const el = document.createElement('div'); document.body.append(el);
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:fixture'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    liveEntry.renderPanel!(el, { url: 'https://test123.app.netsuite.com/app/accounting/transactions/journal.nl' }, helpers);
    expect(el.querySelector('tbody')?.textContent).toContain('-5.00');
    expect(el.querySelector('tbody')?.textContent).toContain('0.00');
    expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'neutral' }));
    const actions = el.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn');
    actions[1].click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0].split('\n')).toHaveLength(4);
    expect(writeText.mock.calls[0][0]).toContain("'=literal account\t-5.00\t-5.00");
    expect(writeText.mock.calls[0][0]).toContain('Zero\t0.00\t0.00');
    actions[2].click();
    expect(await blobs[0].text()).toContain('"\'=literal account","-5.00","-5.00"');
  });

  it('renders incomplete simulation safely and exports all rows with zero/unknown cells in the unchanged eight columns', async () => {
    (window as any).happyDOM.setURL('https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl');
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<input id="total" value="0"><input id="subtotal" value="0"><input id="taxtotal" value="0"><table id="item_splits"><tr class="uir-machine-row"><td data-field="item">Synthetic item</td><td data-field="account">&lt;img src=x onerror=bad()&gt;</td><td data-field="amount">0</td><td data-field="quantity">5</td><td data-field="rate">10</td><td data-field="memo">=formula</td></tr><tr class="uir-machine-row"><td data-field="item">Unknown amount</td><td data-field="amount">bad</td></tr></table>';
    const el = document.createElement('div'); document.body.append(el);
    const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    liveEntry.renderPanel!(el, { url: 'https://test123.app.netsuite.com/app/accounting/transactions/custinvc.nl' }, helpers);
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror=bad()>');
    expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
    const actions = el.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn');
    expect(actions[1].textContent).toContain('incomplete');
    actions[1].click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const rows = writeText.mock.calls[0][0].split('\n').map((row) => row.split('\t'));
    expect(rows).toHaveLength(5); // header, control account, two actual lines, total
    expect(rows.every((row) => row.length === 8)).toBe(true);
    expect(rows.some((row) => row[1] === '0.00' && row[2] === '0.00')).toBe(true);
    expect(rows.some((row) => row[1] === 'Unknown' && row[2] === 'Unknown')).toBe(true);
    expect(writeText.mock.calls[0][0]).toContain("'=formula");
    expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
  });
});
