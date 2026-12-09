# Visible BOM inspection (legacy ID: recursive-bom-tree)

Default-off, experimental, manual export of the direct components recognized on
the current item/assembly page. The module ID and saved settings are retained.
It does not query inventory, explode nested assemblies or prove stock availability.
`maxExplosionDepth` is retained as a reserved setting, not an implemented traversal.
Missing quantities remain `null`; zero is preserved. Stock/type values are never
invented. JSON and Markdown retain explicit limitations; tabular exports are
snapshots of visible component fields, not inventory or procurement advice.

## Architecture and interaction

Workbench and the legacy inline launcher share one Redwood inspection renderer,
SVG controls and manual snapshot export toolbar. Inline modals use owned Shadow
DOM and the overlay manager; document styles target only the launcher. The native
title reader excludes injected controls. The original host/content context is
retained through an embedded Classic launcher and its host-shell modal.

The inspection session owns translation listeners and observer subscriptions.
Closing, disabling or replacing the target invalidates actions and aborts pending
clipboard waits. One clipboard action runs at a time. A copy already dispatched
to the operating system cannot be undone. EN/FR changes preserve native data.

Google Sheets means copying quoted, formula-neutralized TSV and opening a blank
sheet; the user pastes manually. No integration, upload, persistent cache or
automatic third-party transmission is implemented. CSV/Markdown/JSON remain
explicit manual exports; JSON may include sensitive account metadata and values.

## Validation limits

Tests cover native-title isolation, missing/zero quantities, escaped text,
serialization, embedded content invalidation and cleanup. Synthetic browser
fixtures exercise the actual renderers and shared styles, not authenticated
NetSuite, native JET components or permissions. Classic, Redwood and Next remain
`needs-uat`. Recognition currently relies on a bounded set of English member
labels and fallback positions; ambiguous/localized quantities remain unknown.
Existing attribution and inspiration records are preserved without guessing authors.
