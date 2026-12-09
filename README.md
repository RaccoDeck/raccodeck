# RaccoDeck

**One deck. Many tools.**

[![Build & Test](https://github.com/RaccoDeck/raccodeck/actions/workflows/ci.yml/badge.svg)](https://github.com/RaccoDeck/raccodeck/actions)
[![Supply Chain Security](https://github.com/RaccoDeck/raccodeck/actions/workflows/supply-chain.yml/badge.svg)](https://github.com/RaccoDeck/raccodeck/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-success.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)

**RaccoDeck is a work in progress.** Inspired by the spirit of Microsoft
PowerToys, it’s an open-source browser extension for the little things people
do every day in NetSuite. Testing is ongoing across Classic, Redwood, and Next.

Help build RaccoDeck by improving a tool you use, adding tests or docs, or
helping maintain a module you care about. Bug reports and pull requests are welcome.

It provides inspection, export, navigation, diagnostics, theme, and controlled
operation-specific workflows from one modular host. Modules can be enabled
separately so users keep only the tools they need.

The name connects our raccoon mascot with a deck of tools: curious inspection,
practical helpers, and several capabilities working together. RaccoDeck was
previously named NetSuite PowerToys; see [existing installations and backups](#existing-installations-and-backups)
for settings and installation compatibility.

GitHub is the project's home at [RaccoDeck/raccodeck](https://github.com/RaccoDeck/raccodeck).

The repository contains shareable source and user/contributor documentation;
see the [sharing policy](docs/SHARING_POLICY.md) and [release guide](docs/RELEASE.md).

## Get involved

Choose a module you use and see the [participation guide](docs/PARTICIPATE.md)
for how to test it, open a pull request, or help maintain it. Report bugs and
coordinate work in [GitHub Issues](https://github.com/RaccoDeck/raccodeck/issues).
Compatibility and live testing remain feature-specific.

---

## Overview

NetSuite administrators, consultants, accountants, and developers often end up
with multiple unmaintained extensions for field lookup, SuiteQL, navigation,
tables, and themes. That combination can cause native UI conflicts, broaden the
browser permission surface, and add unnecessary observers.

RaccoDeck consolidates these workflows with a modular architecture:

- MIT licensed, auditable, and without telemetry. Explicit tools may request data from the current NetSuite account.
- Lazy-loaded modules, so disabled features do not run on a page.
- Prefixed DOM markers, overlay ownership, and conflict checks for coexistence.
- Explicit Classic, Redwood, and Next page-context contracts, with verified behavior distinguished from unqualified declarations.

## Platform status

Chrome MV3 and Firefox MV2 share the same qualification target. Packaged-build smoke tests cover extension surfaces in both browsers; they do not certify every NetSuite feature. Existing modules remain experimental in the platform release lifecycle until reviewed ownership, documentation and build-bound evidence are available. See the [generated inventory](docs/PLATFORM_INVENTORY.md), [platform charter](docs/PLATFORM_CHARTER.md) and [qualification gates](docs/PLATFORM_QUALIFICATION.md).

The general Options sidebar offers **Automatic (browser), Français and English**. This changes RaccoDeck labels, not NetSuite's language or business formats. Translation coverage is being migrated by surface and feature family. Developer/UAT navigation is separated from everyday settings.

---

## Feature Catalog

The project contains modular features that can be enabled independently. The
extension Options page is the canonical catalog for activation and UI-mode
compatibility.

Selected capabilities include:

- Saved Search tools: field finder, result exports, Formula Library,
  SuiteScript export, and draft-aware split preview.
- Developer utilities: SuiteQL exploration, record and script inspection,
  Advanced PDF template linting, and workflow navigation.
- Administration: role-permission comparison, environment context, record
  diagnostics, controlled bulk tools, and local export history.
- Operational helpers: transaction journey mapping, system-notes filtering,
  inventory and BOM exploration, and data exports.
- Daily ergonomics: Command Center, Quick Actions, recent pages, fixed
  sublist headers/columns, focus mode, and color themes.

---

## Security, Safety, and Privacy

RaccoDeck does not communicate with analytics or tracking servers. Settings and
histories primarily stay in browser storage; explicit tools can read or change
NetSuite data and export user-selected information. Developer execution tools
require explicit activation and a user-initiated run action. See the privacy
and security policies for the data scope and operation-specific controls.

Features declare a risk level:

- `read`: display assistance, DOM navigation, and visual aids.
- `export`: client-side file generation.
- `write` or `destructive`: explicit activation and operation safeguards.

See [Privacy](PRIVACY.md), [Security](SECURITY.md), [Changelog](CHANGELOG.md),
and [browser support](docs/BROWSER_SUPPORT.md) for the publication and support
contracts.

---

## Installation and Local Development

### Prerequisites
- Node.js 20+ / 22+
- npm 10+

### Build from Source

```bash
# Clone the repository
git clone https://github.com/RaccoDeck/raccodeck.git
cd raccodeck

# Install dependencies
npm ci

# Build production bundles for Chrome & Firefox
npm run build:chrome
npm run build:firefox

# Run automated tests and quality checks
npm test
npm run lint
npm run scan:conflicts:check
```

### Load in Browser
- **Chrome / Chromium**: Navigate to `chrome://extensions/`, enable *Developer mode*, click *Load unpacked*, and select `.output/chrome-mv3`.
- **Firefox**: Navigate to `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on*, and select any file inside `.output/firefox-mv2`.

### Existing installations and backups

The rename preserves feature IDs, local storage keys, and runtime/DOM contracts.
New settings and saved-search-template exports use RaccoDeck names; their import
readers also accept the corresponding NetSuite PowerToys formats. The migration
does not require clearing settings. Historical release filenames and attribution
remain unchanged.

Keep the existing browser installation identity when updating. An unpacked
extension loaded from a different directory may receive a different ID and its
own storage; do not uninstall the old installation as a rename step. See the
[release guide](docs/RELEASE.md) for the identity and upgrade checks.

### Portable Chrome beta for colleagues

Use the separate [portable package workflow](docs/CHROME_PORTABLE_PACKAGE.md)
to produce a ready-to-load Chrome ZIP with an English guide and **all features
off on a fresh installation**. Standard build/store archives retain their normal
manifest defaults; they are not interchangeable with this opt-in package.
The [English recipient guide](docs/guides/CHROME_PORTABLE_GUIDE.md) needs no
development tools. Existing explicit settings remain intact during an update.

### Test the actual browser builds

See [browser qualification](docs/BROWSER_QUALIFICATION.md) for isolated Chrome/Firefox smoke tests, source and bundle fingerprints, and the limits of those tests. These tests do not use an authenticated account or a personal browser profile.

### Prepare a NetSuite Next UAT session

Rebuild the canonical Chrome artifact, then verify that it is MV3 and newer than its source inputs:

```powershell
npm.cmd run build:chrome
npm.cmd run uat:next:check
```

For an agreed UAT scenario, provide the path to a dedicated Chrome test user-data directory and the target URL to print a launch command for `.output/chrome-mv3`.

```powershell
npm.cmd run uat:next:check -- --user-data-dir "C:\Chrome-UAT" --url "https://ACCOUNT.app.netsuite.com/next/..."
```

See [documentation and UAT](docs/CONTRIBUTING_DOCS_AND_UAT.md) for feature-level qualification and planning tests that change NetSuite data.

---

## License and Credits

- Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.
- Project documentation, contribution guidance, and release information live in
  this repository. Third-party inspiration credits remain separate from
  RaccoDeck authorship; see [governance](GOVERNANCE.md).
- RaccoDeck is an independent community project and is not affiliated with or
  endorsed by Oracle or Microsoft. NetSuite is a trademark of Oracle and/or its
  affiliates.
