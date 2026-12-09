# New Search Favorites

New Search Favorites adds a filter, favorite pills, and star toggles to the **New Saved Search** type list. It stores favorite **search type IDs**, such as `Customer`; it does not store or pin saved-search records.

## Activation, scope, and storage

This is a default-off inline feature. When enabled it considers only a same-origin HTTPS NetSuite `/app/common/search/search.nl` page with `.uir-page-title`. A page containing any `id`, `searchtype`, or `rectype` query parameter is treated as an editor, including empty parameter values, and receives no UI. Native editor-table identifiers `filters_splits`, `columns_splits`, and `results_splits` also prevent mounting. `filters_splits` was observed on the live editor; the other identifiers are conservative exclusions, not an additional authenticated-page claim.

Before accessing favorite storage, adding the native style bridge, mounting UI or capturing row display values, the module requires exactly one qualified `table.listtable`. A qualified list has at least one direct `tr[id]` data row containing exactly one eligible same-origin HTTPS `search.nl` link with a single valid `searchtype` ID. Headers, nested-table rows, unqualified links and extension-owned injected/shadow-surface descendants are excluded. It can select a qualified table after an unrelated first table; zero or multiple qualified lists receive no UI. It reads the resolved content document supplied by the adapter when present. These checks do not establish native JET or embedded Next compatibility.

The `.uir-page-title` contract is intentionally unchanged. An authentic type selector with only `.pt_title` still needs separate support and captured native link-purpose evidence. The controlled positive fixtures prove the existing `searchtype` contract, not successful mounting on that authenticated picker. Duplicate labels, per-action stale-target validation and the legacy accessibility/icon issues below remain separate work.

The module reads and writes `nsp-search-favorites` in the content page origin's `localStorage`, not extension storage or NetSuite. It accepts up to 100 string IDs matching `[a-z0-9_.:-]` with 1–120 characters. Read/parse errors return an empty list; write errors are ignored, after which the refreshed stars and pills can show an unchanged or empty state. The `localStorage` getter itself is obtained before that error handling and can abort mounting. There is no storage-event listener, DOM observer, account synchronization, export, network request, NetSuite record write, or automatic navigation. Other tabs and later DOM changes do not automatically refresh its pills or stars.

## Controls and lifecycle

For each qualified type row, the feature inserts a native-bridge-styled button before its validated `search.nl` link. Clicking it toggles that search type in local storage, updates `aria-pressed`, and rebuilds the shadow-DOM **Favorites** pills. Clicking a pill follows the captured same-origin `search.nl` URL through normal browser navigation; the captured target is not revalidated at click time. The stars are Unicode `★`/`☆`, not SVG icons; this records the unchanged legacy implementation and does not waive the project SVG icon standard.

The shadow surface also contains a hard-coded-English search input. It filters only qualified type rows by their rendered text using inline `display`; native headers, information rows, unqualified destinations and other features' injected rows are not filtered. Escape clears the filter, restores the qualified rows' display values captured at mount, and blurs the input. It does not search saved-search names or data. Lifecycle cleanup removes owned UI and native bridge styles and restores the original inline `display` values for qualified rows still connected. It has no observer to handle list replacement after mount; route lifecycle reconciliation is required for a new page document.

The input has a placeholder but no visible or programmatic label. Stars have per-type `aria-label` and `aria-pressed`, but focus order, empty favorites, pill labels, keyboard interaction, contrast, forced colors, zoom, long search type names, localization, and screen readers require review. Runtime text such as **Favorites**, the filter placeholder, and dynamic aria labels is English; catalog name/description use EN/FR messages.

The [manifest](./module.manifest.ts) declares Classic support, Redwood and Next `needs-uat`, Chromium/Firefox/Safari support, and `content-document` plus `route-lifecycle` requirements. The [definition](./module.definition.ts) marks the release lifecycle `experimental` while the manifest flag is false. These declarations and tests do not establish authenticated-browser compatibility.

Relevant tests; execution receipts belong to the matching source/build qualification:

- [module UI and cleanup coverage](../../../tests/new-search-favorites.test.ts)
- [route hardening, hostile URL rejection, and repeated lifecycle reconciliation](../../../tests/p1-lifecycle-url-hardening.test.ts)
- [shadow surface and filter-clear behavior](../../../tests/shadow-dom-hardening.test.ts)
- [embedded content-document placement](../../../tests/content-dom-ui-adapters.test.ts)

The module tests additionally exercise editor-route/table rejection, zero valid destinations, an unrelated first table, ambiguous lists, header/peer-row preservation, favorite-storage preservation and repeated scope disposal with exact display-value restoration. They execute the actual module entry against controlled DOM without mocking its public boundary. They are not native Saved Search execution or authenticated-picker acceptance.

Next verification should cover actual New Saved Search pages in Classic, Redwood, and Next; storage denial and cross-tab changes; list replacement; a large type list; restoration after route change; star/pill navigation; EN/FR; keyboard, screen-reader, zoom, and forced-colors use.

## Maintenance and provenance

Project maintainer: **project owner**. The module declares the generic RaccoDeck maintainers contributor profile; it assigns no module author, primary maintainer, or backup maintainer. It declares **NetSuite Utilities** as inspiration; the [source registry](../../core/source-credit-profiles.ts) lists creator **Matt Bernstein** and marks the profile `verified`. This does not establish copied code or module lineage.
