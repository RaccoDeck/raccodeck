# Module Guidelines

Modules are the public extension surface. Keep them small enough that a
contributor can own one module without understanding the full platform.

Start with [contributing](../CONTRIBUTING.md) and the [security policy](../SECURITY.md).
The feature definition and actual runtime contracts are the source of truth
for behavior and integration.

## Required files

Start with `npm.cmd run create:module -- --help` from the intended checkout.
Follow the [contribution contract](PLATFORM_CONTRACTS.md#create-a-contribution)
for the full command. The generator requires a new lowercase kebab-case ID and
nonempty names and descriptions in both English and French.

```text
src/modules/<module-id>/
  module.definition.ts
  module.manifest.ts
  module.contributors.ts
  module.entry.ts
  README.md
tests/<module-id>.test.ts
tests/fixtures/<module-id>.html
```

It also adds two keys per language to the existing EN/FR dictionaries. The CLI
then refreshes module projections, platform inventory and anchor catalog in
that order. Review those generated diffs; do not edit the catalog lists by hand.
The initial entry does nothing, is disabled by default and remains experimental.
Its fixture and lifecycle smoke test do not establish behavior or browser support.

`module.definition.ts` is required for discovery. Keep metadata static and
runtime entries behind lazy loaders. Complete the generated README with actual
behavior and limits. The [documentation outline](templates/module/README.md)
is supplementary; use the current scaffolder to generate the required code.

## Contribution imports

In module files, import `ModuleManifest`, `ContributorProfile`, `defineModule`
and `defineLifecycle` from `../../platform/contracts`. The source-credit type
remains at `../../core/source-credit-contract`. Reuse shared services instead of
importing another feature's runtime entry. Shared core code must not import
feature implementations or definitions.

`npm.cmd run platform:boundaries` inspects literal static imports, reexports
and dynamic imports from TypeScript files under `src/core` into `src/modules`.
It does not check every module-to-module dependency, computed import or runtime
loading behavior. Keep compilation, discovery/lazy-loader tests and behavior
checks in the contribution's validation scope.

## Manifest requirements

`module.manifest.ts` must declare:

- `id`, `version`, `author`, and `license`;
- i18n keys for name, description, and category;
- `runtime`: `content`, `background`, or `both`;
- `riskLevel`: `read`, `export`, `write`, `destructive`, `debug`, or `session`;
- `netSuiteApis`: DOM, URL, page-context, `N/*`, or `nlapi` dependencies;
- `browserSupport`;
- `uiSupport` for Classic, Redwood, and Next when UI compatibility is relevant;
- `requiredUiCapabilities` for every capability used through `NetSuiteUiAdapter`;
- `defaultEnabled`;
- `cleanupRequired`;
- optional `contributors` profiles for credits, contact links, Git links, and sponsorship;
- optional `inspirations` source-id references for clean-room behavior inspiration;
- optional legacy `funding` links for contributor sponsorship;
- permissions and match patterns.

## Contributor credits and funding

Module credits are module-scoped. Prefer a sibling file named
`module.contributors.ts` in the module folder and import it from
`module.manifest.ts`:

```ts
import type { ContributorProfile } from '../../platform/contracts';

export const moduleContributors: ContributorProfile[] = [
  {
    name: 'Primary Author',
    role: 'Author',
    email: 'public@example.com',
    website: 'https://example.com',
    github: 'example',
    links: [{ label: 'Project page', type: 'website', url: 'https://example.com/project' }],
    funding: [{ platform: 'buy-me-a-coffee', label: 'Buy me a coffee', url: 'https://www.buymeacoffee.com/example' }],
  },
  {
    name: 'Co-maintainer',
    role: 'Maintainer',
    github: 'co-maintainer',
  },
];
```

The names and URLs above are fictional examples of the supported shape. Start
with the generator's empty list and add only verified relationships; do not copy
placeholder people into module credits. Authorship and accepted maintenance are
separate facts; see [CONTRIBUTING](../CONTRIBUTING.md#credits-and-maintainership).

Then declare the profiles in the manifest:

```ts
contributors: moduleContributors,
```

Multiple contributors are supported per feature. `author` remains required as a
short compatibility field, but Options renders the richer `contributors` data
when present. If `contributors` is omitted, the UI falls back to `author` plus
legacy manifest-level `funding`.

Module authors may add sponsorship links directly to their module manifest:

```ts
funding: [
  {
    platform: 'buy-me-a-coffee',
    label: 'Buy me a coffee',
    url: 'https://www.buymeacoffee.com/example',
  },
  {
    platform: 'github-sponsors',
    label: 'GitHub Sponsors',
    url: 'https://github.com/sponsors/example',
  },
],
```

Funding links are shown in the options page next to the module author and
license metadata. Contributor contact and funding URLs must be HTTPS; unsafe or
duplicate links are filtered before rendering. Email addresses are displayed as
plain text. Do not use funding metadata to hide licensing terms, telemetry,
affiliate redirects, or paid-only runtime behavior.

## Clean-room inspiration credits

RaccoDeck maintainers and third-party inspiration sources are separate. Use
`module.contributors.ts` only for people who maintain or contribute to
RaccoDeck code. If a module was inspired by an existing extension, userscript,
or historical workflow, add a sibling `module.inspirations.ts` that references
central source profiles by ID only:

```ts
import type { SourceCreditReference } from '../../core/source-credit-contract';

export const moduleInspirations: readonly SourceCreditReference[] = [
  { sourceId: 'netsuite-utils' },
  { sourceId: 'show-netsuite-field-ids' },
];
```

Then wire it in the manifest:

```ts
import { moduleInspirations } from './module.inspirations';

inspirations: moduleInspirations,
```

Do not put creator names, emails, funding URLs, Chrome Web Store URLs, or other
profile metadata in `module.inspirations.ts`. Add verified public profile data
once in `src/core/source-credit-profiles.ts` instead. Options renders these
references as `Inspired by` clean-room credits, not as RaccoDeck contributors.

Comparative study may include observing another tool's runtime behavior and the
way it interacts with NetSuite's native DOM. This is useful engineering input:
NetSuite often offers only a few viable documents, native identifiers, events,
or browser APIs for a given task. Record the resulting requirement, edge case,
or compatibility insight, then implement and validate it independently in
RaccoDeck. Identical use of an unavoidable native NetSuite selector or browser
primitive is acceptable; mechanically copying proprietary code,
extension-owned selectors or markup, CSS, strings, assets, layouts, or a
distinctive internal structure is not.

When that study materially influences the module, add the source profile even
if no code was reused. Public credits should make the lineage visible and give
the original creators a clear path to request corrections, receive support, or
join the module as contributors or maintainers.

## Entry requirements

New entries should use `defineLifecycle` from `../../platform/contracts`.
Return owned cleanup from its `enable` and `page` hooks; the runtime adds that
cleanup to the owning `context.scope`, including cleanup returned after the
scope was disposed. Use the supplied `uiAdapter` to resolve the current content
document and capabilities. Keep per-page DOM state inside the owning lifecycle.

`action` and `renderPanel` are forwarded hooks; they must manage their own
cancellation and resources through the provided contracts. Existing `FeatureEntry`
hooks remain supported during migration. Whatever entry style is used, disabling
the module must release its listeners, timers, observers, styles and DOM without
removing another feature's work.

## UI, accessibility, and localization

- User-visible strings added to extension UI should use `t(key, fallback)` from
  `src/ui/i18n.ts`, or include a short documented exception when the string is
  generated test/debug output.
- Add the key to both `public/_locales/en/messages.json` and
  `public/_locales/fr/messages.json`; feature `nameKey` and `descriptionKey`
  must exist in both locales.
- Tables rendered by modules should use `createDataTable()` or equivalent DOM
  construction with `th scope="col"` and a caption when context is not obvious.
- Buttons and icon-only controls need an accessible name. Dynamic status text
  should use `createStatusRegion()` or equivalent `role="status"` with polite
  live-region attributes.
- Status and metadata badges must use the compact rectangular Redwood language
  provided by `createSemanticBadge()`. Do not introduce generic rounded pills;
  keep a visible text label so color is never the only signal.
- Compact icon-only action rails are controls, not status badges. They may use
  standalone SVG buttons when every action has a tooltip, an accessible name,
  a visible focus state, and a distinct icon; do not wrap those icons in pills.
- Extension-owned interface icons must be CSP-safe SVGs, preferably through
  `createSvgIcon()`. Do not use emoji or Unicode characters as interface icons;
  reserve ordinary characters for actual textual content.
- Use compact Redwood-style switches for extension feature toggles, bulk module
  switches, feature-activation controls, and boolean module settings. Keep
  native checkboxes for dense row selection, filter chips, or forms where browser
  checkbox semantics are clearer.
- Repeated or decorative animation and scroll effects should respect
  `prefersReducedMotion()`.

## Evidence-backed behavior

- Missing values must remain unknown. Do not insert sample payloads, stock levels,
  durations, HTTP success codes or healthy/active states into production readers.
  Empty, unsupported, unavailable and partially read data are distinct outcomes.
- Keep marketing names, export metadata and controls proportional to the actual
  implementation. A local clipboard plus a blank sheet is not Google Sheets
  streaming; omitted record values do not make metadata PII-safe; visible direct
  BOM members do not establish recursive explosion or inventory availability.
- Assert actual success after asynchronous work, not after dispatch. Bound waits,
  own their lifecycle, reject stale targets and serialize competing clipboard
  writes. Preserve disabled state through translations after invalidation.
- A new write-capable control inside an old read module still requires the full
  write architecture. Do not hide it behind a risk label or a test-only receiver.
- Derive names and data from native evidence, excluding injected controls. Test
  exact values and failure behavior, not only the presence of a label or stylesheet.
- UI declarations describe demonstrated page/content profiles. Retain historical
  evidence with its date/scope, and do not extend an embedded Classic pass to JET.

## Performance and scaling

- Keep content and background startup paths lean. Do not eagerly import
  contributor/source metadata, demo data, or large module-only helpers unless
  the module is actively loaded.
- Qualified builds enforce `config/platform-bundle-budgets.json`; do not raise
  a threshold to fit an iteration. Measure the actual output being qualified,
  especially when keeping an installed development build separate under `.output`.
- Production JSON modules use default imports. Build-only Vite settings avoid
  unused per-key named exports and retain its automatic large-JSON representation.
  This also applies to the secondary ESM runtime; serve behavior is unchanged.
  Preserve complete EN/FR dictionaries and native browser locale resources.
- Keep the feature registry assembled from domain-oriented slices and shared
  helper files. Avoid growing a single large registry or UI hub file when a
  scoped module or helper would be clearer.

## How to contribute a module

1. Add a short design rationale in the issue or PR. Comparative DOM research is
   welcome, but do not copy third-party code, extension-owned selectors or
   markup, assets, telemetry, CDN usage, or network behavior. Shared native
   NetSuite selectors and unavoidable platform patterns may be reimplemented.
2. Keep implementation provenance and private research outside the public
   repository.
3. Create `src/modules/<module-id>/module.manifest.ts` with
   `defaultEnabled: false`. A default-on exception is not permitted without an
   explicit user-approved decision and dedicated activation tests.
4. If the module must run inside NetSuite form iframes, declare
   `frameSupport: "all"` and document the target page. The default is top-frame
   only so navigation panels, history, and global shortcuts do not duplicate
   inside embedded forms.
5. Implement `module.entry.ts` with a narrow lifecycle. Shared observers must go
   through `observer-bus`; injected UI should be removable through `onDisable`.
   Use platform names consistently: `get`/`is`/`has` for pure reads,
   `create` for factories, `append` for parent-owned DOM insertion, `ensure` for
   idempotent setup, and `install` only when an explicit cleanup is available.
   Generic names (`copyText`, `appendCopyButton`, `escapeCsv`, `escapeMarkdown`,
   `isVisible`) belong to `src/core`; feature-specific variants must include the
   domain in their name (for example, `renderPageIndexRows`).
6. Add at least one local fixture under `tests/fixtures/` and a Vitest case that
   proves idempotency, cleanup, and no write/destructive behavior.
7. Add focused local tests before marking the module implemented.
8. Update the module README and regenerate the platform inventory and module
   guides so declared capabilities and documentation remain in sync.
9. Run `npm.cmd run compile`, `npm.cmd test`, `npm.cmd run build:chrome`,
   `npm.cmd run build:firefox`, and `npm.cmd run audit:ci`.

## Safety

- Use `observer-bus` instead of creating module-specific global observers.
- Use `ui-kit` Shadow DOM helpers for injected panels.
- Use `overlay-layer-manager` for portals, panels, and modals. Do not introduce
  numeric z-index values outside the shared semantic scale; ordinary extension
  UI must remain at or below 99.
- Scope injected CSS under an owned `nsp-` host/attribute or a Shadow DOM root.
  Bare element selectors such as `table`, `td`, `th`, `button`, or `label` are
  not allowed in injected styles. Sample/template CSS in source files must be
  scoped too when source scanners can interpret it as extension CSS.
- Use `NetSuiteUiAdapter` before writing direct field or sublist selectors.
  Do not independently discover embedded Classic documents from feature code.
- Use `page-bridge` only for narrowly scoped page-context operations.
- Do not add write or destructive behavior to a read/export module.
- ADR: any module capable of changing NetSuite page state, triggering NetSuite
  field-change/slaving behavior, relaxing mandatory or disabled fields, calling
  write-capable `N/*` or `nlapi*` APIs, writing files, running debug code, or
  automating session/browser state must be classified as `write`,
  `destructive`, `debug`, or `session`. `export` is not valid for ephemeral form
  mutation even when the record is not submitted.
- Do not install persistent page-bridge handlers. Page-context reads and writes
  must use typed one-shot MAIN-world operations with strict NetSuite HTTPS host,
  schema, operation, correlation, timeout, and cleanup validation. Prefer
  `userScripts` on Chrome; use the reviewed Firefox one-shot fallback only from
  an explicit action in an enabled feature.
  High-risk features require an acknowledgement only when moving off→on; their
  explicit actions do not add typed risk-approval phrases. Targeted
  destructive and technical continuity/recoverability guards remain allowed.
- Do not add persistent page-context handlers, DOM-carried secrets, generic
  runners, ad hoc `postMessage` bridges, or web-accessible execution scripts.
- Feature modules must not call `browser.scripting` or add programmatic bundle
  injection. The sole exception is the reviewed Chrome core recovery path on
  extension install/update: exact packaged `content-scripts/content.js`,
  isolated world, revalidated selected-profile NetSuite tabs, and no function,
  code string, remote resource, or host-page reload.
- Treat SuiteRunner mutation detection as a static hint only. The UI and audit
  wording must not imply that static API detection proves a snippet is safe or
  creates a second execution-approval boundary.
- Do not copy code from proprietary extensions.
- Treat userscripts as functional references only. Do not migrate
  Tampermonkey grants, `GM_xmlhttpRequest`, external upload/telemetry,
  CDN-loaded editors, or automatic NetSuite POST/write behavior without a
  separate security and license review.
- Keep sponsor/funding links declarative in the manifest only. Runtime donation
  popups, affiliate redirects, telemetry-based funding, or gated module behavior
  are not accepted in open-source modules.

## UI mode compatibility

NetSuite has Classic, Redwood, and Next UI shells. A feature manifest must state
its support for all three modes when it depends on UI structure. Use
`supported`, `limited`, `not-applicable`, `blocked`, or `needs-uat`; do not
equate a shared selector with verified support. Next behavior must be backed by
a fixture or live read-only UAT evidence rather than inferred from Redwood.

DOM features must declare their `requiredUiCapabilities` and obtain their
document, field collection, sublist collection, and route lifecycle behavior
through `NetSuiteUiAdapter`. The orchestrator evaluates these declarations
before lifecycle hooks run. Unknown shells and missing capabilities fail closed.
Features that do not depend on NetSuite UI structure may use an empty capability
list and share one implementation across all shells.

During legacy migration, the registry infers `content-document` for a manifest
that declares the `dom` API but omits `requiredUiCapabilities`. This is a
fail-closed compatibility baseline, not a substitute for an explicit capability
declaration in new or materially changed DOM modules.

## Versioned module settings

Keep the current settings schema exclusively in `module.manifest.ts`. When a
released field must be copied, renamed, or receive a newly introduced default,
declare an adjacent, immutable migration chain in
`module.definition.ts.settings`. Do not duplicate field types, select values or
defaults in the migration contract.

See [Module settings versioning](./MODULE_SETTINGS_VERSIONING.md) for operation
semantics, failure isolation, storage behavior and the contributor checklist.

For DOM parsing modules, add representative fixtures for each claimed Classic,
Redwood and Next page/content profile under `tests/fixtures/`. Include replaced
iframes and delayed content when relevant; do not infer Next support from Redwood.
Keep selectors centralized in `src/core/netsuite/`
when they describe common NetSuite concepts such as fields, sublists, records,
roles, environments, or page types.

## Definition of done

Use the [contributor validation sequence](../CONTRIBUTING.md#definition-of-done).
Follow the release version and output policy documented there; preserve
existing installed builds while qualifying a contribution.

- `npm.cmd run compile`
- `npm.cmd test`
- `npm.cmd run build:chrome`
- `npm.cmd run build:firefox`
- `npm.cmd run scan:conflicts:check`
- Module can be disabled without leaving DOM or listener residue.
- Fixtures or recorded UAT evidence cover every UI mode marked `supported` when
  the module reads NetSuite UI structure.
