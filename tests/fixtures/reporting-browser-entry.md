# Reporting browser source fixture

Import initializeReportingFixture and reportingFixture from
tests/fixtures/reporting-browser-entry.ts into the existing browser driver entry.
Call await initializeReportingFixture(), then await reportingFixture.mount(kind).
Supported kinds: quick-finder, integration, soap.

The bundler must replace these dependencies exactly as in the field-ID fixture:

- wxt/browser: only i18n.getMessage returning "" and getUILanguage returning "en-US".
- ui-language-preference: read => auto, set => resolved, subscribe => noop disposer.
- ui-kit/workbench: openWorkbench noop.
- page-bridge/page-bridge: runReadOnlySuiteQl delegates to
  window.reportingFixture.query(query). This is an explicit SuiteQL execution mock.
  The real read-only SQL validator still validates each query.

initializeReportingFixture replaces window.fetch with a fully intercepting fixture:
unknown targets throw; nothing is forwarded. It also mocks resolving/rejecting
clipboard writes. Reload the fixture page before running unrelated network tests.

Quick Finder: input data-testid=quick-finder-search; Search button
data-testid=quick-finder-search-button. One script result is expected after Search.
Integration: select data-testid=integration-report-id prefilled 42; button
data-testid=integration-report-load. Two SOAP rows are expected; other machines
return explicitly headed, recognized empty tables. A synthetic inert native Document
and its adapter provide the integration context; the UI remains on localhost.
The row eye buttons have translated accessible
names. Select a row, then click data-testid=integration-payload-load to load a
detail HTML response followed by its raw XML payload.
SOAP: data-testid=soap-copy-btn, soap-copy-status, soap-close-btn in the shared
overlay host's open ShadowRoot.

reportingFixture.find(selector) searches through open ShadowRoots.
reportingFixture.state() reports visible row counts, statuses, payload, locale,
and SOAP overlay count. reportingFixture.calls() exposes synthetic request/copy
counts and abortedRequests. API helpers: language(en|fr), network(success|partial|error|defer),
clipboard(resolve|reject), release(), clearCalls(), close().
Language changes preserve the exact focused input/button node. For keyboard or
mouse checks, use the real controls or their bounding rectangles rather than
claiming a programmatic fixture click is a trusted user gesture.

Partial network mode makes non-script SuiteQL categories fail and SOAP pagination
page 1 return HTTP 403. Defer mode stalls requests until release(); close before
release verifies removal and absence of subsequent requests/late output. Assert
abortedRequests before release as well to prove actual transport cancellation;
removing the DOM alone does not prove the request was aborted.

Evidence must identify this as a browser-source fixture and record the current
source/fixture fingerprints. It does not prove installation, native clipboard
permissions, real SuiteQL schemas, authenticated account access or live
Classic/Redwood/Next compatibility. Workbench placement and locale persistence
are mocked; actual panel renderers, UI kit, payload validation and dictionaries
are exercised.
