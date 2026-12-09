# Script Performance Analyser

Default-off browser navigation summary with optional header badge and Command
Center panel. It does not query NetSuite APM or profile individual scripts.

## Measurement provenance

The selected content document's Navigation Timing entry supplies request wait
(requestStart to responseStart), response transfer (responseStart to responseEnd),
post-response load (responseEnd to loadEventEnd) and total navigation duration.
Legacy Navigation Timing is a fallback source, not fabricated timing data.
Missing, reversed or incomplete intervals are null/unknown; valid zero-duration
phases remain zero. Request wait includes transport and server wait, not isolated
server CPU. Response transfer is not latency. Post-response load overlaps resource
loading and execution and is not individual script runtime.

The bar divides the three measured intervals by their own sum, not by the full
navigation duration. No minimum-width percentage is invented. Candidate script
and sublist counts are DOM observations, not proof of performance bottlenecks;
owned RaccoDeck markup is excluded and nested sublist containers count once.
Threshold hints are not health certification. SPA transitions can retain the
document's original navigation entry and are not separately timed.

## Validation and remaining debt

Classic, Redwood and Next are declared `needs-uat`. Browser timing fixtures and
embedded-document cleanup tests preserve implementation coverage without certifying
an authenticated account or native JET. The canonical definition stays experimental;
legacy catalog visibility and default-off activation are unchanged.

Manual summary copy is scoped and reports actual completion/failure. Fixtures
cover unavailable/zero/reversed timings and proportional chart segments. Native
account/browser provenance still needs separate qualification. Legacy badge/modal
styles and full live EN/FR rerendering remain migration debt. No support promotion
or runtime budget qualification is implied by this correction.
