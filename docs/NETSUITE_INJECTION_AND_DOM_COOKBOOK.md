# NetSuite DOM Integration and Engineering Cookbook

This document collects implementation patterns for RaccoDeck modules.
It is intentionally conservative: NetSuite DOM structures and internal routes
are not public compatibility contracts, so every selector and route must be
backed by a fixture or current read-only UAT evidence.

The authoritative lifecycle and security rules remain in
[`MODULE_GUIDELINES.md`](MODULE_GUIDELINES.md) and
[`SECURITY.md`](../SECURITY.md).

---

## 1. DOM integration principles

NetSuite currently mixes server-rendered Classic pages, Redwood components,
and pages that embed a Classic document in a same-origin iframe. A module must
identify the document that owns its target before reading or injecting UI.

- Resolve `NetSuiteUiAdapter` and use it for the target document, fields,
  sublists, UI mode, and route lifecycle. Continue to use shared helpers for
  role, environment, and page-type detection.
- Treat selectors as evidence-backed observations, not universal contracts.
- Keep page-specific selectors inside the owning module.
- Scope injected CSS below a RaccoDeck-owned `nsp-` host or use the shared
  Shadow DOM helpers.
- Keep every listener, observer, timer, style, and host removable through the
  feature lifecycle.
- Do not inject into child frames unless the manifest explicitly declares
  `frameSupport: "all"` and fixtures prove that the feature belongs there.

### Common Classic anchors

These anchors are observations from Classic or refreshed pages. They are not
guaranteed to exist on Redwood or Next pages.

| Observed anchor | Typical meaning | Integration guidance |
| --- | --- | --- |
| `.uir-page-title`, `#div__title` | Page title area | Add one small owned inline host; do not move native controls. |
| `.uir-page-title-firstline` | Breadcrumb/title first line | Read visible text only and preserve native ordering. |
| `#<sublist>_splits` | Sublist wrapper | Insert one idempotent owned toolbar adjacent to the wrapper. |
| `table.uir-machine-table` | Editable machine/sublist table | Use only on a confirmed target page; never style it with global bare selectors. |
| `table.uir-list-table` | Read-only list table | Parse visible rows only and document pagination limits. |
| `#<field>_fs` | Field wrapper | Prefer shared field discovery instead of constructing IDs in feature code. |

### Redwood and NetSuite Next

Do not guess Next selectors from Redwood. Use `resolveNetSuiteUiAdapter()` and
operate on its `contentDocument`. A top-level Next shell may expose the relevant
Classic document through a same-origin `classicIframe`; the Next adapter owns
that discovery and fails safely when the iframe is absent, cross-origin, or not
ready. Feature code must not reproduce that discovery logic.

Declare the feature's required capabilities and support level in its manifest.
Add fixtures or recorded read-only UAT evidence for every mode marked
`supported`; use `needs-uat` or `limited` until that evidence exists.

---

## 2. Page-context operations

Browser content scripts run in an isolated JavaScript world. RaccoDeck does not
use persistent DOM-event bridges, generic `postMessage` runners, inline script
elements, or web-accessible execution helpers to bypass that boundary.

When page-context access is necessary:

1. Use an existing typed one-shot operation from the reviewed core runner.
2. Validate the NetSuite HTTPS host, operation schema, correlation ID, target,
   timeout, and response envelope.
3. Require an explicit user action for write, destructive, debug, or session
   behavior.
4. Classify form mutation as `write` even when the record is not submitted.
5. Clean up every transient operation and treat an unobservable outcome as
   unknown rather than retrying automatically.

Do not remove timeout, login, permission, or security overlays. Session recovery
must preserve NetSuite authentication controls and use the reviewed session
modules only. Use the shared environment and role detectors instead of
reimplementing hostname or page-text heuristics in feature modules.

---

## 3. Routes and same-origin reads

Internal NetSuite routes can change, and some `GET` requests can trigger
server-side work. A feature must not construct or open an unknown Suitelet,
RESTlet, or action URL.

For a read-only same-origin fetch:

- derive the URL from a visible native link or a reviewed route builder;
- require the same NetSuite origin and an allowlisted path;
- send `credentials: "same-origin"`;
- verify response status, MIME type, and a bounded response size;
- use an `AbortController` and a bounded timeout;
- render response values with `textContent`, never by interpolating untrusted
  HTML into `innerHTML`;
- document permission failures, pagination, and truncation behavior.

Route families observed in current fixtures include saved-search edit/results
pages, script records and deployments, integration logs, transaction pages,
and File Cabinet pages. Their exact paths belong in the owning route detector
and tests rather than in a universal endpoint catalog.

---

## 4. UI ownership and styling

### Overlay ownership

Use `claimOverlay()` from `core/ui-kit/overlay-layer-manager` for drawers,
popovers, and modals. The returned lease owns the mount point, stacking layer,
Escape handling, focus arbitration, and cleanup. Release the lease on close and
on feature disable.

Never hard-code a numeric `z-index`. Use `OVERLAY_LAYER` or another shared
semantic UI-kit token. Standard RaccoDeck UI must remain below the NetSuite menu
ceiling.

### Scoped styles

Global bare selectors such as `table`, `td`, `th`, `button`, or `label` are not
allowed in injected styles. Scope every rule below an owned host:

```css
.nsp-example-host .nsp-example-table {
  border-collapse: collapse;
  width: 100%;
}

.nsp-example-host .nsp-example-table > thead > tr > th {
  position: sticky;
  top: 0;
}
```

Prefer shared Shadow DOM panels for complex interfaces. Avoid `!important`
unless a documented NetSuite inline style cannot otherwise be overridden, and
restore the exact original style when the feature is disabled.

## 5. Accessibility and localization checklist

- Use semantic buttons rather than clickable generic elements.
- Give tables a caption when surrounding text does not identify them and set
  `scope="col"` on column headers.
- Give changing status text `role="status"`, `aria-live="polite"`, and
  `aria-atomic="true"`.
- Preserve and restore focus when an overlay closes.
- Respect reduced-motion preferences for repeated or decorative animation.
- Route user-visible strings through `t(key, fallback)` and keep English and
  French locale files in parity.

## 6. Required evidence for a new DOM module

1. The manifest defaults to disabled and declares the correct risk level.
2. Required module files and an English `README.md` are present.
3. Focused tests prove target detection, idempotency, explicit-action behavior,
   cleanup, and rejection of unrelated pages.
4. Classic and Redwood fixtures cover shared DOM parsing when applicable.
5. `compile`, full tests, conflict scan, Chrome build, and Firefox build pass.
6. Read-only visual UAT confirms placement, theme compatibility, cleanup, and
   coexistence with other enabled modules.
