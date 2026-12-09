import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_ID = 'virtual:raccodeck-fsm-portable';
const RESOLVED_ID = '\0' + PUBLIC_ID;
const ENTRY = 'src/modules/nextservice-config-json/studio-offline.ts';

/** @param {{root?: string}} options */
export async function bundleFsmPortableRuntime(options = {}) {
  const root = resolve(options.root ?? PROJECT_ROOT);
  const forbiddenRequests = [];
  const result = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, ENTRY)],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['chrome109', 'firefox115'],
    minify: true,
    charset: 'ascii',
    legalComments: 'inline',
    sourcemap: false,
    metafile: true,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'fsm-offline-boundary',
      setup(builder) {
        builder.onResolve({ filter: /^(?:wxt(?:\/|$)|node:|https?:|virtual:raccodeck-fsm-portable)/ }, (args) => {
          // Do not resolve or load privileged dependencies. Reject the in-memory
          // result below, before either host can consume or write any bundle.
          forbiddenRequests.push(args.path);
          return { path: args.path, external: true };
        });
      },
    }],
  });
  if (forbiddenRequests.length) throw new Error('The offline FSM runtime cannot import privileged or external dependency ' + forbiddenRequests[0] + '.');
  const inputs = Object.keys(result.metafile.inputs).map((path) => resolve(root, path));
  const forbidden = inputs.find((path) => /\/src\/core\/(?:page-bridge|storage|messaging|browser|write|netsuite)\/|\/src\/ui\/i18n\./.test(path.replace(/\\/g, '/')));
  if (forbidden) throw new Error('The offline FSM runtime contains a privileged host dependency: ' + forbidden);
  if (result.outputFiles.length !== 1) throw new Error('The offline FSM runtime must bundle into one JavaScript file without external assets.');
  let notice = '';
  if (inputs.some((path) => path.replaceAll('\\', '/').includes('/node_modules/@codemirror/'))) {
    const noticePath = resolve(root, 'public/licenses/fsm-source.txt');
    notice = '/*!\n' + readFileSync(noticePath, 'utf8').replaceAll('*/', '* /') + '\n*/\n';
    inputs.push(noticePath);
  }
  return { code: notice + result.outputFiles[0].text, inputs };
}

/** @param {{root?: string}} options @returns {import('vite').Plugin} */
export function createFsmPortablePlugin(options = {}) {
  let root = resolve(options.root ?? PROJECT_ROOT);
  /** @type {ReturnType<typeof bundleFsmPortableRuntime> | undefined} */
  let pending;
  return {
    name: 'raccodeck:fsm-portable-runtime',
    configResolved(config) { if (!options.root) root = config.root; },
    buildStart() { pending = undefined; },
    resolveId(id) { return id === PUBLIC_ID ? RESOLVED_ID : null; },
    async load(id) {
      if (id !== RESOLVED_ID) return null;
      pending ??= bundleFsmPortableRuntime({ root });
      const runtime = await pending;
      for (const path of runtime.inputs) this.addWatchFile(path);
      return 'export default ' + JSON.stringify(runtime.code).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + ';';
    },
    handleHotUpdate(context) {
      pending = undefined;
      const module = context.server.moduleGraph.getModuleById(RESOLVED_ID);
      if (module) context.server.moduleGraph.invalidateModule(module);
    },
  };
}
