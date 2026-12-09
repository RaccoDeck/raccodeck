// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createSavedSearchRemovalTransition } from '../src/core/write/saved-search-removal-transition';
import { sha256Hex } from '../src/core/security/hash';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

it('reports real start success and consumed refusal with a pure sticky getter', () => {
  const state = fixture();
  try {
    const take = vi.spyOn(MutationObserver.prototype, 'takeRecords');
    expect(state.main.start()).toBe(true);
    const reads = take.mock.calls.length;
    expect(state.main.getStartReason()).toBe('none');
    expect(state.main.start()).toBe(false);
    expect(take).toHaveBeenCalledTimes(reads);
    expect(state.main.getStartReason()).toBe('consumed');
    expect(state.main.getStartReason()).toBe('consumed');
    expect(take).toHaveBeenCalledTimes(reads);
    state.main.dispose(); expect(state.main.getStartReason()).toBe('consumed');
  } finally { state.main.dispose(); state.content.dispose(); }
});

it.each(['attribute ABA', 'input event', 'change event', 'property drift', 'ignored style'])('reports the actual %s start observation without changing its boolean', change => {
  const state = fixture();
  try {
    const input = state.table.querySelector('input')!;
    if (change === 'attribute ABA') { input.title = 'temporary'; input.removeAttribute('title'); }
    if (change === 'input event') input.dispatchEvent(new Event('input', { bubbles: true }));
    if (change === 'change event') input.dispatchEvent(new Event('change', { bubbles: true }));
    if (change === 'property drift') input.value = 'dirty local value';
    if (change === 'ignored style') state.table.style.color = 'red';
    const result = state.main.start();
    expect(result).toBe(change === 'ignored style');
    expect(state.main.getStartReason()).toBe(change === 'ignored style' ? 'none' : change === 'property drift' ? 'control-state' : 'history');
    if (!result) {
      state.table.remove();
      state.main.isCurrent(); state.main.dispose();
      expect(state.main.getStartReason()).toBe(change === 'property drift' ? 'control-state' : 'history');
    }
  } finally { state.main.dispose(); state.content.dispose(); }
});

it('reports lifecycle on the existing connectivity guard without reading the later identity guard', () => {
  const state = fixture();
  try {
    // Fault-injected DOM read only: not a claim of native detach history.
    const connectivity = vi.spyOn(state.table, 'isConnected', 'get').mockReturnValue(false);
    const identity = vi.spyOn(document, 'getElementById');
    expect(state.main.start()).toBe(false);
    expect(state.main.getStartReason()).toBe('lifecycle');
    expect(connectivity).toHaveBeenCalledTimes(1);
    expect(identity).not.toHaveBeenCalled();
  } finally { state.main.dispose(); state.content.dispose(); }
});

it('keeps an unexpected control getter error anonymous and reads it only once', () => {
  const state = fixture();
  try {
    const getter = vi.spyOn(state.table.querySelector('input')!, 'value', 'get').mockImplementation(() => { throw Error('Private control data'); });
    expect(state.main.start()).toBe(false);
    expect(state.main.getStartReason()).toBe('unknown');
    expect(getter).toHaveBeenCalledTimes(1);
  } finally { state.main.dispose(); state.content.dispose(); }
});
it('keeps the presealed public plan immutable for the whole attempt', () => {
  const state = fixture();
  try { expect(Object.isFrozen(state.main.plan)).toBe(true); }
  finally { state.main.dispose(); state.content.dispose(); }
});
function fixture() {
  document.body.innerHTML = '<form><table id="returnfields_splits"><tbody data-rows></tbody><tbody><tr><td><input value="editor"><input type="button" value="Remove"></td></tr></tbody></table></form>';
  const table = document.querySelector('table')!;
  const parent = document.querySelector('[data-rows]')!;
  const row = (line: number) => `<tr id="returnfields_row_${line}" data-line-number="${line}" data-line-id="00000000-0000-4000-8000-${String(line).padStart(12, '0')}"><td>${line}</td><td>Field${line}</td></tr>`;
  parent.innerHTML = row(1) + row(2) + row(3);
  const candidate = document.getElementById('returnfields_row_3') as HTMLTableRowElement;
  const main = createSavedSearchRemovalTransition(table, candidate, sha256Hex, '00000000-0000-4000-8000-000000000001');
  const content = createSavedSearchRemovalTransition(table, candidate, sha256Hex, '00000000-0000-4000-8000-000000000001');
  expect(content.start()).toBe(true);
  const remove = () => { const first = document.getElementById('returnfields_row_1')!; first.replaceWith(first.cloneNode(true)); candidate.remove(); };
  const build = () => { parent.innerHTML = row(1) + row(2); };
  return { table, parent, main, content, remove, build };
}
it('refuses happy-dom replacement history lacking the atomic batch and sibling anchors required by Chromium', () => {
  const state = fixture();
  try {
    state.main.invoke('delete', state.remove, {}, []);
    state.main.strict();
    state.main.invoke('build', state.build, {}, []);
    expect(() => state.main.transcript()).toThrow('Unsupported removal batch');
    expect(state.content.isAccepted()).toBe(false);
  } finally { state.main.dispose(); state.content.dispose(); }
});

it.each(['editor value', 'editor attribute ABA', 'native text ABA', 'owner detach/reinsert'])(
  'retains strict callback-delivered history before a later drain: %s', async change => {
    const state = fixture();
    try {
      const input = state.table.querySelector('input')!;
      if (change === 'editor value') input.value = 'Changed';
      else if (change === 'editor attribute ABA') { input.setAttribute('title', 'Changed'); input.removeAttribute('title'); }
      else if (change === 'native text ABA') { const text = document.querySelector('#returnfields_row_1 td')!.firstChild!; const old = text.nodeValue; text.nodeValue = 'Changed'; text.nodeValue = old; }
      else { const form = state.table.parentNode!; state.table.remove(); form.appendChild(state.table); }
      await Promise.resolve(); // Deliver the real observer callbacks before strict().
      expect(state.main.isCurrent()).toBe(false);
      expect(() => state.main.strict()).toThrow();
      expect(state.content.isAccepted()).toBe(false);
    } finally { state.main.dispose(); state.content.dispose(); }
  });

it('bounds multibyte row markup by UTF-8 bytes rather than UTF-16 length', () => {
  document.body.innerHTML = '<table id="returnfields_splits"><tbody><tr id="returnfields_row_1" data-line-number="1" data-line-id="00000000-0000-4000-8000-000000000001"><td></td><td>First</td></tr><tr id="returnfields_row_2" data-line-number="2" data-line-id="00000000-0000-4000-8000-000000000002"><td></td><td>Last</td></tr></tbody></table>';
  document.querySelector('td')!.textContent = '😀'.repeat(26000);
  expect(() => createSavedSearchRemovalTransition(document.querySelector('table')!, document.getElementById('returnfields_row_2') as HTMLTableRowElement,
    sha256Hex, '00000000-0000-4000-8000-000000000001')).toThrow('Removal markup bounds');
});

it.each(['single dirty value', 'aggregate dirty unicode'])(
  'refuses %s before hashing despite small markup', kind => {
    const state = fixture(); state.main.dispose(); state.content.dispose();
    const cell = state.table.querySelector('input')!.parentElement!; cell.replaceChildren();
    const count = kind === 'single dirty value' ? 1 : 600;
    for (let index = 0; index < count; index++) { const input = document.createElement('input'); input.value = 'é'.repeat(count === 1 ? 600000 : 1000); cell.append(input); }
    expect(state.table.outerHTML.length).toBeLessThan(10000);
    let hashes = 0;
    expect(() => createSavedSearchRemovalTransition(state.table, document.getElementById('returnfields_row_3') as HTMLTableRowElement,
      value => { hashes++; return sha256Hex(value); }, '00000000-0000-4000-8000-000000000001')).toThrow('Removal control byte bounds');
    expect(hashes).toBe(0);
  });

it('refuses a dirty control budget overflow during revalidation without native records', () => {
  const state = fixture();
  try {
    state.table.querySelector('input')!.value = 'é'.repeat(600000);
    expect(state.content.isCurrent()).toBe(false);
    expect(state.main.isCurrent()).toBe(false);
    expect(state.main.getStartReason()).toBe('not-observed');
    expect(state.main.start()).toBe(false);
    expect(state.main.getStartReason()).toBe('limits');
  } finally { state.main.dispose(); state.content.dispose(); }
});

it.each(['callback', 'drain'])('bounds provisional row observation captured by %s before trusting any incarnation', async delivery => {
  const state = fixture();
  try {
    const fragment = document.createDocumentFragment();
    const original = document.getElementById('returnfields_row_1')!;
    for (let index = 0; index < 1501; index++) fragment.append(original.cloneNode(true));
    state.parent.append(fragment);
    if (delivery === 'callback') await Promise.resolve();
    expect(state.content.isCurrent()).toBe(false);
    expect(state.content.isAccepted()).toBe(false);
    expect(state.content.getStartReason()).toBe('limits');
  } finally { state.main.dispose(); state.content.dispose(); }
});

it('retains bounded dirty escaped/Unicode text and select option states, then refuses property drift', () => {
  const old = fixture(); old.main.dispose(); old.content.dispose();
  const cell = old.table.querySelector('input')!.parentElement!;
  const input = cell.querySelector('input')!;
  input.value = '"\\\n\ud800😀é'.repeat(100);
  const select = document.createElement('select'); select.multiple = true; select.innerHTML = '<option>A</option><option>B</option>';
  select.options[0].selected = true; select.options[1].selected = true; cell.append(select);
  const state = createSavedSearchRemovalTransition(old.table, document.getElementById('returnfields_row_3') as HTMLTableRowElement,
    sha256Hex, '00000000-0000-4000-8000-000000000001');
  try {
    expect(state.isCurrent()).toBe(true);
    select.options[1].selected = false;
    expect(select.value).toBe('A'); // Value stays equal; selected flags must still be sealed.
    expect(state.isCurrent()).toBe(false);
  } finally { state.dispose(); }
});
