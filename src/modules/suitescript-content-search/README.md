# SuiteScript Content Search

SuiteScript Content Search is an experimental, default-off `type: auto` read feature with content and background runtimes. Its English workbench panel starts a search from the **Start Search** button using a query and manually entered positive numeric File IDs. It does not discover File Cabinet files, crawl folders, write records, or export/copy results. Its `secured-*` filenames describe implementation boundaries, not browser or account qualification.

## Panel and protocol

The panel requires a strict NetSuite HTTPS base origin: no credentials, port, non-NetSuite host, path/query/hash in the search base URL. It compares that origin with the first valid origin found in its content-document, host-document, panel-owner or global-location list; it does not require every one to agree. A query must be nonblank and at most 500 characters. Comma-separated IDs are validated as 1–20 digit positive IDs, then deduplicated into names `File <id>`; input containing more than 1,000 entries is rejected before deduplication. The UI uses an unlabelled text query and file-ID input, Start/Stop buttons, plain status text and a scrollable result container; there is no EN/FR runtime localization, SVG, result export, copy action, keyboard shortcut, or guaranteed live-region announcement.

Each message has exact schema/version/source/correlation fields. The panel generates a cryptographically random 16-byte correlation suffix, validates every response's exact envelope and matching correlation, races each runtime message against a 5-second panel timer, and polls status every 500ms with one poll pending at a time. Panel scope disposal clears polling and fire-and-forget sends Stop; a client timeout or poll failure only changes UI state and does not itself stop the background job.

The background receiver verifies its extension sender ID, a top-level frame, tab ID, sender HTTPS NetSuite origin, and start base-origin equality. Status/Stop additionally require the original tab/origin owner and active correlation. It supports one global job: a valid Start from another eligible tab cancels the previous job. This is real sender/origin/correlation validation, but no live account permission/browser qualification is implied.

## Reads, bounds and completion

For each accepted file the runtime builds exactly `/core/media/media.nl?id=<id>&_xt=.js` on the owner origin and fetches with `credentials: include`, `cache: no-store`, `redirect: error`, an AbortSignal and a 15-second cooperative timeout. It rejects cross-origin/nonmatching media response URLs, caps declared/streamed bodies at 2 MiB, and has no MIME validation. The non-streaming `response.text()` fallback buffers its full body before measuring it. Files are processed sequentially with a 50ms schedule gap. There is no role or route revalidation for each fetch. Inaccessible, oversized, timed-out, aborted, invalid-response or failing files are silently skipped; `currentIndex` advances before the read.

Search is case-insensitive substring matching, retaining at most 5,000 results across the job. A matching line yields one trimmed first-200-character snippet and one-based line number, so the matched text itself can be omitted; polling snapshots resend/re-render the retained results every 500ms with no partial flag. Scanning/fetching continues after the result cap. **Completed** means the input list was traversed, not that every file was read, parsed, accessible, or exhaustively searched. Stop/another Start/scope disposal aborts the active job; state is in-memory only and no history/partial-error list survives background lifecycle. Results are rendered through `textContent`.

Review file-ID authorization, sensitive code snippets, result truncation/partial visibility, abort races, panel disposal, polling failures, keyboard labels/focus, screen readers, large batches, shell/content ownership and concurrent users. Manifest Classic/Redwood support, Next `needs-uat`, Chromium/Firefox and Safari false are declarations rather than UAT evidence.

Tests read, not executed:

- [schema, sender/origin/correlation guards and exact media URL fixture](../../../tests/suitescript-content-search-security.test.ts)
- [mocked credentialed bounded fetch, superseded job, timeout/disposal and inert result rendering fixtures](../../../tests/suitescript-content-search-security.test.ts)
- [panel/background lifecycle reconciliation fixture](../../../tests/suitescript-content-search-security.test.ts)

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared contributor list includes **project owner**. Its [inspirations declaration](./module.inspirations.ts) is empty, so no external inspiration or individual authorship is claimed.
