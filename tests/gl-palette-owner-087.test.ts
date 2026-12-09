// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { redwoodTokenCss } from '../src/core/ui-kit/redwood-tokens';
import { entry as quick, openGlDrawer, unmountGlTriggerButton } from '../src/modules/gl-impact-quick-view/module.entry';
import { entry as live } from '../src/modules/gl-impact-live-simulator/module.entry';

const page = 'https://123.app.netsuite.com/app/accounting/transactions/journal.nl?id=999';
const glUrl = 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999';
const scopes: LifecycleScope[] = [];
const helpers = () => ({ close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
const scope = () => { const value = new LifecycleScope(); scopes.push(value); return value; };
const cssIn = (root: ParentNode) => [...root.querySelectorAll('style')].map(style => style.textContent ?? '').join('\n');
function mount(tree: 'document' | 'shadow', provider = false) {
  const host = document.createElement('section'); document.body.append(host);
  const root = tree === 'shadow' ? host.attachShadow({ mode: 'open' }) : host;
  let shared: HTMLStyleElement | undefined;
  if (provider) {
    shared = document.createElement('style'); shared.textContent = redwoodTokenCss; root.append(shared);
    host.className = 'nsp-rds-scope'; host.dataset.theme = 'dark';
  }
  const container = document.createElement('div'); root.append(container);
  return { host, root, container, shared };
}
function nativeJournal(incomplete = false) {
  const native = document.createElement('section');
  native.innerHTML = `<span id="entity_display">Entity</span><input id="memo" value="Memo"><table id="line_splits">
    <tr class="uir-machine-row"><td data-field="account">Positive</td><td data-field="debit">3</td><td data-field="credit">4</td></tr>
    <tr class="uir-machine-row"><td data-field="account">Negative</td><td data-field="debit">-2</td><td data-field="credit">-2</td></tr>
    <tr class="uir-machine-row"><td data-field="account">Zero</td><td data-field="debit">0</td><td data-field="credit">0</td></tr>
    ${incomplete ? '<tr class="uir-machine-row"><td data-field="account"></td><td data-field="debit"></td><td data-field="credit">1</td></tr>' : ''}
  </table>`;
  document.body.append(native);
  return native;
}
async function fetchedDrawer(incomplete = false) {
  const html = `<html lang="en"><table id="glimpact_splits">
    <tr class="uir-machine-row"><td>Positive</td><td>3</td><td>4</td><td>Yes</td><td>Entity</td><td>Memo</td></tr>
    <tr class="uir-machine-row"><td>Negative</td><td>-2</td><td>-2</td><td>Yes</td><td>Entity</td><td>Memo</td></tr>
    <tr class="uir-machine-row"><td>Zero</td><td>0</td><td>0</td><td>Yes</td><td>Entity</td><td>Memo</td></tr>
    ${incomplete ? '<tr class="uir-machine-row"><td></td><td></td><td>1</td><td></td><td></td><td></td></tr>' : ''}
  </table></html>`;
  const response = new Response(html, { headers: { 'content-type': 'text/html' } });
  Object.defineProperty(response, 'url', { value: glUrl });
  vi.spyOn(window, 'fetch').mockResolvedValueOnce(response);
  const drawer = openGlDrawer('999', document, glUrl, document, page, { url: page, scope: scope() });
  await vi.waitFor(() => expect(drawer.querySelector('tbody')).not.toBeNull());
  return drawer;
}
function amounts(root: ParentNode) {
  return [...root.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('td')].slice(1, 3).map(td => td.textContent));
}
async function exported(root: ParentNode, copySelector: string, csvSelector: string) {
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  let csv = ''; let filename = '';
  const pending: Promise<void>[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { if (!(blob instanceof Blob)) throw new TypeError('GL CSV export must provide a Blob'); pending.push(blob.text().then(text => { csv = text; })); return 'blob:gl-fixture'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
  root.querySelector<HTMLButtonElement>(copySelector)!.click();
  await vi.waitFor(() => expect(clipboard).toHaveBeenCalledOnce());
  root.querySelector<HTMLButtonElement>(csvSelector)!.click();
  await Promise.all(pending);
  return { tsv: clipboard.mock.calls[0][0], csv, filename };
}

beforeEach(() => {
  unmountGlTriggerButton(document); document.body.innerHTML = ''; document.head.innerHTML = '';
  (window as any).happyDOM.setURL(page); document.documentElement.lang = 'en';
});
afterEach(async () => {
  for (const item of scopes.splice(0)) await item.dispose();
  unmountGlTriggerButton(document); vi.restoreAllMocks();
});

describe('GL087 owned palette and rendering tree', () => {
  it.each(['document', 'shadow'] as const)('Quick public panel owns its %s styles and preserves a shared provider on disposal', async tree => {
    const { root, container, shared } = mount(tree, true);
    const owner = scope(); quick.renderPanel!(container, { url: page, scope: owner }, helpers());
    expect(container.querySelector('.nsp-rds-scope')).not.toBeNull();
    expect(cssIn(root)).toContain('.nsp-gl-fetch-btn');
    expect(cssIn(root)).toContain('var(--nsp-rds-button-primary-surface');
    expect(document.head.querySelector('#nsp-gl-impact-styles')).toBeNull();
    await owner.dispose();
    expect(shared!.isConnected).toBe(true);
    expect(cssIn(root)).toBe(redwoodTokenCss);
  });

  it.each(['document', 'shadow'] as const)('Live public panel styles reach its %s tree and only its owner is cleaned', async tree => {
    nativeJournal();
    const a = mount(tree, true); const b = mount(tree, true);
    const ownerA = scope(); const ownerB = scope();
    live.renderPanel!(a.container, { url: page, scope: ownerA }, helpers());
    live.renderPanel!(b.container, { url: page, scope: ownerB }, helpers());
    expect(a.container.querySelector('.nsp-gl-sim-panel.nsp-rds-scope')).not.toBeNull();
    const local = cssIn(a.container);
    expect(local).toContain('.nsp-gl-sim-table-wrap');
    expect(local).toContain('min-width: 420px');
    expect(local).toContain('var(--nsp-rds-font-primary');
    expect(local).toContain('var(--nsp-rds-surface-danger');
    expect(local).toContain('var(--nsp-rds-surface-warning');
    expect(document.head.querySelector('#nsp-gl-live-sim-styles')).toBeNull();
    await ownerA.dispose();
    expect(cssIn(a.root)).toBe(redwoodTokenCss);
    expect(b.container.querySelector('table')).not.toBeNull();
    expect(cssIn(b.container)).toContain('.nsp-gl-sim-table-wrap');
    expect(a.shared!.isConnected && b.shared!.isConnected).toBe(true);
  });

  it.each(['document', 'shadow'] as const)('repeat Live render in a standalone %s tree retains one palette owner', async tree => {
    nativeJournal(); const { container } = mount(tree); const owner = scope();
    live.renderPanel!(container, { url: page, scope: owner }, helpers());
    const firstStyleCount = container.querySelectorAll('style').length;
    expect(firstStyleCount).toBeGreaterThan(0);
    expect(cssIn(container)).toContain('--nsp-rds-text-success:');
    live.renderPanel!(container, { url: page, scope: owner }, helpers());
    expect(container.querySelectorAll('style')).toHaveLength(firstStyleCount);
    expect(container.querySelectorAll('.nsp-gl-sim-panel')).toHaveLength(1);
    await owner.dispose(); expect(container.querySelector('style')).toBeNull();
  });

  it('fetched Quick drawer contains the table floor, uses semantic column colors and removes its standalone provider on close', async () => {
    const drawer = await fetchedDrawer();
    expect(drawer.classList.contains('nsp-rds-scope')).toBe(true);
    const table = drawer.querySelector('table')!;
    expect(table.parentElement?.classList.contains('nsp-gl-table-wrap')).toBe(true);
    expect(cssIn(drawer)).toContain('min-width: 360px');
    expect(cssIn(drawer)).toMatch(/\.nsp-gl-table-wrap\s*\{[^}]*overflow-x:\s*auto/s);
    expect(cssIn(drawer)).toContain('--nsp-rds-text-success:');
    const first = table.querySelectorAll<HTMLElement>('tbody tr:first-child td');
    expect(first[1].style.color).toContain('--nsp-rds-text-success');
    expect(first[2].style.color).toContain('--nsp-rds-text-info');
    expect(amounts(drawer)).toEqual([['3.00', '4.00'], ['-2.00', '-2.00'], ['0.00', '0.00']]);
    drawer.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.click();
    expect(drawer.isConnected).toBe(false);
    expect(document.head.querySelector('#nsp-gl-impact-styles')).toBeNull();
  });

  it('Quick incomplete signed/zero/unknown capture retains exact existing TSV/CSV bytes', async () => {
    const drawer = await fetchedDrawer(true);
    expect(amounts(drawer)).toEqual([['3.00', '4.00'], ['-2.00', '-2.00'], ['0.00', '0.00'], ['Unknown', '1.00']]);
    expect(drawer.querySelector('.nsp-gl-balance-status')?.textContent).toContain('incomplete');
    const output = await exported(drawer, '.nsp-gl-copy-tsv', '.nsp-gl-export-csv');
    expect(output.tsv).toBe('Account\tDebit\tCredit\tEntity\tMemo\nPositive\t3\t4\tEntity\tMemo\nNegative\t-2\t-2\tEntity\tMemo\nZero\t0\t0\tEntity\tMemo\nUnknown\tUnknown\t1\t\t\nTotal\tUnknown\t3\t\t');
    expect(output.csv).toBe('"Account","Debit","Credit","Entity","Memo"\n"Positive","3","4","Entity","Memo"\n"Negative","-2","-2","Entity","Memo"\n"Zero","0","0","Entity","Memo"\n"Unknown","Unknown","1","",""\n"Total","Unknown","3","",""');
    expect(output.filename).toBe('netsuite_gl_impact_999.csv');
  });

  it('Live real journal rows retain signed/zero/unknown semantics and exact existing TSV/CSV bytes', async () => {
    const native = nativeJournal(true); const original = native.innerHTML;
    const { container } = mount('shadow', true);
    live.renderPanel!(container, { url: page, scope: scope() }, helpers());
    expect(amounts(container)).toEqual([['3.00', '4.00'], ['-2.00', '-2.00'], ['0.00', '0.00'], ['Unknown', '1.00']]);
    expect(container.querySelector('.nsp-gl-sim-banner-incomplete')?.textContent).toContain('unknown');
    const first = container.querySelectorAll<HTMLElement>('tbody tr:first-child td');
    expect(first[1].style.color).toContain('--nsp-rds-text-success');
    expect(first[2].style.color).toContain('--nsp-rds-text-info');
    const output = await exported(container, '.nsp-gl-sim-action-btn:nth-child(2)', '.nsp-gl-sim-action-btn:nth-child(3)');
    expect(output.tsv).toBe('Account\tDebit\tCredit\tEntity\tDepartment\tClass\tLocation\tMemo\nPositive\t3.00\t4.00\tEntity\t\t\t\tMemo\nNegative\t-2.00\t-2.00\tEntity\t\t\t\tMemo\nZero\t0.00\t0.00\tEntity\t\t\t\tMemo\nUnknown\tUnknown\t1.00\tEntity\t\t\t\tMemo\nTotal\tUnknown\t3.00\t\t\t\t\t');
    expect(output.csv).toBe('"Account","Debit","Credit","Entity","Department","Class","Location","Memo"\n"Positive","3.00","4.00","Entity","","","","Memo"\n"Negative","-2.00","-2.00","Entity","","","","Memo"\n"Zero","0.00","0.00","Entity","","","","Memo"\n"Unknown","Unknown","1.00","Entity","","","","Memo"\n"Total","Unknown","3.00","","","","",""');
    expect(output.filename).toMatch(/^simulation_gl_impact_journal_\d+\.csv$/);
    expect(native.innerHTML).toBe(original);
  });
});
