import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const extensionPath = resolve('.output/chrome-mv3');
const tempProfile = mkdtempSync(join(tmpdir(), 'chrome-raccodeck-test-'));
const screenshotsDir = resolve('.local/chrome-synthetic-smoke');
mkdirSync(screenshotsDir, { recursive: true });

console.log('Using extension build at:', extensionPath);
console.log('Using temp profile at:', tempProfile);

const context = await chromium.launchPersistentContext(tempProfile, {
  channel: 'chromium',
  viewport: { width: 1440, height: 900 },
  args: [
    '--headless=new',
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    '--no-first-run',
    '--no-default-browser-check',
  ],
});

try {
  // 1. Wait for extension service worker and enable contextual-actions-toolbar
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
  console.log('Extension Service Worker active:', worker.url());
  
  await worker.evaluate(async () => {
    await chrome.storage.local.set({
      featureToggles: {
        'contextual-actions-toolbar': true,
      },
    });
  });
  console.log('Enabled contextual-actions-toolbar in chrome.storage.local');

  const page = await context.newPage();

  // 2. Intercept NetSuite route to render the exact HTML matching the user screenshot
  await page.route('https://td3050000.app.netsuite.com/**', async (route) => {
    const url = route.request().url();
    if (url.includes('salesord.nl') || url.includes('/next/sales-order/create')) {
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Sales Order Example Services - sales order</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      background: #f4f3f0;
      color: #161513;
    }
    .ns-top-banner {
      background: #1e3a4c;
      color: #ffffff;
      padding: 10px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      min-height: 40px;
    }
    .title_text {
      font-size: 16px;
      font-weight: 700;
      color: #ffffff;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .uir-page-title-buttons {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .uir-button {
      background: transparent;
      border: 1px solid rgba(255, 255, 255, 0.6);
      color: #ffffff;
      border-radius: 4px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 32px;
      box-sizing: border-box;
    }
    .uir-button[data-button-type="primary"] {
      background: #ffffff;
      border: 1px solid #ffffff;
      color: #161513;
    }
    .main-form {
      padding: 24px;
      background: #ffffff;
      margin: 16px;
      border-radius: 8px;
      border: 1px solid #e2e0dc;
    }
  </style>
</head>
<body data-page-theme="redwood">
  <div class="uir-page-title" data-widget="PageTitle">
    <div class="ns-top-banner">
      <div class="title_text">
        <span>❖</span> Sales Order Example Services - sales order ▾
      </div>
      <div class="uir-page-title-buttons">
        <button class="uir-button" aria-label="More actions">...</button>
        <button class="uir-button" id="cancel">Cancel</button>
        <button class="uir-button" id="autofill">Auto Fill</button>
        <button class="uir-button" data-button-type="primary" id="submitter">Save ▾</button>
      </div>
    </div>
  </div>

  <div class="main-form">
    <h3>Primary Information</h3>
    <p><strong>Order #:</strong> To Be Generated</p>
    <p><strong>Date:</strong> 15/10/2026 (Required)</p>
    <p><strong>Status:</strong> Pending Approval (Required)</p>
  </div>
</body>
</html>`;
      await route.fulfill({ status: 200, contentType: 'text/html', body: html });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>NetSuite Host</body></html>' });
  });

  // 3. Navigate to transaction page in Chrome
  console.log('Navigating to NetSuite sales order in Chrome...');
  await page.goto('https://td3050000.app.netsuite.com/next/sales-order/create');

  // 4. Wait for #nsp-contextual-actions-toolbar to mount
  console.log('Waiting for #nsp-contextual-actions-toolbar to appear in Chrome...');
  await page.waitForSelector('#nsp-contextual-actions-toolbar', { timeout: 10000 });

  const toolbarInfo = await page.evaluate(() => {
    const el = document.getElementById('nsp-contextual-actions-toolbar');
    if (!el) return null;
    const parent = el.parentElement;
    const prev = el.previousElementSibling;
    const surface = el.querySelector('[data-nsp-shadow-surface="contextual-actions-toolbar"]');
    const trigger = surface?.shadowRoot?.querySelector('.nsp-qat-trigger') || el.shadowRoot?.querySelector('.nsp-qat-trigger') || el.querySelector('.nsp-qat-trigger');
    const computed = trigger ? window.getComputedStyle(trigger) : null;
    return {
      connected: el.isConnected,
      parentClass: parent?.className,
      prevLabel: prev?.getAttribute('aria-label') || prev?.textContent?.trim(),
      triggerText: trigger?.textContent?.trim(),
      triggerBg: computed?.backgroundColor,
      triggerColor: computed?.color,
      triggerHeight: computed?.height,
      visible: computed?.display !== 'none' && computed?.visibility !== 'hidden',
    };
  });

  console.log('Toolbar mounted successfully:', JSON.stringify(toolbarInfo, null, 2));

  // Screenshot 1: Mounted in banner
  const shot1Path = join(screenshotsDir, 'chrome-test-sales-order-mounted.png');
  await page.screenshot({ path: shot1Path, fullPage: false });
  console.log('Saved screenshot 1:', shot1Path);

  // 5. Click the RaccoDeck button to open Quick Actions popover
  console.log('Clicking RaccoDeck toolbar trigger...');
  const triggerEl = page.locator('#nsp-contextual-actions-toolbar').locator('.nsp-qat-trigger');
  await triggerEl.click();

  await page.waitForSelector('.nsp-qat-popover', { timeout: 5000 });
  const popoverInfo = await page.evaluate(() => {
    const popover = document.querySelector('.nsp-qat-popover');
    if (!popover) return null;
    const actions = Array.from(popover.querySelectorAll('.nsp-qat-action')).map((btn) => btn.textContent?.trim());
    return {
      visible: popover.isConnected,
      actionCount: actions.length,
      actions: actions.slice(0, 5),
    };
  });
  console.log('Popover opened successfully:', JSON.stringify(popoverInfo, null, 2));

  // Screenshot 2: Popover open
  const shot2Path = join(screenshotsDir, 'chrome-test-quick-actions-popover-open.png');
  await page.screenshot({ path: shot2Path, fullPage: false });
  console.log('Saved screenshot 2:', shot2Path);

} finally {
  await context.close();
  console.log('Browser test completed cleanly.');
}
