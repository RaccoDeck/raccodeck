# Saved Search Native Actions

Separate opt-in Command Center capability for delegating to recognized native
Saved Search controls: Preview/Run, Save & Preview, and New Search. It also owns
the explicit loading of an already-discovered, same-origin results page in an
iframe. Loading that page may execute a search; it is not a local preview of
previously captured rows.

## Activation and ownership

This module is manual, write-risk, experimental and **disabled by default**.
Command Center is its only feature dependency. The standard activation broker
requires the off-to-on acknowledgement; opening the panel does not click native
controls or load the results iframe automatically.

Saved Search Exporter retains definition reading, generated scripts, captured-row
previews, copy/download and local templates. Its existing explicit preferences
and the historical Saved Search Templates absorption remain unchanged. Neither
an enabled exporter nor an enabled Saved Search Draft Editor grants consent to
this new capability. Draft Editor still does not Save or Submit a search.

## Delegation guards and limits

The native workflow retains the existing unique visible-control checks and
Save & Preview form/control continuity checks. Execution additionally depends on
an active scope-owned runtime grant, current explicit activation and applicable
exclusions. Page, document/frame or lifecycle invalidation must retire the grant;
rendering a panel or adding a DOM marker is not authorization.

Actions are serialized for their target document. Save & Preview retains the
durable audit intent and delegation authorization before attempting a native
click. Once dispatch is attempted, its uncertain result stays latched: closing
the panel, a thrown handler or failed audit finalization cannot establish that
the native operation did not run and must not trigger an automatic retry.

Delegation is **not confirmation of a completed search or save**. The extension
cannot infer native completion from a dispatched click or iframe load. Historical
audit records remain under their original feature identity; this split does not
rewrite old evidence.

Full native draft verification remains unfinished. The current control/form
continuity checks are **not a complete snapshot of the saved-search draft**:
they do not establish continuity of all native machine arrays and active rows.
A complete bounded MAIN-world snapshot and atomic draft-to-dispatch contract
remain a separate requirement. Do not describe this extraction as fully secured
save qualification or reuse Draft Editor's narrower snapshot as that proof.

## Compatibility, testing and credits

Classic, Redwood and Next remain `needs-uat`. Browser metadata expresses intended
Chrome/Firefox availability, not validated NetSuite behavior. Synthetic fixtures
and installed-extension checks do not establish account permissions, native JET
support or successful native writes. Live execution needs a separate,
owner-approved task-specific UAT plan.

This capability was separated from Saved Search Exporter. Its relevant inherited
clean-room inspirations remain the central `netsuite-utils` and
`suiteadvanced-for-netsuite` source profiles in `module.inspirations.ts`; the
exporter's full original credit list is retained there. Inspiration does not
assert RaccoDeck implementation authorship or accepted third-party maintenance.
The shared maintainer profile does not fill in unreviewed historical authorship.
