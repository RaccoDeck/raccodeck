import { resolve } from 'node:path';
import { build, mergeConfig, type InlineConfig, type Plugin } from 'vite';
import type { ContentScriptEntrypoint } from 'wxt';
import { defineWxtModule } from 'wxt/modules';
import type { OutputOptions } from 'rollup';

const ESM_OUTPUT_DIRECTORY = 'content-scripts/esm';

/** Keep the independent Help reader small without changing the shared i18n API. */
export function createHelpLocaleCataloguePlugin(projectRoot: string): Plugin {
  const localeFiles = new Set(['en', 'fr'].map(locale => resolve(projectRoot, `public/_locales/${locale}/messages.json`).replaceAll('\\', '/')));
  return {
    name: 'raccodeck:help-locale-catalogues', enforce: 'pre',
    transform(code, id) {
      if (!localeFiles.has(id.replaceAll('\\', '/').split('?')[0])) return;
      const messages = JSON.parse(code) as Record<string, unknown>;
      return { code: JSON.stringify(Object.fromEntries(Object.entries(messages).filter(([key]) => key.startsWith('helpCenter')))), map: null };
    },
  };
}

export function createLocaleCatalogueChunkSelector(projectRoot: string) {
  const catalogueChunks = new Map(['en', 'fr'].map(locale => [
    resolve(projectRoot, 'public', '_locales', locale, 'messages.json').replaceAll('\\', '/'),
    `locale-${locale}`,
  ]));
  return (id: string): string | undefined => catalogueChunks.get(id.replaceAll('\\', '/'));
}

/** Static artifact boundaries only; catalogue contents and imports stay synchronous. */
export function applyHtmlLocaleCatalogueChunks(config: InlineConfig, projectRoot: string): void {
  if (config.build?.lib) return;
  const selectCatalogue = createLocaleCatalogueChunkSelector(projectRoot);
  const applyOutput = (output: OutputOptions): OutputOptions => {
    if ((output.format && output.format !== 'es') || output.inlineDynamicImports) return output;
    const previous = output.manualChunks;
    const manualChunks: OutputOptions['manualChunks'] = typeof previous === 'function'
      ? (id, api) => selectCatalogue(id) ?? previous(id, api)
      : previous ? {
        ...previous,
        'locale-en': [resolve(projectRoot, 'public/_locales/en/messages.json')],
        'locale-fr': [resolve(projectRoot, 'public/_locales/fr/messages.json')],
      } : selectCatalogue;
    return {
      ...output,
      manualChunks,
      // Preserve existing vendor chunk dependency semantics when one was supplied.
      ...(previous ? {} : { onlyExplicitManualChunks: output.onlyExplicitManualChunks ?? true }),
    };
  };
  config.build ??= {};
  config.build.rollupOptions ??= {};
  const output = config.build.rollupOptions.output ?? {};
  config.build.rollupOptions.output = Array.isArray(output) ? output.map(applyOutput) : applyOutput(output);
}

export function createEsmContentRuntimeConfig(
  baseViteConfig: InlineConfig,
  projectRoot: string,
  outputDirectory: string,
): InlineConfig {
  const selectCatalogue = createLocaleCatalogueChunkSelector(projectRoot);
  const runtimeConfig = mergeConfig(baseViteConfig, {
    esbuild: { footer: '' },
    build: {
      emptyOutDir: false,
      lib: {
        entry: resolve(projectRoot, 'src', 'content-runtime.ts'),
        fileName: 'content',
        formats: ['es'],
        name: '_nspContentRuntime',
      },
      outDir: outputDirectory,
      rollupOptions: {
        output: {
          assetFileNames: '[name][extname]',
          chunkFileNames: 'chunks/[name]-[hash].js',
          entryFileNames: 'content.js',
          // Keep both synchronous catalogues intact. This is an artifact
          // boundary, not a reduction of the startup dependency graph.
          manualChunks: selectCatalogue,
          onlyExplicitManualChunks: true,
        },
      },
    },
  });
  // Vite concatenates library format arrays during merge. WXT's primary
  // content entry uses IIFE; this independent runtime must emit ES only.
  if (runtimeConfig.build?.lib) runtimeConfig.build.lib.formats = ['es'];
  if (Array.isArray(runtimeConfig.plugins)) {
    runtimeConfig.plugins = runtimeConfig.plugins
      .flat(Infinity)
      .filter((plugin: any) => plugin && plugin.name !== 'wxt:iife-footer');
  }
  return runtimeConfig;
}

export default defineWxtModule((wxt) => {
  let baseViteConfig: InlineConfig | undefined;
  let contentScriptEntrypoint: ContentScriptEntrypoint | undefined;

  wxt.hooks.hook('vite:build:extendConfig', ([entrypoint], config) => {
    if (entrypoint.name === 'content') baseViteConfig = config;
  });

  wxt.hooks.hook('entrypoints:resolved', (_wxt, entrypoints) => {
    contentScriptEntrypoint = entrypoints.find(
      (entrypoint) => entrypoint.name === 'content',
    ) as ContentScriptEntrypoint | undefined;
  });

  wxt.hooks.hook('build:done', async () => {
    if (!baseViteConfig || !contentScriptEntrypoint) {
      throw new Error('Cannot build the ESM content runtime before the content entrypoint resolves.');
    }

    const runtimeConfig = createEsmContentRuntimeConfig(
      baseViteConfig,
      resolve(wxt.config.entrypointsDir, '..'),
      resolve(wxt.config.outDir, ESM_OUTPUT_DIRECTORY),
    );

    await build(runtimeConfig);
  });

  wxt.hooks.hook('build:manifestGenerated', (_wxt, manifest) => {
    manifest.web_accessible_resources ??= [];
    const webAccessibleResources = manifest.web_accessible_resources as unknown as Array<{
      matches: string[];
      resources: string[];
    }>;
    const resource = `${ESM_OUTPUT_DIRECTORY}/*`;
    let targetEntry = webAccessibleResources.find((entry) =>
      contentScriptEntrypoint?.options.matches?.every((pattern) => entry.matches.includes(pattern)),
    );
    if (!targetEntry) {
      targetEntry = {
        matches: contentScriptEntrypoint?.options.matches ?? [],
        resources: [resource],
      };
      webAccessibleResources.push(targetEntry);
    } else {
      targetEntry.resources = [resource];
    }
  });

  wxt.hooks.hook('prepare:publicPaths', (_wxt, paths) => {
    paths.push(`${ESM_OUTPUT_DIRECTORY}/content.js`);
  });
});
