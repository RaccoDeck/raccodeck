# Standardization panel visual fixture

This is an unauthenticated synthetic **source-renderer** fixture, not an installed
extension, native Workbench controller, live account or write-operation UAT.

The real default entries for REST Log Exporter, Recursive BOM Tree, Dashboard
Portlet Refresher, File Cabinet Permalinks, Recent NetSuite Pages, Timesheet
Utilisation and Visible Table Exporter render into the real feature-stage ancestry inside an owned ShadowRoot.
The shell markup is representative and its search is inert. Current Workbench CSS
is extracted using a fail-closed TypeScript AST check, not manually copied CSS.
Real scopes, adapters, inspection sessions, Redwood/SVG and EN/FR dictionaries run.

The actual `renderTimeEntryExpanderPanel` is also exercised as `time-template`, with
the same real ShadowRoot, shared UI, scope and synthetic timebill adapter context.
Its draft hours, memo and billable controls receive synthetic DOM input/change
events. Native values (including checkbox state), native markup and native event
counts must remain unchanged. The preview must be readonly and reflect the draft;
changing EN to FR must preserve draft values. A copy control must exist and the old
native Apply control must not exist. **The copy button is never activated**: this
does not qualify clipboard permissions or native form entry. Empty mode means the
synthetic timebill has no native fields, not that a user already completed a draft.
Geometry checks require the billable checkbox to stay at most 24 px wide and near
the hours field's left edge. Narrow mode additionally scrolls the actual feature
stage to its bottom and captures `time-template-narrow-fr-bottom.png`. Copy must be
fully inside the useful stage area, visible and enabled; the readonly preview must
remain at least partly visible. Both the host page and inert native document must
retain their original scroll positions. No clipboard activation is needed.

`visible-tables` uses the real Visible Table Exporter entry, inspection session,
reader and renderer with two invented inert native tables: a three-row/two-column
order summary and a 24-row/12-column detail table. Both previews must have captions
and column-header `scope="col"`; the detail preview is bounded to ten rows. Only
the detail table is selected before changing EN to FR. Selection and the actual
checkbox/preview nodes must survive translation. Export controls must have names
and SVGs, but **no copy, download or Google Sheets control is activated**.

The wide preview must scroll horizontally within its own wrapper without widening
the feature-stage or adding a second vertical scroller. Narrow mode scrolls only
the feature-stage to the bottom and captures `visible-tables-narrow-fr-bottom.png`;
the final preview must be partly reachable and host/native scroll must not change.
The harness then returns the stage to its top for readable status captures. It
changes one fictional native table cell itself, intentionally advances the markup
baseline, and requires `stale-source` plus disabled exports and the old preview.
Only the explicit PowerToys Refresh action may recapture the new value. Retained
old per-table checkbox events must be inert; old copy controls are checked as
detached but never clicked. This narrowly scoped source mutation is not a renderer
write: native form values, input/change counts and native click sentinels remain
unchanged throughout. Empty and unsupported-origin cases cannot expose an
exportable preview. Each mount must leave zero observer subscriptions on closing.

Native page inputs are invented inert HTML Documents with explicit synthetic
HTTPS contexts. They are not authenticated browser pages. Local collection storage
uses the production executor with in-memory persistence. Browser i18n discovery,
preference persistence, browser storage and openWorkbench are explicitly mocked.
Recent-pages empty mode performs its extension Clear action. Dashboard enable
creates paused controls; Start/Refresh are never clicked. Native click sentinels
must remain untouched. No clipboard or download action is tested.

All fetch calls reject and CSP denies connections, images, fonts and child frames.
Only the local fixture HTML/JavaScript is served. Requests are never forwarded.

The runner records desktop EN, narrow FR and empty-state captures per module,
visible control names, text presence, shell viewport bounds, native DOM invariance,
and scope/observer cleanup. Behavioral unit tests cover the detailed contracts;
these modest visual checks do not certify field parsing or business completeness.
Review screenshots before claiming acceptable visual quality. Firefox's actual
minimum width is recorded rather than equated with the requested narrow width.

Two additional scenarios invoke the real REST/BOM report builders and inline modal
renderers, with the same inert native source and explicit adapter context. Workbench
is closed first; the visible synthetic document has a 2,600 px minimum body height
and is scrolled down 700 px before opening. Desktop EN and narrow FR captures and
bounds checks cover both the managed portal host and its actual section, guarding
against positioning relative to the long page instead of the viewport. The actual
extension Close button is exercised. Modal claims and observers must disappear
before the parent scope is disposed; final cleanup also restores the fixture's
body height and scroll position. This does not test a live native launcher, copies,
downloads, record actions or an authenticated page.

Run separately per engine from the project root:

`node tools/browser-standardization-panels.mjs chrome --report-root .local/qualification/standardization-panels`

`node tools/browser-standardization-panels.mjs firefox --report-root .local/qualification/standardization-panels`

Use `--scenario time-template` or `--scenario visible-tables` with either engine for
only that panel. Its report is isolated in `<browser>-components-<scenario>`, so it
cannot overwrite the default full report. Without this option all eight panels
and both existing inline modals run; the earlier scenarios are unchanged.

`node tools/browser-standardization-panels.mjs chrome --scenario visible-tables --report-root .local/qualification/standardization-panels`

Source, fixture, bundled fixture and Workbench stylesheet hashes are recorded;
source/fixture changes during a run fail qualification. Existing output builds
remain unchanged. Reports do not themselves establish release compatibility.
