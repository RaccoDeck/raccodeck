// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  classifyCustomField,
  getCustomFieldDiscoveryUrl,
  getCustomFieldFallbackLink,
  getCustomFieldListUrl,
  getCustomFieldMetadataUrl,
  normalizeCustomFieldDefinitionUrl,
  resolveCustomFieldDefinitionFromList,
  resolveNativeCustomFieldDefinition,
} from '../src/core/netsuite/custom-field-links';

const PAGE = 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const BODY = '/app/common/custom/bodycustfield.nl?id=12';

function row(id: string, href = BODY): string {
  return `<tr><td><a href="${href}">Project field</a></td><td>${id}</td><td>List/Record</td></tr>`;
}

describe('custom field family and safe navigation', () => {
  it.each([
    ['custbody_project', 'body'], ['custcol_project', 'column'], ['custentity_project', 'entity'],
    ['custitem_project', 'item'], ['custitemnumber_project', 'item-number'], ['custrecord_project', 'record'],
    ['custevent_project', 'crm'], ['custpage_project', 'page'],
    ['custbody1', 'body'], ['custcol2', 'column'], ['custentity3', 'entity'], ['custitem4', 'item'],
    ['custitemnumber5', 'item-number'], ['custrecord1', 'record'], ['custevent6', 'crm'], ['custpage7', 'page'],
  ])('classifies %s as %s without assuming persistence for page fields', (id, family) => {
    expect(classifyCustomField(id)).toBe(family);
  });

  it.each(['custbody_', 'custbody_project ', 'custbody_project?x=1', 'custbodyx', 'custbody0', 'memo', 'customrecord_project', 'custrecord_' + 'a'.repeat(241)])('rejects malformed or unrelated field ID %s', (id) => {
    expect(classifyCustomField(id)).toBeUndefined();
  });

  it.each([
    ['custbody_project', 'bodycustfield'], ['custcol_project', 'columncustfield'],
    ['custentity_project', 'entitycustfield'], ['custitem_project', 'itemcustfield'],
    ['custitemnumber_project', 'itemnumbercustfield'], ['custrecord_project', 'custreccustfield'],
    ['custevent_project', 'eventcustfield'], ['custevent_project', 'crmcustfield'],
  ])('accepts only observed family definition routes for %s / %s', (id, path) => {
    expect(normalizeCustomFieldDefinitionUrl(`/app/common/custom/${path}.nl?id=12&e=T&whence=`, id, PAGE))
      .toBe(`https://example.app.netsuite.com/app/common/custom/${path}.nl?id=12`);
  });

  it.each([
    '/app/site/hosting/scriptlet.nl?script=12&deploy=1',
    '/app/common/custom/custrecordentry.nl?id=12',
    '/app/common/custom/entitycustfield.nl?id=12',
    '/app/common/custom/bodycustfield.nl',
    '/app/common/custom/bodycustfield.nl?id=0',
    '/app/common/custom/bodycustfield.nl?id=-12',
    '/app/common/custom/bodycustfield.nl?id=12&id=13',
    '/app/common/custom/bodycustfield.nl?id=12&action=delete',
    '/app/common/custom/bodycustfield.nl?id=12&xml=T',
    '/app/common/custom/bodycustfield.nl?id=12&whence=%2Fapp%2Fsite%2Fhosting%2Fscriptlet.nl',
    '/app/common/custom/bodycustfield.nl?id=12&e=DELETE',
    '/app/common/custom/bodycustfield.nl?id=12&rectype=42',
    '/app/common/custom/bodycustfield.nl?id=12#x',
    'https://other.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12',
    'https://example.app.netsuite.com.attacker.test/app/common/custom/bodycustfield.nl?id=12',
    'http://example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12',
    'https://user:password@example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12',
    'https://example.app.netsuite.com:444/app/common/custom/bodycustfield.nl?id=12',
    'javascript:alert(1)',
  ])('rejects unsafe, unrelated or non-definition navigation %s', (href) => {
    expect(normalizeCustomFieldDefinitionUrl(href, 'custbody_project', PAGE)).toBeUndefined();
  });

  it('does not confuse custom-record fields with Other Record Fields', () => {
    expect(normalizeCustomFieldDefinitionUrl('/app/common/custom/othercustfield.nl?id=12', 'custrecord_project', PAGE)).toBeUndefined();
    expect(normalizeCustomFieldDefinitionUrl('/app/common/custom/custreccustfield.nl?id=12&rectype=42', 'custrecord_project', PAGE))
      .toBe('https://example.app.netsuite.com/app/common/custom/custreccustfield.nl?id=12&rectype=42');
  });

  it('resolves native default numeric script IDs without treating their suffix as an internal ID', () => {
    // Oracle documents custbody1 and custrecord1 as real script IDs; the
    // definition internal ID must still come from the exact row/native link.
    expect(getCustomFieldListUrl('custbody1', PAGE)).toBe(getCustomFieldListUrl('custbody_project', PAGE));
    expect(resolveCustomFieldDefinitionFromList('<table>' + row('custbody1') + row('custbody10', BODY.replace('12', '99')) + '</table>', 'custbody1', PAGE).definition?.href)
      .toBe('https://example.app.netsuite.com' + BODY);
    expect(normalizeCustomFieldDefinitionUrl('/app/common/custom/custreccustfield.nl?id=91', 'custrecord1', PAGE))
      .toBe('https://example.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91');
    expect(getCustomFieldMetadataUrl(BODY, 'custpage7', PAGE)).toBeUndefined();
  });

  it('separates XML reads from definition navigation', () => {
    expect(getCustomFieldMetadataUrl(BODY, 'custbody_project', PAGE)).toBe('https://example.app.netsuite.com' + BODY + '&xml=T');
    expect(getCustomFieldMetadataUrl('/app/site/hosting/scriptlet.nl?script=12', 'custbody_project', PAGE)).toBeUndefined();
  });

  it('offers proven field-list fallbacks without fabricating a direct internal ID', () => {
    expect(getCustomFieldListUrl('custbody_project', PAGE)).toBe('https://example.app.netsuite.com/app/common/custom/bodycustfields.nl');
    expect(getCustomFieldFallbackLink('custbody_project', PAGE)).toEqual({ kind: 'field-list', href: getCustomFieldListUrl('custbody_project', PAGE) });
    expect(getCustomFieldListUrl('custevent_project', PAGE)).toBeUndefined();
    expect(getCustomFieldListUrl('custitemnumber_project', PAGE)).toBeUndefined();
    expect(getCustomFieldListUrl('custrecord_project', PAGE)).toBeUndefined();
  });

  it('labels the custom-record fallback as a record type, not a field or creation form', () => {
    expect(getCustomFieldFallbackLink('custrecord_project', 'https://example.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&rectype=205'))
      .toEqual({ kind: 'record-type', href: 'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205' });
    expect(getCustomFieldFallbackLink('custrecord_project', PAGE + '&rectype=205')).toBeUndefined();
    expect(getCustomFieldFallbackLink('custrecord_project', 'https://example.app.netsuite.com/next/record?rectype=205')).toBeUndefined();
    expect(getCustomFieldFallbackLink('custrecord_project', 'https://example.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&rectype=206')).toBeUndefined();
  });

  it('uses only established list or custom-record type routes for explicit discovery', () => {
    expect(getCustomFieldDiscoveryUrl('custbody1', PAGE))
      .toBe('https://example.app.netsuite.com/app/common/custom/bodycustfields.nl?frame=B');
    expect(getCustomFieldDiscoveryUrl('custrecord1', 'https://example.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&rectype=205'))
      .toBe('https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(getCustomFieldDiscoveryUrl('custrecord_project', 'https://example.app.netsuite.com/app/common/custom/custrecordentrylist.nl?rectype=205'))
      .toBe('https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    for (const fieldId of ['custevent_project', 'custitemnumber_project', 'custpage_project', 'custrecord_project']) {
      expect(getCustomFieldDiscoveryUrl(fieldId, PAGE)).toBeUndefined();
    }
    expect(getCustomFieldDiscoveryUrl('custrecord_project', 'https://example.app.netsuite.com/next/record?rectype=205')).toBeUndefined();
  });

  it('never invents a persisted definition for a custpage field or unsafe host', () => {
    expect(getCustomFieldFallbackLink('custpage_project', PAGE)).toBeUndefined();
    expect(normalizeCustomFieldDefinitionUrl(BODY, 'custpage_project', PAGE)).toBeUndefined();
    expect(getCustomFieldListUrl('custbody_project', 'http://example.app.netsuite.com/app/center/card.nl')).toBeUndefined();
    expect(getCustomFieldListUrl('custbody_project', 'https://example.test/app/center/card.nl')).toBeUndefined();
  });
});

describe('exact inert list resolution', () => {
  it('selects an exact script ID and skips an unrelated first link', () => {
    const html = `<table><tr><td><a href="/app/site/hosting/scriptlet.nl?script=1">Unrelated</a><a href="${BODY}">Project field</a></td><td> custbody_project </td><td>List/Record</td></tr>${row('custbody_project_2', BODY.replace('12', '13'))}</table>`;
    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE)).toEqual({ status: 'resolved', definition: { href: 'https://example.app.netsuite.com' + BODY, label: 'Project field' }, fieldType: 'List/Record' });
  });

  it('does not execute HTML or honor an untrusted base URL', () => {
    const html = `<base href="https://attacker.test/"><script>throw new Error('not executed')</script><table>${row('custbody_project', 'bodycustfield.nl?id=12')}</table>`;
    // Relative native paths use the proven list page, never the foreign <base>.
    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE).definition?.href).toBe('https://example.app.netsuite.com' + BODY);
    expect(resolveCustomFieldDefinitionFromList(html.replace('href="bodycustfield.nl', 'href="/app/common/custom/bodycustfield.nl'), 'custbody_project', PAGE).status).toBe('resolved');
  });

  it('fails closed on duplicate exact rows even if both point to the same definition', () => {
    expect(resolveCustomFieldDefinitionFromList('<table>' + row('custbody_project') + row('custbody_project') + '</table>', 'custbody_project', PAGE))
      .toEqual({ status: 'ambiguous' });
  });

  it('fails closed on multiple distinct definitions in the exact row', () => {
    const html = `<table><tr><td>custbody_project</td><td><a href="${BODY}">One</a><a href="${BODY.replace('12', '13')}">Two</a></td></tr></table>`;
    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE)).toEqual({ status: 'ambiguous' });
  });

  it('treats duplicate edit/view links as one field and excludes nested layout rows', () => {
    const html = `<table><tr><td><table><tr><td><a href="${BODY}">Project</a><a href="${BODY}&e=T">Edit</a></td><td>custbody_project</td></tr></table></td></tr></table>`;
    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE)).toEqual({ status: 'resolved', definition: { href: 'https://example.app.netsuite.com' + BODY, label: 'Project' } });
  });

  it.each(['Edit', 'View', 'Customize', 'Modifier', 'Afficher', 'Personnaliser'])(
    'preserves the native definition name when %s appears first', (action) => {
      const html = `<table><tr><td><a href="${BODY}&e=T">${action}</a><a href="${BODY}">Priorité du projet</a></td><td>custbody_project</td></tr></table>`;
      expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE)).toEqual({
        status: 'resolved', definition: { href: 'https://example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12', label: 'Priorité du projet' },
      });
    },
  );

  it('retains available native action text when no definition name is present', () => {
    const html = `<table><tr><td><a href="${BODY}&e=T">Edit</a><a href="${BODY}"></a></td><td>custbody_project</td></tr></table>`;
    expect(resolveCustomFieldDefinitionFromList(html, 'custbody_project', PAGE).definition?.label).toBe('Edit');
  });

  it.each(['custbody_project_2', 'prefix custbody_project', 'CUSTBODY_PROJECT'])('never uses an inexact ID cell %s', (id) => {
    expect(resolveCustomFieldDefinitionFromList('<table>' + row(id) + '</table>', 'custbody_project', PAGE)).toEqual({ status: 'not-found' });
  });

  it('distinguishes unsupported inputs from a missing row', () => {
    expect(resolveCustomFieldDefinitionFromList('x'.repeat(1_000_001), 'custbody_project', PAGE)).toEqual({ status: 'unsupported' });
    expect(resolveCustomFieldDefinitionFromList('<table>' + row('custpage_project') + '</table>', 'custpage_project', PAGE)).toEqual({ status: 'unsupported' });
    expect(resolveCustomFieldDefinitionFromList('', 'custbody_project', PAGE)).toEqual({ status: 'unsupported' });
    expect(resolveCustomFieldDefinitionFromList('<main>Unrecognized replacement page</main>', 'custbody_project', PAGE)).toEqual({ status: 'unsupported' });
    expect(resolveCustomFieldDefinitionFromList('<table><tr><td>custbody_other</td></tr></table>', 'custbody_project', PAGE)).toEqual({ status: 'not-found' });
  });
});

describe('custom-record Fields discovery', () => {
  const CONTENT = 'https://example.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&rectype=205';
  const DISCOVERY = 'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205';
  const FIELD_HTML = '<table><tr><td><a href="custreccustfield.nl?id=91&rectype=205">Project reference</a></td><td>custrecord1</td><td>List/Record</td></tr></table>';

  it('resolves an exact Fields row relative to the verified type page without treating the script suffix as its internal ID', () => {
    const html = '<base href="https://attacker.test/">' + FIELD_HTML
      + FIELD_HTML.replaceAll('custrecord1', 'custrecord10').replace('id=91', 'id=92');
    expect(resolveCustomFieldDefinitionFromList(html, 'custrecord1', CONTENT, DISCOVERY)).toEqual({
      status: 'resolved',
      definition: { href: 'https://example.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205', label: 'Project reference' },
      fieldType: 'List/Record',
    });
  });

  it('accepts an exact field link without an optional rectype parameter', () => {
    expect(resolveCustomFieldDefinitionFromList(FIELD_HTML.replace('&rectype=205', ''), 'custrecord1', CONTENT, DISCOVERY).definition?.href)
      .toBe('https://example.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91');
  });

  it('retains ambiguity for duplicate exact field rows', () => {
    expect(resolveCustomFieldDefinitionFromList(FIELD_HTML + FIELD_HTML, 'custrecord1', CONTENT, DISCOVERY))
      .toEqual({ status: 'ambiguous' });
  });

  it('rejects a field link whose declared record type contradicts the discovery page', () => {
    const wrongType = FIELD_HTML.replace('&rectype=205', '&rectype=206');
    expect(resolveCustomFieldDefinitionFromList(wrongType, 'custrecord1', CONTENT, DISCOVERY))
      .toEqual({ status: 'ambiguous' });
    const mixed = FIELD_HTML.replace('</a>', '</a><a href="custreccustfield.nl?id=91&rectype=206">Edit</a>');
    expect(resolveCustomFieldDefinitionFromList(mixed, 'custrecord1', CONTENT, DISCOVERY))
      .toEqual({ status: 'ambiguous' });
  });

  it.each([
    'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=206',
    'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205&id=206',
    'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205&action=delete',
    'https://example.app.netsuite.com/app/common/custom/custrecord.nl?id=205#fields',
    'https://other.app.netsuite.com/app/common/custom/custrecord.nl?id=205',
    'https://example.app.netsuite.com/app/site/hosting/scriptlet.nl?script=205',
  ])('rejects an unrelated or noncanonical fetched document URL %s', (fetchedUrl) => {
    expect(resolveCustomFieldDefinitionFromList(FIELD_HTML, 'custrecord1', CONTENT, fetchedUrl))
      .toEqual({ status: 'unsupported' });
  });

  it('rejects a fetched type page when the content URL does not prove its type', () => {
    expect(resolveCustomFieldDefinitionFromList(FIELD_HTML, 'custrecord1', PAGE, DISCOVERY))
      .toEqual({ status: 'unsupported' });
  });

  it('validates explicit fetched family-list URLs as well', () => {
    expect(resolveCustomFieldDefinitionFromList('<table>' + row('custbody_project', 'bodycustfield.nl?id=12') + '</table>',
      'custbody_project', PAGE, 'https://example.app.netsuite.com/app/common/custom/bodycustfields.nl?frame=B').definition?.href)
      .toBe('https://example.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12');
    expect(resolveCustomFieldDefinitionFromList('<table>' + row('custbody_project') + '</table>',
      'custbody_project', PAGE, 'https://example.app.netsuite.com/app/common/custom/entitycustfields.nl'))
      .toEqual({ status: 'unsupported' });
  });
});

describe('field-associated native customization links', () => {
  it('recognizes a native hyperlink in the exact field label without network activity', () => {
    const label = document.createElement('span');
    label.id = 'custbody_project_fs_lbl';
    label.innerHTML = `<a href="${BODY}">Customize</a>`;
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, label)).toEqual({ status: 'resolved', definition: { href: 'https://example.app.netsuite.com' + BODY, label: 'Customize' } });
  });

  it('supports an exact field-associated anchor as the root', () => {
    const link = document.createElement('a');
    link.setAttribute('data-fieldid', 'custrecord_project');
    link.href = '/app/common/custom/custreccustfield.nl?id=91';
    link.textContent = 'Customize';
    expect(resolveNativeCustomFieldDefinition('custrecord_project', PAGE, link).status).toBe('resolved');
  });

  it('does not adopt unrelated, whole-document, JavaScript or ambiguous links', () => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `<a href="${BODY}">Customize</a>`;
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, wrapper)).toEqual({ status: 'not-found' });
    wrapper.id = 'custbody_project_fs';
    wrapper.innerHTML = '<a href="javascript:customize()">Customize</a>';
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, wrapper)).toEqual({ status: 'not-found' });
    wrapper.innerHTML = `<a href="${BODY}">One</a><a href="${BODY.replace('12', '13')}">Two</a>`;
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, wrapper)).toEqual({ status: 'ambiguous' });
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, document.body)).toEqual({ status: 'not-found' });
  });

  it('ignores a descendant explicitly associated with a different field', () => {
    const wrapper = document.createElement('div');
    wrapper.id = 'custbody_project_fs';
    wrapper.innerHTML = `<span data-fieldid="custbody_other"><a href="${BODY}">Wrong field</a></span>`;
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, wrapper)).toEqual({ status: 'not-found' });
    wrapper.innerHTML = `<span id="custbody_other_fs_lbl"><a href="${BODY}">Wrong field</a></span>`;
    expect(resolveNativeCustomFieldDefinition('custbody_project', PAGE, wrapper)).toEqual({ status: 'not-found' });
  });
});
