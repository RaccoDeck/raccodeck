# Page Diagnostics

`page-diagnostics` is an experimental, default-off Developer Tools module declared as **read**. It opens a Workbench panel with two different diagnostic surfaces: a page summary that displays route-derived account/page information and raw field/sublist IDs, and a separately rendered “safe” platform JSON snapshot. The manifest declares Classic, Redwood and Next support, while the definition remains experimental; this is not runtime qualification. Safari is declared unsupported.

## Main page summary

The panel attempts to resolve a same-origin HTTPS NetSuite `.nl` content target, then builds diagnostics from that document; if the helper cannot resolve one, it can retain the launch context URL. [The URL detector](../../core/netsuite/detector.ts) derives hostname, account ID, environment, page type and UI mode from the selected expected URL. This is URL/DOM inference, not proof of authentication, role, record existence, account ownership, capability, or server state.

It calls the adapter's `collectFields()` and `collectSublists()` without a module-level bound. The visible panel reports total counts, displays only the first 25 field IDs, and displays all detected sublist IDs. It does not display field values in this main table, but IDs and counts are still page data; “No field labels detected” is an imprecise empty-field message. The adapter is evidence-based and does not claim complete DOM/record coverage. There is no explicit partial, unavailable, loading, stale, or error state: zero can mean no detected DOM, an unsupported structure, or an empty page.

The main panel source can be an embedded Classic content document in a Next host. Its controls remain in the panel owner document, as fixture coverage demonstrates. The main summary does not observe later DOM/route changes and needs a rerender/reopen to refresh; the appended section's Refresh button updates only its platform JSON.

## Safe platform JSON

[platform-panel.ts](platform-panel.ts) appends a second section. It re-resolves page context from the **host** document's current URL when that is a NetSuite page, otherwise the launch context URL. It emits a fixed schema containing text-free page structural classifications; field/sublist capability states; reduced anchor records (`id`, `status`, `target`, `variant`); feature-runtime states; and observer-bus counts. It deliberately omits raw URLs, URL parameters, account IDs, field values, DOM attributes/classes, and anchor element snapshots. The safe snapshot is therefore narrower than the main page summary and should not be described as a redaction guarantee for the entire module.

Its runtime feature list contains feature IDs, requested-enabled flags, states, reasons, and timestamps. Anchor IDs/variants and feature IDs remain implementation identifiers. It reuses platform resolutions rather than a server response, so “available”, “partial”, or anchor status describes local adapter/selector evidence, not permission or business-data validity.

Refresh rebuilds the safe JSON. Copy serializes a newly built snapshot through [the clipboard helper](../../core/clipboard.ts), disables the button while pending, reports promise success/failure through an aria-live status, and restores button state. The helper uses Clipboard API when present; its document-owned textarea/`execCommand` fallback applies only when that API is absent, not after rejection. The panel supplies no deadline, cancellation or stale-generation guard. A synchronous snapshot/serialization error occurs before the promise handlers and can leave the button busy. There is no JSON file download, remote export or telemetry path in this module.

## Lifecycle and accessibility

The main entry only opens/renders Workbench content; it has no observer, timer, cache, or `onDisable` resource. The platform section subscribes to runtime state only when a lifecycle scope is supplied, and registers that unsubscribe with the scope. It provides translated/fallback heading, explanation, refresh/copy labels, SVG refresh/copy icons, an aria-live status, and a scrollable preformatted JSON block. The main summary's labels and prose are English literals, table headers do not set `scope`, and its rendered field IDs are not translated or redacted.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [platform-panel.ts](platform-panel.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the content-target helper](../../core/netsuite/feature-content-target.ts), [the anchor explorer](../../platform/netsuite/anchor-explorer.ts), and [runtime feature state](../../platform/runtime/feature-state.ts) were read. [platform-diagnostics-panel.test.ts](../../../tests/platform-diagnostics-panel.test.ts), [netsuite-dom-fields.test.ts](../../../tests/netsuite-dom-fields.test.ts), [module-lifecycle.test.ts](../../../tests/module-lifecycle.test.ts), and the Page Diagnostics case in [next-readonly-export-panel-targets.test.ts](../../../tests/next-readonly-export-panel-targets.test.ts) were read, not executed. These happy-dom fixtures cover selected detector output, safe-payload exclusions, SPA host-route refresh, scoped subscription cleanup, panel rendering, and embedded Classic reads. They do not prove production redaction against every identifier, current NetSuite DOM, clipboard success, browser support, or user permissions.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. There is no inspiration declaration or individual authorship evidence.

## Follow-up

Keep the page summary and safe export documented separately. Product validation should define bounded/partial adapter reporting, whether raw field/sublist IDs belong in a diagnostics panel, host-versus-content context rules, full sensitive-data review, clipboard timeout/cancellation behavior, and actual shell/browser UAT.
