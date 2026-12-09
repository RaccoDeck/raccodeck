// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupSublistPagination,
  createAdHocPaginationPill,
  extractPaginationInfo,
  mountAdHocPaginationPill,
} from '../src/modules/sublist-pagination-enhancer/sublist-pagination-dom';

afterEach(() => { document.body.innerHTML = ''; });

const rangeActions = [
  { name: 'previous', selected: 1, targetIndex: 0, selector: 'button[aria-label="Previous page"]' },
  { name: 'page', selected: 0, targetIndex: 1, selector: 'button[aria-label="26 - 50 of 50"]' },
  { name: 'next', selected: 0, targetIndex: 1, selector: 'button[aria-label="Next page"]' },
] as const;

const retainedChoiceActions = [
  {
    name: 'Show all',
    selected: 0,
    targetIndex: 1,
    selector: 'button[aria-label="Show all (75)"]',
    options: '<option value="opaque-25" selected>1 - 25 of 75</option><option value="opaque-all">All (75)</option>',
    selectId: 'itemrange',
  },
  {
    name: 'Show 25',
    selected: 1,
    targetIndex: 0,
    selector: 'button[aria-label="Show 25"]',
    options: '<option value="opaque-25">1 - 25 of 75</option><option value="opaque-all" selected>All (75)</option>',
    selectId: 'itemrange',
  },
  {
    name: 'Previous page',
    selected: 1,
    targetIndex: 0,
    selector: 'button[aria-label="Previous page"]',
    options: '<option value="opaque-1">1 - 25 of 50</option><option value="opaque-2" selected>26 - 50 of 50</option>',
    selectId: 'itemrange',
  },
  {
    name: 'direct page',
    selected: 0,
    targetIndex: 1,
    selector: 'button[aria-label="26 - 50 of 50"]',
    options: '<option value="opaque-1" selected>1 - 25 of 50</option><option value="opaque-2">26 - 50 of 50</option>',
    selectId: 'itemrange',
  },
  {
    name: 'Next page',
    selected: 0,
    targetIndex: 1,
    selector: 'button[aria-label="Next page"]',
    options: '<option value="opaque-1" selected>1 - 25 of 50</option><option value="opaque-2">26 - 50 of 50</option>',
    selectId: 'itemrange',
  },
  {
    name: 'explicit size',
    selected: 0,
    targetIndex: 1,
    selector: 'button[aria-label="50"]',
    options: '<option value="opaque-25" selected>25</option><option value="opaque-50">50</option><option value="opaque-100">100</option>',
    selectId: 'item_pagesize',
  },
] as const;

function mountRetainedChoicePill(action: typeof retainedChoiceActions[number]): {
  select: HTMLSelectElement;
  pill: HTMLElement;
  button: HTMLButtonElement;
} {
  document.body.innerHTML = `<div class="uir-list-pagesize"><select id="${action.selectId}">${action.options}</select></div>`;
  const select = document.querySelector('select')!;
  select.selectedIndex = action.selected;
  const pill = createAdHocPaginationPill(select, extractPaginationInfo(select));
  mountAdHocPaginationPill(select, pill);
  const button = pill.querySelector<HTMLButtonElement>(action.selector);
  if (!button) throw new Error(`Missing ${action.name} action`);
  return { select, pill, button };
}

function mountRangePill(selectedIndex: number): {
  select: HTMLSelectElement;
  pill: HTMLElement;
} {
  document.body.innerHTML = '<div class="uir-list-pagesize"><select id="itemrange"><option value="0">1 - 25 of 50</option><option value="25">26 - 50 of 50</option></select></div>';
  const select = document.querySelector('select')!;
  select.selectedIndex = selectedIndex;
  const pill = createAdHocPaginationPill(select, extractPaginationInfo(select));
  mountAdHocPaginationPill(select, pill);
  return { select, pill };
}

describe.each(rangeActions)('range $name action', ({ selected, targetIndex, selector }) => {
  it('selects its original native option while the control remains current', () => {
    const { select, pill } = mountRangePill(selected);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });

    pill.querySelector<HTMLButtonElement>(selector)!.click();

    expect(select.selectedIndex).toBe(targetIndex);
    expect(changes).toBe(1);
  });

  it('refuses an already-mounted control after its native select becomes disabled', () => {
    const { select, pill } = mountRangePill(selected);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    select.disabled = true;

    pill.querySelector<HTMLButtonElement>(selector)!.click();

    expect(select.selectedIndex).toBe(selected);
    expect(changes).toBe(0);
  });

  it('refuses a retained control after its native select is replaced', () => {
    const { select, pill } = mountRangePill(selected);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    const replacement = select.cloneNode(true) as HTMLSelectElement;
    replacement.selectedIndex = selected;
    select.replaceWith(replacement);

    pill.querySelector<HTMLButtonElement>(selector)!.click();

    expect(select.selectedIndex).toBe(selected);
    expect(replacement.selectedIndex).toBe(selected);
    expect(changes).toBe(0);
  });

  it('refuses a retained control after its owning pill is cleaned up', () => {
    const { select, pill } = mountRangePill(selected);
    const button = pill.querySelector<HTMLButtonElement>(selector)!;
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    cleanupSublistPagination(document);

    button.click();

    expect(select.selectedIndex).toBe(selected);
    expect(changes).toBe(0);
  });

  it('refuses a replacement option at the original slot even when its value is unchanged', () => {
    const { select, pill } = mountRangePill(selected);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    const replacement = select.options[targetIndex].cloneNode(true) as HTMLOptionElement;
    replacement.textContent = '51 - 75 of 50';
    select.options[targetIndex].replaceWith(replacement);

    pill.querySelector<HTMLButtonElement>(selector)!.click();

    expect(select.selectedIndex).toBe(selected);
    expect(changes).toBe(0);
  });

  it('refuses a relabelled original option at the offered slot', () => {
    const { select, pill } = mountRangePill(selected);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    select.options[targetIndex].textContent = '51 - 75 of 50';

    pill.querySelector<HTMLButtonElement>(selector)!.click();

    expect(select.selectedIndex).toBe(selected);
    expect(changes).toBe(0);
  });
});

describe.each(retainedChoiceActions)('retained $name action', (action) => {
  it('selects its original native choice while the control remains current', () => {
    const { select, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });

    button.click();

    expect(select.selectedIndex).toBe(action.targetIndex);
    expect(changes).toBe(1);
  });

  it('refuses a same-label clone at the original option slot', () => {
    const { select, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    const replacement = select.options[action.targetIndex].cloneNode(true) as HTMLOptionElement;
    select.options[action.targetIndex].replaceWith(replacement);

    button.click();

    expect(select.selectedIndex).toBe(action.selected);
    expect(changes).toBe(0);
  });

  it('refuses a retained button after its pill is cleaned up', () => {
    const { select, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    cleanupSublistPagination(document);

    button.click();

    expect(select.selectedIndex).toBe(action.selected);
    expect(changes).toBe(0);
  });

  it('remains revoked when a cleaned-up pill is reattached beside its current select', () => {
    const { select, pill, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    cleanupSublistPagination(document);
    select.before(pill);

    button.click();

    expect(select.selectedIndex).toBe(action.selected);
    expect(changes).toBe(0);
  });

  it('refuses a retained button after its native select is replaced', () => {
    const { select, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    const replacement = select.cloneNode(true) as HTMLSelectElement;
    replacement.selectedIndex = action.selected;
    select.replaceWith(replacement);

    button.click();

    expect(select.selectedIndex).toBe(action.selected);
    expect(replacement.selectedIndex).toBe(action.selected);
    expect(changes).toBe(0);
  });

  it.each([
    ['is disabled', (option: HTMLOptionElement) => { option.disabled = true; }],
    ['is relabelled', (option: HTMLOptionElement) => { option.textContent = `${option.textContent} (changed)`; }],
    ['has its opaque value changed', (option: HTMLOptionElement) => { option.value = 'changed-opaque-value'; }],
  ])('refuses a retained button when its original option %s', (_description, mutate) => {
    const { select, button } = mountRetainedChoicePill(action);
    let changes = 0;
    select.addEventListener('change', () => { changes += 1; });
    mutate(select.options[action.targetIndex]);

    button.click();

    expect(select.selectedIndex).toBe(action.selected);
    expect(changes).toBe(0);
  });
});

describe('mounted pill lifecycle', () => {
  it('replaces a mounted pill after same-label option clones and leaves the retained old button inert', () => {
    const action = retainedChoiceActions[0];
    const { select, pill: oldPill, button: oldButton } = mountRetainedChoicePill(action);
    const replacement = select.options[action.targetIndex].cloneNode(true) as HTMLOptionElement;
    select.options[action.targetIndex].replaceWith(replacement);
    const freshPill = createAdHocPaginationPill(select, extractPaginationInfo(select));
    mountAdHocPaginationPill(select, freshPill);

    expect(select.previousElementSibling).toBe(freshPill);
    freshPill.querySelector<HTMLButtonElement>(action.selector)!.click();
    expect(select.selectedIndex).toBe(action.targetIndex);

    select.selectedIndex = action.selected;
    select.before(oldPill);
    oldButton.click();
    expect(select.selectedIndex).toBe(action.selected);
  });

  it('keeps an unchanged current pill working without churn and never restores a superseded pill', () => {
    const action = retainedChoiceActions[0];
    const { select, pill: firstPill, button: firstButton } = mountRetainedChoicePill(action);
    const reusedCandidate = createAdHocPaginationPill(select, extractPaginationInfo(select));
    mountAdHocPaginationPill(select, reusedCandidate);

    expect(select.previousElementSibling).toBe(firstPill);
    firstButton.click();
    expect(select.selectedIndex).toBe(action.targetIndex);

    select.selectedIndex = action.selected;
    select.options[0].textContent = '1 - 25 of 74';
    const replacementPill = createAdHocPaginationPill(select, extractPaginationInfo(select));
    mountAdHocPaginationPill(select, replacementPill);
    expect(select.previousElementSibling).toBe(replacementPill);

    select.before(firstPill);
    firstButton.click();
    expect(select.selectedIndex).toBe(action.selected);
  });
});
