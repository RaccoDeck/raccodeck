# Bundle / SuiteApp Inventory

`bundle-suiteapp-inventory` is an experimental, default-off Developer Tools module declared as **export**. It makes a local snapshot of visible bundle/SuiteApp page DOM into Markdown, JSON, or CSV copy payloads. It does not query account installation records, Marketplace services, browser tabs, NetSuite APIs, or a server inventory. “Installed”, version, publisher, author and status are visible-text inferences, not verified account facts.

## Eligibility and collection

The panel attempts to resolve a same-origin HTTPS NetSuite `.nl` content target through [the content-target helper](../../core/netsuite/feature-content-target.ts); when resolution fails, the helper can retain the launch context URL. Its detector checks HTTPS and a NetSuite hostname, then installed-bundle, Marketplace and Control Center path suffixes or the broad `/app/bundler/` prefix. Otherwise it falls back to title/visible-heading phrases. These are interface heuristics. An unsupported result shows guidance, while a recognized page with no detected content remains indistinguishable from an empty inventory or selector failure.

On a recognized page it collects visible, non-sensitive adapter fields with metadata-like names; visible native button/link labels that look like install/update/uninstall/status controls; visible card/article/list-item text; and visible relevant tables. It removes extension-owned display roots from cloned text and checks hidden/`aria-hidden`, inline style, and computed style on ancestors. It does not verify each element's account, SuiteApp identity, publisher, signed provenance, enabled state, authorization, pagination, or server truth. A disabled native control is only rendered state, not evidence that an operation is available or unavailable.

## Bounds, partialness and formats

The reader processes at most 2,000 action candidates (retains 100), 1,000 card candidates (retains 500), and 200 table nodes (retains 50 relevant tables and 5,000 rows). These limits follow full selector-result enumeration; row totals also enumerate rows before retention. Metadata retains 100 fields after an uncapped adapter read. Most values are normalized and sliced at 2,000 characters. `truncated` reports scan/retention overflow or any retained value at the limit; an exactly-2,000-character value can conservatively warn. Totals describe only scanned/filtered DOM and do not establish account-wide completeness or a total work bound.

The report URL and embedded URLs in values are sanitized for configured sensitive parameters and fragments. Sensitive field IDs/labels, action/card names and table headers are filtered by patterns; this does not redact arbitrary secrets in text or protect metadata labels/IDs. Markdown escapes pipes/newlines, not arbitrary HTML or all Markdown syntax. CSV applies RFC-4180 quoting without formula neutralization; JSON preserves strings unchanged. Table headers determine `cellsJson` keys: duplicate headers overwrite earlier values, and empty/hidden headers or nested tables can disrupt cell alignment. The serialized JSON is correctly CSV-quoted but does not guarantee faithful native columns.

Three text-labelled copy controls produce JSON, Markdown, and CSV. They do not invoke native install/update/uninstall controls, download a file, refresh the page, persist a snapshot, or show copy success/failure. The shared button catches copy errors silently in this panel. There is no snapshot identity beyond the sanitized URL and collection time implicit in rendering, no cache, cancellation, stale-result protection, or pagination workflow.

## UI, documents and lifecycle

The entry opens the Workbench and renders metrics, a truncation warning, three copy buttons, and a read-only Markdown textarea. It has no own DOM observer, timer, `onDisable`, custom SVG, keyboard binding, or localized runtime text. Like the role exporter, it creates some panel nodes through the global document rather than the panel owner document; embedded-document source selection is tested, but actual Workbench/iframe ownership still needs qualification.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the DOM-table collector](../../core/netsuite/dom-tables.ts), [URL sanitization](../../core/netsuite/url-sanitization.ts), and [the copy helper](../../core/ui-kit/content.ts) were read. [p3-admin-exporters.test.ts](../../../tests/p3-admin-exporters.test.ts) and the inventory case in [next-readonly-export-panel-targets.test.ts](../../../tests/next-readonly-export-panel-targets.test.ts) were read, not executed. Fixture cases cover page-kind heuristics, visible metadata/actions/tables/cards, selected limits/serializers, and an embedded Classic target. They do not prove account inventory, publisher/version provenance, browser clipboard results, or shell UAT.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. [module.inspirations.ts](module.inspirations.ts) references SuiteAdvanced for NetSuite (local registry creator Adam Smith, `burkybang`) and SuitePreferences for NetSuite (Caleb Moore). These are local credit declarations, not authorship or qualification proof.

## Follow-up

Define whether the intended product is a visible-page snapshot or an account inventory. A product plan should add a trustworthy identity/provenance and completeness model, explicit pagination/partial states, sensitive-data and formula-safe export policy, copy feedback, and supported-shell validation.
