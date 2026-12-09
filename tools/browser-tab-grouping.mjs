// Current source in a disposable MV3 fixture with REAL Chrome APIs.
// Not a qualified installed RaccoDeck build, Options activation or live NetSuite UAT.
// Only the designated browser driver may run this tool.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const root = process.cwd();
assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name, 'raccodeck', 'Run from the RaccoDeck project root.');
assert.equal(process.argv.length, 2, 'Usage: node tools/browser-tab-grouping.mjs');
const reportRoot = join(root, '.local/qualification/tab-grouping-source');
mkdirSync(reportRoot, { recursive: true });
const directory = mkdtempSync(join(reportRoot, 'run-'));
const extensionDirectory = join(directory, 'source-extension');
mkdirSync(extensionDirectory);
const profileDirectory = mkdtempSync(join(directory, 'disposable-profile-'));
const fixturePath = 'tests/browser-fixtures/tab-grouping.background.ts';
const origin = 'https://1234567.app.netsuite.com';
const fixtureUrl = (scenario) => `${origin}/app/common/list.nl?fixture=${scenario}`;
const popupIds = new Set();
let intercepted = 0;
const interceptedUrls = new Set();
let blocked = 0;
let context;
let worker;
let controller;
let enabled = false;
let failed = false;
const report = {
  schemaVersion: 1, featureId: 'tab-grouping', environment: 'browser-source-extension-fixture',
  browser: 'chromium', browserVersion: '', sourceFingerprint: sourceFingerprint(root),
  fixtureFingerprint: fingerprintPaths(root, ['tools/browser-tab-grouping.mjs', fixturePath]),
  startedAt: new Date().toISOString(), checks: [],
  limitations: [
    'Current source is bundled into a minimal disposable MV3 extension, not an installed production RaccoDeck artifact.',
    'Only wxt/browser is aliased to globalThis.chrome. Tab/window/group/storage APIs and the permission broker are real.',
    'tabGroups is granted at fixture installation. Options activation, optional prompts/revocation, background composition and restart recovery are not qualified.',
    'Synthetic NetSuite URLs receive local HTML. All other HTTP(S) traffic is blocked, with an unreachable loopback proxy as a second boundary. No authenticated account or NetSuite server is used.',
    'Headless Chromium exercises native window/group APIs, not popup visual appearance or Firefox. Negative checks cover the stated bounded observation intervals.',
  ],
};

const snapshot = () => worker.evaluate(() => globalThis.tabGroupingFixture.snapshot());
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
async function waitFor(predicate, message) {
  const end = Date.now() + 15_000;
  while (Date.now() < end) {
    const value = await snapshot();
    assert.deepEqual(value.errors, [], 'Unexpected source-worker rejection.');
    if (predicate(value)) return value;
    await pause(100);
  }
  throw new Error(`Timed out: ${message}`);
}
async function check(name, run) {
  try {
    const evidence = await run();
    report.checks.push({ name, result: 'passed', evidence });
    console.log(`PASS tab-grouping: ${name}`);
  } catch (error) {
    report.checks.push({ name, result: 'failed', message: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
async function createWindow(type, url) {
  const created = await worker.evaluate(async ({ type, url }) => {
    const result = await chrome.windows.create({ type, url, focused: true, width: 900, height: 650 });
    return { id: result.id, type: result.type, tabIds: result.tabs?.map((tab) => tab.id) ?? [] };
  }, { type, url });
  assert.equal(created.type, type);
  assert.equal(typeof created.id, 'number');
  assert(created.tabIds.length > 0);
  if (type === 'popup') popupIds.add(created.id);
  const urls = Array.isArray(url) ? url : [url];
  await waitFor((value) => urls.every((expectedUrl) => interceptedUrls.has(expectedUrl)
    && value.tabs.some((tab) => created.tabIds.includes(tab.id)
      && tab.url === expectedUrl && tab.status === 'complete')), 'intercepted synthetic navigation');
  return { ...created, tabId: created.tabIds[0] };
}
async function noNewGroups(groupIds, popup, observationMs = 1500) {
  const end = Date.now() + observationMs;
  do {
    const value = await snapshot();
    assert.deepEqual(value.errors, []);
    assert.deepEqual(value.groups.map((group) => group.id).sort((a, b) => a - b), [...groupIds].sort((a, b) => a - b));
    // The event ledger catches transient groups even if Chrome immediately removes them.
    assert.equal(value.events.filter((event) => event.kind === 'created').length, 2, 'A popup lifecycle created an extra group.');
    if (popup) {
      assert.equal(value.windows.find((window) => window.id === popup.id)?.type, 'popup');
      const tab = value.tabs.find((candidate) => candidate.id === popup.tabId);
      assert(tab, 'Popup tab disappeared.');
      assert.equal(tab.windowId, popup.id, 'Popup tab was moved to another window.');
      assert.equal(tab.groupId, -1, 'Popup tab must remain ungrouped.');
      assert.equal(value.groups.filter((group) => group.windowId === popup.id).length, 0);
    }
    await pause(100);
  } while (Date.now() < end);
}

try {
  await build({
    absWorkingDir: root, entryPoints: [fixturePath], outfile: join(extensionDirectory, 'background.js'),
    bundle: true, format: 'iife', platform: 'browser', target: 'chrome120', logLevel: 'warning',
    define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
    plugins: [{ name: 'native-chromium-api-only', setup(builder) {
      builder.onResolve({ filter: /^wxt\/browser$/ }, () => ({ path: 'native-chromium', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: 'export const browser = globalThis.chrome; export default browser;', loader: 'js',
      }));
    } }],
  });
  writeFileSync(join(extensionDirectory, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: 'RaccoDeck source-only tab grouping fixture', version: '0.0.0',
    permissions: ['storage', 'tabGroups'], host_permissions: [`${origin}/*`],
    background: { service_worker: 'background.js' },
  }, null, 2));
  writeFileSync(join(extensionDirectory, 'controller.html'), '<!doctype html><html lang="en"><title>Source fixture controller</title><p>Disposable fixture; no production UI.</p></html>');
  report.bundleFingerprint = fingerprintPaths(extensionDirectory, ['.']);
  assert.equal(sourceFingerprint(root), report.sourceFingerprint, 'Sources changed while bundling.');

  await check('isolated native APIs with blocked remote network', async () => {
    context = await chromium.launchPersistentContext(profileDirectory, {
      channel: 'chromium', headless: true, proxy: { server: 'http://127.0.0.1:9' },
      args: [`--disable-extensions-except=${extensionDirectory}`, `--load-extension=${extensionDirectory}`,
        '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'],
    });
    await context.route(/^https?:\/\//, async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === '/app/common/list.nl') {
        intercepted += 1;
        interceptedUrls.add(route.request().url());
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Synthetic NetSuite tab</title><p>Local fixture only; no NetSuite data or scripts.</p></html>' });
      } else { blocked += 1; await route.abort('blockedbyclient'); }
    });
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 20_000 });
    assert.equal(await worker.evaluate(() => globalThis.tabGroupingFixture?.protocol), 'nsp-tab-grouping-source-fixture-v1');
    report.browserVersion = await worker.evaluate(() => navigator.userAgent);
    assert.equal(await worker.evaluate(() => chrome.permissions.contains({ permissions: ['tabGroups'] })), true);
    controller = await context.newPage();
    await controller.goto(new URL('controller.html', worker.url()).href);
    assert.deepEqual((await snapshot()).groups, [], 'Disposable profile must start without groups.');
    return { nativePermissionGranted: true, initialGroups: 0 };
  });

  let normalA; let normalB; let groupA; let groupB;
  await check('normal windows group separately and a pre-existing popup remains ungrouped', async () => {
    normalA = await createWindow('normal', [fixtureUrl('normal-a-1'), fixtureUrl('normal-a-2')]);
    normalB = await createWindow('normal', fixtureUrl('normal-b-1'));
    const popup = await createWindow('popup', fixtureUrl('popup-before-enable'));
    enabled = true; await worker.evaluate(() => globalThis.tabGroupingFixture.enable());
    const value = await waitFor((current) => [...normalA.tabIds, normalB.tabId]
      .every((id) => current.tabs.find((tab) => tab.id === id)?.groupId >= 0), 'normal grouping');
    groupA = value.tabs.find((tab) => tab.id === normalA.tabId).groupId;
    groupB = value.tabs.find((tab) => tab.id === normalB.tabId).groupId;
    assert.notEqual(groupA, groupB);
    assert(normalA.tabIds.every((id) => value.tabs.find((tab) => tab.id === id).groupId === groupA));
    await noNewGroups([groupA, groupB], popup);
    await worker.evaluate((id) => chrome.windows.remove(id), popup.id);
    return { normalWindows: 2, nativeGroupsCreated: 2, popupGroupsCreated: 0, observationMs: 1500 };
  });
  await check('new normal tab reuses its existing native group', async () => {
    const tab = await worker.evaluate(({ windowId, url }) => chrome.tabs.create({ windowId, url, active: true }),
      { windowId: normalA.id, url: fixtureUrl('normal-a-added') });
    await waitFor((value) => value.tabs.find((candidate) => candidate.id === tab.id)?.groupId === groupA, 'normal group reuse');
    await noNewGroups([groupA, groupB], undefined, 500);
    return { reusedGroupId: groupA, newGroupEvents: 0 };
  });
  await check('real repair receiver refuses a stale preview without native effects', async () => {
    const before = await snapshot();
    const response = await controller.evaluate(() => chrome.runtime.sendMessage({
      type: 'nsp:tab-grouping-repair', source: 'nsp:options:tab-grouping-repair',
      action: 'repair', correlationId: 'nsp_tab_repair_fixture_stale_digest',
      detachNonNetSuiteTabs: false, expectedDigest: '0'.repeat(64),
    }));
    assert.equal(response.action, 'repair');
    assert.equal(response.correlationId, 'nsp_tab_repair_fixture_stale_digest');
    assert.equal(response.ok, false); assert.equal(response.outcome, 'refused');
    assert.equal(response.recoveryBlocked, false);
    assert.deepEqual(response.confirmed, { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 });
    const after = await snapshot();
    assert.deepEqual(after.groups, before.groups); assert.deepEqual(after.events, before.events);
    assert.deepEqual(after.tabs.map(({ id, groupId, windowId }) => ({ id, groupId, windowId })),
      before.tabs.map(({ id, groupId, windowId }) => ({ id, groupId, windowId })));
    return { actualRuntimeMessage: true, outcome: response.outcome, nativeGroupEventsAdded: 0 };
  });
  await check('real scan and no-op repair report owned groups without claiming mutations', async () => {
    const before = await snapshot();
    const scan = await controller.evaluate(() => chrome.runtime.sendMessage({
      type: 'nsp:tab-grouping-repair', source: 'nsp:options:tab-grouping-repair',
      action: 'scan', correlationId: 'nsp_tab_repair_fixture_scan_owned', detachNonNetSuiteTabs: false,
    }));
    assert.equal(scan.action, 'scan'); assert.equal(scan.ok, true);
    assert.equal(scan.correlationId, 'nsp_tab_repair_fixture_scan_owned');
    assert.equal(scan.recoveryBlocked, false); assert.match(scan.preview.digest, /^[a-f0-9]{64}$/);
    assert.equal(scan.preview.candidateGroups, 2); assert.equal(scan.preview.scannedTabs, 4);
    assert.equal(scan.preview.duplicateGroups, 0); assert.equal(scan.preview.fragmentedGroups, 0);
    const response = await controller.evaluate((digest) => chrome.runtime.sendMessage({
      type: 'nsp:tab-grouping-repair', source: 'nsp:options:tab-grouping-repair',
      action: 'repair', correlationId: 'nsp_tab_repair_fixture_noop',
      detachNonNetSuiteTabs: false, expectedDigest: digest,
    }), scan.preview.digest);
    assert.equal(response.action, 'repair'); assert.equal(response.ok, true);
    assert.equal(response.correlationId, 'nsp_tab_repair_fixture_noop');
    assert.equal(response.outcome, 'complete'); assert.equal(response.recoveryBlocked, false);
    assert.deepEqual(response.confirmed, { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 });
    assert.equal(response.preview.candidateGroups, 2);
    const after = await snapshot();
    assert.deepEqual(after.groups, before.groups); assert.deepEqual(after.events, before.events);
    assert.deepEqual(after.tabs.map(({ id, groupId, windowId }) => ({ id, groupId, windowId })),
      before.tabs.map(({ id, groupId, windowId }) => ({ id, groupId, windowId })));
    return { actualRuntimeMessage: true, candidateGroups: 2, scannedTabs: 4, confirmedMutations: 0 };
  });
  for (let cycle = 1; cycle <= 3; cycle += 1) {
    await check(`popup ${cycle}: open, activate, navigate, close`, async () => {
      const popup = await createWindow('popup', fixtureUrl(`popup-${cycle}`));
      await worker.evaluate(async ({ windowId, tabId, url }) => {
        await chrome.windows.update(windowId, { focused: true });
        await chrome.tabs.update(tabId, { active: true, url });
      }, { windowId: popup.id, tabId: popup.tabId, url: fixtureUrl(`popup-${cycle}-updated`) });
      const updatedUrl = fixtureUrl(`popup-${cycle}-updated`);
      await waitFor((value) => interceptedUrls.has(updatedUrl)
        && value.tabs.some((tab) => tab.id === popup.tabId && tab.url === updatedUrl
          && tab.status === 'complete'), 'intercepted popup navigation');
      await noNewGroups([groupA, groupB], popup);
      await worker.evaluate((id) => chrome.windows.remove(id), popup.id);
      await waitFor((value) => !value.windows.some((window) => window.id === popup.id), 'popup closure');
      await noNewGroups([groupA, groupB], undefined, 500);
      return { nativeWindowType: 'popup', newGroupEvents: 0, observationBeforeCloseMs: 1500, observationAfterCloseMs: 500 };
    });
  }
  await check('disable cleans owned groups and native events prove zero popup-created groups', async () => {
    await worker.evaluate(() => globalThis.tabGroupingFixture.disable()); enabled = false;
    const value = await waitFor((current) => current.groups.length === 0, 'owned-group cleanup');
    const created = value.events.filter((event) => event.kind === 'created');
    assert.equal(created.length, 2);
    assert.equal(created.filter((event) => popupIds.has(event.windowId)).length, 0);
    assert(value.tabs.filter((tab) => tab.windowId === normalA.id || tab.windowId === normalB.id).every((tab) => tab.groupId === -1));
    assert(intercepted >= 11, 'Synthetic navigations were not all intercepted.');
    report.nativeGroupEvents = value.events;
    return { nativeGroupsRemaining: 0, popupGroupsEverCreated: 0, observedPopupWindows: popupIds.size };
  });
  let personalGroup; let ownedGroup;
  await check('matching personal group is never adopted during enable or a new-tab event', async () => {
    // Native group creation here represents a user's group, deliberately absent
    // from the feature ledger. Matching title, color and account confer no claim.
    personalGroup = await worker.evaluate(async ({ windowId, tabIds }) => {
      const id = await chrome.tabs.group({ createProperties: { windowId }, tabIds });
      await chrome.tabGroups.update(id, { title: '1234567 - PROD', color: 'green' });
      return id;
    }, { windowId: normalA.id, tabIds: normalA.tabIds });
    enabled = true; await worker.evaluate(() => globalThis.tabGroupingFixture.enable());
    const newTab = await worker.evaluate(({ windowId, url }) => chrome.tabs.create({ windowId, url, active: true }),
      { windowId: normalA.id, url: fixtureUrl('new-next-to-personal') });
    const value = await waitFor((current) => current.tabs.some((tab) => tab.id === newTab.id && tab.groupId >= 0), 'separate owned group');
    ownedGroup = value.tabs.find((tab) => tab.id === newTab.id).groupId;
    assert.notEqual(ownedGroup, personalGroup, 'A personal matching group was adopted.');
    assert(normalA.tabIds.every((id) => value.tabs.find((tab) => tab.id === id)?.groupId === personalGroup));
    const personal = value.groups.find((group) => group.id === personalGroup);
    assert.equal(personal.title, '1234567 - PROD'); assert.equal(personal.color, 'green');
    return { personalTabsPreserved: normalA.tabIds.length, personalGroupId: personalGroup, distinctOwnedGroupId: ownedGroup };
  });
  await check('manually added tab remains personal when owned peers are disabled', async () => {
    const movedTabId = normalA.tabIds[0];
    await worker.evaluate(({ tabId, groupId }) => chrome.tabs.group({ tabIds: tabId, groupId }),
      { tabId: movedTabId, groupId: ownedGroup });
    const end = Date.now() + 1000;
    do {
      const value = await snapshot();
      assert.deepEqual(value.errors, []);
      assert.equal(value.tabs.find((tab) => tab.id === movedTabId)?.groupId, ownedGroup);
      await pause(100);
    } while (Date.now() < end);
    const beforeDisable = await snapshot();
    const ownedPeerIds = beforeDisable.tabs
      .filter((tab) => tab.groupId === ownedGroup && tab.id !== movedTabId)
      .map((tab) => tab.id);
    assert(ownedPeerIds.length > 0, 'The fixture must contain owned peers before disable.');
    await worker.evaluate(() => globalThis.tabGroupingFixture.disable()); enabled = false;
    const value = await snapshot();
    assert.deepEqual(value.errors, []);
    assert.equal(value.tabs.find((tab) => tab.id === movedTabId)?.groupId, ownedGroup,
      'Disable detached an unclaimed user-added tab.');
    assert.equal(value.tabs.find((tab) => tab.id === normalA.tabIds[1])?.groupId, personalGroup);
    assert.deepEqual(value.tabs.filter((tab) => tab.groupId === ownedGroup).map((tab) => tab.id), [movedTabId]);
    for (const id of ownedPeerIds) {
      const peer = value.tabs.find((tab) => tab.id === id);
      assert(peer, 'Disable must not close an owned peer.');
      assert.equal(peer.groupId, -1, 'Disable must ungroup owned peers, not move them into a personal group.');
      assert.equal(peer.windowId, normalA.id, 'Disable must preserve the owned peer window.');
    }
    assert.equal(value.groups.length, 2, 'Only the two user-retained groups should remain.');
    return { userAddedTabRetained: true, ownedPeersUngrouped: true, personalGroupsRemaining: 2 };
  });
  assert.equal(sourceFingerprint(root), report.sourceFingerprint, 'Sources changed during the run; evidence is stale.');
  assert.equal(fingerprintPaths(root, ['tools/browser-tab-grouping.mjs', fixturePath]), report.fixtureFingerprint, 'Fixture changed during the run.');
} catch (error) {
  failed = true; report.error = error instanceof Error ? error.message : String(error); console.error(report.error);
} finally {
  if (worker) {
    try { report.lastNativeSnapshot = await snapshot(); }
    catch (error) { report.snapshotError = String(error); }
  }
  report.popupWindowIds = [...popupIds];
  if (enabled && worker) {
    try { await worker.evaluate(() => globalThis.tabGroupingFixture.disable()); }
    catch (error) { failed = true; report.cleanupError = String(error); }
  }
  if (context) {
    try { await context.close(); }
    catch (error) { failed = true; report.browserCloseError = String(error); }
  }
  report.result = failed ? 'failed' : 'passed';
  report.interceptedRequests = intercepted; report.blockedRequests = blocked;
  report.interceptedUrls = [...interceptedUrls];
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2));
  console.log(`Source-only evidence: ${join(directory, 'checks.json')}`);
  // No recursive deletion: retain this never-authenticated profile with ignored evidence.
  if (failed) process.exitCode = 1;
}
