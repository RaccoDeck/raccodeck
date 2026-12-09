# Bin Form Organizer

Bin Form Organizer is an experimental, default-off content QoL module. On the three Bin routes declared by its [manifest](./module.manifest.ts), its [entry](./module.entry.ts) adds visual section headings and a 96px scroll margin to matched field wrappers. It does not reorder fields, change field values, dispatch form events, call NetSuite APIs, or persist settings beyond the feature platform.

## What it groups

The local route helper lowercases a parsed pathname and accepts paths ending in `/app/common/inventory/bin.nl`, `/app/common/inventory/binnumberrecord.nl`, or `/app/common/item/bin.nl`; it does not make its own host or scheme check. Manifest matching is a separate platform boundary. It scans current content-document candidates matching `data-field-name`, `.uir-field-wrapper`, and a few Classic `_fs` forms. A field name comes from `data-field-name`, `nlapi-field`, a descendant ID, or wrapper ID; it is then matched by fixed English-oriented heuristics for **Bin identity**, **Location and classification**, **WMS details**, and **Status and notes**.

The first encountered wrapper in each group receives a styled `div` heading immediately before it. Later matches only receive the group marker and scroll margin. This is current DOM-order decoration, not field ordering or form semantics: duplicates/nested candidate wrappers and heuristic names can affect placement, and no accessibility heading role or localized runtime label is supplied. The module uses no SVG or interactive control. Its definition is experimental although the manifest sets `experimental: false`; Classic/Redwood support, Next `needs-uat`, Chromium/Firefox and Safari false are declarations rather than browser qualification.

## Lifecycle and limits

It resolves `uiAdapter.contentDocument` when available, otherwise the global document. A shared [observer bus](../../core/observer/observer-bus.ts) watches child-list/subtree changes only and runs the same scan directly; it has no debounce, attribute/character-data observation, scan cap, or surfaced callback failure. Editor-subtree mutations are excluded by the shared bus. This can discover later inserted wrappers, but it does not restore group placement when a field moves to another group or when the route ceases to be a Bin page in the same document.

Disable removes every matching organizer header in the active document, clears matching markers, and assigns `scrollMarginTop = ''`; it does not retain or restore a pre-existing margin, nor distinguish another node that already used its marker. A content-document replacement cleans the old active document before subscribing to the new one. Review screen-reader section structure, heading contrast/zoom/forced colors, scroll target visibility, dynamic form redraws, iframe routing and coexistence with other layout decorators.

Tests read, not executed:

- [group insertion, idempotency, route guard and value preservation fixtures](../../../tests/tampermonkey-migrations.test.ts)
- [embedded content-document placement fixture](../../../tests/content-dom-ui-adapters.test.ts)
- [shared observer consumer fixture](../../../tests/shell-aware-observer-consumers.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. This module has no `module.inspirations.ts`; those declarations do not establish individual module authorship.
