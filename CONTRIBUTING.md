# Contributing

Thanks for contributing to RaccoDeck.

## Getting started

Choose testing, contribution, or both through the [participation guide](docs/PARTICIPATE.md).
Code, tests, docs, translations, design and module creation are welcome.
Fork the repository and open a pull request from a focused branch. Use the
[participation guide](docs/PARTICIPATE.md#help-maintain-a-module) to propose an
ongoing maintenance role for a module you care about.

Pull requests run lint, compilation and unit tests on Ubuntu. The manually
triggered milestone qualification workflow runs the complete checks, four
browser/host builds, package validation and browser smoke tests, then invokes
Supply Chain. A passing pull request does not establish release readiness.

## Principles

1. One module = one focused behavior.
2. Keep runtime entries behind lazy definition loaders; static metadata discovery is eager.
3. DOM selectors should be resilient and localized.
4. All user-facing strings must use i18n keys.
5. Every module must clean up listeners, observers, timers, styles, and DOM.
6. Clean-room only: do not copy proprietary extension implementation code.
7. Credit implementation, contribution, maintenance, and inspiration as
   separate relationships; never infer one from another.

See `GOVERNANCE.md` for maintainer roles, clean-room policy, source-credit
expectations, and write-adjacent review requirements.

## Module checklist

- [ ] Add `src/modules/<module-id>/module.manifest.ts`.
- [ ] Add `src/modules/<module-id>/module.entry.ts`.
- [ ] Add `src/modules/<module-id>/module.definition.ts` with static metadata
      and lazy runtime loaders.
- [ ] Add `src/modules/<module-id>/module.contributors.ts` and reference only
      people or teams that actually contributed to or maintain RaccoDeck code.
- [ ] If applicable, add source-id-only clean-room references in
      `src/modules/<module-id>/module.inspirations.ts`.
- [ ] Add matching EN/FR keys with accessible labels and error messages.
- [ ] Add tests for parsing, generation, permissions, or DOM behavior.
- [ ] Document known NetSuite page assumptions.
- [ ] Declare shared anchors and return owned cleanup; test A+B coexistence and disabling A.
- [ ] Verify Chrome and Firefox builds and attach evidence for the actual supported page profiles.

Start with `npm.cmd run create:module -- --help` from the intended checkout and
the [contribution contract](docs/PLATFORM_CONTRACTS.md). The current generator
creates the definition, manifest, empty contributors list, scoped no-op entry,
README, test and fixture; it adds two locale keys per language. It checks
collisions before writing, then refreshes the three generated projections.
That refresh is sequential: a later failure does not roll back files already
written. Inspect the resulting diff before retrying; do not rerun over an
existing module or replace unrelated locale changes.

Use the [README outline](docs/templates/module/README.md) to document behavior,
integration, credits, validation and limits. Use the current scaffolder for code.

Import public contribution types and lifecycle helpers through
`src/platform/contracts`. `platform:boundaries` checks literal core-to-module
imports; it is not proof of all imports or runtime lazy loading.

## Definition of done

Run source checks first from the contribution checkout. A scaffold no-op passing
its lifecycle smoke test does not validate the later business behavior.

```powershell
npm.cmd run compile
npm.cmd run lint
npm.cmd run modules:check
npm.cmd run platform:check
npm.cmd run platform:boundaries
npm.cmd run platform:inventory:check
npm.cmd run anchors:catalog:check
npm.cmd run scan:conflicts:check
npm.cmd test
```

Before a release milestone, update both package version fields before the source
freeze. Browser/profile
variants of that freeze share the version; a later generation gets a new version.
Use a separate contribution checkout or explicit ignored output roots to preserve
existing installed builds. Default build/browser commands use `.output`.
Build Chrome and Firefox sequentially, then run their browser checks against the
matching output, source identity and profile. Keep raw evidence under `.local`.

Create ZIP packages only when requested. `package:check` rebuilds the full matrix;
it is not a read-only check of existing artifacts. `package:existing` checks and
packages existing fingerprinted builds without rebuilding. Neither command is
implicit permission to replace installed outputs or publish a release.

Write and destructive modules require security review before merge.
Stable promotion additionally requires the reviewed roles and exact evidence described in [platform qualification](docs/PLATFORM_QUALIFICATION.md). Passing unit tests or builds alone does not establish stable support.

## Credits and maintainership

The legacy manifest `author` field is a compatibility label, not sufficient
proof of original implementation authorship or current maintainership. New or
corrected credits should use a central governance profile and a module-scoped
relationship with evidence that maintainers can review.

Multiple contributors are supported. A contributor may also be the creator of
an independently credited inspiration source; keep both relationships and label
them separately. Do not add a person merely because their product has similar
behavior, and do not use a funding link as evidence of ownership.

If the appropriate person or current maintainer is unknown, leave the
attribution visibly incomplete and explain what evidence is missing. See
`docs/PLATFORM_CHARTER.md` and `docs/MAINTAINERS.md`.

## Packaging hygiene

Do not add local `.env*` files or private workbench material to tracked source
or distributable source packages. Keep credentials, test passwords, tokens, and
private audit notes in ignored local workspace paths or outside the checkout,
and do not print their contents in tests or logs.

`tests/packaging-hygiene.test.ts` checks the tracked file list for those package
exclusions without reading secret file contents.
