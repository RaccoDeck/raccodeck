# SuiteQL Schema Explorer Lite

SuiteQL Schema Explorer Lite reads the current account's NetSuite Record Catalog and presents SuiteQL tables, fields, and joins in the RaccoDeck Workbench. Its table and schema data are real responses from the active account and role; labels such as the introductory credit and generated SELECT are local presentation.

## Activation and data flow

This is a manual, default-off launcher that requires **Command Palette**. Enable both features on a configured NetSuite HTTPS page, then open **SuiteQL Schema Explorer Lite**. The manifest is not restricted to a particular NetSuite path. Access still depends on the current role and the availability and response shape of `/app/recordscatalog/rcendpoint.nl`.

No request occurs when the panel first opens. **Load SuiteQL tables** explicitly sends one same-origin credentialed request with `catalogType: SUITEQL` and `structureType: FLAT`. Selecting a table sends one additional request for that table's detail. The module rejects failed HTTP responses, non-JSON content types, invalid JSON, and payloads whose status is not `ok`; it does not crawl every table detail automatically.

The filter searches the loaded table IDs and labels. At most 100 matching tables are rendered, although the list snapshot retains every normalized record type: non-record-type entries and entries without an ID are discarded. A selected detail renders at most 250 fields and summarizes at most 40 joins, while its JSON snapshot retains every normalized field and join with a usable identity. A `status: ok` list response whose `data` is not an array becomes an empty list, which is not proof that the account catalog is actually empty. There is no pagination or explicit response-size ceiling in this module.

## Copy, download, and navigation boundaries

The table list and selected table schema can be copied or downloaded as local JSON. A generated SELECT uses the first 15 returned fields, or `id` when none are available, and defaults to `FETCH FIRST 25 ROWS ONLY`. **Copy SELECT** only writes that text to the clipboard.

**Query in Scratchpad** attempts to store the generated SELECT in session storage and then opens `suiteql-scratchpad-readonly`. Storage errors are ignored, so the Scratchpad can open without the expected prefill. It does not run the query from this module; the Scratchpad requires a separate **Run SELECT** action. The explorer has no record-write action and does not upload, submit, or modify NetSuite data. Exported schema can still expose account customization names and should be reviewed before sharing.

## Lifecycle, status, and remaining checks

The entry has no `onDisable` hook or feature-scope subscription. Workbench removal owns the panel DOM and its listeners. A 1.5-second copy-feedback timer is not explicitly cancelled when the panel closes, and in-flight Record Catalog fetches are not aborted or guarded against a stale panel before rendering. Navigation, close-during-load, repeated table selection, and late-response behavior require lifecycle verification.

The [manifest](./module.manifest.ts) declares export risk, browser/UI support metadata, `cleanupRequired: true`, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. These declarations and mocked fetch tests are not browser, role-access, or authenticated NetSuite qualification.

The catalog name and description have EN/FR entries. Panel instructions, table controls, errors, statuses, schema labels, and copy feedback are hard-coded in English, so runtime localization is incomplete.

Relevant tests:

- [Record Catalog URL, response validation, normalization, export actions, and opt-in state](../../../tests/suitepreferences-migrations.test.ts)
- [generated SELECT bounds](../../../tests/suiteql-table-interaction.test.ts)
- [panel owner-document and account-origin routing](../../../tests/shell-agnostic-panel-renderers.test.ts)
- [declared SuiteQL inspiration](../../../tests/suiteql-scratchpad-patterns.test.ts)
- [Workbench launcher registration](../../../tests/workbench-ux.test.tsx)

Next verification should use roles with and without Record Catalog access; cover large catalogs, fields and joins; close or navigate during each request; verify clipboard and download failures; confirm Scratchpad prefill without automatic execution; and review EN/FR behavior in Classic, Redwood, and Next. Browser flags do not replace those checks.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **SuitePreferences for NetSuite** and **Tim Dietrich's SuiteQL Query Tool**. The [source registry](../../core/source-credit-profiles.ts) marks those external profiles and named creators as `verified`; this documentation lot did not independently verify the sources, copied code, or a particular module lineage.
