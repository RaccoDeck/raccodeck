import { describe, expect, it, vi } from 'vitest';
import { evaluateLogic, parseLogic, printLogic, type LogicNode } from '../src/modules/nextservice-config-json/studio-expressions';

const evaluate = (source: string, context: unknown = {}) => {
  const parsed = parseLogic(source);
  expect(parsed.supported).toBe(true);
  return evaluateLogic(parsed.node!, context);
};

describe('FSM condition language', () => {
  it('parses a wrapped conditional into editable comparisons and branches', () => {
    expect(parseLogic('${ event.subsidiary == 6 && !event.done ? "repair" : "commenced" }')).toEqual({
      supported: true, wrapped: true,
      node: { kind: 'branch', test: { kind: 'group', operator: '&&', children: [
        { kind: 'compare', operator: '==', left: { kind: 'reference', path: 'event.subsidiary' }, right: { kind: 'literal', value: 6 } },
        { kind: 'not', child: { kind: 'reference', path: 'event.done' } },
      ] }, yes: { kind: 'literal', value: 'repair' }, no: { kind: 'literal', value: 'commenced' } },
    });
  });

  it('preserves nested grouping and ternary behavior through printing and reparsing', () => {
    const source = '!(event.a || event.b) && event.c ? "a" : event.d ? -2 : null';
    const parsed = parseLogic(source);
    expect(parsed.supported).toBe(true);
    expect(parsed.wrapped).toBe(false);
    expect(parseLogic(printLogic(parsed.node!, true))).toEqual({ ...parsed, wrapped: true });
    expect(evaluate(source, { event: { a: false, b: false, c: true } })).toEqual({ resolved: true, value: 'a' });
    expect(evaluate(source, { event: { a: true, d: true } })).toEqual({ resolved: true, value: -2 });
  });

  it.each([
    ['"6" == 6', true], ['"6" === 6', false], ['false == 0', true],
    ['null == 0', false], ['null != false', true], ['1 !== "1"', true],
    ['"12" < "2"', true], ['"12" < 2', false], ['null >= 0', true],
    ['3 <= 3', true], ['4 > 3', true], ['"x" >= 0', false],
  ])('honors primitive comparison semantics for %s', (source, expected) => {
    expect(evaluate(source)).toEqual({ resolved: true, value: expected });
  });

  it('reports absent and inherited context values as unresolved instead of false', () => {
    expect(evaluate('event.missing == false', { event: {} })).toMatchObject({ resolved: false, reason: expect.any(String) });
    expect(evaluate('event.inherited', { event: Object.create({ inherited: true }) })).toMatchObject({ resolved: false });
    expect(evaluate('event.value', { event: { value: undefined } })).toMatchObject({ resolved: false });
  });

  it('short circuits only when a supplied value determines the result', () => {
    expect(evaluate('false && missing')).toEqual({ resolved: true, value: false });
    expect(evaluate('true || missing')).toEqual({ resolved: true, value: true });
    expect(evaluate('true ? "ready" : missing')).toEqual({ resolved: true, value: 'ready' });
    expect(evaluate('missing && false')).toMatchObject({ resolved: false });
    expect(evaluate('missing ? "same" : "same"')).toMatchObject({ resolved: false });
  });

  it.each([
    'event.fn()', 'event.x = true', 'event.x++', 'new Date()', 'this.value',
    'event["value"]', 'event?.value', 'event.constructor', 'event.__proto__.x',
    'event.prototype.x', 'constructor', 'event[window.x]', 'true; false',
    '(() => true)()', 'formulatext:CASE WHEN {x} = 1 THEN 1 END',
    '/hello/i', '1n', '1e999', 'event.a + event.b', 'true ?? false',
    '${event.a} ${event.b}', '${event.a', 'true /* comment */', '',
  ])('keeps unsupported or dangerous input inert: %s', (source) => {
    expect(parseLogic(source)).toMatchObject({ supported: false, error: expect.any(String) });
  });

  it('does not invoke getters or primitive coercion on sample context', () => {
    const getter = vi.fn(() => true);
    const coercion = vi.fn(() => 1);
    expect(evaluate('event.value', { event: Object.defineProperty({}, 'value', { get: getter }) })).toMatchObject({ resolved: false });
    expect(evaluate('event.value == 1', { event: { value: { valueOf: coercion } } })).toMatchObject({ resolved: false });
    expect(getter).not.toHaveBeenCalled();
    expect(coercion).not.toHaveBeenCalled();
  });

  it('bounds expression size and depth for imported and edited nodes', () => {
    expect(parseLogic('!'.repeat(1000) + 'true').supported).toBe(false);
    expect(parseLogic(Array.from({ length: 1000 }, () => 'true').join(' && ')).supported).toBe(false);
    expect(parseLogic('"' + 'x'.repeat(100_000) + '"').supported).toBe(false);
    const cyclic: LogicNode = { kind: 'not', child: { kind: 'literal', value: true } };
    cyclic.child = cyclic;
    expect(evaluateLogic(cyclic, {})).toMatchObject({ resolved: false });
    expect(() => printLogic(cyclic)).toThrow();
  });

  it('rejects unsafe identifiers and invalid operators from edited node models', () => {
    expect(evaluateLogic({ kind: 'reference', path: 'event.__proto__' }, {})).toMatchObject({ resolved: false });
    expect(() => printLogic({ kind: 'reference', path: 'x); alert(1); (' })).toThrow();
    expect(evaluateLogic({ kind: 'group', operator: '&&', children: [] }, {})).toMatchObject({ resolved: false });
  });
});
