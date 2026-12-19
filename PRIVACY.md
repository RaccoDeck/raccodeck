# Privacy

RaccoDeck is designed as a local browser extension with zero telemetry.
It does not add analytics, crash reporting, beacon calls, or remote feedback
collection.

## Data Location

Feature settings and histories primarily use extension-local storage. Some UI
preferences use the current site's localStorage, including Script Notes view
selection and FSM publish naming/version preferences. Page scripts can access
those site-local values. They are not sent to the project maintainers.

Session Studio settings export requires a trusted user click. Its exported JSON
is then visible in the host page's DOM; do not export on a page you do not trust.

The portable colleague package contains application files and documentation,
not the sender's browser profile or personal settings. Its all-off build policy
leaves every unspecified feature disabled; an existing or imported explicit
choice still takes precedence. Browser permissions and core extension setup
remain present even when no features are enabled.

The main local storage data is:

- `featureToggles`: explicitly stored per-module enabled/disabled state.
- `featureSettings`: per-module settings such as local UI preferences.
- `featureSettingsVersions`: per-module schema versions for safe local migrations.
- `uiLanguagePreference`: RaccoDeck language choice (`auto`, `en`, or `fr`), independent of NetSuite.
- `writeAuditLog`: legacy local write audit entries retained for compatibility.
- `highRiskAuditLog`: local action audit entries for write, destructive, debug,
  and session capabilities.
- `recentNetSuitePages`: local recent-page history for NetSuite navigation
  helpers.
- `suiteQlScratchpadHistory`: local SuiteQL Scratchpad query history.
- `recordValueTemplates`: local record value templates created by write
  tooling.
- Ephemeral optional-permission reservations and pending-removal intents in
  `storage.session`. They contain coordination state, not NetSuite data or
  credentials.

Deprecated Power/God mode keys can remain in an upgraded browser profile. They
are read only for storage compatibility, never authorize a capability, and are
not rewritten by the current extension. These compatibility-read-only IDs are
`powerToysHighRiskMode`, `writePowerModeEnabled`, and
`writePowerModeIndicatorVisible`.

## Network Access

The extension is scoped to the selected NetSuite host profile. Production
artifacts accept only `https://*.netsuite.com/*`; internal-staging artifacts
accept only `https://*.netsuite-staging.com/*`. The profiles are disjoint.

Enabled tools use your signed-in NetSuite session to request records, run
queries, download files and, for write tools, submit changes. Some lookups
run when a page opens. NetSuite receives the requests under your current
account and role. The browser manages the session. RaccoDeck does not ask
for your NetSuite password or send your data to its maintainers.

### Firefox data permissions

Firefox desktop 140 or later asks for data permissions at installation.
RaccoDeck declares the following categories for its NetSuite operations.

- Website content includes page and record identifiers, query text, files
  and values supplied to NetSuite.
- Personally identifying information can include names, contact details
  and identifiers in records or queries.
- Financial and payment information can include amounts, transactions
  and payment history in queries and updates.

The data involved depends on the tools you enable and the records you use.
Disable unneeded tools in Modules. Disable or remove the extension in Firefox
to stop all extension activity. Removing it does not undo changes in NetSuite
or remove files you have downloaded.

External links you open can include a reference such as an order ID in the
destination URL. Check the destination before opening it. Code you choose
to run in developer tools can also make requests of its own. Only run code
you understand. Redact exports, issue reports and screenshots before sharing.

## Audit Logs

Explicit high-risk actions can write local audit entries. Audit previews are
capped to 64 characters to reduce sensitive data exposure. Audit logs remain in
extension-local storage and have a retention limit of 90 days.

Current payloads do not store an operation-level confirmation phrase. The
off-to-on activation acknowledgement is transient and is not included in
settings transfer exports.

## Histories

Recent page history and SuiteQL Scratchpad history are local convenience
features. Recent pages have a configurable limit and a clear action. SuiteQL
query history is capped and can be cleared from the Scratchpad panel.

## Settings Transfer

Settings transfer exports only `featureToggles` and `featureSettings`. It does
not export histories, audit logs, recent pages, SuiteQL history, record value
templates, deprecated mode values, optional-permission grants, or session
reservations. Browser-managed permission grants cannot be imported or exported.

A settings export can still reveal which modules were enabled and any custom
labels or local settings the user created.

The current transfer bundle has its own `schemaVersion: 1`, but does not include
per-module settings-version markers (`featureSettingsVersions`) or the RaccoDeck
language preference. Imported settings follow the legacy per-module version 0
migration path; a future transfer format must preserve per-module version markers.

New settings exports identify the product as `raccodeck`. Imports also accept the
legacy `netsuite-powertoys` product identifier with the same version-1 schema and
validation. Saved-search-template exports use
`raccodeck-saved-search-templates`; their reader also accepts the former
`netsuite-powertoys-saved-search-templates` format at version 1. Existing storage
keys and feature IDs are retained, so the brand change does not reset local data.
Browser installation identity is separate: a different extension ID has its own
storage, even when the displayed name is the same.

## Platform Diagnostics

Page-context, anchor availability, runtime states and observer counts remain
local. Their platform diagnostic export contains allowlisted states and reasons,
not page URLs, account identifiers, field values, DOM content or raw exceptions.
This applies to the platform export, not to user-requested business-data exports.

## Permissions

Chrome Manifest V3 artifacts require `storage`, `alarms`, `sidePanel`, `scripting`,
`userScripts`, and the selected host profile. `scripting` supports typed,
validated page operations as a fallback to `userScripts`, and is also used after
extension install or update to restore the packaged isolated content runtime
in already-open, non-discarded tabs that match and are revalidated against that
NetSuite profile. This recovery path injects only `content-scripts/content.js`,
strictly into the top frame, without reloading the host page or adding data
collection. Typed operation fallbacks execute packaged functions and validate
their operation and target; see [Security](SECURITY.md). The normal static
content script remains `all_frames: true` only for matching HTTPS NetSuite frame
URLs; `match_about_blank` and `match_origin_as_fallback` are absent. Advanced
PDF preview bootstrap and error frames use the exact sandbox
`allow-scripts allow-downloads` without `allow-same-origin`, forms, popups, or
top navigation. Only a MIME- and signature-verified PDF response is displayed
from a local blob URL, which is revoked on replacement and cleanup. The final
PDF viewer has different isolation limits described in [Security](SECURITY.md).
`contextMenus` and `tabGroups` are optional.
Firefox Manifest V2 artifacts require `storage`, `alarms`, `contextMenus`, and the
selected host profile, have no optional permissions, and do not request
`sidePanel`, `scripting`, `userScripts`, or `tabGroups`. No artifact requests
`activeTab` or `tabs`.

Optional capabilities are requested only from the full Options page after an
explicit user gesture. Disabling the last owning feature requests capability
removal after lifecycle cleanup. If removal fails, the browser grant remains
until a later reconciliation retries removal. An externally revoked grant
disables its owning features.

## Known Limits

Extension-local data is local to the browser profile and can remain available
to other people who use that profile. Optional browser grants persist until the
owning feature is disabled and the grant is removed, or until the user revokes
it in the browser. Permission reservations in `storage.session` are ephemeral.

The current Firefox artifact is Manifest V2 and still requires live/store
qualification. Firefox Manifest V3 remains future work. Users should avoid
exporting local settings or audit logs from shared machines unless they intend
to share that local state.
