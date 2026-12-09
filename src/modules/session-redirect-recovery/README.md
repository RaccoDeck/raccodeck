# Session Redirect Recovery

Session Redirect Recovery is an experimental, default-off, background session-risk module. Once enabled, it watches NetSuite tab URL updates and can change a same-host login tab to its original `/app/` redirect target after another tab appears to move from the login route to a non-login `/app/` URL. This is real `browser.tabs.update` navigation, not a passive redirect suggestion. It neither submits credentials nor observes whether the target page eventually loads or the server accepts the resulting session.

## Matching, tracking, and automatic recovery

[The entry](./module.entry.ts) accepts only standard-port HTTPS NetSuite hostnames without userinfo. A source must have the exact `/app/login/secure/enterpriselogin.nl` pathname and a `redirect` parameter. Its target must be HTTPS, on exactly the same hostname, outside that login route, and begin `/app/`. The target path is not a small allowlist: it can include Suitelets and other write-adjacent `/app/` routes. `getAuthenticatedNetSuiteHost()` is only this URL heuristic; an `/app/` URL is not proof of server authentication.

On enable it seeds recognized login tabs. It stores up to 500 observed login tabs and campaigns in `browser.storage.session` under `nsp.sessionRedirectRecovery.campaigns.v1`. An observation contains a tab ID, hostname and SHA-256 fingerprint of hostname plus target; a campaign also contains attempt count and timestamps. The raw login/redirect URL is not retained in that state, but tabs, hostname and timing remain identifying browsing metadata. The state has no account, role, window, or user identity. Malformed/read-error state becomes empty; when session storage is unavailable, reads become empty and automatic tracking/recovery becomes a no-op. This is an implementation limit, not a live-browser result.

Event and campaign-state operations are serialized through a process-local promise queue; this does not serialize whole manual-receiver batches, and manual quota reservation queues only that reservation. A login-to-heuristically-authenticated transition makes campaigns for other matching login tabs and attempts one immediately, then schedules at offsets 15 seconds and 45 seconds from campaign start. The recorded delay array is `[0, 15000, 45000]`, so a retained campaign has at most three navigation attempts. Each attempt rereads the login target tab and requires the same login URL, target fingerprint and hostname before navigating; it does not revalidate the originating heuristically-authenticated tab or a role. A changed/closed/non-login target is removed or skipped. A later login transition can replace a campaign for the same tab, so the ceiling is not lifetime-wide. There is no page-load-completion observation, cancellation control, retry backoff beyond those three offsets, role/cookie-store/window isolation, or recovery/rollback after a dispatched navigation.

The automatic path writes an audit intent per target before it authorizes and delegates navigation. It rechecks the login target URL/identity before and after authorization and again before the effect; a failure to persist the per-tab intent prevents that navigation. A completed `tabs.update` is reported as `delegated-unobservable`, not as a completed page load. Failure to finish audit state can leave a durable nonterminal record even after a navigation. Disabling removes listeners, clears known alarms and removes the session-state key; an already dispatched navigation cannot be undone.

## Manual Studio route and guards

Session Browser Studio has a separate manual receiver in [background-actions](../session-browser-studio/background-actions.ts), with its wire schema in [session-browser actions](../../core/messaging/session-browser-actions.ts). It validates the request schema/source/version, sender extension/tab/frame/document identity, same NetSuite host, a document nonce challenge, current source URL and role, explicit Session Browser Studio enablement, and durable audit intent/authorization. It then calls this module with `bypassEnabled: true`, `auditPerTab: false`, a one-time owning authorization callback, and source revalidation before effects. The manual route reports aggregate scanned/recovered/skipped/failed counts to Studio; its 15-second client message timeout is not cancellation of background work.

The direct automatic path does not have those initiating-document nonce and role challenges because it is driven by tab events. Both paths query all `https://hostname/*` tabs, restrict the actual login source/target as above, and test that a target has not changed immediately before navigation. In the manual path, quota reservation occurs after that final target/source check and is not atomic with `tabs.update`. The manual quota is stored in the same campaign state; unavailable or lost session storage can undermine that retained bound. A `recovered` count means `tabs.update` resolved, not that a sign-in or target page succeeded.

Audit URLs remove query and fragment values and audit payloads use hashes/markers. This limits audit disclosure but does not make the browser-tab URLs, state metadata or Studio request context anonymous. The module has no UI text of its own; its catalog name/description have EN/FR keys. Its manifest declares Classic/Redwood/Next and Chromium/Firefox support, with Safari false. Validate real account routing, multiple windows/tabs, navigation races, extension-worker restart, storage unavailability, login changes, target outcomes, EN/FR Studio controls, keyboard/screen-reader feedback and browser behavior before treating those declarations as support.

Relevant tests were read, not executed for this documentation change:

- [URL authority, same-host target, and audit URL fixtures](../../../tests/session-redirect-recovery.test.ts)
- [campaign start, exact-host isolation, retry ceiling, and manual quota fixtures](../../../tests/session-redirect-recovery-campaign.test.ts)
- [Session Browser Studio receiver and action safety coverage](../../../tests/session-browser-studio.test.ts)

Campaign fixtures mock browser tabs, alarms, session storage and audit helpers. Studio fixtures inspect the real receiver with mocked browser/storage APIs. Neither proves successful authentication, exact browser alarm timing or live target-page effects.

## Maintenance and provenance

Project maintainer: **project owner**. The module declares generic RaccoDeck maintainers as contributors and declares no inspiration file. Neither fact establishes module authorship, ownership, or external provenance.
