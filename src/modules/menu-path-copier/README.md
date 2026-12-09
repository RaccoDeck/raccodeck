# `menu-path-copier`

## Purpose

Copy observed visible NetSuite breadcrumbs or active navigation as plain text
or as a Markdown link for documentation and support work. If neither supplies an
unambiguous label, use the native page title, document title, or localized default
label, in that order. A cue below the preview identifies the source and distinguishes
fallback labels from navigation evidence. This DOM reader does not reconstruct
navigation history or a complete navigation tree.

Title-row List/Search/Customise links and dropdown actions do not establish a
breadcrumb hierarchy. Candidate labels and their ancestors must pass ownership
and computed-visibility checks; hidden/owned descendants and nested action text
are excluded without changing the native DOM. These checks do not prove native
layout, occlusion or full page-profile support. Created UI is identified through
explicit injected/shadow/placement/overlay/badge markers or generated owned IDs.
An `nsp-*` class alone does not establish ownership. Native theme roots and
StockLens-decorated links keep their labels and provenance.
The authored Classic fixture's
firstline links alone now yield its separate `Company Information` title;
explicit breadcrumb markup retains the full hierarchy. No new Next heading or
navigation selectors are inferred from that fixture correction.
Distinct visible breadcrumb regions or unrelated active-navigation roots are
ambiguous; the reader falls through rather than joining them into one path.

The shared `readMenuPathEvidence()` returns `{ text, source }`, with source
`breadcrumb`, `active-navigation`, `page-title`, `document-title` or `fallback`.
`extractMenuPath()` remains a string API and returns the same text without a
source prefix. Plain/Markdown payloads, contextual toolbar and direct page
actions retain that string contract; a title-only payload is a fallback label,
not evidence of menu history. Source cues are panel metadata, not copied text.

## Clean-room source

The functional idea is credited through `module.inspirations.ts`. The module is
implemented independently with RaccoDeck DOM and lifecycle conventions.

## Safety

- Risk level: `export`
- NetSuite APIs used: visible DOM and current page URL
- Default enabled: no
- Cleanup required: yes

The module never follows a link or changes NetSuite navigation state. The
Workbench panel owns its UI document while copying from the captured content
window. Markdown retains the opening host URL, including NetSuite Next routes.
Persistent inline injection remains retired; exported inline helpers exist only
for compatibility. `copyMenuPath()` still returns the exact payload synchronously
and starts its legacy copy operation; that return value is not a success receipt.

Panel and inline controls show pending feedback, serialize clicks while waiting,
and announce success after the shared clipboard service completes. Native
Clipboard API promises are awaited with a five-second timeout and lifecycle
abort. Rejection or timeout reports unconfirmed/failed copy without retry. If the
native API is absent, the existing document-owned textarea fallback confirms
`execCommand('copy') === true`; it may temporarily change native focus/selection.
A nonstandard native stub returning no promise is treated as settled by the
shared service; this unsupported case cannot establish browser clipboard proof.

Route/document replacement, close, disable, or cleanup stops later feedback and
reset timers. A native write already dispatched cannot be revoked: after timeout
or disposal it may still update the clipboard. Timeout is not a rollback, and a
later manual attempt can race an earlier native write. The module never silently
retries, reads the clipboard back, or claims persistence beyond API completion.
The preview and source cue initially describe the opening snapshot. Each accepted
copy gesture captures fresh evidence from the same validated document and updates
preview, cue and exact payload together. Page changes during a pending copy do
not change that captured payload; a later accepted gesture reads fresh evidence.

## Credits

Contributors and clean-room inspiration are declared in the sibling metadata
files.

## UAT

Validate Classic breadcrumbs, Redwood titles, no breadcrumb, and embedded Classic
content with a Next host URL. Confirm exact plain/Markdown payloads, pending then
confirmed success, rejection/timeout, absent API fallback failure, narrow wrapping,
light/dark tokens, keyboard focus and accessible status. Exercise disable, route,
iframe replacement, panel replacement and inline helper cleanup during a delayed
copy; no old status or timer may update the successor UI. Unit fixtures use the
actual shared service with controlled native functions; they are not authenticated
NetSuite or real browser clipboard qualification.
