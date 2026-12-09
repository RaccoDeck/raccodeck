# Script Notes Formatter

Script Notes Formatter adds an expandable, read-only JSON view inside visible
NetSuite script-note and execution-log cells. The original cell text remains in
the DOM and is restored unchanged when the feature is disabled.

## Safety and completeness contract

- The current page must remain the exact authenticated, same-origin HTTPS
  NetSuite `/app/*.nl` target supplied by the feature lifecycle.
- Login, Notice, permission, error, and expired-session pages are rejected.
- Only visible log-context candidates are considered. Hidden ancestors,
  RaccoDeck-owned content, editable controls, and nested duplicate candidates
  are excluded.
- A pass examines at most 1,000 candidate elements and formats at most 100 JSON
  objects or arrays. Each source is capped at 12,000 characters, 2,000 JSON
  nodes, and 20 levels of nesting.
- Sensitive-looking keys are redacted and URLs embedded in strings are
  sanitized before rendering or copying.
- Raw log values render as text only; markup, SVG and resource URLs never
  create elements in the Raw view.
- Copy has immediate accessible progress, duplicate-click prevention, a bounded
  clipboard wait, a selection fallback, target revalidation, and visible errors.
- Newly loaded visible rows are formatted through the lifecycle-owned observer.
  Cleanup disconnects observation and removes every RaccoDeck detail without
  replacing, editing, filtering, refreshing, or paginating native log content.
