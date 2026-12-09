# Recent NetSuite Pages

Experimental, default-off export tool. The recent-link strip uses the existing bounded local history across sessions and accounts. It is not a chronological session journey: repeat visits are deduplicated and sorted by most recent visit. No new session tracking or telemetry is introduced.

The shared collection-storage executor retains the existing schema and limits. Clear is explicit; it does not immediately re-record the current page. Search filters only displayed entries. Copy reports success after completion and failures stay visible. Markdown export escapes link labels and delimiters; native titles and account identifiers are not translated.

The Command Center uses Redwood/SVG primitives, visible search labels, live status, lifetime guards and EN/FR labels. Locale changes preserve input/focus. Disposing or replacing a panel suppresses late read/clear/clipboard UI updates; an already-dispatched local storage mutation is not undone.

The local history can contain business titles/URLs. Copying/exporting it is an explicit action, and users should review it before sharing. Existing storage normalization rejects unsafe/incoherent links.

the project owner is the sole confirmed project maintainer; historical authorship and reviewed responsibilities are not invented. Inspirations remain separate.

Validation: local storage executor and synthetic panel/route tests. Shell/browser declarations are needs-uat; no live account or chronological journey qualification claimed.

Collection replies use the native callback channel for recognized mutations,
including hosts that do not await a listener's returned Promise. Real dispatcher,
broker and client tests cover one mutation and one correlated response, failures
and channel closure. The existing schema, serialization and deadline are unchanged.
This repairs a proved delivery incompatibility; it does not establish the cause
of the reported native activation timeout or certify its resolution in NetSuite.
