# Presentation Mode

`presentation-mode` is an experimental, default-off Navigation feature declared as **read**. Its catalogue name is “Meeting Mode (Hide Other Accounts)”. The implemented behavior is narrowly scoped: it hides account-switcher links outside RaccoDeck's custom My Roles account list that are not in the current account family. It does not generically mask the page, record fields, URLs, account data, browser chrome, copied content, or network requests. The manifest declares Classic and Redwood support, Next as `needs-uat`, and Chromium/Firefox/Safari support; those are declarations, not privacy qualification.

## What it hides

The entry targets `uiAdapter.contentDocument` or the global document. It parses `context.url` through [the NetSuite detector](../../core/netsuite/detector.ts); a configured NetSuite hostname and the detector's account-prefix grammar provide an inferred ID, not an authenticated account inventory. Without an ID it installs no filter/observer, but the preceding cleanup may already have restored links. It normalizes hyphens to underscores, strips one trailing `_SB<number>` or `_RP<number>` suffix (the RP number is optional), then permits that base, `_RP`, `_SB1` through `_SB10`, and `_RP1` through `_RP10`. Higher indices are absent. Compound suffixes such as `_SB2_RP` are not reduced to the production root by that single strip.

It scans every anchor whose `href` contains `/app/login/secure/changeaccount.nl?company=`. Different parameter order or capitalization can miss that selector. For an anchor outside `#nsp-role-account-myroles-accounts`, it decodes the first regex-matched `company` fragment, selects the closest `[data-widget="MenuItem"]` when present (otherwise the link), and sets its inline `display` to `none` unless the normalized company appears in that permitted list. It does not check computed visibility, roles, permissions, host/protocol of the link, account ownership, or whether the target represents a real accessible account. Malformed percent encoding can throw after earlier links changed; initial application is not caught here, while observer delivery counts a callback failure without a user-facing partial-result state.

The custom My Roles host is deliberately excluded from hiding, so names of other accounts there remain visible. Its matching links are restored instead, including a compatibility branch that removes any inline `display: none` even if the feature did not create it. This runs during scans and cleanup and can undo another UI owner's or native page's hiding.

## Dynamic behavior and restoration

Enable and page-load first call `cleanup`, then install a [shared observer-bus](../../core/observer/observer-bus.ts) subscription on the target document element and apply the scan. With no options, this subscription receives child-list/subtree mutations; it does not subscribe to attribute or character-data changes, and the bus filters editor mutations. There is no debounce, candidate cap, visibility filter, iframe traversal, or error status. One callback rescans all matching anchors, so large or frequently changing menus have unbounded work in this module.

Before hiding, the feature saves only the target's inline `style.display` in `data-nsp-presentation-mode-original-display` and marks it `data-nsp-presentation-mode-hidden="1"`. Cleanup disconnects, removes the unused style element if one exists, restores marked targets' saved display string, and clears the active document. It does not preserve CSS priority, later display changes, original marker attributes, focus, open-menu state, or detached elements. A second visual feature can therefore be overwritten during activation or cleanup. `activeStyle` exists but this entry never creates or assigns a stylesheet, so there is no CSS masking surface to audit.

The state and subscription name are module-global (`presentation-mode`) in this runtime; the code has no per-consumer lease, scope registration or coexistence protocol. It acts inside the resolved content document, which can be a same-origin Classic iframe in a Next host; the host document's equivalent links and Shadow DOM are not traversed by this entry. Normal lifecycle cleanup releases the subscription, but route/iframe changes still depend on the feature runtime calling `onPageLoad`. Attribute-only changes to a link destination or display do not trigger this subscription.

## Privacy, UI and accessibility

Hiding uses inline CSS only. Hidden nodes retain their names and link targets in the DOM; references in unmatched menus, host UI, titles and other page content remain untouched. This is not redaction or a general screen-sharing guarantee. Accessibility behavior is not tested here. The EN/FR description's “prevent accidental data leaks” language is stronger than this selector-level behavior.

It renders no own panel, control, SVG, keyboard shortcut, focus management, aria announcement, or translated runtime message. The localization only supplies its catalogue name and description. Keyboard and accessibility outcomes for native role-switcher menus therefore remain NetSuite/browser behavior and need UAT.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [module.inspirations.ts](module.inspirations.ts), and [the observer bus](../../core/observer/observer-bus.ts) were read. [presentation-mode.test.ts](../../../tests/presentation-mode.test.ts) was read, not run: happy-dom cases mock the account detector and observer bus and assert hiding/restoring a native menu item, keeping custom My Roles links visible, simple account-family variants, and adapter content-document scope. They do not establish real hostname extraction, observer delivery, role-switcher markup, privacy protection or shell/browser support.

[module.contributors.ts](module.contributors.ts) declares the collective RaccoDeck maintainers profile from [core/contributors.ts](../../core/contributors.ts). [module.inspirations.ts](module.inspirations.ts) references `netsuite-utils`; the local [source-credit profile](../../core/source-credit-profiles.ts) names it NetSuite Utils and lists George Harrington as creator. These are local credit declarations, not proof of individual authorship or qualification.

## Follow-up

Treat this as a best-effort role-switcher presentation aid until a product plan defines sensitive-data scope and ownership. Validate actual Classic, Redwood, and Next menu structures; account-family policy; dynamic updates; iframe handoff; focus and screen-reader behavior; and restoration alongside My Roles and other account-visibility modules.
