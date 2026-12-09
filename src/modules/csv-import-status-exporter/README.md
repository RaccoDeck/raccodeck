# CSV Import Status Exporter

Exports visible CSV import status, result, response, mapping, and error evidence
from strict HTTPS NetSuite CSV import pages. The module is default-off and
export-scoped; unrelated and Notice pages fail closed.

The read-only workbench detects visible CSV field mappings, field IDs, sample
values, and same-origin navigation links that point back to CSV import status or
assistant pages. It also recognizes NetSuite's exact
`/app/setup/upload/csv/uploadlogcsv.nl?wqid=...` response URL even when the
visible label is generic. Links and response previews are explicit user actions.

## Safety

- Reads the current DOM and validates response/navigation targets as HTTPS,
  same-origin NetSuite URLs.
- Excludes hidden, sensitive-column, cross-origin, and RaccoDeck-owned evidence.
- Bounds collection to 2,000 link candidates, 100 response links, 100 navigation
  links, 200 table candidates, 50 evidence tables, 5,000 rows, 100 mappings, and
  2,000 characters per value, with explicit completeness/truncation metadata.
- Bounds the inline response preview to 1 MB, renders it with `textContent`, and
  aborts in-flight reads on cancellation, rerender, navigation, or disable.
- Sanitizes exported NetSuite URLs before JSON/Markdown output.
- Rejects visible navigation labels that look like Submit, Save, Run, Retry,
  Upload, Delete, Finish, Cancel, or Start Import.
- Does not submit, retry, rerun, upload, paginate, or mutate CSV imports.
