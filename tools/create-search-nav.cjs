const fs = require('fs');
const path = require('path');

const modules = [
  { id: 'quick-load-record', name: 'Quick Load Record', desc: 'Adds a modal with dropdowns for different entity types to quickly load a record by its string ID, script ID, or internal ID.', hasSettings: false },
  { id: 'quick-search-creation', name: 'Quick Search Creation', desc: 'Adds a search type filter input and favourited quick-link shortcuts to the NetSuite saved search creation page.', hasSettings: false },
  { id: 'saved-search-templates', name: 'Saved Search Templates', desc: 'Allows users to save search filter criteria and results column configuration as templates for future reuse.', hasSettings: false },
  { id: 'search-formula-autocomplete', name: 'Search Formula Autocomplete', desc: 'Provides field ID autocomplete inside saved search formula textareas.', hasSettings: false }
];

const basePath = 'src/modules';

modules.forEach(mod => {
  const modPath = path.join(basePath, mod.id);
  if (!fs.existsSync(modPath)) fs.mkdirSync(modPath, { recursive: true });

  const camelId = mod.id.replace(/-([a-z])/g, g => g[1].toUpperCase());
  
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
  nameKey: 'feature${camelId.charAt(0).toUpperCase() + camelId.slice(1)}Name',
  descriptionKey: 'feature${camelId.charAt(0).toUpperCase() + camelId.slice(1)}Description',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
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

class ${camelId.charAt(0).toUpperCase() + camelId.slice(1)}Entry implements FeatureEntry {
  async mount(context: FeatureContext): Promise<void> {
    // TODO: implement
  }

  async unmount(): Promise<void> {
    // TODO: implement
  }
}

export default new ${camelId.charAt(0).toUpperCase() + camelId.slice(1)}Entry();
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

console.log('Created files for ' + modules.length + ' modules.');
