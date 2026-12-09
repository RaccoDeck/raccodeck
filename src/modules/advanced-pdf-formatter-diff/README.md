# Advanced PDF Formatter & Diff

Activation policy (2026-10-01): the existing `write` classification and default-off setting are retained. Replacing native editor source is a write without invoking Save. Acknowledgement applies to new activation; explicit stored/imported choices are not migrated, and this policy does not qualify live replacement.

Module `advanced-pdf-formatter-diff` compares the actual native Advanced PDF/HTML editor source with conservative indentation. FreeMarker is preserved without interpretation; XML checks do not validate BFO, rendering or template business logic.

## Input and output

The launcher reads a unique supported native editor on an identified `/app/common/custom/advancedprint/pdftemplate.nl?id=...` page through the page-read service. Empty source is valid. A missing or ambiguous native API makes Apply unavailable; a textarea or demonstration source is never substituted. Embedded-frame writes and Firefox replacement transport are currently unavailable.

The formatter changes only recognized structural XML gaps. Existing whitespace, mixed text, attributes, unknown constructs and FreeMarker remain exact source slices. Bounds remain 500,000 UTF-16 input units, 20,000 elements, depth 128 and 2,000,000 output units. Unsupported input is preserved with an unverified status.

## Operations

The modal shows original, formatted and diff output. Copy uses that modal's ownerDocument window through the shared clipboard service, with its abort signal, a five-second deadline and no textarea fallback. Confirmation appears only after the clipboard promise resolves while the original modal remains current. Rejection, absence or timeout clears busy state and reports failure; closing the modal prevents a late reply from publishing into its successor.

Apply replaces the entire reviewed native source through the literal typed `advancedPdfEditorReplace` capture/execute/release contract. It records a durable audit intent first. Its absolute 30-second lifetime starts before that audit wait. The original modal, document, role, native node/API, template and source must remain current. Closing or disabling revokes the content lease.

Ace uses a native whole-document Range replacement; CodeMirror 5 uses its native operation and replaceRange; CodeMirror 6 dispatches a whole-document change with a distinct native user event. Apply does not use a selection-insert or textarea fallback and never invokes Save. A successful response requires an actual native reread equal to the replacement. Once a native API has been invoked, cancellation cannot undo an already applied effect; failures report uncertainty without automatic retry or rollback. Audit finalization failure after a confirmed replacement reports that the source was applied but final audit persistence is unconfirmed.

Capture retains only native references and primitive provenance in weak metadata keyed by the original owned marker. Metadata supplies identity checks, not extension authorization. Release removes only its owned capture; it never writes source or installs a handler.

## Evidence and limits

Direct tests exercise the actual UI, durable audit executor, client, broker and original/canonical public receivers, including source/API replacement, held audit/capture/execute responses, disable, close and native confirmation. Additional validation covers primitive identifier rejection, actual intent storage rejection, the absolute deadline during audit/capture waits, forged response rejection, and an old modal reply after reopening a new one. Both copy formats exercise resolve/reject/absence/timeout, close/reopen and a real iframe ownerDocument; this copy fixture does not enable iframe native writes. Installed CodeMirror 6 history is exercised with an actual preceding input transaction, Undo and Redo. The receipt records exact outcomes and any remaining reserves.

These fixtures do not qualify a NetSuite account, Firefox, native APIs not represented by the fixtures, live permissions or rendered PDF output. Browser qualification and distribution gates belong to the coordinator. Status: **not live-qualified**.
