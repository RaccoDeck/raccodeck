# Print Template Open Helper

`print-template-open-helper` is an experimental, default-off QoL module with declared **read** risk. On a Custom Form route it places an **Open template** button beside a visible Advanced PDF/HTML template field. Clicking requests a new tab using the current control in that visible wrapper, with a document-control fallback only when the wrapper has no matching control. It does not alter the selected field, template content, or custom form.

## Route, target, and destination

The entry in [module.entry.ts](module.entry.ts) starts on enable and page load; insertion checks that the pathname ends with `/app/common/custom/custform.nl` (case-insensitive). The entry itself still subscribes to mutations if that check rejects insertion. It obtains a template ID from the first match for each selector, in this order: `select[name="advformlayout"]`, `input[name="advformlayout"]`, `#advformlayout`, `#hddn_advformlayout`; the first nonempty trimmed `.value` wins. It does not iterate all matches of each selector. There is no numeric validation, relation check, or guarantee that this source belongs to the visible wrapper.

Button insertion finds the first visible `.uir-field-wrapper[data-field-name="advformlayout"]` (or equivalent). Its visibility test walks wrapper ancestors and rejects `hidden`, `aria-hidden="true"`, computed `display:none`, and computed `visibility:hidden`. The button reads the matching select/input in that wrapper first, preserving an empty value as empty; only an absent control permits a document fallback. Input/change events and native DOM reconciliation update the existing button's disabled state for empty/selected/empty transitions. Ambiguous native template controls and template ID semantics remain outside this validation.

The destination uses the revalidated current source URL and the fixed Advanced PDF template path. It adds URL-encoded parameters `id`, `nl=F`, `source=T`, `savedsearchid=-1`, `rt=`, `e=T`, and `sc=-90`; it carries `tt` from the source query and maps source `ft` to destination `pt`. Runtime clicks check current document/URL ownership, connected button/wrapper/control, visible current wrapper and nonempty current selection before opening. The exported URL builder still does not validate template IDs or origins; manifest targeting and runtime content-target resolution remain separate boundaries. `window.open(..., '_blank', 'noopener')` uses the content document's window without observing the result or errors, so no load/access success is established.

## Dynamic DOM and cleanup

The helper stores one active owner and tracks its exact button/widget nodes. Its shared [observer bus](../../core/observer/observer-bus.ts) subscription observes child-list changes plus bounded `value`, `hidden`, `style`, `class` attributes; delegated native input/change events also reconcile selection state. Unchanged wrappers retain their button, while wrapper/control replacement is re-read and stale detached buttons cannot open a target.

Enable/page load disposes the prior owner before resolving the current content target. Disable or the owning scope's disposal unsubscribe, remove delegated listeners and exact owned buttons, and remove an owned widget only when empty. Old scopes preserve newer owners. Foreign button IDs are not adopted or removed. Wrapper discovery still has no candidate cap, and live popup blocking, template permissions and cross-window behavior remain unqualified.

The button is built by [netsuite-button.ts](../../core/ui-kit/netsuite-button.ts) as a real text-labelled button with `data-with-icon="false"`. It has a title and standard keyboard activation; it does not substitute a text glyph for an icon. Label and title are English. Catalogue EN/FR strings exist, but runtime localization and assistive-technology behavior remain unqualified.

## Evidence and declarations

The relevant bodies in [tests/tampermonkey-migrations.test.ts](../../../tests/tampermonkey-migrations.test.ts) and [tests/shell-aware-observer-consumers.test.ts](../../../tests/shell-aware-observer-consumers.test.ts) were read, not executed. They use fixtures to check a selected value, URL parameters, idempotent insertion, hidden-wrapper rejection, and insertion into an embedded content document. They do not test a click, popup blocking, disabled-state change, observer attributes, browser navigation, or authenticated template access.

The manifest declares Classic supported, Redwood limited, Next not applicable; Chromium/Firefox true and Safari false. The definition is experimental despite `manifest.experimental: false`. Its contributors are the collective RaccoDeck maintainers profile. Local inspirations name [NetSuite Utils](../../core/source-credit-profiles.ts) / George Harrington and SuiteAdvanced for NetSuite / Adam Smith (burkybang). These are registry declarations, not proof of module authorship or live support.

## Follow-up

Before changing behavior, specify the authoritative selected-field source, template-ID validation, allowed origin, disabled-state refresh, and user feedback for blocked windows. Validate dynamic wrapper replacement, content-document changes, keyboard/focus, EN/FR, accessible naming, Classic/Redwood behavior, and real template permissions under an authorized browser/UAT plan.
