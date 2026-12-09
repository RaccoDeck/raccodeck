# Integration Log Reporting browser source fixture

Run only through the designated browser driver, from the project root:

```powershell
node tools/browser-integration-reporting.mjs chrome --report-root .local/qualification/integration-reporting-ux-followup/components
node tools/browser-integration-reporting.mjs firefox --report-root .local/qualification/integration-reporting-ux-followup/components
```

These commands bundle the current source into an isolated ignored directory and
launch disposable unauthenticated Chromium/Firefox profiles. They do not build,
install or publish an extension, access CDP 9224, reuse a personal profile, connect
to an account, or overwrite `.output`. Run them sequentially after sources freeze.

Outputs are under
the chosen `--report-root` with a `<browser>-components/` child. The historical
default remains `.local/qualification/integration-log-reporting-fix/`; use a fresh
explicit root to preserve earlier evidence.
`checks.json` records application, fixture and fixture-bundle fingerprints,
browser/version, actual screenshot viewports, scenario results and limitations.
Sort-arrow geometry is recorded for single-line and wrapped headers: equal row
centers, right-cell insets and space between label and SVG, before and after
ascending/descending sorting and in desktop/narrow EN/FR layouts.
A driver click directly on a short-header SVG verifies that the arrow still
activates the owning sort button beside wrapped headers.
It also fingerprints the Workbench source that supplied the exact host stylesheet
and records the measured first-table offset for the compact desktop layout.
The harness also verifies unchanged fingerprints of the four existing `.output`
Chrome/Firefox production/internal-staging build directories, excluding unrelated
temporary browser profiles and historical artifacts.
Screenshots use the original caret style to avoid modifying inspected inputs.
The driver must visually review the resulting desktop/narrow screenshots;
automated layout assertions alone do not constitute a visual review.

## Boundaries

The actual Integration Log Reporting renderer and reader, machine decoder,
header mapping, HTML/payload URL validation, bounded transport, lifecycle,
observer bus, adapter, Redwood controls and EN/FR dictionaries run.

Explicit substitutes are:

- `wxt/browser`: browser language discovery returns English, native message
  lookup returns an empty fallback.
- `ui-language-preference`: read returns auto, writes resolve in memory and
  storage subscriptions return a no-op disposer. Real storage is not exercised.
- `ui-kit/workbench`: entry opening is a no-op; the fixture mounts the real panel
  in an open ShadowRoot and supplies the actual helper contract. Its host CSS is
  the exact current `getStyleText()` return template, extracted with the TypeScript
  parser by a fixture-only Vite virtual module. Extraction fails unless there is
  one parameter-free function containing just a template return, with the shared
  `redwoodPrimitiveCss` identifier as its only interpolation. No production
  Workbench code is modified or executed by the extraction.
- `fetch`: all calls are intercepted. Only same-origin GETs with the expected
  integration list/record/machine paths and synthetic IDs resolve. Unexpected
  targets/options are counted and rejected; there is no forwarding fallback.

A real inert Document has `location=null`. The fixture provides its synthetic
HTTPS host URL through `FeatureContext` and the real page-context/adapter APIs.
The existing domain-relaxed-document URL fallback remains unchanged. No real
Document location property, host allowlist or production validation is replaced.
The rendered panel itself belongs to the local HTTP document. Replacing the
supplied adapter's content Document tests target identity, not actual account SPA
navigation or iframe access.

The ShadowRoot contains `.workbench` and `.feature-stage` ancestors, retaining
the real Workbench inherited variables, generic button/input styles and table
selectors. The renderer receives `.feature-stage` itself, matching production's
scroll ownership; no intermediate mount div substitutes another viewport.
Fixture-only selectors remove the fixed overlay dimensions, shell
border, elevation and decorative band to avoid adding another application shell
around the fixture page. They do not override component controls. A sibling
legacy button is measured before module mounting and checked after every scenario
to prove that the module does not change its border, background, text or geometry.
The previous bare-ShadowRoot fixture omitted this cascade and could not expose
Workbench's element selectors winning over the primitives' zero-specificity
`:where()` selectors.

The final viewport scenario calls `shellLayout(expanded)` to remove those geometry
overrides and wrap the existing panel with representative compact Workbench
header/grid/footer markup. The current production stylesheet and shared modal
layer run unchanged. A synthetic 96px navigation band sits above that layer.
Search/browse in this shell are inert fixture controls; close uses fixture cleanup,
not the Workbench launch service. This qualifies CSS geometry, not live shell
recognition, actual SuiteQL content or production Workbench interactions.
The real `installWorkbenchBackToTop` helper is installed after shell attachment
with its own scope, the actual stage, and the focusable feature heading. Its
translated label follows the real locale service. `FeaturePanelHelpers` is unchanged.

The local server serves only its fixture and generated bundle. Its CSP forbids
network connections, frames, forms and remote media. No clipboard/download or
payload action is exercised. All names, IDs and rows are invented regression data.
Select changes use synthetic DOM change events; refresh buttons, search
typing, sorting and accordion Space/Enter use browser-driver controls. Keyboard
filter clearing in Firefox uses select-all/Backspace: WebDriver's direct clear
can empty the input without notifying the production input listener.
Keyboard
checks target extension-owned controls, not trusted native NetSuite handlers.

## Data and scenarios

Integration `42` is Synthetic Order Bridge; `43` is Synthetic Empty Bridge.
List discovery reads only `/app/common/integration/integrapplist.nl`, the native
route confirmed by the owner on 2026-09-10. The previous fixture used an incorrect
`integrationlist.nl` assumption shared with the implementation; its passing
result did not validate that route against NetSuite.
SOAP has two rows and MCP has two `tools/call` rows in the native HTML bootstrap.
The fixture independently enforces base record, exact activation query and then
range requests. Native `td` headers and full-width no-data markers are used.
The `native-range` mode exposes MCP page indexes 0 and 1 with page 0 selected in
the bootstrap. Page 1 uses a bare JavaScript prelude with coherent `window`
receivers and a literal `<machine name="mcpwslog">` row envelope. Every value is
synthetic; the response models the sanitized owner-observed structure. The
request matcher independently requires the exact nine MCP keys, including
`si_mcpwslogsortfld=time`, `si_mcpwslogsortdir=DOWN`, and empty secondary sort
fields. Other machines retain the exact five-key range shape. No production
builder or allowlist is imported into this matcher.
The `native-bad-range` mode returns an unrecognized second-page row and verifies
that the first row and page warning survive while confirmed-empty services remain
hidden. The `range` mode omits SOAP/MCP
bootstrap tables to exercise escaped single-quoted `slave_machines[...]` fallback
responses. Trailing JavaScript must never execute.
REST Web Services has one row and different native header order. RESTlets has a
recognized empty table. The second integration has recognized empty tables.

The first fourteen browser scenarios cover the native Name field preselection, automatic discovery,
SOAP/REST/MCP service-specific columns and absence of an unsupported MCP Details
column. Numeric durations 2 and 10 prove ascending/descending ordering, header
`aria-sort` and focus restoration. Space/Enter exercise service accordions;
collapse and sort survive search, service filters and locale changes with no new
requests. Empty sections are hidden by default and explicitly revealable.

Mounting a known integration starts exactly one list read and one log read in
parallel. A deferred list proves that logs can finish independently; completing
or explicitly refreshing that list does not duplicate the selected report.
The visible actions are `Refresh integrations` and `Refresh logs`. Home and the
integration list route automatically fetch only choices and keep no integration
selected. Selecting a new integration then starts exactly one record/bootstrap
pair. A repeated change event for the same ID does not refetch. An explicit log
refresh preserves local search/service filters, and changing the ID resets them.

`mount(page, { network })` configures the synthetic response mode before rendering
starts any automatic request. `page` accepts `record`, `list`, or `home`; the
default network mode is `success`. The race scenario lets the list finish while
the first automatic record read remains pending, changes the integration, and
checks the old request's abort and the new selection's result. A separate opening
keeps both automatic reads pending; closing must abort both and remove observers
without any late bootstrap or restored UI. Existing explicit range-refresh,
sorting, locale, accessibility and viewport scenarios remain in the same suite.
The scenarios additionally check computed transparent ghost/sort
backgrounds and invisible borders, accordion side borders, the primary action's
dark surface and 4.5:1 text contrast, and visible keyboard focus after Space/Enter.
GeckoDriver's background-window focus emulation has a documented document-focus
limitation ([Mozilla 1943448](https://bugzilla.mozilla.org/show_bug.cgi?id=1943448)).
If its headless document remains inactive, the focus-ring proof is recorded as
`blocked-inactive-window`. If keyboard activation is not delivered either, a
mouse click continues the remaining state checks. Affected scenarios and the
overall report remain `partial`, never a fabricated keyboard pass. No browser
focus preferences or personal profiles are changed.
The first loaded table must start within 360 CSS pixels of the desktop panel top;
`integration-loaded-compact.png` captures the loaded layout. Narrow captures check
the module and `.feature-stage` for horizontal overflow while retaining each
table's contained scrolling. Failed-page and denied-service messages must remain
rendered. Collapsing an incomplete service retains its visible warning badge and
the global partial-report message, captured in
`integration-native-page-warning-collapsed.png`.
Other checks cover no-match versus confirmed-empty versus denied states, EN/FR
input focus and selection, narrow layout, actual abort on close, observer cleanup,
and rejection after the supplied content identity changes.

Two further scenarios cover real pointer hover and clicks near the bottom of
short/wrapped header cells, full-cell hover paint and inward focus outlines, then
normal/expanded shell geometry at requested 1366x768, 1280x600, 390x700, 800x400 and
1920x1200 viewports. Actual browser dimensions are recorded (Firefox may enforce
a wider minimum window). Header/close stay unobscured, footer remains reachable,
large-screen centering is preserved and resize keeps rows/filters without new
requests. The large-screen two-row view must have no vertical stage overflow;
its back-to-top control stays hidden, disabled and outside keyboard navigation.
Screenshots cover the interaction states and each viewport variant.

Scenarios 15–17 add a `long` response mode: 120 independently invented SOAP rows,
80 REST Web Services rows and 120 MCP rows, plus a confirmed-empty RESTlets table.
They retain each service's schema and use the same bounded, intercepted reader.
Scrolling records the original table, `thead`, cell and button identities and
checks alignment with body columns, clamping against the stage's client top and
each table's bottom, transition to another service and restoration at the top.
No header clone substitutes the semantic table header.

Sorting midway down a long table checks both scroll axes, focused control and a
real delegated `focus({preventScroll:true})` call. Locale, viewport resize, search,
filter removal and accordion collapse/reopen exercise header cleanup and layout
updates. The focus observer delegates the original browser method unchanged and
restores it on fixture close. Header geometry and screenshots are recorded.

The shared back-to-top scenario verifies its 160px threshold, 44px control,
16px client-edge insets, SVG/name, safe layer, and actual click/Space activation.
The stage reaches zero without changing document scrolling, table horizontal
position, filters or request counts; focus moves to the feature heading. Native
`scrollTo` calls are observed and delegated unchanged. Chrome uses Playwright's
native reduced-motion media emulation. Firefox's reduced-motion branch is an
explicit simulation: only the disposable fixture document's exact
`(prefers-reduced-motion: reduce)` matchMedia result is overridden and restored
on close. No browser profile preference is changed; this is not a Firefox OS
preference-integration claim. The normal branch requests smooth scrolling and
the reduced branch requests auto scrolling.

`syntheticLongTool()` disposes the integration feature and its old back-to-top
scope, then mounts a second invented long-content consumer in the same shell and
installs the same real helper again. It verifies one active control, inert old
controls, no surviving integration observer subscriptions and cleanup on close.
This is a shared-helper consumer fixture, not evidence for a second shipped module.

Network fixture modes are `success`, `partial` (REST HTTP 403), `empty`,
`unsupported` (unknown SOAP structure), `error` (HTTP 503), `range` (escaped legacy
response), `native-range`, `native-bad-range`, `long`, `defer` (all reads pending),
`defer-list` (only list reads pending), and `defer-logs` (only log reads pending).
Every pending response is abortable. `network(mode)` changes subsequent requests;
initial behavior must use the `mount` options. `release(kind?, id?)` releases only
matching pending responses when selectors are supplied. `calls()` includes
`pendingReads` and `abortedReads` with request kind and synthetic integration ID
so race assertions distinguish list and record cancellation.
`window.integrationReportingFixture` exposes `mount`, `close`,
`language`, `network`, `release`, `replaceTarget`, `find`, `state`, `calls`, and
`clearCalls`, `shellLayout`, `syntheticLongTool`, `reducedMotionForFixture`,
`observeSortFocus`, `scrollCalls`, `sortFocusCalls`, and `legacyButton`
(before/current computed-style snapshots). The checks assert that no unexpected request, page error, native
sentinel mutation or execution of server JavaScript occurs.

Successful execution establishes only browser-source fixture evidence for the
recorded hashes. It does not establish installed-extension/content-world,
authentication, native clipboard/export, real permissions, complete native schema,
Classic/Redwood/Next/JET, exhaustive history or account UAT compatibility.
