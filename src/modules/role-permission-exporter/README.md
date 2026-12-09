# Role Permission Exporter

`role-permission-exporter` is an experimental, default-off Developer Tools module declared as **export**. It opens through the Command Center/Workbench and reads the currently rendered role page into Markdown, JSON, or CSV copy payloads. It does not query NetSuite roles, call a permissions API, verify the active role, or download a file. Manifest support for every shell is `needs-uat`; Safari is declared unsupported.

## Page, identity and source boundary

The panel uses [the feature-content target helper](../../core/netsuite/feature-content-target.ts), preferring a same-origin HTTPS NetSuite `.nl` URL but retaining the launch URL if resolution fails. The role detector itself checks a parseable pathname ending in `/role.nl`, or the selected document title/first heading containing “role”; it does not independently check host or protocol. This is a heuristic, not proof of a role record or administrative permission. On a non-role page the panel renders guidance and no copy controls.

For a role-like page, it reads adapter fields whose ID or label matches a broad role/identity vocabulary (for example role, center, subsidiary, restriction, authentication or IP) and excludes fields whose **ID or label** matches password, secret, token, credential or private key. It reads tables whose caption/header text contains permission-like words, then derives a permission, level/access, section and row number from collected DOM cells. Levels are counts of detected cell text, not NetSuite permission semantics.

No empty result distinguishes an empty role from unsupported DOM, a selector miss, inaccessible content, or a failed adapter assessment. Metadata collection occurs before its displayed 80-field slice and has no reader cap. A sensitive value under an innocuous label is not filtered by the label/ID rule; exported values therefore need review before sharing.

## Bounds and export formats

At most 50 matched tables and 5,000 retained rows are emitted, after an uncapped collection of all DOM tables. Despite the visible-page wording, this collector does not exclude hidden tables, rows or cells. `totalVisibleRowCount` counts collected source-table rows before the report cap; `truncated` signals report overflow, not complete page coverage. Neither pagination nor rows absent from the DOM are fetched. Empty header labels are dropped before cell mapping, and structural header assumptions can misalign columns; inferred entries are not native permission data.

The report URL goes through [URL sanitization](../../core/netsuite/url-sanitization.ts), removing the configured sensitive query names/patterns and fragments. Metadata values use that sanitizer for embedded URLs; labels/IDs and normalized table values are not independently redacted. Markdown escapes pipes/newlines, not arbitrary HTML or all Markdown syntax. CSV uses RFC-4180-style quoting without formula neutralization; JSON preserves strings unchanged and contains all retained report fields. The toolbar calls the shared copy button for Markdown, JSON and CSV only: it provides no download, copy-completion status, cancellation, or stale-report refresh. Copy errors are caught without an `onError` callback, so the exporter itself supplies no failure feedback.

## UI and lifecycle

The panel displays metrics, an optional truncation warning, three text-labelled copy buttons, and a read-only Markdown textarea. Labels are English literals in this entry; it has no own SVG, keyboard shortcut, aria-live copy state, observer, timer, cache, or `onDisable` cleanup. Workbench owns the panel lifetime. The entry builds its root and toolbar from the global document rather than `container.ownerDocument`, which needs iframe/panel ownership validation.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the content target helper](../../core/netsuite/feature-content-target.ts), [URL sanitization](../../core/netsuite/url-sanitization.ts), and [the shared copy helper](../../core/ui-kit/content.ts) were read. [role-permission-exporter.test.ts](../../../tests/role-permission-exporter.test.ts), [p3-admin-exporters.test.ts](../../../tests/p3-admin-exporters.test.ts), and the embedded-document cases in [next-readonly-export-panel-targets.test.ts](../../../tests/next-readonly-export-panel-targets.test.ts) were read, not executed. Their happy-dom fixtures cover a role fixture, name-based sensitive-field exclusion, URL sanitization, table limits, serialization, page guidance, and embedded Classic reads. They do not prove role identity, actual permission completeness, clipboard outcomes, or shell UAT.

[module.contributors.ts](module.contributors.ts) declares the collective RaccoDeck maintainers profile. There is no inspiration declaration and no individual authorship evidence.

## Follow-up

Before relying on this export for administration, define a server-authoritative source and role identity contract, a complete/partial/unsupported state model, sensitive-value policy, spreadsheet-safe CSV policy, copy feedback, and real Classic/Redwood/Next qualification.
