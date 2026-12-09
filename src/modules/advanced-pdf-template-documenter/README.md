# Advanced PDF / HTML Template Documenter

Advanced PDF / HTML Template Documenter is an experimental, default-off **write** module. It has two different surfaces: a workbench report that reads current DOM summaries, and the installed [power tools](./advanced-pdf-power-tools.ts), which can alter an unsaved native editor, submit native Preview flows, and delegate native Save or Save & Edit after durable audit. The report is not a complete description of the module's effects.

## Current-page report and copies

The report reads the global document, not the panel's owner/content document. It scans every textarea/pre/code without visibility or RaccoDeck-owned-surface exclusion, accepts template-like text of at least 10 characters, deduplicates by the first 500 characters, and emits unbounded directives/variables plus a normalized 260-character preview. Distinct templates sharing that prefix can collapse into one; the root flag recognizes `pdf`, not `pdfset`. It also reads recognized non-hidden metadata fields through the UI adapter, deduplicates by ID/label and retains the first 40 after collection. Hidden field type is excluded, but CSS-hidden content and retained field values can appear in JSON/Markdown. There is no remote template fetch, template execution or completeness indicator; the report's “Visible DOM only” wording overstates its filtering.

Copy JSON and Markdown use the global clipboard API and silently ignore rejection; there is no fallback, timeout, status or cancellation. The report includes its URL, page title, metadata values and template-derived variables/directives. Markdown escapes table pipes/newlines only. Buttons and summary use `t()` fallbacks, while Markdown headings stay English and the readonly textarea has no associated label.

## Installed editor power tools

The entry passes the global document on page load/action. Installation requires an exact HTTPS Advanced PDF template route and one valid template ID, plus a detected editor page; Side Preview additionally needs the native form/action/editor controls. The toolbar provides suggestions, Preview, Save, Save & Edit and native version controls. Versions delegates a native click; changing a cloned native select assigns its value and dispatches `input`/`change`. A lone current-version label stays readonly; the exported version-URL helper is not the installed picker.

Suggestion insertion has two paths. Plain textareas use `setRangeText`; plain contenteditable replaces its text with the existing text plus the suggestion. Both dispatch local input without the rich-editor snapshot boundary or a local durable audit. Ace/CodeMirror/CM6 use typed `advancedPdfEditorInsert`, checking URL, instance, content hash, selection and fixed-snippet/token provenance. MAIN snapshots read at most eight hosts per adapter and one million characters per host, without a visibility filter. The menu displays seven fixed snippets plus eight discovered tokens. A returned `mutation-unverified` result locks that editor until cleanup; a transport failure has no equivalent terminal lock. These are unsaved edits, with no persistence or rollback guarantee.

Side Preview posts the native form's complete `FormData` with action PREVIEW to an initially validated same-origin/template URL. Fetch follows redirects and does not recheck `response.url`; `arrayBuffer()` has no size cap. A PDF content type plus `%PDF-` signature creates a local Blob and **removes the iframe sandbox**. Recognized JSON errors become escaped text in sandboxed `srcdoc`. Unknown responses or fetch errors can retry through native `requestSubmit`/`submit`, so one request may already have reached NetSuite before the retry. Native transport temporarily changes and restores form state; it does not inspect the returned document. An iframe load is not proof of successful PDF rendering.

The iframe starts with `allow-scripts allow-downloads`, without `allow-same-origin`. Side transactions have a 15-second timeout, abort controller, correlated frame and object-URL cleanup. Side/Live defaults are false, delay defaults to 3,000 ms (clamped 250–15,000), width 45% (25–75%). Side activation/default restoration is inert until Preview or explicit Live activation; subsequent edits and global keydown can schedule previews, with one dirty follow-up after a pending request. Generic Preview clicks a visible native control and may also embed an exposed same-origin URL, with no equivalent response inspection or timeout. Preview paths do not use the Save audit chain.

Save and Save & Edit record durable intent and delegation authorization, revalidating the first editor and native control/page/form identity around those waits. Normal controls are clicked directly; Save & Edit can use one exact hidden split-menu action. Only the fallback uses typed `advancedPdfSaveEdit`, whose receiver validates the fixed control and calls `NLMultiButton_doAction('multibutton_pdfsubmit', 'submitedit')`. A local pending flag serializes these buttons, but no backup or rollback is created. Successful delegation is recorded as unobservable after navigation. A thrown native action or lost response can leave effects uncertain despite an error message claiming no delegation; terminal audit persistence can also fail. Save & Edit's resulting page remains NetSuite-controlled.

## Ownership and review

The installer shares one claimed installation across canonical/legacy users. Cleanup removes owned overlays, previews, URLs and listeners, disconnects its body MutationObserver and restores captured native styles/form state. It listens for window resize, not a ResizeObserver. Entry `onDisable` is empty: scoped claims release through lifecycle disposal, while direct unscoped installs require explicit cleanup. A new document installation replaces the previous singleton. Restoration can overwrite intervening native/module style changes.

Autocomplete uses Ctrl/Cmd+Space and arrow/Enter/Escape handling; global Ctrl/Cmd+P and S intercept native shortcuts. The divider is focusable with separator ARIA but has pointer-only resizing. Toolbar `t()` strings coexist with English error paths/native labels and fixed colors. Review accessibility, report privacy, keyboard scope, host/content routing, native retries and coexistence with Formatter. Manifest Classic supported, Redwood limited, Next not applicable, Chromium/Firefox true and Safari false are declarations; the definition remains experimental.

Tests read, not executed:

- [report collection/serialization and panel fixture](../../../tests/p3-analysis-helpers.test.ts) — asserts sample outputs, not CSS visibility filtering.
- [suggestion, preview, save/audit and cleanup fixtures](../../../tests/advanced-pdf-power-tools.test.ts)
- [typed main-world boundary and receiver contract fixture](../../../tests/advanced-pdf-main-world-boundary.test.ts)
- [high-risk producer boundary fixture](../../../tests/high-risk-audit-producer-boundary.test.ts)

Power-tools fixtures mock audit storage, bridge results, native submission and frame events. MAIN-boundary fixtures execute the public receiver against simulated editor APIs. Neither proves a real PDF rendered, a native save persisted, or account/browser compatibility; no tests or native actions were executed for this documentation lot.

## Provenance

The manifest declares **RaccoDeck maintainers**; the [shared contributor list](../../core/contributors.ts) contains the collective **RaccoDeck maintainers** profile. The [inspirations declaration](./module.inspirations.ts) is empty, so no external inspiration or individual authorship is claimed.
