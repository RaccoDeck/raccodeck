// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { extractSublistRows, simulateGlImpact, type HeaderDetails, type LiveGlRawLine } from '../src/modules/gl-impact-live-simulator/live-gl-engine';
import { computeLiveSimulation, entry as liveEntry } from '../src/modules/gl-impact-live-simulator/module.entry';
import { openGlDrawer, parseGlImpactHtml, unmountGlTriggerButton } from '../src/modules/gl-impact-quick-view/module.entry';
import { getLocaleSnapshot, setTestLocale, t } from '../src/ui/i18n';

const origin = 'https://test123.app.netsuite.com';
const glUrl = `${origin}/app/accounting/transactions/glimpact.nl?id=12`;
const header: HeaderDetails = { entity: 'E', account: 'AR', memo: 'Memo', currency: '' };
const scopes: LifecycleScope[] = [];
let clipboard: ReturnType<typeof vi.spyOn>;
let blobs: Blob[];
let filenames: string[];
function page(path: string, locale: string, markup: string, ui: 'en' | 'fr' = 'en') {
  (window as any).happyDOM.setURL(`${origin}/app/accounting/transactions/${path}?id=12`);
  document.documentElement.lang = locale; setTestLocale(ui);
  expect(getLocaleSnapshot().language).toBe(ui); document.body.innerHTML = markup;
}
const cells = (root: ParentNode, selector: string) => Array.from(root.querySelectorAll(selector), row => Array.from(row.children, cell => cell.textContent));
function mountLive() {
  const container = document.createElement('section'); document.body.append(container);
  const scope = new LifecycleScope(); scopes.push(scope);
  liveEntry.renderPanel!(container, { url: location.href, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
  return container;
}
function quoted(rows: readonly (readonly string[])[]) { return rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\n'); }
const liveHeaders = ['Account', 'Debit', 'Credit', 'Entity', 'Department', 'Class', 'Location', 'Memo'];
async function liveExports(panel: HTMLElement) {
  const actions = panel.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn');
  await actions[1].onclick!.call(actions[1], new PointerEvent('click')); actions[2].click();
  expect(clipboard).toHaveBeenCalledOnce(); expect(blobs).toHaveLength(1);
  return { tsv: clipboard.mock.calls[0][0] as string, csv: await blobs[0].text(), filename: filenames[0] };
}
beforeEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>'; blobs = []; filenames = [];
  clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { if (!(blob instanceof Blob)) throw new TypeError('Unexpected MediaSource in GL export fixture'); blobs.push(blob); return 'blob:gl-decimal-test'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { filenames.push(this.download); });
});
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  unmountGlTriggerButton(document); vi.restoreAllMocks(); setTestLocale('en');
});

describe('mounted GL admitted-decimal integrity .102', () => {
  it.each(['en', 'fr', 'numeric-no-locale'] as const)('preserves journal fractions in displayed rows, Total and exact eight-column bytes: %s', async mode => {
    const amount = mode === 'fr' ? '0,006' : '0.006';
    const field = (name: string) => mode === 'numeric-no-locale' ? `<input type="number" name="${name}" value="0.006">` : `<span data-field="${name}">${amount}</span>`;
    page('journal.nl', mode === 'numeric-no-locale' ? '' : mode, '<span id="entity_display">E</span><input id="memo" value="Memo"><table id="line_splits">' + ['A', 'B'].map(account => `<tr class="uir-machine-row"><td data-field="account">${account}</td><td>${field('debit')}</td><td>${field('credit')}</td></tr>`).join('') + '</table>', mode === 'fr' ? 'fr' : 'en');
    const raw = extractSublistRows(document); const result = computeLiveSimulation(document); const panel = mountLive();
    const output = await liveExports(panel); // Exercise actual actions before assertions.
    const rows = [liveHeaders, ['A', '0.006', '0.006', 'E', '', '', '', 'Memo'], ['B', '0.006', '0.006', 'E', '', '', '', 'Memo'], ['Total', '0.012', '0.012', '', '', '', '', '']];
    expect.soft(output.tsv).toBe(rows.map(row => row.join('\t')).join('\n')); expect.soft(output.csv).toBe(quoted(rows));
    expect.soft(raw.map(row => [row.debit, row.credit])).toEqual([[0.006, 0.006], [0.006, 0.006]]);
    expect.soft(result).toMatchObject({ totalDebit: 0.012, totalCredit: 0.012, variance: 0, isBalanced: true });
    expect.soft(cells(panel, 'tbody tr').map(row => row.slice(1, 3))).toEqual([['0.006', '0.006'], ['0.006', '0.006']]);
    expect.soft(cells(panel, 'tfoot tr')[0].slice(1, 3)).toEqual(['0.012', '0.012']);
    expect(output.filename).toMatch(/^simulation_gl_impact_journal_\d+\.csv$/); expect(getLocaleSnapshot().language).toBe(mode === 'fr' ? 'fr' : 'en');
  });

  it('formats mixed cent, signed and exponent cells individually without formula-sensitive numeric text', async () => {
    const values = [0.006, 0, 0.01, -0.006, 1e-7];
    page('journal.nl', '', '<span id="entity_display">E</span><input id="memo" value="=memo"><table id="line_splits">' + values.map((value, index) => `<tr class="uir-machine-row"><td data-field="account">${index === 0 ? '=account' : 'A' + index}</td><td><input type="number" name="debit" value="${value}"></td><td><input type="number" name="credit" value="${value}"></td></tr>`).join('') + '</table>');
    const panel = mountLive(); const output = await liveExports(panel); const lexemes = ['0.006', '0.00', '0.01', '-0.006', '1e-7'];
    const rows = [liveHeaders, ...lexemes.map((value, index) => [index === 0 ? "'=account" : 'A' + index, value, value, 'E', '', '', '', "'=memo"]), ['Total', '0.0100001', '0.0100001', '', '', '', '', '']];
    expect.soft(output.tsv).toBe(rows.map(row => row.join('\t')).join('\n')); expect.soft(output.csv).toBe(quoted(rows));
    expect.soft(cells(panel, 'tbody tr').map(row => row[1])).toEqual(lexemes); expect(output.tsv).not.toContain("'-0.006");
  });

  const quickCases = [
    { name: 'response EN', responseLocale: 'en', sourceLocale: 'fr', raw: '0.006', value: 0.006 },
    { name: 'response FR', responseLocale: 'fr', sourceLocale: 'en', raw: '0,006', value: 0.006 },
    { name: 'source EN fallback', responseLocale: '', sourceLocale: 'en', raw: '0.004', value: 0.004 },
    { name: 'source FR fallback', responseLocale: '', sourceLocale: 'fr', raw: '0,004', value: 0.004 },
  ];
  it.each(quickCases)('compares all admitted Quick digits and preserves display/raw five-column bytes: $name', async testCase => {
    page('custinvc.nl', testCase.sourceLocale, `<a href="${glUrl}">GL Impact</a>`, testCase.sourceLocale === 'fr' ? 'fr' : 'en');
    const html = `<html lang="${testCase.responseLocale}"><body><table id="glimpact_splits"><tr><td>A</td><td>${testCase.raw}</td><td>0</td><td>Yes</td><td>E</td><td>=memo</td></tr></table></body></html>`;
    const response = new Response(html, { headers: { 'content-type': 'text/html' } }); Object.defineProperty(response, 'url', { value: glUrl }); vi.spyOn(window, 'fetch').mockResolvedValue(response);
    const drawer = openGlDrawer('12', document); await vi.waitFor(() => expect(drawer.querySelector('tbody tr')).toBeTruthy());
    const badge = drawer.querySelector('.nsp-gl-balance-status')!.textContent;
    const copy = drawer.querySelector<HTMLButtonElement>('.nsp-gl-copy-tsv')!; await copy.onclick!.call(copy, new PointerEvent('click')); drawer.querySelector<HTMLButtonElement>('.nsp-gl-export-csv')!.click();
    const rows = [['Account', 'Debit', 'Credit', 'Entity', 'Memo'], ['A', String(testCase.value), '0', 'E', "'=memo"], ['Total', String(testCase.value), '0', '', '']];
    expect.soft(clipboard.mock.calls[0][0]).toBe(rows.map(row => row.join('\t')).join('\n')); expect.soft(await blobs[0].text()).toBe(quoted(rows));
    expect.soft(cells(drawer, 'tbody tr')[0].slice(1, 3)).toEqual([String(testCase.value), '0.00']);
    expect.soft(cells(drawer, 'tfoot tr')[0].slice(1, 3)).toEqual([String(testCase.value), '0.00']);
    expect.soft(badge).toContain(t('glImpactImbalanced', 'Captured totals differ (estimate)'));
    expect.soft(parseGlImpactHtml(html, testCase.sourceLocale)).toMatchObject({ totalDebit: testCase.value, totalCredit: 0, isBalanced: false, arithmeticBalanced: false });
    expect(filenames[0]).toBe('netsuite_gl_impact_12.csv'); expect(getLocaleSnapshot().language).toBe(testCase.sourceLocale === 'fr' ? 'fr' : 'en');
    drawer.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.click();
  });

  it.each(['en', 'fr'] as const)('leaves header versus locally derived fraction explicitly incomplete: %s', async locale => {
    const value = (amount: string) => locale === 'fr' ? amount.replace('.', ',') : amount;
    page('custinvc.nl', locale, `<span id="account_display">AR</span><input id="total" value="${value('0.01')}"><input id="subtotal" value="${value('0.01')}"><input id="taxtotal" value="0"><table id="item_splits"><tr class="uir-machine-row"><td data-field="account">Revenue</td><td data-field="quantity">${value('0.2')}</td><td data-field="rate">${value('0.03')}</td></tr></table>`, locale);
    const result = computeLiveSimulation(document); const panel = mountLive(); const output = await liveExports(panel);
    expect.soft(result).toMatchObject({ totalDebit: 0.01, totalCredit: 0.006, variance: 0.004, arithmeticBalanced: false, isBalanced: null });
    expect.soft(result.issues).toEqual(expect.arrayContaining(['subtotal-conflict', 'total-conflict']));
    expect.soft(result.lines.find(row => row.lineType === 'revenue')?.credit).toBe(0.006); expect.soft(output.tsv).toContain('Revenue\t0.00\t0.006');
    expect.soft(cells(panel, 'tfoot tr')[0].slice(1, 3)).toEqual(['0.01', '0.006']);
  });

  it('keeps missing locale amounts unknown instead of fabricating fractional zero', () => {
    const data = parseGlImpactHtml('<table id="glimpact_splits"><tr><td>A</td><td>0.006</td><td>0</td><td>Yes</td></tr></table>');
    expect(data).toMatchObject({ totalDebit: undefined, totalCredit: 0, isBalanced: null });
    expect(data.rows[0].debit).toBeUndefined();
  });

  it('retains incomplete second gesture and disposal export guard with decimal totals', async () => {
    page('custinvc.nl', 'en', '<span id="account_display">AR</span><input id="total" value="0.006"><input id="taxtotal" value="0"><table id="item_splits"><tr class="uir-machine-row"><td data-field="account">Revenue</td><td data-field="amount">0.006</td></tr></table>');
    const panel = mountLive(); document.querySelector('#total')!.remove(); const exportButton = panel.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[2];
    exportButton.click(); expect(blobs).toHaveLength(0); exportButton.click(); expect(blobs).toHaveLength(1); expect(await blobs[0].text()).toContain('Unknown');
    await scopes[0].dispose(); exportButton.click(); expect(blobs).toHaveLength(1);
  });

  it('does not announce copied success after disposal during a fractional clipboard wait', async () => {
    page('journal.nl', 'en', '<table id="line_splits"><tr class="uir-machine-row"><td data-field="account">A</td><td data-field="debit">0.006</td><td data-field="credit">0.006</td></tr></table>');
    const panel = mountLive(); let resolve!: () => void; clipboard.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    const copy = panel.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn')[1]; const pending = copy.onclick!.call(copy, new PointerEvent('click'));
    await scopes[0].dispose(); resolve(); await pending; expect(panel.querySelector('.nsp-gl-sim-panel')).toBeNull(); expect(blobs).toHaveLength(0);
  });
});

describe('whole decimal GL aggregates and every public Number boundary', () => {
  function journal(debits: number[], credits = debits) {
    return simulateGlImpact('journal', header, debits.map((debit, index) => ({ itemOrAccount: 'A', account: 'A', debit, credit: credits[index] })));
  }
  const large = 2 ** 53;
  it.each([[large, 1], [1, 1e-17], [1e308, 1e308]].map(values => ({ values })))('does not favor equal unsupported aggregate sides: $values', ({ values }) => {
    const result = journal(values); expect(result.totalDebit).toBeUndefined(); expect(result.totalCredit).toBeUndefined(); expect(result.variance).toBeUndefined(); expect(result.isBalanced).toBeNull(); expect(result.arithmeticBalanced).toBeNull();
    expect(result.lines.map(row => row.debit)).toEqual(values); expect(result.issues).toContain('totals-unavailable');
    const html = `<html lang="en"><body><table id="glimpact_splits">${values.map(value => `<tr><td>A</td><td>${String(value)}</td><td>${String(value)}</td><td>Yes</td></tr>`).join('')}</table></body></html>`;
    const quick = parseGlImpactHtml(html); expect(quick.totalDebit).toBeUndefined(); expect(quick.totalCredit).toBeUndefined(); expect(quick.isBalanced).toBeNull();
  });
  it('materializes 2^53+2 exactly while 2^53+1 remains unknown', () => {
    expect(journal([large, 2])).toMatchObject({ totalDebit: large + 2, totalCredit: large + 2, variance: 0, isBalanced: true });
    expect(journal([large, 1]).totalDebit).toBeUndefined();
  });
  it.each([
    ...[[large, 1, -large], [large, -large, 1], [1, large, -large], [-large, 1, large], [-large, large, 1], [1, -large, large]].map(values => ({ values, expected: 1 })),
    ...[[1e308, 1e308, -1e308], [1e308, -1e308, 1e308], [-1e308, 1e308, 1e308]].map(values => ({ values, expected: 1e308 })),
  ])('accumulates every decimal term before one finite conversion: $values', ({ values, expected }) => {
    const result = journal(values); expect(result).toMatchObject({ totalDebit: expected, totalCredit: expected, variance: 0, isBalanced: true }); expect(result.lines.map(row => row.debit)).toEqual(values);
  });
  it('preserves finite 1e307 and nonzero Number.MIN_VALUE rather than cent-rounding them', () => {
    for (const amount of [1e307, Number.MIN_VALUE]) expect(journal([amount])).toMatchObject({ totalDebit: amount, totalCredit: amount, variance: 0, isBalanced: true });
    expect(journal([1e308], [-1e308])).toMatchObject({ totalDebit: 1e308, totalCredit: -1e308, variance: undefined, arithmeticBalanced: null, isBalanced: null });
  });
  it('adds local 0.1 and 0.2 decimals but retains already admitted numeric noise', () => {
    expect(journal([0.1, 0.2], [0.3, 0])).toMatchObject({ totalDebit: 0.3, totalCredit: 0.3, variance: 0, isBalanced: true });
    const observedNoise = 0.1 + 0.2; const result = journal([observedNoise], [0.3]);
    expect(result).toMatchObject({ totalDebit: observedNoise, totalCredit: 0.3, variance: 4e-17, arithmeticBalanced: false, isBalanced: false }); expect(result.lines[0].debit).toBe(observedNoise);
  });
  it.each([{ quantity: Number.MIN_VALUE, rate: 0.1 }, { quantity: 1e308, rate: 10 }, { quantity: 1.2345678901234567, rate: 1.2345678901234567 }])('keeps unmaterializable local quantity/rate unknown: %j', operands => {
    const row: LiveGlRawLine = { itemOrAccount: 'A', account: 'Revenue', amountSource: 'absent', ...operands };
    const result = simulateGlImpact('invoice', { ...header, total: 0, taxTotal: 0 }, [row]); expect(result.lines.find(line => line.lineType === 'revenue')?.credit).toBeUndefined(); expect(result.isBalanced).toBeNull(); expect(row).toMatchObject(operands);
  });
  it('derives decimal 3*0.1 without erasing a supplied invalid amount or true zero', () => {
    const row: LiveGlRawLine = { itemOrAccount: 'A', account: 'Revenue', amountSource: 'absent', quantity: 3, rate: 0.1 };
    const result = simulateGlImpact('invoice', { ...header, total: 0.3, subtotal: 0.3, taxTotal: 0 }, [row]); expect(result.isBalanced).toBe(true); expect(result.lines.find(line => line.lineType === 'revenue')?.credit).toBe(0.3);
    expect(simulateGlImpact('invoice', { ...header, total: 0.3, taxTotal: 0 }, [{ ...row, amountSource: 'invalid' }]).isBalanced).toBeNull();
    expect(simulateGlImpact('invoice', { ...header, total: 0, taxTotal: 0 }, [{ ...row, amountSource: 'observed', amount: 0 }]).isBalanced).toBe(true);
  });
  it.each(['subtotal', 'tax'] as const)('does not silently accept an unsupported %s comparison aggregate', comparison => {
    const rows: LiveGlRawLine[] = [large, 1].map(value => ({ itemOrAccount: 'A', account: 'Revenue', amount: comparison === 'subtotal' ? value : 0, taxAmount: comparison === 'tax' ? value : 0 }));
    const result = simulateGlImpact('invoice', { ...header, total: comparison === 'subtotal' ? large : 0, subtotal: comparison === 'subtotal' ? large : 0, taxTotal: 0 }, rows);
    expect(result.isBalanced).toBeNull(); expect(result.issues).toContain(comparison === 'tax' ? 'tax-unavailable' : 'subtotal-unavailable');
  });
  it('keeps exact fractional tax/header conflicts and absent evidence explicit', () => {
    const rows = [{ itemOrAccount: 'A', account: 'Revenue', amount: 0.006, taxAmount: 0.004 }];
    const conflict = simulateGlImpact('invoice', { ...header, total: 0.016, subtotal: 0.006, taxTotal: 0.01, taxAccount: 'Tax' }, rows);
    expect(conflict.isBalanced).toBeNull(); expect(conflict.issues).toContain('tax-conflict');
    for (const missing of ['total', 'tax', 'account'] as const) {
      const supplied = { ...header, total: missing === 'total' ? undefined : 0.006, taxTotal: missing === 'tax' ? undefined : 0, account: missing === 'account' ? '' : 'AR' };
      const result = simulateGlImpact('invoice', supplied, [{ ...rows[0], taxAmount: undefined }]); expect(result.isBalanced).toBeNull();
    }
  });
});
