# `datetime-format-assistant`

## Purpose

Shows field-local date, time, and date/time examples next to visible NetSuite
fields, plus a validated parsed preview. Browser locale does not determine the
field's date order. Ambiguous, unknown or invalid values get an uncertainty note.

## Clean-room source

The feature is a clean-room UI requirement inspired by SuiteAdvanced-style
date/time ergonomics. It uses RaccoDeck field detection and generic date/time
field signals only. No third-party code, selectors, strings, CSS, assets,
telemetry, or network behavior are copied.

## Safety

- Risk level: `read`
- NetSuite APIs used: DOM and URL only
- Default enabled: `false`
- Cleanup required: `true`

Version 0.2 accepts only authenticated HTTPS NetSuite application pages and
rejects login, Notice, permission, error, non-application, and external pages.
It inspects at most 500 candidates per discovery channel and decorates at most
100 visible semantic targets. Candidate/runtime-like false positives, hidden
ancestors, native date/time/period/format choice selectors, and RaccoDeck-owned
UI are excluded. Choice selectors require the attested native dropdown hierarchy;
genuine native and calendar-backed date entry controls remain eligible. Parsing
uses the native input type, an exact numeric-format placeholder
on that field, or its current unambiguous value. It does not carry an inferred
order to another field or retain it after the value changes. Examples preserve
observed clock syntax; previews use canonical local values without timezone
conversion. Parsing validates Gregorian dates without browser `Date` coercion.

The module inserts extension-owned hint spans and listens for local input/change
events so the parsed preview stays current. Dynamic reconciliation reattaches a
moved hint, releases hidden or detached targets, and cleans up immediately after
unsupported navigation or disable. It never writes field values, submits forms,
clicks native controls, or calls NetSuite date/time APIs.

On the recognized Script execution-log From/To filters, date hints and Field
Maxlength Counter share an owned reserve below the native filter table. Each
owner releases only its contribution; native controls and calendars stay in place.
Other fields keep the native parent's decoration area. A connected hint is not moved merely because
another decorator occupies the immediate sibling position; only a detached hint
or a changed field parent requires relocation. This avoids feedback loops between
two independently observing modules without changing the native field value.

Hints are owned, bounded inline previews (with the complete note retained in the
DOM and hover title). This prevents an unknown-format message from increasing a
date wrapper's height when NetSuite places an adjacent time wrapper with
`vertical-align: bottom`; neither wrapper nor any native control is styled or moved.
For an attested native date/time/picker group in one table cell, the preview
budget is recomputed from that cell's remaining rendered width, so its own text
cannot force a sibling wrapper onto another line. Other field structures retain
the ordinary bounded preview.

The active content document's resize events use the same bounded reconciliation
path as DOM changes, so a viewport or CSS-scale change recalculates that owned
budget. The listener is replaced on content-document handoff and removed on
disable; it does not style native nodes.

## Credits

- RaccoDeck maintainers

## UAT

See the `datetime-format-assistant` row in `docs/UAT_MATRIX.md`. Local fixtures
cover strict page qualification, date/time classification, deterministic parsing,
bounds, idempotence, dynamic reconciliation, cleanup, sanitized reports, and the
default-off/read-only manifest contract. Live UAT requires a safe record or setup
page exposing visible date/time fields.
