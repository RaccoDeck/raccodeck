# CSV Template Generator

CSV Template Generator builds an import mapping reference and downloadable CSV text from fields rendered on an eligible saved NetSuite record page. Its edit-mode exclusion checks only `e=T`, as detailed below. It is default-off and read-risk: it does not create an Import Assistant job, save a CSV artifact to NetSuite, or modify the record. Download and clipboard actions give the browser a generated string; they do not prove a saved file, import, or valid field mapping.

## Eligibility, provenance, and output

The action accepts a same-origin NetSuite `.nl` record page only when it has a positive numeric record ID, a recognized record family, lacks `e=T`, and its UI adapter finds at least one nonempty body-field ID. Unsaved records, `e=T` pages, login/setup paths, unknown record families, and fieldless pages are rejected; this does not prove exclusion of every edit-mode form. It resolves the current content target before reading, so an eligible embedded document supplies the fields and receives the modal. The module itself does not call `N/currentRecord` despite the manifest declaration.

The generator collects unique body fields from the [UI adapter](../../core/netsuite/ui-adapter.ts): ID, rendered label, a required marker inferred from the label DOM, and the field's current rendered value as its sample. It also collects sublist column IDs and labels, but sublist sample values are always blank. The array-only collectors discard availability/completeness metadata; missing sublist columns are not proof of an empty sublist schema. These are DOM observations, not Import Assistant mappings or a complete list of hidden/conditional fields. There is no explicit field or sublist-column count bound. [Content-target resolution](../../core/netsuite/feature-content-target.ts) locates the document; its live URL and document identity invalidate an open action when its target changes. This closes the old result instead of refreshing its contents.

`headerMode` selects field IDs by default or labels; `includeSampleData` defaults to false. The CSV has one header row and, when enabled and nonempty, one sample row. Missing mandatory samples become `REQUIRED_VALUE`; optional missing samples are empty. Setting `includeSampleData: false` removes only the CSV sample row: current values remain visible in the mapping table and Markdown reference. Header labels and current field values can therefore appear in copied/downloaded output. Review values before sharing them.

CSV cells are quoted when they contain comma, quote, CR, or LF, and embedded quotes are doubled. Headers neutralize spreadsheet formula prefixes. Formula-like samples (`=`, `+`, `-`, `@`, including leading whitespace) are omitted instead of silently adding an apostrophe to import data; required fields retain `REQUIRED_VALUE`. Markdown escaping is narrower and does not protect fences, backticks, or newlines; it is a display reference, not CSV validation. Import behavior, encoding acceptance, required-value correctness, multiselect/list IDs, date/number locale formats, and sublist import structure remain to be verified in NetSuite Import Assistant.

## Controls, lifecycle, and accessibility

The manual feature declares `contentLifecycle: true` so its existing `onPageLoad` hook can dispose an open action whose content target changed; it remains default-off.

The modal is claimed through the shared overlay manager and replaces the generator's previous action surface. It shows a preview and mapping table, then provides **Download CSV Template**, **Copy CSV Text**, and **Copy Field Reference Markdown**. Download creates an object URL, clicks a temporary link with a timestamped name, and revokes the URL; it acknowledges no browser completion. Clipboard labels change after the promise settles and only while that exact modal remains current. Close, overlay Escape, scope disposal, disable and observed iframe replacement reach the same idempotent disposer: it cancels owned feedback timers/listeners, releases the lease and removes the exact modal and unchanged owned style. An old scope cannot close a newer modal. Other overlays and pre-existing or externally changed styles are preserved. The action itself opens the modal directly; the exported legacy title-button helper is not the normal runtime path.

Runtime labels, notes, and clipboard feedback are English, while catalog and setting labels have EN/FR messages. The modal has an aria label, a captioned table with column scopes, and native buttons; shared overlay Escape reaches its disposer. The download and legacy title button use the shared SVG catalogue. Modal semantics, focus trap/restore, busy/download announcement and keyboard treatment for the large preview still need review, together with long output, clipboard/download denial, screen readers, zoom, forced colors, contrast, French, and overlay collisions.

The [manifest](./module.manifest.ts) marks Classic, Redwood, and Next all `needs-uat`, Chromium/Firefox support, Safari unsupported, and record-field/sublist-read capabilities. The [definition](./module.definition.ts) marks release lifecycle `experimental` while its manifest flag is false. These declarations and synthetic tests do not demonstrate authentic record-field collection, iframe cleanup, browser download completion, or Import Assistant compatibility.

Relevant tests, not executed for this documentation change:

- [constructed-column template, escaping, modal, and cleanup coverage](../../../tests/csv-template-generator.test.ts)
- [Command Palette routing](../../../tests/command-palette-routing.test.ts)
- [Workbench and feature presentation](../../../tests/workbench-ux.test.tsx)

The constructed-column tests do not establish the complete eligibility predicate. Additional synthetic regressions exercise the real iframe adapter/action, replacement cleanup, scope ownership and delayed clipboard completion; they are not live qualification. Clipboard work uses the shared [copy helper](../../core/clipboard.ts), with feedback and timer cleanup owned by the exact modal.

Next verification should cover record families, hidden/conditional/required fields, sublist variants, large forms, sensitive displayed values, field-label modes, spreadsheet-formula values, localized formats, empty/unsaved/edit pages, iframe replacement and cleanup, overlay coexistence, clipboard/download failure, Import Assistant mapping, EN/FR, keyboard, screen reader, zoom, and forced-colors use.

## Maintenance and provenance

Project maintainer: **project owner**. The module declares the generic RaccoDeck maintainers contributor profile; it assigns no module author, primary maintainer, or backup maintainer. It declares **NetSuite CSV Template Generator** as inspiration; the [source registry](../../core/source-credit-profiles.ts) marks the profile `verified` but records the creator as **Creator unknown**. This does not establish copied code, accepted authorship, or module lineage.
