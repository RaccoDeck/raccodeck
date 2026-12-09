# `timesheet-utilisation-helper`

## Purpose

Summarizes bounded rows visible on authenticated NetSuite time-entry and
timesheet pages into total, billable, non-billable, utilisation, and project
rollups. JSON and Markdown are copied only after an explicit user action.

## Clean-room source

This is a clean-room implementation inspired by NetSuite Utilisation Tracker
and generic time-entry productivity workflows. It uses RaccoDeck-owned route,
table, parsing, reporting, and UI code only. No third-party code, selectors,
strings, CSS, assets, telemetry, or network behavior are copied.

## Safety contract

- Authenticated HTTPS NetSuite `timebill`, `timesheet`, `timeentry`,
  `timesheetentry`, and `timelist` routes only.
- Login, Notice, permission, session-timeout, error, external, unrelated,
  hidden, nested-layout, and RaccoDeck-owned evidence is rejected.
- At most 200 table candidates, 20 qualified tables, 5,000 candidate rows,
  50 cells per row, 500 characters per value, and 744 hours per row.
- A qualified table requires explicit hours and billable columns plus at least
  one date, project, or task column.
- Only date, project, task, hours, billable state, and safe table identity are
  retained. Whole-row text is deliberately excluded.
- Source URLs are sanitized and every output reports capture completeness.
- Copy actions expose immediate local busy state, suppress duplicate clicks,
  and publish accessible success or failure status.

The module never edits time entries, changes a checkbox, opens a hidden page,
runs a search, generates an invoice, or clicks native NetSuite controls.

## Panel and stopwatch lifecycle

The task stopwatch is in-memory and explicitly started, paused, reset and copied.
It belongs to this panel: closing/replacing it or disabling the module ends the
timer and discards its value. This limit is stated beside the controls; copy hours
before closing. Nothing is persisted, submitted or prepopulated in NetSuite.
Elapsed time is measured from wall-clock timestamps, not a count of delivered
interval callbacks, so background throttling does not silently lose timed seconds.
System clock adjustments remain a limitation of this session-only helper.

Each panel owns its timer, listeners, locale subscription and clipboard waits.
Disposal of one cannot pause a sibling. Navigation/document replacement makes
the captured report stale; closed/stale panels cannot begin another copy.
The shared clipboard service reports denial/timeout and suppresses stale updates.
EN/FR changes preserve timer state and controls; technical Markdown/JSON keys
and native business values remain unchanged. Headers have semantic scope and
the project table has a localized caption.

## UAT

See `docs/UAT_MATRIX.md` and the
[record and field usage guide](../../../docs/guides/record-fields.md).
Current Classic/Redwood behavior requires qualification against the installed build.
