# Text Enhance Toolbar Detacher

Text Enhance Toolbar Detacher is an experimental, default-off content QoL module. It moves a qualifying native Text Enhance toolbar into a new host **inside the same textarea wrapper**, then uses a native style bridge to place that host visually to the wrapper's right. It does not invoke Clean up or another native editor action, edit textarea content, call NetSuite APIs, or persist data; moved buttons retain their native listeners because the module moves nodes rather than cloning them.

## Qualification and presentation

[The entry](./module.entry.ts) scans `.uir-text-area-wrapper` elements and considers only a direct `.uir-text-area-toolbar` child. The wrapper must contain a textarea; the toolbar must contain a recognized ToolBarPanel button, SplitButton or English `aria-label="Clean up"`; wrappers containing CodeMirror/Code editor selectors are excluded. It creates a span host, appends it to the wrapper, moves the toolbar into it, and adds a `sparkles` SVG to a qualifying Clean up button.

The [native-style bridge](../../core/ui-kit/native-style-bridge.ts) applies CSS under the manifest's declared `nativeImportantBudget` of 29: the host becomes absolute at `left: calc(100% + 6px)` with literal `z-index: 20`, native toolbar/split/menu buttons are compacted, and the Clean up label is hidden while the SVG is shown. This is not managed-overlay placement. It sets wrapper overflow to visible and position to relative when computed position is static, plus toolbar display/margin/vertical alignment. The English selectors and positioning can clip, overlap, or alter native layout; there is no localized runtime text, panel, keyboard shortcut, or separate user control. Moving direct listeners preserves them, but does not prove delegated/ancestor native behavior or focus remains equivalent. The SVG is decorative replacement presentation, not proof that the native action remains accessible in every UI.

## Restoration and lifecycle

For each toolbar it retains original parent/next sibling, wrapper, and only the inline styles it writes. Disable destroys the bridge, moves a toolbar before its original still-connected sibling when possible (otherwise appends it to its original connected parent), restores those inline styles, removes its marker/icons and host. It does not preserve a later reparenting or changes to the captured properties; if the original parent is disconnected, removing the host can detach the toolbar with it. Any pre-existing matching icon is removed. The retained map has no cap.

Enable first cleans the prior state, resolves `uiAdapter.contentDocument`, scans, and subscribes through the shared [observer bus](../../core/observer/observer-bus.ts). The bus observes child-list/subtree only, excludes editor mutations, has no debounce, no attribute/character-data tracking and no scan/retention cap; callback failures are counted only by the shared bus. A content-document replacement cleans old state before subscribing to the new document. Review toolbar focus order, native menu/button accessibility, English selector mismatch, screen reader name after label hiding, clipping/overlap, zoom/RTL/forced colors, editor redraws, iframe ownership and coexistence with other native style bridges. Manifest Classic/Redwood support, Next `needs-uat`, Chromium/Firefox and Safari false are declarations rather than qualification.

Tests read, not executed:

- [node movement, SVG shape, bridge scope and restore-order fixture](../../../tests/tampermonkey-migrations.test.ts)
- [embedded content-document placement fixture](../../../tests/content-dom-ui-adapters.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. No `module.inspirations.ts` exists, so no external inspiration or individual authorship is claimed.
