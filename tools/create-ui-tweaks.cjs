const fs = require('fs');
const path = require('path');

const modules = [
  { id: 'coloured-field-groups', name: 'Coloured Field Groups', desc: 'Applies a coloured background to field group title/header elements on NetSuite record pages.', hasSettings: false },
  { id: 'fixed-sublist-column', name: 'Fixed Sublist Column', desc: 'Freezes the first column of sublist tables so it remains visible while scrolling horizontally.', hasSettings: false },
  { id: 'fixed-tabs', name: 'Fixed Tabs', desc: 'Makes the NetSuite record tab bar sticky at the top of the viewport when scrolling.', hasSettings: false },
  { id: 'smaller-dropdown-options', name: 'Smaller Dropdown Options', desc: 'Reduces the padding of dropdown option elements to make select menus more compact.', hasSettings: true, settingKey: 'dropdown-pixel-height', settingType: 'number', settingLabel: 'Dropdown Padding (px)', settingDefault: 0 },
  { id: 'smaller-navigation-options', name: 'Smaller Navigation Options', desc: 'Reduces the height of navigation dropdown menu items in the NetSuite header.', hasSettings: true, settingKey: 'navigation-pixel-height', settingType: 'number', settingLabel: 'Navigation Height (px)', settingDefault: 30 },
  { id: 'smaller-sublist-headers', name: 'Smaller Sublist Headers', desc: 'Forces sublist header rows to be more compact by preventing text wrapping.', hasSettings: false }
];

const basePath = 'src/modules';

modules.forEach(mod => {
  const modPath = path.join(basePath, mod.id);
  if (!fs.existsSync(modPath)) fs.mkdirSync(modPath, { recursive: true });

  const camelId = mod.id.replace(/-([a-z])/g, g => g[1].toUpperCase());
  
  const settingsArray = mod.hasSettings ? 
    `[
    {
      key: '${mod.settingKey}',
      labelKey: 'setting_${camelId}_height',
      control: '${mod.settingType}',
      defaultValue: ${mod.settingDefault}
    }
  ]` : '[]';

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
  categoryKey: 'categoryErgonomics',
  pack: 'ergonomics',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: ${settingsArray},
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

export const moduleContributors: readonly ContributorProfile[] = [];
`;
  fs.writeFileSync(path.join(modPath, 'module.contributors.ts'), contribContent);

  const inspContent = `import type { SourceCreditReference } from '../../core/feature-contract';

export const moduleInspirations: readonly SourceCreditReference[] = [
  {
    author: 'NetSuite Utils author',
    title: '${mod.name}',
    url: 'https://chromewebstore.google.com/detail/netsuite-utils/jdecachbikbkppkpjjgdmdghgdfffibi',
    license: 'unknown',
    notes: 'Clean-room reimplementation.',
  },
];
`;
  fs.writeFileSync(path.join(modPath, 'module.inspirations.ts'), inspContent);
});

console.log('Created files for ' + modules.length + ' modules.');
