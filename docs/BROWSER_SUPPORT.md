# Browser Support

RaccoDeck targets Chrome/Chromium through Manifest V3 and Firefox
through Manifest V2. Both are release qualification targets. They use separate
background, permission and side-panel integrations. A successful package build
is not proof that every feature works on every NetSuite page.

Before publishing a candidate, run static checks, the complete test suite,
the four build/package variants and real-browser smoke tests described in
`BROWSER_QUALIFICATION.md`. Browser evidence is tied to the tested build.

Current limitations: Firefox does not provide the Chromium tab-grouping
feature; individual features may require optional permissions or verified
NetSuite component profiles. Native panel opening, updates, page-context
operations and authenticated Classic/Redwood/Next UAT are separate scenarios,
not implied by the extension-page smoke suite. Safari is not a release target.
