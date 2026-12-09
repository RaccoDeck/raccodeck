# Console Module Loader

`console-module-loader` is an experimental, default-off Developer Tools module,
classified **debug**. Its only entry hook is `onAction`; enabling it or loading
a page does not itself expose modules. It has no feature settings or dependency.

## Action and exposed values

An explicit action records a high-risk intent, then invokes the typed
`exposeConsoleModules` page operation. The actual
[page handler](../../../public/page-bridge.js) loads `N`, `N/currentRecord` and
`N/record`, assigns `window.N`, and copies **every enumerable property of N**
to `window[propertyName]`. It does not check ownership or restore overwritten
globals. The audit target `window.console.N` and payload naming only
`N/currentRecord,N/record` do not describe the full actual exposure.

The handler calls `currentRecord.get()`. When its ID and record type pass the
local format checks, it attempts `record.load({ isDynamic: false })`; on failure
it logs a warning and retains the current-record object. It exposes
`window.recId`, `window.recType` and `window.currentRec`. If obtaining the
current context throws, old globals are not cleared. The boolean success result
can therefore coexist with an unavailable reload or stale record globals.

This publishes live API/record objects into the page; it is not a snapshot or
sandbox. The exposure action itself does not save/delete a record, but exposed
APIs remain callable by page/console code with the session's privileges.

## Intent, transport and lifetime

The entry records visible role and page URL. Failed intent storage stops launch.
It compares the host URL immediately after the intent and after the page call,
but does not re-read the role, check a lifecycle signal or lock concurrent clicks.
A changed URL after execution is audited as cancelled; that does not undo effects.
Final audit failures and runtime errors go to the console; the durable outcome
can remain pending. No result panel or live status announcement is created.

The shared [client](../../core/page-bridge/page-bridge.ts) requests 15 seconds.
The [background](../../core/page-bridge/page-read-background.ts) checks extension
sender, tab/frame, approved HTTPS host, target, schema and correlation. The
packaged handler validates the envelope, URL and expiry before starting.
The request contains no feature ID or intent proof, and this receiver does not
independently enforce this module's enabled state, acknowledgement or live role.
Validated transport is not account authorization.

Waiting timeouts do not interrupt code already running or retract globals.
The client contains a Firefox MAIN fallback, but the current read receiver
returns an error without selecting that fallback when both executors are
unavailable. Firefox operation cannot be inferred from that helper's presence.

If the page has no `require`, the handler may load hidden native pages:
the current record in edit mode, country AF edit, task list, then preferences.
Successful iframe/`window.__nspRequire` are retained. A never-loading iframe is
not bounded by the post-load polling counter. The outer timeout only bounds
waiting, not those resources or native page-loading effects.

There is no module cleanup hook or revocation of exported globals. The entry
stores no drafts/settings and has no copy/download action, but its audits persist
through the shared audit service and exposed objects remain in the page.

## Declared support and evidence

The manifest declares Classic/Redwood supported, Next blocked, host-document
capability, and Chromium/Firefox/Safari flags. The definition remains experimental;
Safari is not supported by the project security policy. Declarations are not UAT.

Read-only documentation review:
- [UI contract fixture](../../../tests/console-module-loader-ui-contract.test.ts)
  checks declarations and the absorbed `load-n-module`/`record-to-console`
  aliases; its title does not establish actual MAIN-world browser execution.
- [Producer fixture](../../../tests/p1-central-high-risk-producers.test.ts) mocks
  exposure/audit and asserts intent-before-call plus outcome classification.
- [Page handler fixture](../../../tests/page-bridge.test.ts) evaluates the real
  packaged handler with mocked NetSuite modules and checks current record globals.
  This is stronger than transport mocks, but not authenticated permission/UAT proof.

No fixture, product code, browser or NetSuite operation was executed for this README.

## Provenance and follow-up

[Manifest](module.manifest.ts), [definition](module.definition.ts) and
[contributors](module.contributors.ts) declare collective RaccoDeck maintenance,
not individual authorship. [Inspiration](module.inspirations.ts) references
`netsuite-utilities`; the [public profile](../../core/source-credit-profiles.ts)
names Matt Bernstein. Attribution and qualification remain incomplete.

A separate product plan should align audit labels with actual exposure, define
global ownership/revocation and stale record clearing, bound auxiliary resources,
reconcile Firefox execution and test enabled-state/role/target continuity.
