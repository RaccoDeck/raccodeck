# Script Log Live Mode

Script Log Live Mode is an experimental, default-off content module. Although its [manifest](./module.manifest.ts) declares `read`, enabling its Live Mode checkbox repeatedly finds and clicks the native `#refreshscriptnote` control. This is automated native UI action; it does not fetch logs itself, observe a completed refresh, or establish that server-side log data changed.

## Control and timing

[The entry](./module.entry.ts) preserves the pathname check `/scripting/(script|scriptrecord|scriptdeploy).nl`, then uses the adapter content document. It requires one visible native `#refreshscriptnote` in the unique `form#scriptnote_main_form.uir-machine-form > .uir-list-control-bar`. A shared extension-owned wrapping row follows that bar, inside the native form. Its independent slots order Status, archive shortcut, then Live Mode in either enable order. No native table, cell, cap, input or style is moved or changed. Ambiguous, hidden, missing or foreign-form anchors produce no control. The Live Mode group wraps, uses translated labels and countdown, names the interval input and announces the countdown politely; EN/FR dictionary integration is coordinator-owned.

The rate starts at 3 seconds and is clamped on input change to an integer 1–300. Toggling on clears an earlier loop, displays the countdown, and runs one document-window interval every second. At zero it looks up the **current** `#refreshscriptnote`, calls `.click()` if found, resets the countdown and continues; a replaced button can therefore be clicked. Click dispatch is not completion, and exceptions/native outcomes are not surfaced. The in-memory rate can survive remounts, but live state and timers are reset; nothing is persisted or audited.

## Visibility, cleanup and boundaries

On document visibility `hidden`, an active loop is cleared. On `visible`, a live mode restarts from the full configured countdown rather than catching up or refreshing immediately. Toggling on while the document is already hidden still starts an interval until a later visibility event. The shared observer bus rediscovers late or replaced native anchors. A verified immediate replacement preserves the active state, configured interval and current countdown without creating another timer; losing a verified target stops Live Mode. Every live tick revalidates the native target. The module does not track native refresh completion, disable the checkbox while busy, bound click count or surface native errors.

Disable clears the active document-window interval, removes visibility/shared-observer listeners and disposes only its leased slot. Peer controls survive, and the final owner removes the shared host. Review native refresh side effects, busy/error state, visibility transitions, keyboard labels, screen readers, reduced motion/contrast/zoom, resource use at 1 second and coexistence with other refresh tools. Classic support, Redwood limited, Next not applicable and Chromium/Firefox/Safari manifest booleans are declarations; project security support records Safari as unsupported, so this is not qualification.

Focused structural tests:

- [content-document control placement and cleanup fixture](../../../tests/shell-aware-observer-consumers.test.ts)
- [disable clears the document-window interval spy fixture](../../../tests/shell-aware-observer-consumers.test.ts)
- [recurring-interval cleanup policy fixture](../../../tests/recurring-resource-policy.test.ts)
- [all eight Status/shortcut/Live Mode combinations, replacement and embedded documents](../../../tests/script-log-controls-coexistence.test.ts)
- [stale lease cleanup and owner isolation](../../../tests/script-log-controls.test.ts)

These fixtures do not prove viewport geometry or native behavior. Chrome/Firefox visual coexistence and authenticated NetSuite UAT remain pending; placement tests use paused Status preferences and do not invoke Refresh or archive navigation.

## Passive activity integration

The real controls lease publishes a read-only reader of this module's current
activity. `captureScriptLogLiveActivity(document)` in the shared controls service
returns a snapshot of that owner generation: active, stopped, or unknown.
Missing/replaced owners and stale documents are unknown; checkbox markup alone
never proves stopped. Reading the lease triggers no refresh, timer or UI change.
Disabling the module removes its owner, so previous captures report unknown.
The [activity lifecycle tests](../../../tests/script-log-live-activity.test.ts)
exercise the actual producer and timer cleanup; native refresh reception remains separate.

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. Its [declared inspiration](./module.inspirations.ts) names **NetSuite Utilities**; the [local source registry](../../core/source-credit-profiles.ts) carries an existing `verified` flag and names **Matt Bernstein**. This is credit, not authorship proof.
