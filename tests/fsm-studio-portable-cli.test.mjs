import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseFsmBuildArguments, runBuildFsmStudio } from '../tools/build-fsm-studio.mjs';

const roots = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });

describe('portable FSM build command', () => {
  it('defaults to a blank portable output and rejects ambiguous or destructive input/output arguments', () => {
    const defaults = parseFsmBuildArguments([], process.cwd());
    expect(defaults.input).toBeUndefined();
    expect(defaults.output).toBe(resolve('.output/fsm-studio/fsm-configuration-studio.html'));
    expect(defaults.locale).toBe('en');
    for (const args of [['--input'], ['--wat'], ['--locale', 'de'], ['--output', 'a.html', '--output', 'b.html'], ['--input', 'same.html', '--output', 'same.html']]) {
      expect(() => parseFsmBuildArguments(args, process.cwd())).toThrow();
    }
  });

  it('builds a real offline editor around an explicit input without modifying that input', async () => {
    const root = await mkdtemp(join(tmpdir(), 'raccodeck-fsm-cli-'));
    roots.push(root);
    const input = join(root, 'input.json');
    const output = join(root, 'result.html');
    const source = ' {"mobile":{"tabs":{}},"unknown":"</script><script>bad()</script>"} ';
    await writeFile(input, source, 'utf8');
    const result = await runBuildFsmStudio(['--input', input, '--output', output, '--locale', 'fr']);
    const html = await readFile(output, 'utf8');
    const payload = JSON.parse(html.match(/<script id="nsp-fsm-studio-data" type="application\/json">([^<]*)<\/script>/)[1]);
    expect(payload).toMatchObject({ source, originalSource: source, locale: 'fr' });
    expect(await readFile(input, 'utf8')).toBe(source);
    expect(result.output).toBe(output);
    expect(result.bytes).toBe(Buffer.byteLength(html));
    expect(html).toContain('nsp-fsm-studio-runtime');
    expect(html).not.toContain('<script src=');
  }, 30_000);
});
