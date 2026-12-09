# Page Local Index

Page Local Index builds a bounded, local navigation inventory from fields,
sublists, buttons, tabs, and same-page links already visible in the current
NetSuite content document. It never calls a remote service or changes the page.

The bounded inventory excludes fields whose label or existing value is hidden,
hidden-input fields, hidden sublists and RaccoDeck-owned UI. Computed visibility
includes ancestor `hidden`, `aria-hidden`, display and visibility styles; it does
not promise viewport, occlusion or composed-tree detection. Visible readonly,
disabled and label-only fields remain eligible. Candidate limits apply before
filtering, so this is not an exhaustive inventory. Empty inventories and filters
with no matches have separate localized status messages; clearing the filter
restores indexed rows without replacing the search input or native controls.

Explicit ownership checks include the Field Finder launcher and injected-host,
Shadow-surface and placement-slot markers on candidates or light-DOM ancestors.
Native siblings and containing native wrappers remain eligible. This does not
add composed-tree ownership traversal or make a capped inventory exhaustive.

## Validation boundary

Classic and Redwood behavior requires qualification against the installed build.
A visible inventory does not establish Copy, Open, or native-control coverage.
