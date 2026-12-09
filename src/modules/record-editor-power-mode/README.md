# Record Editor Power Mode

Record Editor Power Mode is a default-off Workbench editor for bounded current-record updates. It reads a record-object snapshot and lets the user prepare body-field, sublist, template, JSON, and disposable-delete operations. Explicit writes use the captured `recordEditorScopedWrite` domain after durable audit intent. Applying an operation can persist a record change or delete the current record; preparing a draft or displaying a review does not write to NetSuite.

## Activation, scope, and editor flows

The module requires the **Command Palette** and opens in the Workbench. It reads a bounded current-record snapshot with up to 250 body fields, 40 fields per sublist, and 100 requested sublist lines. The panel can refresh that snapshot after operations. Fields absent from the bounded snapshot cannot be selected by the record-object draft parser, so the panel is not an account-wide record editor.

Users can prepare a local value template, a body-field JSON object, or a sublist batch. Templates are saved locally before later application; saving a template does not modify NetSuite. Reviewing JSON changes marks a client-side draft as reviewed; it does not validate business rules or persist the values. Applying a template, reviewed JSON, or sublist batch builds typed record write operations with current record type, ID, field/sublist identifiers, line, before value, and after value. Scoped disposable deletion binds the captured marker and its field to the original owner; the receiver rechecks the marker before its native invocation. Visible native Delete delegation is a separate flow.

Before a write, the panel records a high-risk intent containing hashed payload evidence and calls the scoped main-world runner using its captured owner, lease, sequence and target. Body operations use persistent `N/record.submitFields` or `nlapiSubmitField`; sublists use `N/record.load`, `setSublistValue`, and save or nlapi APIs. Values normalize to strings, with `enableSourcing: false` plus `ignoreMandatoryFields: true` on the 2.x path; these are not native-page drafts. Intent storage failure blocks the operation. Template, batch and JSON writes run sequentially, can persist partial results without rollback, and Cancel draft does not abort an in-flight action. API fallback is available only when a capability is verified absent before invocation, never after an ambiguous or failed mutation. Fresh persisted reads are required to confirm supported native effects; missing persistence evidence remains unknown. Completion surfaces rejected terminal audit persistence while retaining the known operation result. Audit hashes and status are not a restorable backup: the documented safeguard is `not-created` backup state. Type conversion, field permissions, mandatory values, sublist validation and server-side record rules remain receiver/NetSuite behavior.

The panel can delegate exact visible native View, Edit, Copy, or Print actions through a helper that captures the enabled visible exact-label control at render time, dispatches an intent event, and clicks it without revalidation at click time. Delete has separate audit/revalidation and directly clicks its native control without that custom intent helper. Native navigation or delete outcome is outside the panel's observation. It does not infer actions from partial labels such as “View History” or “Save & Delete.” The relevant helpers are [page-write runner](../../core/page-bridge/page-write-runner.ts) and [native record actions](./native-record-actions.ts).

## Boundaries, lifecycle, and recovery

Operations are target-specific to the snapshot used to build them. The shared [operation schema](../../core/messaging/page-write-operations.ts) and [public receiver](../../../public/page-write-runner.js) validate targets and compare supplied before-values with a fresh read. These checks do not make the write atomic with that read. The UI surfaces diffs and can refresh after a result, but has no general rollback, request cancellation, automatic backup, or reconciliation of an interrupted request. Multiple operations can complete partially. The [audit service](../../core/storage/write-power-mode.ts) and local template storage are separate from NetSuite data; neither is a restorable account backup.

The Workbench UI is rendered in RaccoDeck's shadow surface. Presentation uses the existing scoped Redwood light/dark tokens, responsive grids and bounded full-width textareas. Labels and explanations use the application translation service; EN/FR additions require the coordinator's locale integration. Native identifiers, values, saved template names, JSON and URLs remain unchanged. Status tone uses explicit known outcomes and stays neutral when no typed tone is provided. Local audit tables include captions and column headers, and changing completion messages use polite status regions. These source changes do not establish contrast, overflow or accessibility in a real Workbench or NetSuite page. Live Record pages, iframe replacement, route changes, overlapping edit tools, screen readers, zoom and forced colors still require qualification. Native or parser error details retain their authoritative text.

Typing into **New value** updates the local draft, diff and Apply/Cancel state without replacing that input or assigning its value again. Its selection/focus and ongoing composition remain on the same native node; Apply is disabled during composition. Template name/value/assignments, batch lines and JSON typing now also preserve their actual control, focus, caret and composition; batch previews and JSON review state update locally. Auxiliary mutations do not start during composition, and typing dispatches no write or audit intent. Explicit actions capture their operations and draft revision before awaiting audit/storage/write work. Deliberate target selection and a successful refresh of an unchanged draft can still render a new panel; newer typed text prevents that captured refresh from replacing the current editor. Native browser undo and live editor qualification remain unverified.

The [manifest](./module.manifest.ts) declares Classic support, Redwood and Next `needs-uat`, Chromium and Firefox support, host/content-document requirements, and Safari unsupported. The [definition](./module.definition.ts) marks release lifecycle `experimental` while its manifest flag is false. These declarations and mocked/synthetic tests do not qualify the page bridge, native action behavior, or authenticated NetSuite record writes.

Relevant synthetic tests for these source contracts:

- [snapshots, bounded operations, templates, JSON, sublist batches, delete flows, and audits](../../../tests/record-editor-power-mode.test.ts)
- [actual auxiliary ownership, drafts, partial results, local storage and initial publication](../../../tests/record-editor-auxiliary-boundary.test.ts)
- [main completion, real audit rejection, refresh failures and disposable UI ownership](../../../tests/record-editor-completion-boundary.test.ts)
- [presentation, EN/FR label handoff, typed status, semantic controls and retained drafts](../../../tests/record-editor-presentation-072.test.ts)
- [exact visible native action discovery and delegation](../../../tests/native-record-actions.test.ts)
- [audit producer boundary coverage](../../../tests/high-risk-audit-producer-boundary.test.ts)
- [Command Palette routing](../../../tests/command-palette-routing.test.ts)

Next verification should cover record families and permissions; type conversion and mandatory values; stale snapshots; body/sublist bounds; template local-storage failure; audit intent/completion failure; runner partial/unknown results; disposable-delete receiver evidence and recovery; native action variants; Classic/Redwood/Next content ownership; EN/FR; keyboard, screen reader, zoom, and forced-colors use.

## Maintenance and provenance

Project maintainer: **project owner**. The module declares the generic RaccoDeck maintainers contributor profile; it assigns no module author, primary maintainer, or backup maintainer. There is no `module.inspirations.ts`, so it makes no module-level external-source declaration.

Apply, Cancel and disposable cleanup retain the actual InspectionPanelSession,
captured document/frame roots, role and draft revision across their audit waits.
A stale target or newer draft starts no next captured write or refresh. A newer New value
draft survives a previous operation or snapshot refresh on the same input node,
including its caret; the captured operation retains its own audit result.
Template, batch and JSON actions capture the same real InspectionPanelSession,
document and ancestor-frame roots, observed role and draft revision. Checks after
audit/write/completion/refresh waits prevent the next captured operation or stale
publication. Completed/total counts describe successful receiver responses;
failed native requests may have partial effects and are not reported as rollback.
An audit persistence failure retains that result with a pending warning, and a
failed snapshot refresh retains completed effects and drafts. A captured local
template save may finish its local storage write after close or newer input, but
cannot remount or announce a current save. Initial preparation owns a real
placeholder session and verifies ownership plus the latest preference before
publishing its snapshot.

Main Apply and disposable cleanup report rejected terminal audit persistence
without denying the returned operation result. Main Apply keeps the existing
draft/control when refresh throws, fails, or returns another record ID/type;
it never labels those responses as a successful snapshot refresh. Cancel is a
local draft action with no native runner call. Its audit can remain pending,
and it does not cancel or roll back a previously dispatched native request.
Completion notices belong to the captured panel; late results cannot remount or
unlock a successor panel. Cleanup revalidates before scoped recordDelete dispatch
and does not offer a repeated dispatch from the same completed control.

The default main, template, batch, reviewed JSON and disposable-cleanup producers
now use the dedicated `recordEditorScopedWrite` capture/execute/release domain.
Its absolute 30-second lifetime starts before durable audit recording. A sequence
contains at most 250 operations, matching the bounded Record Object field set;
larger batches are unavailable in a single action. The exact
sequence, index, intent, action, record and payload hash stay bound to the original
panel and parent. A direct document or the known open `#nsp-command-center`
Workbench shadow is supported; foreign document targets and unrelated shadows
are unavailable. Storage activation/exclusion changes revoke the content witness;
the client and broker also require the matching enabled feature and durable intent.

The MAIN receiver records primitive provenance on a bounded set of original nodes,
checks identity after native waits, and consumes each sequence index once. It awaits
native reads, setters and persistence. Fresh persisted field/sublist reads confirm
success; absent/false acknowledgements alone never establish success. A 1.x void
field submit needs a fresh exact lookup; save/delete without sufficient persistence
evidence remains unknown. An API fallback is only available for a verified absent
capability before invocation, never after a failed or ambiguous mutation.

Revocation stops the next native invocation, including a save after a sublist setter.
It cannot cancel a save/submit/delete promise that has already been invoked: that
API may still take effect after revocation, and the UI retains a partial/unknown
outcome without rollback. Native visible Delete delegation remains separate and
unchanged. Release/finally removes only matching owned provenance; if capture is
interrupted after its marker disappears, unreachable owner/container metadata may
remain inert until node removal or reload. Expiry withdraws authority, not property
ownership or an already pending API call.

Focused tests mount the actual producers with the durable audit executor, client,
broker and original/compact receiver. Native record APIs and storage are synthetic;
HTTP(S)/fetch are prohibited and delayed receivers are drained before restoration.
The shadow fixture is manually mounted known DOM, not a live Workbench session.
There is no live account write qualification.
