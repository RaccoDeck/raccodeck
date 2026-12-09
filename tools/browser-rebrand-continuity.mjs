// Two-phase, actual-build upgrade fixture. Never uses an owner browser profile.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium } from '@playwright/test';

const phase = process.argv[2];
assert(['before', 'after'].includes(phase), 'Use before|after.');
const root = process.cwd();
const reportDirectory = resolve(root, '.local/qualification/rebrand-continuity');
const statePath = join(reportDirectory, 'baseline.json');
mkdirSync(reportDirectory, { recursive: true });
const profile = join(reportDirectory, 'disposable-profile');
const baseline = phase === 'after' ? JSON.parse(readFileSync(statePath, 'utf8')) : undefined;
if (phase === 'before') assert(!existsSync(statePath), 'Preserve the existing upgrade baseline.');
const loadPath = baseline?.loadPath ?? resolve(root, '.output/chrome-mv3');
const sample = {
  featureToggles: { 'copy-record-id': false, 'tab-grouping': false },
  featureSettings: { 'copy-record-id': { rebrandFixture: 'retained' } },
  nspSavedSearchTemplates: [],
  nsp_record_tab_presets: [],
  raccodeckUpgradeFixture: { marker: 'synthetic-only', version: 1 },
};
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, proxy: { server: 'http://127.0.0.1:9' },
    args: [`--disable-extensions-except=${loadPath}`, `--load-extension=${loadPath}`,
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'],
  });
  await context.route(/^https?:\/\//, (route) => route.abort('blockedbyclient'));
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 20000 });
  const identity = await worker.evaluate(() => ({ id: chrome.runtime.id, name: chrome.runtime.getManifest().name }));
  if (phase === 'before') {
    assert.equal(identity.name, 'NetSuite PowerToys');
    await worker.evaluate((values) => chrome.storage.local.set(values), sample);
    writeFileSync(statePath, JSON.stringify({ loadPath, identity, sample, recordedAt: new Date().toISOString() }, null, 2));
  } else {
    assert.equal(identity.id, baseline.identity.id, 'The unpacked extension ID changed.');
    assert.equal(identity.name, 'RaccoDeck');
    const persisted = await worker.evaluate((keys) => chrome.storage.local.get(keys), Object.keys(baseline.sample));
    assert.deepEqual(persisted, baseline.sample, 'Existing extension settings were lost or changed.');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${identity.id}/options.html`);
    await page.locator('#nsp-ui-language').waitFor();
    assert((await page.title()).includes('RaccoDeck'));
    await page.screenshot({ path: join(reportDirectory, 'upgraded-options.png') });
    writeFileSync(join(reportDirectory, 'report.json'), JSON.stringify({
      result: 'passed', identity, oldIdentity: baseline.identity, loadPath,
      retainedKeys: Object.keys(baseline.sample), completedAt: new Date().toISOString(),
      limitations: ['Disposable Chromium profile; no authenticated NetSuite UAT.',
        'An existing load path must remain available; no remove/reinstall or store update was tested.'],
    }, null, 2));
  }
  console.log(`PASS rebrand ${phase}: ${identity.name}, ID ${identity.id}`);
} finally { await context?.close(); }
