const fs = require('fs');

const modules = [
  { id: 'csv-response-viewer', name: 'CsvResponseViewer' },
  { id: 'filing-cabinet-upload', name: 'FilingCabinetUpload' },
  { id: 'load-n-module', name: 'LoadNModule' },
  { id: 'more-record-actions', name: 'MoreRecordActions' },
  { id: 'record-to-console', name: 'RecordToConsole' },
  { id: 'script-upload', name: 'ScriptUpload' },
  { id: 'suitelet-actions', name: 'SuiteletActions' },
  { id: 'wf-coloured-transitions', name: 'WfColouredTransitions' },
  { id: 'workflow', name: 'Workflow' }
];

let content = fs.readFileSync('src/core/feature-registry.ts', 'utf8');

// Add imports
const imports = modules.map(m => `import { ${m.name.charAt(0).toLowerCase() + m.name.slice(1)}Manifest } from '../modules/${m.id}/module.manifest';`).join('\n');
content = content.replace(/(import .*;\n\n)(export const featureRegistry = \[)/, '$1' + imports + '\n\n$2');

// Add to array
const arrayAdd = modules.map(m => `  ${m.name.charAt(0).toLowerCase() + m.name.slice(1)}Manifest,`).join('\n');
content = content.replace(/(export const featureRegistry = \[\n)/, '$1' + arrayAdd + '\n');

fs.writeFileSync('src/core/feature-registry.ts', content);
