# Session Timeout Notice

Session Timeout Notice is an experimental, default-off, content session-risk notice. It adds one extension-owned shadow-DOM status message when a matching native timeout element appears. It does not remove, blur, unmask, modify or operate the native dialog, click login/logout controls, navigate, store data, call a NetSuite API, or change a server session. The older localized catalog description claiming presentation-blur/mask removal does not describe the current implementation.

## Detection and presentation

[The entry](./module.entry.ts) searches its host document for `#timeoutpopup`, `#timeoutblocker`, `.n-session-popup`, or `.n-session-popup__inactive-html-body`. A connected match counts only when it and its ancestors are not `hidden`, `aria-hidden`, `display:none` or computed `visibility:hidden/collapse`. It does not check viewport visibility, dialog semantics, opacity, or whether the element represents a currently expiring authenticated session. A detected selector is therefore a DOM signal, not proof of expiry or login state.

The module creates its hidden `#nsp-session-timeout-notice` surface during activation, then reveals it when one or more targets match. It uses [the shadow-surface helper](../../core/ui-kit/shadow-surface.ts), placed in the critical top-end lane by [the overlay manager](../../core/ui-kit/overlay-layer-manager.ts). Its only runtime message is “NetSuite session timeout is visible. Sign in again through NetSuite when required.” The isolated `p` has `role=status` and `aria-live=polite`; it contains no reload or login control. The runtime message is hard-coded English, with a fixed 440px maximum and no localized runtime copy.

Activation selects `context.uiAdapter?.hostDocument ?? document`, which intentionally puts the notice in the Next host rather than an embedded Classic content document. On enable and page load it replaces its prior owner and renders immediately, then subscribes through the shared observer bus to child-list changes and only `hidden`, `style`, `class`, `aria-hidden` attributes. Native notice/ancestor visibility changes are reconciled; unchanged owned surface state is not rewritten. Stylesheet/media-query changes without a relevant DOM mutation, expiry timers and route changes without a lifecycle callback remain unobserved. There is no polling timer or expiration clock.

## Cleanup, limits, and coexistence

The module keeps one active subscription and exact shadow surface per content-script module instance. Remount, disable and the owning lifecycle scope's disposal unsubscribe and destroy only that owner. Old scope disposal preserves a newer surface and unrelated bus subscribers. No surface is removed by a guessed ID in another document. Synthetic regressions cover native/ancestor attributes, actual observer settling and owned cleanup; multi-window and authenticated-session behavior remain unqualified. No native timeout state needs restoring because the feature never changes it.

Session Health Diagnostics imports the same target detector and can report a timeout warning from its resolved content document. The two modules can therefore disagree on iframe-hosted pages: this notice monitors the host document, while diagnostics can inspect embedded content. Neither signal confirms a server-side timeout. The overlay is in a critical lane, so test its stacking and focus behavior with other notices, modals and shadow surfaces.

The catalog has EN/FR name and description keys, but the runtime notice is English only. Assess live announcement timing, duplicate announcements on DOM churn, focus order, screen-reader interpretation, contrast, forced colors, zoom, narrow screens, long French text, reduced motion, Classic/Redwood/Next placement and iframe ownership. The manifest marks Classic supported and Redwood/Next `needs-uat`, with Chromium/Firefox true and Safari false; no live UAT was performed for this documentation change.

Relevant tests were read, not executed for this documentation change:

- [selector variants, host placement, cleanup, and child-list observation](../../../tests/session-safety-modules.test.ts)
- [observer cleanup policy](../../../tests/recurring-resource-policy.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. The module declares generic RaccoDeck maintainers as contributors and no inspiration file. Those declarations do not establish module authorship, ownership, or external provenance.
