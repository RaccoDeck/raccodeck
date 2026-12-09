# Customization Quick Finder

Experimental, default-off Workbench search for customization metadata. The
nine candidate categories are scripts, workflows, custom records, custom
fields, saved searches, advanced PDF templates, files, deployments and lists.

## Data and limitations

- Queries use the shared validated read-only SuiteQL bridge. Opening the panel
  does not execute a query; Search is an explicit action.
- Each category has a 50-row bound. A category at that bound is reported as
  partial, not as an exhaustive search. Errors, unknown row shapes, and a
  successful empty result are distinct structured outcomes.
- Candidate tables, column names, native record URLs and role access have not
  been qualified in a live account. Failed categories remain visible as
  partial/error; this is not proof that these metadata tables are available.
- Closing the panel cancels the local wait and prevents subsequent categories.
  An already-dispatched one-shot page query retains the shared bridge timeout;
  the module does not claim it can cancel server-side SuiteQL execution.
- Repeated searches discard earlier results. No payload or metadata is persisted.

## Interface and coexistence

The Workbench owns placement and its panel lifecycle. The panel uses NSP Redwood
buttons, rectangular badges, fields, status regions, semantic table headers and
the shared SVG catalogue. Locale updates change labels in place without replacing
the focused search input or changing NetSuite values. Clipboard success is shown
only after the document-owned clipboard call resolves; failures are explicit.
CSV export uses the shared formula-safe cell formatter. Export headers remain
stable English data-exchange names; record names and IDs remain unchanged.

## Validation

Synthetic nonempty SuiteQL rows and local lifecycle tests cover partial failures,
limits, read-only validation, cancellation, stale results, EN/FR focus retention,
clipboard failure and cleanup. They do not qualify metadata tables, permissions,
Classic/Redwood/Next page URLs, browser installation or live NetSuite behavior.

## Ownership and credits

Current project maintainer: project owner. Historical implementation authors remain
to be reviewed; the collective compatibility author field is not an individual
authorship claim. Inspiration remains referenced by ID in module.inspirations.ts
and must remain distinct from RaccoDeck implementation authorship.
