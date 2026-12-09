# Script Auto-Name

Script Auto-Name is an experimental, default-off **write** module for the Script record page. Its [lifecycle entry](./lifecycle-entry.ts) adds an English text button beside `#name`; clicking it writes both `#name` and `#scriptid` on the current unsaved form, then dispatches bubbling native-document `input` and `change` events for each field. It does not save the record or call a NetSuite API, but those field events can trigger opaque native form behavior.

## Generation and trigger

The local page predicate requires a parsed pathname exactly `/app/common/scripting/script.nl`; manifest route matching is separate. It reads `#scriptfile_display` when it has a value, otherwise the selected option of `select#scriptfile`/`[name=scriptfile]`. The final path component has a trailing `.js` removed. Prefixes `UE_`, `CS_`, `SU_`, `MR_`, `SS_`, `RL_`, `WA_`, `PL_`, `SDF_`, and `bundle_` map to fixed English type labels; remaining hyphen/underscore-separated words become title case. The generated ID is lowercase alphanumeric/underscore text prefixed `customscript_` and sliced to 40 characters. The display name has no corresponding length cap.

The button regenerates whenever names differ; a missing file name blocks that action, not button mounting. Display-field input/change and a `value`-attribute observer, or select change when there is no display field, generate only when Name is blank, so this automatic path can overwrite an already populated ID. Mounting requires Name, ID, and a Name container, not an ID cell. There is no initial fill. An unusable page URL or missing required mount node produces no button/action. There is no EN/FR runtime text or SVG, and no accessible status/busy/result announcement. The manifest declares Classic support, Redwood/Next `needs-uat`, and Chromium/Firefox/Safari; the definition remains experimental, while project security support records Safari as unsupported, so metadata is not qualification.

## Audited mutation boundary

Before a write, the module awaits [the central high-risk audit](../../core/storage/write-power-mode.ts) with action `apply-generated-script-names`, operation `recordTemplateApply`, current role context, and a SHA-256 hash of before/after field-pair data. The audit payload marks no backup; it does not store the raw field values. If durable intent creation fails, neither field is changed. Before changing fields it checks scope abort, URL, the exact field/select node identities, connectivity, source file name, and the captured before values. A changed target is finalized as blocked.

It writes Name first. If native Name events change the context, it finalizes an error before writing ID, leaving a real partial two-field update with no rollback. It does not revalidate a concurrent ID-value change on the same ID node after Name events, so that value can be overwritten. ID events can also have native side effects; completion means only the module re-read matching values in the still-current context, not that the record was saved. An exception or an audit-completion failure after DOM mutation can leave a durable nonterminal/unknown outcome while the form is already changed. The pending flag prevents overlapping generation within this mount, but no AbortSignal cancels a pending audit request.

The resolved lifecycle scope owns the button, file listeners and attribute observer. Direct mounting replaces a prior direct scope; an orchestrator-provided scope is owned by the orchestrator. Disable removes the active/context button and disposes only the retained direct scope. Review ID collisions/truncation, field validation, native event consequences, partial recovery, keyboard focus, screen readers, route/document replacement and concurrent user edits.

Tests read, not executed:

- [mount singleton, content-document placement and lifecycle disposal with an in-memory executor and replacement scopes](../../../tests/lifecycle-modules.test.ts)
- [mocked intent privacy, stale file guard, intent failure and two-field partial-event fixture](../../../tests/p1-central-high-risk-producers.test.ts)
- [central action/operation producer boundary fixture](../../../tests/high-risk-audit-producer-boundary.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. Its [declared inspiration](./module.inspirations.ts) names **NetSuite Utilities**; the [local source registry](../../core/source-credit-profiles.ts) carries an existing `verified` flag and names **Matt Bernstein**. This is credit, not authorship proof.
