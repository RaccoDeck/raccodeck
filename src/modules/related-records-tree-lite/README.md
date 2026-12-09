# Related Records Tree Lite

Related Records Tree Lite 0.2 groups visible same-origin links from a supported
NetSuite record view or saved-search page. It exposes explicit per-record Open
links and copies a sanitized JSON report without querying hidden relationships.

## Safety contract

- Runs only on authenticated HTTPS NetSuite record-view and saved-search pages
  with a stable record or search identity. Edit, login, Notice, permission,
  error, expired-session, unrelated, malformed, and changed targets fail closed.
- Examines at most 2,000 visible anchor candidates outside RaccoDeck-owned UI,
  captures at most 500 unique links, and displays at most 100 links per category.
  The JSON report records candidate, capture, display, and truncation counts.
- Accepts only same-origin HTTPS NetSuite transaction, entity, custom-record,
  and saved-search links with a safe identity. Output URLs retain only `id`,
  `rectype`, `recordtype`, and `searchid`; fragments and volatile or sensitive
  parameters are removed.
- Open actions use explicit new-tab anchors with `noopener noreferrer`.
- Copy provides immediate busy state, prevents duplicate writes, reports
  accessible success or retry status, and removes its selection fallback.
- The module never runs a search, loads hidden relationship data, opens links in
  bulk, deletes records, submits a form, or invokes a NetSuite write API.

## Validation boundary

Fixture tests cover strict eligibility, blocked and stale targets, visibility
and ownership filtering, URL minimization, deduplication, capture/display
limits, explicit safe anchors, and clipboard success/failure/fallback behavior.
Current browser and NetSuite UI behavior requires qualification against the
installed build; fixture coverage alone does not establish live account behavior.
