# File Cabinet Write Lab

`file-cabinet-write-lab` is an experimental, default-off File Cabinet launcher,
classified **destructive**, with `command-palette` dependency. It opens the shared
Workbench and reads the feature toggle when rendering. It creates/replaces/deletes
persistent plaintext files and offers a separate native upload assistant.

## File operations

The generated name is `<marker>-file-cabinet-lab.txt`; an empty marker falls back
to a RaccoDeck label. Contents are two generated lines, including created/updated
revision text. The marker is optional and is **not** ownership or deletion proof.
There is no per-operation typed confirmation phrase; deprecated confirmation
arguments and legacy power-mode parameters do not add a protection.

| Action | Actual operation |
| --- | --- |
| Create | Create/save generated PLAINTEXT through N/file in an entered/current signed numeric folder. |
| Replace | Load the entered positive file ID, create/save a new file, then delete the original only after a valid distinct new ID. |
| Delete | Load the entered ID, validate a name/folder snapshot, then invoke N/file.delete. |

Replacement does not validate original contents, marker, file type, folder
ownership or deployment references and takes no backup. It changes the file ID,
not the contents of the same file. Deletion does not require a matching marker.
Save/delete exceptions after invocation yield an unknown outcome, since an effect
may already have happened. The panel also handles a partial replacement result,
but the current public runner reports delete-call exceptions as unknown.
There is no transaction or automatic rollback.

The module remembers one artifact in memory and clears it on a subsequent render
with a different origin/account/visible-role/path/folder context. Those values
are contextual labels, not server authorization. The artifact is not cleared by
a module disable hook. An entered arbitrary file ID remains a possible target.

## Audit and recovery boundaries

The shared [audit service](../../core/write/file-write-audit.ts) validates the
bound operation, stores intent before dispatch and checks scope cancellation and
visible-role continuity before launch. Failure to store intent prevents launch.
The role comparison can match two unavailable values; it is not authentication.
A launched operation is not cancelled when the scope later ends.

[Typed receiver](../../core/page-bridge/page-write-background.ts) and
[public runner](../../../public/page-write-runner.js) enforce generic sender,
host/URL, schema, correlation, expiry, content hash and result checks.
File operations do not carry feature/intent/marker ownership proof for independent
receiver enforcement. NetSuite permissions still govern API calls.
N/file may be unavailable in client context; a capability probe is diagnostic,
not permission or successful-write proof. Hidden require-fallback native pages
may be loaded through the shared runner.

Create/replace/delete share a per-panel busy group. A per-host-document WeakMap
reserves up to 100 operation fingerprints, including in-flight operations.
Partial/unknown outcomes stay reserved. Changing semantic inputs or reloading can
bypass that local reservation; merely inspecting File Cabinet does not clear it.
Success with a failed final audit releases the retry reservation while leaving
an audit warning. This is not a durable/cross-tab exactly-once mechanism.

The default audit-service wait is 12 seconds. A failed transport or invalid
post-launch result is treated as unknown and requires verification before retry.
File target/name/marker values are hashed in shared audits; audit failure remains
separate from operation success. This does not redact all diagnostic exports.

## Native workflow and diagnostics

On a supported native File Cabinet URL, excluding script-upload routes, the
separate [native assistant](../../core/write/native-file-upload.ts) discovers the
visible upload target, supports choosing/dropping a file, then explicitly delegates
through NetSuite controls. It records intent and rechecks target/selection/role.
Cancellation applies before delegation; native navigation/progress is not proof
of completed upload. No file contents or upload API are read/called by the assistant.

The visible UI-workflow report checks controls/marker as diagnostic readiness.
It does not gate the typed create/replace/delete buttons and does not itself
perform native edit/delete. Probe/target JSON copies include origin/path, retained
file/folder identifiers and reports; target export also includes generated name
and marker. Clipboard errors are silent; target copy reports a missing clipboard,
whereas capability copy may do nothing if unavailable. There is no file download.

## UI and lifecycle limits

Inputs use text/label controls and result text is not injected as HTML. Initial
preview/workflow summary is a snapshot; editing inputs does not refresh it.
Write inputs remain editable while an operation is pending. Callback results may
update the global artifact or re-render after navigation/disposal; there is no
post-result current-target check. Async initial toggle loading is also unguarded.
The toggle is not re-read at each write click. Shared scope disposal handles the
assistant when supplied; this entry has no independent disable cleanup.

Upload helper strings use EN/FR keys. Most panel labels, errors, summaries and
status strings are English; main status has no live-region semantics. Keyboard,
theme, small-screen, native page coexistence and stale-callback UAT remain open.

## Evidence and provenance

[Entry](module.entry.ts), [manifest](module.manifest.ts),
[definition](module.definition.ts), audit/receiver/upload helpers were read.
Selected [file-write](../../../tests/file-write-no-confirmation.test.ts),
[native-upload](../../../tests/native-file-upload.test.ts) and
[runner](../../../tests/record-editor-power-mode.test.ts) fixture bodies were
inspected, not executed. Some evaluate the actual public runner with mocked N/file;
they do not establish real persistent effects, permissions or recovery.

Manifest declarations are Classic supported, Redwood/Next needs-UAT,
Chromium/Firefox true and Safari false; definition stays experimental.
[Contributors](module.contributors.ts) declares collective maintenance; no
inspiration file exists. Attribution and qualification are not promoted.

Follow-up requires a separately approved product/write-UAT plan: original-file
ownership/backup, durable unknown-result reconciliation, truthful preview/export,
stale callbacks, localization and native completion verification.
