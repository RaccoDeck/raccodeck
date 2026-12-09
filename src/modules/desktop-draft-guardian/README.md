# Desktop Draft Guardian

Activation policy (2026-10-01): risk `write`, default-off. Restoring a native field and dispatching its events is a write even without Save. Existing explicit saved choices remain unchanged; a new off-to-on activation requires acknowledgement.

This experimental module retains local editor text in the content window's sessionStorage. It observes textarea and memo/title inputs in the document resolved by NetSuiteUiAdapter, including eligible controls added or replaced later. It does not save a NetSuite record or guarantee recovery after a browser closes or discards its session storage.

## Identity and retained data

Version-2 keys include the observed origin/account, visible role label, record type/ID and unique field identity. These observations are not authorization proof. Missing role, a new/unknown record, duplicate field names or anonymous controls receive an isolated document/control instance identity. Such drafts are not automatically attributed after document replacement.

Historical keys remain untouched and cannot be silently migrated onto a current record. Unattributed instance drafts are retained too. A notice reports their presence without exposing their contents or offering restoration into an uncertain field. The old computeDraftKey and explicit storage-removal helpers remain exported for compatibility; production uses computeScopedDraftKey.

Storage reads validate shape, identity/key/URL/record consistency and timestamp. Age marks a draft for explicit review; it does not delete text. Input captures its exact current value synchronously, including short text, spaces and deliberate empty edits. Each new successful local write has an internal unique revision, even for equal text and timestamps; existing keys and old unversioned data are not migrated. A quota/storage exception preserves the previous stored draft and reports that the new text was not backed up. There is no debounce pending at cleanup.

## Recovery and cleanup

A different retained value can be offered over an empty or prefilled field. Its exact text can be reviewed before restoring. Restore and explicit discard require the same owning document/frame chain, route, role, control identity, native form and form attribute, and unchanged field value since the banner appeared. Restore revalidates between its native input, change and focus effects; a dispatched effect cannot be rolled back. Native field-change handlers can interrupt later effects.

Production discard rereads the exact raw bytes covered by the banner's validated storage receipt and revalidates its target before removal. A newer capture remains intact and the old banner reports the revision change; a read/removal failure retains the banner and reports failure. Correctly attributed old v2 records remain explicitly removable using their exact raw receipt without a rewrite. Two external unversioned writes with identical bytes cannot be distinguished: this is no universal ABA or server-revision guarantee. Historical or uncertain identity is never reassigned automatically. Compatibility removal helpers and direct banner callbacks remain available; they do not establish production discard safety by themselves.

A click, submit event or navigation does not prove a successful server save. No automatic purge is attached to these events, and this module currently has no authoritative save-confirmation integration. Users discard an attributed draft explicitly. One owned discovery subscription per setup uses the shared observer bus and examines relevant added/removed subtrees and form attributes, ignoring owned banner updates. Removed or moved old controls lose their former attachment; returning the same node does not silently grant a new form authority. Newly created controls attach independently. Disposal removes only that setup's banners, listeners and subscriptions, preserving other mounts/subscribers; no late capture writes after disable or invalidated document/frame ownership.

The attachment registry holds current owners only. On retirement, each owner removes its input listener, recovery banner and locale/observer subscriptions, then releases its registry entry. Retired controls and banners are not added to a historical cleanup list. Final disposal unsubscribes discovery, retires the remaining active owners and clears the registry. Replacing an editor preserves exact stored draft bytes and sibling drafts; retirement itself never removes storage.

## Evidence and limits

Unit fixtures cover real lifecycle/target-document adaptation, observed identity isolation, late/replaced controls, repeated replacement with/without a retained draft, bounded live recovery UI/subscriptions across two mounts, exact short/empty edits, stale/legacy retention, competing captures at equal text/time, read/removal failures, native-form/reentrant restore guards and cleanup/coexistence. These are synthetic checks, **not qualified live**, and subscription assertions do not establish garbage collection. Authenticated Classic, Redwood and Next UAT remains suspended. Full session lifetime, native server field effects/save confirmation, authoritative server receipts and a dedicated unattributed-draft review surface remain unqualified.

Credits and compatibility declarations remain in the module manifest, definition and inspiration profiles. No new maintainer or live evidence is inferred here.
