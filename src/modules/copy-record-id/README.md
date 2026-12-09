# Copy Record ID

`copy-record-id` is an experimental, default-off QoL declaration with a stated **read** risk. Its current [module entry](module.entry.ts) has no `onEnable`, `onPageLoad`, `onAction`, or copy routine: it only removes remnants of a retired standalone `#nsp-copy-record-id-btn` overlay when disabled. It does not currently create the floating button promised by the EN/FR description.

## The active Copy ID path

The operational **Copy ID** control is instead a direct quick action owned by [Contextual Actions Toolbar](../contextual-actions-toolbar/module.entry.ts). [The shared definition](../../core/quick-actions.ts) classifies it as `copy-record-id`, requires a record ID, places it in the Tools section, and labels it “Copy ID”. When selected, the toolbar obtains the record ID from `getQuickActionContext(url, contentDocument)` and writes that string through its clipboard dependency or [shared clipboard helper](../../core/clipboard.ts).

The direct action is available based on the toolbar’s page and record-ID guards, rather than this module’s preference. It has no `featureId`, and the quick-action filter only checks explicit enabled feature IDs for high-risk feature actions. Therefore the active module’s own default-off toggle is not consulted by this copy path; availability still depends on the contextual toolbar being mounted and on its contextual-action decision. This documentation does not establish that every record-like URL is correctly classified.

Record identity comes from the route context: an `id` query parameter is accepted as returned by the URL parser, or Next routes use the shared record-route parser. The retired entry has a separate unused helper that similarly accepts any query `id` or a positive numeric Next path segment; it does not validate account, record type, permission, or that a DOM record matches the URL. The toolbar reports an error when no ID is available, but this module itself renders no copy feedback.

There are other shared Copy ID entry points; their behavior is not identical:

| Surface | Identity and copy boundary |
| --- | --- |
| Contextual toolbar | Query `id` or positive numeric Next route segment; page classification also gates the action. The shared helper uses the owner Clipboard API, with a textarea fallback only if that API is absent. Rejection propagates to toolbar feedback. |
| [Command Center](../command-palette/module.entry.ts) | Its separate helper uses query `id` only, so a Next path alone does not add this command. It calls the host Clipboard API optionally; an absent API can resolve without copying. |
| [Browser context menu](../browser-context-menu/module.entry.ts) | Menu visibility requires a positive numeric query `id` and excludes `/next/`. The [direct request](../../core/messaging/direct-page-actions.ts) validates HTTPS NetSuite build routes, expiry and an exact top-frame target; the [receiver](../../content-runtime.ts) copies a nonempty route ID through the shared helper. This does not prove record existence or permissions. |

These actions belong to their respective surfaces, not the retired module preference. Query-ID validation, Next support and clipboard outcomes therefore need a common product decision. The shared clipboard fallback has no deadline, cancellation or previous-focus restoration, and a thrown `execCommand` can leave its textarea behind.

## Lifecycle and UI boundary

The entry’s cleanup clears an old feedback timer, releases an old overlay lease, removes the old button from its remembered host document (and a supplied different document), then clears its module globals. Removal is by ID, without proving that this instance created the node. No code in this entry acquires those resources now. It should be treated as retirement cleanup, not evidence of a currently mounted button, overlay, timer, keyboard shortcut, SVG icon, or iframe behavior.

The current user-facing catalogue name and EN/FR description still describe a floating Copy Record ID button. That is a stale declaration relative to the entry. The manifest declares Classic, Redwood, Next, and Chromium/Firefox/Safari support, while the definition remains experimental; these declarations do not replace browser or account UAT.

## Evidence and provenance

[tests/record-helper-ui-adapters.test.ts](../../../tests/record-helper-ui-adapters.test.ts) and the relevant body of [tests/contextual-actions-toolbar.test.ts](../../../tests/contextual-actions-toolbar.test.ts) were read, not executed. The former asserts that the retired entry leaves no button or overlay in a happy-dom Next fixture. The latter checks that the shared menu exposes Copy ID and passes a fixture ID to an injected copy function. They do not prove clipboard success, current NetSuite routing, toolbar mounting, or support in a real browser.

Selected cases in [tests/navigation-tools.test.ts](../../../tests/navigation-tools.test.ts) and [tests/browser-context-menu.test.ts](../../../tests/browser-context-menu.test.ts) were also read: they assert command presence and mocked menu visibility changes, not successful live copies. The generic [clipboard tests](../../../tests/clipboard.test.ts) exercise `core/dom/clipboard.ts`, a different helper from this toolbar's `core/clipboard.ts`; they cannot establish its cancellation/fallback behavior.

The manifest and [module.contributors.ts](module.contributors.ts) declare the collective `RaccoDeck`/RaccoDeck maintainers profile. Its local inspiration is [NetSuite Utilities](../../core/source-credit-profiles.ts), whose registry creator is Matt Bernstein. These are credit declarations, not proof of individual authorship or qualification.

## Follow-up

Before restoring or removing the declaration, decide whether the standalone preference should govern the shared action, then align the stale EN/FR description and manifest capabilities. A product validation should cover route/record identity, toolbar absence, clipboard failure and focus behavior, iframe ownership, keyboard access, and actual Classic/Redwood/Next pages.
