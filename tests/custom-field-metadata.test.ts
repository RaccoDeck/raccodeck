// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import {
  createCustomFieldRelations,
  markCustomFieldMetadataUnavailable,
  mergeCustomFieldRelations,
  readCustomFieldMetadata,
  type CustomFieldRelations,
} from '../src/core/netsuite/custom-field-metadata';

const PAGE = 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const FIELD_ID = 'custbody_project';
const DEFINITION = {
  href: 'https://example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12',
  label: 'Priorité du projet',
};
const NOT_REQUESTED = { provenance: 'none', reason: 'not-requested', status: 'not-read' } as const;
const SOURCE_NOT_EXPOSED = {
  provenance: 'definition-metadata', reason: 'source-not-exposed', status: 'not-exposed',
} as const;
const SOURCE_UNVERIFIED = {
  provenance: 'definition-metadata', reason: 'native-source-mapping-unverified', status: 'unresolved',
} as const;
const STORAGE_NOT_EXPOSED = {
  provenance: 'definition-metadata', reason: 'store-value-not-exposed', status: 'not-exposed',
} as const;
const EXPECTED_RESOLVED: CustomFieldRelations = {
  customField: DEFINITION,
  definition: { provenance: 'customization-list', status: 'resolved', value: DEFINITION },
  definitionStatus: 'resolved',
  fieldType: 'List/Record',
  metadataStatus: 'not-read',
  selectedValues: NOT_REQUESTED,
  source: NOT_REQUESTED,
  sourceStatus: 'not-read',
  storage: NOT_REQUESTED,
};

function resolved(): CustomFieldRelations {
  return createCustomFieldRelations({ status: 'resolved', definition: { ...DEFINITION }, fieldType: 'List/Record' });
}

function read(xml: string, relation = resolved()): CustomFieldRelations {
  return readCustomFieldMetadata(relation, xml, FIELD_ID, PAGE);
}

describe('custom field definition and metadata outcomes', () => {
  it('initializes independent evidence for definition, source, storage and selected values', () => {
    expect(resolved()).toMatchObject({
      definition: {
        provenance: 'customization-list',
        status: 'resolved',
        value: DEFINITION,
      },
      selectedValues: {
        provenance: 'none',
        reason: 'not-requested',
        status: 'not-read',
      },
      source: {
        provenance: 'none',
        reason: 'not-requested',
        status: 'not-read',
      },
      storage: {
        provenance: 'none',
        reason: 'not-requested',
        status: 'not-read',
      },
    });
  });

  it('keeps independent evidence when metadata exposes an unverified source but no Store Value setting', () => {
    const result = read('<record id="12"><selectrecordtype>205</selectrecordtype></record>');

    expect(result.definition).toEqual({
      provenance: 'customization-list',
      status: 'resolved',
      value: DEFINITION,
    });
    expect(result.source).toEqual({
      provenance: 'definition-metadata',
      reason: 'native-source-mapping-unverified',
      status: 'unresolved',
    });
    expect(result.storage).toEqual({
      provenance: 'definition-metadata',
      reason: 'store-value-not-exposed',
      status: 'not-exposed',
    });
    expect(result.selectedValues).toEqual({
      provenance: 'none',
      reason: 'not-requested',
      status: 'not-read',
    });
  });

  it('does not promote an invalid native Store Value scalar', () => {
    const result = read('<record id="12"><storevalue>false</storevalue></record>');

    expect(result.storage).toEqual({
      provenance: 'definition-metadata',
      reason: 'native-store-value-shape-unverified',
      status: 'unrecognized',
    });
    expect(result.storage).not.toHaveProperty('value');
  });

  it('preserves the exact native definition and type before metadata is read', () => {
    expect(resolved()).toEqual(EXPECTED_RESOLVED);
  });

  it.each(['not-found', 'ambiguous', 'unsupported'] as const)('retains the %s definition outcome without inventing a field', (status) => {
    const relation = createCustomFieldRelations({ status });
    expect(relation).toEqual({
      definition: {
        provenance: 'customization-list',
        reason: status === 'not-found' ? 'definition-not-found'
          : status === 'ambiguous' ? 'definition-ambiguous' : 'definition-unsupported',
        status,
      },
      definitionStatus: status,
      metadataStatus: 'not-read',
      selectedValues: NOT_REQUESTED,
      source: NOT_REQUESTED,
      sourceStatus: 'not-read',
      storage: NOT_REQUESTED,
    });
    expect(read('<record id="12"/>', relation)).toEqual({ ...relation, metadataStatus: 'unrecognized' });
  });

  it.each([
    ['record ID', '<record id="12"/>'],
    ['direct script ID', '<record><scriptid> custbody_project </scriptid></record>'],
    ['script ID attribute', '<record scriptid="custbody_project"/>'],
    ['consistent record and script IDs', '<record id="12" scriptid="custbody_project"><scriptid>custbody_project</scriptid></record>'],
    ['native response envelope', '<nsResponse><record id="12"><scriptid>custbody_project</scriptid></record></nsResponse>'],
  ])('recognizes metadata associated by %s', (_name, xml) => {
    expect(read(xml)).toEqual({
      ...EXPECTED_RESOLVED,
      metadataStatus: 'recognized',
      source: SOURCE_NOT_EXPOSED,
      sourceStatus: 'not-exposed',
      storage: STORAGE_NOT_EXPOSED,
    });
  });

  it('does not allow metadata to replace the resolved native definition label or field type', () => {
    const result = read('<record id="12"><label>Different label</label><fieldtype>TEXT</fieldtype></record>');
    expect(result.customField).toEqual(DEFINITION);
    expect(result.fieldType).toBe('List/Record');
  });

  it.each([
    ['unsupported root', '<entitycustomfield scriptid="custbody_project"><storevalue>T</storevalue></entitycustomfield>'],
    ['arbitrary wrapper', '<response><record id="12"/></response>'],
    ['nested response wrapper', '<nsResponse><data><record id="12"/></data></nsResponse>'],
    ['malformed XML', '<record id="12"><scriptid>custbody_project</record>'],
    ['missing identity', '<record><isformula>T</isformula><defaultvalue>1</defaultvalue></record>'],
    ['identity inside a child machine', '<record><machine><scriptid>custbody_project</scriptid></machine></record>'],
    ['foreign identity namespace', '<record xmlns:foreign="urn:foreign"><foreign:scriptid>custbody_project</foreign:scriptid></record>'],
    ['foreign record namespace', '<record xmlns="urn:foreign" id="12"/>'],
    ['foreign response namespace', '<foreign:nsResponse xmlns:foreign="urn:foreign"><record id="12"/></foreign:nsResponse>'],
    ['doctype', '<!DOCTYPE record><record id="12"/>'],
    ['doctype with external entity', '<!DOCTYPE record [<!ENTITY external SYSTEM "https://attacker.test/value">]><record id="12"><defaultvalue>&external;</defaultvalue></record>'],
    ['oversize XML', '<record id="12">' + 'x'.repeat(1_000_001) + '</record>'],
    ['empty response', ''],
  ])('keeps the verified definition when metadata has %s', (_name, xml) => {
    expect(read(xml)).toEqual({ ...EXPECTED_RESOLVED, metadataStatus: 'unrecognized', sourceStatus: 'not-read' });
  });

  it.each([
    ['different record ID', '<record id="13"/>'],
    ['different direct script ID', '<record><scriptid>custbody_other</scriptid></record>'],
    ['different script ID attribute', '<record scriptid="custbody_other"/>'],
    ['conflicting script IDs', '<record scriptid="custbody_project"><scriptid>custbody_other</scriptid></record>'],
    ['record ID contradicting script ID', '<record id="13"><scriptid>custbody_project</scriptid></record>'],
    ['empty record ID', '<record id=""/>'],
    ['empty script ID', '<record><scriptid/></record>'],
  ])('reports a mismatch for %s without losing the verified definition', (_name, xml) => {
    expect(read(xml)).toEqual({ ...EXPECTED_RESOLVED, metadataStatus: 'mismatch', sourceStatus: 'not-read' });
  });

  it.each([
    ['duplicate direct identity', '<record id="12"><scriptid>custbody_project</scriptid><scriptid>custbody_project</scriptid></record>'],
    ['structured identity', '<record id="12"><scriptid><value>custbody_project</value></scriptid></record>'],
    ['multiple records', '<nsResponse><record id="12"/><record id="12"/></nsResponse>'],
    ['nested record', '<record id="12"><record id="13"/></record>'],
  ])('reports ambiguity for %s', (_name, xml) => {
    expect(read(xml)).toEqual({ ...EXPECTED_RESOLVED, metadataStatus: 'ambiguous', sourceStatus: 'not-read' });
  });

  it.each([
    'https://other.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12',
    'https://example.app.netsuite.com/app/common/custom/entitycustfield.nl?id=12',
    'https://example.app.netsuite.com/app/site/hosting/scriptlet.nl?script=12',
  ])('does not read metadata against an invalid definition target %s', (href) => {
    const relation = { ...resolved(), customField: { ...DEFINITION, href } };
    const result = read('<record id="12"><isformula>T</isformula><defaultvalue>1</defaultvalue></record>', relation);
    expect(result).toEqual({ ...relation, metadataStatus: 'unrecognized', sourceStatus: 'not-read' });
  });
});

describe('metadata source evidence and formula compatibility', () => {
  it.each([
    '<selectrecordtype>205</selectrecordtype>',
    '<selectrecordtype>-112</selectrecordtype>',
    '<staticlistrecordtype>205</staticlistrecordtype>',
    '<selectrecordtype>205</selectrecordtype><staticlistrecordtype>206</staticlistrecordtype>',
    '<selectrecordtype>[scriptid=customrecord_project]</selectrecordtype>',
    '<selectrecordtype>[scriptid=customlist_priority]</selectrecordtype>',
    '<selectrecordtype/>',
    '<selectrecordtype>205</selectrecordtype><selectrecordtype>206</selectrecordtype>',
  ])('keeps exposed source metadata unresolved without fabricating a URL: %s', (source) => {
    const result = read('<record id="12">' + source + '</record>');
    expect(result).toEqual({
      ...EXPECTED_RESOLVED,
      metadataStatus: 'recognized',
      source: SOURCE_UNVERIFIED,
      sourceStatus: 'unresolved',
      storage: STORAGE_NOT_EXPOSED,
    });
    expect(result).not.toHaveProperty('sourceList');
  });

  it.each([
    ['', STORAGE_NOT_EXPOSED],
    ['<storevalue>T</storevalue>', { provenance: 'definition-metadata', status: 'resolved', value: true }],
    ['<storevalue>F</storevalue>', { provenance: 'definition-metadata', status: 'resolved', value: false }],
  ] as const)('reads only the evidenced native Store Value shape %s', (stored, storage) => {
    const result = read('<record id="12">' + stored + '</record>');
    expect(result).toEqual({
      ...EXPECTED_RESOLVED,
      metadataStatus: 'recognized',
      source: SOURCE_NOT_EXPOSED,
      sourceStatus: 'not-exposed',
      storage,
    });
  });

  it('does not borrow source or formula values from child machines or foreign namespaces', () => {
    const xml = '<record id="12" xmlns:foreign="urn:foreign">'
      + '<machine><selectrecordtype>205</selectrecordtype><isformula>T</isformula><defaultvalue>child formula</defaultvalue></machine>'
      + '<foreign:selectrecordtype>206</foreign:selectrecordtype><foreign:isformula>T</foreign:isformula>'
      + '<foreign:defaultvalue>foreign formula</foreign:defaultvalue></record>';
    expect(read(xml)).toEqual({
      ...EXPECTED_RESOLVED,
      metadataStatus: 'recognized',
      source: SOURCE_NOT_EXPOSED,
      sourceStatus: 'not-exposed',
      storage: STORAGE_NOT_EXPOSED,
    });
  });

  it('retains explicit formulas with the existing whitespace normalization', () => {
    const xml = '<record id="12"><isformula>T</isformula><defaultvalue>\n CASE\t WHEN {amount} &lt; 0\r\n THEN 0 ELSE {amount} END \n</defaultvalue></record>';
    expect(read(xml)).toEqual({
      ...EXPECTED_RESOLVED, metadataStatus: 'recognized', source: SOURCE_NOT_EXPOSED,
      sourceStatus: 'not-exposed', storage: STORAGE_NOT_EXPOSED,
      formula: 'CASE WHEN {amount} < 0 THEN 0 ELSE {amount} END',
    });
    expect(read('<record id="12"><isformula>T</isformula><defaultvalue>0</defaultvalue></record>').formula).toBe('0');
  });

  it('bounds retained formula text without changing the source outcome', () => {
    const formula = 'x'.repeat(100_001);
    const result = read('<record id="12"><isformula>T</isformula><defaultvalue>' + formula + '</defaultvalue><selectrecordtype>205</selectrecordtype></record>');
    expect(result.formula).toBe('x'.repeat(100_000));
    expect(result.metadataStatus).toBe('recognized');
    expect(result.sourceStatus).toBe('unresolved');
    expect(result).not.toHaveProperty('sourceList');
  });

  it.each([
    '<defaultvalue>1</defaultvalue>',
    '<isformula>F</isformula><defaultvalue>1</defaultvalue>',
    '<isformula>true</isformula><defaultvalue>1</defaultvalue>',
    '<isformula>T</isformula><defaultvalue> \n </defaultvalue>',
    '<isformula>T</isformula><isformula>T</isformula><defaultvalue>1</defaultvalue>',
    '<isformula>T</isformula><defaultvalue>1</defaultvalue><defaultvalue>2</defaultvalue>',
    '<isformula><value>T</value></isformula><defaultvalue>1</defaultvalue>',
    '<isformula>T</isformula><defaultvalue><value>1</value></defaultvalue>',
  ])('does not expose a formula without unique explicit scalar evidence: %s', (fields) => {
    expect(read('<record id="12">' + fields + '</record>')).toEqual({
      ...EXPECTED_RESOLVED, metadataStatus: 'recognized', source: SOURCE_NOT_EXPOSED,
      sourceStatus: 'not-exposed', storage: STORAGE_NOT_EXPOSED,
    });
  });
});

describe('independent relation evidence merging', () => {
  it('retains previously verified source, storage and selected values when a same-definition refresh is unavailable', () => {
    const previous: CustomFieldRelations = {
      ...EXPECTED_RESOLVED,
      selectedValues: {
        provenance: 'native-selector-handler',
        status: 'resolved',
        value: [{
          href: 'https://example.app.netsuite.com/app/common/entity/custjob.nl?id=7',
          kind: 'record',
          text: 'Example customer',
          value: '7',
        }],
      },
      source: {
        provenance: 'native-definition-page',
        status: 'resolved',
        value: {
          href: 'https://example.app.netsuite.com/app/common/entity/custjob.nl',
          kind: 'standard-record',
          label: 'Customer',
        },
      },
      sourceStatus: 'resolved',
      storage: { provenance: 'native-definition-page', status: 'resolved', value: false },
    };
    const unavailable = markCustomFieldMetadataUnavailable(resolved());

    expect(mergeCustomFieldRelations(previous, unavailable)).toMatchObject({
      definition: EXPECTED_RESOLVED.definition,
      metadataStatus: 'unavailable',
      selectedValues: previous.selectedValues,
      source: previous.source,
      sourceStatus: 'resolved',
      storage: previous.storage,
    });
  });

  it('does not carry verified relations to a different definition identity', () => {
    const previous: CustomFieldRelations = {
      ...EXPECTED_RESOLVED,
      storage: { provenance: 'native-definition-page', status: 'resolved', value: true },
    };
    const replacement = createCustomFieldRelations({
      status: 'resolved',
      definition: {
        href: 'https://example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=13',
        label: 'Replacement',
      },
    });

    expect(mergeCustomFieldRelations(previous, replacement)).toEqual(replacement);
  });
});

describe('inert metadata reads and stale result cleanup', () => {
  it.each([
    ['recognized', '<record id="12"/>'],
    ['unrecognized', '<unrelated/>'],
    ['mismatch', '<record id="13"/>'],
    ['ambiguous', '<nsResponse><record id="12"/><record id="13"/></nsResponse>'],
  ])('removes stale formula/source results on a %s read without mutating the input', (status, xml) => {
    const relation: CustomFieldRelations = {
      ...EXPECTED_RESOLVED, metadataStatus: 'recognized', source: SOURCE_UNVERIFIED,
      sourceStatus: 'unresolved', storage: STORAGE_NOT_EXPOSED,
      formula: 'stale formula', sourceList: { href: DEFINITION.href, label: 'stale source' },
    };
    const before = structuredClone(relation);
    Object.freeze(relation.customField);
    Object.freeze(relation.sourceList);
    Object.freeze(relation);
    const result = read(xml, relation);
    expect(result.metadataStatus).toBe(status);
    expect(result.customField).toEqual(DEFINITION);
    expect(result).not.toHaveProperty('formula');
    expect(result).not.toHaveProperty('sourceList');
    expect(relation).toEqual(before);
  });

  it('does not execute embedded scripts, navigate, fetch, or mutate the live document', () => {
    const documentBefore = document.documentElement.outerHTML;
    const urlBefore = window.location.href;
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected metadata fetch'));
    try {
      const result = read('<record id="12">'
        + '<script>window.alert("executed"); document.body.setAttribute("data-metadata-executed", "true");</script>'
        + '<script src="https://attacker.test/payload.js"/>'
        + '<isformula>T</isformula><defaultvalue>&lt;img src="https://attacker.test/pixel" onerror="window.alert(1)"&gt;</defaultvalue>'
        + '</record>');
      expect(result.metadataStatus).toBe('recognized');
      expect(result.formula).toBe('<img src="https://attacker.test/pixel" onerror="window.alert(1)">');
      expect(alert).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(document.documentElement.outerHTML).toBe(documentBefore);
      expect(window.location.href).toBe(urlBefore);
    } finally {
      vi.unstubAllGlobals();
      fetch.mockRestore();
    }
  });
});
