# Form/Field Documentation Generator

`form-field-documentation-generator` 0.3 creates bounded Markdown and JSON
documentation from form evidence already visible on the current NetSuite page.
It includes visible sections, field IDs and labels, field/display kinds,
mandatory markers, accessible help text, value previews, and loaded sublist
metadata.

NSPS machine UI identities such as `column_Label__..._timestamp` are not technical
column IDs. If no recognized native identity exists, sublist metadata retains
its legacy label-and-position fallback key; that key is not a NetSuite schema ID.

Native checkbox previews use `T` when checked and `F` when unchecked, including
disabled controls. This reports the current checked flag, not the HTML submission
value or initial `checked` attribute; it does not describe an indeterminate visual state.

## Safety contract

- Accept only the exact authenticated HTTPS NetSuite `.nl` application target.
- Reject external, unrelated, login, Notice, permission, error,
  expired-session, and stale contexts.
- Examine at most 1,000 field and 200 sublist candidates; retain at most 500
  fields, 100 sublists, 2,000 columns, 100 sections, and 500,000 captured text
  characters overall.
- Limit labels to 300 characters and visible value/help previews to 1,000
  characters each.
- Exclude hidden and RaccoDeck-owned fields/sublists. Redact values/help when
  field IDs or labels look credential-, token-, session-, key-, or certificate-
  related, and sanitize embedded URLs. This heuristic does not recursively
  inspect arbitrary field contents (including JSON) or remove confidential
  business data: review the preview before sharing an export.
- Read help only from attributes or already-rendered accessible descriptions;
  never click a native help marker or load hidden metadata.
- Bind the panel to the opening host URL, content URL and content document.
  Navigation or replacement of an iframe invalidates the capture, including
  replacement at the same URL. Reopen the panel to inspect another target.
- Revalidate the exact page and captured-source signature before and after
  copy; do not report clipboard success after evidence or target changes, or
  after the panel closes.
- Never change a field, open a subtab, click a native control, fetch metadata,
  save, submit, or mutate NetSuite.

Refresh and copy actions acknowledge input immediately, prevent overlapping
work, expose accessible completion or failure status, bound clipboard waiting,
and stop with the owning feature lifecycle. Clipboard operations use the native
clipboard API with cancellation and no selection-changing fallback. Cancellation
cannot undo a clipboard write that the browser has already dispatched.
The on-screen Markdown preview is
explicitly capped at 100,000 characters; copy retains the full bounded report.

## Capture states and language

The report exposes separate field and sublist structure states. `unknown`,
`pending` and `unsupported` are not empty results; `empty` means a recognized
structure yielded no visible items after filtering. A recognized form can be
documented without a recognized sublist, with partial coverage stated explicitly.
If neither structure is recognized, copying stays unavailable. All reports are
visible/loaded DOM evidence, not an exhaustive record schema, even when their
bounded capture is not truncated.

Controls, metrics, accessible labels, progress and error states follow the
RaccoDeck English/French preference. Changing language preserves preview focus,
selection and content and never restarts an action. Markdown intentionally uses
stable English headings; JSON retains technical keys and structural enum values.
Native field labels, help, values and business formats are never translated.

## Compatibility and verification

Classic and Redwood remain `needs-uat`; Next is `limited` to the embedded Classic
document path. Local synthetic
tests do not establish installed-extension or authenticated NetSuite validation.
Only recognized `.nl` business documents are currently accepted, including a
same-origin Classic document embedded in a Next shell. Native Next/JET structures,
virtualized off-screen content and closed shadow roots are not implied supported.

Targeted regression tests are in
`tests/form-field-documentation-generator.test.ts` and
`tests/form-documentation-consolidation.test.ts`.

Sublist counts exclude explicitly marked native machine button rows and add-row
placeholder cells. Empty business rows and existing rows with inline editors,
links or buttons remain data; this does not certify unmarked technical rows,
off-screen records or exhaustive pagination. A native blank Criteria editor is
also excluded only when its focused machine-row/select shape, missing row
identity, blank values and immediately following native action row agree.
Visibility-hidden rows are excluded using computed visibility. Missing IDs,
empty values or the presence of an editor alone never exclude a business row.

For that exact blank-editor shape, blankness uses cleaned visible cell text and
editable controls, excluding hidden inputs before reading values. Native dropdown
metadata, initialization scripts and owned Finder decoration do not create a
business row. Regression getters reject any hidden-value access; shared counts
and Form Documentation/Snapshot serializers cover zero and one existing criterion.
Installed-build validation remains necessary; synthetic coverage does not
establish native JET support or authenticated browser behavior.
