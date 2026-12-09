# JSON Pretty Viewer

JSON Pretty Viewer reformats supported response-like content already present in the current NetSuite content document. It handles JSON objects and scalars, JSON Lines, XML, CSV/TSV, and base64 text that decodes to one of those formats. It does not fetch a response, execute code, submit a form, or change NetSuite data.

## Activation and detection

This is a default-off automatic inline feature with no **Command Palette** dependency. The manifest applies to configured NetSuite HTTPS pages rather than a specific route. On enable it scans the adapter's content document and subscribes to the shared DOM-mutation bus; page-load reconciliation rescans and moves the subscription when the content document changes.

Eligible sources include `pre`, `code`, `.debuggingText`, and a minimal raw response body with no normal form, table, input, navigation, or explicit code block. A `/next/` application body is deliberately skipped so bootstrap state is not mistaken for a response and the SPA mount is not replaced; explicit response blocks can still be formatted. Detection is heuristic, and hidden/custom widgets or unusual markup may be missed.

Valid content is replaced locally with a copy/download toolbar and a JSON tree, JSONL tree, XML block, or delimited table. The normal detector adds only valid non-text previews, so ignored invalid or unsupported blocks are not systematically marked. If `beautifyDebuggingJson` is called directly on such a target, its text remains and it receives an error marker and title. No automatic clipboard, download, navigation, or network action occurs.

## Display, copy, and download boundaries

JSON and scalar JSON pass through `JSON.parse` and pretty `JSON.stringify`; JSONL is parsed line by line and normalized. XML is parsed and serialized. CSV/TSV is parsed into rows; the table renders at most 250 rows, while its normal formatted text contains the header and at most 20 data rows. These formatted forms are not byte-for-byte or semantically lossless for every input, including duplicate JSON keys, numeric representation, XML serialization, and original whitespace.

The shared classifier rejects candidates above 200,000 normalized characters, but explicit raw targets are parsed again outside that classifier. Response handling therefore has no reliable total input, decoded-base64, recursion, CPU, or memory ceiling. The JSON tree builds the parsed structure recursively without a node budget.

Copy is explicit and uses the formatted representation. Download is also explicit: JSON, JSONL, and XML use their formatted result. CSV/TSV always use `decodedText ?? text`, including base64 input, and therefore retain the full normalized delimited content rather than the 20-row formatted preview. Files are created locally with a sanitized generated name. Copied or downloaded content can contain customer or account data and must be reviewed before sharing.

## Lifecycle, status, and remaining checks

Disable unsubscribes the mutation listener and restores `textContent` for still-connected successfully formatted targets. This does not restore original child nodes, their listeners, markup, or a previous title; invalid-target cleanup removes the error title rather than restoring an earlier title. Detached targets remain referenced by the map until cleanup runs. These are material lifecycle limits for interactive or dynamically replaced source blocks.

The [manifest](./module.manifest.ts) declares export risk, browser/UI support metadata, `needs-uat` for Next, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. Support flags and synthetic fixtures do not qualify installed Chrome/Firefox behavior, iframe realms, or authenticated NetSuite pages.

The catalog name and description have EN/FR entries. Runtime copy/download labels, errors, summaries, and tree presentation are English or structural only. Keyboard traversal, screen readers, large recursive trees, narrow layouts, high contrast, and runtime localization remain open.

Relevant tests:

- [JSON, XML, JSONL, scalar, base64, invalid-input, and disable restoration fixtures](../../../tests/tampermonkey-migrations.test.ts)
- [CSV/TSV display and local download behavior](../../../tests/phase2-developer-productivity.test.ts)
- [embedded content-document ownership and Next body exclusion](../../../tests/content-dom-ui-adapters.test.ts)

Next verification should use approved already-opened response pages for every supported format; cover large and deeply nested values, malformed/base64 inputs, detached or interactive targets, mutation bursts, iframe replacement, disable/re-enable, clipboard denial, download cancellation, EN/FR, keyboard, and assistive technology. Do not open an unknown Suitelet or RESTlet as read-only UAT: that action can execute server-side code and requires an appropriate approved plan.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **NetSuite Utils** and **SuiteAdvanced for NetSuite**. The [source registry](../../core/source-credit-profiles.ts) marks those external profiles and named creators as `verified`; this documentation lot did not independently verify the sources, copied code, or a particular module lineage.
