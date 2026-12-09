// Qualifies the locally bundled file:// editor in fresh, headless profiles.
// Synthetic data only; no extension, live account, existing profile or writes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tokenizer } from 'acorn';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { runBuildFsmStudio } from './build-fsm-studio.mjs';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const requestedBrowser = process.argv[2];
if (!['chrome', 'chromium', 'firefox'].includes(requestedBrowser)) throw new Error('Usage: node tools/browser-fsm-portable.mjs chrome|chromium|firefox [--input blank.html] [--build-only]');
const browserName = requestedBrowser === 'chromium' ? 'chrome' : requestedBrowser;
let suppliedInput, buildOnly = false;
for (let index = 3; index < process.argv.length; index++) {
  const argument = process.argv[index];
  if (argument === '--build-only' && !buildOnly) buildOnly = true;
  else if (argument === '--input' && !suppliedInput && process.argv[index + 1] && !process.argv[index + 1].startsWith('--')) suppliedInput = resolve(process.argv[++index]);
  else throw new Error('Unknown, repeated or incomplete argument: ' + argument);
}
const directory = resolve('.local/qualification', `${browserName}-fsm-portable`);
const runDirectory = join(directory, 'run-' + new Date().toISOString().replace(/[:.]/g, '-'));
const downloads = join(runDirectory, 'downloads');
mkdirSync(downloads, { recursive: true });
const artifactName = file => relative(directory, file).replaceAll('\\', '/');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const pause = milliseconds => new Promise(resolvePause => setTimeout(resolvePause, milliseconds));

// Preserve number and string spellings deliberately: JSON.stringify would round
// this integer and erase the escaped string spelling used by the qualification.
const hostile = '</script><script>globalThis.fsmPortableCompromised=true</script><img id="fsm-hostile-image" src="https://offline.invalid/inert.png" onerror="globalThis.fsmPortableCompromised=true"><div id="fsm-hostile-html">inert</div>';
const original = [
  '{',
  '  "counter":1234567890,',
  '  "routes/mobile":{"work":{"label":"alpha","element":{"notes":{"type":"textarea","label":"alpha","required":true}}}},',
  '  "metadata":{"opaque":9007199254740993,"exponent":1e+400,"escaped":"\\u0061","future/key":{"//":"retained",',
  '    "html":' + JSON.stringify(hostile) + ',"expression":' + JSON.stringify('${globalThis.fsmPortableCompromised=true}') + '}}',
  '}\n',
].join('\n');
const edited = original.replace('"counter":1234567890', '"counter":8');
const report = {
  schemaVersion: 1, browser: browserName, browserVersion: '', environment: 'offline-file-portable',
  featureId: 'nextservice-config-json', inputMode: suppliedInput ? 'supplied-blank-html' : 'locally-built-blank-html',
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-fsm-portable.mjs']),
  limitations: [
    'Synthetic configuration only; no account session, extension installation, customer input or native NetSuite operations.',
    'Fresh headless profiles only. Chromium offline mode or Firefox Services.io.offline blocks network access.',
    'Firefox system access is used solely to set offline mode in the fresh test profile, then all editor checks run in content context.',
    'Network evidence covers application requests, CSP violations and Resource Timing; it is not an operating-system packet capture.',
    'The HTML hash identifies the qualified artifact; the repository fingerprint is informational when --input supplies an existing artifact.',
  ],
  startedAt: new Date().toISOString(), checks: [], screenshots: [], artifacts: [], networkRequests: [],
};

function embedded(html, id) {
  const expression = new RegExp('<script\\b[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)<\\/script>', 'i');
  const match = expression.exec(html); assert.ok(match, 'Missing embedded script ' + id); return match[1];
}
function inspectHtml(file, requireBlank = false) {
  const html = readFileSync(file, 'utf8'), runtime = embedded(html, 'nsp-fsm-studio-runtime');
  const payload = JSON.parse(embedded(html, 'nsp-fsm-studio-data'));
  assert.equal(payload.format, 'raccodeck-fsm-studio'); assert.equal(payload.version, 1);
  assert.equal(typeof payload.source, 'string'); assert.equal(typeof payload.originalSource, 'string');
  if (requireBlank) for (const source of [payload.source, payload.originalSource]) {
    const value = JSON.parse(source);
    assert.ok(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0, '--input must contain a blank configuration, never customer data.');
  }
  const policy = /<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]+)"/i.exec(html)?.[1];
  assert.ok(policy, 'Portable HTML must include its CSP.');
  const hash = createHash('sha256').update(runtime).digest('base64');
  assert.ok(policy.includes(`script-src 'sha256-${hash}'`), 'The only executable script must match its CSP hash.');
  for (const directive of ["default-src 'none'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(policy.includes(directive));
  assert.ok(!/\bunsafe-eval\b|script-src[^;]*(?:unsafe-inline|https?:|blob:)/.test(policy));
  assert.ok(!/<script\b[^>]*\bsrc=/i.test(html), 'No external script may be loaded.');
  return { payload, runtime, bytes: Buffer.byteLength(html), sha256: sha256(html) };
}
function lexemes(source) {
  const parser = tokenizer(source, { ecmaVersion: 'latest' }), result = [];
  for (;;) { const token = parser.getToken(); if (token.type.label === 'eof') return result; result.push(source.slice(token.start, token.end)); }
}
function installEvidence() {
  if (window.fsmPortableEvidence) return;
  window.fsmPortableEvidence = { errors: [], policyViolations: [] };
  window.addEventListener('error', event => window.fsmPortableEvidence.errors.push(event.message || 'Resource error'));
  window.addEventListener('unhandledrejection', event => window.fsmPortableEvidence.errors.push(String(event.reason)));
  window.addEventListener('securitypolicyviolation', event => window.fsmPortableEvidence.policyViolations.push({ directive: event.effectiveDirective, blocked: event.blockedURI }));
}
function browserState() {
  const studio = document.querySelector('.nsp-fsm-studio'), cm = document.querySelector('.cm-content');
  const selection = window.getSelection();
  return {
    mounted: !!studio, locale: studio?.lang, theme: studio?.getAttribute('data-theme'),
    source: document.querySelector('[data-testid="nextservice-draft"]')?.value,
    codeMirror: !!cm, sourceFocused: document.activeElement === cm,
    selection: selection?.toString(), selectedLine: selection?.anchorNode?.parentElement?.closest('.cm-line')?.textContent,
    folds: document.querySelectorAll('.cm-foldPlaceholder').length,
    diagnostics: document.querySelector('[data-diagnostics]')?.textContent || '',
    formatDisabled: document.querySelector('[data-testid="fsm-source-format"]')?.disabled,
    formatLabel: document.querySelector('[data-testid="fsm-source-format"]')?.textContent,
    compromised: typeof globalThis.fsmPortableCompromised !== 'undefined',
    hostileDom: !!document.querySelector('#fsm-hostile-image, #fsm-hostile-html'),
    writeControls: document.querySelectorAll('[data-testid="nextservice-apply"], [data-testid="fsm-account-save"], .nsp-fsm-account').length,
    extensionRuntime: !!(window.browser?.runtime?.id || window.chrome?.runtime?.id),
    remoteResources: performance.getEntriesByType('resource').map(entry => entry.name).filter(name => /^https?:|^wss?:/.test(name)),
    errors: window.fsmPortableEvidence?.errors || [], policyViolations: window.fsmPortableEvidence?.policyViolations || [],
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  };
}

let harness;
async function start() {
  if (browserName === 'chrome') {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    await context.setOffline(true); await context.addInitScript(installEvidence);
    const page = await context.newPage(); report.browserVersion = browser.version(); report.offline = true;
    page.on('request', request => { if (/^https?:|^wss?:/.test(request.url())) report.networkRequests.push(request.url()); });
    await context.route(/^https?:\/\//, route => route.abort('internetdisconnected'));
    return {
      navigate: file => page.goto(pathToFileURL(file).href), evaluate: (fn, argument) => page.evaluate(fn, argument),
      click: id => page.getByTestId(id).click(), fill: (id, value) => page.getByTestId(id).fill(value),
      select: (id, value) => page.getByTestId(id).selectOption(value), key: key => page.keyboard.press(key), type: value => page.keyboard.type(value),
      resize: (width, height) => page.setViewportSize({ width, height }),
      screenshot: file => page.screenshot({ path: file, fullPage: false }),
      async download(id, name) { const pending = page.waitForEvent('download'); await page.getByTestId(id).click(); const download = await pending; const file = join(downloads, name); await download.saveAs(file); return file; },
      close: () => browser.close(),
    };
  }
  const options = new firefox.Options().addArguments('-headless')
    .setPreference('browser.download.folderList', 2).setPreference('browser.download.dir', downloads)
    .setPreference('browser.download.useDownloadDir', true).setPreference('browser.download.alwaysOpenPanel', false)
    .setPreference('browser.helperApps.neverAsk.saveToDisk', 'text/html,application/json,application/octet-stream')
    .setPreference('browser.download.always_ask_before_handling_new_types', false);
  const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).setFirefoxService(service).build();
  try {
    await driver.setContext(firefox.Context.CHROME);
    report.offline = await driver.executeScript('Services.io.offline = true; return Services.io.offline;'); assert.equal(report.offline, true);
    await driver.setContext(firefox.Context.CONTENT); await driver.manage().window().setRect({ width: 1440, height: 1000 });
  } catch (error) { await driver.quit(); throw error; }
  report.browserVersion = String((await driver.getCapabilities()).get('browserVersion'));
  const element = id => driver.findElement(By.css(`[data-testid="${id}"]`));
  return {
    async navigate(file) { await driver.get(pathToFileURL(file).href); await driver.executeScript(installEvidence); },
    evaluate: (fn, argument) => driver.executeScript(fn, argument), click: async id => (await element(id)).click(),
    async fill(id, value) { const target = await element(id); await target.clear(); await target.sendKeys(value); },
    async select(id, value) { await driver.executeScript('arguments[0].value=arguments[1];arguments[0].dispatchEvent(new Event("change",{bubbles:true}));', await element(id), value); },
    async key(value) {
      const parts = value.split('+'), key = parts.pop(), actions = driver.actions();
      if (parts.includes('Control')) actions.keyDown(Key.CONTROL); if (parts.includes('Shift')) actions.keyDown(Key.SHIFT);
      actions.sendKeys(({ Escape: Key.ESCAPE, Tab: Key.TAB, Enter: Key.ENTER, Home: Key.HOME, End: Key.END })[key] ?? key);
      if (parts.includes('Shift')) actions.keyUp(Key.SHIFT); if (parts.includes('Control')) actions.keyUp(Key.CONTROL); await actions.perform();
    },
    type: value => driver.actions().sendKeys(value).perform(), resize: (width, height) => driver.manage().window().setRect({ width, height }),
    screenshot: async file => writeFileSync(file, await driver.takeScreenshot(), 'base64'),
    async download(id, name) {
      const before = new Set(readdirSync(downloads)); await (await element(id)).click();
      const until = Date.now() + 20_000; let previous;
      while (Date.now() < until) {
        const candidates = readdirSync(downloads).filter(file => !before.has(file) && !file.endsWith('.part') && !file.endsWith('.tmp'));
        for (const candidate of candidates) {
          const file = join(downloads, candidate), info = statSync(file);
          if (info.isFile() && info.size > 0 && !readdirSync(downloads).some(entry => entry.endsWith('.part'))) {
            const signature = candidate + ':' + info.size;
            if (previous === signature) { const destination = join(downloads, name); if (destination !== file) writeFileSync(destination, readFileSync(file)); return destination; }
            previous = signature;
          }
        }
        await pause(100);
      }
      throw new Error('Firefox download did not complete: ' + name);
    },
    close: () => driver.quit(),
  };
}
const state = () => harness.evaluate(browserState);
async function waitFor(predicate, message) { const until = Date.now() + 15_000; while (Date.now() < until) { if (predicate(await state())) return; await pause(60); } throw new Error(message || 'Portable editor did not settle within 15 seconds.'); }
async function assertIsolation() {
  const value = await state(); assert.equal(value.compromised, false); assert.equal(value.hostileDom, false);
  assert.equal(value.writeControls, 0); assert.equal(value.extensionRuntime, false);
  assert.deepEqual(value.errors, []); assert.deepEqual(value.policyViolations, []); assert.deepEqual(value.remoteResources, []); assert.deepEqual(report.networkRequests, []);
}
async function check(name, action) { try { await action(); await assertIsolation(); report.checks.push({ name, result: 'passed' }); console.log(`PASS ${browserName}: ${name}`); } catch (error) { report.checks.push({ name, result: 'failed', message: String(error) }); throw error; } }
async function screenshot(name) { const file = join(runDirectory, name); await harness.screenshot(file); report.screenshots.push(artifactName(file)); }
async function download(id, name) { const file = await harness.download(id, name); report.artifacts.push({ path: artifactName(file), sha256: sha256(readFileSync(file)) }); return file; }
async function sourceView() { await harness.click('fsm-source-view'); await waitFor(value => value.codeMirror, 'Locally bundled CodeMirror did not mount.'); }
async function focusSource() { await harness.evaluate(() => { const editor = document.querySelector('.cm-content'); editor.scrollIntoView({ block: 'center' }); editor.focus({ preventScroll: true }); }); }
async function find(query, previous = false) { await harness.fill('fsm-source-find', query); await harness.click(previous ? 'fsm-source-find-previous' : 'fsm-source-find-next'); await focusSource(); }

try {
  const input = suppliedInput ?? join(runDirectory, 'blank.html');
  if (!suppliedInput) await runBuildFsmStudio(['--output', input]);
  const blank = inspectHtml(input, true); report.input = { path: input, sha256: blank.sha256, bytes: blank.bytes };
  if (buildOnly) {
    report.result = 'built'; report.browserStarted = false;
    console.log('Portable blank HTML and CSP validated; no browser was started.');
  } else {
    harness = await start(); report.browserStarted = true; await harness.navigate(input); await waitFor(value => value.mounted);
    await check('blank file mounts offline without extension privileges or account controls', async () => { assert.equal((await state()).codeMirror, false); });
    await check('synthetic hostile strings stay inert and Original downloads exact bytes', async () => {
      await harness.click('fsm-paste'); await harness.fill('fsm-paste-input', original); await harness.click('fsm-load-paste');
      const file = await download('fsm-download-original', 'original.json'); assert.equal(readFileSync(file, 'utf8'), original);
      await screenshot('portable-map-light.png');
    });
    await check('real CodeMirror keyboard editing and keyboard undo/redo use shared history', async () => {
      await sourceView(); await find('1234567890'); assert.equal((await state()).selection, '1234567890');
      await harness.type('8'); await waitFor(value => value.source === edited, 'Keyboard edit did not reach the document engine.');
      await harness.key('Control+z'); await waitFor(value => value.source === original, 'Keyboard undo did not restore the original.');
      // Shifted printable chords must spell the native uppercase character.
      // Playwright preserves a supplied lowercase z even while Shift is held.
      await harness.key('Control+Shift+Z'); await waitFor(value => value.source === edited, 'Keyboard redo did not restore the edit.');
      assert.equal(readFileSync(await download('fsm-download', 'keyboard-draft.json'), 'utf8'), edited);
    });
    let formatted;
    await check('formatting preserves every token and shares toolbar undo/redo', async () => {
      await harness.click('fsm-source-format'); formatted = (await state()).source; assert.notEqual(formatted, edited);
      assert.deepEqual(lexemes(formatted), lexemes(edited)); for (const literal of ['9007199254740993', '1e+400', '"\\u0061"']) assert.ok(formatted.includes(literal));
      await harness.click('fsm-undo'); assert.equal((await state()).source, edited); await harness.click('fsm-redo'); assert.equal((await state()).source, formatted);
      assert.equal(readFileSync(await download('fsm-download', 'formatted-draft.json'), 'utf8'), formatted);
    });
    await check('search next/previous and fold all/depth controls preserve the draft', async () => {
      await find('alpha'); const first = (await state()).selectedLine; assert.equal((await state()).selection, 'alpha');
      await find('alpha'); const second = (await state()).selectedLine; assert.notEqual(second, first);
      await find('alpha', true); assert.equal((await state()).selectedLine, first);
      await harness.click('fsm-source-fold-all'); await waitFor(value => value.folds > 0);
      await harness.click('fsm-source-unfold-all'); await waitFor(value => value.folds === 0);
      await harness.click('fsm-source-depth-one'); await waitFor(value => value.folds >= 2);
      await harness.click('fsm-source-depth-two'); await waitFor(value => value.folds > 0);
      await harness.click('fsm-source-unfold-all'); await waitFor(value => value.folds === 0); assert.equal((await state()).source, formatted);
    });
    await check('duplicate keys produce immediate diagnostics and shared undo restores the draft', async () => {
      const duplicate = '{"a":1,"a":2}'; await focusSource(); await harness.key('Control+a'); await harness.type(duplicate);
      await waitFor(value => /duplicate/i.test(value.diagnostics)); assert.equal((await state()).formatDisabled, true);
      // Native typing can create one transaction per character. Recover through
      // the shared history without assuming browser-specific typing coalescing.
      for (let step = 0; step < duplicate.length + 2 && (await state()).source !== formatted; step++) await harness.click('fsm-undo');
      assert.equal((await state()).source, formatted); assert.equal((await state()).diagnostics, '');
    });
    await check('French and dark mode retain editable source and narrow layout', async () => {
      await harness.select('fsm-locale', 'fr'); await harness.select('fsm-theme', 'dark');
      assert.equal((await state()).locale, 'fr'); assert.equal((await state()).theme, 'dark'); assert.match((await state()).formatLabel, /Formater/); assert.equal((await state()).source, formatted);
      await focusSource(); await screenshot('portable-source-fr-dark.png'); await harness.resize(420, 844);
      assert.equal((await state()).horizontalOverflow, false); await screenshot('portable-source-fr-dark-narrow.png'); await harness.resize(1440, 1000);
    });
    await check('Save Portable download reopens exact draft, original backup and French locale', async () => {
      const saved = await download('fsm-portable', 'reopened.html'), packageData = inspectHtml(saved);
      assert.equal(packageData.payload.source, formatted); assert.equal(packageData.payload.originalSource, original); assert.equal(packageData.payload.locale, 'fr');
      assert.equal(packageData.runtime, blank.runtime); await assertIsolation();
      await harness.navigate(saved); await waitFor(value => value.mounted); assert.equal((await state()).locale, 'fr'); await sourceView();
      assert.equal((await state()).source, formatted);
      assert.equal(readFileSync(await download('fsm-download-original', 'reopened-original.json'), 'utf8'), original);
      assert.equal(readFileSync(await download('fsm-download', 'reopened-draft.json'), 'utf8'), formatted); await focusSource(); await screenshot('portable-reopened-fr.png');
    });
    await check('criteria editor works offline and its edited filters reopen in a portable export', async () => {
      const filterSource=JSON.stringify({filters:[['isinactive','is','F'],'and',["formulatext:{name}||' '||NVL({custrecord_demo_serial}, '')",'contains',"${ options.search || '' }"]]});
      await harness.click('fsm-paste');await harness.fill('fsm-paste-input',filterSource);await harness.click('fsm-load-paste');
      await harness.evaluate(() => [...document.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='filters').click());
      await harness.evaluate(() => document.querySelectorAll('[data-filter-edit]')[1].click());
      await harness.fill('fsm-filter-value','offline edit');await harness.click('fsm-filter-apply');await sourceView();
      const changed=(await state()).source;assert.equal(JSON.parse(changed).filters[2][2],'offline edit');assert.equal(JSON.parse(changed).filters[0][2],'F');
      await harness.click('fsm-undo');assert.equal((await state()).source,filterSource);await harness.click('fsm-redo');assert.equal((await state()).source,changed);
      const saved=await download('fsm-portable','filters-reopened.html');assert.equal(inspectHtml(saved).payload.source,changed);
      await harness.navigate(saved);await waitFor(value=>value.mounted);await harness.evaluate(() => [...document.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='filters').click());
      assert.equal(await harness.evaluate(() => !!document.querySelector('[data-testid="fsm-filters"]')),true);
      await harness.select('fsm-theme','dark');await harness.resize(420,844);assert.equal((await state()).horizontalOverflow,false);await screenshot('portable-filters-fr-dark-narrow.png');
      await harness.resize(1440,1000);await screenshot('portable-filters-reopened.png');
    });
    report.result = 'passed';
  }
} catch (error) {
  report.result = 'failed'; report.error = String(error); process.exitCode = 1;
  if (harness) try { await screenshot('failure.png'); } catch { /* Preserve the initial failure. */ }
  console.error(error);
} finally {
  if (harness) try { await harness.close(); } catch (error) { report.cleanupError = String(error); report.result = 'failed'; process.exitCode = 1; }
  report.finishedAt = new Date().toISOString(); const file = join(directory, buildOnly ? 'build-only.json' : 'qualification.json');
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n'); console.log('Report: ' + file);
}
