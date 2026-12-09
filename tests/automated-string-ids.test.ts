// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: { storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } } }));
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { findAutomatedStringIdFields, generateAutomatedStringId, inferredAutomatedStringIdPrefix, inferAutomatedStringIdDefinitionKind, resolveAutomatedStringIdPrefix, shouldApplyAutomatedStringId } from '../src/modules/automated-string-ids/id-generation';
import {
  automatedStringIdValueHash,
  buildAutomatedStringIdHighRiskAuditInput,
  runAuditedAutomatedStringIdWrite,
} from '../src/modules/automated-string-ids/module.entry';
beforeEach(() => {
  (window as any).happyDOM.setURL('https://td3050000.app.netsuite.com/app/center/card.nl');
  document.body.innerHTML = '<input id="name" value="Customer"><input id="scriptid"><div id="panel"></div>';
});
function reviewedOwner() {
  (window as any).happyDOM.setURL('https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9');
  const root = document.getElementById('panel')!;
  return { root, signal: new AbortController().signal, isCurrent: () => root.isConnected };
}

describe('automated string IDs', () => {
  it('generates deterministic ASCII snake-case IDs', () => {
    expect(generateAutomatedStringId('Résumé: Client & Co.').generated).toBe('resume_client_co');
    expect(generateAutomatedStringId('Customer Status', { prefix: 'customrecord' }).generated).toBe('customrecord_customer_status');
  });

  it('rejects empty sources and invalid prefixes', () => {
    expect(generateAutomatedStringId('  ').reason).toBe('empty-source');
    expect(generateAutomatedStringId('Name', { prefix: '***' }).reason).toBe('invalid-prefix');
  });

  it('bounds generated IDs without leaving a trailing separator', () => {
    expect(generateAutomatedStringId('A very long name', { prefix: 'customrecord', maxLength: 14 }).generated).toBe('customrecord_a');
  });

  it('finds a unique Name and Script ID pair and rejects ambiguity', () => {
    expect(findAutomatedStringIdFields([{ id: 'name', label: 'Name', value: 'Customer status' }, { id: 'scriptid', label: 'Script ID', value: '' }])).toEqual(expect.objectContaining({ name: expect.objectContaining({ id: 'name' }), scriptId: expect.objectContaining({ id: 'scriptid' }) }));
    expect(findAutomatedStringIdFields([{ id: 'name', label: 'Name', value: 'One' }, { id: 'nameorig', label: 'Name', value: 'Two' }, { id: 'scriptid', label: 'Script ID', value: '' }]).name).toBeUndefined();
  });

  it('infers Custom Record and Custom Transaction prefixes from visible definition context', () => {
    expect(inferAutomatedStringIdDefinitionKind(
      [{ id: 'scriptid', label: 'Script ID' }, { id: 'name', label: 'Custom Record Type Name' }],
      'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl',
    )).toBe('customRecord');
    expect(inferredAutomatedStringIdPrefix('customRecord')).toBe('customrecord');
    expect(resolveAutomatedStringIdPrefix('', 'customRecord')).toBe('customrecord');
    expect(resolveAutomatedStringIdPrefix('custrecord', 'customRecord')).toBe('custrecord');
    expect(inferAutomatedStringIdDefinitionKind(
      [{ id: 'scriptid', label: 'Script ID' }, { id: 'name', label: 'Custom Transaction Type Name' }],
      'https://td3050000.app.netsuite.com/app/accounting/transactions/customtransaction.nl',
    )).toBe('customTransaction');
    expect(inferredAutomatedStringIdPrefix('customTransaction')).toBe('customtransaction');
    expect(inferAutomatedStringIdDefinitionKind([{ id: 'scriptid', label: 'Script ID' }], 'https://td3050000.app.netsuite.com/app/common/custom/other.nl')).toBeUndefined();
  });
  it('never applies over a user-authored value', () => {
    expect(shouldApplyAutomatedStringId('', 'customrecord_customer')).toBe(true);
    expect(shouldApplyAutomatedStringId('custrecord_manual', 'customrecord_customer')).toBe(false);
  });

  it('binds the technical value hash to both the target field and proposed value', () => {
    const hash = automatedStringIdValueHash('scriptid', 'customrecord_customer');
    expect(hash).toMatch(/^[a-f0-9]{16}$/);
    expect(hash).not.toBe(automatedStringIdValueHash('scriptid', 'customrecord_vendor'));
    expect(hash).not.toBe(automatedStringIdValueHash('custrecord_id', 'customrecord_customer'));
  });

  it('builds a complete secret-free V2 audit input with full SHA-256 safeguards', () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9';
    const input = buildAutomatedStringIdHighRiskAuditInput(
      'scriptid',
      '',
      'customrecord_customer',
      pageUrl,
      'success',
    );

    expect(input).toMatchObject({
      actionId: 'apply-proposed-id',
      featureId: 'automated-string-ids',
      operation: 'fieldHelpSetValue',
      pageUrl,
      status: 'success',
      target: 'scriptid',
      targetUrl: pageUrl,
    });
    expect(input.safeguards.backup).toMatchObject({
      hash: 'not-applicable',
      state: 'not-created',
    });
    expect(input.safeguards.payload).toMatchObject({
      hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      marker: 'field:scriptid',
    });
    expect(JSON.stringify(input)).not.toContain('customrecord_customer');
  });

  it('does not mutate when the audit intent cannot be stored', async () => {
    const run = vi.fn();
    const result = await runAuditedAutomatedStringIdWrite({
      beforeValue: '',
      fieldId: 'scriptid',
      kind: 'fieldHelpSetValue',
      text: 'customrecord_customer',
      url: 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9',
      value: 'customrecord_customer',
      valueHash: automatedStringIdValueHash('scriptid', 'customrecord_customer'),
    }, 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9', {
      begin: vi.fn(async () => { throw new Error('storage unavailable'); }),
      owner: reviewedOwner(), nameId: 'name', nameValue: 'Customer',
      run,
    });

    expect(result).toEqual(expect.objectContaining({ ok: false }));
    expect(run).not.toHaveBeenCalled();
  });

  it('preserves the true write result when finalization fails', async () => {
    const begin = vi.fn(async (input: any) => createHighRiskAuditEntryV2({ ...input, id: 'hra2:string-id-unit', status: 'intent-recorded', result: 'Intent recorded' }));
    const run = vi.fn(async () => ({
      ok: true as const,
      data: {
        fieldId: 'scriptid',
        kind: 'automatedStringIdApply' as const,
        phase: 'execute' as const, leaseId: 'nsp_sid_' + 'a'.repeat(32), applied: true,
        value: 'customrecord_customer',
      },
    }));
    const result = await runAuditedAutomatedStringIdWrite({
      beforeValue: '',
      fieldId: 'scriptid',
      kind: 'fieldHelpSetValue',
      text: 'customrecord_customer',
      url: 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9',
      value: 'customrecord_customer',
      valueHash: automatedStringIdValueHash('scriptid', 'customrecord_customer'),
    }, 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=9', {
      begin,
      complete: vi.fn(async () => { throw new Error('storage unavailable'); }),
      role: 'Customization Administrator',
      owner: reviewedOwner(), nameId: 'name', nameValue: 'Customer',
      run: run as any,
    });

    expect(result.ok).toBe(true);
    expect(result.ok && result.data.auditPending).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({
      role: 'Customization Administrator',
    }));
  });
});

it('recognizes NS Utils 3.10 definition-form field pairs without loosening ambiguity checks', () => {
  const fields = [
    { id: 'templatesetup-title', label: 'Title', value: 'Invoice Template' },
    { id: 'templatesetup-scriptid', label: 'Script ID', value: '' },
    { id: 'name', label: 'Name', value: 'Unrelated' },
  ];
  expect(findAutomatedStringIdFields(fields, 'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=4')).toEqual({
    name: fields[0], scriptId: fields[1],
  });
  expect(findAutomatedStringIdFields([
    { id: 'recordname', label: 'Name', value: 'Equipment' },
    { id: 'scriptid', label: 'Script ID', value: '' },
  ], 'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl')).toEqual(expect.objectContaining({
    name: expect.objectContaining({ id: 'recordname' }), scriptId: expect.objectContaining({ id: 'scriptid' }),
  }));
});
