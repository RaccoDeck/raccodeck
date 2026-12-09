# Turbo Mode

Turbo Mode is an experimental, default-off content QoL module. Its [entry](./module.entry.ts) injects reversible CSS that changes visual timing; its [manifest](./module.manifest.ts) declares a read risk and UI/browser support. It does not measure or guarantee speed, CPU, network, server, or data-performance improvement.

## CSS behavior and boundaries

[The entry](./module.entry.ts) marks the resolved content document’s `<html>` through [the native-style bridge](../../core/ui-kit/native-style-bridge.ts). Its `!important` CSS gives each matched element and its `::before`/`::after` pseudo-elements `animation-duration: 0.01ms`, one iteration, zero animation delay, `transition-duration: 0.01ms`, and zero transition delay; it also forces `scroll-behavior:auto` on the HTML root, not every scroll container. It can therefore alter native animation-event timing, transition-dependent UI and smooth-scroll behavior.

The selector excludes elements that themselves have an `id` starting `nsp-`, `data-nsp-field-id-badge`, or class `nsp-line-id-badge`; it does not exclude their descendants. It does not reach closed/open Shadow DOM styling boundaries, iframes, host shell documents when content differs, or CSS not matched by the selector. It has no settings, UI, keyboard handler, observer, timer, node enumeration, network/API/storage call or native-record mutation.

Enable/page load replaces a bridge only when the content document changes; otherwise an existing bridge is reused and cannot repair a removed style/marker. Disable destroys the bridge and restores its document marker/style baseline. The module-global bridge/document ownership needs review if independent consumers manipulate the same document marker or lifecycle order. Runtime has no text, translation or SVG UI. It neither removes requests/loaders/spinners nor measures CPU; JavaScript animation effects remain unverified. Assess animation completion dependencies, reduced-motion expectations, focus scrolling, assistive technology, visual flashes, forced colors, zoom, Classic/Redwood/Next content routing and coexistence with other native bridges. Manifest support includes Classic/Redwood, Next `needs-uat`, Chromium/Firefox/Safari; metadata and fixtures are not qualification.

Tests read, not executed:

- [content-document bridge placement and cleanup](../../../tests/content-dom-ui-adapters.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The [declared inspiration](./module.inspirations.ts) names **NetSuite Utilities**, whose [local registry profile](../../core/source-credit-profiles.ts) carries the existing `verified` flag and names **Matt Bernstein**. This is credit, not authorship or lineage proof.
