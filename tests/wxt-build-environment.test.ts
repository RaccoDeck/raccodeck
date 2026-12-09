import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { mergeConfig, resolveConfig, type InlineConfig } from 'vite';
import wxtConfig from '../wxt.config';

type BuildHook = (entrypoints: readonly unknown[], config: InlineConfig) => void;

async function registerRealBuildHook(command: 'build' | 'serve'): Promise<BuildHook> {
  let buildHook: BuildHook | undefined;
  const ready = wxtConfig.hooks?.ready;
  if (typeof ready !== 'function') throw new Error('Missing runtime build contract.');
  await ready({
    config: { command },
    hooks: { hook: (name: string, callback: BuildHook) => {
      expect(name).toBe('vite:build:extendConfig');
      buildHook = callback;
    } },
  } as never);
  if (!buildHook) throw new Error('Runtime contract did not register its build hook.');
  return buildHook;
}

describe('host profile and JavaScript runtime environment are independent', () => {
  it.each(['production', 'internal-staging'])('uses production runtime for the %s distributable after WXT library merge', async (mode) => {
    const hook = await registerRealBuildHook('build');
    const config: InlineConfig = { mode, define: {
      'process.env.NODE_ENV': JSON.stringify(mode),
      __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify(mode), unrelated: '42',
    }, build: { modulePreload: false }, esbuild: { jsxDev: true, keepNames: true },
    json: { namedExports: true, stringify: false } };
    const capturedByEsmRuntime = config;
    hook([], config);
    expect(config.define?.['process.env.NODE_ENV']).toBe('"production"');
    expect(capturedByEsmRuntime.define?.['process.env.NODE_ENV']).toBe('"production"');
    expect(config.mode).toBe(mode);
    expect(config.define?.__NSP_NETSUITE_BUILD_PROFILE__).toBe(JSON.stringify(mode));
    expect(config.define?.unrelated).toBe('42');
    expect(config.build?.modulePreload).toBe(false);
    expect(config.esbuild).toEqual({ jsxDev: false, keepNames: true });
    expect(capturedByEsmRuntime.esbuild).toEqual({ jsxDev: false, keepNames: true });
    expect(config.json).toEqual({ namedExports: false, stringify: 'auto' });
    expect(capturedByEsmRuntime.json).toEqual({ namedExports: false, stringify: 'auto' });
    // The secondary runtime merges its ESM output options into this same
    // captured config; Vite's real merge must retain the JSON behavior.
    const secondaryRuntime = mergeConfig(capturedByEsmRuntime, {
      esbuild: { footer: '' }, build: { lib: { entry: 'src/content-runtime.ts', formats: ['es'] } },
    });
    expect(secondaryRuntime.json).toEqual({ namedExports: false, stringify: 'auto' });
    expect(secondaryRuntime.define?.__NSP_NETSUITE_BUILD_PROFILE__).toBe(JSON.stringify(mode));
  });

  it.each(['development', 'internal-staging'])('preserves serve behavior even with %s as the host mode', async (mode) => {
    const hook = await registerRealBuildHook('serve');
    const config: InlineConfig = { mode, define: { 'process.env.NODE_ENV': JSON.stringify(mode) }, esbuild: { jsxDev: true },
      json: { namedExports: true, stringify: true } };
    const before = JSON.stringify(config);
    hook([], config);
    expect(JSON.stringify(config)).toBe(before);
  });

  it('initializes the environment for a build without prior defines', async () => {
    const hook = await registerRealBuildHook('build');
    const config: InlineConfig = { mode: 'internal-staging' };
    hook([], config);
    expect(config.define).toEqual({ 'process.env.NODE_ENV': '"production"' });
    expect(config.esbuild).toEqual({ jsxDev: false });
    expect(config.json).toEqual({ namedExports: false, stringify: 'auto' });
  });

  it('does not inject defines into a serve config', async () => {
    const hook = await registerRealBuildHook('serve');
    const config: InlineConfig = { mode: 'internal-staging' };
    hook([], config);
    expect(config.define).toBeUndefined();
    expect(config.esbuild).toBeUndefined();
    expect(config.json).toBeUndefined();
  });

  it.each(['en', 'fr'])('preserves the full %s dictionary through Vite’s real default-only JSON transform', async (locale) => {
    const hook = await registerRealBuildHook('build');
    const config: InlineConfig = { configFile: false, envFile: false, mode: 'production' };
    hook([], config);
    // Resolve the installed Vite plugin without external project config/env or
    // a build/server. Parse its output AST: no eval or generated file is needed.
    const resolved = await resolveConfig(config, 'build');
    const jsonPlugin = resolved.plugins.find((plugin) => plugin.name === 'vite:json');
    const transform = jsonPlugin?.transform;
    if (!transform) throw new Error('Installed Vite JSON transform is unavailable.');
    const handler = typeof transform === 'function' ? transform : transform.handler;
    const path = resolve('public', '_locales', locale, 'messages.json');
    const input = readFileSync(path, 'utf8');
    expect(input.length).toBeGreaterThan(10_000);
    const result = await handler.call({
      error(message: unknown): never { throw new Error(String(message)); },
    } as never, input, path);
    const code = typeof result === 'string' ? result : result?.code;
    if (!code) throw new Error('Vite JSON transform returned no source.');
    const parsed = ts.createSourceFile(path + '.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    expect(parsed.statements).toHaveLength(1);
    const statement = parsed.statements[0];
    if (!ts.isExportAssignment(statement) || statement.isExportEquals) throw new Error('Expected one default export, without per-key named exports.');
    const expression = statement.expression;
    if (!ts.isCallExpression(expression) || !ts.isPropertyAccessExpression(expression.expression)
      || !ts.isIdentifier(expression.expression.expression) || expression.expression.expression.text !== 'JSON'
      || expression.expression.name.text !== 'parse' || expression.arguments.length !== 1
      || !ts.isStringLiteral(expression.arguments[0])) {
      throw new Error('Expected Vite auto mode to use a literal JSON.parse payload for the large dictionary.');
    }
    expect(JSON.parse(expression.arguments[0].text)).toEqual(JSON.parse(input));
  });
});
