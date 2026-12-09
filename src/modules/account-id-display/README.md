# Account ID Display

`account-id-display` is an experimental, default-off Navigation feature with declared **read** risk. It adds inferred account-ID badges or copy controls to eligible account-switcher rows, a current-account line, and supported My Roles rows. It copies an identifier to the clipboard when a user activates its control; it does not verify account identity, navigate, or switch an account.

## Account-ID sources

The implementation in [module.entry.ts](module.entry.ts) uses different sources per surface:

- Account-menu rows: link `company`/`compid`/`account`/`c`, then its local `company` parser, then the host candidate. Link matching/parsing does not validate origin or protocol.
- Current-account line: host candidate only. A generic hostname label such as `SYSTEM` can become an ID candidate.
- My Roles: embedded script mapping by normalized account name/environment, then the first run of five or more digits anywhere in the account-button text, not necessarily a leading ID.

The [shared My Roles map](../account-switcher-shared.ts) reads global `document`/`location`, independently of this module's adapter host. It parses `script[id^='data_']` JSON containing `allAccounts`, without size/record limits or per-entry shape validation. Duplicate name/environment keys overwrite earlier entries; unknown environment types default to Production. Even an empty map is cached without document/account/role identity or TTL. This module does not reset that cache. A copied value is not a verified account identity.

UI insertion uses the adapter's **host document**. Role-switch links lose copy buttons and receive no new ID control. `detachedCopyButton=true` (default) deduplicates menu buttons; false appends a new inline badge on every pass without deduplication. Current-account controls are always detached; My Roles controls remain inline. Existing My Roles badges are skipped without refreshing their ID. Current-account label discovery rejects nodes containing buttons, so a previously annotated label may no longer be selected for refresh.

My Roles row detection recognizes only English Production/Sandbox/Release Preview. Account Badges can rewrite these labels before ID annotation and thereby make rows ineligible. Shared popover discovery checks positive geometry, not computed visibility or `aria-hidden`. There is no row/candidate cap or complete/partial result.

## Copy result and interaction guards

Clicking reads the control's stored ID without checking the current link/account. It first calls global `navigator.clipboard.writeText`; on rejection/unavailability it creates a textarea in whichever document is active at that later moment. It selects the textarea, calls `execCommand('copy')` and removes it, without restoring prior focus/selection. A false fallback result still leads to “Copied”; an exception can leave the textarea behind and is swallowed by the click handler. There is no deadline, cancellation, busy-state serialization or current-document check.

On a successful promise path the control changes title/ARIA text and CSS state for 1.4 seconds. Existing timers are replaced only for the same button; timers and the 2.5-second interaction-burst timer are not disposed globally. Capture-phase pointer/mouse/click guards stop surrounding menu behavior. Capture keydown/keyup also prevent Enter and Space without manually invoking the button, which can block keyboard activation in some event sequences. The visual copy glyph is CSS pseudo-element artwork, not an SVG control; a visually hidden text label supplies the accessible name.

## Lifecycle and coexistence

The runtime installs a native style bridge, body child-list observer, interaction handlers and animation-frame/deferred passes at 0, 60 and 180 ms. The Role Account Switcher owner gate skips new popover annotation; it does not remove existing controls or gate My Roles processing. Repeated detached-button decoration replaces label children and marks each new label; the bridge retains touched nodes until destruction. Annotation-generated mutations can schedule further work, particularly during the observer burst; no lifetime work bound is established.

Disable cancels scheduled annotation passes, removes its own bridge, generated badges/copy controls/row markers, observer, and registered listeners. It cannot establish a baseline for all native structure it decorates, and the single active-document globals make cross-document handoff/repeated mounting an integration boundary. Attribute-only changes are not directly observed; a later relevant mutation or interaction may be required to refresh values.

## Language, privacy, and declared support

Button labels such as “Copy Account ID” and “Copied Account …” are runtime English literals. The catalogue has EN/FR strings, but they do not prove translated runtime labels. Account IDs become visible in menu/My Roles DOM and are copied as plaintext, so they may be exposed to screen sharing, clipboard history, or other local consumers. The manifest declares Classic/Redwood/Next and Chromium/Firefox support, Safari false; the module remains experimental and no UAT was run.

## Evidence and provenance

The account-ID portions of [tests/navigation-tools.test.ts](../../../tests/navigation-tools.test.ts) and [tests/shell-aware-style-helpers.test.ts](../../../tests/shell-aware-style-helpers.test.ts) were read, not executed. They use mocked geometry/clipboard behavior to exercise inferred fixture IDs, host-document bridge ownership, role-row exclusion, click propagation prevention, owner gating, and cleanup. They do not prove clipboard fallback outcome, keyboard activation, account authorization, script mapping accuracy, privacy, browser support, or real My Roles pages.

[module.contributors.ts](module.contributors.ts) declares the collective RaccoDeck maintainers profile. No inspirations file is present. This is a contributor declaration, not individual authorship or qualification proof.

## Follow-up

Before product expansion, define an authoritative ID source and privacy/display policy, resolve fallback result handling and keyboard activation, and specify timer/document ownership. Validate duplicate and stale link/host/My Roles data, clipboard permissions, focus and assistive technology, EN/FR, role-account-switcher coexistence, and live shell behavior in an authorized test plan.
