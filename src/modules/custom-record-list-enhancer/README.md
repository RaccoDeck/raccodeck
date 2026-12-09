# Custom Record List Enhancer

Custom Record List Enhancer is an experimental, default-off content QoL module. Its [manifest](./module.manifest.ts) declares the feature route and read risk. On a URL whose pathname ends in `/app/common/custom/custrecords.nl`, its [entry](./module.entry.ts) locates `table#div__body.uir-list-body` or `table#div__body`, finds an English `List` header, moves that column in header/body rows, and restyles the first link in the moved cell to look like a native button. It does not navigate or modify the anchor `href`, but it changes table-cell order and anchor DOM/attributes.

## Setting and effects

`targetColumn` defaults to **3** and is one-based. Finite values are rounded and clamped to at least 1; a large value is bounded to each row's last cell when moving, but the later style lookup still uses the unbounded target index and may style no link. The header lookup is exact case-insensitive English `List`; no localized label, fallback header, table cap, row cap, visibility check, or table-role validation exists. In each row, the source cell is the `List` label or a link at the header's original List index. A missing table/header returns false.

[The NetSuite button helper](../../core/ui-kit/netsuite-button.ts) keeps the link's native `href`, removes `dottedlink`, adds button data/classes and `role=button`, and replaces its children with a label span. The module snapshots all anchor attributes and child nodes before styling, and each row's original cells before moving. Cleanup restores only connected anchors/rows: it replaces anchor children and all attributes from the snapshot, then appends saved row cells in original order. This can overwrite concurrent native/other-module attribute, child-node, style or row-order changes. The P1 lifecycle fixture's `#list-link` has no `href`, so it does not exercise this link-styling/snapshot path.

## Lifecycle and review boundaries

The module works in `uiAdapter.contentDocument` when supplied and subscribes through the shared [observer bus](../../core/observer/observer-bus.ts), which is child-list/subtree only, direct, uncapped and not attribute-aware. Its `processing` flag has no `try/finally`, and cleanup does not reset it; an exception while applying a table can leave later refreshes blocked. Maps retain connected and disconnected rows/anchors until cleanup. `onEnable`/`onPageLoad` clean and resubscribe, while disable restores the tracked current document; no concurrency merge or external-update protection exists.

The styled anchor retains its native text, with English `List` as the helper fallback; this is not module EN/FR localization, and no SVG is added. Review table header/row associations, focus order, button role versus anchor behavior, screen readers, selection/sort/pagination redraws, large tables, content-frame replacement, route validation and coexistence with native list refreshes. Manifest Classic support, Redwood limited, Next not applicable, Chromium/Firefox and Safari false are declarations rather than qualification.

Tests read, not executed:

- [column movement and connected-node restoration fixture](../../../tests/tampermonkey-migrations.test.ts)
- [embedded content-document link/button ownership fixture](../../../tests/shell-aware-observer-consumers.test.ts)
- [route lifecycle and snapshot fixture](../../../tests/p1-lifecycle-url-hardening.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. No inspiration file is present; this does not establish individual authorship.
