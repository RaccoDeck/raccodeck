# Workflow Documentation Generator

`workflow-documentation-generator` is an experimental, default-off Developer Tools module with declared **export** risk. It opens a Workbench panel that first produces a DOM-derived workflow report. A separate **Read bounded workflow structure** button can then request the shared Workflow Explorer data for the same origin and workflow ID. It does not save a workflow or invoke a native write action.

## Two evidence sources

The panel in [module.entry.ts](module.entry.ts) exposes the report only when the current URL is an HTTPS NetSuite `/app/common/workflow/` route. The collector itself still inspects some DOM candidates before that unsupported-page boundary. It collects all DOM tables before retaining those whose caption or headers mention workflow/state/action/transition/condition; table discovery is not a general visibility or extension-owned-content filter. It also collects route-like state labels, table-derived transitions/actions, and adapter fields whose id or label looks workflow-related. Fields with sensitive-looking id/labels are omitted, and URL strings in retained field values and the report URL pass [URL sanitization](../../core/netsuite/url-sanitization.ts); that does not prove every sensitive value or all embedded prose is removed.

The panel does **not** read Explorer data automatically. On an explicit click, it checks that the current origin and route-derived workflow ID still match the original report, loads [the shared Explorer cache](../workflow-field-finder/workflow-explorer.ts), checks again, and rebuilds the report from its state/action/transition data. A changed target produces a warning. The result’s `evidenceSource` says either `visible-dom` or `workflow-explorer`; neither source establishes that the graph is complete or that a displayed edge is a business-rule truth.

Explorer data can have already lost upstream truncation and partial-detail information. The generator’s converted report has a `truncated` flag only for its own resulting counts and visible-DOM bounds, so a false flag is not evidence that every workflow state, transition, or action was read successfully.

## Bounds and graph meaning

The report retains at most 50 relevant tables and 5,000 rows across them, 500 states, 2,000 transitions, 2,500 actions, and 200 selected fields. The DOM table helper materializes table snapshots before this module’s retention limits, without column or cell-text limits. State/action/transition candidates are often collected through limit-plus-one slices so this module can expose some local truncation; the field cap and adapter collection assessment are not represented in `truncated`. It has no pagination or server-side completeness check.

Mermaid is a presentation sketch: unique state labels form nodes, so different state IDs with the same label collapse, and only transitions with a known `from` node form edges. Roots, terminal states, isolated states, and “incomplete visible transitions” are computed from this retained evidence; they do not identify native start states. Missing links can result from DOM shape, heuristic column matching, data conversion, or limits. Mermaid label handling replaces only quotes and line breaks; it is not a full Mermaid validator or a proof of a topologically complete workflow graph. Explorer action details, conditions and contexts are not retained in the converted action list.

## Output and data handling

The panel provides **Copy JSON**, **Copy Markdown**, **Copy Mermaid**, and **Copy transitions CSV**; it has no download button. Markdown renders retained field values, transitions, and tables. The transitions CSV uses `escapeCsv`, which handles commas, quotes, and line breaks but does not neutralize spreadsheet formulas. Markdown escaping is limited to the shared table/text rules and should not be treated as a general Markdown or URL safety boundary.

The generic copy buttons use [content.ts](../../core/ui-kit/content.ts) and its Clipboard API/temporary-textarea fallback. This module gives them no signal, deadline, busy state, or outcome callbacks, so failed copies have no guaranteed visible feedback. The panel uses global `document`/`location` to build the initial report rather than the `FeatureContext` UI adapter; source/panel document routing for embedded hosts remains an integration question.

Workbench supplies a distinct panel scope; the explicit read receives that scope’s signal and avoids rendering after it is aborted. Its target checks run before and after loading, but the generator has no separate result-generation protocol beyond those scope and target boundaries.

## UI, language, and ownership

The initial controls, metrics, status strings, and read-only textarea are English literals. The catalogue descriptions have EN/FR entries, but runtime localization and keyboard/focus behavior have not been qualified. Controls are text-labelled and this module adds no SVG icons. Its panel does not own transition colouring: that native-style bridge belongs to Workflow Explorer.

The manifest declares Chromium and Firefox support, Safari false, and Classic/Redwood/Next as needing UAT. `experimental: false` in the manifest does not override the module definition’s experimental catalogue status.

## Evidence and provenance

[tests/workflow-documentation-generator.test.ts](../../../tests/workflow-documentation-generator.test.ts) was read, not run. Its happy-dom fixtures exercise DOM filtering, token removal in a URL fixture, local bounds, explicit Explorer loading, stale-target rejection, and no transition-colour owner. They do not prove authenticated request results, copy outcome, browser/UI support, or report completeness.

The module declares `RaccoDeck maintainers` and the shared collective maintainer contributor list in [module.contributors.ts](module.contributors.ts), with no inspirations file. This is a local contribution declaration, not proof of authorship or runtime qualification.

## Follow-up

Any product change should first decide what “documentation complete” means, how upstream partial reads must be surfaced, whether spreadsheet-safe CSV is required, and how iframe/host documents should be routed. Validate these decisions in authenticated workflow pages and across EN/FR, keyboard, focus, and assistive technology before promoting support claims.
