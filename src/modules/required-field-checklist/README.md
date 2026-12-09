# Required Field Checklist

Version 0.2 is a default-off, read-only checklist for authenticated NetSuite
application pages. It reports only required fields that are visible in the
current DOM and classifies their current visible state as empty or filled.

## Safety contract

- Only the exact current same-origin HTTPS NetSuite `.nl` application target is
  accepted. Login, Notice, permission, error, expired-session, external, and
  stale-navigation pages fail closed.
- Discovery examines at most 1,000 field candidates plus one truncation
  sentinel and returns at most 500 required fields. Capture metadata states
  when the result is truncated.
- Hidden inputs, fields under hidden ancestors, and RaccoDeck-owned UI are not
  reported as visible required fields.
- Required checkbox and radio controls are classified from checked state rather
  than their static HTML value. Text is normalized and bounded to 2,000
  characters.
- Values whose field ID or label looks credential-, token-, session-, key-, or
  certificate-related are represented as `[redacted]` in the panel and copies.
- JSON and Markdown copy actions acknowledge the click immediately, share a
  duplicate-safe busy lock, time out, provide accessible completion/error
  feedback, and clean up the selection fallback.
- Refresh revalidates the exact page target before rebuilding the visible-only
  report. Closing the panel or disposing its lifecycle cancels pending refresh
  work and prevents late UI updates.

The module never fills a field, invokes NetSuite validation, clicks a native
control, saves, submits, or changes the record.

## Validation boundary

An empty visible-field result does not establish that the record has no required
fields. Positive required-field behavior and embedded-content handling require
validation for the installed build and target page.
