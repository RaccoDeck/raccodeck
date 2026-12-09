# Workflow Panel Resizer

Adds a local resize separator to qualified visible pane pairs on supported
HTTPS NetSuite workflow setup pages. The module is default-off, read-only, and
frame-enabled for same-origin workflow frames.

Users can drag the separator or focus it and use Left/Right Arrow to resize by
16 pixels, Shift+Left/Right Arrow to resize by 64 pixels, Home for the
configured minimum, and End for the 1,600-pixel maximum. The accessible
separator reports its current width while it changes.

## Clean-room source

The feature is a clean-room UI requirement inspired by SuiteAdvanced-style
workflow ergonomics. It uses only RaccoDeck-owned attributes and generic
workflow/pane terminology; no third-party code, selectors, CSS, strings, assets,
telemetry, or network behavior are copied.

## Safety and lifecycle

- Risk level: `read`
- NetSuite APIs used: DOM and URL only
- Default enabled: `false`
- Cleanup required: `true`

- Rejects non-HTTPS, non-NetSuite, unrelated, login, Notice, permission-error,
  and session-timeout pages.
- Uses explicit RaccoDeck test/adapter markers or bounded generic
  workflow/pane semantics; hidden and RaccoDeck-owned UI are excluded.
- Bounds discovery to 100 workflow-container candidates, 50 pane candidates
  per container, and 10 decorated pane pairs.
- Retains the selected width if a workflow canvas or primary pane is replaced
  inside the same container, without adding duplicate separators.
- Tracks only the inline properties it owns. Disable restores those properties
  without overwriting unrelated native inline-style changes.
- Releases state for hidden, removed, and detached targets and removes handles
  and listeners on disable.
- Does not read or write workflow definitions through NetSuite APIs and never
  invokes native New Workflow, Edit, Save, Submit, state, action, or transition
  controls.

## Credits

- RaccoDeck maintainers

## UAT

See the `workflow-panel-resizer` row in `docs/UAT_MATRIX.md`. Version 0.2 has
deterministic local proof for strict page qualification, mouse and keyboard
resizing, bounds, dynamic replacement, idempotence, owned-style cleanup, and
the default-off/read-only/frame-enabled manifest contract. Live Classic,
Redwood, and NetSuite Next promotion still require a role- or user-supplied
workflow page exposing a qualified visible pane pair.
