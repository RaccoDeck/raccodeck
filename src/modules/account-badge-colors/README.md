# Account Badge Colors

`account-badge-colors` is an experimental, default-off Navigation feature with declared **read** risk. When the native role/account menu is visible, it recolours selected native badge elements and replaces their displayed label with an inferred environment code. It does not query NetSuite for account status, verify the current role, or change an account.

## What is inferred

[module.entry.ts](module.entry.ts) derives an environment from each role/account item's first link (`company`, `compid`, `account`, or `c`), falling back to a hostname-derived candidate. Both role-switch and account-switch rows can be selected. Its local grammar recognizes numeric production roots, `_SBn`, `_RP`, and `td`/`tstdrv` values; it does not support the alphanumeric, QA or demo grammar used by Account Badges. A missing or unrecognized candidate is left untouched. These are string and URL/hostname heuristics, not authoritative account identity or a verified environment. Shared link matching/parsing does not validate source origin or protocol.

Only the first `span[data-widget="Badge"]` in an eligible role/account item is recoloured; this selector also matches a synthetic badge created by Account Badges. Its nested span is relabelled `PROD`, `SBn`, `RP`/`RPn`, or `TSTDRV`; four settings independently enable `applyToProd`, `applyToSb`, `applyToRp`, and `applyToTstdrv` (all default true). The palette is injected through [a native style bridge](../../core/ui-kit/native-style-bridge.ts) and applies `!important` colour, border, and background rules only to the module-marked badge. A direct same-document page-load refresh that turns a kind off skips further annotation but does not undo its earlier decoration.

## Ownership, refresh, and restoration

The active document is the UI adapter’s **host document**, not an embedded content document. The feature watches `childList` changes under its body and responds to captured click/mouseover role-menu triggers. Every relevant event runs now and again after 0, 60, and 180 ms; previously scheduled deferred passes are cancelled before a new set. The observer has no explicit numeric scan cap and listens neither to attribute-only changes nor arbitrary DOM changes that do not resemble an account-switcher node.

Before changing a badge, the module remembers the existing `data-nsp-env` attribute and the selected nested span’s text. Disabling disconnects the observer/listeners, cancels deferred passes and destroys the bridge. It restores the saved attribute on every retained badge, and saved text only if its original label node is still connected. Those assignments can overwrite intervening native changes; they do not restore a replaced label subtree. Baseline maps retain touched nodes until teardown, without a lifetime cap.

When the canonical Role Account Switcher sets its owner attribute, this feature skips new popover annotations. It does not undo annotations already present. Shared popover discovery checks positive rectangle dimensions and recognizable links, not computed visibility or `aria-hidden`; it has no candidate cap. The gate does not establish full lifecycle, account, role, or style interoperability with the switcher.

## UI and declared support

This module does not create a button or SVG icon. It changes text inside native badges and uses CSS colours, so its result depends on NetSuite badge markup and the palette’s contrast in the active shell. Catalogue strings are localized through EN/FR assets, while generated environment codes are fixed abbreviations. The manifest declares Classic, Redwood, and Next plus Chromium/Firefox support; Safari is false. These are declarations; the definition remains experimental and no live UAT was run.

## Evidence and provenance

The account-colour cases in [tests/navigation-tools.test.ts](../../../tests/navigation-tools.test.ts) and [tests/shell-aware-style-helpers.test.ts](../../../tests/shell-aware-style-helpers.test.ts) were read, not executed. They use mocked layout geometry to exercise host-document annotation, bridge insertion/removal, label restoration, deferred account-menu work, and the Role Account Switcher owner gate. They do not verify an authenticated account, real native badge variants, palette accessibility, Firefox/Safari behavior, or account-switching outcomes.

[module.contributors.ts](module.contributors.ts) declares the collective RaccoDeck maintainers profile. No module inspirations file is present. This is a contributor declaration, not individual authorship or qualification evidence.

## Follow-up

Any product work should define a trusted environment source, a policy for native badge replacement, colour-contrast/accessibility review, and restoration semantics after native rerendering. Validate real menu markup, settings refresh, document transitions, keyboard/focus, EN/FR, and coexistence with Role Account Switcher before promoting support claims.
