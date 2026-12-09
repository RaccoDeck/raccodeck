# Browser qualification

## What is executable today

`npm run package:check` builds and packages Chrome MV3 and Firefox MV2 in production and internal-staging profiles. Builds carry `raccodeck-build.json`: version, browser, profile and SHA-256 source fingerprint. Source changes during a build invalidate the build identity. Source projections are checked before every qualified build.

After `npx playwright install chromium`, run:

```text
npm run test:browser:chrome
npm run test:browser:firefox
npm run test:browser:chrome -- --profile internal-staging
npm run test:browser:firefox -- --profile internal-staging
```

The suite installs the actual build into an isolated anonymous browser profile. It verifies initial Options rendering, automatic preference, French selection without replacing the root surface or losing a typed search, translated language controls and Popup counts, persistence across reload, Popup/Side Panel document/Showcase rendering and returning to English. It writes screenshots and a report under `.local/qualification/`, with actual browser version and exact source/bundle fingerprints. It never opens a NetSuite account. Unit tests additionally verify retention of active Workbench panels.

Chrome uses Playwright's Chromium-channel Chrome for Testing distribution; Firefox uses the installed Mozilla Firefox and Selenium Manager's geckodriver. Firefox's temporary profile alone is automated. The driver allows chrome-context access only to retrieve the temporary extension origin, then returns to content context. No personal browser profile is read or reused.

The manually triggered milestone qualification workflow performs these four checks against the same output trees used for ZIP packaging. Failed browser checks prevent publication of the package artifact; diagnostic artifacts remain available. A successful build alone is never called browser qualification.

## What these checks do not prove

They do not validate authenticated NetSuite behavior, native browser side-panel opening, optional permission prompts, host page operations, upgrade migrations, component virtualization or interactions among all enabled modules. Opening `sidepanel.html` verifies that document, not the native panel API. These scenarios require additional browser fixtures or the approved NetSuite UAT procedure.

`src/platform/qualification/evidence.ts` distinguishes unit fixtures, browser fixtures and NetSuite UAT. A proof only qualifies its exact feature, browser, page profile, scenario, environment and tested source/bundle. The latest matching failure supersedes an older pass. Empty matrices and Chrome-only proofs do not qualify Firefox.

Never promote a feature to stable from its legacy `browserSupport` or `uiSupport` declaration alone. Publish limitations until the required evidence and reviewed owners exist.

## References

- [Playwright extension testing](https://playwright.dev/docs/chrome-extensions)
- [Mozilla geckodriver flags](https://firefox-source-docs.mozilla.org/testing/geckodriver/Flags.html)
- [Selenium Firefox anonymous profiles](https://www.selenium.dev/selenium/docs/api/javascript/module-selenium-webdriver_firefox.html)
