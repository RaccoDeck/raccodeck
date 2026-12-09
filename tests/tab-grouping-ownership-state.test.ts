import { describe, expect, it, vi } from 'vitest';
import { parseTabGroupingOwnershipState } from '../src/modules/tab-grouping/ownership-state';

function makeGroup(groupId = 41, windowId = 7) {
  return { groupId, windowId, bucketKey: '12345:PROD', expectedTitle: 'ABC PROD', expectedColor: 'blue' };
}

function makeState() {
  return {
    version: 1,
    groups: [makeGroup()],
    assignments: [{ groupId: 41, tabId: 5 }],
    manualOptOuts: [{ tabId: 8, windowId: 7 }],
  };
}

function makeBoundedState(groupCount = 1_000, assignmentCount = 10_000, optOutCount = 10_000) {
  return {
    version: 1,
    groups: Array.from({ length: groupCount }, (_, index) => makeGroup(index)),
    assignments: Array.from({ length: assignmentCount }, (_, index) => ({ groupId: index % groupCount, tabId: index })),
    manualOptOuts: Array.from({ length: optOutCount }, (_, index) => ({ tabId: assignmentCount + index, windowId: 7 })),
  };
}

describe('strict tab-grouping ownership snapshot parsing', () => {
  it('distinguishes a valid empty snapshot from missing or malformed data', () => {
    expect(parseTabGroupingOwnershipState({ version: 1, groups: [], assignments: [] })).toEqual({
      status: 'valid', state: { version: 1, groups: [], assignments: [] },
    });
    for (const value of [undefined, null, false, 0, '', [], {}, { version: 2, groups: [], assignments: [] }]) {
      expect(parseTabGroupingOwnershipState(value)).toEqual({ status: 'invalid' });
    }
  });

  it('preserves complete version-one data, order and pending cleanup without inventing claims', () => {
    const input = { ...makeState(), pendingCleanup: true };
    input.groups.push(makeGroup(9, 2));
    input.assignments.push({ groupId: 9, tabId: 6 });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
    expect(parseTabGroupingOwnershipState({ version: 1, groups: [makeGroup()], assignments: [] })).toEqual({
      status: 'valid', state: { version: 1, groups: [makeGroup()], assignments: [] },
    });
  });

  it('accepts omitted or undefined optional values and omits an empty opt-out list', () => {
    const expected = { status: 'valid', state: { version: 1, groups: [], assignments: [] } };
    expect(parseTabGroupingOwnershipState({ version: 1, groups: [], assignments: [], manualOptOuts: [] })).toEqual(expected);
    expect(parseTabGroupingOwnershipState({
      version: 1, groups: [], assignments: [], manualOptOuts: undefined, pendingCleanup: undefined,
    })).toEqual(expected);
  });

  it.each([false, null, 0, 'true'])('rejects an invalid pendingCleanup value: %s', (pendingCleanup) => {
    expect(parseTabGroupingOwnershipState({ ...makeState(), pendingCleanup })).toEqual({ status: 'invalid' });
  });

  it.each(['version', 'groups', 'assignments'])('requires the snapshot field %s', (key) => {
    const input: Record<string, unknown> = makeState();
    delete input[key];
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
  });

  const records = [
    ['snapshot', (state: ReturnType<typeof makeState>) => state],
    ['group', (state: ReturnType<typeof makeState>) => state.groups[0]],
    ['assignment', (state: ReturnType<typeof makeState>) => state.assignments[0]],
    ['opt-out', (state: ReturnType<typeof makeState>) => state.manualOptOuts[0]],
  ] as const;

  it.each(records)('rejects extra enumerable, non-enumerable and symbol keys on the %s', (_name, select) => {
    for (const [key, enumerable] of [['unexpected', true], ['hidden', false], [Symbol('unexpected'), true]] as const) {
      const input = makeState();
      Object.defineProperty(select(input), key, { value: 1, enumerable });
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    }
  });

  it.each(records)('rejects custom/inherited prototypes on the %s', (_name, select) => {
    const input = makeState();
    Object.setPrototypeOf(select(input), { inherited: true });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
  });

  it('accepts plain null-prototype data records at every level', () => {
    const input = makeState();
    for (const value of [input, ...input.groups, ...input.assignments, ...input.manualOptOuts]) {
      Object.setPrototypeOf(value, null);
    }
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: {
      version: 1, groups: [makeGroup()], assignments: [{ groupId: 41, tabId: 5 }], manualOptOuts: [{ tabId: 8, windowId: 7 }],
    } });
  });

  it('rejects class instances and inherited required fields', () => {
    class Snapshot {
      version = 1;
      groups: unknown[] = [];
      assignments: unknown[] = [];
    }
    expect(parseTabGroupingOwnershipState(new Snapshot())).toEqual({ status: 'invalid' });
    expect(parseTabGroupingOwnershipState(Object.create({ version: 1, groups: [], assignments: [] }))).toEqual({ status: 'invalid' });
  });

  it.each(records)('does not invoke getters on the %s', (name, select) => {
    const input = makeState();
    const getter = vi.fn(() => { throw new Error('Getter must not run.'); });
    const field = name === 'snapshot' ? 'groups' : name === 'group' ? 'groupId' : 'tabId';
    Object.defineProperty(select(input), field, { get: getter, enumerable: true });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    expect(getter).not.toHaveBeenCalled();
  });

  it('returns invalid for unreadable object descriptors without throwing', () => {
    const proxy = Proxy.revocable(makeState(), {});
    proxy.revoke();
    expect(parseTabGroupingOwnershipState(proxy.proxy)).toEqual({ status: 'invalid' });
  });

  it.each(['groups', 'assignments', 'manualOptOuts'] as const)('rejects non-arrays, holes and decorations in %s', (key) => {
    const hole = new Array(1);
    const decorated = [{ ...makeState()[key][0] }];
    Object.defineProperty(decorated, 'unexpected', { value: true });
    const symbolArray = [{ ...makeState()[key][0] }];
    Object.defineProperty(symbolArray, Symbol('unexpected'), { value: true });
    for (const value of [null, {}, '[]', hole, decorated, symbolArray]) {
      expect(parseTabGroupingOwnershipState({ ...makeState(), [key]: value })).toEqual({ status: 'invalid' });
    }
  });

  it.each(['groups', 'assignments', 'manualOptOuts'] as const)('does not invoke an array entry getter in %s', (key) => {
    const getter = vi.fn(() => { throw new Error('Array getter must not run.'); });
    const list: unknown[] = [null];
    Object.defineProperty(list, '0', { get: getter, enumerable: true });
    expect(parseTabGroupingOwnershipState({ ...makeState(), [key]: list })).toEqual({ status: 'invalid' });
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([
    ['groupId', 'group'], ['windowId', 'group'], ['groupId', 'assignment'], ['tabId', 'assignment'],
    ['tabId', 'opt-out'], ['windowId', 'opt-out'],
  ] as const)('rejects unsafe/non-numeric %s on %s', (field, owner) => {
    for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, -Infinity, '1', null, undefined, 1n]) {
      const input = makeState();
      const record = owner === 'group' ? input.groups[0] : owner === 'assignment' ? input.assignments[0] : input.manualOptOuts[0];
      Object.defineProperty(record, field, { value, enumerable: true });
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    }
  });

  it.each([0, Number.MAX_SAFE_INTEGER])('accepts safe ID boundary %s with exact references', (id) => {
    const input = {
      version: 1,
      groups: [makeGroup(id, id)],
      assignments: [{ groupId: id, tabId: id }],
      manualOptOuts: [{ tabId: id === 0 ? 1 : 0, windowId: id }],
    };
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
  });

  it.each(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'])('accepts the native color %s', (color) => {
    const input = makeState();
    input.groups[0].expectedColor = color;
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
  });

  it.each(['', 'gray', 'Blue', 'transparent', 1, null, undefined])('rejects an unknown color: %s', (color) => {
    const input = makeState();
    Object.defineProperty(input.groups[0], 'expectedColor', { value: color });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
  });

  it.each(['bucketKey', 'expectedTitle'] as const)('bounds %s without trimming or inventing its content', (field) => {
    for (const text of ['x', 'x'.repeat(160), '  ', '  Nom natif 🦝  ', '__NSP_UNNAMED_NEW_GROUP__']) {
      const input = makeState();
      input.groups[0][field] = text;
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
    }
    for (const value of ['', 'x'.repeat(161), 1, null, undefined]) {
      const input = makeState();
      Object.defineProperty(input.groups[0], field, { value });
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    }
  });

  it('rejects duplicate group IDs, including conflicting windows', () => {
    for (const windowId of [7, 8]) {
      const input = makeState();
      input.groups.push(makeGroup(41, windowId));
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    }
  });

  it('rejects missing assignment targets and duplicate assigned tabs across groups', () => {
    const dangling = makeState();
    dangling.assignments[0].groupId = 42;
    expect(parseTabGroupingOwnershipState(dangling)).toEqual({ status: 'invalid' });
    for (const groupId of [41, 42]) {
      const input = makeState();
      input.groups.push(makeGroup(42, 8));
      input.assignments.push({ groupId, tabId: 5 });
      expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    }
  });

  it('rejects a duplicate opted-out tab/window pair', () => {
    const input = makeState();
    input.manualOptOuts.push({ tabId: 8, windowId: 7 });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
  });

  it('preserves opt-outs for the same tab ID in distinct windows', () => {
    const input = makeState();
    input.manualOptOuts.push({ tabId: 8, windowId: 8 });
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
  });

  it('rejects an opt-out conflicting with the exact assigned tab/window, not another window', () => {
    const input = makeState();
    input.manualOptOuts = [{ tabId: 5, windowId: 7 }];
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'invalid' });
    input.manualOptOuts[0].windowId = 8;
    expect(parseTabGroupingOwnershipState(input)).toEqual({ status: 'valid', state: input });
  });

  it('accepts all three collection limits exactly', () => {
    const parsed = parseTabGroupingOwnershipState(makeBoundedState());
    expect(parsed.status).toBe('valid');
    if (parsed.status !== 'valid') throw new Error('Expected a valid bounded snapshot.');
    expect(parsed.state.groups).toHaveLength(1_000);
    expect(parsed.state.assignments).toHaveLength(10_000);
    expect(parsed.state.manualOptOuts).toHaveLength(10_000);
  });

  it.each([
    ['groups', 1_001, 10_000, 10_000],
    ['assignments', 1_000, 10_001, 10_000],
    ['manualOptOuts', 1_000, 10_000, 10_001],
  ] as const)('rejects a snapshot over the %s limit without truncation', (_name, groups, assignments, optOuts) => {
    expect(parseTabGroupingOwnershipState(makeBoundedState(groups, assignments, optOuts))).toEqual({ status: 'invalid' });
  });

  it('returns independent deep snapshots without mutating frozen input or retaining a cache', () => {
    const input = makeState();
    for (const value of [...input.groups, ...input.assignments, ...input.manualOptOuts]) Object.freeze(value);
    for (const value of [input.groups, input.assignments, input.manualOptOuts, input]) Object.freeze(value);
    const first = parseTabGroupingOwnershipState(input);
    const second = parseTabGroupingOwnershipState(input);
    expect(first).toEqual({ status: 'valid', state: input });
    expect(second).toEqual(first);
    if (first.status !== 'valid' || second.status !== 'valid') throw new Error('Expected copied valid snapshots.');
    expect(first.state).not.toBe(input);
    expect(first.state).not.toBe(second.state);
    expect(first.state.groups).not.toBe(input.groups);
    expect(first.state.assignments).not.toBe(input.assignments);
    expect(first.state.manualOptOuts).not.toBe(input.manualOptOuts);
    expect(first.state.groups[0]).not.toBe(input.groups[0]);
    expect(first.state.assignments[0]).not.toBe(input.assignments[0]);
    expect(first.state.manualOptOuts![0]).not.toBe(input.manualOptOuts[0]);
    first.state.groups[0].expectedTitle = 'Changed copy';
    first.state.assignments[0].tabId = 99;
    first.state.manualOptOuts![0].windowId = 99;
    expect(second).toEqual({ status: 'valid', state: input });
    expect(parseTabGroupingOwnershipState(input)).toEqual(second);
  });
});
