# Suitelet Context Panel

Suitelet Context Panel reports the current Suitelet or RESTlet hosting context in the RaccoDeck Workbench. It shows a sanitized URL, account-domain and environment hints, non-sensitive query parameters, visible same-origin links, and validated links back to related Script and Deployment records. The legacy `suitelet-actions` definition is absorbed into this module and is not a separate active feature.

## Activation and supported pages

This is a manual, default-off launcher that requires **Command Palette**. Enable both features and open **Suitelet Context Panel** from the palette. The runtime manifest is limited to configured NetSuite HTTPS matches; hosting-specific controls appear only for:

- `/app/site/hosting/scriptlet.nl`
- `/app/site/hosting/restlet.nl`

On other matched pages the panel reports that the current page is not a hosting endpoint. It does not generate, probe, or request a hosting URL. In a Next shell it reads the adapter's content document while rendering in the Workbench owner document; Next remains `needs-uat`.

Related record links come from visible same-origin anchors and validated `script` / `deploy` identifiers. A custom deployment script ID may trigger one typed, read-only page-context resolution to obtain an internal deployment record ID. Links open only after the user selects them in a new tab. Visible link collection is capped at 50 by the shared workspace collector, and the general context list renders its first 20 entries.

## Preview, export, and destructive action

**Preview current response** is an explicit network action. After a durable local audit intent is recorded, it sends one credentialed `GET` to the sanitized current same-origin NetSuite hosting URL stored in the report; that URL is not necessarily byte-for-byte identical to the original address. A `GET` endpoint can execute server-side code or have other effects that the panel cannot observe. The request can be cancelled, is aborted when the owning scope is disposed, and is rejected if the page, role, panel, or sanitized target changes before dispatch.

The response preview is limited to 1,000,000 bytes when streamed. A larger declared `Content-Length` is rejected. When no response stream is available, the fallback reads the complete response with `response.text()` and then keeps the first 1,000,000 characters; that path does not provide a byte or peak-memory ceiling. The loaded body can be copied or downloaded as text, or exported as JSON with status and filtered response headers; authentication, cookie, CSRF, OAuth, NetSuite token, and similar sensitive headers are excluded. Export actions reuse the loaded preview and do not make another request. These filters do not prove that an arbitrary response body is safe to share.

**Clear Deploy Logs** appears only for a Suitelet URL with a validated script identifier. It is destructive and runs only after an explicit click, durable intent storage, durable delegation authorization, and revalidation of the current page, role, target, and exactly one native `iframe#server_commands`. The module delegates by navigating that NetSuite-owned frame to the same-origin clear-log command. Completion is not observed, and a delegated result must not be described as confirmed deletion.

## Lifecycle, status, and remaining checks

The entry has no independent `onDisable` hook. Workbench owns panel removal; the feature scope aborts an active preview and removes the clear-log listener, while late record-resolution results check scope and connection before rendering. Close/reopen, iframe replacement, role changes, cancellation, and stale asynchronous work still require authenticated lifecycle verification.

The [manifest](./module.manifest.ts) declares destructive risk, browser/UI support metadata, `needs-uat` for Next, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest catalog filter. These declarations and DOM fixtures are not Chrome, Firefox, or NetSuite UAT evidence.

The catalog and the core report/preview controls have EN/FR messages. Several deployment-resolution, audit, and clear-log status keys currently fall back to English, so runtime localization is incomplete.

Relevant tests:

- [hosting routes, response bounds, exports, lifecycle, audit, and destructive delegation](../../../tests/suitelet-context-actions.test.ts)
- [sanitized context and Command Palette registration](../../../tests/phase2-developer-productivity.test.ts)
- [high-risk audit ownership](../../../tests/high-risk-audit-producer-boundary.test.ts)
- [Workbench launcher lifecycle](../../../tests/workbench-ux.test.tsx)

Next verification should first cover context display, record links, navigation, lifecycle, and EN/FR rendering on already-opened pages approved for inspection. Preview needs its own approved plan because its `GET` can execute server-side code; cancellation and response handling belong to that plan. Clear Deploy Logs requires a separate approved destructive test plan with disposable logs and an explicit acceptance criterion for NetSuite's unobservable native delegation.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile; that maintenance assignment does not establish original authorship. No external inspiration is declared for this module.
