import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { build } from 'vite';
import ts from 'typescript';
import { compactCanonicalReceiver, compactPageReadReceiver, compactPageWriteReceiver, createPageReadRawPlugin } from '../tools/page-write-raw-plugin.mjs';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { PAGE_READ_MAIN_WORLD_SOURCE, PAGE_READ_OPERATION_REQUEST, PAGE_READ_OPERATION_SOURCE } from '../src/core/messaging/page-read-operations';

const execution = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'compact-read-extension' }, userScripts: { execute: execution.execute } } }));
const root = process.cwd(), path = resolve(root, 'public/page-bridge.js');
const original = readFileSync(path, 'utf8');
const compact = await compactPageReadReceiver(original);
const canonicalReceiver = await compactCanonicalReceiver(original);
const exactReader = readFileSync(resolve(root, 'src/core/page-bridge/fsm-exact-source.js'), 'utf8');
const writeOriginal = readFileSync(resolve(root, 'public/page-write-runner.js'), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const page = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12';
const context = { accountId: 'TEST_SB1', roleId: '1042' };
const windows = [];
const signature = source => {
  const ast = ts.createSourceFile('receiver.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  expect(ast.parseDiagnostics).toEqual([]);
  const tokens = [];
  function walk(node) {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(ast);
    if (children.length) children.forEach(walk);
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.kind !== ts.SyntaxKind.SyntaxList) tokens.push([node.kind, node.getText(ast)]);
  }
  walk(ast); return tokens;
};
function nativePage() {
  const window = new Window({ url: page }); windows.push(window);
  window.fetch = vi.fn(() => { throw Error('External fetch prohibited in read compaction fixture'); });
  window.TextDecoder = TextDecoder; window.TextEncoder = TextEncoder;
  return window;
}
function representReadSource(source, mode) {
  const parts = source.split(original);
  if (parts.length !== 2) throw Error('Expected exactly one actual read expression at native execution seam.');
  return parts[0] + (mode === 'compact' ? canonicalReceiver : original) + parts[1];
}
function envelope(overrides = {}) {
  return { command: 'currentRecordSnapshot', correlationId: 'nsp_read_compact_fixture', expiresAt: Date.now() + 5000,
    pageUrl: page, payload: { fieldLimit: 5 }, source: PAGE_READ_MAIN_WORLD_SOURCE, ...overrides };
}
function installCurrentRecord(window, fail = false) {
  const get = vi.fn(() => {
    if (fail) throw Error('Synthetic native getter rejected');
    return { id: '12', type: 'salesorder', getFields: () => ['memo'], getSublists: () => [],
      getValue: () => 'literal </script><img onerror=alert(1)> <br>\r\n🦝', getText: () => 'literal R&D / [a+b]' };
  });
  window.require = vi.fn((_names, complete) => complete({ get }));
  return get;
}
function installFsm(window, source, scenario = 'valid') {
  const runtime = { accountId: context.accountId, getCurrentUser: () => ({ role: context.roleId }) };
  const load = vi.fn(() => ({ id: '12', type: 'customrecord_nx_configuration', getValue: () => 'lossy native getter must not supply source' }));
  const modules = { 'N/runtime': runtime, 'N/record': { load }, 'N/url': { resolveRecord: () => '/app/common/custom/custrecordentry.nl?rectype=842&id=12' } };
  window.require = vi.fn((names, complete) => {
    complete(...names.map(name => modules[name]));
    if (scenario === 'changed-role' && names.includes('N/record')) runtime.getCurrentUser = () => ({ role: '3' });
  });
  const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const xml = '<nsResponse><record id="12" recordType="customrecord_nx_configuration"><name>Config</name><externalid></externalid><isinactive>F</isinactive><custrecord_nx_json>' + escape(source) + '</custrecord_nx_json></record></nsResponse>';
  window.fetch = vi.fn(async url => {
    expect(url).toBe('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=12&rectype=842&xml=T');
    return new Response(xml, { headers: { 'content-type': 'text/xml' }, status: scenario === 'denied' ? 403 : 200 });
  });
  return { load, runtime };
}
afterEach(async () => { execution.execute.mockReset(); await Promise.all(windows.splice(0).map(window => window.happyDOM.abort())); });

describe('canonical build-only page-read raw expression', () => {
  it('resolves only the actual read ?raw asset and leaves other raw loaders untouched', async () => {
    const plugin = createPageReadRawPlugin({ root });
    expect(plugin.apply).toBe('build'); expect(plugin.enforce).toBe('pre');
    const canonical = path.replaceAll('\\', '/') + '?raw';
    expect(plugin.resolveId(path + '?raw')).toBe(canonical);
    expect(plugin.resolveId(path.replaceAll('/', '\\') + '?raw')).toBe(canonical);
    expect(plugin.resolveId('../../../public/page-bridge.js?raw', resolve(root, 'src/core/page-bridge/page-read-main-world.ts'))).toBe(canonical);
    expect(plugin.resolveId('/@fs/' + canonical)).toBe(canonical);
    for (const id of [path, path + '?raw&extra=1', path + '?raw#x', path + '?raw2', path + '.copy?raw',
      resolve(root, 'public/page-write-runner.js') + '?raw', resolve(root, 'src/core/page-bridge/fsm-exact-source.js') + '?raw',
      resolve(root, 'src/public/page-bridge.js') + '?raw', 'https://example.com/page-bridge.js?raw', '\0' + canonical]) {
      expect(plugin.resolveId(id)).toBeNull();
      expect(await plugin.load.call({ addWatchFile: () => { throw Error('Foreign asset watched'); } }, id)).toBeNull();
    }
    const watched = [];
    const module = await plugin.load.call({ addWatchFile: file => watched.push(file) }, canonical);
    expect(watched).toEqual([path]);
    expect(JSON.parse(module.slice('export default '.length, -1))).toBe(canonicalReceiver);
  });
  it('reparses exact leaves deterministically, keeps original assets and saves encoded bytes', async () => {
    expect(await compactPageReadReceiver(original)).toBe(compact);
    expect(signature(compact + ';')).toEqual(signature(original));
    expect(Buffer.byteLength(JSON.stringify(original)) - Buffer.byteLength(JSON.stringify(compact))).toBeGreaterThan(20_000);
    expect(hash(readFileSync(path, 'utf8'))).toBe(hash(original));
    expect(readFileSync(resolve(root, 'public/page-write-runner.js'), 'utf8')).toBe(writeOriginal);
    expect(readFileSync(resolve(root, 'src/core/page-bridge/fsm-exact-source.js'), 'utf8')).toBe(exactReader);
  });
  it.each(['', 'const x = 1;', '(function(){return 1;}()); alert(1);', '(()=>1)()', '(function(){return 1;}()) + 1', '#!/bin/node\n(function(){return 1;}());'])
    ('fails closed on unsupported read representation %j', async source => { await expect(compactPageReadReceiver(source)).rejects.toThrow(); });
  it('retains the protected async Promise completion and rejection', async () => {
    const source = '(async function NativeRead(){ await Promise.resolve(); throw new Error("native rejection"); }());';
    const code = await compactPageReadReceiver(source);
    expect(signature(code + ';')).toEqual(signature(source));
    for (const expression of [source, code]) {
      const pending = runInNewContext('(function(){return ' + expression + '\n}())', { Promise, Error });
      expect(typeof pending.then).toBe('function'); await expect(pending).rejects.toThrow('native rejection');
    }
  });
  it('keeps the actual return factory seam exact and refuses fabricated or duplicate seams', () => {
    const source = buildPageReadMainWorldSource(envelope());
    expect(source).toContain('return ' + original);
    expect(() => representReadSource('return 42;', 'compact')).toThrow('exactly one');
    expect(() => representReadSource(source + original, 'compact')).toThrow('exactly one');
  });
  it('loads the compact read into the actual production factory in an in-memory Vite build', async () => {
    const factoryPath = resolve(root, 'src/core/page-bridge/page-read-main-world.ts').replaceAll('\\', '/');
    const built = await build({ root, configFile: false, logLevel: 'silent', plugins: [createPageReadRawPlugin({ root }), {
      name: 'read-factory-contract-entry',
      resolveId: id => id === 'read-factory-contract-entry' || id.replaceAll('\\', '/').endsWith('/read-factory-contract-entry') ? '\0read-factory-contract-entry' : null,
      load: id => id === '\0read-factory-contract-entry' ? 'import {buildPageReadMainWorldSource} from ' + JSON.stringify(factoryPath)
        + '; globalThis.actualReadSourceFactory = buildPageReadMainWorldSource;' : null,
    }], build: { write: false, minify: false, lib: { entry: 'read-factory-contract-entry', formats: ['iife'], name: 'ReadFactoryContract' } } });
    const bundle = Array.isArray(built) ? built[0] : built;
    const vm = {};
    runInNewContext(bundle.output.find(file => file.type === 'chunk').code, vm);
    const source = vm.actualReadSourceFactory(envelope());
    expect(source).toContain('return ' + canonicalReceiver); expect(source).not.toContain(original);
    const window = nativePage(); installCurrentRecord(window);
    const pending = window.eval(source); expect(typeof pending.then).toBe('function');
    expect(await pending).toMatchObject({ correlationId: 'nsp_read_compact_fixture', result: { ok: true, data: { id: '12', type: 'salesorder' } } });
    expect(window.fetch).not.toHaveBeenCalled(); expect(readFileSync(path, 'utf8')).toBe(original);
  });
  it.each(['valid', 'native-error', 'expired', 'malformed', 'wrong-page', 'wrong-source'])('preserves actual read factory result for %s', async scenario => {
    const values = [];
    for (const mode of ['original', 'compact']) {
      const window = nativePage(); installCurrentRecord(window, scenario === 'native-error');
      const request = envelope();
      if (scenario === 'expired') request.expiresAt = Date.now() - 1000;
      if (scenario === 'malformed') request.payload = { fieldLimit: 5, arbitrary: true };
      if (scenario === 'wrong-page') request.pageUrl += '&id=99';
      if (scenario === 'wrong-source') request.source = 'page-controlled-source';
      const pending = window.eval(representReadSource(buildPageReadMainWorldSource(request), mode));
      expect(typeof pending.then).toBe('function');
      if (!['valid', 'native-error'].includes(scenario)) { await expect(pending).rejects.toThrow('Invalid direct page read envelope'); expect(window.require).not.toHaveBeenCalled(); continue; }
      const result = await pending; expect(result.result.ok).toBe(scenario === 'valid'); values.push(result);
      if (scenario === 'valid') expect(result.result.data.fields[0].value).toBe('literal </script><img onerror=alert(1)> <br>\r\n🦝');
      else expect(result.result.error).toBe('Synthetic native getter rejected');
      expect(window.fetch).not.toHaveBeenCalled(); expect(window.document.querySelector('img, iframe')).toBeNull();
    }
    if (values.length) expect(values[1]).toEqual(values[0]);
  });
  it.each(['valid', 'native-error', 'foreign-frame', 'foreign-document', 'duplicate', 'spoofed-sender'])('uses actual broker and serialized receiver for %s', async scenario => {
    const values = [];
    for (const mode of ['original', 'compact']) {
      const window = nativePage(); installCurrentRecord(window, scenario === 'native-error');
      execution.execute.mockReset().mockImplementation(async injection => {
        expect(injection.target).toEqual({ documentIds: ['native-read-doc'], tabId: 7 }); expect(injection.world).toBe('MAIN');
        const result = await window.eval(representReadSource(injection.js[0].code, mode));
        const entry = { frameId: scenario === 'foreign-frame' ? 4 : 0, documentId: scenario === 'foreign-document' ? 'foreign-doc' : 'native-read-doc', result };
        return scenario === 'duplicate' ? [entry, entry] : [entry];
      });
      const response = await runPageReadOperationInBackground({ command: 'currentRecordSnapshot', correlationId: 'nsp_read_compact_fixture', pageUrl: page,
        payload: { fieldLimit: 5 }, source: PAGE_READ_OPERATION_SOURCE, timeoutMs: 5000, type: PAGE_READ_OPERATION_REQUEST },
      { id: scenario === 'spoofed-sender' ? 'foreign-extension' : 'compact-read-extension', tab: { id: 7, url: page }, frameId: 0, documentId: 'native-read-doc', url: page });
      expect(response.result.ok).toBe(scenario === 'valid'); values.push(response);
      if (scenario === 'spoofed-sender') expect(execution.execute).not.toHaveBeenCalled();
      else expect(execution.execute).toHaveBeenCalledOnce();
      expect(window.fetch).not.toHaveBeenCalled();
    }
    expect(values[1]).toEqual(values[0]);
  });
  it.each(['valid', 'stale-role', 'changed-role', 'denied'])('preserves actual FSM XML reader and role guard for %s', async scenario => {
    const values = [];
    const exact = '{\r\n "large":9007199254740993,"literal":"<br></script> & 🦝", "spacing":"  "\r\n}\t';
    for (const mode of ['original', 'compact']) {
      const window = nativePage(); const native = installFsm(window, exact, scenario);
      const request = envelope({ command: 'readFsmConfiguration', payload: { id: '12', context: scenario === 'stale-role' ? { ...context, roleId: '3' } : context } });
      const source = buildPageReadMainWorldSource(request);
      expect(source).toContain('const __NSP_FSM_EXACT_SOURCE__ = ' + exactReader);
      const result = await window.eval(representReadSource(source, mode)); values.push(result);
      expect(result.result.ok).toBe(true);
      if (scenario === 'valid') { expect(result.result.data.status).toBe('complete'); expect(result.result.data.snapshot.source).toBe(exact); expect(window.fetch).toHaveBeenCalledOnce(); }
      if (scenario === 'denied') expect(result.result.data.status).toBe('denied');
      if (scenario === 'stale-role' || scenario === 'changed-role') { expect(result.result.data.status).toBe('unavailable'); expect(native.load).not.toHaveBeenCalled(); expect(window.fetch).not.toHaveBeenCalled(); }
      expect(window.document.querySelector('img, iframe')).toBeNull();
    }
    expect(values[1]).toEqual(values[0]);
  });
  it('preserves native field and sublist collections through the actual broker and return factory', async () => {
    const values = [], literal = 'literal </script><img onerror=alert(1)> & R&D\r\n🦝';
    for (const mode of ['original', 'compact']) {
      const window = nativePage();
      const native = {
        id: '12', type: 'salesorder', getFields: () => ['memo', 'zero', 'false', 'empty'],
        getValue: ({ fieldId }) => ({ memo: literal, zero: 0, false: false, empty: '' })[fieldId],
        getText: ({ fieldId }) => 'text:' + fieldId,
        getSublists: () => ['item'], getLineCount: ({ sublistId }) => { expect(sublistId).toBe('item'); return 3; },
        getSublistFields: ({ sublistId }) => { expect(sublistId).toBe('item'); return ['quantity', 'memo', 'foreign']; },
        getSublistValue: ({ sublistId, fieldId, line }) => {
          expect(sublistId).toBe('item');
          return fieldId === 'quantity' ? [0, false][line] : [literal, ''][line];
        },
        getSublistText: ({ sublistId, fieldId, line }) => { expect(sublistId).toBe('item'); return fieldId + ':' + line; },
      };
      window.require = vi.fn((names, complete) => { expect(names).toEqual(['N/currentRecord']); complete({ get: () => native }); });
      execution.execute.mockReset().mockImplementation(async injection => {
        expect(injection.target).toEqual({ documentIds: ['native-read-doc'], tabId: 7 });
        const pending = window.eval(representReadSource(injection.js[0].code, mode));
        expect(typeof pending.then).toBe('function');
        return [{ frameId: 0, documentId: 'native-read-doc', result: await pending }];
      });
      const response = await runPageReadOperationInBackground({ command: 'currentRecordSnapshot', correlationId: 'nsp_read_compact_fixture', pageUrl: page,
        payload: { fieldLimit: 5, sublistFieldLimit: 2, sublistLineLimit: 2 }, source: PAGE_READ_OPERATION_SOURCE, timeoutMs: 5000, type: PAGE_READ_OPERATION_REQUEST },
      { id: 'compact-read-extension', tab: { id: 7, url: page }, frameId: 0, documentId: 'native-read-doc', url: page });
      expect(response.result.ok).toBe(true);
      expect(response.result.data.fields).toEqual([
        { id: 'memo', value: literal, text: 'text:memo' }, { id: 'zero', value: '0', text: 'text:zero' },
        { id: 'false', value: 'false', text: 'text:false' }, { id: 'empty', value: '', text: 'text:empty' },
      ]);
      expect(response.result.data.sublists).toEqual([{ id: 'item', lineCount: 3, lineLimit: 2, fieldLimit: 2,
        fields: ['quantity', 'memo'], rows: [
          { line: 0, values: { quantity: { value: '0', text: 'quantity:0' }, memo: { value: literal, text: 'memo:0' } } },
          { line: 1, values: { quantity: { value: 'false', text: 'quantity:1' }, memo: { value: '', text: 'memo:1' } } },
        ], truncated: true, warnings: [] }]);
      expect(execution.execute).toHaveBeenCalledOnce(); expect(window.require).toHaveBeenCalledOnce();
      expect(window.fetch).not.toHaveBeenCalled(); expect(window.document.querySelector('img, iframe')).toBeNull();
      values.push(response);
    }
    expect(values[1]).toEqual(values[0]);
  });
});

describe.each([['write', compactPageWriteReceiver], ['read', compactPageReadReceiver]])('%s lexical representation adversarial executions', (_name, compactExpression) => {
  it.each([
    ['division and unary', '(function(){var n=12;return [n / 3 / 2, n / -2, n - -2, n + +2, ~n, !n];}());', [2, -6, 14, 14, -13, false]],
    ['optional chain and private identifier', '(function(){class NativeClass{#value=4;get(){return this.#value;}}return [new NativeClass().get(), null?.value ?? 9];}());', [4, 9]],
    ['numeric literal adjacency', '(function(){return [1 .toString(), 1e+3, 0xAB, .5, 3n === BigInt(3)];}());', ['1', 1000, 171, .5, true]],
    ['nested template bytes', '(function(){var n=2;return `raw \\n /* not trivia */ ${`nested ${n}`} \\${literal}`;}());', 'raw \n /* not trivia */ nested 2 ${literal}'],
    ['regex escaped braces and division', '(function(){var r=/[{}/*]+\\/x/gi;return [r.source,r.flags,8 / 2];}());', ['[{}/*]+\\/x', 'gi', 4]],
    ['legal line comment after return', '(function(){return //! @license exact notice\n42;}());', undefined],
  ])('preserves %s tokens and behavior', async (_label, source, expected) => {
    const code = await compactExpression(source);
    expect(signature(code + ';')).toEqual(signature(source));
    expect(runInNewContext(source, { BigInt })).toEqual(expected);
    expect(runInNewContext(code, { BigInt })).toEqual(expected);
  });
});
