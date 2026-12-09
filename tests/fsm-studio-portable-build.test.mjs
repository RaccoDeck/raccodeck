import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleFsmPortableRuntime, createFsmPortablePlugin } from '../tools/fsm-portable-plugin.mjs';

const temporaryRoots = [];
afterEach(async () => {
  for (const root of temporaryRoots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function fixture(source) {
  const root = await mkdtemp(join(tmpdir(), 'raccodeck-fsm-build-'));
  temporaryRoots.push(root);
  const dir = join(root, 'src/modules/nextservice-config-json');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'studio-offline.ts'), source, 'utf8');
  return root;
}

describe('FSM portable runtime bundling', () => {
  it('bundles local code into a self-contained IIFE and exposes that runtime as virtual-module data', async () => {
    const root = await fixture('globalThis.portableResult = "local runtime";');
    const bundled = await bundleFsmPortableRuntime({ root });
    const context = {};
    runInNewContext(bundled.code, context);
    expect(context.portableResult).toBe('local runtime');
    expect(bundled.inputs.some((path) => path.endsWith('studio-offline.ts'))).toBe(true);
    const plugin = createFsmPortablePlugin({ root });
    const id = plugin.resolveId('virtual:raccodeck-fsm-portable');
    const loaded = await plugin.load.call({ addWatchFile() {} }, id);
    const module = await import('data:text/javascript;base64,' + Buffer.from(loaded).toString('base64'));
    const second = {};
    runInNewContext(module.default, second);
    expect(second.portableResult).toBe('local runtime');
  });

  it('fails the offline build when an extension browser API enters the dependency graph', async () => {
    const root = await fixture('import {browser} from "wxt/browser"; globalThis.browserApi = browser;');
    await expect(bundleFsmPortableRuntime({ root })).rejects.toThrow(/offline|privileged|browser/i);
  });
});
