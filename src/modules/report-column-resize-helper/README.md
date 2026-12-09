# Report Column Resize Helper

Adds a local first-column resize control to structurally relevant tables on
supported HTTPS NetSuite report and financial-statement pages. The module is
default-off, read-only, and frame-enabled for same-origin report frames.

Users can drag the control or focus it and use Left/Right Arrow to resize by
16 pixels, Shift+Left/Right Arrow to resize by 64 pixels, Home for the configured
minimum, and End for the 1,600-pixel maximum. The accessible separator reports
its current width while it changes.

## Safety and lifecycle

- Rejects non-HTTPS, non-NetSuite, unrelated, Notice, permission-error, and
  session-timeout pages.
- Qualifies visible report-like tables using report identity or semantic column
  headers, while excluding sublists, grids, nested layout parents, and
  RaccoDeck-owned UI.
- Bounds every pass to 200 table candidates, 20 decorated tables, and 5,000
  first-column cells.
- Retains the selected width when report rows or headers are replaced, applies
  it to newly inserted rows, and removes stale handles from hidden targets.
- Tracks only the inline properties it owns. Disable restores those properties
  without overwriting unrelated native inline-style changes.
- Releases retained state for removed rows and tables, removes listeners and
  handles on disable, and never invokes native report controls.

## Validation boundary

Current Classic/Redwood behavior requires qualification against the installed
build. NetSuite Next still requires a suitable validation target.
