# Account Badges

`account-badges` is an experimental, default-off Navigation feature with declared **read** risk. It annotates account-switch menu rows and My Roles rows with inferred environment labels such as `PROD`, `SB_1`, `RP_0`, `DEMO`, or `QA`. Labels come from links, hostname fallback and text; image names and shell markup identify native markers to replace. No verified NetSuite account/environment response is read.

## Native and synthetic badges

[module.entry.ts](module.entry.ts) first uses a company candidate from a change-account URL, falling back to the current hostname before trying cleaned text. The shared parser accepts alphanumeric roots; even a generic host candidate such as `SYSTEM` can be classified as `PROD`. Numeric/text heuristics recognize test-drive, release-preview, sandbox, production, QA and demo patterns; fallback text checks sandbox before combined release-preview patterns. Labels are inferences, and `OTHER` is a parse outcome. Link selection is a substring test, without source origin/protocol validation.

Native marker detection is broad: selectors include badge/pill/chip/env-looking elements, text spans, image filenames and `svg[data-icon]`. The last selector can match unrelated icons. Searches may extend to surrounding cells/rows and walk their text; no numeric scan or output cap is enforced. The stylesheet also targets known image filenames globally within the host document, without a module marker.

For a recognized row the module replaces matching native indicators with owned comment anchors and retains exact nodes/text before adding a synthetic span. Disable restores their nodes, listeners and cleared text only while the original account link, document and anchors remain applicable. Native replacements, changed links, externally moved nodes and unknown anchors are preserved without resurrecting the old identity. Repeated annotation preserves later native indicators and removes the owned synthetic replacement. `showSyntheticBadges` defaults true; initial native replacement still creates a generated badge even when this setting is false.

`annotateMyRoles` defaults true. My Roles cells retain exact original child nodes and marker attributes while the environment is rewritten. An unnumbered Sandbox becomes `SB_1`; Test Drive displays `DEMO`. Disable restores those nodes only while the exact generated child nodes/text and original parent/account remain applicable; intervening native text/attribute changes remain intact. This module reads grid text, not the script mapping used by Account ID Display. Same-document setting changes do not undo earlier decoration immediately.

## Scheduling, ownership, and cleanup

The feature uses the adapter host document. It observes body child-list mutations, schedules one animation-frame annotation pass, and on role-menu/My Roles interactions schedules passes at 0, 60, and 180 ms while a 2.5-second observer burst is active. It also reacts to the shared account-switcher-rendered event. There is no declared scan/result cap, no attribute-only observer configuration, and no guarantee that all late markup or retained rows are revisited.

The owner attribute gates new popover annotations only; My Roles processing still runs, and earlier decoration is not undone. Discovery checks positive dimensions, not computed visibility or `aria-hidden`. Disable cancels annotation frames/deferred passes and removes generated styling/listeners/observer, but 2.5-second burst timers are not retained for cancellation. Their late callbacks can change a later runtime's burst state. Native restoration is conditional: a replaced document/menu or changed account identity is not a safe restoration target.

Coexistence needs a specific My Roles test: this module can change `Sandbox` to `SB_1`, while Account ID Display's row detector recognizes only `Production`, `Sandbox` and `Release Preview`. Depending on annotation order, new ID controls may be skipped. This is a source-derived risk, not a reproduced browser result.

## UI, language, and support

Generated badges use fixed 46-pixel spans with inline `!important` styles. Child text has zero font size; visible text comes from CSS `::after`, while `aria-label` and title use the inferred code. They are text badges, not icons. Color contrast, CSS-generated text and screen-reader behavior remain unqualified. The manifest’s EN/FR catalogue copy and declared Classic/Redwood/Next plus Chromium/Firefox support do not prove runtime UAT; Safari is false and the module is experimental.

## Evidence and provenance

The relevant bodies in [tests/navigation-tools.test.ts](../../../tests/navigation-tools.test.ts) and [tests/shell-aware-style-helpers.test.ts](../../../tests/shell-aware-style-helpers.test.ts) were read, not run. Fixture tests cover inferred sandbox labels, generated badge insertion, host-document routing, owner-gate non-annotation, rerender event handling, and removal of generated styling. They do not exercise real native image badges, authenticated roles, My Roles data fidelity, accessibility, or browser-specific DOM behavior.

[module.contributors.ts](module.contributors.ts) names the collective RaccoDeck maintainers profile. No inspirations file exists for this module. It is not evidence of individual authorship or live qualification.

## Follow-up

Define which environment source is authoritative, whether native badge removal is acceptable, and how to preserve external/native changes across rerenders. Validate all candidate selector families, settings combinations, My Roles grids, host/content transitions, EN/FR, keyboard/focus, screen readers, and actual Classic/Redwood/Next shells before changing support status.
