// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { collectNetSuiteSublistMetadata, getNetSuiteColumnIdFromHeader } from '../src/core/netsuite/dom-fields';
import { buildFormDocumentationReport, serializeFormDocumentationMarkdown } from '../src/modules/form-field-documentation-generator/module.entry';
import { buildPageSnapshot } from '../src/modules/page-snapshot-exporter/module.entry';

const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const labels = ['Field', 'Summary Type', 'Function', 'Formula', 'When Ordered By Field', 'Custom Label', 'Custom Label Translation', 'Summary Label', 'Summary Label Translation'];
const expectedKeys = ['field_1', 'summary_type_2', 'function_3', 'formula_4', 'when_ordered_by_field_5', 'custom_label_6', 'custom_label_translation_7', 'summary_label_8', 'summary_label_translation_9'];

function mountMachine(stamp: string): void {
  let path = 'column_';
  const headers = labels.map(label => {
    path += `${label.replaceAll(' ', '')}__returnfields_results_tab_`;
    return `<td data-nsps-id="${path}${stamp}">${label}</td>`;
  }).join('');
  document.body.innerHTML = `<form id="main_form"><table id="returnfields_splits">
    <tr id="returnfields_headerrow"><td></td>${headers}</tr>
    <tr id="returnfields_row_1"><td></td><td>Internal ID</td>${'<td></td>'.repeat(8)}</tr>
  </table></form>`;
}

describe('native column identity versus volatile NSPS UI identity', () => {
  afterEach(() => { document.documentElement.innerHTML = '<head></head><body></body>'; });

  it.each(['column_Field__returnfields_results_tab_1792784303513', 'columnheader_', 'unrelated_identity'])('does not expose %s as a technical field identity', identity => {
    const header = document.createElement('th');
    header.setAttribute('data-nsps-id', identity);
    header.textContent = 'Field';
    expect(getNetSuiteColumnIdFromHeader(header)).toBeUndefined();
  });

  it('preserves a recognized NSPS field identity and gives explicit field metadata priority', () => {
    const header = document.createElement('th');
    header.setAttribute('data-nsps-id', 'columnheader_custpage_MixedCase');
    expect(getNetSuiteColumnIdFromHeader(header)).toBe('custpage_MixedCase');
    header.setAttribute('data-field-name', 'custcol_NativeField');
    expect(getNetSuiteColumnIdFromHeader(header)).toBe('custcol_NativeField');
    header.setAttribute('data-nsps-id', 'column_Field__returnfields_results_tab_1792784303513');
    expect(getNetSuiteColumnIdFromHeader(header)).toBe('custcol_NativeField');
  });

  it('uses stable distinct metadata fallback keys instead of session-dependent UI concatenations', () => {
    for (const stamp of ['1792784303513', '1792789999999']) {
      mountMachine(stamp);
      const before = document.body.innerHTML;
      const columns = collectNetSuiteSublistMetadata(document)[0].columns;
      expect(columns.map(column => column.id)).toEqual(expectedKeys);
      expect(columns.map(column => column.label)).toEqual(labels);
      expect(document.body.innerHTML).toBe(before);
    }
  });

  it('passes unique bounded keys through Form Documentation without changing Snapshot counts', () => {
    mountMachine('1792784303513');
    const before = document.body.innerHTML;
    const form = buildFormDocumentationReport(url, document, url);
    expect(form.qualification.allowed).toBe(true);
    expect(form.sublists[0].columns.map(column => column.id)).toEqual(expectedKeys);
    expect(new Set(form.sublists[0].columns.map(column => column.id)).size).toBe(9);
    expect(serializeFormDocumentationMarkdown(form)).not.toContain('1792784303513');
    const snapshot = buildPageSnapshot(document, url, '2026-10-23T00:00:00.000Z');
    expect(snapshot.sublists.map(({ id, rowCount, columnCount }) => [id, rowCount, columnCount]))
      .toEqual([['returnfields', 1, 9]]);
    expect(document.body.innerHTML).toBe(before);
  });
});
