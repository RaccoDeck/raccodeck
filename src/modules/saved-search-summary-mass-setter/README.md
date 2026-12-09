# `saved-search-summary-mass-setter`

## Purpose

Apply a Summary choice after an explicit click in a supported Saved Search Results
editor. Visible per-row SELECT controls retain their compatibility path. The
native shared editor supports **Group** and **None** from a committed public row
cohort; an already-active editor refuses without an implicit Cancel.

The native path uses a separate typed operation for each eligible row. Its shared
receiver owns activation, controller selection and inline OK, including full native
row redraws. The module creates a public-reference witness before waiting for the
audit intent. Only the actual returned receipt together with matching final
notification and exact current cohort references can advance to the next row.
The original batch fingerprint remains fixed; authorization/preferences/exclusions
are freshly checked for every row. The last witness survives audit finalization.

## Safety

Risk is `write`, default activation is off, and cleanup is required. This changes
the unsaved draft only: no Save, Run, Preview or page submission. Hidden, disabled,
foreign and extension-owned targets are excluded. A genuine already-correct
cohort reports unchanged without native work; zero eligible targets never report
success. Unknown transport/commit/receipt outcomes retain only the confirmed
prefix count and lock further native attempts for that page lifetime. Inspect the
draft rather than retrying automatically. OFF disposes the toolbar and owned
transaction resources and prevents further native work; it cannot undo a dispatched
change.

Native input values, hidden Summary/field codes and machine line arrays are not
read. Visible committed cell text, native row keys/order, eligibility and neighboring
cell/check state are verified by the shared public boundary. Keys alone do not
authorize a replacement cohort. `committed-visible` describes the verified public
state after the requested UI sequence, not native machine or server persistence.

The SELECT compatibility path retains its exact form/control/row/options/value,
route/role/lifecycle guards, input/change events and audit handling. Its fixture
is not a reproduction of the native shared editor.

Fixed Headers cooperates through a document-local owned-appearance lease. Native
Summary first reserves the document, installs admission history and captures its
original cohort. It then admits opt-in producers and acquires the prepared lease,
retaining it through the final audit. Paint sampling and popup-evidence refresh are deferred;
native drift checks, ownership cession, cancellation and OFF remain active. An
in-flight popup capture whose cleanup cannot be established makes preparation
unavailable before native work. No guard is paused and no baseline is refreshed
after an audit wait. The last witness is disposed before appearance work resumes.

An appearance refusal publishes bounded technical evidence on the owned toolbar:
`data-nsp-summary-appearance-{stage,participant,category,budget}`. These finite
tokens identify the first actual refusal branch; a later cleanup/deadline veto
does not replace that observation or cease to govern the result. Unknown details
remain `none` or the reader's unavailable fallback. No extra participant probe,
clock/bridge call, retry or deadline is added to collect evidence. The sink and
new attribute rendering cannot change the operation if they throw. These fields
identify only the observed refusal stage; they do not prove native dispatch or completion.

## UAT

`tests/saved-search-summary-public-batch.test.ts` exercises the actual module
lifecycle, typed runner, background authorization, packaged MAIN receiver and
content witness. Native widget callbacks and extension storage are synthetic.
Coverage includes five-row Group then None with full redraw and exact neighbor/check
restoration, no-op versus zero targets, exclusions, audit-wait invalidation, final
audit witness lifetime, policy freshness, OFF, partial/unknown results, lost receipt
and clone/ABA denial. Throwing masked-value getters guard against forbidden reads.
Existing SELECT regression coverage remains separate.

`tests/saved-search-summary-fixed-headers-coexistence.test.ts` additionally mounts
the real Fixed Headers producer, adapter, popup reader and Summary boundary. Its
native widgets and storage remain synthetic. It covers eighteen Group then None
operations with paint and first-column freezing, exact restoration, final-audit
coexistence, pointer/keyboard activation, capture readiness, cancellation and
ownership drift. Coordinator lifecycle tests remain separate from native UAT.

Actual RaccoDeck Group then None on permitted native draft rows, exact restoration,
visual/coexistence UAT and Classic/Redwood/Next/browser qualification remain open.
Synthetic tests and the separate manual native reference do not accept the module
or live Save behavior.

For native acceptance on an authorized disposable draft:

1. Start with eighteen committed eligible Results rows; record the complete public cohort, neighboring cells and checkbox state, then explicitly apply Group.
2. Verify all eighteen public Summary labels, unchanged neighbors and exact counts; apply None and verify exact initial restoration without Save/Run/Preview.
3. Verify unsupported active editors, excluded rows, lifecycle cleanup on OFF and coexistence with neighboring enabled modules. Record actual shell/browser/build.

## Inspirations

The functional idea is credited through `module.inspirations.ts`; contributors
are declared in sibling metadata.
