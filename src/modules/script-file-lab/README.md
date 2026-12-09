# Script File Lab

`script-file-lab` is an experimental, default-off Developer Tools module declared as **destructive**. It creates, replaces and deletes File Cabinet `.js` files through the shared page-write path, and can delegate a selected native script-file upload/drop workflow. A “disposable” marker names generated files; it is not a permission boundary, authorization check, deployment barrier, or deletion safeguard.

## Write paths and targets

Create saves generated JavaScript under a marker-based name, falling back to `raccodeck-script-file-lab.js` for an empty marker. Replace loads the supplied ID, saves a new file and deletes the original only after receiving a distinct valid replacement ID. Delete snapshots the supplied file's name/folder and calls delete. Neither path checks original contents, marker, extension, deployment references or ownership against the proposed file. There is no backup/rollback. Generated source is not deployed by this module; replacing/deleting an existing deployed file can affect its consumers.

The automatic page-load drop zone and manual upload delegation are separate. Drop validates one `.js` file, 1 byte–10 MiB, with exact basename matching when the script page exposes an expected name. It rediscovers the same connected native input at the same URL, assigns the file and dispatches native input/change events. It does not itself click Submit, but native handlers may react. Upload pages can expose a hidden file input through a unique visible chooser. The manual assistant adds intent/target/role checks before delegating a native action; neither selection nor delegation proves upload completion.

The panel derives folder/context identity from File Cabinet URL/DOM helpers and clears its remembered artifact when its account/role/folder context key differs. This is local context matching, not a receiver-side proof of current account, role, file ownership, marker ownership, or safe folder. A capability probe reports visible/typed write capability; it does not itself create authority.

## Audit, retry and unknown outcomes

Create/replace/delete are passed to [file-write audit](../../core/write/file-write-audit.ts), then [the shared page-write runner](../../core/page-bridge/page-write-runner.ts). Audit intent is required before dispatch and completion is attempted afterward. Target/result schemas, content hashes and receiver validation reduce malformed requests, but cannot make a rejected/timeout/transport-lost write non-mutating. The panel reserves a per-document retry fingerprint before a write; duplicate/unresolved operations are blocked and up to 100 fingerprints are retained. Partial/unknown outcomes keep the reservation for that document; verification alone does not clear it, and changing inputs or reloading can bypass that local reservation. Observable non-latched outcomes release it. This is not durable cross-tab locking, rollback or exactly-once delivery.

The native-upload assistant records/delegates intent separately and warns that navigation can precede a durable outcome. Its cancel path only works before the native effect. The automatic drop-zone selection does not record that delegation audit. An ambiguous upload or file write needs File Cabinet verification before any retry.

## UI, lifecycle and boundaries

The manual panel exposes editable marker/folder/file IDs, an initial preview, capability/UI JSON copies and file actions. Preview does not refresh with inputs. Writes share a per-panel busy group; probe/copy controls are separate. The enabled preference is read at render. Audit checks the captured/current visible role and scope before launch, while transport binds URL and schema; file requests carry no feature/intent or marker-ownership proof for receiver enforcement. Result callbacks can update global artifact state or rerender after scope/target changes. A successful write whose final audit is pending releases the retry fingerprint; the ledger is not a persistent operation lock.

The module-global artifact is not an inventory. Auto drop ownership uses a WeakMap and scope cleanup; explicit disable removes the connected host/content zone, but does not reset remembered artifact state. Without a scope, removal alone does not release all detached listeners. The standalone drop labels and most panel text are English; the native assistant uses translations. Drop has keyboard activation/live status, while main panel status lacks live announcements. Module-load probes may use the shared hidden-iframe require fallback; module names or capability labels do not prove authority. No native upload, focus, iframe or real account outcome was qualified in D26.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [file-write-audit.ts](../../core/write/file-write-audit.ts), [disposable-uat.ts](../../core/write/disposable-uat.ts), [native-script-file-drop.ts](../../core/write/native-script-file-drop.ts), and [the page-write runner](../../core/page-bridge/page-write-runner.ts) were read. [file-write-no-confirmation.test.ts](../../../tests/file-write-no-confirmation.test.ts), [native-script-file-drop.test.ts](../../../tests/native-script-file-drop.test.ts), [record-editor-power-mode.test.ts](../../../tests/record-editor-power-mode.test.ts), and [script-upload-retired.test.ts](../../../tests/script-upload-retired.test.ts) were read, not executed. They rely on mocks/fixtures for operation shape, audit, capability and native-control paths; they do not prove real File Cabinet writes, uploads, deletion recovery or deployment isolation.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. There is no inspiration declaration or evidence of individual authorship here.

## Follow-up

Require account/role/folder and file-ownership verification immediately before each effect, durable result reconciliation, explicit recovery/rollback guidance, native upload completion evidence, and real browser/account UAT before allowing operational use.
