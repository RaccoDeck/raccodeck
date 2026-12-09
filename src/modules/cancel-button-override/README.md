# Cancel Button Override

Experimental, disabled by default, session-risk. On an explicitly recognized
existing-record edit page, Cancel requests the **same record in view mode** by
removing e and whence. Like native Cancel, this may abandon unsaved edits; it
does not save, submit, reset or otherwise modify record fields.

## Conservative applicability

e=T alone is never sufficient. The URL must be HTTPS on the same allowed
NetSuite origin, use a narrow allowlist of native transaction/entity/item record
routes, and have exactly one positive numeric id and one exact e=T. CSV/import,
search, Suitelet, arbitrary app routes, native Next URLs, new records and
ambiguous parameters are rejected.

DOM evidence must agree: exactly one native main_form, a same-record-path form
action, a native title and exactly one hidden id matching the URL. Only the
form's own uniquely identified native primary/secondary Cancel button or anchor
is eligible. Disabled controls, injected peers, modified/middle clicks,
non-button controls and navigation with no identifiable native inline handler
or anchor default are left untouched. Other record routes remain unsupported
until explicit fixtures and UAT justify extending the allowlist.

## Native behavior and coexistence

A primary click temporarily removes only that control's original onclick
attribute, prevents the anchor/button default, and requests navigation in the
business document. The exact opaque attribute is restored in a one-shot task
after event dispatch (or immediately on scope cleanup), unless a peer has
supplied a replacement. A microtask is insufficient for trusted browser clicks:
it can run between listeners. The owning document's timer is canceled during
restoration or teardown and never accumulates as a long-lived scope disposer.
A peer's observable onclick property is preserved even without an attribute.
Functions hidden in another execution world cannot be detected by this check;
it is not proof of cross-world ownership and remains a browser/account UAT gap.
There is no handler parsing/evaluation, script injection, MAIN-world bridge,
history patch or propagation suppression. Other feature click listeners remain
active. Arbitrary delegated navigation handlers may still navigate independently;
that native profile is unqualified and must not be enabled without UAT.

The uiAdapter resolves Classic/Redwood content, including late/replaced Classic
iframes in Next. Event-time revalidation rejects stale SPA routes before any
action. Shared observer-bus and load/navigation subscriptions are fully removed
on disable/abort; cleanup never navigates. This module adds no UI and changes no
native label, language, form value or CSS.

## Evidence and limitations

Synthetic tests cover Classic/Redwood-shaped records, Next embedded replacement,
form/URL disagreements, unknown routes, both peer-listener mounting orders,
abort during dispatch, exact handler restoration and cleanup. Tests inject a
navigation spy; no account write/navigation or real browser qualification is
performed. All shell claims remain needs-uat, including Next embedded Classic.
Chrome/Firefox flags indicate intended builds, not certified behavior. Native
Next/JET and record routes outside the explicit allowlist are unsupported.

Before promotion, validate installed Chrome and Firefox builds on approved
account scenarios, including native inline-handler restoration under page CSP,
both Cancel controls, unsaved-edit confirmation behavior and coexistence with
other navigation enhancements.

## Ownership and credits

Existing contributor and inspiration metadata is retained without assigning
new personal authorship. Source inspiration remains separately identified in
module.inspirations.ts. This consolidation imports no third-party code; named
authors and active maintainers still require attribution review.
