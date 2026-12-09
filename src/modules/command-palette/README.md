# Command Palette

`command-palette` supplies the Command Center panel. It is experimental,
default-off, manual content UI with export risk and a `keyboardShortcut`
setting defaulting to true. Classic, Redwood, Next and Chromium/Firefox support
are declarations; Safari is unsupported. See
[manifest](module.manifest.ts) and [definition](module.definition.ts).

## Workbench, shortcut and catalogue

Normal shared feature launch detects `renderPanel` and presents the
[Workbench](../../core/ui-kit/workbench.tsx). The entry also provides an
`onAction` that opens Workbench, but this is not the normal render-panel branch.
It creates no separate floating launcher.

The global Ctrl/Cmd+Shift+K handler belongs to
[content runtime](../../content-runtime.ts), enabled only when the stored
command-palette toggle is explicitly true and its shortcut setting is not false.
Top-frame launches use the shared boundary; qualified embedded Classic content
in Next relays through validated host/frame messages. The
[shortcut matcher](../../core/command-center-shortcut.ts) does not reject Alt,
key repeat, editable targets or already-prevented events. The table's advertised
shortcut does not reflect whether the setting is currently enabled.

Descriptors combine static legacy commands with every registered launcher
feature. Some record/search entries depend on the captured page context.
Substring filtering covers title, description, group and keywords; groups render
in Open, Current page, Copy, Navigate order. The full catalogue is not filtered
by effective activation, exclusions or permissions. Empty search shows up to
seven requested quick recommendations plus Browse all and Shortcuts controls;
high-risk recommendations lack an enabled-feature set in this call.

Next content is inspected through the adapter while controls use the Workbench
panel's owner document. The shortcuts table uses the shared semantic table
helper. Catalogue presence and declared descriptions do not qualify the target
feature.

## Feature launches and direct commands

Mapped feature commands call
[launchFeature](../../core/content-orchestrator.ts) with captured URL/frame,
`activateIfDisabled: true` and host-window confirmation. The shared service
checks feature/browser/frame/route/dependency and activation policy, and the
orchestrator rechecks current URL/policy before execution. An `ok` means
launch/presentation, not completion of downstream work.

Direct copies call the host window's optional Clipboard API for full URL,
context JSON or raw query `id`. There is no fallback. If the API is absent,
optional chaining resolves without an error and the button reports completion
although nothing was copied. A rejection is reported. ID extraction does not
validate a positive number or use a Next path ID; URL/context is not globally
redacted.

Saved-search, script and role navigation opens a new tab using captured origin,
a fixed path and `noopener`. Popup return values are ignored. An unmapped
descriptor also returns without an error. Direct actions reuse captured context
without the feature launcher's current-target/policy rechecks.

## Autosuggest and pending operations

Entering two trimmed characters automatically requests NetSuite autosuggest
after 300ms, sending the query to `/app/common/autosuggest.nl` on the captured
origin. It uses default same-origin credentials, JSON acceptance, a sequence ID
and AbortController. New input cancels the previous timer/request; scope disposal
aborts and prevents detached/obsolete results from being rendered.

Only string `key`/`sname` entries in an `autofill` array are accepted, with
optional descriptions. Text is rendered as text, not HTML. Result keys are
prefixed with a slash and joined to the captured origin for new-tab navigation.
There is no business-route allowlist or click-time account/role revalidation.
No response URL/MIME, byte, item-count, string-length or total-time bound is
enforced. Non-OK, malformed, empty and other failed responses leave local
commands without distinguishing their outcome.

The clicked command button is disabled and Workbench busy/status helpers are
updated. Other palette command buttons are not covered by Workbench's
feature-rail busy lock. Scope checks suppress late helper changes after disposal,
but cannot cancel a started copy, navigation or feature action.

## Focus, language and evidence

Every input event rebuilds the panel and focuses a new search input. Text is
carried forward, but caret, composition and row focus are not retained. Changing
view resets search; no query history or cache is persisted. Workbench owns its
modal keyboard/focus lifecycle. Most labels/statuses are English literals; some
registry names use translations. There is no palette locale subscription.
The controls are standard labelled HTML inputs/buttons with no custom SVG
surface.

Selected bodies in
[command-palette-routing.test.ts](../../../tests/command-palette-routing.test.ts)
were read, not run. They use happy-DOM, mocked launch helpers and mocked fetch
to check document routing, consent callback wiring, disposed-panel suppression,
debounce and obsolete response handling. They do not exercise the actual launch
boundary, keyboard ownership, browser clipboard/popups or account autosuggest.
These remain separate installed-browser/authenticated UAT tasks.

Local [source profiles](../../core/source-credit-profiles.ts) declare inspirations:
NetSuite Utilities (Matt Bernstein), NS Quick Actions (VerdeOS), NetSuite Utils
(George Harrington), SuiteAdvanced for NetSuite (Adam Smith / burkybang).
Collective RaccoDeck maintenance does not establish individual authorship.
