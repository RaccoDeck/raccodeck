# Changelog

RaccoDeck is an experimental beta. A version number identifies a source and
package generation; it does not establish stable-release or live-account
qualification. See the [release guide](docs/RELEASE.md) for validation criteria.

## 0.4.264 — Beta candidate

- Followed native item previews from their initial offscreen preparation through
  their delayed appearance, so an already-open stock card can move clear of them.

## 0.4.263 — Beta candidate

- Recognized native UIF item previews when placing the stock detail card, including
  previews that appear after opening it, while leaving native content unchanged.

## 0.4.262 — Beta candidate

- Preserved the stock card's scroll position before rebuilding inventory values,
  preventing a jump when changing units within a reduced-height card.

## 0.4.261 — Undistributed candidate

- Kept tall stock detail cards clear of late native tooltips by using a smaller
  scrollable height when needed, preserving focus and restoring normal height.

## 0.4.260 — Undistributed candidate

- Shared exact inventory enum validation across transaction and result fields,
  keeping internal-staging bundles within the same size budget.

## 0.4.259 — Undistributed candidate

- Reduced repeated inventory contract validation to keep the background bundle
  within its existing size budget; included the inventory improvements below.

## 0.4.258 — Undistributed candidate

- Kept stock readings cached for three minutes and visible with a refresh notice
  after expiry; widened the locations table and froze its location column.
- Added verified sales and purchase unit choices, contextual item defaults and
  per-metric totals for the locations shown, with explicit missing-value coverage.

## 0.4.257 — Beta candidate

- Accepted signed native session user identifiers for server inventory reads,
  while retaining positive record identifiers and exact context checks.

## 0.4.256 — Beta candidate

- Added server inventory by location to Sales Order Quick Stock HUD and Stock
  Lens through the current NetSuite session, subject to the role's permissions
  and an available native runtime.
- Separated page observations from server readings, with stock/base units,
  a reading timestamp, explicit unknown or partial results, and manual refresh.
- Kept a short memory cache and preserved the native item preview. Inventory
  availability does not imply that an order can be fulfilled.

## 0.4.239 — Beta candidate

- Clarified installation, contribution, maintenance and release documentation.
- Added an explicit sharing policy and a Git index check for source and
  documentation intended for distribution.
- Replaced internal test journals in the extension help with public usage guides
  and included bundled guides in build identity checks.
- Refreshed the extension metadata used by the catalogue.
- Preserved existing feature IDs, settings formats and installation compatibility.

The distribution packages start with all features disabled on a fresh
installation. Testers enable only the features included in their agreed plan.

## 0.4.238 — Previous beta changes

- Rendered Raw Record View notes as plain text and neutralized spreadsheet
  formulas in its CSV exports.
- Rejected synthetic activation events for session actions and settings export.
- Kept heavier browser, coverage and supply-chain qualification in the manually
  triggered milestone workflow. Pull requests retain lint, compilation and
  unit tests on Ubuntu.

## Compatibility

RaccoDeck retains the existing extension identifiers and `nsp` storage/DOM
namespaces. Supported earlier settings and saved-search template formats remain
importable. Follow the [privacy](PRIVACY.md) and [security](SECURITY.md) policies
when moving data between installations.
