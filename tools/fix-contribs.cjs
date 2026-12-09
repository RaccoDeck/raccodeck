const fs = require('fs');

const features = [
  'coloured-field-groups',
  'fixed-sublist-column',
  'fixed-tabs',
  'smaller-dropdown-options',
  'smaller-navigation-options',
  'smaller-sublist-headers'
];

for (const feature of features) {
  const content = `import type { ContributorProfile } from '../../core/feature-contract';

export const moduleContributors: ContributorProfile[] = [
  {
    name: 'RaccoDeck maintainers',
    role: 'Maintainers',
  },
];
`;
  fs.writeFileSync('src/modules/' + feature + '/module.contributors.ts', content);
}
