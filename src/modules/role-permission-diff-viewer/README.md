# Role Permission Diff Viewer

## Purpose and personas

Illustrative comparison tool for administrators, consultants, developers and support learning permission-level differences. The panel compares three fixed example profiles: Administrator, Accountant and Sales Representative. It does not load current account or custom roles and does not perform an access, segregation-of-duties or compliance audit.

## Provenance and compatibility

The panel, selectors, role headings, export action and CSV role headings identify the data as illustrative. Internal result metadata records source `illustrative-role-profiles`, no account observation date (`not-observed`) and state `estimated`. Permission values and stable IDs `administrator`, `accountant` and `sales-rep` are retained. Administrator is not presented as a verified complete standard profile.

`computeRoleDiff` retains the category/name/levels/status fields, sorted by category and name. A missing or malformed level is `Unknown`, not explicit `None`; a supplied `None` is a known level difference. Missing entries retain their missing status and malformed present levels use `unknown`. Rendering uses the container's owner document. Shared level parsing keeps both role comparators consistent.

## Guide and workflow

Choose two example profiles, use Show Only Differences or search permissions, then inspect the table and example metrics. Export illustrative CSV downloads the complete comparison with the existing five columns: Category, Permission Name, role A, role B, Status. The role headings include the illustrative qualifier. Quoted permission rows, status values and the filename based on stable IDs retain their format. The panel has no account-role import or Markdown export.

## Acceptance, cleanup and UAT

Fixtures verify fixed-profile calculations, identical profiles, panel ownership, explicit labels and CSV structure/data/filename. The enclosing feature panel owns disposal of this panel's DOM and event properties. These fixtures establish neither account permission accuracy nor Classic/Redwood/Next live UAT.

## Evidence and credits

Source: [module.entry.ts](module.entry.ts). Tests: [role-permission-diff-viewer.test.ts](../../../tests/role-permission-diff-viewer.test.ts). Inspirations and contributors remain declared in module metadata. Fixed examples must not be treated as account audit evidence.
