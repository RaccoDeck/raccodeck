# SuiteScript File Search

SuiteScript File Search searches only SuiteScript source text already visible in
the exact current NetSuite page. It does not crawl the File Cabinet, fetch raw
media URLs, open files, or execute or save code.

## Safety and completeness contract

- The page must remain the exact authenticated, same-origin HTTPS NetSuite
  `/app/*.nl` target. Login, Notice, permission, error, expired-session, and
  stale targets are rejected.
- A snapshot examines at most 1,000 DOM candidates and retains at most 50 unique
  visible source blocks, 250,000 characters/10,000 lines per source, and
  1,000,000 characters overall.
- Searches accept at most 200 query characters and retain at most 5,000 matches;
  each exported context is capped at 1,000 characters and the table displays at
  most 300 rows. JSON includes explicit completeness metadata.
- Hidden ancestors, nested editor duplicates, and RaccoDeck-owned content are
  excluded. Sensitive assignments are redacted and embedded URLs sanitized in
  match contexts without changing the visible editor.
- CSV cells are formula-neutralized. Copy and refresh provide immediate
  accessible feedback, suppress overlap, use a bounded clipboard wait with a
  removable local selection fallback, and revalidate the exact target.
- Closing or disabling the feature aborts listeners, pending refreshes, and late
  UI updates. No native Save, Upload, Run, Execute, pagination, or file action is
  invoked.
