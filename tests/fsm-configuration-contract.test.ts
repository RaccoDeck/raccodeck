import { describe, expect, it } from 'vitest';
import {
  buildFsmVersionExternalId, fsmConfigurationFamilyId, parseFsmVersionMetadata,
} from '../src/core/page-bridge/fsm-configuration-contract';
import { validatePageReadData, validatePageReadPayload } from '../src/core/messaging/page-read-operations';

const context = { accountId: 'TEST_SB1', roleId: '1042' };
const item = { id: '12', name: 'Config', isInactive: false, externalId: '', version: null };

describe('FSM configuration metadata and read boundary', () => {
  it('round trips version and backup provenance independently of names', () => {
    const version = { kind: 'version' as const, familyId: '12', version: 2, sourceId: '12' };
    const backup = { kind: 'backup' as const, familyId: '12', nonce: '46ca1e82-f732-4494-9238-19e18bf56a63', sourceId: '30' };
    for (const metadata of [version, backup]) {
      expect(parseFsmVersionMetadata(buildFsmVersionExternalId(metadata).toUpperCase())).toEqual(metadata);
    }
    const legacy = { ...item, name: 'Same — v999' };
    expect(fsmConfigurationFamilyId(legacy)).toBe('12');
    expect(fsmConfigurationFamilyId({ ...item, id: '30', version })).toBe('12');
  });

  it.each(['', 'raccodeck:fsm:v1:12:version:0:source:12', 'raccodeck:fsm:v1:12:version:02:source:12',
    'raccodeck:fsm:v2:12:version:2:source:12', 'raccodeck:fsm:v1:12:backup:bad:source:12',
    'raccodeck:fsm:v1:12:backup:46ca1e82-f732-0494-9238-19e18bf56a63:source:12',
    'raccodeck:fsm:v1:12:backup:46ca1e82-f732-4494-1238-19e18bf56a63:source:12',
    'raccodeck:fsm:v1:12:version:9007199254740992:source:12', 'raccodeck:fsm:v1:12:version:2:source:12:extra'])('keeps unrecognized external IDs independent: %s', (id) => {
    expect(parseFsmVersionMetadata(id)).toBeNull();
  });

  it('rejects invalid metadata rather than generating ambiguous provenance', () => {
    expect(() => buildFsmVersionExternalId({ kind: 'version', familyId: '0', version: 2, sourceId: '12' })).toThrow();
    expect(() => buildFsmVersionExternalId({ kind: 'backup', familyId: '12', sourceId: '12', nonce: '00000000-0000-0000-0000-000000000000' })).toThrow();
  });

  it('allows only fixed typed read arguments', () => {
    expect(validatePageReadPayload('listFsmConfigurations', {})).toBe(true);
    expect(validatePageReadPayload('listFsmConfigurations', { cursor: '20', pageSize: 100 })).toBe(true);
    expect(validatePageReadPayload('readFsmConfiguration', { id: '12', context })).toBe(true);
    for (const payload of [{ recordType: 'customer' }, { cursor: '-1' }, { pageSize: 101 }, { context: { accountId: 'a', roleId: '' } }]) {
      expect(validatePageReadPayload('listFsmConfigurations', payload)).toBe(false);
    }
    expect(validatePageReadPayload('readFsmConfiguration', { id: '12', fieldId: 'memo' })).toBe(false);
  });

  it('requires correlated complete snapshots and exact typed metadata', () => {
    const result = { status: 'complete', snapshot: { ...item, context, source: '{\r\n "//comment": "</script>"\r\n}' }, context };
    expect(validatePageReadData('readFsmConfiguration', result, { id: '12', context })).toBe(true);
    expect(validatePageReadData('readFsmConfiguration', result, { id: '13', context })).toBe(false);
    expect(validatePageReadData('readFsmConfiguration', result, { id: '12', context: { ...context, roleId: '3' } })).toBe(false);
    expect(validatePageReadData('readFsmConfiguration', { ...result, snapshot: null })).toBe(false);
    expect(validatePageReadData('readFsmConfiguration', { ...result, snapshot: { ...result.snapshot, extra: 1 } })).toBe(false);
  });

  it('distinguishes partial pages, empty accounts and failures without trusting duplicate IDs', () => {
    const result = { status: 'complete', items: [item], context, nextCursor: null };
    expect(validatePageReadData('listFsmConfigurations', result)).toBe(true);
    expect(validatePageReadData('listFsmConfigurations', { ...result, status: 'incomplete', nextCursor: '12' })).toBe(true);
    expect(validatePageReadData('listFsmConfigurations', { ...result, status: 'empty', items: [] })).toBe(true);
    expect(validatePageReadData('listFsmConfigurations', { ...result, status: 'empty' })).toBe(false);
    expect(validatePageReadData('listFsmConfigurations', { ...result, items: [item, item] })).toBe(false);
    expect(validatePageReadData('listFsmConfigurations', { ...result, items: [{ ...item, version: { kind: 'version', familyId: '12', version: 2, sourceId: '12' } }] })).toBe(false);
    expect(validatePageReadData('listFsmConfigurations', { status: 'denied', items: [], context, nextCursor: null })).toBe(true);
  });
});
