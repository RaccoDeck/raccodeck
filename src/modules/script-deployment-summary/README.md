# Script Deployment Summary

Script Deployment Summary takes a bounded snapshot of visible script or deployment metadata and related tables. It renders counts and a read-only Markdown preview in the RaccoDeck Workbench, with user-initiated copy actions for Markdown, JSON, and CSV. It does not load another page, call a NetSuite API, run a script, or change the source page.

## Activation and use

This is a manual, default-off launcher. It requires the **Command Palette** feature. Enable both features, open a supported page, then run **Open Script Deployment Summary** from the palette. The command opens the Workbench panel and reads the current content document once. Reopen or rerender the panel to capture later page changes; this module has no refresh observer of its own.

The supported NetSuite paths are:

- `/app/common/scripting/script.nl` (`script`)
- `/app/common/scripting/scriptrecord.nl` (`deployment`)
- `/app/common/scripting/scriptdeployment.nl` (`deployment`)

Other paths and non-NetSuite hosts produce **Script/deployment page: Not detected** and no copy actions. The current page-kind detector checks the NetSuite host and path but does not independently require HTTPS. Runtime loading is still constrained by the manifest's NetSuite match patterns.

In a Next shell, the shared [feature content target](../../core/netsuite/feature-content-target.ts) may select embedded Classic content while the panel remains in its owning Workbench document. This path has synthetic coverage only.

## Capture and safety boundaries

The report keeps at most 200 relevant non-hidden fields, 50 relevant tables, and 5,000 loaded rows in total. These limits bound retained report data, not total CPU or memory use, because the shared DOM collectors enumerate candidates before this module slices the results. Field labels/IDs and table captions/headers must match script, deployment, status, log, execution, audience, parameter, schedule, queue, role, employee, subsidiary, event, or related terms. Sensitive field/header names such as password, secret, token, credential, private key, and certificate are excluded. Visible text and the source URL pass through the shared sanitizers. `truncated` and total/captured counts disclose when a limit was reached.

These are heuristic DOM filters, not a complete data-loss-prevention boundary. Only content already represented in the current document is considered; unloaded rows, collapsed remote data, alternate custom markup, and columns outside the keyword rules are absent. Review copied output before sharing it.

The entry point has no independent timer, network request, native-page mutation, or long-lived observer. Panel DOM and copy listeners are owned by the Workbench and disappear when that panel is replaced or closed. The module does not implement a separate `onDisable` cleanup hook.

## Status, validation, and next checks

The [manifest](./module.manifest.ts) declares export risk, default-off behavior, browser support flags, `needs-uat` for Classic, Redwood, and Next, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle as `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) defines that lifecycle independently from the manifest's catalog filter. Browser flags, documentation, and DOM tests do not qualify Chrome, Firefox, or authenticated NetSuite behavior.

The catalog name and description have English and French keys, while the panel's metrics, warnings, buttons, and export headings are currently hard-coded in English. Lifecycle and runtime localization coverage remain open.

Relevant tests:

- [bounded capture, sanitization, unsupported state, and serializers](../../../tests/script-deployment-summary.test.ts)
- [shared exporter inventory coverage](../../../tests/p3-admin-exporters.test.ts)
- [embedded Classic content in a synthetic Next shell](../../../tests/next-readonly-export-panel-targets.test.ts)
- [Workbench feature registration](../../../tests/workbench-ux.test.tsx)

Next verification should use read-only authenticated pages for all three supported routes and UI modes; compare visible counts and copied formats; exercise close/reopen and page navigation; and verify translated runtime strings before changing the UAT declarations.

## Maintenance and provenance

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. This project role does not establish original authorship or inspiration; neither is established by the current repository evidence.
