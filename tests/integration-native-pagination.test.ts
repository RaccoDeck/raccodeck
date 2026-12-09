// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { readNativePagination } from '../src/modules/integration-log-reporting/native-pagination';

// Synthetic labels and values model the observed native call grammar only.
const option = (index: string, selected = 'false', label = "'Synthetic range'") =>
  `addSelectOption(parent.document,sel,${label},'${index}',${selected},parent);`;
const declaration = (machine: string, options: string) =>
  `var sel = parent.getFormElementViaFormName('${machine}_main_form', '${machine}range');
   disableSelect(sel,true,parent); deleteAllSelectOptions(sel); ${options} disableSelect(sel,false,parent);`;
const script = (source: string) => `<script>${source}</script>`;
const windowDeclaration = (options: string) => declaration('mcpwslog', options).replace(/\bparent\b/g, 'window');
const machineEnvelope = (prelude: string) => `${prelude}<machine name="mcpwslog"><tr id="mcpwslogrow0"><td>Synthetic row</td></tr></machine>`;

describe('inert native integration pagination declarations', () => {
  it('reads literal indexes and selected page separately for each sibling machine', () => {
    const html = script(declaration('mcpwslog', option('0') + option('1', 'true') + option('2'))
      + declaration('soaplog', option('0', 'true') + option('1')));
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0, 1, 2], selected: 1, status: 'recognized' });
    expect(readNativePagination(html, 'soaplog')).toEqual({ indexes: [0, 1], selected: 0, status: 'recognized' });
    expect(readNativePagination(html, 'restwslog')).toEqual({ indexes: [], status: 'absent' });
  });

  it('supports escaped quotes, backslashes, commas and semicolons in opaque labels', () => {
    const label = String.raw`'Quoted \' range; "value", \\ and \u2014'`;
    const html = script(declaration('mcpwslog', option('0', 'true', label) + option('1', 'false', '"Double \\" quote"')));
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0, 1], selected: 0, status: 'recognized' });
  });

  it('retains an explicit zero-selection declaration for the reader to qualify against empty rows', () => {
    expect(readNativePagination(script(declaration('soaplog', option('0'))), 'soaplog'))
      .toEqual({ indexes: [0], status: 'recognized' });
  });

  it('reads the exact native page_init envelope without installing or running it', () => {
    const html = script(`function page_init() { ${declaration('mcpwslog', option('0', 'true'))} }`);
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0], selected: 0, status: 'recognized' });
    expect((window as unknown as Record<string, unknown>).page_init).toBeUndefined();
  });

  it.each([
    (source: string) => script(source),
    (source: string) => script(`function page_init() { ${source} }`),
    (source: string) => machineEnvelope(source),
  ])('recognizes one coherent window realm in script or native machine envelopes', (wrap) => {
    const options = Array.from({ length: 9 }, (_, index) => option(String(index), index === 1 ? 'true' : 'false')).join('');
    const html = wrap(windowDeclaration(options));
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0, 1, 2, 3, 4, 5, 6, 7, 8], selected: 1, status: 'recognized' });
  });

  it('accepts fully closed unrelated if blocks before a bare window declaration', () => {
    const html = machineEnvelope(`if (nativeFlag) { if (otherFlag) { nativeMarker(); } }
      ${windowDeclaration(option('0') + option('1', 'true'))}
      if (nativeFlag) { nativeMarker(); }`);
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0, 1], selected: 1, status: 'recognized' });
  });

  it.each([
    (source: string) => source.replace('window.getFormElementViaFormName', 'parent.getFormElementViaFormName'),
    (source: string) => source.replace('disableSelect(sel,true,window)', 'disableSelect(sel,true,parent)'),
    (source: string) => source.replace('disableSelect(sel,false,window)', 'disableSelect(sel,false,parent)'),
    (source: string) => source.replace('addSelectOption(window.document', 'addSelectOption(parent.document'),
    (source: string) => source.replace("'0',true,window", "'0',true,parent"),
    (source: string) => source.replace('window.getFormElementViaFormName', 'globalThis.getFormElementViaFormName'),
    (source: string) => `if (false) { ${source} }`,
    (source: string) => `} ${source}`,
  ])('rejects mixed realms, unknown receivers, or wrapped bare declarations', (change) => {
    expect(readNativePagination(machineEnvelope(change(windowDeclaration(option('0', 'true')))), 'mcpwslog').status).toBe('invalid');
  });

  it('keeps native envelope identity and literal pagination scope independent', () => {
    const wrongBinding = machineEnvelope(windowDeclaration(option('0', 'true')).replace(/mcpwslog/g, 'soaplog'));
    expect(readNativePagination(wrongBinding, 'mcpwslog')).toEqual({ indexes: [], status: 'absent' });
    expect(readNativePagination(machineEnvelope(windowDeclaration(option('0', 'true'))), 'soaplog').status).toBe('invalid');
  });

  it('does not parse JavaScript-looking plain HTML or quoted bare declaration examples', () => {
    const source = windowDeclaration(option('0', 'true'));
    expect(readNativePagination(`<pre>${source}</pre>`, 'mcpwslog')).toEqual({ indexes: [], status: 'absent' });
    expect(readNativePagination(machineEnvelope(`var sample = ${JSON.stringify(source)};`), 'mcpwslog'))
      .toEqual({ indexes: [], status: 'absent' });
  });

  it('reads ordinary selects by exact name or id, including native default selection', () => {
    const html = '<select name="mcpwslogrange"><option value="0">First</option><option value="2" selected>Third</option></select>'
      + '<select id="soaplogrange"><option value="0">First</option></select>'
      + '<select name="restletlogrange"><option value="9">Other</option></select>';
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0, 2], selected: 2, status: 'recognized' });
    expect(readNativePagination(html, 'soaplog')).toEqual({ indexes: [0], selected: 0, status: 'recognized' });
  });

  it('distinguishes absent metadata from unknown scope and conflicting selector identity', () => {
    expect(readNativePagination('<table id="mcpwslog"></table>', 'mcpwslog')).toEqual({ indexes: [], status: 'absent' });
    const unknown = declaration('mcpwslog', option('0', 'true')).replace("'mcpwslog_main_form'", 'formName');
    expect(readNativePagination(script(unknown), 'mcpwslog')).toEqual({ indexes: [], status: 'invalid' });
    const mismatch = declaration('mcpwslog', option('0', 'true')).replace("'mcpwslog_main_form'", "'soaplog_main_form'");
    expect(readNativePagination(script(mismatch), 'mcpwslog')).toEqual({ indexes: [], status: 'invalid' });
    expect(readNativePagination(script(option('0', 'true')), 'mcpwslog')).toEqual({ indexes: [], status: 'invalid' });
  });

  it('rejects an ordinary select with conflicting sibling machine names and ids', () => {
    const html = '<select name="mcpwslogrange" id="soaplogrange"><option value="0">First</option></select>';
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [], status: 'invalid' });
    expect(readNativePagination(html, 'soaplog')).toEqual({ indexes: [], status: 'invalid' });
  });

  it.each([
    ["'1'", 'chosen', "'Label'"],
    ['nextIndex', 'false', "'Label'"],
    ["'1'", 'false', 'dynamicLabel'],
    ["'1' + suffix", 'false', "'Label'"],
  ])('does not silently accept a dynamic argument %s / %s / %s', (index, selected, label) => {
    const dynamic = `addSelectOption(parent.document,sel,${label},${index},${selected},parent);`;
    const result = readNativePagination(script(declaration('mcpwslog', option('0', 'true') + dynamic)), 'mcpwslog');
    expect(result.status).toBe('invalid');
    expect(result.indexes).toContain(0);
  });

  it.each(['-1', '1.5', '1e3', 'Infinity', 'NaN', '', ' 1 ', '01', '9007199254740992'])('rejects unsafe or noncanonical index %j', (index) => {
    const result = readNativePagination(script(declaration('mcpwslog', option('0', 'true') + option(index))), 'mcpwslog');
    expect(result).toEqual({ indexes: [0], selected: 0, status: 'invalid' });
  });

  it('accepts the largest safe literal index without coercing it', () => {
    expect(readNativePagination(script(declaration('mcpwslog', option('9007199254740991', 'true'))), 'mcpwslog'))
      .toEqual({ indexes: [9007199254740991], selected: 9007199254740991, status: 'recognized' });
  });

  it.each([
    option('0', 'true') + option('0'),
    option('0', 'true') + option('1', 'true'),
    option('0', 'true') + option('0', 'true'),
  ])('rejects duplicate options or duplicate/conflicting selection', (options) => {
    expect(readNativePagination(script(declaration('mcpwslog', options)), 'mcpwslog').status).toBe('invalid');
  });

  it('rejects conflicting script declarations and explicit selected attributes', () => {
    expect(readNativePagination(script(declaration('mcpwslog', option('0', 'true') + option('1')))
      + script(declaration('mcpwslog', option('0') + option('1', 'true'))), 'mcpwslog'))
      .toEqual({ indexes: [0, 1], status: 'invalid' });
    expect(readNativePagination('<select name="mcpwslogrange"><option value="0" selected>A</option>'
      + '<option value="1" selected>B</option></select>', 'mcpwslog').status).toBe('invalid');
  });

  it.each([
    (value: string) => value.replace('deleteAllSelectOptions(sel);', ''),
    (value: string) => value.replace('disableSelect(sel,false,parent);', ''),
    (value: string) => value.replace('var sel', 'let sel'),
    (value: string) => value.replace('deleteAllSelectOptions(sel);', 'deleteAllSelectOptions(sel); adjust(sel);'),
    (value: string) => `if (false) { ${value} }`,
    (value: string) => `if (false) { unrelated(); ${value} }`,
    (value: string) => `function unknown() { unrelated(); ${value} }`,
    (value: string) => `function page_init() { if (false) { unrelated(); ${value} } }`,
  ])('rejects incomplete, wrapped or modified native protocols', (change) => {
    expect(readNativePagination(script(change(declaration('mcpwslog', option('0', 'true')))), 'mcpwslog').status).toBe('invalid');
  });

  it('ignores declaration-like strings, comments and nonexecuting script types', () => {
    const quoted = JSON.stringify(declaration('mcpwslog', option('0', 'true')));
    const html = script(`const example = ${quoted}; /* ${declaration('mcpwslog', option('8', 'true'))} */`)
      + `<script type="text/plain">${declaration('mcpwslog', option('9', 'true'))}</script>`;
    expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [], status: 'absent' });
  });

  it('never executes scripts, mutates the live document, or requests external resources', () => {
    const fetcher = vi.spyOn(globalThis, 'fetch');
    const native = vi.fn();
    const previous = Object.getOwnPropertyDescriptor(globalThis, '__paginationProbe');
    Object.defineProperty(globalThis, '__paginationProbe', { configurable: true, value: native });
    const before = document.documentElement.outerHTML;
    try {
      const html = script(`__paginationProbe(); ${declaration('mcpwslog', option('0', 'true'))}`)
        + '<script src="https://never-request.example/script.js"></script>'
        + '<img src="https://never-request.example/pixel" onerror="__paginationProbe()">';
      expect(readNativePagination(html, 'mcpwslog')).toEqual({ indexes: [0], selected: 0, status: 'recognized' });
      expect(readNativePagination(machineEnvelope(`__paginationProbe(); ${windowDeclaration(option('0', 'true'))}`), 'mcpwslog'))
        .toEqual({ indexes: [0], selected: 0, status: 'recognized' });
      expect(native).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
      expect(document.documentElement.outerHTML).toBe(before);
    } finally {
      fetcher.mockRestore();
      if (previous) Object.defineProperty(globalThis, '__paginationProbe', previous);
      else Reflect.deleteProperty(globalThis, '__paginationProbe');
    }
  });
});
