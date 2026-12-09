# Script Execution Logs

Default-off read-only execution-log viewer. Fetching uses the existing typed
SuiteQL boundary and the active role's access. Filters are escaped string
literals and a query cap bounds output; the displayed rows are not a complete
history. Permission/transport failures remain visible.

Details are rendered as text or pretty-printed JSON, never executable HTML.
Recognized standard record references may link to native pages. A custom-record
script ID cannot substitute for numeric rectype; unresolved references stay text.
Log types use shared rectangular status badges and catalog SVGs.

Copy, TSV and Google Sheets handoff are manual. The shared Sheets action copies
locally then opens a blank sheet for manual paste; it does not upload data.
Copies await success. Panel/route invalidation suppresses stale results and
disposes owned copy and locale subscriptions; each result render has a fresh
scope. Closing the panel cannot undo an already dispatched typed SuiteQL read.

## Validation and remaining debt

Classic, Redwood and Next are declared `needs-uat`: focused mocked reads are not
native account qualification. The legacy catalog visibility flag is unchanged;
the canonical definition remains experimental and the module remains default-off.

Focused tests cover escaping, owner-document rendering, JSON/text, manual exports,
scope cancellation and truthful clipboard status. These mocks do not establish
that every NetSuite role exposes the SuiteQL scriptNote table. Initial filter
labels and load controls use EN/FR; full live-language updates of rendered result
content and remaining legacy styling need a follow-up. Native JET, authenticated
browser behavior and support declarations require separate qualification.
