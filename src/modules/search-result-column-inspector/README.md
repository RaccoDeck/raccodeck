# Search Result Column Inspector

Search Result Column Inspector reads the visible header structure of the current saved-search results page and presents a Markdown-copyable list of columns. It is an inspection of a rendered page snapshot, not a saved-search definition reader and not an export of result rows or account data.

## Activation and collected evidence

This is a legacy default-on launcher that requires the **Command Palette**. Default enabled does not trigger an automatic inspection: the entry has no enable hook or observer. Open **Search Result Column Inspector** to render the Workbench panel.

The panel reads the resolved content document (`context.uiAdapter.contentDocument` when present), so a Next shell can show the panel outside the embedded content while the headers are collected inside it. It takes the first 200 `table` nodes and then filters for visibility, looking for an explicit NetSuite result table or a likely table with at least two headers; if none match, it can fall back to a visible grid. The criteria, filter, search-field, and result-column definition rejection applies only to the likely-table heuristic: an explicit NetSuite table match bypasses it.

For each visible, distinct header it retains a label, identifier evidence and source, sort, and summary. **Rendered Identifier** preserves the selected page evidence; **Source** names the actual attribute, element-ID origin, or derived label/index aid. None of these proves a NetSuite record-schema field ID. The existing normalized `id` remains the row/export key for compatibility; exact rendered evidence does not replace that key. Headers whose ID or label matches the sensitive-name pattern are omitted. The inspector does not collect row values, run a saved search, query SuiteAnalytics, write records, navigate, download a file, or send data over the network.

**Copy Markdown** is an explicit clipboard action containing the currently retained columns and identifier provenance. The serialized Markdown uses stable English headings; runtime panel copy uses EN/FR keys. The document-owned Clipboard API is called directly from the click. The panel waits at most five seconds and announces copying, API acceptance or failure. The Inspector reserves that owner Document until the native API actually resolves or rejects: timeout, cancellation and closing/reopening the panel do not release the reservation. While reserved, further Inspector copies on that Document stay disabled; actual settlement only enables a fresh explicit gesture, with no automatic replay or late success feedback from an expired attempt. This does not serialize other modules, other Documents or the OS clipboard globally. No textarea/selection fallback, permission query or clipboard readback is used. API acceptance does not independently verify OS clipboard contents or native browser reception. An empty inspection reports that no saved-search result table was detected; it does not distinguish an unsupported route, an unrecognized DOM shape, an inaccessible embedded document, or a table with no retained headers.

The Workbench panel scope owns cancellation and observer cleanup. Closing/disabling/replacing the panel suppresses late results. Navigation, document/body/table replacement or changed retained column evidence makes the snapshot stale and disables copying until reopened. An already-dispatched Clipboard API request cannot be undone by cancellation. Detached legacy renderer callers retain the existing signature and acquire copy resources only after mounting.

If a native Clipboard API Promise never settles, that Document remains reserved indefinitely for this Inspector module instance. Reopening does not bypass it; no timeout-based recovery or automatic retry is attempted.

## Limits and current limitations

The collector retains at most 200 columns. Labels, sort values, and summaries are normalized and capped at 2,000 characters, while explicit attribute-derived IDs have no equivalent length cap. The underlying collector knows whether more than 200 columns or a long header caused truncation, but `buildSavedSearchResultInspection()` discards the total-column and truncation fields. The panel therefore reports only the retained column count and gives no completeness or truncation warning.

The table scan limit applies after `querySelectorAll('table')` materializes all table nodes. Header selectors also do not isolate nested headers to their closest table. These implementation details mean the inspector can miss a result table beyond the first 200, may misread unusual nested structures, and does not guarantee bounded DOM-enumeration work. Route recognition, visible-element detection, generated field IDs, and header metadata should be checked on real Classic, Redwood, and Next search-results pages before treating output as authoritative.

Runtime panel strings use EN/FR message keys. The table has a caption and column-header scopes, and the page-evidence disclaimer distinguishes rendered identifiers from verified schema IDs. Source attribute names and technical source categories remain literal evidence. The summary still does not expose truncation. Copy feedback uses a polite status region and disables overlapping requests. Focus on opening and copying, keyboard table navigation, screen readers, zoom, forced colors, contrast, long labels, French, and an empty result state requires accessibility review.

The [manifest](./module.manifest.ts) declares Classic and Redwood support, Next `needs-uat`, Chromium and Firefox support, and a `content-document` requirement. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental` while the manifest's `experimental` flag is false. These declarations and synthetic coverage do not qualify installed browsers or authenticated NetSuite pages.

Relevant fixture coverage, separate from native browser reception:

- [clipboard feedback, cancellation, stale targets and document ownership](../../../tests/search-result-column-clipboard.test.ts)

- [native-header provenance and unchanged export keys](../../../tests/search-result-column-provenance.test.ts)

- [content-document collection and panel ownership](../../../tests/content-dom-ui-adapters.test.ts)
- [saved-search result export hardening, including column collection](../../../tests/search-result-exporter-hardening.test.ts)
- [Command Palette route and command coverage](../../../tests/navigation-tools.test.ts)
- [Workbench presentation coverage](../../../tests/workbench-ux.test.tsx)

There is no `module.inspirations.ts` for this module, so it makes no module-level external-source declaration. Project maintainer: **project owner**. The module declares the generic RaccoDeck maintainers contributor profile; this is not an assignment of module author, primary maintainer, or backup maintainer.
