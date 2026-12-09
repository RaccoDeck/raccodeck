# Code Field Viewer

Code Field Viewer takes a read-only snapshot of visible code-like fields and response blocks in the current NetSuite content document. It classifies and formats JSON, XML, CSV/TSV, SQL, SuiteScript, FreeMarker, and plain code-like text in the RaccoDeck Workbench. It does not execute code, query NetSuite, save field values, or submit the source page.

## Activation and detection

This is a manual, default-off launcher that requires **Command Palette**. Enable both features on a configured NetSuite HTTPS page, then open **Code Field Viewer**. The manifest is not limited to a particular NetSuite path. In an embedded shell it reads the adapter's content document while rendering the panel in its owner document; Next remains `needs-uat`.

The shared detector examines textareas, safe text/search/URL inputs, `pre`, `code`, debugging blocks, and table cells. It skips hidden nodes, execution-log tables, RaccoDeck-owned viewers, CodeMirror and other recognized code widgets. Plain multi-line table cells and inputs are rejected unless they match a stronger format. A nearly raw document body can also become one candidate when it contains no normal form, table, navigation, or explicit code block.

Candidate text is trimmed and CRLF is normalized to LF before classification. Each accepted candidate is limited to 200,000 normalized characters, but the collector enumerates all matching DOM nodes and has no candidate-count limit. Text is extracted before the length check, so this does not provide a global DOM-enumeration, CPU, or peak-memory ceiling. Detection and formatting are heuristic and may omit valid code or classify business text as code.

## Copy, display, and page effects

The panel renders the first 50 candidates and at most 20,000 formatted characters in each visible preview. **Copy JSON** includes every retained candidate, its full normalized `text`, its `formatted` value, and parsed delimited preview rows when present. **Copy text** concatenates each candidate's formatted value; **Copy Markdown** also uses formatted values but truncates each code block to 20,000 characters. CSV/TSV formatting retains the header and at most 20 data rows, even though the JSON export keeps the full parsed row preview and normalized text.

Individual **Copy formatted** copies the classified representation, while **Copy original** copies the full normalized candidate; “original” is not byte-for-byte source because trimming and CRLF normalization already occurred. Formatted output is not lossless either: JSON passes through `JSON.parse` and `JSON.stringify`, so duplicate keys, numeric representation, and original whitespace may change.

There is no download or network action. **Highlight on page** is an explicit temporary page mutation: it outlines the source element, sets scroll margin, and scrolls it into view, then restores the previous inline values after 2.5 seconds. Only one global highlight is tracked. Earlier uncancelled timers can clear a later highlight, and disabling the feature clears the currently tracked highlight.

## Lifecycle, status, and remaining checks

The panel captures once when rendered and has no observer. Workbench owns panel removal. The entry's `onDisable` restores the active highlight, but highlight timers are not retained for cancellation. Reopen the panel to capture subsequent field or route changes.

Parts of the shared detector use global `Document`, element constructors, and `document.getElementById`. Synthetic owner-document tests do not qualify every real iframe realm. The [manifest](./module.manifest.ts) declares export risk, browser/UI support metadata, `needs-uat` for Next, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. These declarations and DOM fixtures are not Chrome, Firefox, iframe-realm, or authenticated NetSuite evidence.

The catalog name and description have EN/FR entries. Panel text, statuses, copy labels, empty state, metadata, and candidate kinds are hard-coded in English. Runtime localization, keyboard flow, focus behavior after scrolling, high contrast, zoom, and narrow layouts remain open.

Relevant tests:

- [classification, read-only rendering, exports, highlight controls, and Command Palette descriptor](../../../tests/phase2-developer-productivity.test.ts)
- [embedded content read versus panel owner document](../../../tests/content-dom-ui-adapters.test.ts)
- [Workbench launcher lifecycle](../../../tests/workbench-ux.test.tsx)

Next verification should cover every supported format and false-positive boundary, large and numerous candidates, clipboard denial, repeated highlights and disable, live iframe realms and replacement, page navigation, raw response bodies, embedded editors, EN/FR, keyboard and assistive technology. Review copied code and account data before sharing it.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. No external inspiration is declared for this module.
