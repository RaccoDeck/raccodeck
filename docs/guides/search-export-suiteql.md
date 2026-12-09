# Search, exports and SuiteQL

RaccoDeck provides tools for supported saved-search pages, visible tables and
read-only query workflows. Enable only the module you need and read its guide.
Distributed beta packages start with features disabled.

## Common uses

- Inspect supported search columns or preview information on a search page.
- Export visible search results or table data for an authorized local workflow.
- Document available formulas, datasets, workbooks or report information.
- Use the read-only SuiteQL tools within the permissions of the current role.

Exports may cover only visible or loaded rows. Check pagination, filters and the
scope reported by the tool. A successful export does not prove that every row
in a search or account was included. Missing or unsupported information must
not be interpreted as an empty business result.

## Review before sharing

Query and export results can contain sensitive data even when the operation is
read-only. Inspect generated files before sharing them, and use your normal
data-handling rules. Query tools do not grant access beyond the current role.
Saved-search editing and native execution remain separate actions governed by
their module controls and your NetSuite authority.

For a bug report, record the feature, extension version, browser, page type and
steps. Use synthetic examples where possible. Capture a redacted panel or table
only if needed, removing account details, search criteria and business values.
