# Line ID Overlay

Line ID Overlay adds a small badge beside each detected transaction sublist row. The badge shows the row's NetSuite `lineuniquekey`; any falsy value returned by the page API is labelled **new**. That label is not proof that a line is unsaved. A normal badge copies its key only after the user clicks it. The module does not edit the line, submit the form, navigate, download, or issue an application-data network request.

## Activation, targets, and data

This is a default-off inline feature whose manifest type is `manual` and whose `contentLifecycle` flag is true. It has no **Command Palette** dependency: enabling its toggle and subsequent page-load hooks scan the active content document for `table.uir-machine-table[id]`. A sublist ID is derived from the table ID by removing `_splits` or `_tab` and lowercasing it; `recmachcustrecord...` tables are excluded. Candidate detection rather than a route-specific manifest pattern controls where badges appear.

The typed read-only page bridge requests a four-second timeout and calls NetSuite's page-context `nlapiGetLineItemCount` and `nlapiGetLineItemValue(sublist, 'lineuniquekey', line)`. The request contract accepts at most 100 sublist identifiers; the response contract accepts at most 100 entries and 10,000 strings per sublist, each at most 256 characters, within the bridge's overall result-size validation. The module does not truncate its derived ID list before requesting it. These validation bounds do not cap the initial DOM table enumeration, NetSuite line-count call, or page-context loop before validation. If either page API is absent, the page operation returns an empty result.

Returned keys are paired with `tr.uir-machine-row` elements by their zero-based DOM order and appended to the first cell. Missing or reordered rows can therefore misalign or omit badges. Any falsy line value is converted to **new** and cannot be copied. A normal badge copies the key explicitly and changes briefly to **copied!**; clipboard failure is ignored. The badge changes presentation only and does not alter the row or its values.

## Lifecycle and limitations

After an `ok` bridge response, reconciliation tracks exact row, first-cell, badge and key identities. Native row additions/removals/reorder, tbody replacement and bounded row/table ID/class/key attributes trigger another bridge read. Unchanged badges remain the same nodes, and mutations consisting only of owned badges are ignored so the actual observer settles. No processed-table marker suppresses later reads. Each response checks its generation, document, URL, table IDs, row identities/order and observed key attributes before attachment. Duplicate derived IDs are not removed before the request. Failed reads leave the last displayed badges without an in-page unavailable or stale-data message; displayed keys remain observations rather than a completeness guarantee.

Each current mount keeps at most one unsettled typed read promise and one pending refresh intent. Relevant mutations immediately invalidate its snapshot; after settlement, a dirty current mount reads the latest DOM once. Further changes follow the same rule. Numbering-column insertion and withdrawal remain relevant because they can move or detach the first-cell badge. Retirement discards the pending refresh. This bounds module promises, not underlying browser execution: the existing four-second request and bridge timeout allowances do not cancel an already dispatched executor, and a new mount can start while a retired mount's executor is still pending.

Disable, remount and the owning scope's disposal invalidate pending responses, unsubscribe only the owned mutation subscription, remove exact owned badge nodes and cancel copy-feedback timers. Old scope disposal preserves the new owner. Delayed clipboard completion checks both badge connection and current document/URL; a replaced iframe cannot receive an old bridge result. Synthetic regressions cover these paths through real observers and adapters, including row/key mutations and settling; they do not qualify authenticated SuiteScript 1.0 APIs or establish that DOM row order equals page-API line order on every native sublist.

Badges use an open Shadow DOM, a tooltip, compact monospace text, and pointer activation. They are spans without native button semantics, focusability, or keyboard activation. Runtime labels and tooltip/copy feedback are hard-coded English; only the catalog name and description have EN/FR messages. Keyboard, screen-reader, zoom, forced-colors, contrast, touch, and long-key behavior need review.

The [manifest](./module.manifest.ts) declares read risk, `contentLifecycle`, Classic support, Redwood/Next `needs-uat`, browser support metadata, and `experimental: false`. The separate [definition](./module.definition.ts) marks the release lifecycle `experimental`; the [platform contribution contract](../../../docs/PLATFORM_CONTRACTS.md) keeps that status independent from the catalog flag. These declarations and bridge/DOM mocks do not qualify installed browsers, page realms, SuiteScript availability, or authenticated NetSuite records.

Relevant tests:

- [embedded content-document placement with a mocked line-ID bridge](../../../tests/content-dom-ui-adapters.test.ts)
- [badge Shadow DOM, explicit copy feedback, and cleanup](../../../tests/shadow-dom-hardening.test.ts)
- [read-only page-bridge command allowlist and validation](../../../tests/page-bridge.test.ts)
- [read coalescing through the real typed reader, background broker and generated source, with external browser transport/executor doubles](../../../tests/line-id-overlay-read-coalescing.test.ts)

Next verification should use approved already-open record pages with saved and unsaved lines, multiple and excluded sublists, empty or large tables, delayed/unavailable page APIs, dynamic row insertion and reorder, iframe replacement, navigation, disable/re-enable, clipboard denial, EN/FR, keyboard, touch, screen readers, and exact cleanup. Any form submission or saved record mutation requires a separate approved write-test plan.

## Maintenance and provenance

Badge hosts carry the positive `data-nsp-injected="line-id-overlay"` ownership
marker. This lets other modules distinguish a badge insertion/removal from a
native cell mutation; native rows and cells are never marked. A regression uses
the actual badge producer, audited Saved Search draft service and production
receiver to retain a Related-line receipt during late badge insertion and cleanup.
Native cell/row replacements still revoke that receipt. This local coexistence
evidence does not establish installed Finder removal on an authenticated search.

Project maintainer: **project owner**. Module-level primary and backup maintainer assignments remain unassigned in the platform inventory. Module metadata declares the generic RaccoDeck maintainers profile, which does not establish original authorship. The module declares inspiration from **NetSuite Utilities**. The [source registry](../../core/source-credit-profiles.ts) marks that external profile and its named creator as `verified`; this documentation lot did not independently verify the source, copied code, or a particular module lineage.
