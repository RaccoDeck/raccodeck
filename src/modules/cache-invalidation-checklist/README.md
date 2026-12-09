# Cache Invalidation Checklist

`cache-invalidation-checklist` is a default-off, read-only Command Center module
for cache invalidation review workflows.

On strict HTTPS NetSuite cache administration pages, it inventories visible
cache-related headings, labels, native controls, and same-account links, then
renders a copyable checklist with captured/total counts and an explicit
truncation flag. Unrelated and NetSuite Notice pages fail closed. Same-account
links and the source URL are sanitized to remove volatile and sensitive
parameters.

Collection is bounded to 5,000 DOM candidates, 80 unique targets, and 2,000
characters per visible value. Hidden, sensitive, external-link, and
RaccoDeck-owned evidence is excluded.

The module does not select rows, click native NetSuite controls, clear caches,
submit invalidation jobs, refresh pages, call NetSuite APIs, or fetch hidden
metadata. Native cache operations remain manual NetSuite actions outside this
read-only helper.
