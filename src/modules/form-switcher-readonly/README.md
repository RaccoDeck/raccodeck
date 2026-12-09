# Form Switcher Read-only

`form-switcher-readonly` 0.2 lists the custom forms exposed by the current
visible native NetSuite selector. Active forms receive an explicit same-origin
preview link. Disabled or inactive forms remain visible but never receive an
activation control.

## Safety contract

- Accept only the exact authenticated HTTPS NetSuite application target.
- Reject login, Notice, permission, error, expired-session, external, and stale
  contexts.
- Accept only positive numeric form IDs and sanitize volatile or sensitive URL
  parameters before building a preview URL.
- Examine at most 100 candidate selectors and 2,000 options, retain at most 500
  unique forms, and limit labels to 300 characters.
- Exclude hidden and RaccoDeck-owned selectors while supporting a hidden
  NetSuite `customform` value only when it has a visible Redwood companion.
- Revalidate both the exact page target and the visible selector snapshot when
  an active-form preview link is clicked.
- Never change the native selector, activate an inactive form, submit a POST,
  click Save/Submit, fetch hidden data, or mutate a NetSuite record.

`Refresh visible forms` acknowledges the click immediately, prevents duplicate
refreshes, reports completion through an accessible live region, and is
cancelled with the owning feature lifecycle.

## Compatibility limits

A page without a visible supported native form selector produces an empty
result. This does not establish that no custom forms exist in the account.
