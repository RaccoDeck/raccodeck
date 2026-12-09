# JSON Field Inspector

Version 0.3 inspects visible JSON objects and arrays locally on the exact current
authenticated HTTPS NetSuite application page.

The bounded collector examines at most 1,000 textarea, text-input, `pre`, `code`,
and debugging candidates. It retains 100 fields, 100,000 source characters per
field, 500,000 source characters overall, 200,000 pretty characters per field,
5,000 JSON nodes, and 30 nesting levels. Hidden, nested duplicate, scalar,
sensitive-field, and RaccoDeck-owned candidates are excluded. Sensitive nested
keys are redacted and embedded URLs are sanitized before rendering or copy.
RaccoDeck-owned DOM is also excluded before native candidate budgets and report
counters, so mounting a neighboring inspection tool does not invalidate a capture.

The Redwood Workbench panel uses shared SVG controls and the application EN/FR
language service. Changing language retains the selected field, preview node,
scroll position and keyboard focus; it never refreshes the captured data.

Refresh and copy actions are target/source-aware, duplicate-safe, accessible,
bounded, and lifecycle-owned through `inspection-panel-session`. A host/content
URL change, replaced iframe, closed or replaced panel stops pending work and
requires reopening on the new target. Refresh only recaptures the same target.
Before and after clipboard awaits, the bounded visible candidate set is checked:
changed values, changed/added JSON candidates and removed source nodes invalidate
the snapshot. Explicit Refresh is required before another copy. A partial capture
does not establish completeness beyond the documented limits.

Clipboard writes use the shared API with cancellation and a 2.5-second timeout.
There is no selection/textarea fallback and no focus mutation on failure. Once
the browser accepts a clipboard write, cancellation cannot undo that write;
stale/disposed panels suppress its late success notification. Public capture
reports retain stable technical diagnostic text and JSON values are never
translated. Sensitive-key redaction is heuristic, not a guarantee that the JSON
contains no confidential business information; inspect it before sharing.

The module never replaces or edits a native field,
fetches raw media or hidden data, clicks a native control, or changes NetSuite.
Editable Ace-style field replacement remains intentionally deferred.

See the [record and field usage guide](../../../docs/guides/record-fields.md).

## Compatibility and evidence

Classic and Redwood retain their prior declarations; local fixtures exercise
the bounded DOM path, not every NetSuite form. Next is explicitly `limited`:
recognized embedded Classic `.nl` content may be inspected, while native Next/JET
structures are not qualified by this module. No new authenticated UAT is claimed
for version 0.3. It stays default-off and export-risk; authorship and inspiration
metadata are unchanged.
