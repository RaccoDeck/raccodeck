// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  cleanupMenuPathButton,
  copyMenuPath,
  entry,
  extractMenuPath,
  injectMenuPathButton,
} from '../src/modules/menu-path-copier/module.entry';
import { menuPathCopierManifest } from '../src/modules/menu-path-copier/module.manifest';

const PAGE_FIXTURES = [
  // Firstline anchors are not native breadcrumb proof; retain the actual title.
  ['recent-modules-classic.html', 'Company Information'],
  ['recent-modules-redwood.html', 'Transactions > Invoice INV-999'],
].map(([name, expected]) => [
  name,
  readFileSync(join('tests', 'fixtures', name), 'utf8'),
  expected,
] as const);

describe('menu-path-copier module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.title = 'Company Information - NetSuite';
  });

  it('extracts menu path from NetSuite breadcrumbs', () => {
    expect(menuPathCopierManifest.defaultEnabled).toBe(false);
    expect(menuPathCopierManifest.riskLevel).toBe('export');
    const firstline = document.createElement('div');
    firstline.className = 'breadcrumb';
    firstline.innerHTML = '<a href="#">Setup</a> &gt; <a href="#">Company</a>';
    document.body.appendChild(firstline);

    const title = document.createElement('div');
    title.className = 'uir-page-title';
    title.textContent = 'Company Information';
    document.body.appendChild(title);

    const path = extractMenuPath(document);
    expect(path).toBe('Setup > Company > Company Information');
  });

  it('does not include the extension-owned copy button in the path', () => {
    const title = document.createElement('div');
    title.className = 'uir-page-title';
    title.textContent = 'Manage Roles';
    document.body.appendChild(title);

    injectMenuPathButton(document);
    expect(extractMenuPath(document)).toBe('Manage Roles');
  });

  it('formats menu path as plain text and markdown link', () => {
    const title = document.createElement('div');
    title.className = 'uir-page-title';
    title.textContent = 'Sales Orders';
    document.body.appendChild(title);

    const plain = copyMenuPath('plain', document);
    expect(plain).toBe('Sales Orders');

    const md = copyMenuPath('markdown', document);
    expect(md).toContain('[Sales Orders](');
  });

  it('injects inline button next to page title and handles cleanup', () => {
    const title = document.createElement('div');
    title.className = 'uir-page-title';
    title.textContent = 'Manage Roles';
    document.body.appendChild(title);

    const btn = injectMenuPathButton(document);
    expect(btn).not.toBeNull();
    expect(document.querySelector('[data-testid="menu-path-copy-btn"]')).not.toBeNull();

    cleanupMenuPathButton(document);
    expect(document.querySelector('[data-testid="menu-path-copy-btn"]')).toBeNull();
  });

  it('renders interactive panel in Command Center', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    expect(container.querySelector('[data-testid="menu-path-copier-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="menu-path-preview"]')).not.toBeNull();

    const copyBtn = container.querySelector('[data-testid="copy-plain-path-btn"]') as HTMLButtonElement;
    copyBtn.click();
    expect(helpers.setStatus).toHaveBeenCalled();
  });

  it('targets embedded Classic content while preserving the Next route', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <div class="uir-page-title">Next shell title</div>
        <iframe id="classicIframe"></iframe>
      </body>
    `;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<div class="uir-page-title">Embedded sales order</div>';
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    await entry.onEnable?.(context);

    expect(document.querySelector('[data-testid="menu-path-copy-btn"]')).toBeNull();
    expect(contentDocument.querySelector('[data-testid="menu-path-copy-btn"]')).toBeNull();
    expect(copyMenuPath('markdown', contentDocument, context.url)).toBe(
      '[Embedded sales order](https://td3050000.app.netsuite.com/next/sales-order/6606)',
    );

    const panel = document.createElement('section');
    document.body.append(panel);
    await entry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });
    expect(panel.querySelector('[data-testid="menu-path-preview"]')?.textContent).toBe('Embedded sales order');
    expect(panel.firstElementChild?.ownerDocument).toBe(document);

    await entry.onDisable?.(context);
    expect(contentDocument.querySelector('[data-testid="menu-path-copy-btn"]')).toBeNull();
    expect(menuPathCopierManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(menuPathCopierManifest.requiredUiCapabilities).toEqual(['content-document']);
  });

  it.each(PAGE_FIXTURES)('extracts the visible path from %s', (_name, html, expected) => {
    document.body.innerHTML = html;
    expect(extractMenuPath(document)).toBe(expected);
  });
});
