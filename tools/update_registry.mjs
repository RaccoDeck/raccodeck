import fs from 'fs';

const modules = [
  'account-badges',
  'account-badge-colors',
  'account-switcher-grouping',
  'account-switcher-collapse',
  'better-page-titles',
  'tab-grouping',
  'role-finder',
  'account-id-display'
];

let content = fs.readFileSync('src/core/feature-registry.ts', 'utf-8');

// Insert imports
const imports = modules.map(m => `import { ${toCamel(m)}Manifest } from '../modules/${m}/module.manifest';`).join('\n');
content = content.replace(/(import { sessionRedirectRecoveryManifest.*)/, '$1\n' + imports);

for (const m of modules) {
  const index = content.indexOf(`id: '${m}'`);
  if (index !== -1) {
    const start = content.lastIndexOf('defineFeature(', index) + 14; // length of defineFeature(
    const end = content.indexOf('),', index); // this gets the end of defineFeature(...), wait, no, the second arg is () => import...
    // The second arg is: () => import('../modules/m').then((m) => m.default)
    const endObj = content.indexOf('},', start) + 2;
    // Replace the object definition with the manifest
    const toReplace = content.substring(start, endObj);
    content = content.replace(toReplace, `\n    ${toCamel(m)}Manifest,\n`);
    
    // Also change the import path to module.entry
    content = content.replace(`import('../modules/${m}')`, `import('../modules/${m}/module.entry')`);
  }
}

fs.writeFileSync('src/core/feature-registry.ts', content);

function toCamel(s) {
  return s.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
}
