# Save & Edit Button

Save & Edit Button is a default-off, write-risk control that clicks the native Save control identified by `#btn_multibutton_submitter`. The feature name does not establish that this control performs Save & Edit: the module sets no return-to-edit parameter or redirect. Selecting it can save the current record and navigate according to NetSuite's native behavior. RaccoDeck records intent and delegation authorization before the click, and records the outcome as unobservable afterward.

## Activation and delegated action

The feature attaches only when the route or content document query contains `e=T` or `edit=T` and a supported page-title action row exists. One activation tracks and mounts its own exact current button; preexisting or cloned untracked marked nodes are not qualified as owners and are not removed. It renders a native-styled input labelled **Save & Edit**, preferring `.uir-page-title-buttons` and otherwise `.uir-page-title-secondary-actions`. It uses the resolved content document, so embedded-content placement is covered by a fixture; the manifest still lists Redwood and Next as `needs-uat`.

On click, it locates `#btn_multibutton_submitter`. It refuses a missing, disabled, aria-disabled, stale, hidden, replaced, reconfigured, or disconnected native control. It stores an intent for `recordSaveAndEdit` with a hash of the native control/form fingerprint, then revalidates page URL, generation, control identity, visibility, disabled state, form, handlers, and fingerprint. It persists delegation authorization, revalidates once more, and calls `nativeSave.click()` only if both checks pass. A pending guard disables the RaccoDeck button, preventing duplicate clicks until the asynchronous flow settles.

The shared [high-risk audit service](../../core/storage/write-power-mode.ts) persists intent and status transitions through the [audit storage client](../../core/storage/audit-storage-client.ts). Delegation authorization here is a durable audit transition, not an additional user permission dialog. If intent persistence fails, native delegation does not start. If authorization fails or a target changes, the module records a blocked outcome where possible and does not click the native control. A thrown click call records an error. When the call returns, it records `delegated-unobservable`: returning from `click()` proves neither a saved record nor remaining in edit mode. It makes no direct record API call, backup, dry run, or custom form submission; the native control determines the actual request and navigation.

## Edit and Save from the launchers

The separately named **Edit and Save** action in Quick Actions and Command Center
resaves the current stored record through `N/record.load.promise()` and
`Record.save.promise()`. The visible page stays in view mode. After a matching
saved record ID is acknowledged and its success audit is durable, the unchanged
current view reloads. It does not click native Edit/Save controls or open a form.

Form Client Scripts are not run. Server scripts and workflows run only where
NetSuite's execution-context filters and their own conditions allow them. API
completion does not establish that every automation ran. Both EN/FR launcher
descriptions disclose the client/server distinction.

The action is offered only on record views and refuses a page already in edit
mode, preserving unsaved form work. It requires the active default-off write
feature, a registered document, real account/role/type/ID identity and positive
native Edit evidence. The Edit control is a lifetime guard and is never clicked.

A durable intent authorizes one Save within60seconds. A typed preparation verifies
the live grant and loads the stored record in standard mode. Its object stays in
short-lived MAIN metadata tied to the exact document/control/identity, expires
within30seconds, and is released on completion or error. The final execute phase
claims the one-shot Save authority again after loading, checks identity/lifetime,
consumes the native lease and saves with `enableSourcing:false` and
`ignoreMandatoryFields:false`. No mandatory-field bypass is used.

Concurrent launcher calls are suppressed until the current operation settles.
A rejected/lost/timeout Save response is never retried and never refreshes the
page. Navigation during loading prevents Save; navigation after a completed Save
prevents reloading the new page. Native Save & Edit button behavior described
above is separate. Legacy native Edit/Save continuation support remains only for
old bounded in-flight operations and its compatibility tests.

Tests exercise the actual audit/background/broker/typed MAIN receivers in original,
compact and Firefox representations. These fixtures do not establish installed
extension, authenticated account or server workflow effects. Live acceptance of
the new backend path remains to qualify on an authorized test record.

## Lifecycle and limits

One activation owns the current page controller and shared navigation/native-control subscriptions. Fresh admission reads actual host/content URLs, documents, roots, bodies and accepted frame ownership. The native control, owning frame and all host ancestors must remain visible using their own document's computed style. Host and content account/environment/role observations are compared separately, including known/unknown changes; they need not match or be present to admit a fresh explicit gesture. Record fields and these labels remain observations, not authenticated identity. Role, route, document, form, control and configuration changes retire the exact old button and permit a newly eligible current page to mount one button. Scope abort, pagehide and disable release subscriptions without removing other modules' owners. A failed post-wait property/getter guard synchronously revokes and retires the old owner, then discovers only a freshly eligible replacement; it never resumes the old gesture. The accepted document remains observed while its native control is unavailable, so a real mutation can trigger recovery.

The fingerprint covers attributes, selected form configuration and the `onclick`/`onsubmit` properties, not the full unsaved payload or every native listener. Each explicit gesture captures current properties before intent, then revalidates after intent and authorization waits and immediately before the click. A revoked gesture cannot regain authority through remount. Old asynchronous cleanup cannot reenable a replacement button.

An audit ID and timestamp are created before the first await. A lost/rejected response never causes automatic delegation or replay. At most two bounded positive reads can repair the same exact validated V2 audit with expected-status CAS; immutable identity, legacy correlation and safeguards must match. Existing terminal entries are preserved. Empty, failed, ambiguous or mismatched viewer reads remain unresolved: TTL, retention and late commits prevent a definitive negative receipt. This is opportunistic reconciliation, not exactly-once storage or a server save receipt. Failures and unresolved outcomes go to the console; no new user-facing success or audit-status UI is introduced. A dispatched click remains delegated-unobservable even after navigation, and audit failure never undoes it.

The button text is hard-coded English, while catalog name and description have EN/FR messages. It is a native input control with no custom icon. Focus, disabled/busy announcement, audit error visibility, keyboard use, screen-reader feedback, contrast, zoom, forced colors, and French runtime copy need review.

The [manifest](./module.manifest.ts) declares Classic support, Redwood and Next `needs-uat`, Chromium/Firefox/Safari support, and `content-document`. The [definition](./module.definition.ts) marks release lifecycle `experimental` while its manifest flag is false. Producer tests verify sequencing; the lifecycle/audit suite additionally uses real scopes, adapters, client/schema and background executor with authored storage/transport boundaries. These local fixtures do not qualify installed/Xray/live behavior, authenticated sessions, native save confirmation, server revisions, draft purge, BFCache, restart or whole-module UAT.

Relevant scoped tests:

- [intent, authorization, native delegation, and stale-target blocking](../../../tests/p1-central-high-risk-producers.test.ts)
- [current ownership, remount and genuine audit persistence/reconciliation](../../../tests/save-and-edit-lifecycle-audit.test.ts)
- [risk classification and alert absence](../../../tests/p0-risk-classification.test.ts)
- [audit action/operation producer boundary](../../../tests/high-risk-audit-producer-boundary.test.ts)

Next verification should cover actual record forms and native Save & Edit variants; Classic/Redwood/Next action rows; disabled/hidden controls; navigation and server-side validation failures; storage/authorization failure; route and native-control replacement during each audit step; duplicate clicks; disabling during a pending action; EN/FR; keyboard, screen-reader, zoom, and forced-colors use.

## Maintenance and provenance

Project maintainer: **project owner**. The module declares the generic RaccoDeck maintainers contributor profile; it assigns no module author, primary maintainer, or backup maintainer. It declares **SuiteAdvanced for NetSuite** and **NetSuite Utils** as clean-room inspiration through the existing [source profiles](../../core/source-credit-profiles.ts). These credits are separate from RaccoDeck authorship and do not establish copied code.
