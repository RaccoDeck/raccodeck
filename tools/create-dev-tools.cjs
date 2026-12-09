const fs = require('fs');
const path = require('path');

const modules = [
  { id: 'csv-response-viewer', name: 'CSV Response Viewer', desc: 'Allows viewing and exporting raw CSV responses directly from NetSuite backend.' },
  { id: 'filing-cabinet-upload', name: 'Filing Cabinet Upload', desc: 'Provides a quick upload interface for the NetSuite filing cabinet.' },
  { id: 'load-n-module', name: 'Load N Module', desc: 'Automatically exposes NetSuite N/ modules to the global console for developer use.' },
  { id: 'more-record-actions', name: 'More Record Actions', desc: 'Adds additional developer shortcuts to the record actions menu.' },
  { id: 'record-to-console', name: 'Record To Console', desc: 'Logs the current NetSuite record object and fields to the developer console.' },
  { id: 'script-upload', name: 'Script Upload', desc: 'Allows developers to quickly upload and update script files from the UI.' },
  { id: 'suitelet-actions', name: 'Suitelet Actions', desc: 'Adds developer actions specifically tailored for Suitelet scripts.' },
  { id: 'wf-coloured-transitions', name: 'WF Coloured Transitions', desc: 'Applies colour coding to workflow transition lines for better readability.' },
  { id: 'workflow', name: 'Workflow', desc: 'Adds advanced workflow debugging and state management tools.' }
];

const basePath = 'src/modules';

modules.forEach(mod => {
  const modPath = path.join(basePath, mod.id);
  if (!fs.existsSync(modPath)) fs.mkdirSync(modPath, { recursive: true });

  const camelId = mod.id.replace(/-([a-z])/g, g => g[1].toUpperCase());
  const PascalId = camelId.charAt(0).toUpperCase() + camelId.slice(1);
  
  const manifestContent = `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const ${camelId}Manifest: ModuleManifest = {
  id: '${mod.id}',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'feature${PascalId}Name',
  descriptionKey: 'feature${PascalId}Description',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
`;
  fs.writeFileSync(path.join(modPath, 'module.manifest.ts'), manifestContent);

  const entryContent = `import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';

class ${PascalId}Entry implements FeatureEntry {
  async mount(context: FeatureContext): Promise<void> {
    // TODO: Implement ${mod.name} clean-room functionality
  }

  async unmount(): Promise<void> {
    // TODO: unmount
  }
}

export default new ${PascalId}Entry();
`;
  fs.writeFileSync(path.join(modPath, 'module.entry.ts'), entryContent);

  const contribContent = `import type { ContributorProfile } from '../../core/feature-contract';

export const moduleContributors: ContributorProfile[] = [
  {
    name: 'RaccoDeck maintainers',
    role: 'Maintainers',
  },
];
`;
  fs.writeFileSync(path.join(modPath, 'module.contributors.ts'), contribContent);

  const inspContent = `import type { SourceCreditReference } from '../../core/source-credit-contract';

export const moduleInspirations: readonly SourceCreditReference[] = [
  { sourceId: 'netsuite-utils' },
] as const;
`;
  fs.writeFileSync(path.join(modPath, 'module.inspirations.ts'), inspContent);
});

console.log('Created files for ' + modules.length + ' developer modules.');
