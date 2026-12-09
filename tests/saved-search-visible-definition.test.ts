// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSavedSearchExportModel } from '../src/modules/saved-search-exporter/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en' } } }));
const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=969&e=T';
afterEach(() => { document.body.innerHTML = ''; });

describe('visible Saved Search definition sections', () => {
  it('ignores hidden tabs, layout wrappers, owned UI and business keyword false positives', () => {
    document.documentElement.innerHTML = readFileSync('tests/fixtures/saved-search-visible-definition.html', 'utf8');
    const before = document.body.innerHTML;
    const model = buildSavedSearchExportModel(url, document);
    expect(model.criteria).toEqual([]);
    expect(model.columns).toHaveLength(1);
    expect(model.columns[0].title).toBe('returnfields');
    expect(model.columns[0].rows).toEqual([
      ['FIELD', 'FUNCTION', 'FORMULA'], ['Name', '', ''],
      ['Formula (Numeric)', '', 'NVL({quantity},0)'],
    ]);
    expect(document.body.innerHTML).toBe(before);
  });

  it('uses semantic headers without classifying formula data as criteria', () => {
    document.body.innerHTML = '<table><thead><tr><th>Column</th><th>Function</th></tr></thead><tbody><tr><td>Formula Filter</td><td>round</td></tr></tbody></table>';
    const model = buildSavedSearchExportModel(url, document);
    expect(model.criteria).toEqual([]);
    expect(model.columns).toHaveLength(1);
    expect(model.columns[0].rows).toEqual([['Formula Filter', 'round']]);
  });

  it('uses a visible criteria caption even when its headers use another language', () => {
    document.body.innerHTML = '<table><caption>Criteria</caption><thead><tr><th>Champ</th></tr></thead><tbody><tr><td>Type</td></tr></tbody></table>';
    const model = buildSavedSearchExportModel(url, document);
    expect(model.columns).toEqual([]);
    expect(model.criteria).toHaveLength(1);
    expect(model.criteria[0].rows).toEqual([['Type']]);
  });
});
