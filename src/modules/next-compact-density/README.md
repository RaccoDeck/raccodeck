# Next compact density

Experimental spacing adjustments for admitted native NetSuite Next content.
Disabled by default. Next compatibility remains **needs UAT**.

## Behavior

Enable **Next compact density** from Options, the Command Center
(Ctrl/Cmd+Shift+K), or the contextual actions menu. The two in-page controls
share the feature activation service and the existing feature preference;
either control can turn the module on or off. There is no separate density
setting or additional keyboard shortcut.

The native profile admits `oj-form-layout` and rendered `td.oj-table-data-cell`
inside `oj-table` in `main` or `[role="main"]` content. Form
rows use a 6px bottom margin and a 4px top-label gap; marked table data cells
use 4px vertical padding. No native value, field state, table order, font size,
line height or component height changes. No business API or network requests.

A separate hybrid record-view profile admits a unique, attached `classicIframe`
under a Next shell. The current same-origin HTTPS document, source URL and host
route must agree on the record ID and qualified route pair: sales-order /
salesord.nl or customer (including the Next entity route) / custjob.nl.
An entity route with another embedded record type is not admitted.
Content must use `data-page-theme="redwood-next"`
and a recognized `form#main_form`. The profile admits only visible field wrappers
with a label span, readonly value span and native assistive row, including its
help/required containers. Other shapes remain untouched. A customer route does
not establish the field signature; it must pass the same checks independently.

On a qualified customer view only, the unique native `viewalltransactions`
button may be present as a submit control. Its ID/name, native button class and
association with `main_form` must match, with no `formaction` or `formmethod`
override and no excluded/field ancestor. The button is never invoked or changed;
its localized label is not an admission condition. Save controls and all other
submit controls still reject the profile. Changes to its identity, form ownership
or submission overrides withdraw density until the contract is restored.

The hybrid document may contain up to eight native `server_commands` transport
placeholders (including numbered variants). Each must be an iframe with matching
ID/name, exactly `javascript:false` as its source, no `srcdoc`, hidden visibility
and zero rendered width/height outside field wrappers and excluded surfaces.
Their documents are never read, navigated or executed. Other nested frames
remain unsupported. Changes to transport identity, source, visibility or size
revalidate admission and withdraw the density styles when the contract is lost.

Hybrid spacing changes only the individually marked wrapper's bottom margin to
4px, using a marker-scoped `!important` to override the native important margin.
Native inline styles remain untouched; removing density restores the native cascade.
Label/value and assistive row heights, hidden required content, validation, values and control
state are preserved. This is a modest gap reduction, not a fixed row-height mode.
Edit, setup, unknown routes, generic mixed documents and dedicated Next lists
(including TanStack lists) are not admitted by this profile.

## Admission and ownership

The current page context and UI adapter must admit the same, ready, native
Next host document on a configured NetSuite HTTPS origin. Admission also
requires explicit Next document evidence or a Next route, and an eligible
main-content surface. The presence of JET alone is insufficient.

Standalone Classic/Redwood, pending/inaccessible or mismatched frames, unknown
mixed content and unknown shells receive no density styles. The native profile
retains its same-document and inline Classic exclusions; only the separate
qualified hybrid view profile can target an embedded document. Headers, navigation,
dialogs, popups and extension-owned surfaces are excluded. Candidate counts
above 128 native component roots, 2,000 rendered JET cells or 512 hybrid field
wrappers fail closed.

The NativeStyleBridge owns a stylesheet and leases markers on individual
surfaces. No document-wide JET spacing tokens are changed. SPA transitions and
DOM replacements revalidate admission. Disable, page disposal or admission
loss removes owned styles/markers; other module styles and native inline
changes remain intact. Shared generation services retire effects on frame loads,
frame/body removal and reinsertion, document/head replacement and page suspension.
Only the top-level owner applies the hybrid bridge. No matching surface reports
not-applicable rather than successful application. The two controls use closed shadow roots, SVG icons,
localized accessible state, and their parent's existing overlay layer.

## Limits and validation

Local fixtures are synthetic HTML; they do **not** load the JET runtime.
Tests cover admission, lifecycle cleanup, real activation/storage transactions,
palette/toolbar synchronization and coexistence with the existing header,
navigation and color-theme implementations. They do not establish visual
NetSuite compatibility or rendered density improvement.

The form variables are documented by
[Oracle JET FormLayout styling](https://docs.oracle.com/en/middleware/developer-tools/jet/20/reference-styling/oj.ojFormLayout.html).
The hybrid fixture models the qualified readonly wrapper shape. Its customer
variant is a synthetic compatibility check, not authenticated customer UAT.
Native record views, edit/setup variants and density on/off on an installed
artifact still require separate visual qualification. Do not infer support for
all Next records, or native JET form fields, from a native JET sublist.

The table target is restricted to rendered legacy JET light-DOM data cells.
It is not a contract for `oj-c-table`, shadow internals, virtualized row
measurement, or all NetSuite sublists. Actual NetSuite component versions and
variable consumption must be measured before claiming support.

Before promotion, compare native Next forms and tables before/after at the
same viewport, test validation messages, keyboard focus, wrapped labels,
editing controls without saving, zoom, menus, native scrolling, SPA changes,
and disable. Repeat with fixed-sublist-headers, nav-manager and color-theme.
Classic and ordinary Redwood require negative visual checks. Chrome and
Firefox visual qualification and authenticated Next UAT remain outstanding.

## Ownership and credits

Maintained under the RaccoDeck contribution contract. Verified individual
contributors have not been declared. Oracle JET documentation supplies the
native component reference; no third-party extension implementation is used.
