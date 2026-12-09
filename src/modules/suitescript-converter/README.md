# SuiteScript Converter

`suitescript-converter` is an experimental, default-off Developer Tools module declared as **export**. It builds a local SuiteScript 2.x starter wrapper from pasted JavaScript and offers copyable output. It does not execute input or output, access NetSuite, inspect a file, save a script, validate syntax, or certify a semantic migration.

## Conversion model

The converter trims trailing whitespace/normalizes CRLF, scans for a fixed list of `nlapi*` names, and applies regular-expression replacements. It recognizes load/create/submit/delete record calls, current-record get/set, lookup/search, then emits a `define([...], ...)` wrapper with defaults `@NApiVersion 2.1`, `UserEventScript`, and `beforeLoad`. Module inference is occurrence-based and falls back to `N/record` even when no legacy API is found.

This is textual rewriting, not parsing. Matching can alter comments/strings, truncate nested expressions or mishandle optional arguments. Search conversion discards the saved-search ID and inserts a 1,000-row range; lookup returns a different-shaped expression without adapting consumers. A matched `nlapiDeleteRecord` becomes a comment, but unmatched/aliased destructive calls can remain, and other write calls remain executable. The wrapper shadows the imported currentRecord name with a context-derived record that can be null. API-version/script-type/entry-point options are interpolated without semantic validation; selecting 2.0 does not transpile the generated syntax. The transformation list counts distinct regex rules, not complete conversions. Unrecognized legacy calls can remain while the panel says none were detected.

## Panel, data and limits

The owner-document panel initially generates an empty starter and regenerates on Convert. Changing the source does not invalidate the previous output; Copy can therefore copy an older conversion. It calls optional Clipboard API directly, silently catches rejection, and gives no completion feedback or fallback. Source/output remain textarea values for the panel lifetime, with no persistence, input-size/work bound, parser, download or server validation. Output uses text, not HTML execution. UI/generated comments are English; the source relies on its placeholder, output lacks a label, and summary changes lack live announcements. No result status proves acceptance by another tool.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), and [module.definition.ts](module.definition.ts) were read. The converter case in [read-only-tools.test.ts](../../../tests/read-only-tools.test.ts) was read, not executed. It asserts module names and output substrings for simple legacy calls, not parsing, compilation, behavioral equivalence, deployment or NetSuite behavior.

[module.contributors.ts](module.contributors.ts) declares collective RaccoDeck maintainers. There is no inspiration declaration or evidence of individual authorship here.

## Follow-up

Label output as an editable draft and require parser/type/lint plus account-specific API and permission review before use. A product plan should define source/output size and retention, reliable copy feedback, and unsupported-pattern reporting rather than implying migration validation.
