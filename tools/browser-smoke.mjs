// Real packaged-extension smoke tests on isolated profiles. Never opens a NetSuite account.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';
import { parseBrowserSmokeArguments } from './qualified-output-root.mjs';
import { assertOptionsCatalogOrder } from './browser-options-catalog-checks.mjs';
import { assertUnsupportedTabGroupingSurfaces } from './browser-tab-grouping-surface-checks.mjs';
import { initializeOwnedBrowserContext } from './browser-context-initialization.mjs';
import { closeOwnedFirefoxDriver } from './browser-firefox-cleanup.mjs';
import { completeBrowserSmokeRun } from './browser-smoke-finalization.mjs';

const root = process.cwd();
const smokeArguments = parseBrowserSmokeArguments(process.argv.slice(2), root);
const browserName = smokeArguments.browser;
const buildProfile = smokeArguments.profile;
const build = smokeArguments.buildDirectory;
const reportDirectory = smokeArguments.reportDirectory;
const french = JSON.parse(readFileSync(join(build, '_locales/fr/messages.json'), 'utf8'));
const english = JSON.parse(readFileSync(join(build, '_locales/en/messages.json'), 'utf8'));
mkdirSync(reportDirectory, { recursive: true });
const buildIdentity = JSON.parse(readFileSync(join(build, 'raccodeck-build.json'), 'utf8'));
assert.equal(buildIdentity.browser, browserName);
assert.equal(buildIdentity.mode, buildProfile);
assert.equal(buildIdentity.featureDefaults === undefined ? 'manifest' : buildIdentity.featureDefaults,
  smokeArguments.featureDefaults, 'Wrong feature-defaults build variant.');
const matchesWorkingTree = buildIdentity.sourceFingerprint === sourceFingerprint(root);
if (smokeArguments.requireCurrent) assert(matchesWorkingTree, 'Build is stale. Rebuild before recording current-source evidence.');
const fixturePaths = ['tools/browser-smoke.mjs', 'tools/browser-options-catalog-checks.mjs',
  'tools/browser-tab-grouping-surface-checks.mjs', 'tools/qualified-output-root.mjs', 'tools/qualification-fingerprint.mjs',
  'tools/browser-context-initialization.mjs', 'tools/browser-firefox-cleanup.mjs', 'tools/browser-smoke-finalization.mjs'];
const report = { schemaVersion: 1, browser: browserName, browserVersion: '', buildProfile, featureDefaults: smokeArguments.featureDefaults, environment: 'browser-fixture',
  pageProfile: 'extension-surfaces', matchesWorkingTree, sourceFingerprint: buildIdentity.sourceFingerprint, bundleFingerprint: fingerprintPaths(build, ['.']),
  fixtureFingerprint: fingerprintPaths(root, fixturePaths),
  startedAt: new Date().toISOString(), checks: [], limitations: ['No authenticated NetSuite UAT.', 'Opening sidepanel.html does not qualify the native browser sidebar.', 'No update, host-page operation, optional permission prompt or combined-module qualification.'] };
let harness;
let primaryFailure;
let failureOccurred = false;

async function waitFor(predicate, message) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (await predicate()) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
  }
  throw new Error(message);
}

async function startChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'nsp-chrome-qualification-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
    viewport: { width: 1440, height: 1000 }, args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`] });
  return initializeOwnedBrowserContext(context, async (_ownedContext, close) => {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 20000 });
    const origin = new URL(worker.url());
    const baseUrl = `${origin.protocol}//${origin.host}`;
    const page = await context.newPage();
    report.browserVersion = await page.evaluate(() => navigator.userAgent);
    return { baseUrl, navigate: (url) => page.goto(url), evaluate: (fn, arg) => page.evaluate(fn, arg),
      click: (selector) => page.locator(selector).click(),
      select: (selector, value) => page.locator(selector).selectOption(value),
      fill: (selector, value) => page.locator(selector).fill(value),
      resize: (width, height) => page.setViewportSize({ width, height }),
      screenshot: (name) => page.screenshot({ path: join(reportDirectory, name), fullPage: false }),
      close };
  }, () => rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
}

async function startFirefox() {
  const options = new firefox.Options().addArguments('-headless');
  // Required solely to read the temporary add-on origin in this anonymous profile.
  const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).setFirefoxService(service).build();
  try {
    const addonId = await driver.installAddon(build, true);
    await driver.setContext(firefox.Context.CHROME);
    const uuid = await driver.executeScript('return JSON.parse(Services.prefs.getStringPref("extensions.webextensions.uuids"))[arguments[0]];', addonId);
    await driver.setContext(firefox.Context.CONTENT);
    assert(uuid, 'Firefox did not assign an extension origin.');
    report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
    await driver.manage().window().setRect({ width: 1440, height: 1000 });
    return { baseUrl: `moz-extension://${uuid}`, navigate: (url) => driver.get(url),
      evaluate: (fn, arg) => driver.executeScript(fn, arg),
      click: (selector) => driver.findElement(By.css(selector)).click(),
      select: async (selector, value) => {
        const select = await driver.findElement(By.css(selector));
        await select.findElement(By.css(`option[value="${value}"]`)).click();
      },
      fill: async (selector, value) => {
        const input = await driver.findElement(By.css(selector));
        // WebDriver clear blurs the control in Firefox and can submit an
        // intermediate empty value. Replace via real keys without losing focus.
        const modifier = process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL;
        await input.click(); // WebElement click also scrolls a long Options page.
        await driver.actions().keyDown(modifier).sendKeys('a').keyUp(modifier)
          .sendKeys(value || Key.BACK_SPACE).perform();
      },
      resize: (width, height) => driver.manage().window().setRect({ width, height }),
      screenshot: async (name) => writeFileSync(join(reportDirectory, name), await driver.takeScreenshot(), 'base64'),
      close: () => closeOwnedFirefoxDriver(driver) };
  } catch (error) { await driver.quit(); throw error; }
}

async function check(name, run) {
  const started = performance.now();
  try {
    await run();
    report.checks.push({ name, result: 'passed', durationMs: Math.round(performance.now() - started) });
    console.log(`PASS ${browserName}: ${name}`);
  } catch (error) {
    report.checks.push({ name, result: 'failed', message: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

async function assertAllFeaturesOff() {
  await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('[data-testid="options-feature-toggle-field-maxlength-counter"]'))),
    'Feature controls did not render.');
  // Controls render before the asynchronous preference read is verified.
  await waitFor(() => harness.evaluate(() => document.querySelectorAll('.nsp-metric strong')[1]?.textContent === '0'),
    'Verified all-off preference count did not settle.');
  assert.equal(await harness.evaluate(() => document.querySelectorAll('.nsp-metric strong')[1]?.textContent), '0');
  assert.equal(await harness.evaluate(() => document.querySelectorAll('[data-testid^="options-feature-toggle-"][aria-checked="true"]').length), 0);
  assert.equal(await harness.evaluate(async () => {
    const { featureToggles = {} } = await (globalThis.browser ?? chrome).storage.local.get('featureToggles');
    return Object.values(featureToggles).some((value) => value === true);
  }), false);
}

try {
  await check('temporary installation and startup', async () => { harness = await (browserName === 'chrome' ? startChrome() : startFirefox()); });
  await check('options renders with automatic locale', async () => {
    await harness.navigate(`${harness.baseUrl}/options.html#modules`);
    await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('#nsp-ui-language') && document.querySelector('h1')?.textContent?.trim())), 'Options did not render.');
    assert.equal(await harness.evaluate(() => chrome.runtime.getManifest().name), 'RaccoDeck');
    assert((await harness.evaluate(() => document.title)).includes('RaccoDeck'));
    assert.equal(await harness.evaluate(() => document.querySelector('#nsp-ui-language').value), 'auto');
  });
  if (smokeArguments.featureDefaults === 'off') {
    await check('portable fresh installation has zero enabled features', assertAllFeaturesOff);
    await check('portable all-off state survives reload without seeding preferences', async () => {
      await harness.navigate(`${harness.baseUrl}/options.html#modules`);
      await assertAllFeaturesOff();
    });
  }
  let englishCatalogOrder;
  let activationBeforeLocale;
  await check('English catalogue groups and names are alphabetical without omissions', async () => {
    await harness.select('#nsp-ui-language', 'en');
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'en' && !document.querySelector('#nsp-ui-language').disabled), 'English locale did not settle.');
    englishCatalogOrder = await assertOptionsCatalogOrder(harness, 'en', english);
    activationBeforeLocale = await harness.evaluate(() => Object.fromEntries(
      Array.from(document.querySelectorAll('[data-testid^="options-feature-toggle-"]'), (control) =>
        [control.getAttribute('data-testid'), control.getAttribute('aria-checked')]),
    ));
    await harness.screenshot('options-catalog-en.png');
  });
  await check('external locale reorder preserves open settings, focus and unsaved draft', async () => {
    await harness.click('[data-testid="options-feature-fixed-sublist-headers"] > summary');
    const input = '[data-testid="options-setting-fixed-sublist-headers-navigationPixelHeight"]';
    await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('[data-testid="options-setting-fixed-sublist-headers-navigationPixelHeight"]'))), 'Settings did not open.');
    const before = await harness.evaluate(async () => JSON.stringify((await (globalThis.browser ?? chrome).storage.local.get('featureSettings')).featureSettings ?? {}));
    await harness.fill(input, '28');
    assert.equal(await harness.evaluate(() => document.querySelector('[data-testid="options-setting-fixed-sublist-headers-navigationPixelHeight"]').value), '28',
      'The driver must enter a draft before testing locale preservation.');
    assert.equal(await harness.evaluate(async () => JSON.stringify((await (globalThis.browser ?? chrome).storage.local.get('featureSettings')).featureSettings ?? {})), before,
      'Entering the test draft must not blur or save it.');
    await harness.evaluate(async () => {
      document.activeElement.setAttribute('data-nsp-smoke-retained-draft', '1');
      // Simulate a preference change from another extension surface in this
      // anonymous profile, without moving keyboard focus to the language select.
      await (globalThis.browser ?? chrome).storage.local.set({ uiLanguagePreference: 'fr' });
    });
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'fr'), 'External locale did not settle.');
    assert.deepEqual(await harness.evaluate(() => {
      const input = document.querySelector('[data-nsp-smoke-retained-draft="1"]');
      return { focused: document.activeElement === input, open: input?.closest('.nsp-feature-row').open, value: input?.value };
    }), { focused: true, open: true, value: '28' });
    assert.equal(await harness.evaluate(async () => JSON.stringify((await (globalThis.browser ?? chrome).storage.local.get('featureSettings')).featureSettings ?? {})), before,
      'Locale reorder must not commit an unsent setting.');
    await harness.evaluate(async () => { await (globalThis.browser ?? chrome).storage.local.set({ uiLanguagePreference: 'en' }); });
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'en'), 'English reset did not settle.');
    // Reload this test surface to discard the unsent draft, never press Enter.
    await harness.navigate(`${harness.baseUrl}/options.html#modules`);
    await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('.nsp-tools input[type="search"]'))), 'Options did not reopen.');
  });
  await check('French selection preserves the current surface', async () => {
    await harness.fill('.nsp-tools input[type="search"]', 'preview');
    await harness.evaluate(() => { document.querySelector('main').setAttribute('data-nsp-smoke-retained', '1'); });
    await harness.select('#nsp-ui-language', 'fr');
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'fr' && !document.querySelector('#nsp-ui-language').disabled), 'French locale did not settle.');
    assert.equal(await harness.evaluate(() => document.querySelector('main')?.getAttribute('data-nsp-smoke-retained') === '1'), true);
    assert.equal(await harness.evaluate(() => document.querySelector('#nsp-ui-language').value), 'fr');
    assert.equal(await harness.evaluate(() => document.querySelector('.nsp-tools input[type="search"]').value), 'preview');
    assert.equal(await harness.evaluate(() => document.querySelector('#nsp-ui-language option[value="auto"]').textContent), french.uiLanguageAuto.message);
    assert((await harness.evaluate(() => document.querySelector('#nsp-ui-language').closest('label').textContent)).includes(french.uiLanguageLabel.message));
    assert.equal(await harness.evaluate(() => document.querySelector('#options-bulk-toggle-title').textContent), french.optionsBulkTitle.message);
    assert.equal(await harness.evaluate(() => getComputedStyle(document.querySelector('.nsp-language-control .nsp-rds-field-label')).color), 'rgb(255, 255, 255)');
    await harness.fill('.nsp-tools input[type="search"]', '');
    await harness.screenshot('options-fr.png');
  });
  await check('French catalogue reorders translated names and preserves activation', async () => {
    const frenchOrder = await assertOptionsCatalogOrder(harness, 'fr', french);
    assert.notDeepEqual(frenchOrder, englishCatalogOrder);
    assert.deepEqual(new Set(frenchOrder), new Set(englishCatalogOrder));
    assert.deepEqual(await harness.evaluate(() => Object.fromEntries(
      Array.from(document.querySelectorAll('[data-testid^="options-feature-toggle-"]'), (control) =>
        [control.getAttribute('data-testid'), control.getAttribute('aria-checked')]),
    )), activationBeforeLocale);
    await harness.resize(1024, 720);
    assert.equal(await harness.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true,
      'Catalogue overflows the laptop viewport horizontally.');
    await harness.screenshot('options-catalog-fr-laptop.png');
    await harness.resize(1440, 1000);
  });
  await check('French preference survives reload', async () => {
    await harness.navigate(`${harness.baseUrl}/options.html#modules`);
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'fr' && document.querySelector('#nsp-ui-language')?.value === 'fr'), 'Preference was not persisted.');
  });
  for (const surface of ['popup', 'sidepanel', 'showcase']) {
    await check(`${surface} renders in French`, async () => {
      await harness.navigate(`${harness.baseUrl}/${surface}.html`);
      await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'fr' && Boolean(document.querySelector('#root')?.textContent?.trim())), `${surface} did not render in French.`);
      assert((await harness.evaluate(() => document.title)).includes('RaccoDeck'));
      if (surface === 'popup') {
        const footer = await harness.evaluate(() => document.querySelector('.nsp-popup-footer').textContent);
        assert(footer.includes(french.popupLauncherCountOther.message.replace('{count}', '').trim()), 'Popup launcher count is not translated.');
      }
      await harness.screenshot(`${surface}-fr.png`);
    });
  }
  await check('English selection and reload', async () => {
    await harness.navigate(`${harness.baseUrl}/options.html`);
    await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('#nsp-ui-language'))), 'Options did not render.');
    await harness.select('#nsp-ui-language', 'en');
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'en'), 'English locale did not settle.');
    await harness.navigate(`${harness.baseUrl}/popup.html`);
    await waitFor(() => harness.evaluate(() => document.documentElement.lang === 'en' && Boolean(document.querySelector('#root')?.textContent?.trim())), 'Popup did not retain English.');
  });
  if (smokeArguments.featureDefaults === 'off') {
    await check('portable explicit feature choice survives reload and can be disabled again', async () => {
      await harness.navigate(`${harness.baseUrl}/options.html#modules`);
      await assertAllFeaturesOff();
      const selector = '[data-testid="options-feature-toggle-field-maxlength-counter"]';
      await harness.click(selector);
      await waitFor(() => harness.evaluate(() => document.querySelector('[data-testid="options-feature-toggle-field-maxlength-counter"]')?.getAttribute('aria-checked') === 'true'),
        'Explicit feature choice did not activate.');
      assert.equal(await harness.evaluate(async () => (await (globalThis.browser ?? chrome).storage.local.get('featureToggles')).featureToggles?.['field-maxlength-counter']), true);
      await harness.navigate(`${harness.baseUrl}/options.html#modules`);
      await waitFor(() => harness.evaluate(() => document.querySelector('[data-testid="options-feature-toggle-field-maxlength-counter"]')?.getAttribute('aria-checked') === 'true'),
        'Explicit feature choice did not survive reload.');
      await waitFor(() => harness.evaluate(() => document.querySelectorAll('.nsp-metric strong')[1]?.textContent === '1'),
        'Verified explicit preference count did not settle.');
      assert.equal(await harness.evaluate(() => document.querySelectorAll('.nsp-metric strong')[1]?.textContent), '1');
      await harness.click(selector);
      await waitFor(() => harness.evaluate(() => document.querySelector('[data-testid="options-feature-toggle-field-maxlength-counter"]')?.getAttribute('aria-checked') === 'false'),
        'Explicit feature choice did not disable.');
      await assertAllFeaturesOff();
      await harness.screenshot('options-portable-off-en.png');
    });
  }
  if (browserName === 'firefox') {
    for (const [language, messages] of [['en', english], ['fr', french]]) {
      await check(`unsupported Tab Grouping preserves imported preferences in ${language}`, async () => {
        await assertUnsupportedTabGroupingSurfaces(harness, language, messages, waitFor);
      });
    }
  }
  assert.equal(fingerprintPaths(build, ['.']), report.bundleFingerprint, 'Build changed during installed qualification.');
  assert.equal(fingerprintPaths(root, fixturePaths), report.fixtureFingerprint, 'Smoke fixture changed during qualification.');
  if (smokeArguments.requireCurrent) assert.equal(sourceFingerprint(root), report.sourceFingerprint, 'Sources changed during installed qualification.');
  report.result = 'passed';
} catch (error) {
  primaryFailure = error;
  failureOccurred = true;
} finally {
  await completeBrowserSmokeRun({
    report,
    primaryFailure,
    failureOccurred,
    harness,
    writeReport: () => writeFile(join(reportDirectory, 'smoke.json'), `${JSON.stringify(report, null, 2)}\n`),
    logError: (message) => console.error(message),
    setExitCode: (code) => { process.exitCode = code; },
  });
}
