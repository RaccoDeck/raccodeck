# Release Guide

Build release candidates from a clean checkout and verify the package metadata,
tests, and production browser build before publishing. Do not include local
research, user data, screenshots, credentials, or internal test evidence in a
public release.

## Installation and format compatibility

Preserve the browser extension's installed identity and signing lineage when
updating its public name. Do not generate a replacement key or Firefox add-on ID
solely for branding. For unpacked development builds, moving the loading path
can affect Chromium's ID; verify the existing installation path, ID and access to
its settings before replacing a checkout. A new ID does not inherit the old
installation's storage. Keep the original installed extension until continuity
has been established.

The compatibility boundary is deliberate: existing `nsp` storage/DOM namespaces,
wire identifiers, and stable feature IDs remain. New settings exports use
`product: raccodeck`, and saved-search templates use
`format: raccodeck-saved-search-templates`; importers retain the previous product
and format at schema/version 1. Check both old and new imports with the candidate.
Retain required third-party attribution. Preserve checksums and source/build
identities when reporting a previously qualified artifact.

GitHub hosts the project documentation. Store submission, Git pushes and release
publication require the release maintainers' approval.

## Freeze, build, test, then package the same files

1. Complete compilation, tests, coverage, source hygiene, boundary checks and generated inventory checks. Review the changelog, risk changes, owners and dependencies.
2. Run `npm run build:matrix` and `npm run build:verify`. The four browser/host outputs receive source fingerprints, versions and build identities; size budgets are blocking.
3. Run both browser smoke suites in production and internal-staging (see [browser qualification](BROWSER_QUALIFICATION.md)). Complete the feature/page-profile UAT required for the candidate. NetSuite writes require their own approved plan.
4. Record reviewed, sanitized evidence outside `src`, `public` and other compiled inputs. Link the exact source and browser-bundle fingerprints, not merely a commit title or a passing unit test.
5. Run `npm run release:readiness -- --evidence PATH_TO_REVIEWED_EVIDENCE.json`. It must pass before declaring a stable public release. An active primary and backup, historical attribution, meaningful module documentation and a verified private security channel are mandatory.
6. Run `npm run package:existing`. This verifies that all four output identities still match the source tree, then packages and validates those existing outputs **without rebuilding them**. Rebuilding changes the bundle identity and invalidates prior bundle-specific evidence.
7. Review the publication assets and limitations, then obtain approval to push/tag/upload. None of the local scripts publishes anything.

`npm run package:check` remains a convenient build-and-package command for development and CI. It must run **before**, not after, collecting final browser evidence. Source changes after qualification require rebuilding and retesting.

## Current release blockers

The platform inventory currently contains no stable-qualified modules. Public maintainer assignments and a private security reporting channel remain unconfirmed. Existing browser smoke tests cover extension documents and locale behavior, not native sidebar controls, permission prompts, upgrade flows or all authenticated NetSuite operations. Do not present these remaining requirements as completed.

See [platform qualification](PLATFORM_QUALIFICATION.md), the project README and the Chrome Web Store metadata document for the detailed contracts.
