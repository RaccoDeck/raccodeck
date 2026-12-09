# Fixed Sublist Columns

Fixed Sublist Columns is a default-off, read-risk inline layout adjustment. On a NetSuite page it marks matching sublist containers and injects scoped native-bridge CSS to make the container scrollable, optionally freeze headers and the first table column, and constrain height. It does not modify record values, submit forms, or write account data.

## Activation and settings

The feature runs on page load or enable only for a NetSuite page URL and applies in `context.uiAdapter.contentDocument` when present. It selects `.uir-machine-table-container`, `.uir-list-table-container`, `div[id$="_splits"]`, and exactly `div[id$="_form"] .listtable`. It adds a module marker and active class to every matching container; it does not generate a wrapper.

`freezeHeader` defaults to true and makes known header selectors sticky at top zero. `freezeFirstColumn` defaults to true and makes first **child** cells sticky at left zero, rather than the first visible column. `maxSublistHeightVh` defaults to 70 and is directly interpolated as a viewport-height maximum with no numeric clamp. Native CSS uses `!important`, module markers, and z-index values; evaluate stacking, backgrounds, and scroll ownership with other table tools on real pages.

## Lifecycle and limitations

Each application replaces the addressed document's prior module native-style bridge, then marks current matches. This entry uses CSS and markers, not inline property setters. The bridge restores captured marker values and removes its own stylesheet; cleanup also removes the active class from matches still in the document. A detached container retained elsewhere can keep that class, although its bridge marker is restored. An earlier document is cleaned only when addressed; the entry does not track document replacement or observe new tables. It does not preserve a pre-existing active class with the same name. See [entry](./module.entry.ts), [content-document resolver](../../core/netsuite/content-document.ts) and [native-style bridge](../../core/ui-kit/native-style-bridge.ts).

[Fixed Sublist Headers](../fixed-sublist-headers/README.md) remains a separate active module. Its optional first-visible-cell behavior, offset and height formula differ from this module's first-child, top-zero and viewport-height rules. Separate markers do not prevent both CSS rules from applying to the same table; test both activation orders, hidden first cells, scrolling and disabling either module. No coexistence failure was reproduced in this documentation lot.

The manifest declares Classic and Redwood support and Next `limited`; Chromium and Firefox are declared supported and Safari unsupported. These are metadata declarations, not installed-browser or authenticated NetSuite evidence. Runtime UI is CSS-only; catalog strings use EN/FR keys. Sticky column/header reading order, keyboard scrolling, screen-reader behavior, zoom, forced colors, narrow layouts, huge sublists, iframe replacement, and coexistence with Fixed Sublist Headers require UAT.

Relevant tests, not executed for this documentation change:

- [selection, injected CSS, settings, and cleanup](../../../tests/fixed-sublist-columns.test.ts)
- [feature presets](../../../tests/feature-presets.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The module declares generic RaccoDeck maintainers, not a module author or primary/backup owner. It declares **NetSuite Fixed Sublist Headers** as inspiration; the [source registry](../../core/source-credit-profiles.ts) lists **Kayla Otterness (Kuhlman)** and marks the profile `verified`. This does not establish copied code or lineage.
