# Record Scripts & Workflows

## Metadata review additions (2026-09-11)

The review queue highlights Testing release status or DEBUG logging as metadata
conditions, not failures. Explicit non-deployment is inactive; unknown deployment
or release status stays unknown. A released, deployed entry with no flagged
condition is not labeled Healthy and is not a health certification. The review
chip is a keyboard-operable button; missing deployment data is not rendered as
Not deployed. New function/ID copies await clipboard success, report failure and
do not use unowned success timers. Disposed loads cannot repopulate a closed panel.

Focused local fixtures do not establish authenticated account qualification.
Complete live-language rerendering and broader legacy UI migration remain open,
as does same-document content-evidence invalidation beyond URLs.

Version 0.3 is a default-off, read-only visual dossier for the resolvable
record type currently open in NetSuite. It supports View, Edit, Create, and
Copy. An internal ID is useful but not required for Create and Copy.

## Boundaries

- Rejects search, report, workflow, script, login, Notice, permission,
  error, expired-session, external, and stale-navigation contexts.
- Correlates the returned record ID with the visible URL before rendering.
- Captures the six native groups (User Event Scripts, Client Scripts, Custom
  Forms, Workflows, Server Scripts Localized, and Client Scripts Localized),
  preserving native order and capping a group at 100 rows. Localized server
  and client scripts are displayed with their corresponding script family and
  retain a globe marker whose accessible tooltip lists the countries.
- Loads NetSuite's read-only Scripted Record screen first. Bounded `N/search`
  remains a fallback and `N/query` is used only to enrich deployment contexts
  when the current role permits it.
- Uses the `scriptfile` join returned by the deployment search to correlate a
  script with its File record. For at most 16 distinct scripts/files, it reads
  the native Script and File pages to report view, native download, edit, and
  lock capabilities independently. A read-only file inside NetSuite's native
  `SuiteBundles : Bundle …` folder is treated as bundle-locked when no native
  edit action exists. Each enrichment request has a strict 5-second timeout.
  Missing permissions outside that bounded signal remain unknown or
  unavailable; lack of an edit permission alone is never presented as a lock.
- Loads the native Custom Forms subtab in a temporary hidden same-origin frame
  only when NetSuite returns its deferred `Loading` placeholder, then removes
  the frame as soon as the read-only rows have been captured.
- Bounds returned text and accepts only same-origin NetSuite workflow/script
  links with positive numeric IDs and minimal query parameters. Direct View
  and Download icons use NetSuite's current signed `/core/media/media.nl` URL;
  the file ID must match and only the account, signature, media version,
  extension, timestamp, and download flag are retained. These ephemeral links
  remain usable only while NetSuite and the current role permit them.
- Keeps permission errors visible and retryable without changing the record,
  script deployment, or workflow.

## NetSuite Next qualification

Next is declared `limited` to a supported Next wrapper with embedded Classic
record content and its correlated read path; native JET record components are
not covered. Classic/Redwood declarations remain unchanged. The metadata-review
and clipboard controls require qualification against the installed build.

The local `Deployed only` filter operates without re-running a search. Script
tables use a fixed, full-width grid; User Event and Client function slots keep
their native order even when a function is not configured. No RaccoDeck record
writes are performed.

The module never saves, submits, edits, deploys, executes, or downloads
SuiteScript source contents automatically. Its SVG-only file action rail lets
the user invoke NetSuite's native View, Download, or Edit action in a new tab.
The file name separately opens the File Cabinet record. Every action remains
subject to the current role's permissions.
Native parsing can vary between NetSuite releases and permissions; a single
invalid or inaccessible group is shown as unavailable with a warning without
suppressing the other groups.
