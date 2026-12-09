# Script Execution Log Shortcut

Script Execution Log Shortcut adds a NetSuite-style **Script Execution Log** button to supported script pages. The button opens the current script's execution-log archive in a new tab after an explicit user click. Inserting or refreshing the button does not open the archive automatically.

## Activation and use

This is an automatic content feature once enabled, but it is default-off and has no Command Palette dependency. Enable it in RaccoDeck, then load one of the manifest-scoped NetSuite paths:

- `/app/common/scripting/script.nl`
- `/app/common/scripting/scriptrecord.nl`
- `/app/common/scripting/scriptdeployment.nl`

The module requires one visible native `#refreshscriptnote` in the unique `form#scriptnote_main_form.uir-machine-form > .uir-list-control-bar`. It contributes a slot to a shared extension-owned wrapping row immediately after that bar, inside the native form. The row orders Status, archive shortcut, then Live Mode independently of enable order. It does not insert cells into native Refresh tables or modify native caps, controls or styles. Missing, duplicated, hidden or foreign-form native anchors return false; there is no unverified form/row fallback. Repeated shared-observer reconciliation keeps a single current control and rediscovery handles replaced form, bar or Refresh nodes.

The shared [script-page helper](../../core/netsuite/script-pages.ts) resolves a numeric script ID from the script URL, visible inputs, a visible script-record link, or script-related URL parameters. On deployment routes it also records the numeric deployment record ID. If a supported page has a host but no numeric script ID, the control is present but disabled with **Script ID not found on this page**. Unsupported routes produce no control.

When clicked, the enabled button builds a same-origin `/app/common/scripting/scriptnotearchive.nl` URL for all dates, requests an HTML page size of 1,000 rows, sorts newest timestamp first, and uses the currently visible log level. It opens with `_blank` and `noopener` through the content document's window.

## Safety and lifecycle boundaries

The shortcut does not execute the script, alter its deployment, submit a native form, or open the log page without a user click. It does construct the archive URL from current page evidence. If an `_csrf` value exists in the page URL, an input, or a meta element, the shared helper includes it in the new-tab URL. Do not log or publish constructed URLs, and do not infer that opening a `GET` URL is harmless.

The runtime manifest restricts loading to NetSuite match patterns, while the exported insertion helper's local path check does not independently validate protocol or hostname. Callers outside the registered runtime must preserve that boundary.

On enable and page load, the module disposes its previous owned slot and shared DOM-mutation subscription. It targets the adapter's content document and subscribes for late native markup. Disable disposes only its own slot, preserving peer controls; the final owner removes the shared host. Superseded lease cleanup cannot remove a newer slot. Synthetic tests cover duplicate prevention, replacement anchors and adapter-document ownership.

## Status, validation, and next checks

The [manifest](./module.manifest.ts) declares read risk, Classic support, limited Redwood support, Next as not applicable, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle as `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest's catalog filter. These declarations and browser support flags are not browser or authenticated NetSuite qualification.

The button label, title and missing-ID state use the shared translation service. The UI03 worker proposes EN/FR dictionary keys for coordinator integration. Current tests do not establish account permissions, the archive response, viewport geometry or native new-tab behavior in Chrome/Firefox.

Relevant tests:

- [URL construction, duplicate prevention, and missing-script-ID state](../../../tests/tampermonkey-migrations.test.ts)
- [embedded content-document ownership and cleanup](../../../tests/shell-aware-observer-consumers.test.ts)
- [all eight refresh-control combinations, cleanup and native markup preservation](../../../tests/script-log-controls-coexistence.test.ts)
- [shared slot ordering, stale cleanup and native anchor replacement](../../../tests/script-log-controls.test.ts)
- [manifest and contributor contracts](../../../tests/module-contributors.test.ts)

Next verification should exercise each supported route with and without a discoverable numeric script ID; confirm placement around each native anchor; check mutation-driven insertion and disable/re-enable cleanup; inspect the destination without exposing `_csrf`; and verify translated control text before widening UI support.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. This project role does not establish original authorship or inspiration; neither is established by the current repository evidence.
