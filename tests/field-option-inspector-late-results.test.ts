// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { tryAcquireOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';
import entry, { mutationMayAffectSavedSearchFieldFinder } from '../src/modules/field-option-inspector/module.entry';
import { runAuditedSavedSearchDraft } from '../src/core/write/saved-search-draft';

vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn(async () => ({})) } } } }));
vi.mock('../src/core/write/saved-search-draft', async original => ({
  ...await original<typeof import('../src/core/write/saved-search-draft')>(),
  runAuditedSavedSearchDraft: vi.fn(async () => { throw Error('No native action permitted in bootstrap fixture'); }),
}));
const url = 'https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T';
const scopes: LifecycleScope[] = [];
const turn = () => new Promise(resolve => setTimeout(resolve, 20));
const launcher = () => document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"][data-nsp-field-finder-target="inpt_rffield_14"]');
const tableMarkup = () => '<table id="returnfields_splits"><tbody>' + Array.from({ length: 18 }, (_, index) =>
  `<tr id="returnfields_row_${index + 1}" data-line-number="${index + 1}"><td>Field${index + 1}</td>${'<td>&nbsp;</td>'.repeat(9)}</tr>`).join('')
  + '<tr><td><div class="uir-select-input-container uir-field--auto-size"><input type="text" id="inpt_rffield_14" name="inpt_rffield"></div></td></tr></tbody></table>';
function results(withTable = true) {
  const form = document.createElement('form'); form.id = 'returnfields_form'; form.name = 'returnfields_form';
  document.body.append(form);
  if (withTable) form.innerHTML = tableMarkup();
  if (withTable) expect(form.querySelector('table')!.closest('form')).toBe(form);
  return form;
}
async function mount() {
  const scope = new LifecycleScope(); scopes.push(scope);
  await entry.onEnable?.({ url, scope }); return scope;
}
beforeEach(() => {
  (window as any).happyDOM.setURL(url); vi.clearAllMocks();
  document.body.innerHTML = '<form id="criteria_form"><div><input type="text" id="inpt_filterfilter_3" name="inpt_filterfilter"></div></form>';
  document.body.setAttribute('data-role-name', 'Administrator');
});
afterEach(async () => {
  await entry.onDisable?.({ url });
  for (const scope of scopes.splice(0)) await scope.dispose();
  expect(vi.mocked(runAuditedSavedSearchDraft)).not.toHaveBeenCalled();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); resetObserverBus();
  document.body.replaceChildren(); document.body.removeAttribute('data-role-name'); vi.restoreAllMocks();
});

it.each(['one chunk', 'form before table', 'initial form'])('mounts the real native-shaped Field launcher after Results appear in %s', async timing => {
  const initialForm = timing === 'initial form' ? results(false) : undefined;
  await mount();
  expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-target="inpt_filterfilter_3"]')).not.toBeNull();
  expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  const form = initialForm ?? results(timing === 'one chunk');
  if (timing !== 'one chunk') { await turn(); form.innerHTML = tableMarkup(); }
  await vi.waitFor(() => expect(launcher()).not.toBeNull());
  const input = document.getElementById('inpt_rffield_14') as HTMLInputElement;
  expect(input.form).toBe(form); expect(launcher()!.parentElement).toBe(input.parentElement);
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher="1"][data-nsp-field-finder-target="inpt_rffield_14"]')).toHaveLength(1);
  const lease = tryAcquireOwnedAppearance(document); expect(lease).toBeDefined(); lease?.release();
  launcher()!.click();
  expect(document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.hidden).toBe(false);
});

it.each(['table clone', 'table ABA', 'form clone', 'form ABA'])('never adopts an already sealed %s', async change => {
  const form = results(); await mount(); expect(launcher()).not.toBeNull();
  const table = document.getElementById('returnfields_splits')!;
  const node = change.startsWith('table') ? table : form;
  if (change.endsWith('clone')) node.replaceWith(node.cloneNode(true));
  else { const parent = node.parentNode!; node.remove(); parent.appendChild(node); }
  await vi.waitFor(() => expect(launcher()).toBeNull());
  document.getElementById('returnfields_form')!.append(document.createElement('div'));
  await turn(); expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
});

it.each(['before Results', 'after sealing'])('never remounts after parent scope disposal %s', async timing => {
  if (timing === 'after sealing') results();
  const scope = await mount(); await scope.dispose();
  if (timing === 'before Results') results();
  else document.getElementById('inpt_rffield_14')!.replaceWith(document.getElementById('inpt_rffield_14')!.cloneNode(true));
  await turn(); expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
});

it.each(['role ABA', 'body ABA', 'partial form ABA', 'initial form ABA'])('keeps bootstrap retirement sticky for %s', async change => {
  const initialForm = change === 'initial form ABA' ? results(false) : undefined;
  await mount();
  if (change === 'role ABA') { document.body.setAttribute('data-role-name', 'Other'); document.body.setAttribute('data-role-name', 'Administrator'); }
  else if (change === 'body ABA') { const body = document.body; body.remove(); document.documentElement.append(body); }
  else { const form = initialForm ?? results(false); await turn(); form.remove(); document.body.append(form); form.innerHTML = tableMarkup(); }
  if (!change.endsWith('form ABA')) results();
  await turn(); expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
});

it.each(['duplicate forms', 'wrong table owner'])('refuses ambiguous first Results ownership: %s', async change => {
  await mount();
  const form = results(change === 'duplicate forms');
  let duplicate: HTMLFormElement | undefined;
  if (change === 'duplicate forms') duplicate = results(false);
  else document.body.insertAdjacentHTML('beforeend', tableMarkup());
  await turn(); expect(launcher()).toBeNull();
  if (duplicate) duplicate.remove();
  else form.append(document.getElementById('returnfields_splits')!);
  await turn(); expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
});

it.each(['form replacement', 'form ID ABA', 'table replacement', 'table ID ABA', 'form same-turn replacement', 'table same-turn replacement'])('never adopts Results after partial %s history', async change => {
  await mount();
  const partial = change.startsWith('form') ? results(false) : document.createElement('table');
  if (partial.tagName === 'TABLE') { partial.id = 'returnfields_splits'; document.body.append(partial); }
  // Also cover retirement before discovery could retain the partial reference.
  if (!change.includes('same-turn')) await turn();
  expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  const originalId = partial.id;
  partial.id = 'retired-owner';
  if (change.endsWith('ID ABA')) partial.id = originalId;
  else partial.remove();
  if (change === 'table ID ABA') {
    await turn();
    expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).toBeNull();
  }
  if (change === 'form ID ABA') partial.innerHTML = tableMarkup();
  else if (change === 'table ID ABA') results(false).append(partial);
  else results();
  await turn(); expect(launcher()).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
});

it.each(['disabled', 'readonly'])('mounts Finder once after attribute-only release of %s on the same native input', async attribute => {
  document.getElementById('criteria_form')!.remove();
  const form = results();
  const table = form.querySelector('table')!;
  const input = form.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  const nativeRows = [...table.querySelectorAll('tr[id]')];
  input.value = 'unchanged native query';
  input.setAttribute(attribute, '');
  await mount();
  await turn();
  expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();

  input.removeAttribute(attribute);
  await vi.waitFor(() => expect(launcher()).not.toBeNull());
  expect(input.disabled).toBe(false);
  expect(input.readOnly).toBe(false);
  expect(document.getElementById('inpt_rffield_14')).toBe(input);
  expect(launcher()!.parentElement).toBe(input.parentElement);
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher="1"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-nsp-field-finder-palette="1"]')).toHaveLength(1);
  expect(document.getElementById('returnfields_form')).toBe(form);
  expect(document.getElementById('returnfields_splits')).toBe(table);
  expect([...table.querySelectorAll('tr[id]')]).toEqual(nativeRows);
  expect(input.value).toBe('unchanged native query');
});

it('mounts Finder when an initially absent active Results input is added by childList', async () => {
  document.getElementById('criteria_form')!.remove();
  const form = results();
  const input = form.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  const host = input.parentElement!;
  input.remove();
  await mount();
  await turn();
  expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
  host.append(input);
  await vi.waitFor(() => expect(launcher()).not.toBeNull());
  expect(launcher()!.parentElement).toBe(host);
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher="1"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-nsp-field-finder-palette="1"]')).toHaveLength(1);
});

it.each(['disabled', 'readonly'])('retains native activation discovery for a legacy Results table without a form: %s', async attribute => {
  document.getElementById('criteria_form')!.remove();
  document.body.insertAdjacentHTML('beforeend', tableMarkup());
  const table = document.querySelector('table')!;
  const input = table.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  expect(input.form).toBeNull();
  input.setAttribute(attribute, '');
  await mount();
  expect(launcher()).toBeNull();
  input.removeAttribute(attribute);
  await vi.waitFor(() => expect(launcher()).not.toBeNull());
  expect(launcher()!.parentElement).toBe(input.parentElement);
  // UI discovery preserves the legacy layout; it grants no Results hold.
  expect(input.form).toBeNull();
  expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
});

it('waits for both native editability guards and coalesces repeated activation records into one stable Finder', async () => {
  document.getElementById('criteria_form')!.remove();
  const input = results().querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  input.disabled = true; input.readOnly = true;
  await mount();
  input.disabled = false;
  await turn();
  expect(launcher()).toBeNull();
  input.readOnly = false; input.disabled = true; input.disabled = false;
  await vi.waitFor(() => expect(launcher()).not.toBeNull());
  const button = launcher()!;
  const palette = document.querySelector('[data-nsp-field-finder-palette="1"]')!;
  input.readOnly = true; input.readOnly = false;
  await turn();
  expect(launcher()).toBe(button);
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBe(palette);
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher="1"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-nsp-field-finder-palette="1"]')).toHaveLength(1);
});

it.each(['parent OFF', 'sealed table ABA'])('never revives Finder on native activation after %s', async retirement => {
  document.getElementById('criteria_form')!.remove();
  const form = results();
  const input = form.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  input.disabled = true;
  const scope = await mount();
  if (retirement === 'parent OFF') await scope.dispose();
  else {
    const table = form.querySelector('table')!;
    table.remove(); form.append(table);
    await turn();
  }
  input.disabled = false;
  await turn();
  expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).toBeNull();
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
});

it('recognizes only eligible native activation attributes and ignores unrelated or owned controls', () => {
  const native = document.createElement('input');
  native.type = 'text'; native.name = 'inpt_rffield'; native.disabled = true;
  const unrelated = document.createElement('input');
  unrelated.type = 'text'; unrelated.name = 'notes'; unrelated.disabled = true;
  const owned = document.createElement('input');
  owned.type = 'text'; owned.name = 'inpt_rffield'; owned.readOnly = true;
  const palette = document.createElement('div');
  palette.setAttribute('data-nsp-field-finder-palette', '1'); palette.append(owned);
  document.body.append(native, unrelated, palette);
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { attributes: true, subtree: true });
  native.disabled = false;
  unrelated.disabled = false;
  owned.readOnly = false;
  native.setAttribute('placeholder', 'Filter by Name or ID');
  native.disabled = true;
  const records = observer.takeRecords(); observer.disconnect();
  // Check each record against its final target state, as native batching does.
  expect(records.map(mutationMayAffectSavedSearchFieldFinder)).toEqual([false, false, false, false, false]);
  native.disabled = false;
  observer.observe(document.body, { attributes: true, subtree: true });
  native.readOnly = true; native.readOnly = false;
  native.setAttribute('placeholder', 'Different hint');
  const eligible = observer.takeRecords(); observer.disconnect();
  expect(eligible.map(mutationMayAffectSavedSearchFieldFinder)).toEqual([true, true, false]);
  palette.remove();
});
