# Contributor Sponsorship

RaccoDeck should make contributor ownership visible without turning
the extension into a closed marketplace. Each module manifest can expose one or
more funding links for the author or maintainer of that module.

Credits are feature-scoped and may list multiple contributors. Prefer a
`module.contributors.ts` file beside each module:

```ts
import type { ContributorProfile } from '../../core/feature-contract';

export const moduleContributors: ContributorProfile[] = [
  {
    name: 'Primary Author',
    role: 'Author',
    website: 'https://example.com',
    github: 'example',
    funding: [
      { platform: 'buy-me-a-coffee', label: 'Buy me a coffee', url: 'https://www.buymeacoffee.com/example' },
    ],
  },
  {
    name: 'Co-maintainer',
    role: 'Maintainer',
    git: 'https://github.com/example/module',
  },
];
```

The module manifest then imports that list and exposes it through
`contributors`. The older manifest-level `funding` field remains supported as a
fallback for modules that have not moved to contributor profiles.

## Supported examples

- Buy Me a Coffee: `https://www.buymeacoffee.com/<handle>`
- GitHub Sponsors: `https://github.com/sponsors/<handle>`
- Ko-fi: `https://ko-fi.com/<handle>`
- Open Collective: `https://opencollective.com/<project>`
- Patreon: `https://www.patreon.com/<handle>`
- Polar: `https://polar.sh/<handle>`
- Custom HTTPS project page

## Manifest field

```ts
contributors: moduleContributors,

funding: [
  {
    platform: 'buy-me-a-coffee',
    label: 'Buy me a coffee',
    url: 'https://www.buymeacoffee.com/example',
  },
],
```

`label` is the text shown in the options UI. `platform` is optional metadata for
future filtering or badges. `url` must be HTTPS; the options UI filters unsafe
or duplicate links before rendering them.

## Policy

- Funding links are optional and module-scoped.
- Multiple contributors can be credited on the same module.
- Contact and funding URLs must be HTTPS; unsafe links are filtered by Options.
- Public email addresses are displayed as plain text, not as executable links.
- Funding links do not change the module license.
- Funding links must not gate open-source functionality at runtime.
- Proprietary snippets or copied third-party code are not acceptable simply
  because a funding link is present.
- Modules with paid external services must disclose that dependency in their
  README and manifest settings.
