// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  buildSavedSearchResultExport,
  buildSavedSearchResultInspection,
  serializeSavedSearchColumnsToMarkdown,
} from '../src/core/netsuite/search-results';
import { renderSearchResultColumnInspectorPanel } from '../src/modules/search-result-column-inspector/module.entry';

const URL = 'https://td3050000.app.netsuite.com/app/common/search/adhocsearchresults.nl';

describe('saved search result column provenance', () => {
  it('distinguishes exact rendered header evidence from legacy row-export keys', () => {
    document.body.innerHTML = `
      <table id="div__body"><thead><tr>
        <td id="div__lab1" class="uir-list-header-td" data-label="Edit | View" data-nsps-id="columnheader__null" data-nsps-type="columnheader">Edit | View</td>
        <td id="div__lab2" class="uir-list-header-td" data-label="ID" data-nsps-id="columnheader__Entity_ENTITYID_raw" data-nsps-type="columnheader">ID</td>
        <td id="div__lab4" class="uir-list-header-td" data-label="EMAIL" data-nsps-id="columnheader__Entity_EMAIL_raw" data-nsps-type="columnheader">EMAIL</td>
        <th data-column-id="CustomerCode">Customer code</th>
      </tr></thead><tbody><tr><td>View</td><td>42</td><td>contact@example.test</td><td>C-01</td></tr></tbody></table>`;

    const inspection = buildSavedSearchResultInspection(URL, document);
    expect(inspection.columns.map((column) => [column.id, column.renderedIdentifier, column.identifierSource])).toEqual([
      ['edit_view_1', 'edit_view_1', 'derived-label-index'],
      ['entity_entityid_raw', 'columnheader__Entity_ENTITYID_raw', 'data-nsps-id'],
      ['entity_email_raw', 'columnheader__Entity_EMAIL_raw', 'data-nsps-id'],
      ['customercode', 'CustomerCode', 'data-column-id'],
    ]);

    const exportData = buildSavedSearchResultExport(URL, document);
    expect(exportData.rows[0]?.valuesByColumn).toEqual({
      edit_view_1: 'View',
      entity_entityid_raw: '42',
      entity_email_raw: 'contact@example.test',
      customercode: 'C-01',
    });
    expect(serializeSavedSearchColumnsToMarkdown(inspection.columns)).toContain(
      '| 2 | ID | columnheader__Entity_ENTITYID_raw | data-nsps-id |  |  |',
    );

    const panel = document.createElement('section');
    renderSearchResultColumnInspectorPanel(panel, URL, document);
    expect(panel.textContent).toContain('Rendered Identifier');
    expect(panel.textContent).toContain('Source');
    expect(panel.textContent).toContain('page. They do not verify NetSuite record-schema field IDs.');
    expect(panel.textContent).toContain('columnheader__Entity_ENTITYID_raw');
    expect(panel.textContent).toContain('derived-label-index');
    expect(panel.textContent).not.toContain('Field ID');
    expect(panel.querySelector('caption')?.textContent).toBe('Visible saved search result columns');
    expect(Array.from(panel.querySelectorAll('th')).every((header) => header.scope === 'col')).toBe(true);
  });

  it('preserves legacy identifier selection, whitespace, and sensitive-column filtering', () => {
    const longSensitiveIdentifier = `${'marker'.repeat(400)}_secret_fixture_marker`;
    document.body.innerHTML = `
      <table id="div__body"><thead><tr>
        <th id="Fallback_Header" data-ns-column-id="" data-column-id="Other">Primary empty fallback</th>
        <th data-ns-column-id="  MiXeD  ">Whitespace explicit</th>
        <th data-nsps-id=" columnheader__Entity_ID_raw">NSPS prefix whitespace</th>
        <th id="  CuStPage_Memo_Header  ">Element prefix whitespace</th>
        <th data-column-id="${longSensitiveIdentifier}">Ordinary label</th>
      </tr></thead><tbody><tr><td>fallback</td><td>mixed</td><td>nsps</td><td>element</td><td>must-not-export</td></tr></tbody></table>`;

    const exportData = buildSavedSearchResultExport(URL, document);

    expect(exportData.columns.map((column) => [column.id, column.renderedIdentifier, column.identifierSource])).toEqual([
      ['fallback', 'Fallback_Header', 'element-id'],
      ['  mixed  ', '  MiXeD  ', 'data-ns-column-id'],
      ['nsps_prefix_whitespace_3', 'nsps_prefix_whitespace_3', 'derived-label-index'],
      ['  custpage_memo_header  ', '  CuStPage_Memo_Header  ', 'element-id'],
    ]);
    expect(exportData.rows).toEqual([
      {
        index: 0,
        cells: ['fallback', 'mixed', 'nsps', 'element'],
        valuesByColumn: {
          fallback: 'fallback',
          '  mixed  ': 'mixed',
          nsps_prefix_whitespace_3: 'nsps',
          '  custpage_memo_header  ': 'element',
        },
      },
    ]);
    expect(JSON.stringify(exportData)).not.toContain('must-not-export');
  });
});
