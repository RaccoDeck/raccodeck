# External Order Lookup

Default-off inspection of external-reference and Celigo-like custom fields on
recognized order transactions. The shared NetSuite adapter owns field/document
recognition, including embedded Classic content. Unknown field structure is not
evidence that no references exist.

## Data and safety boundaries

These are local field values, not a live integrator.io diagnostic. Unknown status
stays unknown; job/flow labels do not establish a working external portal route.
Status/error/job metadata is excluded from the order-reference count. Error-like
values are review hints, not verified pipeline failures. No external service is
called automatically. The marketplace switch controls non-generic detection.

All native values inserted into HTML are escaped; plain text is preferred.
Shopify links require an HTTPS myshopify.com store and a recognized numeric order
ID form. Arbitrary domains, paths, credentials and executable URLs are rejected.
Manual clipboard actions wait for success and show failure; closing a panel or
changing its target makes old actions inert. Copying cannot undo an OS clipboard
write that has already started.

## Validation and remaining debt

Classic, Redwood and Next are declared `needs-uat` pending qualification against
recognized order fields in an authorized account. The canonical definition remains
experimental; the legacy catalog visibility flag and default-off activation are
unchanged. Reading uses DOM/URL adapters, not an `N/currentRecord` query.

Focused fixtures cover adapter fields, inert hostile values/links, missing
status, copied-result timing and ownership cleanup. Browser/account qualification
remains separate. Legacy badge/modal CSS and some panel labels are not yet fully
migrated to live EN/FR Redwood primitives. Custom account fields and localized
status values require owner validation; no automatic synchronization is claimed.
