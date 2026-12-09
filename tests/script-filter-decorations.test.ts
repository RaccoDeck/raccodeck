// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acquireScriptFilterDecoration, calculateVisibleSlotWidth, type ScriptFilterDecorationLease } from '../src/core/netsuite/script-filter-decorations';

// Faithful structural fixture only. Happy DOM does not establish native layout.
function fixture() {
  document.body.innerHTML = `<form id="scriptnote_main_form" class="uir-machine-form">
    <table><tbody><tr style="display:flex">
      ${['from', 'to'].map((suffix) => `<td><div class="uir-field-wrapper"><span class="uir-field"><span id="scriptnote_ScriptNote_DATE${suffix}_fs" class="effectStatic uir-field-input" style="display:inline"><input id="ScriptNote_DATE${suffix}" class="input uir-field--auto-size uir-input-text" type="text"><span class="field_widget_pos uir-field-widget">calendar</span></span></span></div></td>`).join('')}
    </tr></tbody></table><div class="uir-list-control-bar">native bar</div>
  </form>`;
  return {
    form: document.querySelector('form')!,
    table: document.querySelector('table')!,
    row: document.querySelector('tr')!,
    bar: document.querySelector('.uir-list-control-bar')!,
    from: document.querySelector<HTMLInputElement>('#ScriptNote_DATEfrom')!,
    to: document.querySelector<HTMLInputElement>('#ScriptNote_DATEto')!,
  };
}

function wrappedFixture() {
  document.body.innerHTML = `<form id="scriptnote_main_form" class="uir-machine-form">
    <div class="uir-list-filters"><table><tbody><tr style="display:flex">
      ${['from', 'to'].map((suffix) => `<td><div class="uir-field-wrapper"><span class="uir-field"><span id="scriptnote_ScriptNote_DATE${suffix}_fs" class="effectStatic uir-field-input" style="display:inline"><input id="ScriptNote_DATE${suffix}" class="input uir-field--auto-size uir-input-text" type="text"><span class="field_widget_pos uir-field-widget">calendar</span></span></span></div></td>`).join('')}
    </tr></tbody></table></div><div class="uir-list-control-bar">native bar</div><div></div>
  </form>`;
  return {
    form: document.querySelector('form')!,
    block: document.querySelector<HTMLElement>('.uir-list-filters')!,
    table: document.querySelector('table')!,
    bar: document.querySelector('.uir-list-control-bar')!,
    from: document.querySelector<HTMLInputElement>('#ScriptNote_DATEfrom')!,
  };
}

function decoration(owner = 'date') {
  const node = document.createElement('span');
  node.setAttribute(`data-nsp-${owner}`, '1');
  node.setAttribute('data-nsp-script-filter-annotation', owner);
  node.textContent = owner === 'date' ? 'DD/MM/YYYY' : '0 / 255';
  return node;
}

const reserve = () => document.querySelector<HTMLElement>('[data-nsp-script-filter-decorations]');
const leases: ScriptFilterDecorationLease[] = [];
function acquire(control: HTMLInputElement, owner: 'date' | 'maxlength', node = decoration(owner)) {
  const lease = acquireScriptFilterDecoration(control, owner, node);
  if (lease) leases.push(lease);
  return lease;
}

describe('Script filter decoration leases (structure and lifetime)', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  afterEach(() => {
    leases.splice(0).forEach((lease) => lease.dispose());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['date', 'maxlength'] as const)('places %s outside the native filter table', (owner) => {
    const { form, table, bar, from } = fixture();
    const nativeMarkup = table.outerHTML;
    const node = decoration(owner);
    expect(acquire(from, owner, node)).toBeDefined();
    expect(table.nextElementSibling).toBe(reserve());
    expect(reserve()?.nextElementSibling).toBe(bar);
    expect(reserve()?.parentElement).toBe(form);
    expect(reserve()?.contains(node)).toBe(true);
    expect(table.outerHTML).toBe(nativeMarkup);
    expect(form.getAttribute('style')).toBeNull();
  });

  it('places the reserve after the one attested wrapped filter block', () => {
    const { form, block, table, bar, from } = wrappedFixture();
    const nativeTable = table.outerHTML;
    expect(acquire(from, 'date')).toBeDefined();
    expect(block.nextElementSibling).toBe(reserve());
    expect(reserve()?.nextElementSibling).toBe(bar);
    expect(reserve()?.parentElement).toBe(form);
    expect(table.outerHTML).toBe(nativeTable);
  });

  it.each(['extra-block', 'extra-table', 'nested-table', 'reparented-block'] as const)('fails closed for an invalid wrapped filter surface: %s', (kind) => {
    const { form, block, bar, from } = wrappedFixture();
    if (kind === 'extra-block') form.insertBefore(block.cloneNode(true), bar);
    if (kind === 'extra-table') block.append(document.createElement('table'));
    if (kind === 'nested-table') { const table = block.querySelector('table')!; const nested = document.createElement('div'); table.replaceWith(nested); nested.append(table); }
    if (kind === 'reparented-block') form.append(block);
    expect(acquire(from, 'date')).toBeUndefined();
    expect(reserve()).toBeNull();
  });

  it.each(['replacement', 'reparenting'] as const)('retires wrapped leases after filter block %s', (kind) => {
    const { form, block, bar, from } = wrappedFixture();
    const node = decoration();
    const lease = acquire(from, 'date', node)!;
    if (kind === 'replacement') block.replaceWith(block.cloneNode(true));
    else form.append(block);
    lease.update();
    expect(node.isConnected).toBe(false);
    expect(reserve()).toBeNull();
    expect(form.querySelector('.uir-list-control-bar')).toBe(bar);
  });

  it.each([['date', 'maxlength'], ['maxlength', 'date']] as const)('orders contributions independently of acquisition: %s then %s', (first, second) => {
    const { from } = fixture();
    const nodes = { date: decoration('date'), maxlength: decoration('maxlength') };
    acquire(from, first, nodes[first]);
    acquire(from, second, nodes[second]);
    expect([...nodes.date.parentElement!.children]).toEqual([nodes.date, nodes.maxlength]);
    expect(document.querySelectorAll('[data-nsp-script-filter-decorations]')).toHaveLength(1);
  });

  it('shares the reserve across fields and preserves peer owners during cleanup', () => {
    const { from, to } = fixture();
    const first = decoration();
    const peer = decoration('maxlength');
    const second = decoration();
    const a = acquire(from, 'date', first)!;
    const b = acquire(from, 'maxlength', peer)!;
    const c = acquire(to, 'date', second)!;
    expect(first.parentElement).toBe(peer.parentElement);
    expect(first.parentElement).not.toBe(second.parentElement);
    a.dispose();
    expect(first.isConnected).toBe(false);
    expect(peer.isConnected).toBe(true);
    expect(second.isConnected).toBe(true);
    b.dispose();
    expect(second.isConnected).toBe(true);
    c.dispose();
    expect(reserve()).toBeNull();
  });

  it('reuses an identical acquisition and ignores the old disposer after replacement', () => {
    const { from } = fixture();
    const oldNode = decoration();
    const old = acquire(from, 'date', oldNode)!;
    expect(acquire(from, 'date', oldNode)).toBe(old);
    const newNode = decoration();
    const current = acquire(from, 'date', newNode)!;
    old.update();
    old.dispose();
    expect(oldNode.isConnected).toBe(false);
    expect(newNode.isConnected).toBe(true);
    current.dispose();
    expect(reserve()).toBeNull();
  });

  it.each(['form', 'table', 'row', 'control'] as const)('retires a stale lease after %s replacement without resurrection', (target) => {
    const { form, table, row, from } = fixture();
    const node = decoration();
    const lease = acquire(from, 'date', node)!;
    const replaced = { form, table, row, control: from }[target];
    const replacement = replaced.cloneNode(true) as HTMLElement;
    // Native redraws do not reproduce extension-owned reserve nodes.
    replacement.querySelector('[data-nsp-script-filter-decorations]')?.remove();
    replaced.replaceWith(replacement);
    lease.update();
    lease.update();
    expect(node.isConnected).toBe(false);
    expect(reserve()).toBeNull();
  });

  it('does not resurrect an externally detached decoration', () => {
    const { from } = fixture();
    const node = decoration();
    const lease = acquire(from, 'date', node)!;
    node.remove();
    lease.update();
    expect(node.isConnected).toBe(false);
    expect(reserve()).toBeNull();
  });

  it.each(['slot', 'reserve'] as const)('retires annotations when their owned %s is detached', (target) => {
    const { from } = fixture();
    const node = decoration();
    const lease = acquire(from, 'date', node)!;
    (target === 'slot' ? node.parentElement! : reserve()!).remove();
    lease.update();
    expect(reserve()).toBeNull();
    expect(node.parentElement).toBeNull();
  });

  it.each(['slot', 'reserve'] as const)('rejects its own %s as a contribution', (target) => {
    const { from, to } = fixture();
    const node = decoration();
    acquire(from, 'date', node);
    const container = target === 'slot' ? node.parentElement! : reserve()!;
    expect(acquire(to, 'maxlength', container)).toBeUndefined();
    expect(node.isConnected).toBe(true);
  });

  it.each(['duplicate-form', 'wrong-form', 'nested-table', 'extra-filter-table', 'duplicate-bar', 'missing-wrapper', 'bar-control', 'interposed-native', 'orphaned-reserve'] as const)('rejects an ineligible or ambiguous surface: %s', (kind) => {
    const { form, table, bar, from } = fixture();
    if (kind === 'duplicate-form') document.body.append(form.cloneNode(true));
    if (kind === 'wrong-form') form.id = 'other_main_form';
    if (kind === 'nested-table') { const div = document.createElement('div'); form.prepend(div); div.append(table); }
    if (kind === 'extra-filter-table') form.insertBefore(document.createElement('table'), table);
    if (kind === 'duplicate-bar') form.append(bar.cloneNode(true));
    if (kind === 'missing-wrapper') from.closest('.uir-field-wrapper')!.className = '';
    if (kind === 'bar-control') bar.append(from);
    if (kind === 'interposed-native' || kind === 'orphaned-reserve') {
      const extra = document.createElement('div');
      if (kind === 'orphaned-reserve') extra.setAttribute('data-nsp-script-filter-decorations', '1');
      table.insertAdjacentElement('afterend', extra);
    }
    expect(acquire(from, 'date')).toBeUndefined();
    if (kind !== 'orphaned-reserve') expect(reserve()).toBeNull();
    else expect(document.querySelectorAll('[data-nsp-script-filter-decorations]')).toHaveLength(1);
  });

  it.each(['control', 'ancestor', 'native-widget', 'foreign-document', 'unowned', 'contains-control'] as const)('rejects unsafe decoration: %s', (kind) => {
    const { from } = fixture();
    let node: HTMLElement = decoration();
    if (kind === 'control') node = from;
    if (kind === 'ancestor') node = from.parentElement!;
    if (kind === 'native-widget') node = from.nextElementSibling as HTMLElement;
    if (kind === 'foreign-document') node = document.implementation.createHTMLDocument().createElement('span');
    if (kind === 'unowned') node = document.createElement('span');
    if (kind === 'contains-control') node.append(document.createElement('input'));
    expect(acquire(from, 'date', node)).toBeUndefined();
    expect(reserve()).toBeNull();
  });

  it('rejects stealing a decoration from another control or owner', () => {
    const { from, to } = fixture();
    const node = decoration();
    acquire(from, 'date', node);
    expect(acquire(to, 'date', node)).toBeUndefined();
    expect(acquire(from, 'maxlength', node)).toBeUndefined();
    expect(node.isConnected).toBe(true);
  });

  it.each(['hidden-input', 'hidden-form', 'hidden-wrapper', 'css-hidden-form', 'css-hidden-input', 'unrecognized-input', 'missing-native-class', 'wrong-span-id', 'wrong-span-class', 'lookalike-table'] as const)('rejects unsupported native target: %s', (kind) => {
    const { form, table, from } = fixture();
    if (kind === 'hidden-input') from.type = 'hidden';
    if (kind === 'hidden-form') form.hidden = true;
    if (kind === 'hidden-wrapper') from.parentElement!.hidden = true;
    if (kind === 'css-hidden-form') form.style.display = 'none';
    if (kind === 'css-hidden-input') from.style.visibility = 'hidden';
    if (kind === 'unrecognized-input') from.id = 'other_filter';
    if (kind === 'missing-native-class') from.classList.remove('uir-input-text');
    if (kind === 'wrong-span-id') from.parentElement!.id = 'other_fs';
    if (kind === 'wrong-span-class') from.parentElement!.classList.remove('effectStatic');
    if (kind === 'lookalike-table') {
      table.innerHTML = '<tbody><tr><td><div class="uir-field-wrapper"><input id="other_filter"></div></td></tr></tbody>';
      const other = table.querySelector<HTMLInputElement>('input')!;
      expect(acquire(other, 'date')).toBeUndefined();
      expect(reserve()).toBeNull();
      return;
    }
    const native = form.outerHTML;
    expect(acquire(from, 'date')).toBeUndefined();
    expect(form.outerHTML).toBe(native);
  });

  it.each(['generic-data', 'generic-class', 'wrong-owner'] as const)('requires the explicit annotation owner: %s', (kind) => {
    const { from } = fixture();
    const node = decoration();
    node.removeAttribute('data-nsp-script-filter-annotation');
    if (kind === 'generic-class') node.className = 'nsp-other-module';
    if (kind === 'wrong-owner') node.setAttribute('data-nsp-script-filter-annotation', 'maxlength');
    expect(acquire(from, 'date', node)).toBeUndefined();
    expect(node.parentElement).toBeNull();
    expect(reserve()).toBeNull();
  });

  it.each(['label', 'text-span', 'cell', 'row', 'empty-wrapper'] as const)('never adopts marked connected native %s', (kind) => {
    const { from, row } = fixture();
    let node: HTMLElement;
    if (kind === 'cell') node = from.closest('td')!;
    else if (kind === 'row') node = row;
    else {
      node = document.createElement(kind === 'label' ? 'label' : kind === 'empty-wrapper' ? 'div' : 'span');
      if (kind === 'empty-wrapper') node.className = 'uir-field-wrapper';
      else node.textContent = 'Native From label';
      row.firstElementChild!.prepend(node);
    }
    node.setAttribute('data-nsp-script-filter-annotation', 'date');
    node.setAttribute('data-nsp-other-module', '1');
    const native = document.body.innerHTML;
    expect(acquire(from, 'date', node)).toBeUndefined();
    expect(document.body.innerHTML).toBe(native);
  });

  it.each(['label', 'td', 'tr', 'uir-field-wrapper', 'uir-field-input'] as const)('rejects detached native structure even with the explicit marker: %s', (kind) => {
    const { from } = fixture();
    const node = decoration();
    const native = document.createElement(kind.startsWith('uir-') ? 'span' : kind);
    if (kind.startsWith('uir-')) native.className = kind;
    node.append(native);
    expect(acquire(from, 'date', node)).toBeUndefined();
    expect(reserve()).toBeNull();
  });

  it('accepts native controls carrying unrelated extension markers', () => {
    const { from } = fixture();
    from.setAttribute('data-nsp-field-id', 'ScriptNote_DATEfrom');
    expect(acquire(from, 'maxlength')).toBeDefined();
  });

  it('rejects duplicate recognized control IDs without changing native nodes', () => {
    const { from, form } = fixture();
    form.append(from.cloneNode());
    const native = form.outerHTML;
    expect(acquire(from, 'date')).toBeUndefined();
    expect(form.outerHTML).toBe(native);
  });

  it('retires a newly hidden field while preserving the visible peer field', () => {
    const { from, to } = fixture();
    const date = decoration();
    const counter = decoration('maxlength');
    const peer = decoration();
    const lease = acquire(from, 'date', date)!;
    acquire(from, 'maxlength', counter);
    acquire(to, 'date', peer);
    from.closest<HTMLElement>('.uir-field-wrapper')!.style.display = 'none';
    lease.update();
    expect(date.isConnected).toBe(false);
    expect(counter.isConnected).toBe(false);
    expect(peer.isConnected).toBe(true);
    expect(from.isConnected).toBe(true);
    expect(reserve()).not.toBeNull();
  });

  it('releases resize resources after the final owner and ignores late callbacks', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    });
    const { from } = fixture();
    const node = decoration();
    const lease = acquire(from, 'date', node)!;
    lease.dispose();
    expect(disconnect).toHaveBeenCalled();
    for (const callback of callbacks) callback([], {} as ResizeObserver);
    window.dispatchEvent(new Event('resize'));
    expect(reserve()).toBeNull();
    expect(node.isConnected).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('Script filter decoration geometry arithmetic (synthetic metrics only)', () => {
  afterEach(() => { leases.splice(0).forEach((lease) => lease.dispose()); vi.restoreAllMocks(); });

  it('bounds slots to their native wrapper and reserves the tallest measured slot', () => {
    const { from, to } = fixture();
    acquire(from, 'date');
    const lease = acquire(to, 'maxlength')!;
    const root = reserve()!;
    const slots = [...root.children] as HTMLElement[];
    const rect = (left: number, width: number, height = 25) => ({ left, right: left + width, width, height, top: 0, bottom: height, x: left, y: 0, toJSON() {} });
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(100, 400));
    vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(from, 'getBoundingClientRect').mockReturnValue(rect(120, 115));
    vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(rect(400, 115));
    vi.spyOn(from.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(110, 160));
    vi.spyOn(to.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(390, 180));
    vi.spyOn(slots[0], 'getBoundingClientRect').mockReturnValue(rect(120, 150, 34));
    vi.spyOn(slots[1], 'getBoundingClientRect').mockReturnValue(rect(400, 100, 17));
    lease.update();
    expect(slots[0].style.left).toBe('20px');
    expect(slots[0].style.width).toBe('150px');
    expect(slots[1].style.left).toBe('300px');
    expect(slots[1].style.width).toBe('100px');
    expect(root.style.height).toBe('34px');
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(root, { attributes: true, subtree: true });
    lease.update();
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
  });

  it('clamps an owned slot to a clipping ancestor only while its native anchor remains visible', () => {
    expect(calculateVisibleSlotWidth(236, 172, 236, 364, [{ left: 16, right: 404 }])).toBe(168);
    expect(calculateVisibleSlotWidth(424, 172, 424, 564, [{ left: 16, right: 404 }])).toBeUndefined();
    expect(calculateVisibleSlotWidth(236, 172, 236, 364, [])).toBeUndefined();
  });

  it('preserves a clipping-client boundary at fractional rendered scale', () => {
    const scale = 1.25;
    const clientRight = 400;
    const controlLeft = 257;
    const renderedWidth = calculateVisibleSlotWidth(controlLeft, 172 * scale, controlLeft, 385, [{ left: 20, right: clientRight }]);
    expect(renderedWidth).toBeCloseTo(143);
    expect(renderedWidth! / scale).toBeCloseTo(114.4);
    expect(controlLeft + renderedWidth!).toBeCloseTo(clientRight);
  });

  it('clamps the public slot to a scaled native client while its control remains visible', () => {
    const { to } = fixture();
    document.body.style.overflowX = 'auto';
    const lease = acquire(to, 'date')!;
    const root = reserve()!;
    const slot = root.firstElementChild as HTMLElement;
    const rect = (left: number, width: number, height = 0) => ({ left, right: left + width, width, height, top: 0, bottom: height, x: left, y: 0, toJSON() {} });
    root.style.width = '940px';
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(rect(20, 380));
    vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(304);
    vi.spyOn(document.body, 'offsetWidth', 'get').mockReturnValue(304);
    vi.spyOn(document.body, 'clientLeft', 'get').mockReturnValue(0);
    vi.spyOn(document.body, 'scrollWidth', 'get').mockReturnValue(970);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(20, 1175));
    vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(rect(257, 128));
    vi.spyOn(to.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(257, 215));
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 20));
    lease.update();
    expect(parseFloat(slot.style.left)).toBeCloseTo(189.6);
    expect(parseFloat(slot.style.width)).toBeCloseTo(114.4);
    expect(20 + (parseFloat(slot.style.left) + parseFloat(slot.style.width)) * 1.25).toBeCloseTo(400);
  });

  it('uses the clamped slot origin rather than the native control origin for client capacity', () => {
    const { from } = fixture();
    document.body.style.overflowX = 'auto';
    const lease = acquire(from, 'date')!;
    const root = reserve()!;
    const slot = root.firstElementChild as HTMLElement;
    const rect = (left: number, width: number, height = 0) => ({ left, right: left + width, width, height, top: 0, bottom: height, x: left, y: 0, toJSON() {} });
    root.style.width = '400px';
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(rect(0, 200));
    vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(200);
    vi.spyOn(document.body, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(document.body, 'clientLeft', 'get').mockReturnValue(0);
    vi.spyOn(document.body, 'scrollWidth', 'get').mockReturnValue(400);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(50, 400));
    vi.spyOn(from, 'getBoundingClientRect').mockReturnValue(rect(20, 80));
    vi.spyOn(from.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(20, 230));
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 20));
    lease.update();
    expect(slot.style.left).toBe('0px');
    expect(slot.style.width).toBe('150px');
  });

  it('reconciles the visible client width from a non-bubbling native scroll', () => {
    const { to } = fixture();
    document.body.style.overflowX = 'auto';
    const removeScrollListener = vi.spyOn(document.body, 'removeEventListener');
    const lease = acquire(to, 'date')!;
    const root = reserve()!;
    const slot = root.firstElementChild as HTMLElement;
    const rect = (left: number, width: number, height = 0) => ({ left, right: left + width, width, height, top: 0, bottom: height, x: left, y: 0, toJSON() {} });
    let controlLeft = 424;
    root.style.width = '970px';
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(rect(16, 388));
    vi.spyOn(document.body, 'clientWidth', 'get').mockReturnValue(388);
    vi.spyOn(document.body, 'offsetWidth', 'get').mockReturnValue(388);
    vi.spyOn(document.body, 'clientLeft', 'get').mockReturnValue(0);
    vi.spyOn(document.body, 'scrollWidth', 'get').mockReturnValue(970);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(16, 970));
    vi.spyOn(to, 'getBoundingClientRect').mockImplementation(() => rect(controlLeft, 140));
    vi.spyOn(to.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockImplementation(() => rect(controlLeft, 172));
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 20));
    lease.update();
    expect(slot.style.width).toBe('172px');
    controlLeft = 236;
    document.body.dispatchEvent(new Event('scroll'));
    expect(slot.style.width).toBe('168px');
    lease.dispose();
    expect(removeScrollListener).toHaveBeenCalledWith('scroll', expect.any(Function), true);
  });

  it.each([[1, 304.375], [1.25, 304], [1.25, 304.375], [1.3333, 304.375]])('converts rendered coordinates at scale %s with layout width %s', (scale, layoutWidth) => {
    const { table, from, to } = fixture();
    const native = table.outerHTML;
    const a = acquire(from, 'date')!;
    const peer = decoration('maxlength');
    const b = acquire(to, 'maxlength', peer)!;
    const root = reserve()!;
    const slots = [...root.children] as HTMLElement[];
    const rect = (left: number, width: number, height = 0) => ({ left, right: left + width, width, height, top: 0, bottom: height, x: left, y: 0, toJSON() {} });
    // CSS width remains fractional while clientWidth is an integer measurement.
    root.style.width = `${layoutWidth}px`;
    vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(304);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(20, layoutWidth * scale));
    vi.spyOn(from, 'getBoundingClientRect').mockReturnValue(rect(20 + 1.6 * scale, 128 * scale));
    vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(rect(20 + 189.6 * scale, 128 * scale));
    vi.spyOn(from.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(20 + 1.6 * scale, 172 * scale));
    vi.spyOn(to.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue(rect(20 + 189.6 * scale, 172 * scale));
    vi.spyOn(slots[0], 'getBoundingClientRect').mockReturnValue(rect(0, 0, 27.4 * scale));
    vi.spyOn(slots[1], 'getBoundingClientRect').mockReturnValue(rect(0, 0, 13.1 * scale));
    b.update();
    expect(parseFloat(slots[0].style.left)).toBeCloseTo(1.6);
    expect(parseFloat(slots[0].style.width)).toBeCloseTo(172);
    expect(parseFloat(slots[1].style.left)).toBeCloseTo(189.6);
    expect(parseFloat(slots[1].style.width)).toBeCloseTo(layoutWidth - 189.6);
    for (const slot of slots) {
      const renderedLeft = 20 + parseFloat(slot.style.left) * scale;
      const renderedRight = renderedLeft + parseFloat(slot.style.width) * scale;
      expect(renderedRight).toBeLessThanOrEqual(20 + layoutWidth * scale + 0.000001);
    }
    expect(root.style.height).toBe('28px');
    const observer = new MutationObserver(() => {});
    observer.observe(root, { attributes: true, subtree: true });
    b.update();
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    expect(table.outerHTML).toBe(native);
    a.dispose();
    expect(peer.isConnected).toBe(true);
    b.dispose();
    expect(reserve()).toBeNull();
  });

  it.each([[0, 0], [0, 304], [380, 0]])('handles unavailable rendered/layout widths %s/%s without invalid CSS', (renderedWidth, layoutWidth) => {
    const { from } = fixture();
    const lease = acquire(from, 'date')!;
    const root = reserve()!;
    const slot = root.firstElementChild as HTMLElement;
    root.style.width = `${layoutWidth}px`;
    vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(layoutWidth);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({ left: 20, width: renderedWidth } as DOMRect);
    vi.spyOn(from, 'getBoundingClientRect').mockReturnValue({ left: 22, width: 160 } as DOMRect);
    vi.spyOn(from.closest('.uir-field-wrapper')!, 'getBoundingClientRect').mockReturnValue({ right: 235 } as DOMRect);
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue({ height: 34 } as DOMRect);
    lease.update();
    expect(slot.style.left).toBe('0px');
    expect(slot.style.width).toBe('0px');
    expect(root.style.height).toBe('0px');
    root.style.width = '304px';
    vi.mocked(root.getBoundingClientRect).mockReturnValue({ left: 20, width: 380 } as DOMRect);
    lease.update();
    expect(parseFloat(slot.style.left)).toBeCloseTo(1.6);
    expect(parseFloat(slot.style.width)).toBeCloseTo(170.4);
    expect(root.style.height).toBe('28px');
  });
});
