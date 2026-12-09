# Suitelet Forge Scaffold

Suitelet Forge Scaffold generates editable-by-copy SuiteScript 2.1 Suitelet starter code in a Workbench panel. It uses local templates and defaults only: it does not inspect the current account, request NetSuite data, execute the generated code, upload a file, create a script record, or deploy a Suitelet.

## Activation and use

This manual launcher requires **Command Palette**. Its existing manifest is an exception among developer tools because `defaultEnabled` is `true`; this makes the launcher available by default but does not generate or run code automatically. The manifest declares no route-specific match pattern.

Open **Suitelet Forge Scaffold**, select one of four templates, and optionally change the page title:

- **Standard Form**: a form with three fixed example fields, an optional fixed sublist, GET/POST branches, and audit logging of submitted parameters.
- **REST / JSON Endpoint**: a Suitelet-shaped JSON example with GET/POST branches, static sample data, and audit logging of the parsed POST body.
- **Search & SuiteQL Viewer**: generated text containing a fixed query that would read up to 50 real active customers if someone reviewed, deployed, and ran it in NetSuite.
- **Multi-step Wizard**: a fixed three-step Assistant example.

The remaining configuration values, fields, script name, client-script path, and sublist settings come from `DEFAULT_SUITELET_CONFIG`; the current panel exposes only template type and page title. **Copy Suitelet Code** writes the generated text to the clipboard. **Download .js File** creates a local Blob download and immediately revokes its object URL. Neither action installs or validates the script.

## Template and safety boundaries

Generated output is scaffold code, not account-derived code or a deployable assurance. The examples contain placeholder field IDs, a customer query, logging, generic error responses, and simplified GET/POST behavior. They do not establish permissions, governance usage, input validation, output encoding, data minimization, deployment parameters, or business correctness.

The page title is interpolated into generated JavaScript without escaping quotes or line breaks. Review and sanitize every edited value before using the output. In particular, review logging of request parameters/bodies and the fixed customer query before placing generated code in an account.

## Lifecycle, status, and remaining checks

The panel uses its owner document and keeps no network request, storage subscription, page mutation, or background observer. It has no `onDisable` hook and declares `cleanupRequired: false`; Workbench removal discards the panel DOM and listeners. Clipboard failure has no user-facing error path, and the generated-download click is not verified against browser download policy.

The [manifest](./module.manifest.ts) declares read risk, browser/UI support metadata, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. Support flags and synthetic DOM tests do not qualify Chrome, Firefox, Safari, or NetSuite execution.

Only the catalog name and description have EN/FR entries. Template names, form labels, status messages, generated comments, and generated Suitelet UI are hard-coded in English. The current panel also uses text emoji in its header and action labels; Redwood visual, icon, keyboard, narrow-layout, and runtime localization review remain open.

Relevant tests:

- [form and JSON generation plus interactive template switching](../../../tests/suitelet-forge-scaffold.test.ts)
- [panel owner-document behavior](../../../tests/shell-agnostic-panel-renderers.test.ts)
- [Workbench launcher registration](../../../tests/workbench-ux.test.tsx)

Next verification should cover all four generated templates, titles containing quotes and newlines, clipboard denial, download cancellation, close/reopen behavior, EN/FR presentation, and static analysis plus SuiteCloud validation of reviewed output in a disposable project. Deployment or account execution needs its own approved plan.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **NetSuite Utilities**. The [source registry](../../core/source-credit-profiles.ts) marks that external profile and its named creator as `verified`; this documentation lot did not independently verify the external source, copied code, or a specific module derivation.
