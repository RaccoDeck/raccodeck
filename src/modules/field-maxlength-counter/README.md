# Field Maxlength Counter

`field-maxlength-counter` is a **default-on** UI Enhancement declared as **read**. It shows counters for bounded text inputs and textareas and opens a Workbench summary on action. The manifest declares Classic, Redwood, Next and Chromium/Firefox/Safari support.

## Fields, limits and count units

The entry uses `uiAdapter.hostDocument`, despite declaring the content-document capability. It scans descendant inputs/textareas bearing `maxlength`, `data-maxlength`, or an `onchange` attribute containing the exact lower-case substring `onchange_field_maxlen`. No visibility, disabled, readonly, ownership or candidate filter applies; it does not traverse iframes/Shadow DOM. Hidden, checkbox, radio, button, submit, reset, image and file input types are skipped; password fields and CSS-hidden fields are not. Global `HTMLInputElement`/`HTMLTextAreaElement` checks can reject fields from another realm. A positive limit is selected in this order:

1. native `maxLength`, excluding `-1` and `524288` even if explicitly supplied;
2. `onchange_field_maxlen(this, number)` in the inline `onchange` attribute;
3. `data-maxlength`, parsed with `parseInt`.

Zero limits are ignored. The inline handler is matched as text, not executed; `parseInt` accepts prefixes such as `80extra`, and fallback numbers have no finite/maximum check. These are attribute-derived hints, not verified server limits.

Length is JavaScript `string.length`: UTF-16 code units, not graphemes or bytes. `toLocaleString()` uses the runtime's default number locale, not the app's selected EN/FR language; the tooltip is hard-coded English. Styling is amber at 90% and red/bold at 100%; excess length produces a negative remainder. The counter neither prevents nor corrects input and does not establish NetSuite validation semantics.

## Updates, panel and lifecycle

Suitelets show one compact badge next to the focused field. It uses RaccoDeck's shared overlay manager to stay outside the form and let pointer events pass through. The badge follows the field on scroll and resize and disappears when focus leaves the field. The Workbench reads field limits directly from the page, including fields that have never been focused.

Recognized Script execution-log From/To filters use the shared owned decoration
reserve below their native filter table, together with date hints. Counters never
move the native input/calendar or add to the filter row's flow. Each owner releases
its own lease. Other fields on standard pages use sibling placement. This provisional
integration still requires real-browser geometry and authenticated visual UAT.

Each counter is an owned `<span>` near its input, marked with `data-nsp-maxlength-counter="1"`; the field receives `data-nsp-mlc-field`. A per-field weak association, not immediate sibling order, keeps one counter even when a peer date hint sits between it and the input. A native parent move relocates the same counter. Scans retire connected counters whose original input was removed, including their old listeners, before decorating a replacement input. Reconciliation refreshes the current value and limit but skips unchanged text/title/styles; no self-generated child-list feedback is needed. Reusing a counter with a new activation signal rebinds its input/keyup/change listeners. The scan's return count still includes reused counters. `teardownCounters` releases known bindings as well as owned DOM/markers; activation clears previous duplicate residue while preserving peer date hints. Programmatic values need a normal input event or subsequent scan to update.

Enable clears this owner's old residue and subscribes through [the observer bus](../../core/observer/observer-bus.ts) to child-list/subtree mutations on the host. Standard pages rescan bounded fields. Suitelets inspect only the focused field. Each activation owns its listeners and subscription, and disabling the feature releases that activation’s controls.

The action opens the shared Workbench. The panel is a render-time snapshot of bounded fields showing name/ID, tag name, used/max counts and status. It reads the limits when it renders and displays field names and IDs as text. Its heading, introduction and empty state use English fallbacks. Counters are visual indicators.

## Document and privacy boundary

The host-document choice means an embedded Classic content document in a Next shell is not scanned by this entry unless it is also the host. Conversely, the feature exposes current field lengths, names/IDs and limits in its Workbench panel; it does not copy values or export them. It does not redact sensitive field data, and the count itself may reveal content length during a demo. No network, NetSuite API, storage, clipboard, or write path appears in this module.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the host-document helper](../../core/dom/document.ts), and [the observer bus](../../core/observer/observer-bus.ts) were read. [field-maxlength-counter.test.ts](../../../tests/field-maxlength-counter.test.ts) was read, not executed; its happy-dom cases assert limit extraction, ignored input types, count/status formatting, attachment/teardown, summary collection and panel rendering. They do not verify real NetSuite validation, host/content handoff, dynamic mutation volume, assistive technology, or browser support.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. [module.inspirations.ts](module.inspirations.ts) references NetSuite Full Tools; the local [source-credit profile](../../core/source-credit-profiles.ts) lists `irodori.ciel` as creator. These are credit declarations, not proof of individual authorship or qualification.

## Follow-up

Validate actual limit sources and UTF-16 versus NetSuite enforcement, then decide content-versus-host ownership for Next. Product validation should cover dynamic fields, programmatic updates, accessible announcements, and real shell/browser behavior.
