// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { readRecordHeaderEvidence } from '../src/platform/netsuite/record-header';
import { recordVisualTaggerManifest } from '../src/modules/record-visual-tagger/module.manifest';
import englishMessages from '../public/_locales/en/messages.json';
import frenchMessages from '../public/_locales/fr/messages.json';

describe('record visual tagger native header contract', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('keeps missing evidence explicit and does not substitute arbitrary page text', () => {
    document.body.innerHTML = '<h1>Approved VIP customer</h1><p>Credit Hold</p>';

    expect(readRecordHeaderEvidence(document)).toEqual({
      status: { availability: 'missing', value: '' },
      entity: { availability: 'missing', value: '' },
      title: { availability: 'missing', value: '' },
    });
  });

  it('marks conflicting host and embedded record values ambiguous instead of selecting a document', () => {
    document.body.innerHTML = '<span id="status_val">Approved</span><span id="entity_val">First customer</span>';
    const embedded = document.implementation.createHTMLDocument();
    embedded.body.innerHTML = '<span class="uir-record-status">Credit Hold</span><span class="uir-entity-name">Second customer</span>';

    expect(readRecordHeaderEvidence(document, embedded)).toMatchObject({
      status: { availability: 'ambiguous', value: '' },
      entity: { availability: 'ambiguous', value: '' },
    });
  });

  it('accepts repeated identical native values across documents while preserving the original label', () => {
    document.body.innerHTML = '<span id="status_val">Paid In Full</span><span id="entity_val">Acme</span>';
    const embedded = document.implementation.createHTMLDocument();
    embedded.body.innerHTML = '<span class="uir-record-status"> Paid In Full </span><span class="uir-entity-name">Acme</span>';

    expect(readRecordHeaderEvidence(document, embedded)).toMatchObject({
      status: { availability: 'available', value: 'Paid In Full' },
      entity: { availability: 'available', value: 'Acme' },
    });
    expect(readRecordHeaderEvidence(document, document).status).toEqual({ availability: 'available', value: 'Paid In Full' });
  });

  it.each(['Customer:', 'Vendor', 'Entity', 'Client :', 'Fournisseur', 'Entité'])(
    'recognizes the observed EN/FR contextual label %s without translating its business value',
    (label) => {
      document.body.innerHTML = `
        <div data-automation-id="contextual-info-with-label"><label></label><a>Acme stratégique</a></div>`;
      document.querySelector('label')!.textContent = label;

      expect(readRecordHeaderEvidence(document).entity).toEqual({ availability: 'available', value: 'Acme stratégique' });
    },
  );

  it('ignores unrelated contextual labels even when their content contains a matching keyword', () => {
    document.body.innerHTML = `
      <div data-automation-id="contextual-info-with-label"><label>Memo</label><a>VIP Customer</a></div>`;

    expect(readRecordHeaderEvidence(document).entity).toEqual({ availability: 'missing', value: '' });
  });

  it('reads the current native input value without changing its attribute or emitting events', () => {
    document.body.innerHTML = '<input id="entity_display" value="Original attribute"><input id="status_val" value="Original status">';
    const entity = document.querySelector<HTMLInputElement>('#entity_display')!;
    const status = document.querySelector<HTMLInputElement>('#status_val')!;
    entity.value = 'Current customer';
    status.value = 'Pending Billing';
    const valuesBefore = [entity.value, status.value];
    const attributesBefore = [entity.getAttribute('value'), status.getAttribute('value')];
    const nativeEvents: string[] = [];
    for (const input of [entity, status]) {
      input.addEventListener('change', () => nativeEvents.push('change'));
      input.addEventListener('input', () => nativeEvents.push('input'));
    }

    expect(readRecordHeaderEvidence(document)).toMatchObject({
      entity: { availability: 'available', value: 'Current customer' },
      status: { availability: 'available', value: 'Pending Billing' },
    });
    expect([entity.value, status.value]).toEqual(valuesBefore);
    expect([entity.getAttribute('value'), status.getAttribute('value')]).toEqual(attributesBefore);
    expect(nativeEvents).toEqual([]);
  });

  it('excludes injected descendants and injected lookalike fields without mutating native markup', () => {
    document.body.innerHTML = `
      <span id="status_val">Approved<span data-nsp-injected="other-feature">Credit Hold</span></span>
      <span id="entity_val">Ordinary customer<span data-nsp-placement-slot="append">VIP</span></span>
      <div data-nsp-shadow-surface="other-panel"><span class="uir-record-status">Rejected</span></div>`;
    const nativeMarkup = document.body.innerHTML;

    expect(readRecordHeaderEvidence(document)).toMatchObject({
      status: { availability: 'available', value: 'Approved' },
      entity: { availability: 'available', value: 'Ordinary customer' },
    });
    expect(document.body.innerHTML).toBe(nativeMarkup);
  });

  it('declares the implemented setting, EN/FR labels, browser limits and existing inspiration source', () => {
    expect(recordVisualTaggerManifest.settings).toEqual([{
      key: 'enableBuiltinRules',
      control: 'toggle',
      defaultValue: true,
      labelKey: 'settingRecordVisualTaggerBuiltinLabel',
      descriptionKey: 'settingRecordVisualTaggerBuiltinDescription',
    }]);
    expect(recordVisualTaggerManifest.browserSupport).toEqual({ chromium: true, firefox: true, safari: false });
    expect(recordVisualTaggerManifest.inspirations).toEqual([{ sourceId: 'netsuite-utilities' }]);
    for (const key of ['settingRecordVisualTaggerBuiltinLabel', 'settingRecordVisualTaggerBuiltinDescription'] as const) {
      expect(englishMessages[key].message.length).toBeGreaterThan(0);
      expect(frenchMessages[key].message.length).toBeGreaterThan(0);
    }
  });
});
