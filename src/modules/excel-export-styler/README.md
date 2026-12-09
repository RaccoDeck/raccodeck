# Excel Export Styler

This experimental, default-off manual action captures one detected table into the existing local .xlsx format. Compatibility declarations and feature dependencies remain in its manifest/definition; they are not live evidence.

## Output contract

The action resolves its content document through NetSuiteUiAdapter and selects a visible native-looking table there. It serializes one worksheet through the shared xlsx serializer and dispatches a Blob/anchor download through the shared downloader. A true result means the download was prepared and dispatched, not that a file was created or Excel opened it.

Extraction strips selected RaccoDeck widgets, reads text values, excludes selected action/legend rows, removes columns labelled Remove/Delete/Supprimer, and rewrites an index column to sequential 1..N. Existing filenames, MIME, transforms, helper exports and settings keys are retained. This is a derived local export, not a faithful copy of native markup, links or business interpretation. Hidden cell descendants, merged/nested structures, sensitive-column filtering and table-selection intent remain limitations.

The live OpenXML path honors all three styling preferences: `applyHeaderStyle` adds a bold, shaded header, `enableFreezeHeader` freezes row 1, and `autoFitColumns` calculates column widths from the longest line of captured Unicode text. Widths include two characters of padding and are bounded to 10–60 character units; this is an approximation, not Excel's font-based AutoFit. AutoFilter covers the written header and data range. Turning a preference off omits its corresponding styling, pane or column-width markup. The separately exported legacy SpreadsheetML helpers remain unchanged. All XLSX values remain inline strings, with no numeric/date inference or formulas. Valid XML Unicode code points, including astral characters, survive; forbidden controls and lone surrogates are removed. Inline export buttons remain retired.

## Bounded pagination and honest coverage

Full capture is limited to the native Script Notes slaving contract: the current /app/common/scripting/scriptrecord.nl page, a positive record ID, exact same-origin endpoint/path/record, machine=scriptnote, q=scriptnoterange, f=T, and an optional unique positive searchid filter. Arbitrary .nl pages, Suitelets/RESTlets, foreign endpoints and action/query parameters are rejected before credential-fetch. Other pagination contracts remain unverifiable; they are never announced as complete.

Metadata, enumeration/range totals, HTTP/MIME/redirects, the named machine/table, observed matching headers, row widths and exact declared row counts are checked. Limits are 100 pages, 2 MiB per response, 8 MiB aggregate response bytes, 50,000 rows, 200 columns, 100,000 characters per cell, and a 10-second operation deadline. Requests are sequential with an AbortSignal. The operation snapshots the actual document/URL, observed role, table and relevant filters; every await/request boundary and final dispatch rechecks them.

Coverage distinguishes requested and accepted page IDs, accepted rows, expected rows when established, and reason codes. Progress counts accepted pages. An incomplete or unverifiable capture does not automatically download a workbook or announce a complete result. Duplicate business rows are not silently deduplicated.

Requests start only on the explicit export action. Parsing uses JSON and HTML; native script text is never executed. No native Export/Save/Submit control or record-write API is called. Endpoint recognition and synthetic responses establish a bounded contract, not qualification of an authenticated live endpoint.

## Visible-only choice and cleanup

When full capture cannot be established, a persistent warning offers an explicit “Export currently displayed rows only” action. This performs no pagination requests and labels its dispatched file as visible-only. A genuinely unpaginated table is likewise labelled visible-only, never as all available business records.

EN/FR status strings use the shared polite status overlay. A per-document busy guard rejects duplicate exports. Disable aborts active capture; stale scopes, role/route/table/filter changes prevent later requests, progress or download. Each document owns its toast, lease and dismissal timers; cleanup or an old callback cannot remove another document's toast or a newer persistent visible-only choice. The originating scope also owns terminal notices and visible-only actions. Theme colors and actual installed-browser download feedback remain qualification work.

Search Result Exporter and Visible Table Exporter retain their separate DOM-only selection/serialization contracts. Styler does not imply completeness or identical output for those modules.

## Evidence and remaining qualification

Local fixtures use real Response objects and honest pagination row counts. They cover native-contract capture, rejection before credential-fetch, accepted-page progress, HTTP/header/MIME/machine failures, explicit visible-only fallback, stale role/route/table/filter/disable guards, legacy helpers and the existing XLSX format.

The downloaded ZIP/XML is tested with each styling preference enabled and disabled. This generation is **not qualified live**. Authenticated Classic, Redwood and Next UAT is suspended. Tests do not prove installed-browser file creation, native endpoint behavior, real pagination completeness or Excel rendering.

Credits and the unknown-creator inspiration declaration remain in the central source profiles and module metadata. No individual maintainer or new live evidence is inferred.
