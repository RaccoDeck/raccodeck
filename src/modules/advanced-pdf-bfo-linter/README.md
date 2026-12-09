# Advanced PDF / BFO Linter

Advanced PDF / BFO Linter is an experimental, default-off manual read panel. It starts with an internal `SAMPLE_BFO_TEMPLATE`, not the template currently open in NetSuite. **Load Sample Template** restores that sample; users must paste actual source themselves. It does not fetch a template, inspect native editor content, save, preview, or change a NetSuite record.

## Heuristics and local fixes

[`lintBfoTemplate`](./module.entry.ts) splits only on `\n` and uses regular expressions/state stacks for: blank input; a `<pdf>`/`<pdfset>` occurrence; unescaped `&` outside a line containing `<![CDATA[`; dotted `${...}` variables; flex/grid, transform, CSS variables and `vw`/`vh`/`rem` while inside line-detected `<style>`; and unclosed `<#if>`/`<#list>` stacks. Its error/warning/info labels are local heuristics, not BFO, XML, FreeMarker, CSS, parser, renderer or NetSuite validation. A zero-finding result therefore does not establish the panel's “Clean BFO Template” claim of valid XML, safe variables or compliant CSS.

The checks miss cases: the root can occur anywhere, opening/closing style tags on the same line skip that line's CSS, and the unit word-boundary regex misses ordinary values such as `2rem`. Only one `if`/`list` opening and closing is counted per line; unmatched closing tags are ignored. Findings remain unchanged after typing until Analyze, Auto-Fix or Load Sample is used.

**1-Click Auto-Fix & Protect** changes only the panel textarea. It globally replaces regex-selected ampersands with `&amp;` and simple dotted `${a.b}` patterns with `${(a.b)!}`, including inside comments/CDATA, then reruns the same linter. Its count measures replacements, not validated repairs. It does not apply snippets individually, repair tags/CSS, preserve semantic intent, verify output, write the native editor, dispatch native events, or provide rollback. The input, issue list and diagnostics are unbounded; pasted source can therefore be large and can produce many rendered findings.

## UI and lifecycle boundaries

Initial diagnostics run on the sample. Copy Clean Code uses the panel owner's clipboard, awaits `writeText` when available, has no fallback/error handling, and reports success only after resolution. Analyze/Auto-Fix/Copy use the shared Workbench status helper. The panel builds parts of its English UI with `innerHTML`, uses emoji text characters rather than SVG controls, has a label without a `for` relationship, no local keyboard shortcut, focus trap, timeout, cancellation, live diagnostics region, EN/FR runtime localization, or module-owned cleanup. The surrounding Workbench owns its surface lifecycle; fixture coverage includes construction in the panel owner's document.

Review pasted sensitive content, screen readers, focus/zoom/forced colors, long diagnostics, clipboard denial, sample-versus-current-template confusion and compatibility with the Workbench. Manifest Classic/Redwood/Next and Chromium/Firefox/Safari support are declarations; the definition is experimental and fixtures are not BFO renderer qualification.

Tests read, not executed:

- [sample, regex diagnostics, fixes and panel-local application fixtures](../../../tests/advanced-pdf-bfo-linter.test.ts)
- [workbench/manual feature placement fixture](../../../tests/workbench-ux.test.tsx)

## Provenance

The manifest declares **RaccoDeck Maintainers**; the [shared contributor list](../../core/contributors.ts) contains the collective **RaccoDeck maintainers** profile. The [declared inspiration](./module.inspirations.ts) names **NetSuite Utilities**; its [local registry profile](../../core/source-credit-profiles.ts) has the existing `verified` flag and names **Matt Bernstein**. This is credit, not authorship or BFO-compatibility proof.
