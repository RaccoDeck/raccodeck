import { describe, expect, it } from 'vitest';
import { formatFsmSource, minifyFsmSource, isMinifiedFsmSource } from '../src/modules/nextservice-config-json/studio-source-formatter';

describe('FSM source formatter and minifier', () => {
  it('formats nested JSON while preserving exact numeric and string token lexemes and key order', () => {
    const source = '{ "2":1e+400,"1":9007199254740993,"\\u0061":"\\u0062", "rule":"${x[0] ? \\"bad\\":false}","list":[true,null,{},[]]}';
    const result = formatFsmSource(source);
    expect(result).toBe('{\n  "2": 1e+400,\n  "1": 9007199254740993,\n  "\\u0061": "\\u0062",\n  "rule": "${x[0] ? \\"bad\\":false}",\n  "list": [\n    true,\n    null,\n    {},\n    []\n  ]\n}');
    expect(formatFsmSource(result)).toBe(result);
  });

  it('retains CRLF convention and a final newline without modifying comment-prefixed keys', () => {
    expect(formatFsmSource('{"//":"comment","x":{"a":1}}\r\n')).toBe('{\r\n  "//": "comment",\r\n  "x": {\r\n    "a": 1\r\n  }\r\n}\r\n');
  });

  it('minifies multi-line JSON into a compact single-line string preserving tokens', () => {
    const multi = '{\n  "number": 9007199254740993,\n  "escaped": "\\u0061",\n  "list": [\n    true,\n    null\n  ]\n}';
    const minified = minifyFsmSource(multi);
    expect(minified).toBe('{"number":9007199254740993,"escaped":"\\u0061","list":[true,null]}');
    expect(minifyFsmSource(minified)).toBe(minified);
    expect(formatFsmSource(minified)).toBe(multi);
  });

  it('detects minified single-line documents correctly', () => {
    expect(isMinifiedFsmSource('{"a":1,"b":2}')).toBe(true);
    expect(isMinifiedFsmSource('{\n  "a": 1\n}')).toBe(false);
    expect(isMinifiedFsmSource('{\r\n  "a": 1\r\n}')).toBe(false);
    expect(isMinifiedFsmSource('')).toBe(false);
    expect(isMinifiedFsmSource('   ')).toBe(false);
  });

  it.each(['{"x":', '{"x":1,"x":2}', '[1]'])('does not format or minify an invalid or ambiguous document: %s', (source) => {
    expect(() => formatFsmSource(source)).toThrow();
    expect(() => minifyFsmSource(source)).toThrow();
  });
});
