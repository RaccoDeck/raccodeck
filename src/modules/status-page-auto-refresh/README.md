# Status Page Auto-Refresh

Automatically refreshes NetSuite background task and script status pages on a configurable timer with countdown display and intelligent completion detection.

## Status

Experimental and disabled by default. Script control placement has structural fixture coverage; real browser layout and native NetSuite coexistence qualification remain pending.

## Overview

NetSuite background processing pages (such as SuiteScript Status, CSV Import Status, and asynchronous Map/Reduce jobs) do not update automatically in real-time. Administrators and developers must repeatedly click the native **Refresh** button or reload the page to check job progression.

`status-page-auto-refresh` augments native NetSuite refresh buttons with an inline Oracle Redwood controller providing:
- **Configurable Countdown Interval:** Choose from 2 to 300 seconds (default: 10s) with live countdown badge.
- **Pause / Resume Control:** Play/Pause button with Redwood SVG icon to freeze or continue the timer without navigating away.
- **Instant Refresh Action:** Direct "Refresh now" button using the Redwood SVG refresh icon.
- **Smart Completion Stop:** Automatically detects when all visible jobs/tasks reach `Complete`, `100%`, or terminal states, halting further background polling to conserve server resources.
- **Non-destructive Native Delegation:** Triggers native refresh handlers (`btn.click()`) rather than forced full-page POST resubmission.

## Supported Pages

- SuiteScript Status (`/app/common/scripting/scriptstatus.nl`, `/app/common/scripting/mapreducestatus.nl`)
- CSV Import Status (`/app/setup/upload/csv/csvstatus.nl`)
- Search Job Status (`/app/common/search/searchjobstatus.nl`)
- Script records and deployments with a unique visible native `#refreshscriptnote` inside `form#scriptnote_main_form.uir-machine-form > .uir-list-control-bar`.

On Script records, Status, archive shortcut, and Live Mode share an extension-owned wrapping row with independent slots immediately after the native control bar. The Script action requires a visible, unambiguous Refresh control in that form. The module checks the page route before looking for a Refresh button. Suitelets and other unrelated pages are excluded from injection and polling.

The existing autostart preference still defaults to true when absent. Structural placement tests explicitly set it to false and do not invoke native Refresh or archive navigation. Anchor replacement uses the shared observer bus to rediscover the control row. Cleanup removes only this module's slot and stale lifecycle cleanup preserves a newer owner and peers.

## UI Standards & Visual Language

- Strictly complies with Oracle Redwood design tokens and spacing.
- Exclusively uses vector SVG icons via `createSvgIcon` (`timer`, `refresh`).
- No raw emojis or unthemed unicode glyphs.
- Automatic cleanup on tab switch (`pagehide`, `beforeunload`) or extension disablement.

## Validation

- Tested with automated Vitest suites covering:
  - Native refresh control detection and mounting.
  - Interval clamping and countdown progression.
  - Play/Pause toggle state management.
  - Completion detection and automatic pause.
  - Safe lifecycle cleanup on unmount/navigation.
  - All eight Status/shortcut/Live Mode combinations in both initialization orders, native nested-table preservation, replacement anchors and embedded documents.

Wrapping CSS and a happy-dom fixture do not establish viewport geometry. Chrome/Firefox visual coexistence and authenticated NetSuite native UAT remain separate checks.
