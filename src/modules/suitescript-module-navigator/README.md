# SuiteScript Module Navigator

Version 0.2 analyzes visible or explicitly pasted SuiteScript locally on the
exact current authenticated HTTPS NetSuite application page.

It recognizes AMD `define`/`require`, static and dynamic ESM imports,
export-from references, native `N/*`, relative, and `SuiteScripts/*` module
paths, plus likely SuiteScript entry points. Comments and string examples are
masked before syntax discovery.

The runtime examines at most 1,000 visible source candidates, analyzes 100,000
characters, captures 1,000 unique dependencies, retains 500 characters per
module path, and renders 250 rows. The copied JSON contains only capture
metadata, entry points, and module descriptors; it never contains raw source.

Search links are explicit same-origin NetSuite File searches. The module never
fetches a file, crawls File Cabinet, executes code, clicks a native control, or
saves, submits, uploads, or changes NetSuite data. Analyze, reload, and copy
actions are duplicate-safe, target/source-aware, accessible, and lifecycle-
owned.

See the [record and field usage guide](../../../docs/guides/record-fields.md).
