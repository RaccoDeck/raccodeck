// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  createCustomFieldRelations,
  readCustomFieldMetadata,
  readCustomFieldSelectedValues,
  type CustomFieldRelations,
} from '../src/core/netsuite/custom-field-metadata';
import { resolveCustomFieldDefinitionFromList } from '../src/core/netsuite/custom-field-links';

const ORIGIN = 'https://example.app.netsuite.com';
const PAGE = ORIGIN + '/app/accounting/transactions/salesord.nl?id=42';

function relation(
  fieldId: string,
  definitionId: string,
  sourceLabel: string,
  fieldType = 'List/Record',
): CustomFieldRelations {
  return createCustomFieldRelations({
    status: 'resolved',
    definition: {
      href: `${ORIGIN}/app/common/custom/bodycustfield.nl?id=${definitionId}`,
      label: fieldId,
    },
    fieldType,
    sourceLabel,
  });
}

function fieldRoot(fieldId: string, valueMarkup: string): HTMLElement {
  const root = document.createElement('div');
  root.dataset.fieldName = fieldId;
  root.innerHTML = `<a href="javascript:void('help')">Help</a>
    <span data-nsps-type="field_input" data-field-type="select">
      <span class="inputreadonly uir-field-input" data-fieldtype="multiselect" data-mode="view">${valueMarkup}</span>
    </span>`;
  return root;
}

describe('native custom-field relation evidence', () => {
  it('retains the native List/Record label from the exact definition row', () => {
    const html = `<table><tr><th>#</th><th>Description</th><th>From Bundle</th><th>ID</th><th>Type</th><th>List</th></tr>
      <tr><td>1</td><td><a href="/app/common/custom/bodycustfield.nl?id=743&amp;e=T">MX Operation Type</a></td><td></td>
      <td>custbody_4599_mx_operation_type</td><td>List/Record</td><td>MX Operation Type</td></tr></table>`;

    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_4599_mx_operation_type', PAGE)).toEqual({
      status: 'resolved',
      definition: {
        href: `${ORIGIN}/app/common/custom/bodycustfield.nl?id=743`,
        label: 'MX Operation Type',
      },
      fieldType: 'List/Record',
      sourceLabel: 'MX Operation Type',
    });
  });

  it.each([
    {
      name: 'custom list',
      fieldId: 'custbody_custom_list',
      definitionId: '743',
      sourceId: '130',
      sourceLabel: 'MX Operation Type',
      listFlag: 'T',
      kind: 'custom-list',
      href: `${ORIGIN}/app/common/custom/custlist.nl?id=130`,
    },
    {
      name: 'custom record',
      fieldId: 'custbody_custom_record',
      definitionId: '1188',
      sourceId: '143',
      sourceLabel: 'Bank Details',
      listFlag: 'F',
      kind: 'custom-record',
      href: `${ORIGIN}/app/common/custom/custrecord.nl?id=143`,
    },
  ])('resolves an evidenced $name source definition', ({ fieldId, definitionId, sourceId, sourceLabel, listFlag, kind, href }) => {
    const result = readCustomFieldMetadata(
      relation(fieldId, definitionId, sourceLabel),
      `<nsResponse><record id="${definitionId}"><scriptid>${fieldId}</scriptid><fieldtype>SELECT</fieldtype>
        <fldselectislist>${listFlag}</fldselectislist><selectrecordtype>${sourceId}</selectrecordtype>
        <staticlistrecordtype>${sourceId}</staticlistrecordtype><storevalue>T</storevalue></record></nsResponse>`,
      fieldId,
      PAGE,
    );

    expect(result.sourceStatus).toBe('resolved');
    expect(result.source).toEqual({
      provenance: 'definition-metadata',
      status: 'resolved',
      value: { href, internalId: sourceId, kind, label: sourceLabel },
    });
    expect(result.storage).toEqual({ provenance: 'definition-metadata', status: 'resolved', value: true });
  });

  it('identifies a standard-record source without inventing an unobserved list URL', () => {
    const result = readCustomFieldMetadata(
      relation('custbody_project', '311', 'Project'),
      '<nsResponse><record id="311"><scriptid>custbody_project</scriptid><fieldtype>SELECT</fieldtype>'
        + '<fldselectislist>F</fldselectislist><selectrecordtype>-7</selectrecordtype>'
        + '<staticlistrecordtype>-7</staticlistrecordtype><storevalue>T</storevalue></record></nsResponse>',
      'custbody_project',
      PAGE,
    );

    expect(result.sourceStatus).toBe('partial');
    expect(result.source).toEqual({
      provenance: 'definition-metadata',
      reason: 'native-record-route-not-exposed',
      status: 'partial',
      value: { internalId: '-7', kind: 'standard-record', label: 'Project' },
    });
  });

  it.each([
    ['T', true],
    ['F', false],
  ] as const)('reads the evidenced native Store Value scalar %s', (stored, expected) => {
    const result = readCustomFieldMetadata(
      relation('custbody_store_test', '608', 'Terms', 'Integer Number'),
      `<record id="608"><scriptid>custbody_store_test</scriptid><storevalue>${stored}</storevalue></record>`,
      'custbody_store_test',
      PAGE,
    );
    expect(result.storage).toEqual({ provenance: 'definition-metadata', status: 'resolved', value: expected });
  });

  it.each([
    '<fieldtype>SELECT</fieldtype><fldselectislist>T</fldselectislist><selectrecordtype>-7</selectrecordtype>',
    '<fieldtype>SELECT</fieldtype><fldselectislist>F</fldselectislist><selectrecordtype>143</selectrecordtype><staticlistrecordtype>144</staticlistrecordtype>',
    '<fieldtype>TEXT</fieldtype><fldselectislist>F</fldselectislist><selectrecordtype>143</selectrecordtype>',
    '<fieldtype>MULTISELECT</fieldtype><fldselectislist>maybe</fldselectislist><selectrecordtype>143</selectrecordtype>',
  ])('does not turn a contradictory native source shape into a URL: %s', (source) => {
    const result = readCustomFieldMetadata(
      relation('custbody_invalid_source', '12', 'Invalid source'),
      `<record id="12"><scriptid>custbody_invalid_source</scriptid>${source}</record>`,
      'custbody_invalid_source',
      PAGE,
    );
    expect(result.source.status).not.toBe('resolved');
    expect(result.source.value).toBeUndefined();
  });

  it('reads one exact native link for every selected standard-record value', () => {
    const base = readCustomFieldMetadata(
      relation('custbody_roles', '89', 'Role', 'Multiple Select'),
      '<record id="89"><scriptid>custbody_roles</scriptid><fieldtype>MULTISELECT</fieldtype>'
        + '<fldselectislist>F</fldselectislist><selectrecordtype>-118</selectrecordtype><storevalue>T</storevalue></record>',
      'custbody_roles',
      PAGE,
    );
    const root = fieldRoot('custbody_roles',
      '<a href="/app/setup/role.nl?id=1233"><span>Accounts payable</span></a><br>'
      + '<a href="/app/setup/role.nl?id=1135"><span>A/P Analyst</span></a>');

    expect(readCustomFieldSelectedValues(base, 'custbody_roles', root, PAGE).selectedValues).toEqual({
      provenance: 'native-field-value-link',
      status: 'resolved',
      value: [
        { href: `${ORIGIN}/app/setup/role.nl?id=1233`, kind: 'record', text: 'Accounts payable', value: '1233' },
        { href: `${ORIGIN}/app/setup/role.nl?id=1135`, kind: 'record', text: 'A/P Analyst', value: '1135' },
      ],
    });
  });

  it('accepts an exact native custom-record value link only for the evidenced record type', () => {
    const base = readCustomFieldMetadata(
      relation('custbody_reports', '1274', 'CSR - Report', 'Multiple Select'),
      '<record id="1274"><scriptid>custbody_reports</scriptid><fieldtype>MULTISELECT</fieldtype>'
        + '<fldselectislist>F</fldselectislist><selectrecordtype>205</selectrecordtype><storevalue>T</storevalue></record>',
      'custbody_reports',
      PAGE,
    );
    const exact = fieldRoot('custbody_reports',
      '<a href="/app/common/custom/custrecordentry.nl?rectype=205&amp;id=901">France Income Statement</a>');
    const mismatch = fieldRoot('custbody_reports',
      '<a href="/app/common/custom/custrecordentry.nl?rectype=206&amp;id=901">Wrong type</a>');

    expect(readCustomFieldSelectedValues(base, 'custbody_reports', exact, PAGE).selectedValues).toMatchObject({
      status: 'resolved',
      value: [{
        href: `${ORIGIN}/app/common/custom/custrecordentry.nl?rectype=205&id=901`,
        kind: 'record',
        text: 'France Income Statement',
        value: '901',
      }],
    });
    expect(readCustomFieldSelectedValues(base, 'custbody_reports', mismatch, PAGE).selectedValues).toEqual({
      provenance: 'native-field-value-link',
      reason: 'selected-value-link-unrecognized',
      status: 'unrecognized',
    });
  });

  it('links a visible custom-list selection to its evidenced list definition', () => {
    const base = readCustomFieldMetadata(
      relation('custbody_operation_type', '743', 'MX Operation Type'),
      '<record id="743"><scriptid>custbody_operation_type</scriptid><fieldtype>SELECT</fieldtype>'
        + '<fldselectislist>T</fldselectislist><selectrecordtype>130</selectrecordtype><storevalue>T</storevalue></record>',
      'custbody_operation_type',
      PAGE,
    );
    const root = fieldRoot('custbody_operation_type', 'Professional Services');

    expect(readCustomFieldSelectedValues(base, 'custbody_operation_type', root, PAGE).selectedValues).toEqual({
      provenance: 'native-field-value-text',
      status: 'resolved',
      value: [{
        href: `${ORIGIN}/app/common/custom/custlist.nl?id=130`,
        kind: 'custom-list',
        text: 'Professional Services',
      }],
    });
  });

  it('ignores help links and rejects foreign, scripted, edit, or unrelated record destinations', () => {
    const base = readCustomFieldMetadata(
      relation('custbody_roles', '89', 'Role', 'Multiple Select'),
      '<record id="89"><scriptid>custbody_roles</scriptid><fieldtype>MULTISELECT</fieldtype>'
        + '<fldselectislist>F</fldselectislist><selectrecordtype>-118</selectrecordtype></record>',
      'custbody_roles',
      PAGE,
    );
    const root = fieldRoot('custbody_roles',
      '<a href="https://attacker.test/app/setup/role.nl?id=1">Foreign</a><br>'
      + '<a href="javascript:alert(1)">Scripted</a><br>'
      + '<a href="/app/setup/role.nl?id=1233&amp;e=T">Edit</a><br>'
      + '<a href="/app/site/hosting/scriptlet.nl?id=1233">Suitelet</a>');
    const unrelated = fieldRoot('custbody_other', '<a href="/app/setup/role.nl?id=1233">Role</a>');

    expect(readCustomFieldSelectedValues(base, 'custbody_roles', root, PAGE).selectedValues).toEqual({
      provenance: 'native-field-value-link',
      reason: 'selected-value-link-unrecognized',
      status: 'unrecognized',
    });
    expect(readCustomFieldSelectedValues(base, 'custbody_roles', unrelated, PAGE).selectedValues).toEqual({
      provenance: 'none',
      reason: 'selected-values-not-exposed',
      status: 'not-exposed',
    });
  });
});
