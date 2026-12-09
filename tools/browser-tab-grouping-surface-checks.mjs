// Installed Firefox refusal checks. Only called in the smoke driver's disposable
// unauthenticated profile; no native grouping or optional grant is requested.
import assert from 'node:assert/strict';

export async function assertUnsupportedTabGroupingSurfaces(harness, language, messages, waitFor) {
  assert(messages.tabRepairUnsupported?.message, 'Packaged unavailable explanation is missing.');
  const before = await harness.evaluate(async () =>
    (globalThis.browser ?? chrome).storage.local.get(['featureToggles', 'featureSettings', 'uiLanguagePreference']));
  const imported = {
    featureToggles: { ...before.featureToggles, 'tab-grouping': true },
    featureSettings: { ...before.featureSettings, 'tab-grouping': {
      ...before.featureSettings?.['tab-grouping'], detachNonNetSuiteTabs: false,
    } },
  };
  try {
    await harness.evaluate(async (settings) => { await (globalThis.browser ?? chrome).storage.local.set(settings); },
      { ...imported, uiLanguagePreference: language });
    await harness.navigate(`${harness.baseUrl}/popup.html`);
    await waitFor(() => harness.evaluate((expected) => {
      const button = document.querySelector('[data-testid="popup-tab-group-repair"]');
      return document.documentElement.lang === expected.language && button?.disabled
        && button.title === expected.reason && button.getAttribute('aria-label') === expected.reason;
    }, { language, reason: messages.tabRepairUnsupported.message }), 'Popup did not explain Firefox unavailability.');
    // A disabled native control must not launch the panel, even when clicked
    // through HTMLElement.click(). Handler-level guards have separate unit tests.
    await harness.evaluate(() => document.querySelector('[data-testid="popup-tab-group-repair"]').click());
    assert.equal(await harness.evaluate(() => Boolean(document.querySelector('[data-testid="popup-tab-group-repair-panel"]'))), false);
    await harness.resize(480, 720);
    await harness.screenshot(`tab-grouping-popup-unavailable-${language}.png`);

    await harness.navigate(`${harness.baseUrl}/options.html#modules`);
    await waitFor(() => harness.evaluate(() => Boolean(document.querySelector('[data-testid="options-feature-tab-grouping"]'))), 'Options did not render Tab Grouping.');
    await harness.click('[data-testid="options-feature-tab-grouping"] > summary');
    await waitFor(() => harness.evaluate((reason) => {
      const panel = document.querySelector('[data-testid="tab-grouping-repair-panel"]');
      return panel?.querySelector('.nsp-row-status')?.textContent === reason
        && panel.querySelector('[data-testid="options-tab-repair-scan"]')?.disabled
        && panel.querySelector('[data-testid="options-tab-repair-run"]')?.disabled;
    }, messages.tabRepairUnsupported.message), 'Options did not keep unsupported repair disabled.');
    assert.equal(await harness.evaluate(() => document.querySelector('[data-testid="options-feature-toggle-tab-grouping"]')?.getAttribute('aria-checked')), 'true',
      'Unsupported browser must not erase the imported explicit preference.');
    await harness.evaluate(() => {
      document.querySelector('[data-testid="options-tab-repair-scan"]').click();
      document.querySelector('[data-testid="options-tab-repair-run"]').click();
    });
    assert.equal(await harness.evaluate(() => Boolean(document.querySelector('[data-testid="tab-grouping-repair-summary"]'))), false);
    assert.deepEqual(await harness.evaluate(async () =>
      (globalThis.browser ?? chrome).storage.local.get(['featureToggles', 'featureSettings'])), imported,
    'Unavailable repair controls must preserve both imported toggles and policy settings.');
    await harness.resize(1024, 720);
    await harness.evaluate(() => document.querySelector('[data-testid="tab-grouping-repair-panel"]').scrollIntoView({ block: 'center' }));
    await harness.screenshot(`tab-grouping-options-unavailable-${language}.png`);
  } finally {
    // Restore only the three explicitly seeded keys, including original absence.
    await harness.evaluate(async (original) => {
      const storage = (globalThis.browser ?? chrome).storage.local;
      await storage.set(original);
      const absent = ['featureToggles', 'featureSettings', 'uiLanguagePreference']
        .filter((key) => !Object.prototype.hasOwnProperty.call(original, key));
      if (absent.length) await storage.remove(absent);
    }, before);
    await harness.resize(1440, 1000);
  }
}
