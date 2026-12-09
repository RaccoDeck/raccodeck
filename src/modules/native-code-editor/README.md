# Native Code Editor

Native Code Editor adds an escaped text underlay to native textareas that the shared code-candidate detector classifies as JSON, XML, CSV/TSV, SQL, SuiteScript, FreeMarker, or other code-like text. JSON/SuiteScript, SQL, and XML branches add heuristic syntax colors; other eligible formats retain the escaped underlay without token colors. The original textarea remains the editable control. The module does not replace its value, save it, submit a form, copy content, or send a network request.

## Activation and behavior

This is a default-off inline content-lifecycle feature. It has no **Command Palette** dependency. Enable it in RaccoDeck; `onEnable` and each `onPageLoad` scan the active content document and wrap eligible textareas. The manifest declares no route-specific match pattern, so candidate detection rather than a URL path decides whether an overlay appears. Next is declared `needs-uat`.

The shared detector ignores hidden elements, unsafe input types, existing CodeMirror/code-widget areas, execution-log tables, and RaccoDeck-owned viewers. Candidate text must contain between 2 and 200,000 normalized characters and match a supported structure or code heuristic. The collector enumerates every matching DOM node before classifying it and does not cap the number of candidates, so the per-candidate length check is not a global CPU or memory budget.

For each eligible textarea, the module moves the original node into a relative wrapper, makes its text transparent while retaining its caret, and places an escaped, pointer-free `<pre><code>` layer underneath it. Input retokenizes the entire current `textarea.value`; scrolling synchronizes the underlay. Only textareas found during the lifecycle scan are attached, so fields added later are not handled until another page-load reconciliation or re-enable.

## Lifecycle and limitations

Before every mount, the module runs all retained cleanups. Disable or feature-scope disposal removes input/scroll listeners, wrappers, marker attributes, and restores the original textarea position and exact inline style when the original parent remains available. It has no mutation observer or background work.

The syntax formatter escapes HTML before inserting highlighting spans, but its tokenization is heuristic rather than a parser. Large values are fully retokenized on every input, and hard-coded light colors have not been qualified for dark mode, forced colors, zoom, or all Redwood themes. The duplicated underlay text is not marked `aria-hidden`, so screen-reader behavior needs verification.

Candidate helpers use global `Document`, `HTMLTextAreaElement`, and `document.getElementById` checks in parts of detection. Existing synthetic `createHTMLDocument` coverage does not establish behavior in every real cross-realm iframe; no browser failure is claimed by this documentation.

The [manifest](./module.manifest.ts) declares read risk, `contentLifecycle`, browser/UI support metadata, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. These declarations and fixtures are not Chrome, Firefox, Safari, or authenticated NetSuite qualification.

The catalog name and description have EN/FR entries. The overlay introduces no visible prose, but syntax colors and accessibility behavior still require UI review.

Relevant tests:

- [active content-document ownership](../../../tests/content-dom-ui-adapters.test.ts)
- [exact style, node, and reactivation cleanup](../../../tests/p1-lifecycle-url-hardening.test.ts)
- [shared code-candidate classification](../../../tests/phase2-developer-productivity.test.ts)

Next verification should exercise supported and rejected textarea shapes, large-value typing, scroll alignment, fields added after activation, page navigation, disable/re-enable, iframe replacement and real cross-realm documents, dark/forced-color themes, keyboard editing, screen readers, and preservation of the original textarea node and value through the read-only lifecycle. Any real native form submission requires a separate approved write-test plan.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **NetSuite Utilities** and **SuiteAdvanced for NetSuite**. The [source registry](../../core/source-credit-profiles.ts) marks those external profiles and named creators as `verified`; this documentation lot did not independently verify the sources, copied code, or a particular module lineage.
