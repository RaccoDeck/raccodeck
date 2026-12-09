# Email Template Documenter

`email-template-documenter` is an experimental, default-off Developer Tools panel. Its manifest declares an **export** risk and DOM-only access. Opening the action opens the Workbench; rendering the panel scans the current template document and offers **Copy JSON** and **Copy Markdown**. It does not save, preview, send, or modify a NetSuite email template.

## What it reads

The collector in [module.entry.ts](module.entry.ts) queries `textarea`, `input[type="text"]`, `pre`, `code`, and `[contenteditable="true"]`. Before reading a candidate, it uses the shared `isComputedVisible` service to exclude `hidden`, `aria-hidden="true"`, and computed `display:none` or `visibility:hidden/collapse` on the element or its ancestors, using each element's owning document. For retained candidates it reads `.value` for text controls and `.textContent` for the others, then keeps a candidate when either:

- its text resembles FreeMarker or a legacy merge field; or
- its label, id, or name resembles an email/template field and its text meets the small minimum length.

The reported block kind is an inference. A short label/id containing `subject` or `title` becomes `subject`; body-like names or literal `<html`/`<body` become `body`; every other retained value is a `fragment`. This is regex and naming heuristics, not FreeMarker parsing or a NetSuite template model.

For each retained value the report deduplicates repeated `label + first 1,000 characters`, extracts unique sorted `${...}` variables, `<#...>` directive names, `{legacy.field}` merge fields, and literal `http(s)` strings, and normalizes whitespace in a preview sliced from the first 260 source characters. Different tails can share a deduplication key; counts are unique values, not occurrence counts. The original template content is not emitted in full, but labels, extracted values, previews, links, and the supplied page URL may still be sensitive.

Visibility here means the shared DOM/computed-style predicate, not viewport intersection or occlusion. The collector does not separately exclude RaccoDeck-owned content and has no total candidate, block, link, variable, or scan-time cap. Plain `input` elements without an explicit `type="text"` are outside its selector; `contenteditable` content is read as text rather than HTML, so attributes and link targets there are not parsed.

## Copies, documents, and failure boundary

Markdown includes the un-sanitized report URL in a `Source:` line and lists link counts rather than link values; JSON includes the extracted links and report URL. Markdown escapes table text through the shared text helper, but this is not a general privacy redaction or template-language validator.

Both buttons use [the document-scoped copy helper](../../core/ui-kit/content.ts), which calls the owning document’s Clipboard API when available; only an absent API selects the temporary textarea/`execCommand` fallback. Rejection does not trigger that fallback, which also does not restore previous focus/selection. This panel supplies no timeout, abort signal, busy state, success message, or error message. A failed copy can therefore leave no panel feedback. It creates copies only; there is no download action.

The entry passes `context.uiAdapter?.contentDocument ?? document` as the read source while it creates cards in the Workbench container’s owning document. That supports an embedded Classic source with a host-side panel, as exercised in the fixture, but it does not make all iframe/lifecycle combinations qualified. Collection is synchronous and has no stale-result generation or module-owned observer/cleanup beyond Workbench ownership.

## Interface and declared support

The cards and buttons use text and `textContent`; the module does not add SVG icons. The panel itself contains English strings such as “visible email template block(s)” and field-count wording. The catalogue name and description have EN/FR entries, but the runtime panel has not been proven localized. The manifest declares Chromium and Firefox support, Safari false; Classic and Redwood supported; Next needs UAT. Those are declarations, not live-account evidence.

## Evidence and provenance

The focused regressions in [tests/email-template-documenter.test.ts](../../../tests/email-template-documenter.test.ts) construct happy-dom examples for variables, directives, legacy merge fields, a Notice page, panel payload factories, and an embedded iframe document. Visibility cases cover all five candidate types, direct and ancestor attributes/styles including collapse, hidden getters left unread, and iframe-owning-document CSS. They check collector, panel, JSON and Markdown content without exercising clipboard. This synthetic scope does not prove live NetSuite visibility, clipboard outcome, browser support, or template parsing fidelity.

The manifest declares `RaccoDeck maintainers` and imports the shared collective maintainer profile in [module.contributors.ts](module.contributors.ts). There is no module inspirations declaration. These are local declarations, not authorship or qualification proof.

## Maintenance checks

Before expanding this feature, define a product/privacy policy for extension-owned DOM, URL/link redaction, report bounds, and copy feedback. Validate actual Classic, Redwood, Next, iframe, keyboard/focus, EN/FR, and accessibility behavior separately; the focused synthetic visibility tests are not live-account UAT.
