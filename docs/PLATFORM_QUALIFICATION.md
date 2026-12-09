# Platform promotion and diagnostics

`ModuleDefinitionV1.status` is the release lifecycle, separate from the existing opt-in UI flag. Existing features remain experimental until their qualification is reviewed; this does not disable their existing functionality.

## Structural checks versus release qualification

- `npm run platform:inventory` regenerates the source inventory; `platform:inventory:check` detects drift in CI.
- `npm run platform:check` verifies every feature declared stable. Experimental work can proceed without inventing attribution or UAT evidence.
- `npm run release:readiness -- --evidence reviewed-evidence.json` additionally requires stable features, active path ownership and a reviewed private security contact. It intentionally fails while these prerequisites are absent.

An evidence file contains `build` and `evidence` using the contracts in `src/platform/qualification/evidence.ts`. Each record identifies the exact feature, browser version, source fingerprint, browser bundle fingerprint, page profile, scenario, execution environment, result and sanitized artifact. A later failure supersedes an earlier pass. Unit fixtures never certify NetSuite UAT. Chrome evidence never certifies Firefox. Browser smoke reports document their limited scope and are not blanket feature qualification.

Stable modules declare only the page profiles they actually qualify in `validation.pageProfiles`; the gate does not infer coverage for undeclared profiles. DOM modules must name at least one NetSuite business-page profile (the internal `extension-surfaces` profile is insufficient) and include page operation, cleanup and coexistence. Promotion also requires a reviewed implementation author, a distinct primary and backup maintainer (a reviewed domain backup is supported by the validator), and module documentation. A maintainer change must not remove historical implementation credit.

For CODEOWNERS only, the platform checker combines existing valid module-maintainer
identities with separately validated repository-review identities. A project-controlled
reviewer is pending, as documented in [MAINTAINERS](MAINTAINERS.md#current-state).
The empty declaration and comment-only CODEOWNERS intentionally block release readiness. Invalid or
duplicate repository declarations contribute no identities. This source check does
not verify hosted permissions, branch protection or required-review enforcement.
Repository review assigns no module author, primary or backup and never supplies
stable-readiness evidence. Stable promotion and the private reporting contact remain
separate release requirements; no module is promoted by the local rule.

The future `config/security-contact.json` must have `schemaVersion: 1`, `reviewStatus: "verified"`, `acceptanceStatus: "accepted"`, a valid credential-free `endpoint` (HTTPS private reporting form or plain mailto address), a verified person or team `ownerProfileId`, and nonempty review `evidence`. This file is deliberately not created with a fictitious contact. Verify endpoint privacy and owner acceptance before configuring it and updating SECURITY.md.

## Local runtime and anchor diagnostics

Page Diagnostics now includes a platform panel. It distinguishes the user's enabled preference from ready, starting, running, not applicable, blocked and error states. Features may report anchor availability through their owning lifecycle scope; callbacks from disposed scopes cannot overwrite current status. Legacy running status means an active runtime hook, not proof that every injected control is functioning.

The safe export allowlists page classification, capability status, anchor identifiers and effective feature states. It excludes URLs, account identifiers, DOM attributes, field values and exception text. Existing diagnostic tools have their own output; this guarantee applies to the new **safe platform diagnostics** export only.

## Budgets

All qualified builds enforce `config/platform-bundle-budgets.json`. The initial limits have explicit migration headroom relative to measured production pilot bundles. They prevent regressions such as accidentally importing all content modules into the background. They are **size budgets**, not startup, CPU, observer or memory qualification; representative cross-feature runtime measurements remain necessary before setting those limits.

The shared-chunk checkpoint follows the largest shared artifact across extension pages and the ESM content runtime, independent of Rollup's generated chunk names. Renaming or merging the former i18n chunk cannot evade this limit.

## Remaining release work

Do not promote all existing modules by changing a flag. Review attribution with original authors, obtain maintainer acceptance, fill meaningful READMEs, migrate feature families onto shared contracts, and attach the required Chrome/Firefox and Classic/Redwood/Next executions. Native browser panel controls, permissions prompts, extension updates and authenticated NetSuite flows need additional scenarios beyond the current internal-page smoke suite. NetSuite writes retain a separately approved UAT plan.
