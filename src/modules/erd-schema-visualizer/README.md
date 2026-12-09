# `erd-schema-visualizer`

## Purpose

Provide a compact, local reference for common SuiteQL relationships and prepare
a bounded JOIN query for review in the read-only SuiteQL Scratchpad.

## Clean-room source

The functional idea is credited through `module.inspirations.ts`. Table notes
are curated RaccoDeck reference data and are not presented as a replacement for
the account-specific NetSuite Records Catalog.

## Safety

- Risk level: `read`
- NetSuite APIs used: none at render time
- Default enabled: no
- Cleanup required: no module-owned page DOM

Generated queries remain read-only and are transferred to the Scratchpad for
review; the module does not execute them automatically.

## Credits

Maintainers are declared in `module.contributors.ts`; clean-room inspiration is
declared separately in `module.inspirations.ts`.

## UAT

Open the Workbench panel, filter tables and fields, copy a generated query, and
verify that “Open in SuiteQL Scratchpad” transfers the exact query without
executing it.
