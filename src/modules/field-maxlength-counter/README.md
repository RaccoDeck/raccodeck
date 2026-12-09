# Field Maxlength Counter

`field-maxlength-counter` is an experimental, **default-on** UI Enhancement declared as **read**. It adds inline counters beside bounded text inputs and textareas, and opens a Workbench summary on action. It never writes field values, but it changes the host document DOM. The manifest declares Classic, Redwood, Next and Chromium/Firefox/Safari support; those fields are declarations rather than browser or account qualification.

## Fields, limits and count units

The entry uses `uiAdapter.hostDocument`, despite declaring the content-document capability. It scans descendant inputs/textareas bearing `maxlength`, `data-maxlength`, or an `onchange` attribute containing the exact lower-case substring `onchange_field_maxlen`. No visibility, disabled, readonly, ownership or candidate filter applies; it does not traverse iframes/Shadow DOM. Hidden, checkbox, radio, button, submit, reset, image and file input types are skipped; password fields and CSS-hidden fields are not. Global `HTMLInputElement`/`HTMLTextAreaElement` checks can reject fields from another realm. A positive limit is selected in this order:

1. native `maxLength`, excluding `-1` and `524288` even if explicitly supplied;
2. `onchange_field_maxlen(this, number)` in the inline `onchange` attribute;
3. `data-maxlength`, parsed with `parseInt`.

Zero limits are ignored. The inline handler is matched as text, not executed; `parseInt` accepts prefixes such as `80extra`, and fallback numbers have no finite/maximum check. These are attribute-derived hints, not verified server limits.

Length is JavaScript `string.length`: UTF-16 code units, not graphemes or bytes. `toLocaleString()` uses the runtime's default number locale, not the app's selected EN/FR language; the tooltip is hard-coded English. Styling is amber at 90% and red/bold at 100%; excess length produces a negative remainder. The counter neither prevents nor corrects input and does not establish NetSuite validation semantics.

## Updates, panel and lifecycle

Recognized Script execution-log From/To filters use the shared owned decoration
reserve below their native filter table, together with date hints. Counters never
move the native input/calendar or add to the filter row's flow. Each owner releases
its own lease; other fields retain the existing sibling placement. This provisional
integration still requires real-browser geometry and authenticated visual UAT.

Each counter is an owned `<span>` near its input, marked with `data-nsp-maxlength-counter="1"`; the field receives `data-nsp-mlc-field`. A per-field weak association, not immediate sibling order, keeps one counter even when a peer date hint sits between it and the input. A native parent move relocates the same counter. Scans retire connected counters whose original input was removed, including their old listeners, before decorating a replacement input. Reconciliation refreshes the current value and limit but skips unchanged text/title/styles; no self-generated child-list feedback is needed. Reusing a counter with a new activation signal rebinds its input/keyup/change listeners. The scan's return count still includes reused counters. `teardownCounters` releases known bindings as well as owned DOM/markers; activation clears previous duplicate residue while preserving peer date hints. Programmatic values need a normal input event or subsequent scan to update.

Enable creates a module-global AbortController, clears this owner's old residue, scans, then subscribes through [the observer bus](../../core/observer/observer-bus.ts) to child-list/subtree mutations on the host. Every delivered batch rescans without a cap; attribute changes are not subscribed and the entry has no `onPageLoad`. Unchanged scans do not rewrite or relocate a connected same-parent counter. Previous-host document handoff and old-scope/global-controller ownership remain separate limitations. Disable uses the document from its supplied context. Marker-based discovery is limited to nodes still found there; weak associations do not enumerate detached subtrees.

The action opens the shared Workbench. The panel is a render-time snapshot of marked fields, showing name/ID, tag name, used/max counts and status; it does not subscribe to value changes. It re-extracts limits immediately; inline counters refresh captured limits on subsequent scans. Its three heading/intro/empty translation keys are absent from the current EN/FR dictionaries, so `t()` uses English fallbacks; table headings/statuses are also English. Field names/IDs are interpolated unescaped into `innerHTML` and can become markup. Inline counters lack an accessible field association and live announcement; the table lacks header scope/caption. No module-specific SVG, focus handling or keyboard shortcut is supplied.

## Document and privacy boundary

The host-document choice means an embedded Classic content document in a Next shell is not scanned by this entry unless it is also the host. Conversely, the feature exposes current field lengths, names/IDs and limits in its Workbench panel; it does not copy values or export them. It does not redact sensitive field data, and the count itself may reveal content length during a demo. No network, NetSuite API, storage, clipboard, or write path appears in this module.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the host-document helper](../../core/dom/document.ts), and [the observer bus](../../core/observer/observer-bus.ts) were read. [field-maxlength-counter.test.ts](../../../tests/field-maxlength-counter.test.ts) was read, not executed; its happy-dom cases assert limit extraction, ignored input types, count/status formatting, attachment/teardown, summary collection and panel rendering. They do not verify real NetSuite validation, host/content handoff, dynamic mutation volume, assistive technology, or browser support.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. [module.inspirations.ts](module.inspirations.ts) references NetSuite Full Tools; the local [source-credit profile](../../core/source-credit-profiles.ts) lists `irodori.ciel` as creator. These are credit declarations, not proof of individual authorship or qualification.

## Follow-up

Validate actual limit sources and UTF-16 versus NetSuite enforcement, then decide content-versus-host ownership for Next. Product validation should cover dynamic/relocated fields, programmatic updates, repeated scope lifecycles, unsafe field labels, accessible announcements, and real shell/browser behavior before relying on the default-on counter.
