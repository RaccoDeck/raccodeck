# Session Browser Studio

Session Browser Studio is an experimental, default-off session-risk launcher. It is locked until its stored toggle is enabled. Explicit controls can refresh dashboard tabs, recover login redirects, apply or remove local meeting-mode presentation, and export/import feature settings. It is not read-only.

## Cross-tab actions and safeguards

The panel derives a NetSuite host from the host window, uses the content document for local UI work, and lists up to eight recent `sessionAutomation`, `settingsExport`, and `settingsImport` audit records. **Refresh dashboard tabs** and **Recover login redirects** send a versioned message with correlation ID, document nonce, hostname, page URL and inferred role. The effective receiver is [background-actions](./background-actions.ts), not just the panel: it validates the schema/source, extension sender, tab/frame/document identity, standard-port NetSuite host, source URL/role/nonce challenge, Studio enablement, and a durable audit intent before effects.

Refresh queries same-host dashboard URL candidates, revalidates the exact `/app/center/card.nl` path and captured URL, processes them sequentially, and sends a typed top-frame target request with a five-second target timeout. [The target refresh path](../../core/messaging/dashboard-refresh.ts) and [portlet helper](../../core/netsuite/dashboard-portlet-refresh.ts) find all matching native `[data-action=refresh]` controls without a cap, filter only `hidden` and inline style (not ancestors, computed visibility, or disabled state), and click each. A count is native clicks, not a server-data refresh. Recovery delegates to [Session Redirect Recovery](../session-redirect-recovery/README.md), whose navigation result is `delegated-unobservable`. The receiver can return `ok: true` while the summary has failed tabs and the audit has an error/partial outcome; neither means every target completed.

The panel validates a strict response envelope and has a 15-second message timeout. Timeout releases the UI timer but does not cancel background work. It checks panel scope, host URL, hostname and role before sending; the receiver revalidates sender/document/source around intent and authorization. These guards do not prove a target container is current or that an inferred role represents effective authorization. Actions are not locally serialized. A later target can still yield a partial effect, and an audit finalization failure leaves the intent pending rather than undoing it. The initial list of eight audits is cross-account/role history and its independent reads can fall back to empty data.

## Local UI and settings transfer

All panel click actions reject synthetic events before storage access, audit or
runtime dispatch. Trusted user clicks remain subject to the existing source,
role and lifecycle checks. An intentionally exported settings JSON is visible
to scripts in the host page; the panel is not an extension-origin private surface.

**Apply meeting mode** calls [Focus Mode helpers](../focus-mode/module.entry.ts) to hide sensitive targets, noise and chrome in the selected page document. **Restore local UI** forces those global/bridge flags to false; it does not restore prior values and Studio has no `onDisable` ownership cleanup. Each action records intent and checks its visible source scope before the local change. It is local presentation, not authentication or a session change.

Settings export reads only feature toggles/settings, produces canonical schema v1 JSON, and rejects text over 1,000,000 bytes. It excludes history/audits/recent pages but can reveal enabled modules and labels. The SHA-256-derived displayed hash is an integrity identifier, not authenticity. Copy uses optional Clipboard API access; an absent API can still lead to the “copied” message. File import uses `file.text()` without a stale lifecycle/generation guard.

Import accepts current or legacy product IDs, validates primitives/known IDs, migrates state, applies a *replacement* plan through [feature activation](../../core/feature-activation-service.ts), requests consent for high-risk features, checks optional permissions, and commits feature settings/toggles through [feature storage background handling](../../core/storage/feature-storage-background.ts). It is not a merge, takes no automatic backup, and the panel `beforeCommit` scope check plus confirmation are not atomic with the storage replacement. Failed permission/storage/audit completion and declined consent have their respective status paths; the initial audit context is frozen before commit. See [settings transfer](../../core/storage/settings-transfer.ts).

Runtime UI copy is English, although catalog keys are EN/FR. Controls have text labels and a live status; assess focus after asynchronous actions, clipboard/file errors, JSON disclosure, screen readers, contrast, zoom, forced colors, permission prompts and host/content routing. Manifest support (Classic/Redwood, Next `needs-uat`, Chromium/Firefox; Safari false) is not qualification.

Tests read, not executed:

- [receiver, audit, partial batch, timeout, settings, and lifecycle fixtures](../../../tests/session-browser-studio.test.ts)
- [redirect campaign fixtures](../../../tests/session-redirect-recovery-campaign.test.ts)

These fixtures mock browser/storage services and target responses. They do not prove native refresh completion, restored authentication or real-account settings behavior.

## Maintenance and provenance

Project maintainer: **project owner**. Generic RaccoDeck contributors and no declared inspiration file do not establish module authorship, ownership, or external provenance.
