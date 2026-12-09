# Security Policy

RaccoDeck runs inside authenticated NetSuite sessions. Treat every
module as privileged browser code.

## Supported scope

- Current development branch only until the first public release.
- Chrome Manifest V3 and Firefox Manifest V2 have the same release qualification target.
  Complete live/store qualification remains open for both browsers.
- Safari is not supported yet.

## Reporting

Do not open public issues for vulnerabilities that could expose NetSuite data,
credentials, account IDs, record content, or destructive browser behavior.

The repository does not yet publish a verified private reporting endpoint.
`CODEOWNERS` declares a local repository-review rule; hosted permissions and
required-review enforcement remain unverified. This rule does not declare a
security contact. Do not send
vulnerability details to email addresses found in contributor, funding, or
source-credit metadata; those addresses are not declared security contacts.

Until a private endpoint is published, open only a minimal public request for a
private maintainer handoff. Do not include vulnerability mechanics, NetSuite
account details, record content, credentials, screenshots, or reproduction data
in that request. Publishing a verified private endpoint and accountable
security owner is required before a stable public release.

## Module safety rules

- New and consolidated modules must be disabled by default. Explicitly stored
  canonical or migrated legacy toggles retain user choices. Some older manifests
  still declare default-on behavior, and the current runtime falls back to those
  defaults when a toggle is absent; a blanket "every module starts disabled"
  guarantee is not yet implemented. These legacy defaults are migration debt,
  not authorization to add new default-on or high-risk behavior.
- The separately built portable colleague package uses `--feature-defaults off`:
  every unspecified feature is disabled, including on fresh install and after
  clearing toggles. It does not reset explicit saved or imported choices. Normal
  builds retain the preceding legacy-default behavior. The policy is compiled
  into the shared resolver and recorded in the build identity; it is not a new
  activation bypass, permission boundary or blanket safety certification.
- Business operations are limited to authenticated NetSuite HTTPS pages. Internal
  extension configuration pages cannot authorize actions on another host.
- Help Center pages under `/help/helpcenter/` and `/suiteanswers/`, and public NetSuite documentation
  under `https://docs.oracle.com/en/cloud/saas/netsuite/` use a separate opt-in,
  read-only content entry. It provides local text search and reversible layout
  styles, without the business runtime or page-operation bridge. An explicit
  global-search action navigates to a same-origin native search form, preserving
  only its language/book/library scope and the user's query. Business host
  permissions and MAIN-world operation validation do not include Oracle Docs.
- Any module that can change NetSuite page state, call write-capable NetSuite
  APIs, trigger field-change/slaving events, relax mandatory fields, unlock UI
  fields, submit records, write files, or automate session/browser state must be
  classified as `write`, `destructive`, `debug`, or `session`. `export` is not
  valid for ephemeral form mutation.
- Modules must declare their NetSuite APIs, browser permissions, risk level,
  author, license, and cleanup behavior in `module.manifest.ts`.
- There is no global privilege mode. Moving a `write`, `destructive`, `session`,
  or `debug` feature from off to on requires one explicit acknowledgement at
  activation; its explicit operations do not add repeated risk-approval
  phrases. Targeted destructive and technical guards remain allowed.
- Technical target, schema, size, stale-value, continuity, dry-run, and backup
  checks remain applicable where the operation requires them.
- SuiteRunner mutation detection is a static hint for the user and audit log,
  not a security proof. An enabled SuiteRunner executes only after its explicit
  user-initiated run action, without a second risk-approval boundary.
- Source-package hygiene rejects tracked local `.env*` and private-work paths
  without reading or printing their contents.
- Store ZIP validation checks browser/runtime structure, exact hosts and
  permissions, manifest/package versions, and local references. The only
  allowed web-accessible resource is the packaged ESM content runtime at
  `content-scripts/esm/*`. Chrome Manifest V3 scopes that declaration to the
  selected NetSuite host profile. Firefox Manifest V2 uses its resource-list
  format; host restrictions remain enforced by the content declarations and
  typed operation guards. The validator rejects broader resource declarations,
  path traversal, symlinks, case-colliding paths, and
  private or secret-like file names and extensions; it does not scan file
  contents for secrets.
- Page-context reads and writes use typed, one-shot MAIN-world operations with
  strict host, operation, correlation, schema, timeout, and cleanup validation.
  Chrome prefers `userScripts`; typed operations also have a `scripting`
  MAIN-world fallback where their policy allows it. Some writes refuse that
  fallback. Firefox uses the reviewed one-shot MAIN-world
  fallback for typed operations belonging to an enabled feature. An explicit
  user action is required for the write or execution operations that need it.
  No generic page runner is exposed as a web-accessible extension resource.
- The current Edit and Save launcher uses a view-only API resave. It retains the
  real account/role/type/ID, durable intent, registered document and exact native
  Edit-control lifetime guards, without clicking the control. A typed prepare
  verifies authority and loads a record object into expiring MAIN metadata;
  execute claims the one-shot Save after that load and performs no further module
  load before calling save.promise. Release/expiry removes metadata. It uses no
  mandatory-field bypass, invokes no form Client Scripts, never retries a lost
  save, and reloads only an unchanged view after matching-ID acknowledgement and
  durable success audit. Server automation remains subject to execution filters.
- Legacy native Edit and Save continuation grants at most one Save of its original
  account, role, record, tab and frame within the original 60-second intent.
  After an actually engaged Edit transport rejects without an observable result,
  a fresh registered direct Document on the same known EDIT route may request
  that Save conditionally. This is a second progress proof, not an Edit receipt
  or proof that the command caused navigation: manual entry into the same
  record's EDIT page during this still-live command can qualify. The final
  claim binds the current Save's exact host/content URLs; existing MAIN guards
  recheck those URLs, native control and runtime record identity immediately
  before clicking. Markers, reserved attempts, timeouts, known negative results,
  same-Document runtime reinstallation and worker restart create no recovery
  authority. Embedded recovery is refused; ordinary acknowledged/direct Save
  behavior remains supported. A lost Save return never permits a retry, and no
  dispatch establishes server persistence.
- Chrome `scripting` also supports content-runtime recovery after extension
  install or update. That recovery path injects only the packaged
  `content-scripts/content.js` bundle, in the isolated world and strictly into
  the top frame of non-discarded tabs whose URL matches and is revalidated
  against the selected NetSuite host profile. Recovery never injects a code
  string or remote resource and never reloads the host tab. Typed MAIN-world
  fallbacks are separate paths with packaged runners and validated arguments.
- The declarative content script remains `all_frames: true` so real HTTPS
  NetSuite frames whose own URLs match the selected profile receive the normal
  runtime. Generated manifests omit both `match_about_blank` and
  `match_origin_as_fallback`; install/update recovery must not target sandboxed
  `about:blank` descendants.
- Advanced PDF preview bootstrap and error frames use the exact sandbox
  `allow-scripts allow-downloads`. They omit `allow-same-origin`, forms,
  popups, and top navigation. The initial preview request must be same-origin;
  fetch currently follows redirects. A response whose MIME type and leading
  bytes identify a PDF is rendered from a local blob URL after removing the
  iframe sandbox for the browser PDF viewer. The URL is revoked on replacement
  and cleanup. This does not guarantee a sandboxed final viewer or bounded body size.
- The extension never reads or stores NetSuite credentials.
- Never print, copy into source, screenshot, package or commit credentials or
  other local secrets. Keep test-account authentication outside the repository.
- No contributor may copy proprietary or unlicensed extension code into this
  repository. Competitive extensions are clean-room functional references only.

## Optional Browser Capabilities

Chrome requires `storage`, `alarms`, `sidePanel`, `scripting`, `userScripts`, and the
selected host profile. `contextMenus` and `tabGroups` are optional. Firefox
requires `storage`, `alarms`, `contextMenus`, and the selected host profile; it has no
optional permissions and does not request `sidePanel`, `scripting`,
`userScripts`, or `tabGroups`. Neither browser requests `activeTab` or `tabs`.

Optional capabilities are requested only from the full Options page after an
explicit user gesture. Activation commits only after the grant is present. A
cross-context reservation in `storage.session` protects an in-flight
`permissions.request` from concurrent cleanup. Revocation disables capability
owners, and permission removal runs only after feature lifecycle cleanup. If browser removal fails or returns `false`, the browser grant remains until a
later reconciliation retries removal.

## Host, Overlay, And Supply-Chain Boundaries

Production artifacts accept only `https://*.netsuite.com/*` and
internal-staging artifacts accept only
`https://*.netsuite-staging.com/*`. Profiles are disjoint, unknown modes fail
closed. Only the narrow packaged ESM content runtime described above is
web-accessible; no generic page runner is exposed through that declaration.

Ordinary RaccoDeck UI stays below the NetSuite-menu-safe z-index ceiling. The
central overlay manager owns modal arbitration, focus restoration, Escape
scoping, and exact cleanup; modules cannot declare a global above-menu bypass.

PR CI runs source hygiene, compilation and unit tests on Ubuntu. Coverage,
four browser/host builds, bundle budgets, deterministic packages, browser smoke
tests and Supply Chain run manually at milestones. These checks do not prove
full release readiness. Stable promotion also requires reviewed ownership, a
private reporting channel and build-bound feature/page-profile evidence.
