# Stock Lens Hover

## Purpose and personas

Experimental, default-off Navigation feature for operations users, consultants and support. It opens a shadow-DOM popover from native item targets in the resolved content document. An identified item uses the inventory service shared with Sales Order Quick Stock HUD to read role-accessible server inventory by location.

## Provenance and integrity

An item label establishes neither inventory nor an internal item identity. Native same-origin item/invtitem links or explicit native ID controls establish the requested item. Conflicting, owned or nested-table links do not. A label without verified identity does not start a server query. The legacy `parseItemStockSummary` helper still returns unknown label-only data; explicitly supplied legacy observations retain their rendering and Markdown contract.

The shared one-shot reader uses only native `N/runtime` and `N/query` in the owning document or a uniquely correlated existing Classic frame. No historical runtime bootstrap, new iframe/edit page, REST fallback or arbitrary caller SQL is used. Fixed parameterized queries read `AggregateItemLocation`, Item and UnitsTypeUom. Available stock is not reconstructed from on-hand/committed or adjusted by sales-order demand. Null, denied, unsupported, empty and partial results remain distinct from zero.

At most 1,000 role-visible item locations are displayed, with a 1,001st sentinel for truncation and duplicate detection. Duplicate locations are excluded rather than summed. Missing source rows do not mean zero stock. All locations shown totals each metric only for a complete, nonempty reading where every returned location supplies a finite value. Otherwise the total is incomplete with coverage shown. Totals do not establish account-wide completeness, transaction eligibility or a delivery guarantee. Native names remain safe text nodes and controls use shared SVGs/tokens.

Source quantities use base units. Stock, sales and purchase conversions are independently verified against the same unit type, a unique base unit of rate 1 and a positive rate. Only verified choices are offered. Sales-order and purchase-order routes prefer the corresponding item default when known; this is not a claim about the actual transaction line unit. Totals sum source bases before conversion. Unknown conversion retains base quantities. Overflow and nonzero quantities underflowing to zero remain unknown.

## Guide and workflow

Enable the module and hover an item label on an admitted inventory-related route. The user's click setting opens the same popover while preventing ordinary link navigation; modified clicks retain native behavior. Opening reads server inventory, selects no location by label, and offers the actual returned locations. Refresh bypasses the cache. Location breakdown controls the expandable, horizontally scrollable semantic table. Close with the SVG button, Escape or an outside pointer. The legacy supplied-observation renderer retains its Copy action; the server card presents per-location values without a misleading copied total.

Inventory is cached only in memory for three minutes from reading, with at most 50 items per document/account/user/role/source. Native context is checked before reuse. Simultaneous reads share work only when their transaction/line-resolution context is also identical. There is no DOM-triggered polling. After three minutes, the last dated reading remains visible with an instruction to refresh; an invalid owner clears its figures. Refresh bypasses the cache and preserves still-valid location/unit choices. Closing or disabling prevents obsolete rendering but cannot interrupt synchronous NetSuite work already dispatched. Silent session changes are not continuously watched while a card is open.

Server cards target 480 px, expanding to 860 px with the locations table, bounded by the viewport. The location column stays fixed within the table's own horizontal scrollport. NetSuite nulls display as Not reported, distinct from explicit zero. The table explains that missing values do not contribute zero to totals.

When Sales Order Quick Stock HUD is mounted directly in the same native item cell, Stock Lens defers its hover/click panel to that HUD, including server-backed cards. Native click navigation and preview attributes remain intact. The decision is checked at each interaction, so removing the HUD makes Stock Lens available again without reattaching listeners. Other cells, rows and documents remain independent, including rows with the same item label. Explicitly supplied legacy observations retain their renderer behavior.

An open item panel watches its original cell's direct children through the shared observer bus. If the HUD appears or the original trigger is replaced, that panel closes without transferring focus. Server cards also watch the trigger's identity and direct ancestry links, bounded to 64 links without observing page-wide subtree changes. Removing an ancestor clears its figures even after the reading has become stale; detached or unbounded targets cannot start a read. Watches are released on close/replacement/disable. Coexistence requires a direct cell child with exact HUD ownership markers; quantities, labels and backend provenance do not bypass it.

## Cleanup and limits

The shared overlay manager, theme binding and native-style bridge retain their ownership and cleanup. Cleanup releases the popover, service lease, expiry timer, subscriptions, trigger listeners and markers. Late target discovery and keyboard hover activation remain limitations. Reads are role-scoped, not atomic across queries, and do not establish stock-change time or fulfillment eligibility. Native Next business routes still depend on the existing predicate/adapter and an admissible native runtime; generalized Next support is not established.

## Acceptance, UAT and credits

Focused fixtures exercise the [actual packaged receiver](../../../tests/stock-inventory-reader.test.ts), [shared cache](../../../tests/stock-inventory-service.test.ts), [server surfaces and native identities](../../../tests/stock-inventory-ui.test.ts), and [HUD coexistence](../../../tests/stock-lens-hud-coexistence.test.ts). Legacy tests retain label-only unknown state, true zero, safe labels and dismissal. Synthetic native modules do not qualify the installed build or any account/role/browser. Live visual/native acceptance remains a separate release gate. Inspirations and contributors remain declared in module metadata; they do not establish inventory accuracy.
