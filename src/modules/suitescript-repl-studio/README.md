# SuiteScript REPL Studio

SuiteScript REPL Studio is an experimental, in-memory editor for explicitly running one SuiteScript 2.x or SuiteScript 1.0 snippet in the current NetSuite page context. It uses the same typed one-shot transport and durable local audit ledger as SuiteRunner; it does not publish a generic DOM event or install an eval listener.

## Safety and activation

- The feature is `debug`, experimental, not recommended, and disabled by default.
- Enabling it from off to on is covered by the platform's one-time high-risk activation acknowledgement. Runs do not use Power Mode and do not add a second phrase prompt.
- Nothing runs on page load, panel open, snippet selection, language change, clear, or export. Only the Run button or Ctrl/Command+Enter launches the current source.
- The audit intent must be recorded before the typed page operation can start. The returned envelope, execution type, code hash, detected APIs, mutation flag, size and shape are validated before the result is shown or exported.
- Static mutation detection is a warning and audit aid, not a sandbox. A snippet runs with the current NetSuite session and can read or change anything that the current user and loaded page APIs allow.

## Runtime behavior

The runtime selector is explicit; the editor does not guess from source text. The included SuiteScript 2.x examples return Promises around NetSuite `require(...)`, so asynchronous module callbacks are awaited by the one-shot runner. The SuiteScript 1.0 example uses the page's `nlapiGetContext` API.

Results remain in memory. A successful, validated result can be exported locally as JSON only after an explicit Export action. There is no command history, server persistence, source persistence, or automatic replay. Changing language updates labels and status text without replacing the editor source, current output, or focus.

Closing/replacing the panel or disabling the feature aborts pending pre-launch work, removes listeners and suppresses late UI updates. Once page-context code has actually started, closing the panel cannot undo its side effects; the audit outcome is still finalized when possible.

The DevTools loader button only copies source; it does not inject or execute it.
If pasted and executed manually, it assigns the requested modules to `window.N`
only when that name is unused (checked again after asynchronous module loading).
Manual DevTools execution is outside RaccoDeck activation/execution audit and
cleanup: use the panel's Run workflow when an audited operation is required.
Clipboard status is separate from validated output, so copying never replaces
an execution result or changes its export. Rejection, cancellation and timeout
remain visible without late updates after disposal.

Developer links accept only an authenticated-profile-compatible NetSuite HTTPS
origin, otherwise falling back to the public system origin. Schema Browser is
explicitly labelled as the retained 2024.1 reference, not current-release proof.

## Compatibility limits

- SuiteScript 2.x requires a usable NetSuite RequireJS context. Home/dashboard pages may not expose it; use a record/transaction page or SuiteRunner's SuiteQL mode when appropriate.
- SuiteScript 1.0 requires the relevant `nlapi*` globals on the active page.
- Output is deliberately bounded by the shared runner. Very large, cyclic, deeply nested, or unsupported values are rejected or serialized to the runner's bounded representation.
- Classic, Redwood and Next are all `needs-uat`. No live authenticated browser qualification is claimed by this module yet.
- Chromium and Firefox are declared targets. Safari is disabled pending proof.

## Ownership and credits

Implementation authorship remains unreviewed. Current project maintainers are not presented as original authors. The existing `netsuite-full-tools` inspiration reference is preserved in `module.inspirations.ts`.

## Validation

Run the focused contracts from the repository root:

```text
npm test -- --run tests/suite-runner-execution-service.test.ts tests/suite-runner-gated.test.ts tests/suitescript-repl-studio.test.ts tests/high-risk-audit-producer-boundary.test.ts
npm run compile
```

These checks use an explicit simulated typed transport; they do not constitute authenticated NetSuite or packaged-extension browser evidence.
