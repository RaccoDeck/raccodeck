import { describe, expect, it } from 'vitest';
import { FsmDocument, parseFsmDocument, pathKey, semanticChanges, textDiff } from '../src/modules/nextservice-config-json/studio-document';

describe('FSM lossless document parsing', () => {
  it('indexes value and key offsets without changing unknown data or JSON expression strings', () => {
    const source = ' \r\n{ "//": "note", "mobile": { "tabs": [ {"id":"a", "show":"${record.x === true}"} ] }, "opaque":1e+03 }\r\n';
    const parsed = parseFsmDocument(source);
    expect(parsed.valid).toBe(true);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.value).toEqual({ '//': 'note', mobile: { tabs: [{ id: 'a', show: '${record.x === true}' }] }, opaque: 1000 });
    const node = parsed.nodes.get(pathKey(['mobile', 'tabs', 0, 'id']))!;
    expect(source.slice(node.start, node.end)).toBe('"a"');
    expect(source.slice(node.keyStart, node.keyEnd)).toBe('"id"');
    const document = new FsmDocument(source);
    expect(document.source).toBe(source);
    expect(document.originalSource).toBe(source);
    expect(document.canUndo).toBe(false);
  });

  it.each(['[]', 'null', '42', '{"a":1,}', '{/*comment*/"a":1}', '{"a":undefined}'])('rejects non-object or non-strict JSON: %s', (source) => {
    expect(parseFsmDocument(source)).toMatchObject({ valid: false, diagnostics: [expect.objectContaining({ message: expect.any(String) })] });
  });

  it.each(['{"same":1,"same":2}', '{"nested":{"a":1,"\\u0061":2}}', '{"__proto__":1,"__proto__":2}'])('diagnoses duplicate keys before structural editing: %s', (source) => {
    expect(parseFsmDocument(source).diagnostics.some((diagnostic) => /duplicate/i.test(diagnostic.message))).toBe(true);
    const document = new FsmDocument(source);
    expect(document.valid).toBe(false);
    expect(() => document.replace([], {})).toThrow();
    expect(document.source).toBe(source);
  });

  it('reports excessive nesting without crashing or accepting a partial document', () => {
    const source = '{"deep":' + '['.repeat(600) + '0' + ']'.repeat(600) + '}';
    expect(parseFsmDocument(source)).toMatchObject({ valid: false });
    expect(new FsmDocument(source).source).toBe(source);
  });

  it('reports a bounded duplicate-key diagnostic when a pathological document repeats the same key', () => {
    const source = '{' + Array.from({ length: 300 }, () => '"a":1').join(',') + '}';
    const parsed = parseFsmDocument(source);
    expect(parsed.valid).toBe(false);
    expect(parsed.diagnostics.at(-1)?.message).toMatch(/too many duplicate/i);
    expect(new FsmDocument(source).source).toBe(source);
  });
});

describe('FSM document editing and history', () => {
  it('replaces only a targeted literal, preserves byte-exact unknown siblings, and ignores no-op replacements', () => {
    const source = '{\r\n\t"enabled" : true,\r\n\t"opaque": 1e+03, "//": "\\u0061", "rule":"${x.y()}"\r\n}';
    const document = new FsmDocument(source);
    document.replace(['enabled'], true);
    expect(document.source).toBe(source);
    expect(document.revision).toBe(0);
    document.replace(['enabled'], false);
    expect(document.source).toBe('{\r\n\t"enabled" : false,\r\n\t"opaque": 1e+03, "//": "\\u0061", "rule":"${x.y()}"\r\n}');
    expect(document.originalSource).toBe(source);
    document.undo();
    expect(document.source).toBe(source);
    expect(document.canRedo).toBe(true);
    document.redo();
    expect(document.value).toMatchObject({ enabled: false });
  });

  it('keeps invalid raw drafts in history but disables all structural edits until repaired', () => {
    const document = new FsmDocument('{"a":true}');
    document.setSource('{"a":');
    expect(document.valid).toBe(false);
    expect(() => document.insert([], 'b', 2)).toThrow();
    expect(document.source).toBe('{"a":');
    document.undo();
    expect(document.valid).toBe(true);
    document.replace(['a'], false);
    expect(document.canRedo).toBe(false);
    document.markBaseline();
    expect(document.originalSource).toBe('{"a":false}');
    document.reset('{"new":1}', '{"old":1}');
    expect(document.originalSource).toBe('{"old":1}');
    expect(document.canUndo).toBe(false);
  });

  it('adds, removes, moves and duplicates array entries without serializing untouched entries', () => {
    const document = new FsmDocument('{"tabs":[ { "id":"a","unknown":1e3 }, {"id":"b"} ], "other":"\\u0061"}');
    document.insert(['tabs'], 1, { id: 'new' });
    expect((document.value as any).tabs.map((tab: any) => tab.id)).toEqual(['a', 'new', 'b']);
    expect(document.source).toContain('{ "id":"a","unknown":1e3 }');
    document.move(['tabs', 0], 2);
    expect((document.value as any).tabs.map((tab: any) => tab.id)).toEqual(['new', 'b', 'a']);
    document.duplicate(['tabs', 2]);
    expect(document.source.match(/\{ "id":"a","unknown":1e3 \}/g)).toHaveLength(2);
    document.remove(['tabs', 1]);
    expect((document.value as any).tabs.map((tab: any) => tab.id)).toEqual(['new', 'a', 'a']);
    expect(document.source).toContain('"other":"\\u0061"');
  });

  it('renames and orders object entries, including prototype-looking keys, without pollution', () => {
    const document = new FsmDocument('{"tabs":{"a" : {"x":1e3}, "b":{"x":2}},"safe":true}');
    document.rename(['tabs', 'a'], '__proto__');
    expect(document.source).toContain('"__proto__" : {"x":1e3}');
    document.insert(['tabs'], 'constructor', { prototype: { polluted: true } }, 0);
    expect(Object.keys((document.value as any).tabs)).toEqual(['constructor', '__proto__', 'b']);
    document.duplicate(['tabs', '__proto__'], 'copy');
    document.move(['tabs', 'copy'], 0);
    expect(Object.keys((document.value as any).tabs)).toEqual(['copy', 'constructor', '__proto__', 'b']);
    expect(document.source).toContain('"copy" : {"x":1e3}');
    expect(({} as any).polluted).toBeUndefined();
    expect(() => document.rename(['tabs', 'copy'], 'b')).toThrow(/exist|duplicate/i);
  });

  it.each([
    ['{"x": [1,2,3]}', ['x', 0], { x: [2, 3] }],
    ['{"x": [1,2,3]}', ['x', 1], { x: [1, 3] }],
    ['{"x": [1,2,3]}', ['x', 2], { x: [1, 2] }],
    ['{"x": [1]}', ['x', 0], { x: [] }],
    ['{"x": {"a":1}}', ['x', 'a'], { x: {} }],
  ])('removes a member with correct comma ownership: %s %j', (source, path, expected) => {
    const document = new FsmDocument(source as string);
    document.remove(path as (string | number)[]);
    expect(document.valid).toBe(true);
    expect(document.value).toEqual(expected);
  });

  it('supports empty containers and generated duplicate keys', () => {
    const document = new FsmDocument('{"tabs":{},"fields":[]}');
    document.insert(['tabs'], 'a', { id: 'a' });
    document.duplicate(['tabs', 'a']);
    document.duplicate(['tabs', 'a']);
    document.insert(['fields'], 0, 'x');
    expect(document.value).toEqual({ tabs: { a: { id: 'a' }, a_copy: { id: 'a' }, a_copy2: { id: 'a' } }, fields: ['x'] });
  });

  it('rejects invalid paths, root deletion, non-JSON replacements and out-of-range positions without changing source', () => {
    const source = '{"a":[1]}';
    const document = new FsmDocument(source);
    for (const change of [
      () => document.replace(['missing'], 1), () => document.remove([]),
      () => document.replace(['a', 0], undefined), () => document.replace(['a', 0], NaN),
      () => document.insert(['a'], 10, 2), () => document.move(['a', 0], -1),
      () => document.replace([], []), () => document.insert([], 'a', 1),
      () => document.rename(['a', 0], 'bad'),
    ]) expect(change).toThrow();
    expect(document.source).toBe(source);
    expect(document.canUndo).toBe(false);
  });

  it('bounds undo history while keeping the exact original backup', () => {
    const document = new FsmDocument('{"a":0}');
    for (let index = 1; index <= 110; index++) document.replace(['a'], index);
    let undos = 0;
    while (document.canUndo) { document.undo(); undos++; }
    expect(undos).toBe(100);
    expect(document.originalSource).toBe('{"a":0}');
    expect(document.value).toEqual({ a: 10 });
  });

  it('prevents callers from mutating the derived model behind the source and accepts no lossy array values', () => {
    const document = new FsmDocument('{"enabled":true,"unknown":9007199254740993}');
    expect(() => { (document.value as any).enabled = false; }).toThrow();
    document.replace(['enabled'], false);
    expect(document.source).toBe('{"enabled":false,"unknown":9007199254740993}');
    const array = [1] as number[] & { toJSON?: () => unknown };
    array.toJSON = () => 'hidden replacement';
    expect(() => document.replace(['enabled'], array)).toThrow();
  });

  it('does not treat a rounded replacement as a no-op for an exact large numeric source', () => {
    const document = new FsmDocument('{"n":9007199254740993}');
    document.replace(['n'], 9007199254740992);
    expect(document.source).toBe('{"n":9007199254740992}');
    expect(document.canUndo).toBe(true);
  });
});

describe('FSM review diffs', () => {
  it('ignores whitespace and scalar notation while reporting typed value and property changes', () => {
    expect(semanticChanges('{"a":1e3}', '{ "a" : 1000 }')).toEqual([]);
    expect(semanticChanges('{"a":false,"gone":null}', '{"a":"false","new":3}')).toEqual([
      { path: ['a'], kind: 'changed', before: false, after: 'false' },
      { path: ['gone'], kind: 'removed', before: null },
      { path: ['new'], kind: 'added', after: 3 },
    ]);
  });

  it('reports object and array reordering explicitly and refuses ambiguous invalid sources', () => {
    expect(semanticChanges('{"a":1,"b":2}', '{"b":2,"a":1}')).toEqual([
      { path: [], kind: 'reordered', before: ['a', 'b'], after: ['b', 'a'] },
    ]);
    expect(semanticChanges('{"tabs":[{"id":"a"},{"id":"b"}]}', '{"tabs":[{"id":"b"},{"id":"a"}]}')).toEqual([
      { path: ['tabs'], kind: 'reordered', before: [{ id: 'a' }, { id: 'b' }], after: [{ id: 'b' }, { id: 'a' }] },
    ]);
    expect(() => semanticChanges('{"a":1,"a":2}', '{}')).toThrow();
  });

  it('reviews exact numeric changes and numeric-looking object key order without JavaScript rounding or key sorting', () => {
    expect(semanticChanges('{"n":9007199254740992}', '{"n":9007199254740993}')).toMatchObject([{ path: ['n'], kind: 'changed' }]);
    expect(semanticChanges('{"n":1e400}', '{"n":2e400}')).toMatchObject([{ path: ['n'], kind: 'changed' }]);
    expect(semanticChanges('{"n":1e400}', '{"n":10e399}')).toEqual([]);
    expect(semanticChanges('{"2":2,"1":1}', '{"1":1,"2":2}')).toEqual([
      { path: [], kind: 'reordered', before: ['2', '1'], after: ['1', '2'] },
    ]);
  });

  it('preserves CRLF and missing final newline while showing changed lines', () => {
    expect(textDiff('one\r\ntwo\r\nend', 'one\r\nnew\r\nend')).toEqual([
      { kind: 'equal', text: 'one\r\n' }, { kind: 'removed', text: 'two\r\n' },
      { kind: 'added', text: 'new\r\n' }, { kind: 'equal', text: 'end' },
    ]);
    expect(textDiff('', 'a')).toEqual([{ kind: 'added', text: 'a' }]);
  });

  it('keeps every byte when diff size exceeds the detailed comparison budget', () => {
    const before = 'old\n'.repeat(4000);
    const after = 'new\r\n'.repeat(4000);
    const changes = textDiff(before, after);
    expect(changes.filter((entry) => entry.kind !== 'added').map((entry) => entry.text).join('')).toBe(before);
    expect(changes.filter((entry) => entry.kind !== 'removed').map((entry) => entry.text).join('')).toBe(after);
  });
});
