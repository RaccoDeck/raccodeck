import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const viteNodeCliPath = fileURLToPath(import.meta.resolve('vite-node/cli'));

export function getGeneratedArtifactCommands(root) {
  const projectRoot = resolve(root);
  return [
    {
      args: [resolve(projectRoot, 'tools/generate-module-projections.mjs')],
      label: 'module projections',
    },
    {
      args: [
        viteNodeCliPath,
        '--config',
        resolve(projectRoot, 'vitest.config.ts'),
        resolve(projectRoot, 'tools/check-platform.ts'),
        '--write',
      ],
      label: 'platform inventory',
    },
    {
      args: [resolve(projectRoot, 'tools/generate-anchor-catalog.mjs')],
      label: 'anchor catalog',
    },
  ];
}

/** Run generated gates without a shell or platform-specific npm executable. */
export function refreshGeneratedArtifacts(root, execute = execFileSync) {
  const projectRoot = resolve(root);
  for (const command of getGeneratedArtifactCommands(projectRoot)) {
    try {
      execute(process.execPath, command.args, { cwd: projectRoot, stdio: 'inherit' });
    } catch (error) {
      throw new Error(`Failed to refresh ${command.label}.`, { cause: error });
    }
  }
}

export function prepareModuleFiles(root, options) {
  const { id, nameEn, nameFr, descriptionEn, descriptionFr } = options;
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id ?? '')) throw new Error('Use a lowercase kebab-case module id.');
  for (const [key, value] of Object.entries({ nameEn, nameFr, descriptionEn, descriptionFr })) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Provide ${key}. Both languages are required.`);
  }
  if (existsSync(join(root, 'src/modules', id))) throw new Error(`Module ${id} already exists.`);
  const prefix = id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  const nameKey = `${prefix}Name`;
  const descriptionKey = `${prefix}Description`;
  const manifestName = `${prefix}Manifest`;
  const files = new Map();
  files.set(`src/modules/${id}/module.manifest.ts`, `import type { ModuleManifest } from '../../platform/contracts';\nimport { moduleContributors } from './module.contributors';\n\nexport const ${manifestName}: ModuleManifest = {\n  id: ${JSON.stringify(id)}, version: '0.1.0', author: 'Attribution pending review', license: 'MIT',\n  nameKey: ${JSON.stringify(nameKey)}, descriptionKey: ${JSON.stringify(descriptionKey)}, categoryKey: 'categoryUi',\n  type: 'auto', runtime: 'content', defaultEnabled: false, riskLevel: 'read',\n  netSuiteApis: ['dom'], requiredUiCapabilities: ['content-document'],\n  browserSupport: { chromium: true, firefox: true, safari: false },\n  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },\n  cleanupRequired: true, contributors: moduleContributors, requiredFeatureIds: [],\n  surface: 'inline', groupKey: 'experimental', iconKey: 'wrench', experimental: true,\n};\n`);
  files.set(`src/modules/${id}/module.definition.ts`, `import { defineModule } from '../../platform/contracts';\nimport { ${manifestName} } from './module.manifest';\n\nexport default defineModule({\n  manifest: ${manifestName}, status: 'experimental', catalogOrder: 1000,\n  loaders: { content: () => import('./module.entry').then((module) => module.default) },\n});\n`);
  files.set(`src/modules/${id}/module.contributors.ts`, "import type { ContributorProfile } from '../../platform/contracts';\n\n// Record verified authors and current maintainers before promoting this module.\nexport const moduleContributors: readonly ContributorProfile[] = [];\n");
  files.set(`src/modules/${id}/module.entry.ts`, `import { defineLifecycle } from '../../platform/contracts';\n\nexport default defineLifecycle({\n  page(context) {\n    if (!context.uiAdapter?.supports('content-document')) return;\n    // Claim a documented platform anchor and return its lease.dispose here.\n    // The initial module deliberately changes no host DOM or business data.\n  },\n});\n`);
  files.set(`src/modules/${id}/README.md`, `# ${nameEn.trim()}\n\n${descriptionEn.trim()}\n\n## Status\n\nExperimental; implementation and compatibility evidence pending. Disabled by default.\n\n## Ownership and credits\n\nImplementation authors and maintainers require verification. Record sources of inspiration separately.\n\n## Integration\n\nDeclare the business page family and platform anchors used before adding DOM behavior.\n\n## Validation\n\nThe lifecycle smoke test checks the initial no-op contribution. Add behavior, coexistence, cleanup and Classic/Redwood/Next fixtures before marking support verified. Chrome and Firefox require real browser qualification.\n`);
  files.set(`tests/${id}.test.ts`, `import { describe, expect, it } from 'vitest';\nimport { LifecycleScope } from '../src/platform/contracts';\nimport definition from '../src/modules/${id}/module.definition';\n\ndescribe(${JSON.stringify(id)}, () => {\n  it('is disabled by default and disposes safely', async () => {\n    expect(definition.manifest.defaultEnabled).toBe(false);\n    const entry = await definition.loaders.content!();\n    const scope = new LifecycleScope();\n    await entry.onPageLoad?.({ url: 'https://fixture.netsuite.com/app/common/entity/custjob.nl', scope });\n    await scope.dispose();\n    await scope.dispose();\n    expect(scope.disposed).toBe(true);\n  });\n});\n`);
  files.set(`tests/fixtures/${id}.html`, '<!doctype html>\n<html lang="en"><body data-nsp-fixture="unqualified"><main></main></body></html>\n');
  for (const [language, name, description] of [['en', nameEn, descriptionEn], ['fr', nameFr, descriptionFr]]) {
    const path = `public/_locales/${language}/messages.json`;
    const messages = JSON.parse(readFileSync(join(root, path), 'utf8'));
    if (messages[nameKey] || messages[descriptionKey]) throw new Error(`Locale keys already exist for ${id}.`);
    messages[nameKey] = { message: name.trim() };
    messages[descriptionKey] = { message: description.trim() };
    files.set(path, `${JSON.stringify(messages, null, 2)}\n`);
  }
  for (const path of files.keys()) {
    if (path.startsWith('tests/') && existsSync(join(root, path))) throw new Error(`Refusing to overwrite ${path}.`);
  }
  return files;
}

export function createModule(root, options) {
  const files = prepareModuleFiles(root, options);
  for (const [relativePath, content] of files) {
    const path = join(root, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return [...files.keys()];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Map();
  for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index], process.argv[index + 1]);
  if (args.has('--help')) console.log('npm run create:module -- --id new-module --name-en "Name" --name-fr "Nom" --description-en "Purpose" --description-fr "Objectif"');
  else {
    const files = createModule(process.cwd(), { id: args.get('--id'), nameEn: args.get('--name-en'), nameFr: args.get('--name-fr'), descriptionEn: args.get('--description-en'), descriptionFr: args.get('--description-fr') });
    refreshGeneratedArtifacts(process.cwd());
    console.log(`Created ${args.get('--id')}: ${files.length} files. Module projections, platform inventory and anchor catalog refreshed. Run compile, platform:check and its focused test.`);
  }
}
