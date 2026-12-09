# NetSuite Preferences Tab

`netsuite-preferences-tab` is an experimental, default-off, recommended Core
Surfaces module, declared **read** with no dependency. It adds a RaccoDeck panel
on `/app/center/userprefs.nl`. Its explicit switches/settings change extension
configuration, independently of NetSuite's native Save action.

## Native placement and cleanup

Enable/page-load uses the adapter's active content document. The pathname check
uses that document's URL when recognized, otherwise the supplied context URL.
It does not independently validate the host; the manifest/runtime provides host
eligibility. Detection scans nav/div/td/tr/ul/table candidates for at least three
exact English native labels (General, Appearance, Transactions, etc.), at most
24 descendant controls, and chooses the best ranked candidate.

Localized labels, ambiguous/hidden matches or delayed native rendering can miss
the host or choose a wrong one. There is no mutation observer/retry in this entry.
Existing marked button/panel prevents duplicate injection, but does not establish
that both nodes remain correctly mounted after a partial native replacement.

A native-style bridge marks the owned button and panel and scopes their CSS.
Clicking RaccoDeck shows its panel and scrolls to it; clicking native controls
captured at mount hides it. Native sections are not hidden or submitted.
Cleanup removes owned nodes/listeners/styles and releases toggle subscriptions.
Callbacks/bridges are module-global across documents and cleaned together on
disable; page-load does not first dispose obsolete documents. There is no direct
registration with the feature scope or relocation after native tab replacement.

## Catalogue, toggles and activation

Rows exclude this module itself, search normalized ID/name/description/group/
risk/surface/keywords and sort by recommended first, then raw group and ID.
This differs from the translated Options catalogue order. Overview metrics count
the full registry, including this hidden row, rather than effective modules.
There is no per-feature setting editor except the Color Theme controls below.

Switches resolve stored toggles with manifest defaults. Activations use the
shared [service](../../core/feature-activation-service.ts), preserving dependency,
risk acknowledgement and permission checks. High-risk off-to-on requests use
the owner document's confirm dialog; cancellation leaves the previous state.

A switch refuses activation if a permission remains requestable in the browser
manifest and directs the user to full Options, even if that optional grant may
already exist. Install-time permissions are excluded from that rule. This surface
does not call the user-gesture permission-request API. The shared service checks
actual grants before commit; broker/storage failures surface as save errors.

The recommended button requests every recommended feature plus command-palette,
not only Developer Tools or currently filtered rows. It uses one activation plan
and consent, retains unrelated choices, and does not itself request missing grants.
Its success message counts requested IDs, not newly enabled or effective modules.

A stored On value is configuration intent. Exclusions, capability, browser, route
and lifecycle checks may still prevent activation. No runtime availability proof
is shown. Controls initially use empty toggles/defaults while storage loads; a
failed read shows an error but leaves rows available.

## Color Theme controls and exports

This panel **does change** `color-theme.themePalette` through shared feature
settings. It loads built-in/custom palettes, previews seven token swatches and
can place exported custom-theme JSON in a textarea. It neither imports that
textarea nor downloads/copies a file. Selecting a palette does not enable the
Color Theme module. Applying the theme remains that module's responsibility.

Settings/library are read once at mount. External changes to settings/library
do not refresh these controls. A failed palette save does not restore the
previous selection. Color Theme dependencies are read-only for this documentary
review; its implementation and performance remain a separate workstream.

## Async, accessibility and localization limits

Toggle reloads use a sequence counter and disposed check, with one local storage
subscription. Only toggle changes trigger this reload. Search text stays in its
input, but each row refresh replaces all switches; focused row/ongoing per-switch
state may be lost. Save, recommended-pack and theme callbacks lack the reload
counter/disposal guard and can update detached controls or recreate stale rows.
They supply no before-commit navigation/disposal check.

Switches have role/checked/busy/disabled attributes and Enter/Space handling.
Search/select labels and a polite status region exist. The RaccoDeck button and
panel have no tab/tabpanel role, aria-selected/controls relation or focus-transfer
contract. Native-tab listeners do not prevent native behavior.
Feature names/descriptions and a few controls use translation keys, but most
headings, status/errors, groups and switch-state labels are English. There is no
locale subscription. CSS contains fixed colors, a 980px layout breakpoint and
switch transitions without a reduced-motion override. These are remaining
limitations, not verified accessibility/browser compatibility.

## Evidence and provenance

[Entry](module.entry.ts), [manifest](module.manifest.ts),
[definition](module.definition.ts), storage/activation/permission and native-style
helpers were read. The definition is experimental despite manifest flags.
Manifest declares Classic/Redwood supported, Next needs-UAT, Chromium/Firefox true
and Safari false; these declarations do not establish real account behavior.

[Preferences fixture](../../../tests/netsuite-preferences-tab.test.ts) uses
synthetic English tabs and mocked browser storage/manifest. It checks injection,
adapter content-document placement, duplicate prevention, subscription cleanup,
external toggle updates, keyboard saving and optional versus install-time
permissions. It does not establish French native-tab detection, late native
rendering, current focus, stale save callbacks or authenticated NetSuite UAT.
No tests or product actions were run for this README.

[Contributors](module.contributors.ts) declares collective maintenance, not
individual authorship; no inspiration file exists. A product plan should address
semantic/localized tab anchors, document handoff, stable focused controls, truthful
activation feedback and theme-setting synchronization.
