# Config Page Exporter

Exports visible configuration-page fields, help hints, and visible tables from
the current NetSuite page.

## Scope

- Risk: `export`.
- Default state: disabled.
- Runtime: content script, explicit Command Center action only.
- Data source: visible DOM fields and tables plus current URL context.
- Supported targets: Set Preferences, Company Information, Enable Features,
  Accounting Preferences, and similar NetSuite setup or preference pages.

## Safety

The module does not click native NetSuite controls, submit forms, fetch hidden
metadata, or mutate field values. It only prepares JSON, Markdown, and local
download payloads from the page that is already visible to the user.

Injected UI is owned by the shared Workbench and is removed when the Workbench
closes. No persistent listeners or page styles are installed by this module.

## Validation

- Local parser and render coverage: `tests/config-page-exporter.test.ts`.
- Live UAT source of truth: `docs/UAT_MATRIX.md`.
