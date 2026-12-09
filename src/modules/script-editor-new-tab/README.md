# Script Editor New Tab

Script Editor New Tab adds an **Open in new tab** link beside eligible native script-editor links. On script record VIEW pages (`/app/common/scripting/script.nl?id=`), it also adds an **Open File Record** link (`/app/common/media/mediaitem.nl?uploadrectype=script&id=[FILE_ID]`) beside the added tab link. It leaves existing NetSuite actions in place. Selecting the added links triggers ordinary browser navigation; the module itself never edits or saves destination content.

## Activation and routes

This is a default-off automatic inline feature with no **Command Palette** dependency. Its manifest limits loading to configured NetSuite HTTPS variants of:

- `/app/common/media/mediaitem.nl`
- `/app/common/media/mediaitemfolders.nl`
- `/app/common/scripting/script.nl`

On enable and page load, the module scans the adapter's content document for anchors whose inline `onclick` text contains `edittextmediaitem.nl`. It extracts the target passed to `nlOpenWindow` (supporting single and double quotes), then accepts only a same-origin configured NetSuite HTTPS URL. The added sibling link inherits the native anchor's CSS classes, opens with `_blank`, and uses `noopener noreferrer`. On script record VIEW pages (`/app/common/scripting/script.nl?id=`), it extracts the target file ID from the edit URL and injects an **Open File Record** sibling link pointing to `/app/common/media/mediaitem.nl?uploadrectype=script&id=[FILE_ID]`.

The anchor selector checks for the `edittextmediaitem.nl` text, but final URL validation does not require that extracted target to keep that path. Injected links use module classes (`.nsp-script-editor-new-tab-btn`, `.nsp-script-editor-file-record-btn`) ensuring idempotent singleton enhancement.

## Effects and lifecycle

The feature adds sibling links per discovered anchor and has no explicit anchor-count ceiling, but it does not read file contents or send a request itself. Navigation is a normal user-initiated anchor action; the destination can expose or edit script-file content according to the user's NetSuite permissions. No safety or read-only conclusion follows from opening it in another tab.

The module subscribes to the shared DOM-mutation bus so late native links can be enhanced. Every mount first unsubscribes the previous listener and removes all links it owns from the prior content document. Disable performs the same cleanup. The observer callback retains the page URL supplied at mount until another lifecycle reconciliation, so same-document route changes require verification.

The [manifest](./module.manifest.ts) declares read risk, browser/UI support metadata, limited Redwood support, Next as not applicable, `cleanupRequired: true`, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. Support flags and synthetic singleton/iframe tests do not qualify installed browsers, NetSuite navigation, permissions, or editor behavior.

The catalog name and description have EN/FR entries, while **Open in new tab** and **Open File Record** are hard-coded in English. The links have visible text with standard rel and target attributes. Runtime translation, focus/keyboard behavior, visual coexistence with native controls, narrow layouts, and screen-reader output remain open.

Relevant tests:

- [same-origin URL rejection and singleton reconciliation](../../../tests/p1-lifecycle-url-hardening.test.ts)
- [embedded content-document placement](../../../tests/shell-aware-observer-consumers.test.ts)
- [script view open in new tab and open file record verification](../../../tests/script-editor-new-tab.test.ts)

Next verification should cover all three manifest routes, supported and differently quoted `onclick` shapes, hostile or unexpected extracted paths, late insertion, native DOM reordering, same-document navigation, iframe replacement, disable/re-enable, EN/FR, keyboard and assistive technology. Opening a real editor must use an approved account/file and remain separate from any edit or save test.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **NetSuite Utilities**. The [source registry](../../core/source-credit-profiles.ts) marks that external profile and its named creator as `verified`; this documentation lot did not independently verify the source, copied code, or a particular module lineage.
