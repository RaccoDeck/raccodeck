# RaccoDeck UI kit

The UI kit is the shared visual and accessibility contract for extension-owned
surfaces. It is a production baseline, not a claim that every existing module
has already migrated.

## Scope

The first adoption covers Options, Popup, the Workbench shell, and the component
gallery in Showcase. Module panels can migrate incrementally. The color-theme
feature is deliberately outside this contract: design-system tokens must not
rewrite NetSuite's document theme or user-authored color themes.

All CSS is namespaced with `--nsp-rds-*` and component classes are scoped with
`nsp-rds-*`. Shared token CSS applies only below `.nsp-rds-scope` or inside a
RaccoDeck Shadow DOM `:host`; it never styles the NetSuite document root.

## Token catalogue

`src/core/ui-kit/redwood-tokens.ts` exports `redwoodTokenCss` with:

- semantic text, surface, border, overlay, button, and field colors;
- the 4–48 px Redwood spacing scale;
- 2, 4, 6, and 8 px radii;
- five elevation levels;
- page, section, body, control, caption, and badge type roles.

The font stack references Oracle Sans when it is already available, then falls
back to Arial and Helvetica. RaccoDeck does not package or redistribute Oracle
font files.

## Primitives

DOM factories live in `src/core/ui-kit/redwood-primitives.ts`:

- `createRedwoodButton()` and `setRedwoodButtonLabel()`;
- `createRedwoodField()`;
- `createRedwoodBadge()`;
- `createRedwoodStatus()`;
- `redwoodPrimitiveCss` for the component contract.

React wrappers live in `src/ui/components/RedwoodPrimitives.tsx`:

- `RedwoodButton`;
- `RedwoodField`;
- `RedwoodBadge`;
- `RedwoodStatus`.

DOM and React buttons use the same CSP-safe SVG definitions from
`src/core/icons/icon-registry.ts`. Do not add emoji, font icons, remote assets,
or a second icon catalogue.

The shared `refresh` glyph uses an independently drawn clockwise circular arrow
with an explicit head, following the native Redwood refresh metaphor. Keep its
`currentColor` rendering for light and dark controls; the busy `spinner` is a
different icon. Do not replace it with a NetSuite CSS class, action handler or
hard-coded image URL: extension pages and owned ShadowRoots must render it too.

## Usage

Read-only snapshot reports may use `appendSnapshotExportToolbar` from
`src/core/ui-kit/snapshot-export-toolbar.ts`. Supply the owning lifecycle scope,
current-target predicate and inspection activity signal (distinct from the scope
signal). It serializes concurrent clipboard actions, retains disabled actions
after target invalidation and observes EN/FR changes. Google Sheets is a manual
clipboard-and-blank-sheet helper, never an automatic upload. Use safe serializers
for spreadsheet cells and label missing data as unknown rather than synthesizing
values. These helpers do not qualify the module's native readers or write paths.

```ts
const button = createRedwoodButton(document, {
  icon: 'copy',
  label: t('copyResult', 'Copy result'),
  variant: 'primary',
});
```

```tsx
<RedwoodField label={translate('uiLanguageLabel')}>
  <select id="nsp-ui-language">...</select>
</RedwoodField>
```

Use a visible label for fields. Icon-only buttons require an accessible label.
Busy controls expose `aria-busy`; dynamic messages use the status primitive so
`role`, `aria-live`, and `aria-atomic` stay consistent. Badges always include
text because color is never the only state signal.

## Coexistence rules

### Internal scrolling controllers

`installTableHeaderTracking(viewport, scope)` takes the actual owned vertical
scrollport explicitly, never a private Workbench selector. Register current
tables through `setTables()` and use synchronous `refresh()` after local layout
updates. Scroll/resize measurements are frame-batched. It moves the real `thead`
within its own table, restores original styles on cleanup, and uses the semantic
`sticky` layer. The horizontal wrapper stays with the table. Callers preserve
scroll offsets across reconstruction and use `focus({ preventScroll: true })`.
These internal helpers do not extend `FeaturePanelHelpers`.

Workbench owns a separate shell lifetime for `installWorkbenchBackToTop()`.
Its 44px SVG control appears after 160px of stage scrolling with a 16px inset
inside the usable stage client box. Hidden controls are also disabled; activation
focuses the feature title without scrolling, then scrolls only the stage to zero.
Reduced motion disables smooth scrolling. Neither helper observes or changes
NetSuite's page scroller or a feature's nested editor scroll position.

For repeated small Shadow Roots such as field-ID badges, use
`applySharedShadowStyles(root, css)` from
`src/core/ui-kit/shared-shadow-styles.ts`. It reuses one parsed stylesheet per
document and CSS string, preserves other adopted sheets, and falls back to a
root-local style element when construction/adoption is unavailable. It never
shares a constructed stylesheet across iframe realms or injects document CSS.

- Inject extension UI through the existing Shadow DOM surface helpers.
- Keep native NetSuite bridges narrowly marked and independently removable.
- Never add global CSS variables, bare NetSuite element selectors, or numeric
  overlay layers outside the shared layer manager.
- Preserve focus and form state during translation or storage updates.
- Add a Showcase gallery example and focused accessibility tests when a new
  primitive joins the public contract.

## Migration checklist

Read-only inspection panels can reuse `inspectionPanelCss` from
`src/core/ui-kit/inspection-panel-styles.ts` inside their Workbench ShadowRoot.
Use both `nsp-rds-scope` and `nsp-inspection-panel` on the panel root. This is an
internal layout composed from existing primitives, not a new public component.
Keep preview/input nodes stable across locale changes; show translated progress
and errors while preserving native values and stable technical export keys.

1. Reuse a semantic token instead of introducing a new literal.
2. Reuse the shared SVG catalogue.
3. Preserve existing test IDs, actions, form values, and focus behavior.
4. Validate keyboard focus, disabled/busy state, accessible names, and live
   regions.
5. State the actual adoption scope in release notes; do not describe the full
   module catalogue as migrated until each surface has evidence.

## Command Center viewport

Workbench reserves a 112px top inset on constrained screens, leaving room for the
native navigation without changing the shared overlay layer. Its height fits the
remaining viewport, including narrow and expanded layouts; large screens retain
the original centered 920px maximum-height shell. Dynamic viewport units have a
`vh` fallback. Extremely short windows allow the shell itself to scroll so its
commands and footer remain reachable. This is a fixed layout reserve, not a
runtime measurement or universal recognition of Classic/Redwood/Next headers.

## Owned appearance diagnostics

Use `owned-appearance-coordination` for cooperating document-local producers;
the lease is appearance coordination, not mutation authority. Consumers keep
their original cohort/history and native drift checks throughout admission and
the audit wait. Producers identify their stable kind at registration and may
report only an actually evaluated refusal branch, without a second probe.

Summary renders finite stage/participant/category/budget tokens in its owned
toolbar's `data-nsp-summary-appearance-*` attributes after an existing failure
publication. They expose no field values, row IDs, tokens, exceptions or URLs.
The first actual refusal stays retained even if later cleanup/deadline vetoes
also occur; those vetoes still govern the result. Rendering errors have no
operation authority. Diagnostics do not establish native dispatch or completion.
