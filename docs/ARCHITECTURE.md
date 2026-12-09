# Architecture

## Runtime model

The extension has one background runtime and one content runtime. Both read the
same strict feature registry, but load feature entries only when the module is
enabled, supported by the current browser, and matched by the current URL.

Feature lifecycle hooks are loaded and invoked only after the registry enables
and matches their entry. This is a lifecycle guarantee, not an absolute bundle
exclusion guarantee: some enabled entries still import shared helpers that are
co-located in another module entry.

## Feature registry

`src/composition/module-catalog.ts` discovers the canonical module definitions.
The content and background registries derive from those definitions. Each
active definition combines static metadata, lifecycle status and lazy loaders
for its runtime entries; the manifest is a metadata fragment.

The UI reads metadata from the manifest. The orchestrators call lifecycle hooks
from the loaded entry.

## Module contract

Each independently maintainable module should live under `src/modules/<id>/`:

```text
module.definition.ts
module.manifest.ts
module.contributors.ts
module.entry.ts
README.md
```

The definition and manifest expose the module contract; the entry is runtime
code. Tests and fixtures live under `tests/`. See the [scaffolder](MODULE_SCAFFOLDER.md).

## Core layers

- `netsuite/detector`: host/account/environment/page-type detection.
- `netsuite/ui-mode`: Classic, Redwood, Next, and unknown UI detection.
- `netsuite/ui-adapter`: one capability-oriented document and collector
  boundary for Classic, Redwood, Next, and unknown shells.
- `netsuite/ui-support`: explicit per-feature UI support declarations and
  fail-closed capability evaluation.
- `netsuite/dom-fields`: shared field and sublist parsing for UI-compatible modules.
- `activation`: one feature-state transition service for dependency planning,
  bulk changes, acknowledgement policy, and lifecycle reconciliation.
- `permissions`: optional-capability ownership, explicit grant/revocation
  reconciliation, and cross-context `storage.session` reservations.
- `browser/content-script-reinjection`: Chrome-only, top-frame install/update
  recovery for already-open NetSuite tabs using the exact packaged isolated
  content bundle.
- `page-bridge`: nonce-gated typed helper for read-only page-context calls; one-shot runners own writes.
- `observer/observer-bus`: shared DOM mutation observer.
- `ui-kit`: small Shadow DOM primitives plus centralized overlay ownership,
  slots, lanes, modal arbitration, and focus restoration.
- `storage`: serialized local feature-toggle/settings mutations, legacy-key
  compatibility reads, and audit storage.

## Risk model

- `read`: reads DOM or page metadata only.
- `export`: reads data and prepares downloadable/copyable output.
- `write`: changes NetSuite data or file content.
- `destructive`: deletes records/files or performs irreversible actions.
- `debug`: runs an explicit developer execution capability.
- `session`: changes extension-owned browser or session behavior.

New modules start disabled. Explicit stored Boolean choices take precedence;
normal builds otherwise use manifest defaults, including some legacy default-on
features. The portable all-off package disables every unspecified feature.
`write`, `destructive`, `debug`, and `session` require one
acknowledgement on every off-to-on transition. There is no global Power/God
mode and no operation-level risk phrase. Technical target, schema, size,
continuity, timeout, cleanup, dry-run, backup, and audit controls remain where
the operation requires them.

## Browser And Host Build Profiles

Production builds accept exactly `https://*.netsuite.com/*`. Internal-staging
builds accept exactly `https://*.netsuite-staging.com/*`. The profiles are
disjoint and unknown modes, targets, or hosts fail closed.

The build matrix contains Chrome Manifest V3 and Firefox Manifest V2 artifacts
for each host profile. Chrome uses required `storage`, `alarms`, `sidePanel`, `scripting`,
and `userScripts`, with optional `contextMenus` and `tabGroups`. Firefox uses
required `storage`, `alarms`, `contextMenus`, and its profile host permission; Firefox
does not support requesting `contextMenus` at runtime, while the feature toggle
remains disabled by default. It does not request `sidePanel`, `scripting`,
`userScripts`, or `tabGroups`. Neither browser requests `activeTab` or `tabs`,
and the only allowed web-accessible resource is the packaged ESM content runtime
at `content-scripts/esm/*`. Chrome scopes it to the selected host profile;
Firefox MV2 uses its resource-list declaration. Content matches and typed
operation guards enforce the NetSuite host boundary.

An unpacked Chrome install/update invalidates the old content-script realm in
tabs that remain open. The background uses `scripting` from the
`runtime.onInstalled` install/update path to inject the exact packaged
`content-scripts/content.js` file into non-discarded tabs that match the active
NetSuite profile. Candidate tab URLs are revalidated before injection, and the
packaged bundle runs in the isolated world strictly in each tab's top frame.
This path does not run on service-worker startup, Firefox, non-NetSuite hosts,
or unknown profiles; it never injects a function, code string, or remote asset
and never reloads the page.

Separately, typed one-shot page operations prefer Chrome `userScripts` and
can use a `scripting` MAIN-world fallback where their operation policy permits
it. Some writes refuse that fallback. See [security](../SECURITY.md) for the
operation and sender guards.

This dynamic recovery path is separate from normal declarative injection. The
static content script remains `all_frames: true` for real HTTPS NetSuite frames
whose own URLs match the active profile, while generated manifests omit
`match_about_blank` and `match_origin_as_fallback`. Extension-owned Advanced PDF
preview bootstrap and error documents use the exact sandbox
`allow-scripts allow-downloads` without `allow-same-origin`, forms, popups, or
top navigation. The opaque-origin `srcdoc` bootstrap can receive the explicit
native preview response without gaining access to the parent NetSuite document.
The initial preview request is same-origin, but fetch follows redirects.
After MIME and signature checks, the PDF is shown from a local blob URL and the
sandbox is removed for the browser viewer. The final viewer is not guaranteed
to remain sandboxed, and the response body is not bounded. Cleanup revokes the URL.

## Overlay Coexistence

The shared semantic z-index levels are inline 1, sticky 2, panel 10, overlay 20,
modal 30, and critical 40. Ordinary RaccoDeck UI must remain below the
NetSuite-menu-safe ceiling of 99. There is no global above-menu exception.

The overlay manager deduplicates owner/slot registrations, returns
reference-counted leases, assigns fixed lanes, arbitrates modals, scopes Escape,
applies and restores inert/`aria-hidden`, returns focus, and restores the exact
previous page state during cleanup.

## Clean-room rule

Existing NetSuite browser extensions are valid comparative research sources for
feature requirements, UX ideas, edge cases, and DOM compatibility strategies.
NetSuite exposes a finite set of native documents, identifiers, events, and
browser APIs, so independently built tools may necessarily use the same native
DOM access pattern or selector. That convergence is not treated as copying.

Implementation remains independent: do not copy proprietary source code,
extension-owned CSS, strings, assets, layouts, or distinctive internal
structure. Licensed code may be reused only when its license is compatible and
the reused portion is explicitly attributed. Every identifiable project that
materially informs a feature must be referenced through the public inspiration
catalogue, separately from RaccoDeck contributors. Creators are explicitly
invited to review the attribution, support the project, and participate in the
module that their work helped inspire.

## NetSuite UI Modes

Modules must assume NetSuite can render the same business page through multiple
UI shells. Classic, Redwood, and Next are first-class compatibility modes, but
support is declared per feature and may be `supported`, `limited`,
`not-applicable`, `blocked`, or `needs-uat`. Unknown shells fail closed when a
feature requires UI capabilities.

Feature modules should consume `NetSuiteUiAdapter` capabilities instead of
branching independently on the shell or reaching directly into an embedded
document. Shared concepts such as fields and sublists remain implemented by
`netsuite/dom-fields` behind that adapter boundary. Any mode-specific selector
needs a fixture or live read-only UAT evidence, and the manifest must declare
the resulting support level and required capabilities.

The registry infers the baseline `content-document` capability for legacy DOM
manifests that have not yet been classified more narrowly. This makes unknown
shells fail closed while migration proceeds. Modules using richer adapter
services must still declare those capabilities explicitly.
