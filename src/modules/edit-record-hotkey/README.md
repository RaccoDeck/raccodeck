# Edit Record Hotkey

Edit Record Hotkey is a default-off inline shortcut. [Its definition](./module.definition.ts) is experimental while [its manifest](./module.manifest.ts) has `experimental: false`. Its default key is `e`, configurable as the first trimmed Unicode UTF-16 code unit of `shortcutKey`, lower-cased. A successful shortcut can click a native Edit control and can immediately navigate to an `e=T` URL fallback, so the manifest’s `read` classification does not make it passive.

## Key matching and edit routing

The content-document listener is capture-phase `keydown`. [Keyboard matching](../../core/dom/keyboard.ts) rejects Ctrl, Meta and Alt, an open global command-center element, and focused/event-path inputs, textareas, selects or contenteditable nodes. It does not reject Shift, repeated keys, composition, or already-default-prevented events. The helper uses global `document` for command-center and deep-active-element checks even though this module attaches to a resolved content document; iframe/shell realms need review.

When the lifecycle-captured URL is outside edit mode (query `e=T`), [the entry](./module.entry.ts) takes the first selector-order match among `#edit` button/input/anchor and several Classic wrappers. It rejects native `disabled` only for button/input, not aria-disabled, visibility, ancestor visibility, overlap or a stale replacement. It calls `.click()` first. For an anchor it uses its href without validating origin/path; for a narrow inline-handler pattern it builds the lifecycle-captured URL with `e=T`, rather than rereading the route before click. If the owner location is not already edit mode immediately after click, it calls `location.assign` to that fallback. This can race native asynchronous navigation and can cause a second navigation. A `true` return means a control was found and clicked, not that edit mode loaded or permission was granted.

There is no API record write, audit, storage, receiver, confirmation, cancellation, timeout, result observation or rollback in this module. Native click handlers and navigation effects are outside that boundary. `onPageLoad` updates the active URL/key; duplicate installation on the same content document is avoided, a changed content document cleans the old listener, and disable removes the listener. It has no scope-abort listener or own UI/SVG/text feedback.

Review Shift/repeat/IME and pre-handled keyboard behavior, editable controls in shadow/iframe realms, disabled/hidden Edit variants, View/Edit/Next routing, click-versus-fallback timing, focus, screen readers and browser keyboard conventions. The manifest declares Classic/Redwood support, Next `needs-uat`, Chromium/Firefox (Safari false), content-document and route lifecycle; this is not qualification.

Tests read, not executed; fixtures do not qualify real navigation:

- [plain hotkey, editable exclusion and edit URL fixture](../../../tests/tampermonkey-migrations.test.ts)
- [content-document lifecycle coverage](../../../tests/content-dom-ui-adapters.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The module declares generic RaccoDeck contributors and no inspiration file; this does not establish authorship, ownership or external provenance.
