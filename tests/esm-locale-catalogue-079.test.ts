// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import type { OutputChunk } from 'rollup';
import ts from 'typescript';
import { createEsmContentRuntimeConfig } from '../modules/esm-content-runtime';

function jsonPayloads(source: string): unknown[] {
  const file = ts.createSourceFile('catalogue.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const payloads: unknown[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'JSON'
      && node.expression.name.text === 'parse' && node.arguments.length === 1
      && (ts.isStringLiteral(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))) {
      payloads.push(JSON.parse(node.arguments[0].text));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return payloads;
}

describe('content ESM catalogue artifact boundaries', () => {
  it('preserves both real dictionaries, static consumer edges and an independent lazy feature through Vite', async () => {
    const projectRoot = resolve('.');
    const paths = ['en', 'fr'].map(locale => resolve(projectRoot, 'public', '_locales', locale, 'messages.json'));
    const runtime = resolve(projectRoot, '.local/stabilization/virtual-catalogue-entry.ts').replaceAll('\\', '/');
    const lazy = 'virtual:raccodeck-lazy-regression';
    const config = createEsmContentRuntimeConfig({
      configFile: false, envFile: false, logLevel: 'silent',
      json: { namedExports: false, stringify: 'auto' },
      esbuild: { footer: 'throw new Error("obsolete IIFE footer");' },
      build: {
        write: false, modulePreload: false,
        // The installed WXT content builder supplies this primary library
        // configuration. Merging formats alone would also request IIFE.
        lib: { entry: 'legacy-content-wrapper.ts', formats: ['iife'], name: '_content' },
      },
      plugins: [{
        name: 'real-catalogue-fixture',
        resolveId(id) {
          if (id.replaceAll('\\', '/') === runtime) return runtime;
          if (id === lazy) return '\0' + lazy;
        },
        load(id) {
          if (id === runtime) return `import en from ${JSON.stringify(paths[0])};
            import fr from ${JSON.stringify(paths[1])};
            export { en, fr }; export const loadFeature = () => import(${JSON.stringify(lazy)});`;
          if (id === '\0' + lazy) return `import en from ${JSON.stringify(paths[0])};
            import fr from ${JSON.stringify(paths[1])};
            export const marker = 'retained-lazy-owner'; export { en, fr };`;
        },
      }],
    }, projectRoot, resolve('.local/stabilization/never-written-catalogue-regression'));
    expect(config.esbuild && config.esbuild.footer).toBe('');
    expect(config.build?.modulePreload).toBe(false);
    expect(config.build?.lib && config.build.lib.entry).toBe(resolve(projectRoot, 'src', 'content-runtime.ts'));
    expect(config.build?.lib && config.build.lib.formats).toEqual(['es']);
    // Replace only the entry for this in-memory graph; all production output
    // rules and the installed JSON/Rollup pipeline remain real.
    if (!config.build?.lib) throw new Error('Missing production ESM library contract.');
    config.build.lib.entry = runtime;
    const result = await build(config);
    if ('on' in result) throw new Error('Expected one-shot in-memory Vite build.');
    const chunks = (Array.isArray(result) ? result : [result])
      .flatMap(output => output.output).filter((item): item is OutputChunk => item.type === 'chunk');
    const entry = chunks.find(chunk => chunk.isEntry);
    if (!entry) throw new Error('Missing real Rollup entry.');
    const catalogues = ['en', 'fr'].map(locale => {
      const chunk = chunks.find(item => item.name === `locale-${locale}`);
      if (!chunk) throw new Error(`Missing ${locale} catalogue chunk.`);
      expect(Object.keys(chunk.modules)).toEqual([resolve(projectRoot, 'public', '_locales', locale, 'messages.json').replaceAll('\\', '/')]);
      expect(jsonPayloads(chunk.code)).toEqual([JSON.parse(readFileSync(resolve(projectRoot, 'public', '_locales', locale, 'messages.json'), 'utf8'))]);
      expect(chunk.dynamicImports).toEqual([]);
      return chunk;
    });
    expect(entry.imports.slice().sort()).toEqual(catalogues.map(chunk => chunk.fileName).sort());
    expect(jsonPayloads(entry.code)).toEqual([]);
    expect(entry.dynamicImports).toHaveLength(1);
    const feature = chunks.find(chunk => entry.dynamicImports.includes(chunk.fileName));
    if (!feature) throw new Error('Lazy feature must keep its own chunk.');
    expect(feature.code).toContain('retained-lazy-owner');
    expect(entry.code).not.toContain('retained-lazy-owner');
    expect(feature.imports.slice().sort()).toEqual(catalogues.map(chunk => chunk.fileName).sort());
    expect(jsonPayloads(feature.code)).toEqual([]);
  });
});
