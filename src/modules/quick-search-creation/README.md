# Quick Search Creation

Quick Search Creation is a default-off inline helper for the native `/app/common/search/search.nl` page. [Its definition](./module.definition.ts) is experimental while [its manifest](./module.manifest.ts) has `experimental: false`. Despite its `read` manifest risk, selecting an exact search-type value calls `location.assign` to the captured native link. It prepares navigation; it does not create, save, submit, or run a search.

## Detection and controls

On each page load [the entry](./module.entry.ts) removes its prior UI/listeners, chooses the resolved content document, and proceeds only for a parsed HTTPS NetSuite URL with the exact pathname. It also requires `cu=T` or a lower-cased `.pt_title` equal to `search`, at least one `#__tab a` link, and `#div__pt_title` with a parent. It collects link text and accepts same-origin HTTPS NetSuite hrefs, but does not restrict path, userinfo, query or hash further. It does not check native link visibility, disabled state, or whether a URL still represents a permitted search type.

It inserts a labelled `<input list>` plus datalist and quick links. The initial favorite names are Customer, Item, Time and Transaction, reset every `onPageLoad`; stars do not persist. Choosing an *exact* name through the input’s `change` event assigns the captured href. Native datalist suggestions may appear as text is entered, but the module neither filters DOM types nor navigates without `change` and an exact map key. There is no cap on captured link count, labels, datalist options or quick links. Duplicate names overwrite the map’s later selection target while prior datalist/quick-link rows remain. A selection can therefore navigate after native DOM changes without a final freshness check, audit, confirmation, cancellation, load result or rollback.

Each native entry receives a clickable `span` star, with hard-coded `★`/`☆` text and no keyboard button semantics; it changes only the in-memory quick-link set. Content is written through text/href APIs, avoiding markup interpretation in the tested fixture. Cleanup removes only its remembered container reference, but removes all `.nsp-qsc-star` markers in the active content document, then clears listeners/maps. A pre-existing matching container ID can remain, while old stars can be removed; document replacement relies on the provided lifecycle call. There is no observer or `onEnable` path. Default labels, placeholder and quick-link headings are hard-coded English; catalog EN/FR keys do not localize this runtime UI. This conflicts with the project SVG icon convention for its Unicode stars.

The manifest claims Classic support, Redwood/Next `needs-uat`, content-document and route lifecycle, and Chromium/Firefox/Safari. Those declarations and fixtures are not NetSuite/browser qualification. Validate native page variants, link safety, late/virtual DOM changes, focus/keyboard datalist behavior, screen readers, contrast, zoom, forced colors, French text, cleanup and coexistence with search favorites before relying on it.

Tests read, not executed:

- [embedded content-document placement](../../../tests/content-dom-ui-adapters.test.ts)
- [unsafe URL/text fixture, singleton and cleanup](../../../tests/orphan-modules-secure.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The [declared inspiration](./module.inspirations.ts) is verified **NetSuite Utils**, whose [registry profile](../../core/source-credit-profiles.ts) names **George Harrington**. This is a credit declaration, not evidence of authorship or lineage.
