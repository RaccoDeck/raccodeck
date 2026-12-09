# Tab Grouping

Groups eligible NetSuite tabs by account and environment within each **normal
browser window**. It is Chromium-only, default-off and experimental. It requires
the existing optional `tabGroups` permission; no `tabs`, `bookmarks` or new host
permission is introduced by the popup correction.

New groups require the native creation event to establish their original color.
If the event API is unavailable or its listener cannot be registered, creation
is skipped. If the event is missing or delayed beyond the membership read, the
new group remains unclaimed and is not renamed or cleaned up automatically.

## Window boundary

- Native NetSuite popup windows are deliberately left independent and ungrouped.
  Panel/app/devtools windows and unavailable or unknown window types are excluded.
- Read the actual window type with `windows.get`. A NetSuite URL, an opener or
  a single tab does not establish a normal window. A normal one-tab window is
  still eligible. Window results are not cached across events.
- Startup reconciliation, account-title refresh and repair scans exclude these
  windows too. Before every group creation/join/merge, recheck the window, target
  group and fresh tab identity. An observed move/close fails closed; do not move
  tabs to a parent window or convert popups into normal windows.
- Creation explicitly supplies `createProperties.windowId`. Without it Chrome
  selects the current/focused window, not necessarily the source tab's window.
  A popup taking focus must not redirect normal-window grouping.
- Excluded ownership claims are retained when repairing normal windows. Existing
  exact-assignment disable/revocation cleanup is unchanged; this is not permission
  to delete arbitrary old groups.

## Saved groups are not bookmarks

The browser may retain a group in its saved-groups UI after its window closes.
The extension's open-group reconciliation is not a saved-group library cleaner.
The public Chrome `tabGroups` API provides no saved-group deletion or pinning
control. Do not add bookmark deletion, change browser-wide preferences, modify
profile databases or infer ownership from a saved label to work around this.
Already saved duplicates may need owner-managed cleanup; this fix prevents the
popup path from attempting new groups, not every source of duplicate saved groups.

References: [Chrome windows](https://developer.chrome.com/docs/extensions/reference/api/windows),
[Chrome tabGroups](https://developer.chrome.com/docs/extensions/reference/api/tabGroups),
[Chrome tab management](https://support.google.com/chrome/answer/2391819?hl=en).

## Ownership and remaining consolidation

The durable v2 ledger and session-only manual opt-outs retain their existing
schema/settings/credits. No change to activation policy is included in 0.1.1.
As of 2026-10-01 its risk is `session`: browser grouping changes session state.
New activation requires synchronous acknowledgement before an optional grant
request in the same gesture. Existing explicit preferences remain unchanged.
Unsupported Firefox saved/imported intent is retained without claiming a
`tabGroups` grant or executing unsupported runtime code; a missing supported
Chromium grant still blocks activation or reconciles its revoked owner.

The current source replaces title/account adoption with exact ledger claims for
both groups and tabs. A personally created matching-title group, or a tab manually
added to an owned group, remains personal. Explicit repairs persist intent,
acknowledgement and confirmed checkpoints separately from ownership. An explicit
scan reconciles interrupted work without replaying a native operation; failed
reads and a different browser-session epoch keep recovery blocked. An API that
resolves without changing native state is not a confirmed repair.

These explicit-repair controls do not qualify all automatic ownership paths.
Automatic creation outside the repair journal still has an uncertain-update
recovery gap; the general durable ownership ledger also lacks session identity.
No completion of browser-restart recovery or live session qualification is claimed.

## Validation

`tests/tab-grouping.test.ts` covers window exclusion, delayed lookups, event
handling, normal-window siblings, repair boundaries and existing ownership cases.
`tools/browser-tab-grouping.mjs` exercises the real module source and native
Chromium window/group APIs in a disposable unauthenticated profile with synthetic
pages. This does not establish behavior in an authenticated NetSuite account
or an existing user browser profile. The source fixture also checks personal
groups and manually added tabs; installed-build qualification remains separate.
