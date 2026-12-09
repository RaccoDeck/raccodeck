# Browser Context Menu

`browser-context-menu` installs a RaccoDeck submenu in browser page, selection
and link context menus. The definition is experimental and default-off, with
read risk and optional `contextMenus` permission. Manifest
`experimental: false` does not establish readiness. Chromium and Firefox are
declared supported, Safari unsupported. See
[module.manifest.ts](module.manifest.ts) and
[module.definition.ts](module.definition.ts).

## Entries and target selection

One root and ten fixed children use the shared NetSuite URL match patterns.
Copy menu path and Copy record ID are direct page actions. The other eight
launch Command Center, URL Context Tools, Page Local Index, Field ID Overlay,
Record Inspector, Record Exporter, Quick Search Palette and Split View Shell.

Copy ID starts hidden. When available, `onShown` checks the hostname, a positive
numeric query `id`, and absence of a pathname beginning `/next/`. This is not a
complete business-record route check. The update and refresh are not awaited in
sequence; errors are swallowed. Without the optional shown/update APIs, this
item can remain hidden. Other entries are not filtered by effective feature
state, permissions or page applicability.

The handler uses page URL/tab metadata and always sends to frame 0. It ignores
the clicked link, selection text and clicked frame ID. It does not obtain a new
tab snapshot or verify account/role/content identity at the click.

## Direct copy versus feature launch

The preliminary menu check validates the hostname only. Both
[feature-actions.ts](../../core/messaging/feature-actions.ts) and
[direct-page-actions.ts](../../core/messaging/direct-page-actions.ts) then require
HTTPS on allowed NetSuite hosts, no credentials or custom port, and a valid tab.
They bind a request ID, version, expected URL and expiry to the top frame.

Feature messages use `activateIfDisabled: true`. The
[content runtime](../../content-runtime.ts) checks extension sender, page bypass,
top frame and expected URL, then calls the shared
[launch boundary](../../core/content-orchestrator.ts). That boundary checks
feature availability, activation/consent, dependencies, settings, browser/frame,
exclusions, UI compatibility and current URL/policy before execution. Its
successful response is not proof of a downstream module operation. Feature
messages have a default 15-second waiting timeout; expiry does not cancel work
already started.

Direct copies use a 15-second request expiry but **no sender waiting timeout**.
The receiver validates sender/target and awaits the shared clipboard helper.
It does not re-check the browser-menu toggle, deduplicate direct copies, or
revalidate the URL after copying. The response must contain `ok: true` and the
matching request ID. The menu discards returned failure and caught errors, so
clipboard and launch failures can be silent.

## Permission and lifecycle

This entry requires the native API; it does not request permission itself.
Enable/disable operations run through one queue and remove only the eleven
owned IDs, never all browser menus. Enable removes old IDs, creates the complete
set sequentially, then registers listeners. Partial failure attempts cleanup;
normal cleanup failures remain retryable.

The native-operation wrapper applies its one-second deadline only to the
callback/non-Promise path. A returned Promise can wait indefinitely and stall
the queue. A timeout does not cancel the native operation.

Cleanup retains the exact API object for listener removal. Permission absence
can be confirmed by `permissions.contains`, with up to three checks while the
API disappears, or by an explicit revocation signal. Two confirmed-revocation
paths clear click/API state without resetting the shown-listener flag. Shown
registration also sets its ownership flag after adding the listener, leaving
partial-registration handling to improve. Native revocation is not evidence
that all local listener state is clean.

## Language, evidence and provenance

Native browser menus own keyboard and screen-reader interaction. All menu titles
are English literals; there is no EN/FR lookup or custom icon surface.

Selected bodies in [browser-context-menu.test.ts](../../../tests/browser-context-menu.test.ts)
were read, not executed. They assert item construction, sample Copy ID visibility,
message arguments and callback-based lifecycle/revocation with mocked browser
APIs. The feature-dispatch fixture returns a minimal mocked response; it does
not exercise the real receiver. Revocation fixtures without `onShown` do not
prove shown-listener cleanup or Promise deadlines. Installed Chromium/Firefox,
grant/revoke, navigation, iframe and clipboard behavior remain to qualify.

The local [source profiles](../../core/source-credit-profiles.ts) credit
NetSuite Utils (George Harrington), NS Quick Actions (VerdeOS) and SuiteAdvanced
for NetSuite (Adam Smith / burkybang) as inspirations. Collective RaccoDeck
maintenance is declared; individual authorship is not established.
