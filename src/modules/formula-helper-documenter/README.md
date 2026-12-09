# Formula Helper/Documenter

`formula-helper-documenter` 0.3 documents formula-like expressions already
visible on the current NetSuite application page. It extracts bounded `{field}`
references and supported SQL/formula functions, offers copy-only suggestions
from visible non-sensitive fields and a fixed local function catalog, and can
explicitly insert a saved local-library fragment into the active unsaved Formula
draft.

Because the module exposes this write action, version 0.3 is disabled by
default and requires the standard privileged-feature activation consent. Copy
and documentation actions remain read/export-only after activation.

## Safety contract

- Accept only the exact authenticated HTTPS NetSuite `.nl` application target.
- Reject external, unrelated, login, Notice, permission, error,
  expired-session, and stale contexts.
- Examine at most 1,000 textarea, text-input, code, table-cell, or
  explicit formula candidates and retain at most 100 formula references,
  20,000 characters per candidate, and 250,000 captured source characters
  overall.
- Retain at most 500 unique `{field}` references per formula and 300 characters
  per label; cap autocomplete at 1,000 visible fields and 50 results.
- Exclude hidden, nested, RaccoDeck-owned, and sensitive candidates and fields;
  sanitize embedded URLs before rendering or copying.
- Revalidate the exact target and captured-source signature before report copy,
  and revalidate current visible suggestions before suggestion copy.
- Keep capture, refresh, report copy, suggestion copy, and local-library
  management read/export-only.
- Before an explicit library insertion, persist a high-risk audit intent,
  revalidate the exact route, target, value, selection, lifecycle, and bounded
  payload, then emit native `input` and `change` events only for that active
  Formula draft.
- Store only bounded target identifiers and SHA-256 payload/value hashes in the
  insertion audit; never persist plaintext formula contents in the audit.
- Never validate, execute, save, submit, preview, run, or otherwise commit a
  formula. NetSuite Save remains a separate native action.

Refresh and copy actions acknowledge input immediately, prevent overlapping
work, expose accessible completion or failure status, bound clipboard waiting,
and stop with the owning feature lifecycle. Formula insertion fails closed when
the intent cannot be stored and reports an unresolved terminal audit without
inviting a duplicate insertion.

## Shared reading boundary

Formula capture, target qualification, report types and Markdown serialization
live in `src/core/netsuite/formula-inspection.ts`. Export consumers import that
reader directly; they do not load this module's panel, library or insertion owner.
The entry retains its existing named exports for compatibility.

This extraction preserves existing algorithms and limits. The candidate budget
is applied before hidden/owned/nested exclusions, not after them. It does not
establish exhaustive formula discovery, native JET support or account UAT.
