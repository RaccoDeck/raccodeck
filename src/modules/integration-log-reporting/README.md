# Integration Log Reporting

## Scrolling

The feature stage owns vertical scrolling; each service keeps its horizontal
table scroller. A scoped shared controller translates the real table header at
the stage's visible top edge, clamped to its own table. No header is cloned.
Sorting retains stage/table scroll positions and restores keyboard focus without
scrolling. Filtering, accordions, language changes and local resizing recalculate
the headers; disposal restores styles and removes all tracking.

The Command Center also offers its shared Back to top control after 160px of
stage scrolling, respecting reduced motion and never scrolling NetSuite itself.

Experimental, default-off Workbench reporting for candidate SOAP, REST Web
Services, RESTlet and MCP execution-log machines. Opening the tool loads the
accessible integration list once. From a recognized integration record, its ID
and unambiguous native Name field (View/Edit) are prefilled and its logs load in
parallel. From Home or a list, choose an integration to load its logs; the first
list result is never selected automatically. Fetched record/list names enrich
that same option; an ID-only
fallback never erases an established name. No generic page title is used.

**Refresh integrations** and **Refresh logs** remain available for explicit
refresh/retry; each is disabled while its own request is pending. The selector
stays usable. Switching integration cancels obsolete work, clears its report,
and resets service/search filters; refreshing the same integration retains those
filters. Refreshing the list preserves selection and does not reload its logs.
List and log failures are independent. There is no polling, persistent cache or
preloading of other integrations; payload reads and exports remain manual.

## Read boundaries

Only same-origin HTTPS NetSuite integration routes are fetched. The shared
reader validates the exact route and query parameters, rejects redirects and
non-success HTTP responses, validates MIME types, aborts after 12 seconds and
streams at most 2 MB per response. Missing streaming support fails closed.
Machine responses can contain a single- or double-quoted slave-machine string;
supported escapes are decoded as data and trailing server code is never executed.
Native range responses can instead carry a literal `<machine name="…">` envelope
after a bare JavaScript prelude. Its rows are parsed inside an inert table;
pagination reads only validated literal declarations with a consistent `window`
or `parent` receiver. Trailing native comments are ignored, never persisted.
MCP range reads retain the observed `time` / `DOWN` native sort quartet; the
browser's bare cache-busting query key is not forwarded. Other URL kinds remain
unchanged, and unverified sort fields are rejected.

Log loading first reads the record name, then the owner-observed native iframe
activation GET (`r=T`, selected MCP, the three complementary `dotmachine` values,
and a fresh timestamp). This response supplies all four tables. Native `td`
machine headers, full-width no-data markers and literal per-machine pagination
declarations are parsed inertly; no downloaded HTML or script is attached/executed.
Only a confirmed current page can be reused. Additional pages use bounded range
reads; unknown pagination or failed pages leave an explicit partial report and
retain already captured rows. This is the loaded native date range, not all history.

A report is limited to 50 pages per machine and 5,000 rows total. Hitting a bound,
a failed subsequent page or an unknown table shape produces an explicit partial,
unsupported or error state. A recognized empty table is distinct from an unknown
page or login response. Native headers define each service's columns; a universal
nine-column layout is no longer assumed. Unrecognized or ambiguous tables remain
unsupported rather than silently dropping their logs.

Integration choices come from the same-origin native `integrapplist.nl` page,
not a speculative SuiteQL table. Only accessible, recognized integration links
are offered. This does not bypass role permissions or establish that every account
integration was discovered. List failures are separate from log failures.
Only the first native list page is read (at most 1,000 choices); detected pagination
or a bound produces a partial-list notice rather than an "all integrations" claim.

## Payloads

Selecting another integration/log row, changing filters, reloading or closing the
panel aborts the selected row's requests and removes its output. Navigation or
content-document replacement invalidates the report. Late responses cannot mix rows.
Detail HTML is fetched through a separate document reader, parsed inertly and
never inserted into the active DOM. Only exact SOAP request/response routes are
currently accepted as raw payload links. Other detail/payload routes, including
unqualified REST/MCP layouts, remain explicitly unsupported.

Raw response MIME and bytes must identify a supported text/XML/JSON payload;
HTML content is rejected. Display uses textContent, and original downloads are
plain text. Payloads stay in memory and are excluded from report CSV/JSON exports.
Bulk exports include only filtered report rows and preserve partial-report metadata
and selected filters in JSON. CSV uses the shared formula-safe formatter and
preserves native columns in service namespaces. Native values and headers are
not translated. Reports can contain sensitive data: inspect exports before sharing.
Missing or nonnumeric duration is `null` in the compatibility projection, not
zero; native duration text and units remain available in `fields`.

## Interface, ownership and validation

NSP Redwood fields, buttons, SVGs and live status regions are reused; table headers
are semantic. Service selection and text search filter only loaded rows, not
NetSuite's server-side date range. Clear filters does not refetch. Empty, filtered
empty, unsupported and partial results have distinct explanations per service.
Each service is independently collapsible. Confirmed empty services are hidden
by default under All services and can be revealed; selecting one explicitly
shows its empty explanation. Errors, unsupported structures and filtered-out
nonempty services are never hidden by the empty-service rule. MCP has no invented
Details column/action; a details column is offered only when supported links exist.
Empty filtered exports are disabled. Partial status identifies the failing page
and the number of loaded/declared pages while preserving earlier rows.

Header buttons sort loaded rows locally, with stable ties, numeric comparisons,
blank cells last and `aria-sort`. CSV/JSON follow the displayed sort order; JSON
also records the per-service sort. Sorting does not fetch or change NetSuite.
Recognized timestamps sort chronologically; ambiguous numeric date formats are
accepted only when both interpretations give the same order and ties. Otherwise
unsupported/ambiguous dates fall back to natural text order, without guessing an
account date preference from the RaccoDeck language.

EN/FR changes preserve integration selection, filters, focus and loaded payload
nodes. The shared inspection session owns lifetime and target validation. Scoped
border-box fields and contained, keyboard-scrollable tables prevent clipping;
no global CSS, independent observer or new overlay is introduced.

The compact layout groups row counts, empty-service visibility and CSV/JSON
exports in one utility row. Normal completion announcements remain accessible
without repeated visible banners; loading, errors, partial results and stale
targets stay visible. Page counts remain in each collapsible service header.
Borderless sortable headers retain keyboard focus and `aria-sort`. Decorative
SVG arrows stay right-aligned and vertically centered against the full
header cell even when labels wrap. CSV downloads include a UTF-8 BOM for Excel
encoding detection and use ASCII service separators (for example `MCP: Time`);
the exported labels and values come from the report model, never UI icons.
The full header cell is a sort hit target. Hover fills that cell and focus uses
an inset cell outline so the table's scroll container cannot clip its top edge.
Scoped variant rules prevent legacy Workbench button styles from adding boxed chrome;
the browser fixture includes that exact host stylesheet and a sibling sentinel.
No reader, pagination, filtering, payload or export behavior is changed by this
presentation layer.

Current project maintainer: project owner. Historical implementation attribution is
not inferred from the collective compatibility author field.

Nonempty synthetic fixtures cover parsing, pagination errors, URL/MIME/byte bounds,
HTML-to-raw reads, row replacement, cancellation and locale/focus retention.
They are not live NetSuite UAT or build-bound browser compatibility proof.
Additional synthetic regressions cover the MCP machine envelope, `window`
pagination and native sort query, including multiple pages. Installed account
behavior requires read-only UAT and must not be inferred from fixtures.
