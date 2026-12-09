import fs from 'fs';
import path from 'path';

const manifests = [
{
  mod: 'account-badges',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { accountBadgesSettings } from './config';

export const accountBadgesManifest: ModuleManifest = {
  id: 'account-badges',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureAccountBadgesName',
  descriptionKey: 'featureAccountBadgesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...accountBadgesSettings],
};
`},
{
  mod: 'account-badge-colors',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { badgeColorSettings } from './config';

export const accountBadgeColorsManifest: ModuleManifest = {
  id: 'account-badge-colors',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureAccountBadgeColorsName',
  descriptionKey: 'featureAccountBadgeColorsDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...badgeColorSettings],
};
`},
{
  mod: 'account-switcher-grouping',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { accountSwitcherGroupingSettings } from './config';

export const accountSwitcherGroupingManifest: ModuleManifest = {
  id: 'account-switcher-grouping',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureAccountSwitcherGroupingName',
  descriptionKey: 'featureAccountSwitcherGroupingDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...accountSwitcherGroupingSettings],
};
`},
{
  mod: 'account-switcher-collapse',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { accountSwitcherCollapseSettings } from './config';

export const accountSwitcherCollapseManifest: ModuleManifest = {
  id: 'account-switcher-collapse',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureAccountSwitcherCollapseName',
  descriptionKey: 'featureAccountSwitcherCollapseDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...accountSwitcherCollapseSettings],
};
`},
{
  mod: 'better-page-titles',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { titleSettings } from './config';

export const betterPageTitlesManifest: ModuleManifest = {
  id: 'better-page-titles',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureBetterPageTitlesName',
  descriptionKey: 'featureBetterPageTitlesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...titleSettings],
};
`},
{
  mod: 'tab-grouping',
  content: `import type { ModuleManifest } from '../../core/feature-contract';

export const tabGroupingManifest: ModuleManifest = {
  id: 'tab-grouping',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureTabGroupingName',
  descriptionKey: 'featureTabGroupingDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'background',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['url'],
  browserSupport: { chromium: true, firefox: false, safari: false },
  cleanupRequired: true,
  optionalPermissions: ['tabs', 'tabGroups'],
};
`},
{
  mod: 'role-finder',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { navigationSettings } from './config';

export const roleFinderManifest: ModuleManifest = {
  id: 'role-finder',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureRoleFinderName',
  descriptionKey: 'featureRoleFinderDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...navigationSettings],
};
`},
{
  mod: 'account-id-display',
  content: `import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { copyToolSettings } from './config';

export const accountIdDisplayManifest: ModuleManifest = {
  id: 'account-id-display',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureAccountIdDisplayName',
  descriptionKey: 'featureAccountIdDisplayDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [...copyToolSettings],
};
`}
];

for (const m of manifests) {
  const p = path.join('src/modules', m.mod, 'module.manifest.ts');
  fs.writeFileSync(p, m.content);
}
