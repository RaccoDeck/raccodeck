# Field Option Inspector

## Existing journeys

- The Command Center panel inspects visible field metadata and native select or
  multiselect options; it supports filtering, temporary field location/highlight
  and manual clipboard exports.
- The inline Saved Search Field Finder includes manual **draft editing**:
  selecting fields, adding result columns, removing occurrences and removing
  results below the current row. Related field options are loaded on demand.
  These are not read-only operations just because the search is not saved.

The feature keeps its existing ID and user settings. Credits and source lineage
are in the canonical definition/manifest references; this document does not
establish new authorship or maintainers.

## Activation boundary

Permission to inspect is separate from permission to edit. This
module remains the owner of both surfaces and is conservatively **write-risk**,
default-off and needs-UAT. Existing explicit preferences remain unchanged.
Editing additionally requires the new **Saved Search Draft Editing** feature,
also default-off, with its normal activation acknowledgement. An old inspector
toggle is never migrated into editor permission. Inspection, copying and locating
fields do not need this additional permission.

The Finder's initial footer states draft-editing prerequisites; it does not
report whether the option is off or whether the native draft is ready to edit.
Filtering and reopening preserve the latest action outcome message.

For technical UAT, the owned Finder host exposes finite
`data-nsp-related-remove-*` observations: stage, phase, finish, refusal, receiver
and audit. They distinguish an unobserved return from a validated unknown result;
they contain no field values or native private state and grant no authority.
Closing the Finder retains its last observed snapshot and suppresses late writes.
Equal restored rows alone do not certify a removal, and a finalized local audit
does not mean that the search was saved on the server.

Escape dismisses an open Finder from its own controls or its bound native field,
including a query with no matching fields. Shared overlay ownership gives higher
panels priority; closing releases that ownership without changing native values.
Related loading and row-selection rerenders retain focus on the equivalent owned
row control. Explicit Close/Escape returns to the current native input only when
focus still belongs to this Finder. Outside clicks, peer focus, native handoff,
target replacement and disposal do not force that return. These guards do not
broaden Escape ownership to unrelated native controls.

All editor gestures use a typed snapshot/apply service with a durable local audit
intent, exact content target checks, receiver-side authorization and bounded
native draft hashes. The receiver never saves the search. Native selection may
be delegated rather than observed complete; partial/unverifiable outcomes stop
batch processing and require native draft review. Related values must be verified
against the native fetched catalogue, not trusted from a caller label.

Finder failures can include a bounded technical stage code alongside the normal
outcome. This identifies where verification stopped, not why or whether a feature
should be enabled. Partial, unknown and delegated outcomes retain their native
draft-review guidance; raw errors and draft data are not displayed as diagnostics.

Unsupported native machine structures fail closed. The value hash is not an
atomic cross-world object identity: a same-ID identical clone replaced after
dispatch remains a limitation. No claim of authenticated write UAT is made.

Confirmed Results additions can retain a local occurrence certificate when the
native committed row exposes an unambiguous row ID/line/UUID and field cell.
The SDK receipt supplies the actual requested field and full Results revision;
a bare Related label such as `Date` never establishes field identity. Removing
that occurrence keeps the original receipt revision through snapshot and apply.
Any intervening SDK line change blocks removal. Revoked receipts publish no
occurrence and cannot fall back to a same-label standard field.

One bounded service-owned observer starts before transport and audit waits and
drains queued records synchronously at use boundaries. This narrow exception to
the discovery observer bus is necessary because its API cannot drain records.
It expires after five minutes, is replaced by the next insertion, and disconnects
on failure, revocation, consumption or owner/runtime cleanup. Hiding the Finder
retains it. The target committed slot must have exactly one observed row/cell
incarnation; replacement, edits, reinsertions and reorderings fail closed. Native
editor/prototype rows without a committed row ID are excluded. Original other
rows may rebuild until correlation; the final row references are then sealed.
Positively marked owned badges and visual class/style/highlight annotations do
not become field values or invalidate the native certificate.

Receipt-bound removal uses bounded string phases on the existing operation-owned
revocation probe. They are correlation and continuity checks, not credentials or
a hostile-page security boundary. The receiver rechecks native row/cell owners
and the full SDK revision after callbacks and immediately before deleting.
The expected own removal consumes the certificate once; unknown outcomes never
trigger a retry. The underlying SDK contract remains a value snapshot, not proof
of SDK object incarnation across separate receiver invocations.

The native-shaped source fixtures cover Related add/reopen/removal and full
original-row reconstruction inside the same form/table, plus stale identities,
callback changes and cleanup. Replacing the form/table, ambiguous target-slot
reconstruction and unsupported editor shapes remain conservative refusals.
Silent programmatic value edit-and-restore without observable DOM/event changes
cannot be detected. These source checks do not qualify this correction in the
installed extension, Firefox realms or authenticated NetSuite removal.

## Ownership and testing

Receipt diagnostics use bounded, allowlisted stages in the existing Finder status:
observer/receipt/native-row eligibility, content confirmation, first sticky
revocation and inspector pruning. They do not identify separate mapping/rendering
phases or prove the native cause of a missing remover. A new accepted operation
clears the prior diagnostic; stable listener callbacks are released on retirement.

Related negative ownership is scoped to the current document/root, table and
route lifetime. Its retained route identity is hashed in memory and not exported.
A fresh current own non-Related receipt clears only its exact table/line; missing
or stale receipts cannot clear quarantine. Ambiguous external same-label reuse
remains a refusal. No diagnostic grants mutation authority, reattests a stale
receipt or permits an automatic retry.

The canonical option reader, types and Markdown serializer now live in
`src/core/netsuite/field-options.ts`, used directly by this owner, Saved Search
Exporter and Multiselect Toolkit. Source priority remains serialized dropdown
data, then DOM rows, then native selects. The 500-field/2,000-option limits,
observed option count and captured selection count remain distinct.
Field Finder reuses the same bounded JSON/text helpers; its state, related-field
fetching, highlights and audited draft operations remain owned by this module.
Compatibility reexports do not grant permission to edit. The option reader's
legacy visibility/sensitivity policy and caller-provided URL remain unchanged;
it does not certify exhaustive or sanitized account data.

All Finder controls, their native action wrappers/separators and asynchronous
continuations must belong to the feature lifetime. Removing a DOM node alone
does not make a retained click handler safe. Closing a palette invalidates its
pending work; disabling also prevents queued DOM reconciliation from remounting.
Inspection highlights must not clear Field Highlighter's markers or inline
styles. No operation can undo a native write already dispatched before closure.

Run `tests/field-option-inspector.test.ts` for reader/action and lifecycle
regressions. `tools/browser-field-option-lifecycle.mjs chrome|firefox` uses the
real source entrypoints on synthetic localhost DOM with a refusing write
transport. This demonstrates UI cleanup/coexistence, not installed content-script
execution, NetSuite native editing, permissions or account UAT. Existing shell
support declarations are not upgraded by these checks.

The 0.4.156 Criteria-grid regression repairs conditional Shadow host selectors.
The source-browser fixture checks computed column tracks, readable label widths,
viewport bounds and header hit-testing at desktop/narrow widths in both engines.
Repeated DOM-click Results cycles test local lifecycle only: native NetSuite
toolbar stacking and the reported magnifier freeze still require live re-UAT.
