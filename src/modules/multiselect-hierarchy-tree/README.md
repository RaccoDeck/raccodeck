# Multiselect Hierarchy Tree

Visually formats hierarchical options with clean indentation, tree connectors, and live selection counters in NetSuite multiselect controls.

## Status

Experimental; non-destructive visual formatting with full restoration on teardown. Disabled by default.

## Overview

NetSuite natively renders hierarchical list options (such as Accounts, Subsidiaries, Classes, Departments, and Locations) by joining parent and child names with colon delimiters:
```
1000 Assets : 1100 Current Assets : 1110 Bank Accounts : 1111 Operating Checking
```
In standard multiselect boxes and dropdowns, these long strings become unwieldy, overflow the container, and make identifying hierarchy levels tedious.

`multiselect-hierarchy-tree` enhances multiselect lists:
- **Tree-Structured Indentation:** Identifies ` : ` separators and indents child options hierarchically with clean tree branch markers (`└─ ` or structured non-breaking whitespace).
- **Full Path Tooltip Preservation:** Stores the complete hierarchical lineage in the native `title` attribute of the option so hover inspections always display the full parent path.
- **Selection Counter Badge:** Attaches a discrete Oracle Redwood pill next to the field label displaying `[ 3 / 18 ]` selected items that dynamically updates as options are toggled.
- **Form Integrity:** Does NOT mutate underlying `value` attributes or form submission payloads; only the user-facing display label is refined.
- **Strict Coexistence:** Designed to coexist with `multiselect-resizer` and `field-option-inspector` without layout or z-index collisions.

## Supported Controls

- Native `<select multiple>` controls with hierarchical options.
- NetSuite custom multiselect containers (`span.uir-multiselect`, `.dropdownDiv`, `.uir-multiselect-option`, `.ns-multi-dropdown`).

## UI Standards & Visual Language

- Formatted with Oracle Redwood design tokens (`border-radius: 4px`, font `11px`, subtle badge colors `#f1f5f9` / `#0284c7`).
- Non-breaking tree connectors (`\u00A0\u00A0└─ `) ensuring cross-browser rendering integrity.
- Zero raw emoji usage; clean vector presentation.

## Validation

- Tested with automated Vitest suites covering:
  - Hierarchical colon string parsing and depth calculation.
  - Option indentation formatting and full-path tooltip preservation.
  - Selected count calculation and reactive counter updates.
  - Complete rollback of option text and titles upon teardown.
