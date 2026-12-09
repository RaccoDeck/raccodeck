import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build, type InlineConfig } from 'vite';
import ts from 'typescript';
import wxtConfig from '../wxt.config';
import { createEsmContentRuntimeConfig } from '../modules/esm-content-runtime';

type BuildHook = (entries: readonly unknown[], config: InlineConfig) => void;
async function actualHook(command: 'build' | 'serve'): Promise<BuildHook> {
  let hook: BuildHook | undefined;
  const ready = wxtConfig.hooks?.ready;
  if (typeof ready !== 'function') throw new Error('Missing build hook');
  await ready({ config: { command, entrypointsDir: resolve('entrypoints') }, hooks: {
    hook: (name: string, value: BuildHook) => { expect(name).toBe('vite:build:extendConfig'); hook = value; },
  } } as never);
  if (!hook) throw new Error('Build hook not registered');
  return hook;
}
const html = [{ name: 'options', inputPath: resolve('entrypoints/options/index.html') }];
function outputOf(config: InlineConfig) {
  const output = config.build?.rollupOptions?.output;
  if (!output || Array.isArray(output)) throw new Error('Expected one HTML output');
  return output;
}
function select(config: InlineConfig, id: string): string | undefined {
  const selector = outputOf(config).manualChunks;
  if (typeof selector !== 'function') throw new Error('Missing static catalogue selector');
  return selector(id, {} as never) ?? undefined;
}

describe('static locale artifact boundaries preserve synchronous dictionaries', () => {
  it.each(['production', 'internal-staging'])('partitions exact EN/FR sources in the real %s HTML hook', async mode => {
    const prior = (id: string) => id === '/other/vendor.ts' ? 'other-vendor' : undefined;
    const config: InlineConfig = { mode, build: { modulePreload: false, rollupOptions: {
      output: { format: 'es', chunkFileNames: 'chunks/[name]-[hash].js', manualChunks: prior },
    } } };
    (await actualHook('build'))(html, config);
    for (const locale of ['en', 'fr']) {
      const path = resolve('public/_locales', locale, 'messages.json');
      expect(select(config, path)).toBe('locale-' + locale);
      expect(select(config, path.replaceAll('/', '\\'))).toBe('locale-' + locale);
      expect(select(config, path + '?raw')).toBeUndefined();
    }
    expect(select(config, '/other/vendor.ts')).toBe('other-vendor');
    expect(select(config, '/other/messages.json')).toBeUndefined();
    expect(outputOf(config).onlyExplicitManualChunks).toBeUndefined();
    expect(outputOf(config).chunkFileNames).toBe('chunks/[name]-[hash].js');
    expect(config.build?.modulePreload).toBe(false);
    expect(config.json).toEqual({ namedExports: false, stringify: 'auto' });
  });

  it('preserves library/background/IIFE and serve output contracts', async () => {
    const hook = await actualHook('build');
    for (const format of ['iife', 'umd'] as const) {
      const selector = () => 'original';
      const config: InlineConfig = { build: { lib: { entry: 'background.ts', formats: [format] },
        rollupOptions: { output: { format, inlineDynamicImports: true, manualChunks: selector } } } };
      hook([{ name: 'background', inputPath: resolve('entrypoints/background.ts') }], config);
      expect(outputOf(config).manualChunks).toBe(selector);
      expect(outputOf(config).inlineDynamicImports).toBe(true);
      expect(outputOf(config).format).toBe(format);
    }
    const serve: InlineConfig = { build: { rollupOptions: { output: { format: 'es' } } }, json: { namedExports: true } };
    const before = JSON.stringify(serve);
    (await actualHook('serve'))(html, serve);
    expect(JSON.stringify(serve)).toBe(before);
  });

  it('builds real catalogues into separate static chunks with exact JSON contents and no dynamic imports', async () => {
    const entry = '\0anonymous-static-catalogues';
    const config: InlineConfig = { configFile: false, envFile: false, mode: 'production', logLevel: 'silent',
      plugins: [{ name: 'anonymous-catalogue-entry', resolveId: id => id === entry ? entry : undefined,
        load: id => id === entry ? `import en from ${JSON.stringify(resolve('public/_locales/en/messages.json').replaceAll('\\', '/'))};import fr from ${JSON.stringify(resolve('public/_locales/fr/messages.json').replaceAll('\\', '/'))};globalThis.__anonymousCatalogues={en,fr};` : undefined }],
      build: { write: false, emptyOutDir: false, minify: false, modulePreload: false,
        rollupOptions: { input: entry, output: { format: 'es', chunkFileNames: 'chunks/[name]-[hash].js' } } } };
    (await actualHook('build'))(html, config);
    const result = await build(config);
    if (Array.isArray(result) || !('output' in result)) throw new Error('Expected in-memory Rollup output');
    const chunks = result.output.filter(o => o.type === 'chunk');
    const catalogues = chunks.filter(c => /^chunks\/locale-(en|fr)-/.test(c.fileName));
    expect(catalogues).toHaveLength(2);
    const main = chunks.find(c => c.isEntry)!;
    expect(main.imports.sort()).toEqual(catalogues.map(c => c.fileName).sort());
    expect(chunks.every(c => c.dynamicImports.length === 0)).toBe(true);
    for (const locale of ['en', 'fr']) {
      const chunk = catalogues.find(c => c.fileName.startsWith('chunks/locale-' + locale + '-'))!;
      const input = resolve('public/_locales', locale, 'messages.json').replaceAll('\\', '/');
      expect(chunk.moduleIds).toEqual([input]);
      expect(Buffer.byteLength(chunk.code)).toBeLessThan(1_048_576);
      const tree = ts.createSourceFile(chunk.fileName, chunk.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const payloads: unknown[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
          && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'JSON'
          && node.expression.name.text === 'parse' && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
          payloads.push(JSON.parse(node.arguments[0].text));
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
      expect(payloads, chunk.code.slice(0, 160)).toEqual([JSON.parse(readFileSync(input, 'utf8'))]);
    }
  });

  it('keeps the existing secondary ESM catalogue assignment and single ES format', async () => {
    const primary: InlineConfig = { build: { rollupOptions: { output: { format: 'es' } } } };
    (await actualHook('build'))(html, primary);
    const esm = createEsmContentRuntimeConfig(primary, process.cwd(), resolve('.local/anonymous-output-not-written'));
    expect(esm.build?.lib && esm.build.lib.formats).toEqual(['es']);
    expect(esm.build?.emptyOutDir).toBe(false);
    for (const locale of ['en', 'fr']) expect(select(esm, resolve('public/_locales', locale, 'messages.json'))).toBe('locale-' + locale);
    expect(select(esm, '/other/runtime.ts')).toBeUndefined();
  });
});
