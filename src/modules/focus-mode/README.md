# Focus Mode

Focus Mode is an experimental, default-off content QoL module. Its [entry](./module.entry.ts) changes local presentation: it can hide matched header/filter elements through inline `display`, blur selected text, hide guided-help noise, and add a small top-left hotspot. It makes no record/API/storage write, but hiding UI can change access to native navigation and controls; blur is not redaction because page text remains in the DOM. Its [manifest](./module.manifest.ts) declares a read risk, content-document runtime and browser/UI support; those declarations are not qualification.

## Settings and actions

Settings are `hideChromeOnEnable` (false), `autoCollapseSavedSearchFilters` (true), `demoMode` (false), `reduceUiNoise` (false), and `scrollThreshold` (160; non-finite coercions fall back to 160 and the effective value bottoms out at 0, with no upper cap). It works in the resolved content document. Ctrl/Cmd+Space toggles matching top-chrome selectors unless Alt/Shift is held or a focused editable target is found; the focus check uses [keyboard helpers](../../core/dom/keyboard.ts). The shadow-surface hotspot is a 28px fixed, very low-opacity overlay button with an English title/aria label and toggles the same global `focusChromeHidden` flag. It supplies no `aria-pressed`, state announcement, or SVG icon.

On saved-search-result URLs only, a passive window scroll listener hides matching filter selectors when scrollY is strictly above the effective threshold. Each scroll rescan can find late filters, but there is no observer or route validation. Demo mode marks a fixed list of user/role/account selectors and applies blur(5px)/text shadow through [the native-style bridge](../../core/ui-kit/native-style-bridge.ts). Noise reduction marks fixed guided-learning selectors and applies `display:none`. These selectors are not comprehensive privacy coverage, and no data is removed, copied, or sanitized.

## Restoration and coexistence

Each hidden candidate stores only its prior inline `style.display`, not priority, and restores that value on unhide; a later display change can be overwritten. Root attributes/original marker baselines are not retained. Focus Mode has module-global document/window/handlers/bridges, so enabling or its page-load path first cleans prior state. Disable removes listeners, filter/header markers, hotspot overlay lease and bridges. It re-queries current selectors, so detached/retargeted elements are untracked; there is no mutation observer, node cap, stale-document guard, or independent per-consumer ownership. The unthrottled passive scroll handler uses its captured context URL and a regex rather than parsed URL routing. Session Browser Studio calls its exported demo/noise/chrome helpers for meeting mode, so one consumer’s forced false/restoration can affect another’s global state.

The hotspot uses a managed ShadowRoot/overlay lease, but supplies no `onRequestClose`, so the shared Escape listener does not restore it. Runtime labels are English, with catalog EN/FR keys only. Keyboard logic checks the deep active element or an event-path fallback, rather than independently rejecting both, and has no repeat, composition, default-prevented or command-center check. Review Ctrl/Cmd+Space conflicts, hotspot keyboard access/focus, hidden whole-header effects, filter reappearance, screen readers, contrast, zoom, forced colors, reduced motion, content iframe replacement and coexistence with Studio/other native bridges. Classic/Redwood support, Next `needs-uat`, Chromium/Firefox and Safari false are declarations, not qualification.

Tests read, not executed:

- [hotspot, hide/restore, demo/noise and bridge fixtures](../../../tests/navigation-tools.test.ts)
- [content-document placement and cleanup](../../../tests/shell-aware-style-helpers.test.ts)
- [managed hotspot policy](../../../tests/managed-overlay-adoption-policy.test.ts)
- [shared native-style restoration and coexistence fixtures](../../../tests/ui-kit-a11y.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. Generic RaccoDeck contributors do not establish module authorship; this module declares no inspiration file.
