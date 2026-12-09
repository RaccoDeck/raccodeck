# GL Impact Quick View

Statut de gouvernance (2026-10-01) : expérimental, avec le défaut désactivé et le risque `export` conservés. Les preuves actuelles ne suffisent pas à une qualification stable des scénarios métier, de leur responsabilité et de la recette live. Aucun auteur, responsable ou résultat de recette n'est inventé. Les préférences explicites demeurent inchangées.

## Purpose and personas

Local viewer for finance, consultants, administrators, developers and support inspecting values captured through the transaction's native GL Impact link. The drawer does not independently verify posting, account permissions or whether the returned table contains every accounting allocation.

## Reader and provenance contract

The existing same-origin HTTPS route validation, bounded HTML response, content-type check, timeout and abort lifecycle remain in place. Parsing recognizes a native GL table marker or explicit account/debit/credit/posting column semantics; an unrelated machine table is not accepted as GL evidence.

Header semantics take precedence over assumed native positions. Each actual row is retained, including zero, finite negative values and incomplete short rows. Known headers, footers and placeholders are excluded. Account text is not filtered by positive amounts or an account-name keyword. A missing posting value stays unknown and never becomes Yes.

Numbers use the returned HTML document language or the actual source document's explicit EN/FR language. The pure shared money parser accepts complete scalars, bounded currency adornments and negative parentheses; it rejects malformed, nonfinite or ambiguous values. Missing debit/credit cells remain absent. Empty/unrecognized/incomplete captures have unknown balance rather than balanced zero. Internal source/time/state metadata records an observed estimate, incomplete or unknown capture, never independent verification.

Local totals accumulate the shortest decimal representations of all admitted finite Numbers before one conversion. A returned total must be finite and roundtrip to that exact decimal; unsupported precision, overflow or nonzero underflow remains unknown. Cancellation occurs before conversion, independently of row order. Equal unsupported sides cannot produce favorable balance. Known totals are compared exactly without a cent tolerance; already admitted digits are retained. This boundary does not recover original text precision or declare currency, server rounding or posting behavior.

## Guide and exports

The drawer displays the supplied observation source, local capture timestamp and result state. Absent metadata or an invalid UTC ISO timestamp remains Unknown; rendering never substitutes the current time. This timestamp is a local observation time, not a server posting date. Estimated, incomplete, unknown and stale metadata remain distinct; no verified accounting outcome is asserted.

Equal captured totals use a neutral "Balanced captured totals (estimate)" label rather than a successful posting indicator. The source notice and unknown/incomplete warnings remain visible. Owned controls wrap and the content scrolls on narrow surfaces; colors use existing Redwood tokens where available. These presentation changes require separate light/dark and narrow browser acceptance and do not establish live qualification.

Different known totals use "Captured totals differ (estimate)". Cells show two decimals only when that notation preserves their admitted value; otherwise they retain the shortest numeric representation, including finite exponents. This avoids displaying fractional differences as equal rounded cells.

Open the drawer through its native GL link, or from the RaccoDeck panel. The drawer shows captured amounts with their signs and true zeros. Incomplete results show a visible notice and unknown balance, plus explicit Copy incomplete TSV / Export incomplete CSV actions. An empty or unrecognized capture disables those actions.

CSV/TSV retain the five columns Account, Debit, Credit, Entity, Memo, the existing filename and Total row. Every captured row is exported; unknown cells are explicit text. No metadata or notice record is inserted into the file. Incomplete exports retain warning feedback. Text uses the existing spreadsheet-safe serializer and literal DOM rendering; signed numeric values retain their numeric type.

## Cleanup, acceptance and UAT

The drawer owns one inspection session, request, bounded streaming body and copy-feedback timer. Closing, disabling or replacing its target invalidates late results and releases its overlay. Requests retain same-origin credentials, reject redirects/unexpected final URLs or MIME, and require a matching transaction ID; byte and wait limits apply even if fetch ignores abort. Native clipboard confirmation is bounded and requires the captured drawer/data to remain current. Fixtures cover actual entry/document ownership, same-origin links, EN/FR reordered headers, negative/zero/short rows, unknown posting, unrelated/empty tables, transparent incomplete actions, complete row preservation and malicious literal/formula text. These fixtures do not establish native shell qualification or live posting correctness; no live Classic/Redwood/Next UAT was performed for this change.

## Evidence and credits

Source: [module.entry.ts](module.entry.ts), [internal GL decimal arithmetic](../../core/utils/observed-gl-amount.ts). Tests: [gl-impact-quick-view.test.ts](../../../tests/gl-impact-quick-view.test.ts), [gl-observed-integrity.test.ts](../../../tests/gl-observed-integrity.test.ts), [gl-decimal-integrity-102.test.ts](../../../tests/gl-decimal-integrity-102.test.ts), [export-and-display-boundaries.test.ts](../../../tests/export-and-display-boundaries.test.ts). Inspirations and contributors remain declared in module metadata.
