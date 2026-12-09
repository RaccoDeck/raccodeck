# Mass Update Documenter

Exports visible evidence from strict HTTPS NetSuite Mass Update setup, list,
status, and result pages. The module is default-off and export-scoped;
unrelated and NetSuite Notice pages fail closed.

The workbench documents visible mass-update fields and structurally relevant
criteria, result, and status tables as JSON or Markdown. Every export includes
the detected page kind, captured/total counts, configured limits, and an
explicit truncation flag.

## Safety

- Reads only the current visible DOM on a supported Mass Update page.
- Excludes hidden, sensitive-field, sensitive-column, and RaccoDeck-owned
  evidence.
- Sanitizes the source URL and visible URL-bearing values before export.
- Bounds collection to 500 fields, 200 scanned table candidates, 50 relevant
  tables, 5,000 rows, and 2,000 characters per visible value.
- Matches tables from their caption or visible headers rather than arbitrary
  cell contents.
- Does not preview, run, save, submit, retry, paginate, or mutate a mass update.
