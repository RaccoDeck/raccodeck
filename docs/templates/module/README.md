# Module documentation outline

Create new modules with `npm.cmd run create:module -- --help` from the intended
checkout; see the [contribution contract](../../PLATFORM_CONTRACTS.md). Expand
the generated module README using the topics below.

The current scaffolder owns the definition, lazy loader, scoped lifecycle and
initial smoke test. This outline supplements its generated README.

## Purpose and status

Describe the behavior actually implemented, the exact feature ID and its target
pages. Separate examples from account data. State experimental status, default
activation and what remains unimplemented or unverified.

## Integration and safety

Record capabilities, shared anchors/services, settings, data collected or stored,
exports and any native operation. Explain cancellation, stale targets, cleanup
and coexistence. A generated no-op starts at read risk; reclassify and review
any later write, debug, destructive or session behavior.

## Credits

List verified implementation authors, contributors and accepted maintainers as
separate relationships. Describe the evidence and any missing attribution.
Unknown ownership stays unassigned; example names must never become credits.
Keep independently identified inspiration and lineage separate. Public contact
and funding links are optional and declarative, not proof of ownership.

## Validation and limits

Link relevant tests and their dated results, then distinguish source inspection,
unit fixtures, synthetic browser checks and authenticated NetSuite UAT.
Record Chrome/Firefox versions and source/build identities for actual executions.
For DOM features, cover each claimed Classic/Redwood/Next page/content profile,
navigation, replaced iframes, cleanup and coexistence as applicable. A blank
fixture or scaffold smoke test establishes none of those claims.

Use [platform qualification](../../PLATFORM_QUALIFICATION.md) for the evidence
contract. The generated [UAT matrix](../../UAT_MATRIX.md) tracks documentation
coverage; it is not an execution ledger. Keep raw account evidence local and
publish only reviewed, sanitized results tied to the actual source and build.
