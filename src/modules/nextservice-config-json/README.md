# FSM Configuration Studio

0.4.8: the selected node’s identifier is directly editable, separately from its
display label. Adding a node selects it and focuses its identifier. Save actions
show local audit, recovery-draft, NetSuite, exact-reread and audit-finalization
progress. NetSuite promise APIs preserve responsiveness where available; a
rejected write is never retried synchronously. A failed verification shows a
bounded stage/reason and any returned copy ID. Snapshots shown after a failure
were observed during that command; explicit read-only recovery rereads them.
Existing stale-state guards, deadlines, size limits and draft preservation remain.


An experimental visual editor for NetSuite Field Service Management configuration.
The stable module ID remains `nextservice-config-json`; existing activation
preferences are retained and the feature remains default-off with `write` risk.

The Workbench hosts a lazily loaded editor with a navigation map, property
inspector, illustrative phone preview, condition builder, source editor and
reviewed changes. The same editor is available as a self-contained portable HTML
file. Unknown configuration properties remain editable and unchanged source
round-trips exactly. Imported formulas and templates are data; the editor does
not execute them or reproduce the FSM runtime or inherited NetSuite forms.

## Local editing and portable export

Open or paste an object JSON document on any supported Workbench page. Local
imports are not associated with a NetSuite write target. Invalid or duplicate-key
JSON remains available in Source for correction and recovery. Download JSON,
Download Original and Save Portable Editor preserve the document as local files.
Portable exports include the current draft and original source, editor scripts,
styles and icons; they have no privileged NetSuite connection or remote runtime
dependency. They can be reopened offline to continue editing.

## Account catalogue and versions

Enable **FSM Configuration Studio** in RaccoDeck first (it is experimental and
off by default). Then open the page's **RaccoDeck** menu and choose **FSM
Configuration Studio**. The same feature is searchable with **FSM** in Command
Center. The menu shortcut is available on supported NetSuite pages; it does not
open the Studio automatically.

At the top of the Studio, **Account configurations** contains a searchable list.
The loaded configuration is selected in that list. To change it, select another
entry and click **Open selection**; a modified draft prompts for a decision.
Refreshing the catalogue preserves the current draft. This catalogue first
shipped in the isolated 0.4.3 builds; the earlier 0.4.1 editor has no account list.

The integrated Studio and its Source editor inherit the Command Center's shared
Redwood colors, including changes to the owning shell's tokens. They have no
independent theme selector or system-theme preference. Portable HTML retains its
own System / Light / Dark choices.

Opening the Studio reads accessible `customrecord_nx_configuration` instances,
including inactive entries, through a typed paginated `N/search` catalogue.
`N/record.load` proves the selected record identity. A bounded, same-origin record
XML GET resolved by `N/url` supplies the exact saved JSON and metadata: client
`getValue()` can replace literal `<br>` strings with line breaks. The shared reader
preserves lexical CR/CRLF and decodes XML entities once, including for backups,
stale checks and post-write verification. Missing, denied or oversized XML blocks
the operation; it never falls back to the native unsaved form. Search results
never supply the long JSON field. A technically verified current record wins,
even inactive. Otherwise only a unique active instance is selected automatically.
The searchable selector includes names, internal IDs, state and recognized category.
The account-specific numeric rectype is resolved when necessary; titles and fixed
numeric rectypes are not identity checks. Opening another NetSuite page never
spontaneously opens the Studio.

Save this instance creates and verifies an inactive backup before updating its
JSON; its name, external ID and active state stay unchanged. Create a new version
copies the chosen base and metadata, assigns `Base — v002` (then v003, etc.) and
saves inactive. The original remains implicit v001. Activate is a distinct review
of the old and replacement instances, followed by deactivation/activation and
state rereads. Multiple active instances require resolution before activation.
This sequence is not atomic across NetSuite sessions. Compensation requires fresh
evidence that restoring the old active record is safe.

New copies use reserved external IDs of the form
`raccodeck:fsm:v1:<family>:version:<number>:source:<id>` or
`raccodeck:fsm:v1:<family>:backup:<uuid>:source:<id>`. Existing external IDs and the
JSON are never augmented with version metadata. Unknown legacy records start
their own families; similar names do not establish lineage. Backups never consume
version numbers, and collisions require a new proposal/review. No history is
automatically deleted. Compare entries or restore a selected backup as a draft
into the explicitly chosen current target, then use the same protected Save.

Three fixed FSM one-shot commands replace the former feature-local bodyField
adapter; other features retain their generic bodyField contract. Durable matching
audit intent, payload/context/source guards, existing one-million-character write
limits and a background account queue protect dispatch. In-flight and uncertain
operations retain durable, source-free lock and receipt records across browser restarts;
recovery only rereads or searches by
the original external ID and cannot create another copy. An unverified backup
blocks updates, and an update failure leaves its inactive backup available.
Only exact rereads are reported as saved. Audit records contain hashes and markers;
the separate recovery store contains the pending operation and draft. Native
NetSuite Save is not used, and there is no automatic synchronization with its form.

Refresh changes the catalogue only. Dirty switch/close/import prompts default to
Cancel and offer explicit save, export or discard. Local imports remain detached
until the user chooses a target or existing base. The merged FSM product Preview
is separate and never an update target. Empty-account initialization is out of scope.

## Ownership and qualification

Workbench owns the expanded workspace and resets it on panel changes or closure.
The editor and pending reads are bound to the panel lifecycle. Closing a panel
cannot undo a write that was already dispatched; its final audit result remains
recorded without recreating a disposed interface.

The module definition remains experimental. Existing Classic support metadata
does not qualify the new editor on authenticated NetSuite pages; Redwood and
Next remain `needs-uat`. Synthetic tests cover local editing and protected-update
failure paths. Authenticated write UAT requires a separately approved test plan.

## Editing workflow

Map groups every namespace from the loaded document. Builder exposes all objects,
arrays and primitive values, including unknown and comment-prefixed keys. Select
a card to edit it in the inspector. Add offers typed values and starter shapes;
field names and source values remain authoritative, and the templates do not
claim to validate account-specific NetSuite forms or deployment requirements.

Use Duplicate, Move up/down or sibling drag-and-drop to change document order.
Existing explicit order/index properties remain intact and can be edited in the
inspector. Identifiers are edited separately from labels. Renaming a mobile tab
updates proven routing/enable literal references; dynamic expressions are listed
for review. Array and object reorder, rename and related-reference updates are
one undoable command.

Routing shows the ordered resource rules and their parent/equipment branches.
Conditions shows enable dependencies and lets the inspector construct literal,
reference, comparison, AND/OR, negation and ternary expressions. Supply Sample
context JSON explicitly to preview supported logic. Missing context values,
SQL, function calls and unsupported syntax remain unresolved source blocks.
The phone preview uses only fields present in this file.

Source keeps invalid or duplicate-key input recoverable. Changes shows both
property changes and exact source text; the text diff is authoritative for
formatting and large numeric literals. After an edit, review must be repeated.
Undo/Redo controls are keyboard accessible; Ctrl/Cmd+Z outside a text field uses
document history. Source lazily loads locally bundled CodeMirror 6 with JSON
colouring, line numbers, occurrence navigation, folding/all/levels 1–2, immediate
strict diagnostics and EN/FR light/dark controls. Source undo uses document history.
Explicit formatting changes whitespace only, preserving string/number lexemes,
key order and mixed line endings outside the formatted regions. No CDN is used.

## Portable build and engineering checks

`npm run build:fsm-studio` creates a blank offline editor under
`.output/fsm-studio/fsm-configuration-studio.html`. Optional arguments are
`--input <configuration.json> --output <editor.html> --locale en|fr`.
Customer inputs must stay outside committed fixtures and distribution assets.
Save Portable Editor includes the current draft and original, with the same
editing runtime and a hash-based script policy. It can be reopened without a
server, extension or internet connection.

Acorn 8.16.0 is a pinned direct dependency. Strict JSON owns document validity;
Acorn supplies source locations and inert expression parsing. Editor limits are
5 million characters, 200 levels and 100,000 source nodes; history is bounded by
100 entries and 20 million characters. Oversized diffs use complete coarse text
blocks. These local limits do not enlarge the existing protected update limits.

Focused regression tests are the `fsm-studio-*`, `nextservice-config-json` and
Workbench tests. Run compilation, the full suite, source/conflict/boundary checks,
and qualified Chrome/Firefox builds with their unchanged bundle budgets.
Portable browser qualification must exercise actual offline downloads and a
reopened HTML in both engines. Synthetic browser evidence does not qualify
authenticated write behavior or change the module's experimental status.

## Search criteria editor (0.4.9)

Selecting a recognized `filters` property opens a compact Criteria table in
both the Workbench and portable HTML: field, operator, value, NOT and AND/OR.
Click the field/formula to edit it; SQL and dynamic FSM strings have separate
controls and remain inert. No account field/operator validity is claimed.
Technical IDs stay visible; only standard name/internalid/isinactive labels are
resolved locally. String T/F values remain strings.

Add criterion/group, duplicate, explicit delete and sibling drag or Move up/down
use the document history. Group parentheses and logical precedence remain as
stored. Connectors stay in their positions during moves; review the result.
Values may be text, FSM expressions or a JSON list including nested searches.
Edits preserve untouched formula/number/string lexemes and outside source;
unknown or ambiguous expressions remain in raw structure/Source. No implicit
AND is inferred for adjacent tuples. Visual bounds:250 nodes and24 levels;
larger expressions remain recoverable as source. Existing write review applies.

Reference: Oracle [FSM searches](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_0729061604.html)
and [filter expressions](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_458440490721.html).

## VS Code Connection, Dependency Pre-Flight & Publishing (0.4.39)

### 1. VS Code Connection & Local Sync Bridge
- Built using the native Chromium **File System Access API** (`showOpenFilePicker` / `FileSystemFileHandle`).
- Direct file linking: select a local file (e.g. `fsm-config.json` in your VS Code workspace).
- Link replacement commits only after the selected file and its text are read. Cancellation, a failed read, disposal or a changed caller revision preserves the previous complete link.
- **Tirer de NetSuite vers local** (`pullFromNetSuite`): Writes the current NetSuite draft to the linked local file without manual copy/paste.
- **Synchroniser depuis local** (`syncFromLocal`): Reloads modifications made in VS Code back into the active Studio draft.
- **Auto-detection**: Automatically checks file timestamp on window focus (`window.onfocus`) and announces when external changes are detected.
- Native writes are serialized per exact handle. A stale stream is aborted before close; a close already started can have a committed or unknown effect and is reported accordingly, without changing a newer link's metadata. Firefox uses an owned file input and an explicit download request; a download does not prove replacement on disk.
- Fallback download anchors, object URLs and revoke timers belong to the owning document/window. Click failure removes the anchor and revokes its URL; disposal cancels the timer and revokes once. Studio exports in the account host use that same download owner. Unrelated controls are preserved.

### 2. Dependency & Inactivity Pre-Flight Validation
- **Deep AST & Regex Extraction**: Scans all properties, keys, formulas (`formulatext:`), template interpolations (`${...}`), and search filters for NetSuite customization identifiers:
  - Custom fields: `custbody_*`, `custcol_*`, `custrecord_*`, `custentity_*`, `custitem_*`
  - Custom records: `customrecord_*`
  - Scripts & Deployments: `customscript_*`, `customdeploy_*`
  - Workflows: `customworkflow_*`
  - Files, forms, saved searches
- **Live SuiteQL Account Check**: Queries the connected NetSuite account via read-only `N/query` batches.
- **Status Classification**:
  - `active`: Object exists and is active.
  - `inactive`: Object is returned with an explicit inactive / not-deployed flag.
  - `missing`: The successful, bounded query does not return the requested identifier; permissions may still affect account visibility.
  - `undeployed`: Script deployment has a known status other than `RELEASED`.
  - `unverifiable`: Query coverage, activity flags or deployment status are unknown, or the category has no existence query. File, custom-form and saved-search reference syntax alone remains unverifiable.
- Each query chunk has a deadline and cancellation/context guards. Missing columns, malformed or duplicate identities and saturated pages invalidate coverage; a true zero-reference scan is a separate clean state.
- **Validation View**: Dedicated **Validation** tab with issue filtering (All / Issues / Inactive / Missing) and Redwood status badges.

### 3. Version Publishing Workflow & Naming Conventions
- **Publier nouvelle version**: Available directly in the NetSuite account toolbar.
- **Configurable Naming Pattern**: Supports tokens `{fsmVersion}`, `{date}`, `{initials}`, `{note}`, `{baseName}` with default format:
  `{fsmVersion} - {date} - {initials} - {note}`
- **Pre-Flight Gate**: Performs a real-time dependency check before publishing.
  - The review shows coverage counts/reasons and an accessible strict preference. Strict mode blocks invalid, unavailable and unverifiable reports; changing the preference immediately reevaluates confirmation.
  - Installed bundle version remains unknown if its HTML read fails or rows are ambiguous. Saved or name-inferred suggestions are labeled separately; there is no fabricated `1.0.0` default. The native bundle-list read follows the actual production/internal-staging host policy, requires the current page's origin without credentials or non-default ports, refuses redirects before following them, rejects unexpected MIME and excessive bodies, and bounds the full read.
- **Publication phases**: Creation and activation retain their existing typed high-risk audit boundaries. Activation uses the revision accepted by the real verified creation/reread service. An unreadable predecessor blocks activation; any later source, role, route, iframe or disposal change stops the next phase. The owner remains busy through local-file synchronization.
- Native document roots are captured alongside document/frame identities. Replacing the content documentElement or a host/adapter/ancestor documentElement invalidates an outstanding operation even when the workbench remains connected.
- A failed reread, activation or requested local sync reports an incomplete publication with the created ID and stopped phase. A file effect already committed is retained as a partial outcome. No destructive rollback is implied. Local-file writes are reported separately from the NetSuite audit boundary.
- These changes are covered by synthetic unit/host fixtures and remain **non qualifié live**; no authenticated account operation was exercised for this lot.

### Native mutation lifetime

- Update with backup, create version and activation use literal capture/execute/release phases with one absolute lifetime of at most 30 seconds, including account-queue time. Unscoped legacy mutation requests are refused.
- The real mounted host owns a DOM witness. Direct-document capture adds only primitive, non-enumerable, configurable metadata to four bounded nodes: document root, witness, panel owner and its direct container. The literal `#nsp-command-center` open ShadowRoot additionally binds its original host, shadow root and host parent. Shared nodes are deduplicated and their roles remain bound. No MAIN function, listener, timer, registry or object reference is retained between phases. Content verifies its original owner, tree and parents after capture and observes the known shadow root through its lifecycle scope. Execute checks the original native provenance and ownership edges, root and frame before observation, after waits and before each next mutation; moving an original witness, panel or host cannot silently renew its parent.
- Abort/disposal and relevant storage changes synchronously revoke the content witness. A cloned panel cannot inherit native provenance, and delayed cleanup cannot remove another operation's metadata. Broker activation, exclusions, durable audit, sender/result validation and account serialization remain authoritative; the page witness grants none of those permissions.
- Persisted recovery contains the semantic proposal, not a reusable native lifetime. Explicit recovery obtains a fresh current lifetime and performs reads only. If revocation follows backup creation, the backup and recovery remain; no later update or compensating mutation is attempted after revocation.
- Revocation prevents the next native invocation; it cannot cancel a save or submit already in progress. A late effect remains partial or unknown until explicit read-only recovery establishes its outcome.
- This bounded contract requires the owner to belong to the sender's document, either directly or in that one known open Workbench root. Foreign, closed or nested shadow roots, ambiguous Workbench hosts and owners in other documents are unavailable; no generic shadow search, ancestor lookup, cross-document scan or frame retarget is attempted. An execute that retains the exact nodes restores its matching properties in its finally block. If capture is interrupted before that point, inaccessible detached nodes and still-connected owners/containers can retain inert primitive properties. Expiration removes authority, not those properties; they may remain until node removal, document reload or collection. No complete property-restoration guarantee applies to this interrupted-capture path. The removed DOM witness and expired lifetime cannot authorize a later mutation.
- Regression coverage is synthetic with actual host/client/broker/receiver paths and original/compact receiver forms. This remains **non qualifié live**.
