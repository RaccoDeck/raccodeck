# Hide Account Info

Hide Account Info is an experimental, default-off host-document QoL module. Its [entry](./module.entry.ts) marks matched account header/avatar elements through a native-style bridge; its [manifest](./module.manifest.ts) declares a read risk and UI/browser support. For the legacy `data-header=user-account` target it hides the entire matched element; for recognized Next role-avatar buttons its CSS hides only the descendant company-name element, rather than directly hiding the button. It does not anonymize a page, redact DOM data, change an account/role, or restore navigation hidden by other CSS.

## Discovery and effects

[The entry](./module.entry.ts) targets `[data-header="user-account"]`, the Next omni-box role-avatar button and a telemetry role-avatar button. It initially marks all matches in the `uiAdapter.hostDocument`, then observes document-element child-list additions and marks matching added roots/descendants. Attribute-only changes, existing nodes changed into a match, removals, Shadow DOM and frame documents are not discovered. There is no node cap, visibility check, debounce, account/role identity check, storage, network or native API call.

The [native-style bridge](../../core/ui-kit/native-style-bridge.ts) records original markers/styles for each retained target and restores them on destroy while preserving independently changed inline properties. Marking a whole Classic account header can remove its native affordances from layout; hiding only the Next company text leaves role text. Neither approach redacts raw DOM, aria labels, titles, URLs or account identity elsewhere. The observer and bridge are globals: enable/page load disconnect and destroy prior state before replacing it; disable disconnects and destroys. Dynamic nodes removed before cleanup remain in the bridge’s retained map until destruction, with no cap/pruning, so long-lived churn needs review.

There is no runtime panel/control, EN/FR runtime copy or SVG. The catalog has localized keys, although their description promises prevention of screen-sharing leaks beyond this selector coverage; the dictionaries remain unchanged. Review accessibility names after company text disappears, keyboard/menu access, screen readers, contrast, layout shifts, forced colors, zoom, account/header variants, host-versus-content Next ownership, rapid DOM churn and coexistence with Focus Mode/role UI modules. Manifest Classic `needs-uat`, Redwood/Next support and Chromium/Firefox/Safari declarations are not qualification.

Tests read, not executed:

- [host-document CSS text, markers and cleanup](../../../tests/shell-aware-style-helpers.test.ts)
- [observer cleanup policy source-shape fixture](../../../tests/recurring-resource-policy.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The [declared inspiration](./module.inspirations.ts) names **NetSuite Utilities**, whose [local registry profile](../../core/source-credit-profiles.ts) carries the existing `verified` flag and names **Matt Bernstein**. This is credit, not authorship or lineage proof.
