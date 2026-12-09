# Record Exporter

Record Exporter 0.3 produces a reviewable snapshot from a supported NetSuite
record view page. It combines visible DOM metadata with a bounded, read-only
record-object request and offers JSON plus CSV copy actions.

## Safety contract

- Runs only on authenticated HTTPS NetSuite `/app/*.nl` record view pages with
  a positive numeric internal ID, or on exact `/next/<record-type>/<id>` routes
  backed by a same-origin Classic iframe for the same record ID. Edit, login,
  Notice, permission, error, expired-session, search, report, workflow-canvas,
  and non-NetSuite pages fail closed before the page bridge is invoked.
- The visible capture inspects at most 1,000 field candidates and 200 sublist
  candidates, then retains at most 250 fields, 100 sublists, 40 columns per
  sublist, and 2,000 characters per text value. Hidden, sensitive, and
  RaccoDeck-owned evidence is excluded, and candidate/output completeness is
  explicit.
- The record-object capture is limited to 250 body fields, 100 sublists, 40
  columns, and 100 rows per sublist. Sensitive field IDs are removed from both
  body and sublist output.
- Record XML requests use a sanitized same-origin target, reject redirects and
  unsupported content types, enforce a 10-second timeout and a 5 MB response
  limit, validate the returned record ID, and fail if the page target changes.
- The existing view-mode XML request may retry once with `e=T&xml=T` when
  NetSuite does not expose machine data in view mode. This is still a GET; the
  module never saves, submits, clicks a native control, or invokes a write API.
- Source URLs and URL-bearing values are sanitized. CSV cells beginning with a
  spreadsheet formula marker are neutralized.
- Copy buttons expose immediate busy state, prevent duplicate writes, and leave
  accessible success or retry feedback.

## Validation boundary

Fixture and bridge tests cover strict page eligibility, capture limits,
sensitive-data exclusion, URL sanitization, formula-safe CSV, response
boundaries, identity checks, fallback behavior, and copy feedback. Installed-build
behavior requires qualification for the target browser and NetSuite UI; fixture
coverage alone does not establish live account behavior.
