// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureSummaryPublicCohort, sameSummaryPublicReferences, expectedSummaryPublicMatrix } from '../src/core/write/saved-search-summary-public-cohort';

function mount() {
  document.body.innerHTML = `<form id="returnfields_form"><table id="returnfields_splits"><tbody>${[1, 2, 3].map(line => `
    <tr id="returnfields_row_${line}" data-line-number="${line}" data-line-id="00000000-0000-4000-8000-${String(line).padStart(12, '0')}">
      <td data-field-name="rffield">Field ${line}</td><td data-field-name="rfsummary">&nbsp;</td>
      <td data-field-name="rfformula">Formula ${line}<input type="hidden" value="private-code"></td>
      <td data-field-name="marker"><input type="checkbox" ${line % 2 ? 'checked' : ''}></td>
    </tr>`).join('')}</tbody></table></form>`;
  document.querySelectorAll<HTMLInputElement>('input[type="hidden"]').forEach(input => {
    Object.defineProperty(input, 'value', { get() { throw Error('No masked read'); } });
  });
}
describe('public committed Summary cohort', () => {
  beforeEach(() => { (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F'); mount(); });
  it('captures all committed row/cell references and public checks without cloning native DOM', () => {
    document.querySelectorAll('td').forEach(cell => vi.spyOn(cell, 'cloneNode').mockImplementation(() => { throw Error('No DOM clone'); }));
    const result = captureSummaryPublicCohort(document);
    expect(result?.rows).toHaveLength(3);
    expect(result?.rows.every(row => row.eligible)).toBe(true);
    expect(result?.rows[0].cells[0].node).toBe(document.querySelector('td[data-field-name="rffield"]'));
    expect(result?.matrix[0]).toEqual(['returnfields_row_1', 1, '00000000-0000-4000-8000-000000000001', true,
      [['rffield', 'Field 1', ''], ['rfsummary', '', ''], ['rfformula', 'Formula 1', ''], ['marker', '', 'checkbox:1']]]);
    expect(result?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
  it('excludes owned badges and hidden text while retaining disabled/hidden rows as ineligible metadata', () => {
    const first = document.querySelector('td[data-field-name="rffield"]')!;
    first.insertAdjacentHTML('beforeend', '<span data-nsp-injected="1">badge text</span><span hidden>private text</span>');
    document.querySelector<HTMLTableRowElement>('#returnfields_row_2')!.hidden = true;
    document.querySelector('#returnfields_row_3')!.setAttribute('aria-disabled', 'true');
    const result = captureSummaryPublicCohort(document);
    expect(result?.rows.map(row => row.eligible)).toEqual([true, false, false]);
    expect(result?.matrix[0][4][0][1]).toBe('Field 1');
    expect(JSON.stringify(result?.matrix)).not.toContain('private');
    expect(result?.matrix[1][4].every(cell => cell[1] === null)).toBe(true);
  });
  it('refuses committed capture with a pending public editor without reading its value', () => {
    const input = document.createElement('input'); input.id = 'inpt_rfsummary_1'; input.name = 'inpt_rfsummary';
    Object.defineProperty(input, 'value', { get() { throw Error('No editor value'); } });
    document.querySelector('td[data-field-name="rfsummary"]')!.append(input);
    expect(captureSummaryPublicCohort(document)).toBeUndefined();
  });
  it('refuses duplicate keys, duplicate owners, foreign cells and malformed row identity', () => {
    document.querySelector('#returnfields_row_2')!.setAttribute('data-line-id', '00000000-0000-4000-8000-000000000001');
    expect(captureSummaryPublicCohort(document)).toBeUndefined(); mount();
    document.body.append(document.querySelector('form')!.cloneNode(true));
    expect(captureSummaryPublicCohort(document)).toBeUndefined(); mount();
    document.querySelector('#returnfields_row_2')!.setAttribute('data-line-number', '1');
    expect(captureSummaryPublicCohort(document)).toBeUndefined(); mount();
    document.querySelector('#returnfields_row_2 td')!.setAttribute('form', 'foreign');
    expect(captureSummaryPublicCohort(document)).toBeUndefined();
  });
  it('rejects identical replacements by reference while retaining a public semantic fingerprint', () => {
    const before = captureSummaryPublicCohort(document)!;
    expect(before).toBeDefined();
    expect(sameSummaryPublicReferences(before, captureSummaryPublicCohort(document))).toBe(true);
    const row = document.querySelector('#returnfields_row_2')!; row.replaceWith(row.cloneNode(true));
    const after = captureSummaryPublicCohort(document)!;
    expect(after?.fingerprint).toBe(before?.fingerprint);
    expect(sameSummaryPublicReferences(before, after)).toBe(false);
  });
  it('constructs only the target Summary delta without changing the captured matrix', () => {
    const before = captureSummaryPublicCohort(document)!;
    expect(before).toBeDefined();
    const next = expectedSummaryPublicMatrix(before, before?.rows[1]?.key, 'Group');
    expect(next?.[1][4][1]).toEqual(['rfsummary', 'Group', '']);
    expect(before?.matrix[1][4][1]).toEqual(['rfsummary', '', '']);
    expect(next?.[0]).toEqual(before?.matrix[0]);
  });
});
