# System Notes Exporter

Version 0.2 is a default-off export tool for loaded System Notes, User Notes,
history, and audit-like tables visible on the current authenticated NetSuite
application page. It produces JSON, CSV, and Markdown without retrieving data
that NetSuite has not placed in the visible DOM.

## Safety contract

- Only the exact current same-origin HTTPS NetSuite `.nl` application target is
  accepted. Login, Notice, permission, error, expired-session, external, and
  stale-navigation pages fail closed.
- Discovery considers at most 200 table candidates plus one truncation sentinel,
  exports at most 20 qualifying tables and 5,000 loaded rows, and retains at
  most 50 columns and 2,000 characters per caption, header, or cell. Capture
  metadata identifies capped output.
- Hidden tables, nested tables, RaccoDeck-owned UI, loading placeholders, and
  caption-only tables without recognizable note/audit columns are excluded.
- Source and embedded URLs omit token, CSRF, session, signature, password, and
  fragment data. Non-empty values under credential-, token-, session-, key-,
  certificate-, cookie-, or signature-like headers are represented as
  `[redacted]`.
- JSON, CSV, and Markdown copy actions acknowledge the click immediately, share
  a duplicate-safe busy lock, time out, provide accessible completion/error
  feedback, and clean up the selection fallback.
- Refresh revalidates the exact target before rebuilding the visible-only
  report. Closing the panel or disposing its lifecycle cancels pending refresh
  work and prevents late UI updates.

The module never activates a native subtab, paginates, loads hidden rows, calls
a hidden NetSuite endpoint, changes a record, or invokes Save, Submit, Delete,
or another native mutation control.
