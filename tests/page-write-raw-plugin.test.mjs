import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { compactCanonicalReceiver, compactPageReadReceiver, compactPageWriteReceiver, createPageReaderFunctionRawPlugins, createPageWriteRawPlugin } from '../tools/page-write-raw-plugin.mjs';
import { representPageWriteInjection } from './helpers/page-write-receiver-modes';

const root = process.cwd(), path = resolve(root, 'public/page-write-runner.js');
const original = readFileSync(path, 'utf8');
const compact = await compactPageWriteReceiver(original);
const canonicalReceiver = await compactCanonicalReceiver(original);
const hash = value => createHash('sha256').update(value).digest('hex');
const page = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const names = source => {
  const ast = ts.createSourceFile('receiver.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const identifiers = [];
  const walk = node => { if (ts.isIdentifier(node)) identifiers.push(node.text); ts.forEachChild(node, walk); };
  walk(ast); return identifiers;
};
const tokenSignature = source => {
  const ast = ts.createSourceFile('receiver.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const tokens = [];
  function visit(node) {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(ast);
    if (children.length) children.forEach(visit);
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.kind !== ts.SyntaxKind.SyntaxList) tokens.push([node.kind, node.getText(ast)]);
  }
  visit(ast); return tokens;
};

describe('build-only exact page-write raw representation', () => {
  it('is build-only, runs before raw loading, resolves only the canonical raw query', async () => {
    const plugin = createPageWriteRawPlugin({ root });
    expect(plugin.apply).toBe('build'); expect(plugin.enforce).toBe('pre');
    const canonical = path.replaceAll('\\', '/') + '?raw';
    expect(plugin.resolveId(path + '?raw')).toBe(canonical);
    expect(plugin.resolveId(path.replaceAll('/', '\\') + '?raw')).toBe(canonical);
    expect(plugin.resolveId('../../../public/page-write-runner.js?raw', resolve(root, 'src/core/page-bridge/page-write-main-world.ts'))).toBe(canonical);
    expect(plugin.resolveId('/@fs/' + canonical)).toBe(canonical);
    for (const id of [path, path + '?raw&extra=1', path + '?raw#x', path + '?raw2', path + '.copy?raw',
      resolve(root, 'src/public/page-write-runner.js') + '?raw', resolve(root, 'public/page-read-runner.js') + '?raw',
      resolve(root, 'src/core/page-bridge/fsm-exact-source.js') + '?raw', 'https://example.com/page-write-runner.js?raw']) {
      expect(plugin.resolveId(id)).toBeNull(); expect(await plugin.load.call({ addWatchFile: () => { throw Error('foreign watch'); } }, id)).toBeNull();
    }
    const watched = [];
    const module = await plugin.load.call({ addWatchFile: file => watched.push(file) }, canonical);
    expect(watched).toEqual([path]);
    expect(JSON.parse(module.slice('export default '.length, -1))).toBe(canonicalReceiver);
  });

  it('is deterministic, preserves every identifier and the public source, and reduces encoded bytes', async () => {
    expect(await compactPageWriteReceiver(original)).toBe(compact);
    expect(names(compact)).toEqual(names(original));
    // The expression's optional terminating semicolon is outside its runtime tokens.
    expect(tokenSignature(compact + ';')).toEqual(tokenSignature(original));
    expect(hash(readFileSync(path, 'utf8'))).toBe(hash(original));
    expect(Buffer.byteLength(JSON.stringify(original)) - Buffer.byteLength(JSON.stringify(compact))).toBeGreaterThan(0);
    expect(compact).toContain('assertDirectEnvelope'); expect(compact).toContain('expiresAt');
  });

  it('emits the same actual receiver bytes from LF and CRLF with real encoded reduction', async () => {
    const lf = original.replaceAll('\r\n', '\n');
    for (const source of [lf, lf.replaceAll('\n', '\r\n')]) {
      const code = await compactPageWriteReceiver(source);
      expect(code).toBe(compact);
      expect(names(code)).toEqual(names(source));
      expect(tokenSignature(code + ';')).toEqual(tokenSignature(source));
      expect(Buffer.byteLength(JSON.stringify(source)) - Buffer.byteLength(JSON.stringify(code))).toBeGreaterThan(0);
      expect(code).toContain('assertDirectEnvelope'); expect(code).toContain('expiresAt');
    }
    expect(hash(readFileSync(path, 'utf8'))).toBe(hash(original));
  });

  it.each(['LF', 'CRLF'])('removes more than 25000 encoded bytes from a large %s fixture without changing completion', async ending => {
    const notice = '/*! @license Deliberately authored receiver fixture notice */';
    const lf = [
      '(function FixtureReceiver(){', notice,
      'function FixtureHelper(){ return "Équipe"; }',
      ' '.repeat(30_000) + '/* ' + 'discardable formatting '.repeat(1_600) + '*/',
      'return Promise.resolve({ receiver: FixtureReceiver.name, helper: FixtureHelper.name, value: FixtureHelper() });',
      '}());',
    ].join('\n');
    const source = ending === 'CRLF' ? lf.replaceAll('\n', '\r\n') : lf;
    const code = await compactPageWriteReceiver(source);
    expect(code).toContain(notice);
    expect(names(code)).toEqual(names(source));
    expect(tokenSignature(code + ';')).toEqual(tokenSignature(source));
    expect(Buffer.byteLength(JSON.stringify(source)) - Buffer.byteLength(JSON.stringify(code))).toBeGreaterThan(25_000);
    const evaluate = receiver => runInNewContext('(function(){return ' + receiver + '\n}())', { Promise });
    const before = evaluate(source), after = evaluate(code);
    expect(typeof before.then).toBe('function'); expect(typeof after.then).toBe('function');
    expect(await before).toEqual({ receiver: 'FixtureReceiver', helper: 'FixtureHelper', value: 'Équipe' });
    expect(await after).toEqual(await before);
  });

  it.each(['', 'const x = 1;', '(function(){ return 1; }()); alert(1);', 'function runner() {}', '(()=>42)()', '(function(){ return 1; }()) + 1', '(function( { }())'])
    ('fails closed on unsupported or ambiguous source %j', async source => {
      await expect(compactPageWriteReceiver(source)).rejects.toThrow();
    });

  it('rejects script-only shebang trivia and absent/ambiguous receiver execution seams', async () => {
    await expect(compactPageWriteReceiver('#!/usr/bin/env node\n(function(){return 1;}());')).rejects.toThrow('trivia');
    expect(() => representPageWriteInjection('return 1;', { original, compact }, 'compact')).toThrow('exactly one');
    expect(() => representPageWriteInjection(original + original, { original, compact }, 'compact')).toThrow('exactly one');
  });

  it('preserves legal notices, completion Promise, names and literal line separators', async () => {
    const source = '/*! License fixture\n@preserve exact notice */\n(function NativeReceiver(){ function NativeHelper(){ return "Équipe\\u2028\\u2029🦝"; } return Promise.resolve({name:NativeHelper.name,value:NativeHelper()}); }());';
    const code = await compactPageWriteReceiver(source);
    expect(code).toContain('/*! License fixture\n@preserve exact notice */');
    const result = runInNewContext('(function(){ return ' + code + '; }())', { Promise });
    expect(typeof result.then).toBe('function');
    expect(await result).toEqual({ name: 'NativeHelper', value: 'Équipe\u2028\u2029🦝' });
  });

  it('escapes raw string separators safely in its ESM export', async () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'raccodeck-raw-separators-'));
    try {
      mkdirSync(join(fixtureRoot, 'public'));
      const source = '(function(){return "a\u2028b\u2029c";}());';
      const file = join(fixtureRoot, 'public/page-write-runner.js');
      writeFileSync(file, source);
      const plugin = createPageWriteRawPlugin({ root: fixtureRoot });
      const module = await plugin.load.call({ addWatchFile() {} }, file + '?raw');
      expect(module).not.toMatch(/[\u2028\u2029]/);
      expect(JSON.parse(module.slice('export default '.length, -1))).toBe(await compactCanonicalReceiver(source));
      expect(readFileSync(file, 'utf8')).toBe(source);
    } finally {
      if (!relative(tmpdir(), fixtureRoot).startsWith('raccodeck-raw-separators-')) throw Error('Unsafe fixture cleanup');
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  it.each([
    ['return newline', '(function(){ return\n{answer:1}; }());', undefined],
    ['operator next to a name or literal', '(function(){ var value = 2; return value === 2 && true || false; }());', true],
    ['return CR', '(function(){ return\r{answer:1}; }());', undefined],
    ['return LS', '(function(){ return\u2028{answer:1}; }());', undefined],
    ['return PS', '(function(){ return\u2029{answer:1}; }());', undefined],
    ['comment newline', '(function(){ return /* ordinary\ncomment */ {answer:1}; }());', undefined],
    ['postfix boundary', '(function(){ var value=1; value\n++value; return value; }());', 2],
    ['async boundary', '(function(){ async\nfunction NativeHelper(){return 42;} return [typeof NativeHelper,NativeHelper.name]; }());', ['function', 'NativeHelper']],
    ['regex literal', '(function(){ var regex = /[/*]@license\\/\\/[^ ]+/g; return [regex.source,regex.flags]; }());', ['[/*]@license\\/\\/[^ ]+', 'g']],
    ['template literal', '(function(){ var value=2; return `literal /* @license */\\n${value + 1} 🦝`; }());', 'literal /* @license */\n3 🦝'],
    ['adjacent operators', '(function(){ var value=1; return value+++ +value; }());', 3],
    ['JSDoc trivia', '(function(){ /** @param {string} ignoredTag */ function NativeHelper(value){return value;} return NativeHelper("exact"); }());', 'exact'],
    ['same-line legal blocks', '(function(){return /*! @preserve A */ /*! @license B */ 42;}());', 42],
  ])('preserves %s restrictive grammar and raw literal tokens', async (_name, source, expected) => {
    for (const compactExpression of [compactPageWriteReceiver, compactPageReadReceiver]) {
      const code = await compactExpression(source);
      expect(names(code)).toEqual(names(source));
      expect(tokenSignature(code + ';')).toEqual(tokenSignature(source));
      expect(runInNewContext('(function(){return ' + source + '\n}())', { async: 0 })).toEqual(expected);
      expect(runInNewContext('(function(){return ' + code + '\n}())', { async: 0 })).toEqual(expected);
    }
  });

  it.each([
    '(function(){throw\nnew Error("invalid");}());',
    '(function(){throw /* forbidden\nline */ new Error("invalid");}());',
    '(function(){var fn=async\n(value)=>value;return fn;}());',
  ])('rejects invalid restrictive productions instead of repairing %j', async source => {
    await expect(compactPageWriteReceiver(source)).rejects.toThrow();
    await expect(compactPageReadReceiver(source)).rejects.toThrow();
  });

  it('keeps async functions and template interpolation await behavior', async () => {
    const source = '(async function NativeReceiver(){ const value = await Promise.resolve(3); return `answer:${value}`; }());';
    const code = await compactPageWriteReceiver(source);
    const pending = runInNewContext('(function(){return ' + code + '\n}())', { Promise });
    expect(typeof pending.then).toBe('function'); expect(await pending).toBe('answer:3');
  });

  it('preserves a legal trailing notice before the optional expression terminator', async () => {
    const source = '(function(){return 42;}()) /*! @license trailing */;';
    const code = await compactPageWriteReceiver(source);
    expect(code).toContain('/*! @license trailing */');
    expect(runInNewContext('(function(){return ' + code + '\n}())')).toBe(42);
  });

  it('uses the plugin before Vite raw loading in a real in-memory build', async () => {
    const result = await build({ root, configFile: false, logLevel: 'silent', plugins: [createPageWriteRawPlugin({ root }), {
      name: 'receiver-contract-entry', resolveId: id => id.replaceAll('\\', '/').endsWith('/receiver-contract-entry') || id === 'receiver-contract-entry' ? '\0receiver-contract-entry' : null,
      load: id => id === '\0receiver-contract-entry' ? 'import receiver from ' + JSON.stringify(path.replaceAll('\\', '/') + '?raw') + '; globalThis.actualCompactReceiver = receiver;' : null,
    }], build: { write: false, minify: false, lib: { entry: 'receiver-contract-entry', formats: ['iife'], name: 'ReceiverContract' } } });
    const bundle = Array.isArray(result) ? result[0] : result;
    const context = {};
    runInNewContext(bundle.output.find(file => file.type === 'chunk').code, context);
    expect(context.actualCompactReceiver).toBe(canonicalReceiver);
    expect(readFileSync(path, 'utf8')).toBe(original);
  });

  it.each(['valid', 'expired', 'wrong-source', 'wrong-page', 'malformed', 'missing-operation'])
    ('preserves actual receiver completion and authorization for %s', async scenario => {
      const outputs = [];
      for (const receiver of [original, canonicalReceiver]) {
        const window = new Window({ url: page });
        window.fetch = () => { throw Error('Network prohibited in receiver fixture'); };
        const envelope = { source: 'netsuite-powertoys-background', correlationId: 'nsp_write_compact_fixture', expiresAt: Date.now() + 10_000,
          pageUrl: page, operation: { kind: 'capabilityProbe', includeModuleLoad: false } };
        if (scenario === 'expired') envelope.expiresAt = Date.now() - 1000;
        if (scenario === 'wrong-source') envelope.source = 'web-page';
        if (scenario === 'wrong-page') envelope.pageUrl += '?foreign=1';
        if (scenario === 'malformed') envelope.correlationId = '';
        if (scenario === 'missing-operation') envelope.operation = null;
        try {
          const value = window.eval('(function(){const __NSP_DIRECT_PAGE_WRITE__=' + JSON.stringify(envelope) + ';return ' + receiver + '\n}())');
          expect(typeof value.then).toBe('function');
          const result = await value;
          expect(result.ok).toBe(scenario === 'valid'); outputs.push(result);
          expect(window.document.querySelector('iframe')).toBeNull();
        } finally { await window.happyDOM.abort(); }
      }
      expect(outputs[1]).toEqual(outputs[0]);
    });
});

describe('embedded MAIN-world readers', () => {
  it('packages only the three exact raw imports as inert functions', async () => {
    const plugins = createPageReaderFunctionRawPlugins({ root });
    for (const name of ['fsm-exact-source', 'native-popup-evidence', 'stock-inventory-reader']) {
      const file = resolve(root, 'src/core/page-bridge', name + '.js');
      const matches = plugins.filter(plugin => plugin.resolveId(file + '?raw'));
      expect(matches).toHaveLength(1);
      const [plugin] = matches;
      expect(plugin.resolveId(file)).toBeNull();
      expect(plugin.resolveId(file + '?raw&url')).toBeNull();
      const module = await plugin.load.call({ addWatchFile() {} }, file + '?raw');
      const source = JSON.parse(module.slice('export default '.length, -1));
      const original = readFileSync(file, 'utf8');
      const before = runInNewContext(original);
      const after = runInNewContext(source);
      expect(typeof after).toBe('function');
      expect([after.name, after.length]).toEqual([before.name, before.length]);
      expect(source.length).toBeLessThan(original.length);
    }
  });
});
