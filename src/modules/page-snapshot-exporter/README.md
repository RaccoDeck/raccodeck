# Page Snapshot Exporter

Version 0.2 is a default-off export tool that produces a bounded JSON or
Markdown handoff snapshot from content already visible on the exact current
authenticated NetSuite application page.

Native checkbox field values are `T` for checked and `F` for unchecked, regardless
of their HTML submission value or disabled state. Indeterminate visual semantics
are not represented as a separate state.

## Safety contract

- Only the exact current same-origin HTTPS NetSuite `.nl` application target is
  accepted. Login, Notice, permission, error, expired-session, external, and
  stale-navigation pages fail closed.
- Field discovery considers at most 1,000 candidates plus one sentinel and
  retains at most 250 visible non-hidden fields. Sublist discovery considers at
  most 200 candidates plus one sentinel and retains at most 100 visible
  sublists.
- Table discovery considers at most 200 candidates plus one sentinel and
  retains at most 100 visible non-nested tables, 5,000 rows overall, 50 columns
  per table, and 2,000 characters per caption, header, or cell.
- Page-index discovery considers at most 2,000 visible control/link candidates
  plus one sentinel and retains at most 500 field, sublist, button, tab, and
  same-origin link entries. Cross-origin link destinations are omitted.
- Hidden ancestors, RaccoDeck-owned UI, nested table content, executable DOM
  text, and hidden controls are excluded. Source, embedded, and index URLs omit
  token, CSRF, session, signature, password, and fragment data.
- Sensitive-looking field values and table columns are represented as
  `[redacted]`. Capture metadata identifies every bounded collection and whether
  the overall snapshot is truncated.
- JSON and Markdown copy actions and refresh acknowledge the click immediately,
  share a duplicate-safe busy lock, time out, provide accessible completion or
  error feedback, and stop after navigation or lifecycle disposal.

The module never clicks a native control, activates a subtab, paginates, loads
hidden content, calls a hidden endpoint, saves, submits, deletes, or changes a
NetSuite record.

Sublist counts exclude explicitly marked native machine button rows and add-row
placeholder cells while preserving empty and inline-edited business rows. This
sublist classification does not change or qualify the separate generic table
capture, unmarked technical rows or unloaded/paginated records.

Unrecognized NSPS machine UI identities are not treated as technical column IDs
by shared metadata readers. Snapshot sublist summaries still report counts,
not an exhaustive field schema.

Table text capture opts into visibility checks for rows, cells, captions, headers
and descendants, including RaccoDeck-owned UI. Source computed styles are checked
on original nodes; only detached copies are pruned. Hidden cells retain empty
column slots, and empty/hidden explicit headers retain `Column N` placeholders so
recognized sensitive columns remain aligned with their values. Hidden header
labels do not establish sensitivity; this is not exhaustive schema redaction.
Row caps count visible structural candidates before empty rows are removed.
Generic TD-only tables retain their first data row; this text capture neither
reads input values nor infers business rows or native TD header semantics.
Their fallback column width comes from the first visible row, not a hidden row.
