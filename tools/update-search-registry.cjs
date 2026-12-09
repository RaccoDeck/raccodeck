const fs = require('fs');

const modules = [
  { id: 'quick-load-record', name: 'QuickLoadRecord' },
  { id: 'quick-search-creation', name: 'QuickSearchCreation' },
  { id: 'saved-search-templates', name: 'SavedSearchTemplates' },
  { id: 'search-formula-autocomplete', name: 'SearchFormulaAutocomplete' }
];

let content = fs.readFileSync('src/core/feature-registry.ts', 'utf8');

// add imports
const imports = modules.map(m => `import { ${m.name.charAt(0).toLowerCase() + m.name.slice(1)}Manifest } from '../modules/${m.id}/module.manifest';`).join('\n');
content = content.replace(/(import .*;\n\n)(export const featureRegistry = \[)/, '$1' + imports + '\n\n$2');

// add to array
const arrayAdd = modules.map(m => `  ${m.name.charAt(0).toLowerCase() + m.name.slice(1)}Manifest,`).join('\n');
content = content.replace(/(export const featureRegistry = \[\n)/, '$1' + arrayAdd + '\n');

fs.writeFileSync('src/core/feature-registry.ts', content);
