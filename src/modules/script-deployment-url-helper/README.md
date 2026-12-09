# Script Deployment URL Helper

Script Deployment URL Helper inspects visible Suitelet and RESTlet URLs and, when it can identify both a script ID and deployment ID, constructs same-origin hosting URL candidates. It presents a report and copy actions in the RaccoDeck Workbench. Rendering the panel never requests, validates, or executes a deployment URL.

## Activation and use

This is a manual, default-off launcher. It requires the **Command Palette** feature. Enable both features, open a supported page, then run **Open Script Deployment URL Helper**. The panel takes one snapshot of the current content document; reopen or rerender it to inspect later changes.

Only HTTPS NetSuite pages on these paths are accepted:

- `/app/common/scripting/script.nl`
- `/app/common/scripting/scriptrecord.nl`
- `/app/common/scripting/scriptdeployment.nl`

Unsupported URLs show **Script/deployment page: Not detected** with no export actions. On a supported page, a missing or invalid script ID or deployment ID produces a warning and no generated candidates. Already visible valid URLs may still be reported. IDs must be numeric or use the `customscript...` / `customdeploy...` forms accepted by the implementation. Script ID resolution checks visible fields, then the query string, then internal page evidence; deployment ID resolution checks the query string before visible fields.

In a Next shell, the shared [feature content target](../../core/netsuite/feature-content-target.ts) may read embedded Classic content while keeping the panel in the Workbench document. Existing coverage for this is synthetic.

## Candidate and safety boundaries

Discovery examines at most the first 1,000 matching anchors, inputs, textareas, code blocks, preformatted blocks, and spans, then retains at most 100 unique accepted URLs. These limits bound candidate processing and report output, not total query CPU or memory use, because the matching DOM node list is assembled before it is sliced. It rejects cross-origin candidates and paths other than the exact Suitelet or RESTlet hosting endpoints. Accepted URLs and labels pass through shared sanitizers, and rejected/truncated counts are reported.

Visibility filtering covers `hidden`, `aria-hidden="true"`, inline `display:none` / `visibility:hidden`, and hidden inputs. It does not compute every CSS visibility rule. Candidate discovery is therefore a bounded convenience scan, not proof that every URL is currently visible or that all deployment URLs were found.

Existing visible URL candidates remain clickable links and open only after the user clicks them; they use a new tab with `noreferrer`. Generated candidates render as code and are copy-only. Copying or seeing a URL does not establish that it is valid, authorized, idempotent, or harmless. A `GET` endpoint can have effects, so no safety conclusion should be inferred from the HTTP method or URL shape.

The module makes no automatic request and has no timer, native-page mutation, or persistent observer. The Workbench owns panel removal and its copy listeners; the entry point has no separate `onDisable` hook.

## Status, validation, and next checks

The [manifest](./module.manifest.ts) declares export risk, default-off behavior, `needs-uat` for Classic, Redwood, and Next, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle as `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest's catalog filter. Browser support flags and unit fixtures are not Chrome, Firefox, or live NetSuite qualification.

The feature name and description have English and French catalog keys. Panel copy, warnings, metadata, and generated report headings are hard-coded in English, so runtime i18n coverage remains incomplete. Direct close/reopen, stale-document, and navigation lifecycle verification is also still needed.

Relevant tests:

- [route checks, candidate filtering, bounds, no automatic execution, and states](../../../tests/script-deployment-url-helper.test.ts)
- [embedded Classic content in a synthetic Next shell](../../../tests/next-readonly-export-panel-targets.test.ts)
- [Workbench feature registration](../../../tests/workbench-ux.test.tsx)
- [Command Palette routing contract](../command-palette/module.entry.ts)

Next verification should cover the three supported authenticated routes in Classic, Redwood, and Next; compare visible and generated candidates; inspect missing-ID and rejection warnings; prove close/reopen and navigation behavior; and verify runtime localization. Live checks must avoid clicking deployment links unless a separate action-specific plan authorizes it.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. This project role does not establish original authorship or inspiration; neither is established by the current repository evidence.
