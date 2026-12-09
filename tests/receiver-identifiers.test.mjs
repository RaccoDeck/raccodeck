import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import * as raw from '../tools/page-write-raw-plugin.mjs';
import { loadPageWriteReceivers } from './helpers/page-write-receiver-modes';

describe('canonical receiver identifier representation', () => {
  it('retains one verified result when matching compactions complete concurrently', async () => {
    const source = '(function(){var concurrentValue=41;return concurrentValue+1;}());';
    const before = raw.getCanonicalReceiverCacheDiagnostics();
    const [first, second] = await Promise.all([
      raw.compactCanonicalReceiver(source), raw.compactCanonicalReceiver(source),
    ]);
    const after = raw.getCanonicalReceiverCacheDiagnostics();
    expect(second).toBe(first);
    expect(after.entries).toBe(before.entries + 1);
    expect(after.bytes).toBe(before.bytes + Buffer.byteLength(source) + Buffer.byteLength(first));
    expect(after.misses).toBe(before.misses + 2);
  });

  it('does not retain failed or over-budget source and invalidates by exact source', async () => {
    const beforeFailure = raw.getCanonicalReceiverCacheDiagnostics();
    await expect(raw.compactCanonicalReceiver('(function(){')).rejects.toThrow();
    await expect(raw.compactCanonicalReceiver('(function(){')).rejects.toThrow();
    const afterFailure = raw.getCanonicalReceiverCacheDiagnostics();
    expect(afterFailure.entries).toBe(beforeFailure.entries);
    expect(afterFailure.bytes).toBe(beforeFailure.bytes);

    const oversized = '/*! @preserve ' + 'x'.repeat(afterFailure.maxBytes) + ' */\n(function(){return 1;}());';
    await raw.compactCanonicalReceiver(oversized);
    const afterOversized = raw.getCanonicalReceiverCacheDiagnostics();
    expect(afterOversized.entries).toBe(afterFailure.entries);
    expect(afterOversized.bytes).toBe(afterFailure.bytes);

    const source = '(function(){var longValue=41;return longValue+1;}());';
    const output = await raw.compactCanonicalReceiver(source);
    const changed = source.replace('41', '42');
    expect(await raw.compactCanonicalReceiver(changed)).not.toBe(output);
  });

  it('recomputes deterministically after LRU pressure instead of relying on a warm result', async () => {
    const source = '(function(){var stableValue=41;return stableValue+1;}());';
    const output = await raw.compactCanonicalReceiver(source);
    const limit = raw.getCanonicalReceiverCacheDiagnostics().maxEntries;
    for (let index = 0; index <= limit; index++) {
      await raw.compactCanonicalReceiver(`(function(){var pressureValue=${index};return pressureValue;}());`);
    }
    const beforeRecompute = raw.getCanonicalReceiverCacheDiagnostics();
    expect(await raw.compactCanonicalReceiver(source)).toBe(output);
    const afterRecompute = raw.getCanonicalReceiverCacheDiagnostics();
    expect(afterRecompute.misses).toBe(beforeRecompute.misses + 1);
    expect(afterRecompute.entries).toBeLessThanOrEqual(afterRecompute.maxEntries);
    expect(afterRecompute.bytes).toBeLessThanOrEqual(afterRecompute.maxBytes);
  });

  it('has a distinct canonical API preserving Promise completion and observable names', async () => {
    expect(typeof raw.compactCanonicalReceiver).toBe('function');
    const source = '(function NativeReceiver(){function NativeHelper(argumentValue){var internalValue=argumentValue+1;return internalValue;}var resultValue=NativeHelper(41);return Promise.resolve({name:NativeHelper.name,value:resultValue});}());';
    const output = await raw.compactCanonicalReceiver(source);
    expect(output).not.toContain('internalValue');
    expect(await runInNewContext(source, { Promise })).toEqual({ name: 'NativeHelper', value: 42 });
    expect(await runInNewContext(output, { Promise })).toEqual({ name: 'NativeHelper', value: 42 });
  });
  it('feeds actual canonical raw plugin output and the native helper mode', async () => {
    expect(typeof raw.compactCanonicalReceiver).toBe('function');
    const path = resolve('public/page-write-runner.js'), source = readFileSync(path, 'utf8');
    const expected = await raw.compactCanonicalReceiver(source);
    const plugin = raw.createPageWriteRawPlugin({ root: process.cwd() });
    const module = await plugin.load.call({ addWatchFile() {} }, path + '?raw');
    expect(JSON.parse(module.slice('export default '.length, -1))).toBe(expected);
    expect((await loadPageWriteReceivers()).compact).toBe(expected);
    expect(expected).not.toBe(await raw.compactPageWriteReceiver(source));
  });
  it.each(['public/page-write-runner.js', 'public/page-bridge.js'])('keeps actual %s deterministic with no imports or injected loader', async path => {
    const source = readFileSync(resolve(path), 'utf8');
    const output = await raw.compactCanonicalReceiver(source);
    expect(await raw.compactCanonicalReceiver(source)).toBe(output);
    const ast = ts.createSourceFile('receiver.js', output, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    expect(ast.parseDiagnostics).toEqual([]);
    const imports = [];
    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)
        || ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) imports.push(node.getText(ast));
      ts.forEachChild(node, visit);
    }
    visit(ast);
    expect(imports).toEqual([]);
    expect(readFileSync(resolve(path), 'utf8')).toBe(source);
  });
  it.each([
    ['empty false zero', '(function(){var emptyValue="",falseValue=false,zeroValue=0,nullValue=null;return[emptyValue,falseValue,zeroValue,nullValue];}());'],
    ['scope capture', '(function(){var longValue=1;function SameName(longValue){function InnerName(){return longValue;}return InnerName();}return[longValue,SameName(42),SameName.name];}());'],
    ['hoisted duplicate', '(function(){var longValue=1;var longValue;return longValue;}());'],
    ['named and inferred functions', '(function NativeReceiver(){var NativeAnonymous=function(){return 1;};var AssignedName;AssignedName=()=>2;return[NativeReceiver.name,NativeAnonymous.name,AssignedName.name];}());'],
    ['class and accessors', '(function(){class NativeClass{get value(){var internalValue=4;return internalValue;}set value(assignedValue){this.actualValue=assignedValue;}}var instanceValue=new NativeClass();instanceValue.value=7;return[NativeClass.name,instanceValue.value,instanceValue.actualValue];}());'],
    ['shorthand keys', '(function(){var fieldValue=3;return{fieldValue,"exact-id":fieldValue};}());'],
    ['binding keys', '(function(){var{fieldValue=3,raw:longValue=4}={raw:0};return[fieldValue,longValue];}());'],
    ['parameter default name', '(function(){function NativeHelper(callbackName=function(){}){return callbackName.name;}return NativeHelper();}());'],
    ['regex division', '(function(){var numeratorValue=8,denominatorValue=2,regexValue=/a\\/b/g;return[numeratorValue/denominatorValue,regexValue.source,regexValue.flags];}());'],
    ['template interpolation', '(function(){var longValue=3;return`raw /*notice*/\\n${longValue} ${`nested:${longValue+1}`}`;}());'],
    ['ASI return', '(function(){return\n{value:42};}());'],
    ['ASI postfix', '(function(){var longValue=1;longValue\n++longValue;return longValue;}());'],
    ['async boundary', '(function(){async\nfunction NativeHelper(){return 42;}return[typeof NativeHelper,NativeHelper.name];}());'],
    ['literal line separators', '(function(){var longValue="a\u2028b\u2029c";return longValue;}());'],
    ['escaped binding', '(function(){var \\u0076alueName=42;return valueName;}());'],
    ['private field', '(function(){class NativeClass{#field=42;read(){return this.#field;}}var instanceValue=new NativeClass();return[instanceValue.read(),NativeClass.name];}());'],
  ])('preserves %s semantics with identifier-only replacements', async (_name, source) => {
    const output = await raw.compactCanonicalReceiver(source);
    expect(await raw.compactCanonicalReceiver(source)).toBe(output);
    expect(runInNewContext(output, { async: 0 })).toEqual(runInNewContext(source, { async: 0 }));
  });
  it.each([
    '(function(){var localValue=42;return eval("localValue");}());',
    '(function(){var localValue=1;with({localValue:2}){return localValue;}}());',
    '(function(){function NativeHelper(argumentValue){return argumentValue;}return NativeHelper.toString();}());',
    '(function(){function NativeHelper(argumentValue){return argumentValue;}return Function.prototype.toString.call(NativeHelper);}());',
  ])('retains lexical representation for observable dynamic scope/source %s', async source => {
    const output = await raw.compactCanonicalReceiver(source);
    expect(output).toBe(await raw.compactPageWriteReceiver(source));
    expect(runInNewContext(output)).toBe(runInNewContext(await raw.compactPageWriteReceiver(source)));
  });
  it('preserves rejection and native exception name/message without extra name setters', async () => {
    const source = '/*! @preserve exact legal notice */\n(async function NativeReceiver(){await Promise.resolve();function NativeFailure(){throw new TypeError("native exception");}return NativeFailure();}());';
    const output = await raw.compactCanonicalReceiver(source);
    expect(output).toContain('/*! @preserve exact legal notice */');
    for (const expression of [source, output]) {
      const pending = runInNewContext(expression, { Promise, TypeError, Object: { defineProperty(){throw Error('No added observable name mutation allowed');} } });
      expect(typeof pending.then).toBe('function'); await expect(pending).rejects.toMatchObject({ name: 'TypeError', message: 'native exception' });
    }
  });
  it.each(['||=', '??=', '&&='])('preserves observable function names inferred by %s', async operator => {
    const source = '(function(){var AssignedNative=' + (operator === '&&=' ? 'true' : 'null')
      + ';AssignedNative ' + operator + ' function(){return 42;};return[AssignedNative.name,AssignedNative()];}());';
    const expected = runInNewContext(source);
    expect(expected).toEqual(['AssignedNative', 42]);
    expect(runInNewContext(await raw.compactCanonicalReceiver(source))).toEqual(expected);
  });
});
