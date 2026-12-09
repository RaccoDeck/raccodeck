# URL Context Tools

URL Context Tools is an experimental, default-off `export`-risk launcher. It parses a host-document URL and DOM breadcrumbs into a local snapshot, displays it, copies selected values to the clipboard, and can open Records Browser/custom-record setup links in a new tab. It does not verify a record with NetSuite or make inferred account, role, record type or ID authoritative.

## Snapshot, redaction, and destinations

[The entry](./module.entry.ts) uses the host document via [document helpers](../../core/dom/document.ts), then combines [URL detection](../../core/netsuite/detector.ts), [record action context](../../core/netsuite/record-context.ts), pathname/parameter heuristics and up to 12 breadcrumb segments. It has no HTTPS/NetSuite gate before snapshot construction, and `context.url` remains raw. Breadcrumb collection does not check visibility and scans candidate descendant text before retaining twelve segments. Record ID prioritizes any query `id` (including nonnumeric values), otherwise a supported positive numeric Next route ID; DOM supplies breadcrumbs/UI/native-action evidence, not record-ID authority. Type is inferred from a `.nl` path leaf or action context. Next routes have no generated edit URL. Records Browser version scans entire `outerHTML` for a Document, otherwise link/script/image attributes, with no cap, then defaults to `Browser2026_1`; it is not a server-verified version. Generated help links and custom-record setup links are convenience URLs, not permission or existence checks.

“Clean” URL removes only six case-insensitive keys: `whence`, `siat`, `siawhc`, `sianv`, `cmid`, and `scrollid`. It retains other query values, hash, userinfo and any sensitive unknown parameter. The full parameter list and **Copy URL context JSON** retain the raw context URL and every key/value, including the six marked session-like values. Markdown escapes its label brackets/backslashes but leaves destination URL parentheses and other URL characters unescaped. This is selective cleanup, not general redaction or a privacy boundary.

Copy buttons call optional `navigator.clipboard.writeText(...).catch(() => undefined)`: failure or absent API is silent and no copied status is shown. Open buttons use `window.open(..., '_blank', 'noopener,noreferrer')` with no result check. The panel has no storage, background receiver, audit, timeout, cancellation, history, navigation freshness guard or success/partial/unknown state. A snapshot is fixed at render time.

Runtime buttons and tables are mostly English; only menu-path labels use `t()` keys. Controls are text-labelled, but there is no live status or explicit privacy warning. Review raw URL/parameter disclosure, clipboard permission/failure, external help links, screen-reader table semantics, focus/new-tab behavior, long localized values, contrast, zoom, forced colors, host-vs-content Next routing and coexistence with other clipboard tools. Manifest Classic/Redwood/Next and Chromium/Firefox declarations (Safari false) are not qualification.

Tests read, not executed:

- [breadcrumb, URL cleanup, record hints, Markdown, custom record and host-document fixtures](../../../tests/url-context-tools.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. [Declared inspirations](./module.inspirations.ts) map in the local [source registry](../../core/source-credit-profiles.ts) to **NetSuite QuickSearch Pro** (Howell Manongsong), **NS Quick Actions** (VerdeOS), **NetSuite Utils** (George Harrington), and **SuiteAdvanced for NetSuite** (Adam Smith / burkybang). These are credit declarations, not authorship or lineage proof.
