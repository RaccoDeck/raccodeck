# Script Analyzer Lite

Script Analyzer Lite is an experimental, default-off manual read tool opened through the workbench. Its [entry](./module.entry.ts) copies the largest current textarea value, or, only when no nonempty textarea is found, the largest `pre`/`code` text block from the resolved content document into a panel textarea. It performs no fetch, NetSuite API call, storage write, file read, or script execution.

## Analysis model

Initial rendering analyzes that captured text; **Analyze** reruns against the editable panel textarea. There is no source/result length, block-count, timeout, cancellation, visibility, hidden-node, iframe-subtree, RaccoDeck-owned-surface exclusion, or stale-document bound. “Largest visible code block” in the placeholder is imprecise: selection does not check computed visibility and treats any textarea as higher priority than code blocks.

The result is a set of regular-expression hints: quoted `N/*` modules, `@NApiVersion`, named entry-point words, selected `record.*`/`search.*` calls, two record-type patterns, quoted field-ID-like strings, and two file-reference patterns. It is not a parser, linter, dependency resolver, permission check, API execution, or verified source analysis. Comments, strings, formatting, aliases, dynamic imports, nonmatching syntax and unbounded pasted text can yield false positives, false negatives, missing results or slow rendering. Empty categories display **None found**; that is not evidence the API or construct is absent.

Results are rendered with `textContent` into plain paragraphs/code elements. Runtime strings and button labels are English; the module itself supplies no SVG, live status, keyboard shortcut, focus/lifecycle management, copy/export control, EN/FR runtime localization, or cleanup resource. The Workbench shell owns its own DOM/focus lifecycle. Review focus order, textarea labels, screen readers, very large source text, sensitive pasted content, content-document replacement and command-palette/workbench coexistence. Classic/Redwood support, Next `needs-uat`, Chromium/Firefox and Safari false are manifest declarations, not qualification.

Tests read, not executed:

- [regex category results and sorting fixture](../../../tests/read-only-tools.test.ts)
- [workbench feature-list placement fixture](../../../tests/workbench-ux.test.tsx)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared contributor list includes **project owner**. Its [declared inspirations](./module.inspirations.ts) map through the local registry to **NetSuite Script Analyzer** (David Nahum), **SuiteScript Explorer** (felipenahuelviera), **NetSuite Utils** (George Harrington), and **SuiteAdvanced for NetSuite** (Adam Smith / burkybang). Registry declarations are credit, not authorship proof or UI-analysis qualification.
