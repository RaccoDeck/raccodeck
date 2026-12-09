# Script Note Range Sticky Control

Script Note Range Sticky Control is an experimental, default-off content module whose [manifest](./module.manifest.ts) declares `read`, yet its proxy select writes the native Script Note range selection and emits bubbling `input` and `change` events. It adds a small English panel in a managed overlay when a Script Record filter scrolls above the viewport. It neither fetches notes nor proves a native filter update succeeded.

## Mounting and interaction

[The entry](./module.entry.ts) parses a pathname ending in `/app/common/scripting/scriptrecord.nl`; it has no local host/scheme check, while manifest matching is separate. It resolves the content document, finds `#scriptnote_scriptnoterange_fs` or `[data-field-name=scriptnoterange]`, and finds its first select or a document-level select named `ScriptNote_RANGE`/containing `scriptnoterange`. A missing wrapper disposes the control. A missing select instead presents a **Go to filter** button that smooth-scrolls the wrapper; it cannot select a range.

When present, the proxy is a new select with cloned options and no cloned select ID. Cloning options flattens optgroups and retains any option IDs, while select attributes such as `disabled` and `multiple` are not copied. Changing it assigns `originalSelect.value` and emits native `input` then `change`; the fixture covers this proxy-to-original direction. Original `change` events update only the proxy value. It has no options/selection observer, no before-value check, stale-select identity guard, audit, rollback, or result confirmation. A wrapper can remain the same while its select/options are replaced, in which case the idempotency path can retain a stale proxy/original pair. The visible panel label is English plain text and the proxy has no programmatic label relationship, EN/FR runtime copy, SVG, or state announcement.

## Overlay and lifecycle limits

The module claims a shared overlay lease at the `panel`/`bottom-end` lane, then appends its host. A passive, unthrottled window scroll listener shows it only when `wrapper.getBoundingClientRect().top < 0`; it does not test wrapper visibility, route freshness, focus, native dropdown state, nested scroll containers, resize, or whether the wrapper is still connected. The fallback's smooth scrolling has no reduced-motion handling. Enable/page load first dispose the prior lease/listener, then subscribe via the shared [observer bus](../../core/observer/observer-bus.ts). The bus observes child-list/subtree changes only, not attributes/character data, excludes editor mutations and has no debounce or scan cap. If the wrapper is initially missing, disposal clears `activeDocument`, so no subscription is installed; if it later disappears, refresh becomes inert until an explicit remount/page-load call.

Disable removes the original change listener, scroll listener, overlay lease and active-document host. It does not restore a selection changed through the proxy. Repeated mounts use module-global original/proxy/wrapper state, so review dynamic form replacement, multiple content documents, overlay lane coexistence, scroll performance, keyboard/select semantics, screen readers, zoom/forced colors and native filter side effects. Classic support, Redwood limited, Next not applicable, Chromium/Firefox and Safari false are metadata declarations; the definition is experimental.

Tests read, not executed:

- [proxy cloning without a duplicate select ID, proxy-to-original update and cleanup fixture](../../../tests/tampermonkey-migrations.test.ts)
- [content-document overlay placement/cleanup fixture](../../../tests/shell-aware-observer-consumers.test.ts)
- [explicit ensure/remount and wrapper-disappearance fixture](../../../tests/managed-floating-controls.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared maintainer contributor list includes **project owner**. No inspiration file is present, so no external source or individual authorship is asserted.
