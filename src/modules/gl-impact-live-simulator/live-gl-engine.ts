import { normalizeText } from '../../core/utils/text';
import { parseObservedMoney, parseObservedNumber } from '../../core/utils/observed-number';
import { multiplyObservedGlAmounts, sumObservedGlAmounts } from '../../core/utils/observed-gl-amount';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { t } from '../../ui/i18n';

export type SupportedTransactionType =
  | 'invoice' | 'vendor-bill' | 'sales-order' | 'estimate' | 'check'
  | 'journal' | 'credit-memo' | 'vendor-credit' | 'generic';

export interface LiveGlRawLine {
  itemOrAccount: string;
  account?: string;
  amount?: number;
  amountSource?: 'observed' | 'absent' | 'invalid';
  debit?: number;
  credit?: number;
  quantity?: number;
  rate?: number;
  taxAmount?: number;
  taxCode?: string;
  department?: string;
  classification?: string;
  location?: string;
  memo?: string;
  provenance?: ResultProvenance;
}
export interface LiveGlLine {
  id: string;
  account: string;
  debit?: number;
  credit?: number;
  entity: string;
  department?: string;
  classification?: string;
  location?: string;
  memo: string;
  lineType: 'receivable' | 'payable' | 'bank' | 'revenue' | 'expense' | 'tax' | 'line';
  provenance?: ResultProvenance;
}
export interface LiveGlSimulationResult {
  transactionType: SupportedTransactionType;
  transactionTitle: string;
  entity: string;
  postingAccount: string;
  isBalanced: boolean | null;
  arithmeticBalanced?: boolean | null;
  totalDebit?: number;
  totalCredit?: number;
  variance?: number;
  lines: LiveGlLine[];
  notice: string;
  detectedLinesCount: number;
  provenance?: ResultProvenance;
  issues?: string[];
}
export interface HeaderDetails {
  entity: string;
  account: string;
  total?: number;
  subtotal?: number;
  taxTotal?: number;
  taxAccount?: string;
  memo: string;
  currency: string;
  provenance?: ResultProvenance;
}

export function parseCurrencyAmount(raw: string | number | null | undefined, locale?: string): number | undefined {
  return parseObservedMoney(raw, locale);
}
const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);
const observed = (value: number | undefined) => finite(value) ? value : undefined;

export function detectTransactionType(pathname: string, urlSearch = ''): SupportedTransactionType {
  const path = pathname.toLowerCase();
  const search = urlSearch.toLowerCase();
  if (path.includes('custinvc.nl') || search.includes('record_type=invoice')) return 'invoice';
  if (path.includes('vendbill.nl') || search.includes('record_type=vendorbill')) return 'vendor-bill';
  if (path.includes('salesord.nl') || search.includes('record_type=salesorder')) return 'sales-order';
  if (path.includes('estimate.nl') || search.includes('record_type=estimate')) return 'estimate';
  if (path.includes('check.nl') || search.includes('record_type=check')) return 'check';
  if (path.includes('journal.nl') || search.includes('record_type=journalentry')) return 'journal';
  if (path.includes('custcred.nl') || search.includes('record_type=creditmemo')) return 'credit-memo';
  if (path.includes('vendcred.nl') || search.includes('record_type=vendorcredit')) return 'vendor-credit';
  return 'generic';
}
export function getTransactionTypeName(type: SupportedTransactionType): string {
  switch (type) {
    case 'invoice': return 'Customer Invoice';
    case 'vendor-bill': return 'Vendor Bill';
    case 'sales-order': return 'Sales Order (Projected Invoice GL)';
    case 'estimate': return 'Estimate / Quote (Projected GL)';
    case 'check': return 'Write Check / Bank Payment';
    case 'journal': return 'Journal Entry';
    case 'credit-memo': return 'Credit Memo';
    case 'vendor-credit': return 'Vendor Credit';
    default: return 'NetSuite Transaction';
  }
}

function elementValue(el: Element | null): string | number | undefined {
  if (!el) return undefined;
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'number') return input.valueAsNumber;
    return input.value.trim() || undefined;
  }
  if (el.tagName === 'TEXTAREA') return (el as HTMLTextAreaElement).value.trim() || undefined;
  if (el.tagName === 'SELECT') return normalizeText((el as HTMLSelectElement).selectedOptions[0]?.textContent) || undefined;
  return normalizeText(el.textContent) || undefined;
}
export function extractHeaderDetails(doc: Document): HeaderDetails {
  const value = (...selectors: string[]) => {
    for (const selector of selectors) {
      const el = doc.querySelector(selector);
      if (el) return elementValue(el);
    }
    return undefined;
  };
  const text = (...selectors: string[]) => String(value(...selectors) ?? '');
  const locale = doc.documentElement.lang || undefined;
  return {
    entity: text('#entity_display', 'input[name="entity_display"]', '#entity', 'select[name="entity"] option:checked', '.uir-record-name'),
    account: text('#account_display', 'input[name="account_display"]', '#aracct_display', '#apacct_display', '#bankacct_display', '#account', 'select[name="account"] option:checked'),
    total: parseCurrencyAmount(value('#total_formattedValue', '#total', 'input[name="total"]'), locale),
    subtotal: parseCurrencyAmount(value('#subtotal_formattedValue', '#subtotal', 'input[name="subtotal"]'), locale),
    taxTotal: parseCurrencyAmount(value('#taxtotal_formattedValue', '#taxtotal', 'input[name="taxtotal"]'), locale),
    taxAccount: text('#taxaccount_display', '#taxaccount', 'input[name="taxaccount"]'),
    memo: text('#memo', 'input[name="memo"]', 'textarea[name="memo"]'),
    currency: text('#currency_display', '#currencysymbol', '#currency'),
    provenance: { source: 'netsuite-form-dom', asOf: new Date().toISOString(), state: 'estimated' },
  };
}

export function extractSublistRows(doc: Document): LiveGlRawLine[] {
  const locale = doc.documentElement.lang || undefined;
  const rawRows = new Set<HTMLTableRowElement>();
  // Restrict discovery to actual item, expense or journal sublists, and dedupe
  // nested wrapper/table selectors so a line is never counted twice.
  for (const table of doc.querySelectorAll('#item_splits, #expense_splits, #line_splits, #item_table, #expense_table, #line_table')) {
    for (const row of table.querySelectorAll<HTMLTableRowElement>('tr.uir-machine-row, tr[id*="_row_"]')) rawRows.add(row);
  }
  const rows: LiveGlRawLine[] = [];
  for (const tr of rawRows) {
    if (tr.querySelector('th') || tr.classList.contains('uir-machine-header-row') || tr.classList.contains('uir-machine-row-empty') || tr.classList.contains('uir-machine-row-blank') || /(?:^|_)(?:empty|blank)(?:_|$)/i.test(tr.id)) continue;
    const candidates = Array.from(tr.querySelectorAll<Element>('input, select, textarea, [data-field], [data-ns-field], [id], [class]'));
    const value = (...names: string[]): string | number | undefined => {
      for (const name of names) {
        const matching = candidates.filter((el) => {
          const id = el.id.toLowerCase();
          const inputName = el.getAttribute('name')?.toLowerCase() ?? '';
          return el.getAttribute('data-field')?.toLowerCase() === name || el.getAttribute('data-ns-field')?.toLowerCase() === name
            || el.classList.contains(name) || id === name || id.endsWith('_' + name) || id.includes('_' + name + '_')
            || inputName === name || inputName.endsWith('_' + name);
        });
        // A numeric control's observed value takes precedence over enclosing text.
        const el = matching.find((candidate) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(candidate.tagName)) ?? matching[0];
        if (el) return elementValue(el);
      }
      return undefined;
    };
    const text = (...names: string[]) => String(value(...names) ?? '');
    const account = text('account_display', 'account');
    const rawAmount = value('amount', 'grossamt', 'total');
    const amount = parseCurrencyAmount(rawAmount, locale);
    rows.push({
      itemOrAccount: text('item_display', 'item') || account,
      account,
      amount,
      amountSource: rawAmount === undefined ? 'absent' : amount === undefined ? 'invalid' : 'observed',
      debit: parseCurrencyAmount(value('debit'), locale),
      credit: parseCurrencyAmount(value('credit'), locale),
      quantity: parseObservedNumber(value('quantity', 'qty'), locale),
      rate: parseCurrencyAmount(value('rate', 'price'), locale),
      taxAmount: parseCurrencyAmount(value('tax1amt', 'taxamt', 'taxamount'), locale),
      taxCode: text('taxcode_display', 'taxcode'),
      department: text('department_display', 'department'),
      classification: text('class_display', 'class'),
      location: text('location_display', 'location'),
      memo: text('memo', 'description'),
      provenance: { source: 'netsuite-form-dom', asOf: new Date().toISOString(), state: 'estimated' },
    });
  }
  return rows;
}

export function simulateGlImpact(type: SupportedTransactionType, header: HeaderDetails, rawLines: LiveGlRawLine[]): LiveGlSimulationResult {
  const lines: LiveGlLine[] = [];
  const issues: string[] = [];
  let counter = 1;
  const source = header.provenance?.source ?? 'provided-form-values';
  const asOf = header.provenance?.asOf ?? new Date().toISOString();
  const stale = header.provenance?.state === 'stale' || rawLines.some((row) => row.provenance?.state === 'stale');
  const add = (prefix: string, row: Partial<LiveGlLine> & Pick<LiveGlLine, 'lineType'>, front = false) => {
    const line: LiveGlLine = {
      id: `gl-${prefix}-${counter++}`, account: '', entity: header.entity, memo: '', ...row,
      provenance: { source, asOf, state: 'estimated' },
    };
    if (front) lines.unshift(line); else lines.push(line);
  };
  const splitAmount = (amount: number | undefined, debitSide: boolean): Pick<LiveGlLine, 'debit' | 'credit'> => {
    if (!finite(amount)) return { debit: undefined, credit: undefined };
    const debit = debitSide ? Math.max(0, amount) : Math.max(0, -amount);
    const credit = debitSide ? Math.max(0, -amount) : Math.max(0, amount);
    return { debit, credit };
  };
  const amountFor = (row: LiveGlRawLine): number | undefined => {
    // Zero is a genuine amount. Only an absent amount may be estimated from
    // two complete observed operands; invalid supplied amounts stay unknown.
    if (row.amount !== undefined) return observed(row.amount);
    if (row.amountSource === 'invalid') return undefined;
    if (finite(row.quantity) && finite(row.rate)) return multiplyObservedGlAmounts(row.quantity, row.rate);
    return undefined;
  };
  const monetary = type !== 'journal' && type !== 'generic';
  let tax: number | undefined;
  if (monetary) {
    const headerTax = observed(header.taxTotal);
    const allLineTax = rawLines.length > 0 && rawLines.every((row) => finite(row.taxAmount));
    const lineTax = allLineTax ? sumObservedGlAmounts(rawLines.map(row => row.taxAmount)) : undefined;
    tax = headerTax ?? lineTax;
    const taxDifference = headerTax !== undefined && lineTax !== undefined ? sumObservedGlAmounts([headerTax, -lineTax]) : undefined;
    if (taxDifference !== undefined && taxDifference !== 0) issues.push('tax-conflict');
    if (tax === undefined || (allLineTax && lineTax === undefined)
      || (headerTax !== undefined && lineTax !== undefined && taxDifference === undefined)) issues.push('tax-unavailable');
  }
  if (type === 'journal' || type === 'generic') {
    for (const row of rawLines) {
      const direct = row.debit !== undefined || row.credit !== undefined;
      add(type === 'journal' ? 'line' : 'gen', {
        account: row.account ?? '', lineType: 'line',
        ...(type === 'generic' && !direct ? splitAmount(amountFor(row), true) : { debit: observed(row.debit), credit: observed(row.credit) }),
        entity: header.entity, department: row.department, classification: row.classification, location: row.location,
        memo: row.memo || header.memo,
      });
    }
    if (type === 'generic') issues.push('unsupported-allocation');
  } else {
    const sale = type === 'invoice' || type === 'sales-order' || type === 'estimate' || type === 'credit-memo';
    const inverted = type === 'credit-memo' || type === 'vendor-credit';
    const expenseDebit = !sale !== inverted;
    for (const row of rawLines) {
      add(sale ? 'rev' : 'exp', {
        account: row.account ?? '', lineType: sale ? 'revenue' : 'expense', ...splitAmount(amountFor(row), expenseDebit),
        entity: header.entity, department: row.department, classification: row.classification, location: row.location,
        memo: row.memo || row.itemOrAccount || header.memo,
      });
    }
    if (tax === undefined || tax !== 0) add('tax', {
      account: header.taxAccount ?? '', lineType: 'tax', ...splitAmount(tax, expenseDebit),
      memo: t('glSimulationTaxEstimate', 'Estimated tax allocation'),
    });
    const total = observed(header.total);
    if (total === undefined) issues.push('total-unavailable');
    add(sale ? 'ar' : type === 'check' ? 'bank' : 'ap', {
      account: header.account, lineType: sale ? 'receivable' : type === 'check' ? 'bank' : 'payable',
      ...splitAmount(total, !expenseDebit), memo: header.memo,
    }, sale);
    const completeAmounts = rawLines.length > 0 && rawLines.every((row) => finite(amountFor(row)));
    const lineSubtotal = completeAmounts ? sumObservedGlAmounts(rawLines.map(amountFor)) : undefined;
    if (completeAmounts && lineSubtotal === undefined) issues.push('subtotal-unavailable');
    if (finite(header.subtotal) && finite(lineSubtotal)) {
      const difference = sumObservedGlAmounts([header.subtotal, -lineSubtotal]);
      if (difference === undefined) issues.push('subtotal-unavailable');
      else if (difference !== 0) issues.push('subtotal-conflict');
    }
    if (finite(total) && finite(lineSubtotal) && finite(tax)) {
      const difference = sumObservedGlAmounts([total, -lineSubtotal, -tax]);
      if (difference === undefined) issues.push('total-unavailable');
      else if (difference !== 0) issues.push('total-conflict');
    }
  }
  const sum = (side: 'debit' | 'credit') => sumObservedGlAmounts(lines.map(line => line[side]));
  const totalDebit = sum('debit');
  const totalCredit = sum('credit');
  const difference = finite(totalDebit) && finite(totalCredit) ? sumObservedGlAmounts([totalDebit, -totalCredit]) : undefined;
  const variance = difference === undefined ? undefined : Math.abs(difference);
  const arithmeticBalanced = finite(variance) ? variance === 0 : null;
  if (!rawLines.length) issues.push('no-observed-lines');
  if (lines.some((line) => !line.account.trim())) issues.push('account-unavailable');
  if (lines.some((line) => !finite(line.debit) || !finite(line.credit))) issues.push('amount-unavailable');
  if (!finite(totalDebit) || !finite(totalCredit) || !finite(variance)) issues.push('totals-unavailable');
  if (stale) issues.push('stale-observations');
  const incomplete = issues.length > 0;
  const state: ResultProvenance['state'] = stale ? 'stale' : !rawLines.length ? 'unknown' : incomplete ? 'incomplete' : 'estimated';
  for (const line of lines) line.provenance = { source, asOf, state: stale ? 'stale' : !line.account || !finite(line.debit) || !finite(line.credit) ? 'incomplete' : 'estimated' };
  const notice = type === 'sales-order' || type === 'estimate'
    ? t('glSimulationProjected', 'Estimated projected GL from observed form values. Sales orders and estimates are non-posting; account allocations and posting require NetSuite validation.')
    : t('glSimulationEstimated', 'Estimated GL from observed form values; account allocations and posting require NetSuite validation.');
  return {
    transactionType: type, transactionTitle: getTransactionTypeName(type), entity: header.entity, postingAccount: header.account,
    isBalanced: incomplete ? null : arithmeticBalanced, arithmeticBalanced,
    totalDebit,
    totalCredit,
    variance,
    lines, notice, detectedLinesCount: rawLines.length, provenance: { source, asOf, state }, issues,
  };
}
