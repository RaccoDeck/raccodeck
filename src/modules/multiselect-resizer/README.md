# Multiselect Resizer

Multiselect Resizer is an experimental, default-off content QoL module with an optional read-only workbench panel. Its [entry](./module.entry.ts) and [manifest](./module.manifest.ts) add a mouse drag grip and a selected/count badge beside visible, enabled native `select[multiple]` controls and supported NetSuite multiselect listboxes. Attachment writes inline position and minimum dimensions; dragging writes inline width/height, with no upper dimension bound. It does not select options, dispatch a form event, call NetSuite APIs, or save a record. The panel reads field-option evidence and can copy a JSON report.

## Resize targets and interaction

`minWidth` defaults to **180px** (minimum 80px) and `minHeight` to **96px** (minimum 40px); finite settings are rounded. The grip uses the native `/uirefresh/img/drag-corner.svg` image, is `aria-hidden`, has an English title, and starts one module-global mouse drag. Capture-phase `mousemove`/`mouseup` listeners resize to integer dimensions, never below those minima. There is no Pointer Events/touch/keyboard resize path, mouse-button filter, cancellation, blur guard, or per-drag ownership; a document change also does not clean old handles/maps or reset an in-progress drag.

Candidates include native multiple selects and particular Classic/NetSuite `role=listbox` or `nlmultidropdown` shapes. It rejects hidden, disabled, `aria-disabled`, readonly and its own handles using computed ancestor visibility for resize targets. It does not resize ordinary selects or unsupported widgets. Original inline height, width, min dimensions, max width and position are remembered; disable removes current-document grips/badges and restores these saved values for connected targets. Later external inline style changes can therefore be overwritten. A marked target is skipped, so its badge does not update when native selection changes.

## Read panel and copy boundary

The panel calls [field-option inspection](../../core/netsuite/field-options.ts), then keeps only `kind === 'multiselect'`; native `select[multiple]` sources are labelled `select` by that helper and are therefore absent from the report even though they receive grips. Sources are NetSuite serialized data first, then DOM listbox rows, then native selects; they are deduplicated by field ID. Data/DOM sources are not filtered with the resize visibility policy.

The helper queries before bounding and retains at most **500 final fields before this module's multiselect filter**, **2,000 option items per field**, JSON strings of at most **1,000,000 JavaScript code units**, and normalized text/value of **2,000** characters. DOM row-ID values and field IDs can bypass the text limit. `optionCount` can describe all observed options while selected counts and selected values cover only the retained prefix, without a partial flag; malformed serialized options can throw. Hierarchy depth is inferred from indentation/markers or DOM padding, not a NetSuite hierarchy contract. The table has no caption or `scope` attributes and shows only eight selected values, while Copy JSON includes the supplied URL and retained selected labels. The shared [copy helper](../../core/ui-kit/content.ts) is invoked without module timeout/signal/callback or busy/success/error UI: unavailable clipboard uses an owner-document textarea/`execCommand` fallback that clears selection, while a denied present clipboard API does not fall back, leaving outcomes silent.

## Lifecycle, accessibility and support

The content document is used for grips; the panel renders in its container document while reading the supplied content document. A shared [observer bus](../../core/observer/observer-bus.ts) watches child-list/subtree additions and removals, with no scan/map cap or debounce. The module has no EN/FR runtime localization; panel/grip/badge strings are English and the grip is not keyboard operable. The CSS drag-corner URL can load a native asset even though the module makes no explicit fetch. Review focus/keyboard resizing, pointer cancellation, screen readers, contrast/zoom/forced colors, long selected labels, copied sensitive values/URLs, dynamic listboxes, iframe replacement and coexistence with native resizers. Frame support `all`, Classic support, Redwood/Next `needs-uat`, Chromium/Firefox and Safari false are manifest declarations, not qualification.

Tests read, not executed:

- [grip, disabled/hidden exclusions and style-restoration fixtures](../../../tests/tampermonkey-migrations.test.ts)
- [embedded content/panel document and mouse-listener fixture](../../../tests/resizer-ui-adapters.test.ts)
- [badge/report fixture](../../../tests/phase1-readonly-differentiators.test.ts)
- [field-option precedence, caps, partial counts and read-only fixture](../../../tests/field-options.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. No inspiration file is present; no individual authorship is inferred.
