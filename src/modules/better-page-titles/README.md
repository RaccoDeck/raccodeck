# Better Page Titles

`better-page-titles` is an experimental, default-off Navigation feature declared as **read**. When enabled it changes the **host document's** `document.title`; it does not change the embedded Classic document title. Its sole setting, **Include record ID**, defaults to enabled. The manifest declares Classic, Redwood and Next support, Chromium and Firefox support, and no Safari support. Those are declarations, not account or browser qualification.

## What title it derives

The entry first reads the adapter's content document for a small ordered set of Classic selectors: help title, paired script name/type fields (text before the input variant), record ID/type, then record name/type. The first template with all values present wins: `Help: value` or `value (type)`. Each selector uses its first match, reading a nonempty input value or normalized text. It does not check visibility, exclude injected descendants, or cap text length.

Without a selector match, it takes a distinct content document's title, otherwise its remembered native host title. Its own previous output is not reused as the native host title. The regex keeps text before the first ` - NetSuite` match, even when more text follows it, and falls back to `NetSuite`. With the setting enabled, it prefixes a numeric URL identity only when that string is not already a substring of the derived text:

1. an all-digit `id` query value wins, including zero and leading zeros;
2. otherwise a `/next/<type>/<positive-number>` path segment is used.

The URL is parsed from `context.url` with the captured host location as base, without origin/protocol validation in this helper. This is route-derived display text, not proof that the document is that record or that the caller may access it. **Include record ID** only controls this URL fallback: matched template values and IDs already in native titles remain. The substring check can also suppress a different ID whose digits occur inside the title. The implementation does not add an environment suffix, despite the current EN/FR catalogue description saying that it does.

## Lifecycle, documents and ownership

On enable and each page-load lifecycle call, the feature resolves `uiAdapter.hostDocument` and `contentDocument` (falling back to the global document and then the host), applies a title immediately, and schedules retries at 300 ms, 1 s and 3 s. It observes the `<title>` element in the host and, when distinct, the content document for child-list, subtree and character-data changes. Each page owner captures its documents, roots, URLs, native title, observers and timers. A same-target lifecycle refresh transfers the native title baseline without a restore/rewrite flash.

The enable scope owns the activation and the current page; each page scope owns only its captured page resources. Scope retirement, including content-runtime invalidation without `onDisable`, disconnects observers and cancels timers. Late disposal of an older page or activation cannot stop its successor. Callbacks stop when their scope is retired, their route/root changes, or the adapter resolves a different content document. Disabling restores the latest observed native title only while the same target still displays this owner's last applied title; it preserves a newer native write awaiting observer delivery.

Observers attach only to title elements already present; replacing that element in the same document does not reinstall them until the next page lifecycle call. Body-field/value changes after the retries are not directly observed. Callbacks still apply immediately: this lifecycle fix does not add arbitration or a rate limit for a concurrently active native title writer. The three retries do not bound such native contention. Browser qualification must distinguish native contention from a retired runtime's orphaned observer.

## UI, privacy and accessibility

This module renders no panel, button, SVG, keyboard control, status message, or locale-specific UI. The title can expose visible record names, types and numeric identifiers to the browser tab, task switcher, history or screen sharing. It does not redact or otherwise protect those values. Its only DOM reads are the listed selectors and title elements, but that limited lookup is not a privacy boundary.

## Evidence and provenance

[page-identity-ui-adapters.test.ts](../../../tests/page-identity-ui-adapters.test.ts) covers a Next host title, numeric route identity, the setting, a route handoff, restoration and bounded timer count. [page-title-lifecycle.test.ts](../../../tests/page-title-lifecycle.test.ts) exercises real lifecycle scopes with the actual entry and UI adapter: scope-only retirement, page replacement, re-enabling, newer native titles, detached iframe/route guards and independent old/new module instances. [recurring-resource-policy.test.ts](../../../tests/recurring-resource-policy.test.ts) inventories recurring-resource cleanup. These authored happy-dom scenarios do not establish live NetSuite selector coverage, native title arbitration, browser history behavior or Safari support.

[module.contributors.ts](module.contributors.ts) declares the collective RaccoDeck maintainers profile from [core/contributors.ts](../../core/contributors.ts). It makes no individual authorship claim and this module has no inspiration declaration.

## Follow-up

Product validation should decide the intended title-owner contract, verify late native title changes and iframe replacement in supported shells, and reconcile the environment-suffix wording with the implementation before treating the catalogue description as accurate.
