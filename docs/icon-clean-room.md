# Native icon clean-room boundary

RaccoDeck may observe SVG sprites already loaded by the active NetSuite page
solely to interoperate with that session. The validated, geometry-only result
is cached in `browser.storage.local`; it contains no hostname, account, role,
URL, query string, or credentials.

Oracle/NetSuite sprite geometry is not committed to this repository, exposed
as a web-accessible resource, or redistributed. A scan failure never replaces
the last accepted local cache and falls back to the bundled Lucide-style
declarative icons. Redistribution requires an explicit applicable licence.
