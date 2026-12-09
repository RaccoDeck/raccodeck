# Script Log Exporter

Exports visible NetSuite script and log-like tables from the current page as
JSON, CSV, or Markdown. The module is default-off and export-scoped.

Version 0.2 qualifies the exact authenticated HTTPS NetSuite `.nl` target and
captures no more than 20 visible log-like tables from 200 candidates, 5,000
loaded rows, 50 columns per table, 2,000 characters per cell, 50 safe links
from 1,000 candidates, and 300 rendered rows. Every export includes capture and
truncation metadata.

The runtime heatmap groups visible duration columns into local buckets for
scheduled and Map/Reduce-style rows. Explicit refresh takes a new bounded DOM
snapshot; copying validates that the target and visible source still match the
rendered snapshot.

## Safety

- Reads only the current DOM and same-origin visible script/log links.
- Rejects external, stale, login, Notice, permission, error, and expired-session
  targets.
- Excludes hidden, nested, placeholder-only, and RaccoDeck-owned tables.
- Redacts sensitive columns and JSON keys, sanitizes exported URLs and text,
  and neutralizes spreadsheet-formula cells in CSV.
- Uses visible duration values only; missing duration columns produce an empty
  heatmap state.
- Copy and refresh expose accessible busy, completion, and error states, prevent
  overlapping work, and stop producing UI after lifecycle cleanup.
- Never refreshes or paginates native logs, loads hidden pages, follows links,
  runs scripts, or mutates native log text.
