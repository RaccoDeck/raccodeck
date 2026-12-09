# Record Inspector

Inspects the recognized DOM and a bounded read-only record snapshot. Existing
inline editing is write-risk and remains subject to the audited write contract;
this schema-export consolidation does not authorize or qualify native writes.

## Schema export

JSON schema 1.1 omits field values, sublist rows and record-specific query
templates. `valuesOmitted: true` describes that boundary. `sanitized: false`
explicitly rejects the former PII-safe claim: field IDs, labels, types and
account-specific metadata may still disclose information. Review before sharing.
Full JSON exports intentionally retain values and are a separate action.

Copy and download are manual. Schema copy uses the owning document, awaits
success, reports denial and suppresses updates after cancellation or replacement.
Related-table SuiteQL shortcuts remain in the inspector, outside the schema.

## Validation and remaining debt

Focused tests cover schema shape, absent record queries, SVG controls and existing
inspection behavior. They do not certify PII removal or native write safety.
Classic/Redwood declarations remain unchanged. Next remains `limited`:
read-only behavior does not qualify native JET components or inline writes.
The schema change has no fresh authenticated-browser qualification.
Legacy inspector controls still need a complete live-language/UI migration and
broader snapshot-evidence revalidation. Native JET and role-specific account
behavior require separate evidence; no support promotion is implied.
