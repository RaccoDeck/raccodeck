# Split View Shell

Split View Shell is experimental, default-off and manifest-classified `read`. It is a launcher panel that loads two user-selected URLs into unsandboxed iframes after **Load split view**. Loading a NetSuite page can run that page’s native scripts and handlers; this module neither observes nor prevents downstream page effects.

## Panes and lifecycle

[The entry](./module.entry.ts) starts the left input from the supplied route, defaults an empty right input to the same left URL, and constrains the left grid width to 25–75% (default 50, range input steps of 5). It clears existing panes before validation, then accepts a URL only when `new URL(value, base.origin)` has the same origin and `isNetSuiteHostname` passes. It does not require HTTPS, reject userinfo/ports, restrict paths, establish a read-only route, or verify account/role/session permissions. Same origin is not a freshness or authorization proof.

Valid URLs become unsandboxed iframes inside wrappers with 420px minimum height; frames are 620px high. They have no load/error listener, timeout, cancellation, pane history, persistence, resize ownership beyond the CSS grid, or cleanup lifecycle beyond panel replacement. Status says loaded before iframe insertion/completion. The pane title exposes the full URL. Cross-origin destinations are rejected, but same-origin iframe navigation loads page resources and can run native scripts; pages may frame-bust or be blocked by NetSuite/browser policy, with no partial/error state. The module makes no explicit `fetch` or background request, and has no storage, clipboard, new browser tab or direct record API.

Controls have text labels and the range input has an aria label, but inputs have no labels for left/right URLs, status is not live, and focus is not managed after load. Runtime copy is English; catalog EN/FR labels do not localize panel text. Assess iframe keyboard/focus boundaries, screen readers, frame titles containing sensitive URLs, contrast, zoom, forced colors, narrow panes, Classic/Redwood/Next framing and coexistence with native overlays. The manifest declares Chromium/Firefox support and Safari false; fixtures are not browser or NetSuite qualification.

Tests read, not executed:

- [panel-document controls and pane fixture](../../../tests/shell-agnostic-panel-renderers.test.ts)
- [URL normalization and width utility fixture](../../../tests/platform-launchers.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. [Declared inspirations](./module.inspirations.ts) map in the local [source registry](../../core/source-credit-profiles.ts) to **NetSuite SplitView** (Creator unknown, `catalog-only`), **SuiteAdvanced for NetSuite** (Adam Smith / burkybang), and **SuitePreferences for NetSuite** (Caleb Moore). These are credit declarations, not authorship or lineage proof.
