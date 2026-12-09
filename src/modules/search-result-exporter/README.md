# Search Result Multi-format Exporter

Exports rows already visible in supported HTTPS NetSuite Saved Search result
pages and native editor previews. The module is default-off and export-scoped;
unrelated and NetSuite Notice pages fail closed.

Visible results can be copied or downloaded as JSON, CSV, Markdown,
dependency-free OpenXML `.xlsx`, or legacy Excel-compatible `.xls`. The source
URL is sanitized, CSV formula-like cells are neutralized, and generated
filenames remain stable and filesystem-safe.

Downloaded CSV files contain one UTF-8 BOM for spreadsheet encoding detection;
Copy CSV keeps its existing BOM-free payload. **Copy table** writes TSV
(`text/plain`) and an escaped HTML table (`text/html`) in one ClipboardItem.
Both representations neutralize formula prefixes, including prefixes after
whitespace. Tabs, line breaks and quotes are quoted in TSV. This action has no
text-only fallback: unsupported or rejected rich copying reports failure and
offers the existing Copy CSV action. No automatic retry or second write occurs.

## Safety

- Reads only the current visible result table; it never reruns a search or
  loads hidden pagination.
- Excludes hidden rows/cells, sensitive columns, and RaccoDeck-owned rows/cells.
  Extraction reads a retained visible cell's full `textContent`, so a hidden or
  owned descendant inside an otherwise visible retained cell is not a general
  descendant-level redaction guarantee.
- Bounds collection to 200 scanned tables, 200 columns, 5,000 rows, and 2,000
  characters per visible value, with captured/total and truncation metadata.
  Initial table/row enumeration occurs before retention caps; those caps do not
  bound all DOM work. Nested tables and merged cells remain heuristic.
- Uses text cells for OpenXML and legacy Excel exports and neutralizes cells
  beginning with spreadsheet formula markers in CSV output.
- Does not click NetSuite Edit, Criteria, Print, Email, Export, Save, or Submit
  controls.

## Qualified result routes

- `savedsearchresults.nl` and `searchresults.nl` result pages.
- Native `adhocsearchresults.nl` responses produced by Saved Search Preview.
- `search.nl` only when a visible native result table is present.

## Current routing and copy lifetime

The current entry opens this exporter in the shared Workbench when explicitly
acted on. It no longer mounts an inline launcher: page-load and disable only
remove the retired `nsp-search-result-export-launcher` if present. Its panel
routes through `resolveFeatureContentTarget`, then captures one saved-search
report from the target content document and expected URL. On a supported route,
the preview shows the first 25 captured rows while actions reuse that bounded
set. Copy actions now validate their source/lifetime; no refresh or new capture
replaces the retained report. Other action paths retain their existing behavior.

Copy JSON/CSV/Markdown and Copy table share an export reservation on their
panel's owner Document, also used by Visible Table Exporter and the Google Sheets
helper. They invoke that owner's Clipboard
API directly from an explicit click, with no textarea/selection fallback,
clipboard readback, permission query or focus workaround. Localized Redwood
status reports copying, API acceptance, failure or stale source. The UI wait
ends after five seconds or panel cancellation; only actual native API resolution
or rejection releases the reservation. Closing/reopening a panel or switching
copy format cannot bypass a pending write. Real settlement only enables a fresh
explicit gesture, without replay or an expired attempt's late success message.
An API Promise that never settles keeps these export actions reserved
indefinitely. This does not serialize unrelated modules/Documents, toolbar
subactions outside these panels, runtime reloads or the OS clipboard globally,
and cannot undo an issued write.

The actual Workbench panel scope owns observer/listener/timer cleanup. Copies
reject disconnected/replaced panels, source document/body/route/table changes
and changed captured row/column evidence. Checks compare fresh evidence without
adopting it as the old report; the first 200 retained table/grid references are
conservative lifetime evidence. This identity list excludes the same recognized
RaccoDeck-owned surfaces as the results collector, so another extension-owned
overlay/table does not invalidate unchanged native evidence. Cosmetic classes
alone do not establish ownership, and actual source/table drift still refuses.
API acceptance does not independently verify
OS clipboard contents or native browser reception.

Text and binary download calls still omit an owner document, so the shared downloader falls
back to the global document rather than explicitly using the captured content
document. This differs from Visible Table Exporter's scoped, target-aware panel
actions and is a maintenance boundary, not a confirmed failure in every shell.

The contextual toolbar can also invoke the shared
`executeSavedSearchResultCopy`/`executeSavedSearchResultDownload` helpers for
search-result subactions. Those paths extract a fresh saved-search report at
click time, bypassing this module's activation and panel controls. They do not
invoke the Styler's pagination or its settings. They are
not a proof that an enabled toolbar action, clipboard write, or browser download
will complete.

Google Sheets is a separate helper: it copies TSV locally with a five-second
clipboard deadline and then opens a blank sheet for manual paste. It does not
upload the records. This panel does not pass its scope/current-target policy to
that helper, although the helper checks its button remains connected.

This module does not pass its report to [Excel Export Styler](../excel-export-styler/README.md)
or [Visible Table Exporter](../visible-table-exporter/README.md). Excel Styler independently selects a table and may attempt
its own credentials-bearing pagination; Visible Table Exporter independently
captures recognized visible native tables. Running more than one can therefore
create different local files from overlapping page evidence. Their shared
download mechanism dispatches a temporary anchor click and does not confirm
delivery; their separate selection, transforms, and lifecycle guards remain in
force. Combined Workbench, overlay, download, and clipboard behavior has not
been qualified by the dated observation above.

The common XLSX serializer freezes the first row, filters the written range and
calculates widths from the longest line of Unicode text, with two characters of
padding and a 10–60 character bound. This approximation is not Excel AutoFit.
Search exports use these defaults for both result and metadata worksheets;
they do not consume Styler preferences. All values remain inline strings.
The XML 1.0 code-point filter preserves valid non-BMP characters
and removes forbidden controls and lone surrogates. Actual ZIP/XML round trips
are covered by [xlsx-observed-text-integrity.test.ts](../../../tests/xlsx-observed-text-integrity.test.ts).
Those serializer checks do not establish native download delivery or complete
data fidelity for every result-capture path.

[search-result-exporter-clipboard.test.ts](../../../tests/search-result-exporter-clipboard.test.ts)
covers copy feedback, exact CSV/JSON/Markdown and dual-format table payloads,
owner-document serialization, timeout/close/reopen and stale-snapshot cancellation using controlled Clipboard
API fixtures. These are not native clipboard or OS reception tests.

[search-result-exporter-hardening.test.ts](../../../tests/search-result-exporter-hardening.test.ts)
has happy-DOM fixtures for route gating, URL/data
sanitization, limits, legacy-launcher cleanup, and serializer behavior with
synthetic DOM. They do not exercise an installed browser, live search result,
toolbar subaction, download manager, or authenticated account.
