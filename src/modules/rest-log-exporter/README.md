# REST Log Exporter

Default-off, experimental, manual snapshot/export of recognized visible REST
execution-log rows. This is separate from Integration Log Reporting: it does not
fetch pagination, SOAP/MCP services or request/response payloads. Unsupported or
empty structures are not evidence that no logs exist. Missing HTTP status remains
unknown, never a fabricated 200. `autoFormatJsonPayloads` is retained as a reserved
setting; no payload is synthesized. `defaultStatusFilter` applies to the snapshot
and exported counts describe that filtered subset.

## Architecture and safety

One shared Redwood renderer serves Workbench and the legacy inline launcher.
It reads the adapter's active content document and retains the original context;
native values render as text in a semantic table. The inline modal is an owned
Shadow surface positioned through the shared overlay layer. Native document CSS
is limited to the owned launcher. No native NetSuite control is invoked.

CSV/TSV/Markdown/JSON are explicit snapshot copies. Spreadsheet formulas are
neutralized for CSV/TSV; JSON retains raw values and may be sensitive. Google
Sheets only copies TSV locally and opens a blank sheet for manual paste. It does
not upload logs. Copies report actual completion/failure, are mutually exclusive,
and stop updating the UI when the panel/target becomes stale. Cancellation cannot
undo an OS clipboard write already started. Locale subscriptions and observers
belong to the panel scope; EN/FR labels do not change native business values.

## Validation limits

Focused fixtures exercise unknown status, absence of fabricated payloads, literal
hostile-looking text, formula-neutralized exports, subset counts, modal ownership
and cancellation. Synthetic Chrome/Firefox renderers are not installed-extension
or account UAT. Classic/Redwood/Next remain `needs-uat`. Current parsing expects
recognized visible columns in a supported REST-log route; broader native schemas,
role permissions, localization and JET layouts need dedicated evidence. Existing
credits are retained without inferring new implementation authorship.
