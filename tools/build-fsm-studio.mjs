import { build } from 'esbuild';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleFsmPortableRuntime } from './fsm-portable-plugin.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string[]} args @param {string} cwd */
export function parseFsmBuildArguments(args = [], cwd = process.cwd()) {
  const flags = new Map();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!['--input', '--output', '--locale'].includes(flag)) throw new Error('Unknown argument: ' + flag + '. Use --input, --output and --locale.');
    if (flags.has(flag)) throw new Error('Argument was supplied more than once: ' + flag);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error('Missing value for ' + flag + '.');
    flags.set(flag, value);
  }
  const input = flags.has('--input') ? resolve(cwd, flags.get('--input')) : undefined;
  const output = resolve(cwd, flags.get('--output') ?? '.output/fsm-studio/fsm-configuration-studio.html');
  const locale = flags.get('--locale') ?? 'en';
  if (!['en', 'fr'].includes(locale)) throw new Error('Choose --locale en or --locale fr.');
  if (input && (process.platform === 'win32' ? input.toLowerCase() === output.toLowerCase() : input === output)) throw new Error('The HTML output must not overwrite the input configuration.');
  return { input, output, locale };
}

/** Compile only local trusted serializer code; configuration never enters executable source. */
async function loadRenderer(root) {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, 'src/modules/nextservice-config-json/studio-portable-document.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    charset: 'ascii',
    logLevel: 'silent',
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}

/** @param {string[]} args @param {{root?: string, cwd?: string}} options */
export async function runBuildFsmStudio(args = process.argv.slice(2), options = {}) {
  const parsed = parseFsmBuildArguments(args, options.cwd ?? process.cwd());
  const root = resolve(options.root ?? PROJECT_ROOT);
  let source = '{}';
  if (parsed.input) {
    const inputStat = await stat(parsed.input);
    if (!inputStat.isFile()) throw new Error('The configuration input must be a regular file.');
    if (inputStat.size > 20_000_000) throw new Error('The configuration input exceeds the supported 20 MB file size.');
    source = await readFile(parsed.input, 'utf8');
  }
  const runtime = await bundleFsmPortableRuntime({ root });
  const { renderPortableFsmHtml } = await loadRenderer(root);
  const html = renderPortableFsmHtml(runtime.code, source, source, parsed.locale);
  await mkdir(dirname(parsed.output), { recursive: true });
  await writeFile(parsed.output, html, 'utf8');
  return { output: parsed.output, bytes: Buffer.byteLength(html), sourceCharacters: source.length };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    const result = await runBuildFsmStudio();
    console.log('Portable FSM editor: ' + result.output + ' (' + result.bytes + ' bytes)');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Portable FSM build failed.');
    process.exitCode = 1;
  }
}
