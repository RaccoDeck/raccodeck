// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CACHE_INVALIDATION_CANDIDATE_LIMIT,
  CACHE_INVALIDATION_TARGET_LIMIT,
  CACHE_INVALIDATION_VALUE_LENGTH_LIMIT,
  buildCacheInvalidationChecklistReport,
  collectCacheInvalidationTargets,
  detectCacheInvalidationPageKind,
  renderCacheInvalidationChecklistPanel,
  serializeCacheInvalidationChecklistToMarkdown,
} from '../src/modules/cache-invalidation-checklist/module.entry';
import { cacheInvalidationChecklistManifest } from '../src/modules/cache-invalidation-checklist/module.manifest';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/site/hosting/cache.nl?whence=&e=T&ns-at=secret';

function writeFixture(): void {
  document.documentElement.innerHTML = `
    <head><title>Cache Invalidation - NetSuite</title></head>
    <body>
      <main>
        <h1>Cache Invalidation</h1>
        <a href="/app/site/hosting/cache.nl?whence=&ns-at=secret">Website Cache</a>
        <button type="submit">Clear Cache</button>
        <label>SuiteCommerce cache scope</label>
        <span style="display: none">Hidden CDN cache label</span>
        <div id="nsp-command-center"><span>Cache inside RaccoDeck host</span></div>
        <a href="https://example.com/cache">External Cache</a>
      </main>
    </body>
  `;
}

describe('cache invalidation checklist', () => {
  beforeEach(() => {
    writeFixture();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async () => undefined),
      },
    });
  });

  it('collects visible cache targets and sanitizes same-origin links', () => {
    const targets = collectCacheInvalidationTargets(document, NETSUITE_URL);

    expect(targets.map((target) => [target.kind, target.label, target.url ?? ''])).toEqual([
      ['heading', 'Cache Invalidation', ''],
      ['link', 'Website Cache', 'https://td3050000.app.netsuite.com/app/site/hosting/cache.nl'],
      ['native-control', 'Clear Cache', ''],
      ['label', 'SuiteCommerce cache scope', ''],
    ]);
    expect(JSON.stringify(targets)).not.toContain('whence');
    expect(JSON.stringify(targets)).not.toContain('ns-at');
    expect(JSON.stringify(targets)).not.toContain('e=T');
  });

  it('builds a read-only checklist report with manual-only native action status', () => {
    const report = buildCacheInvalidationChecklistReport(document, NETSUITE_URL);

    expect(report.currentPath).toBe('/app/site/hosting/cache.nl');
    expect(report.isLikelyCachePage).toBe(true);
    expect(report.visibleLinkCount).toBe(1);
    expect(report.nativeControlCount).toBe(1);
    expect(report.pageKind).toBe('cache-admin');
    expect(report.exportable).toBe(true);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/site/hosting/cache.nl');
    expect(report.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'locate-target',
        status: 'ready',
      }),
      expect.objectContaining({
        id: 'native-action',
        status: 'manual-only',
      }),
    ]));
  });

  it('serializes a safety-scoped checklist', () => {
    const markdown = serializeCacheInvalidationChecklistToMarkdown(
      buildCacheInvalidationChecklistReport(document, NETSUITE_URL),
    );

    expect(markdown).toContain('# Cache invalidation checklist');
    expect(markdown).toContain('Native controls detected: 1');
    expect(markdown).toContain('Page kind: cache-admin');
    expect(markdown).toContain('Truncated: no');
    expect(markdown).toContain('RaccoDeck does not click or select it');
    expect(markdown).toContain('does not select cache rows');
  });

  it('strictly recognizes HTTPS NetSuite cache pages and rejects URL keyword noise', () => {
    expect(detectCacheInvalidationPageKind(document, NETSUITE_URL)).toBe('cache-admin');
    expect(detectCacheInvalidationPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1&name=cache',
      [],
    )).toBe('unsupported');
    expect(detectCacheInvalidationPageKind(
      document,
      'http://td3050000.app.netsuite.com/app/site/hosting/cache.nl',
    )).toBe('unsupported');
    expect(detectCacheInvalidationPageKind(
      document,
      'https://outside.example/app/site/hosting/cache.nl',
    )).toBe('unsupported');
  });

  it('fail-closes unrelated and Notice pages without exposing copy actions', () => {
    document.title = 'Script cache helper';
    document.body.innerHTML = '<h1>Script record</h1><span>Clear Cache</span>';
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1&cache=T';
    const report = buildCacheInvalidationChecklistReport(document, pageUrl);
    const container = document.createElement('section');
    renderCacheInvalidationChecklistPanel(container, pageUrl, undefined, document);

    expect(report.pageKind).toBe('unsupported');
    expect(report.exportable).toBe(false);
    expect(report.targets).toEqual([]);
    expect(container.textContent).toContain('not a supported NetSuite cache administration page');
    expect(container.querySelectorAll('button')).toHaveLength(0);

    document.title = 'Notice';
    document.body.innerHTML = '<h1>Cache Invalidation</h1><p>Page not found</p>';
    expect(buildCacheInvalidationChecklistReport(document, NETSUITE_URL).pageKind).toBe('unsupported');
  });

  it('excludes hidden, sensitive, external, and RaccoDeck-owned evidence', () => {
    document.body.innerHTML = `
      <h1>Cache Invalidation</h1>
      <span>Website Cache</span>
      <span hidden>Hidden Cache</span>
      <span>Cache access token</span>
      <div data-nsp-overlay-portal><span>RaccoDeck Cache</span></div>
      <a href="https://outside.example/cache">External Cache</a>
      <a href="/app/site/hosting/cache.nl?token=secret&whence=1">Safe Cache</a>
    `;

    const report = buildCacheInvalidationChecklistReport(document, NETSUITE_URL);
    const output = JSON.stringify(report);

    expect(report.targets.map((target) => target.label)).toEqual([
      'Cache Invalidation',
      'Website Cache',
      'Safe Cache',
    ]);
    expect(output).not.toMatch(/Hidden Cache|access token|RaccoDeck Cache|External Cache|token=|secret|whence/);
  });

  it('bounds candidates, targets, and visible values with completeness metadata', () => {
    const oversized = `Cache ${'x'.repeat(CACHE_INVALIDATION_VALUE_LENGTH_LIMIT + 50)}`;
    const targets = Array.from(
      { length: CACHE_INVALIDATION_TARGET_LIMIT + 1 },
      (_, index) => `<span>Cache target ${index}</span>`,
    ).join('');
    const filler = Array.from(
      { length: CACHE_INVALIDATION_CANDIDATE_LIMIT },
      () => '<code>ordinary evidence</code>',
    ).join('');
    document.body.innerHTML = `<h1>Cache Invalidation</h1><label>${oversized}</label>${targets}${filler}`;

    const report = buildCacheInvalidationChecklistReport(document, NETSUITE_URL);

    expect(report.targets).toHaveLength(CACHE_INVALIDATION_TARGET_LIMIT);
    expect(report.totalRelevantTargetCount).toBeGreaterThan(CACHE_INVALIDATION_TARGET_LIMIT);
    expect(report.scannedCandidateCount).toBe(CACHE_INVALIDATION_CANDIDATE_LIMIT);
    expect(report.targets.some((target) => target.label.length === CACHE_INVALIDATION_VALUE_LENGTH_LIMIT)).toBe(true);
    expect(report.truncated).toBe(true);
  });

  it('renders copy controls, tables, and explicit same-origin links only', () => {
    const container = document.createElement('section');

    renderCacheInvalidationChecklistPanel(container, NETSUITE_URL);

    expect(container.textContent).toContain('Cache Invalidation Checklist');
    expect(container.querySelectorAll('caption')).toHaveLength(2);
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
    ]);
    expect(container.querySelectorAll('a[target="_blank"][rel="noreferrer"]')).toHaveLength(1);
    expect(container.textContent).toContain('native control detected; RaccoDeck does not click or select it');
  });

  it('stays default-off and read-scoped', () => {
    expect(cacheInvalidationChecklistManifest.defaultEnabled).toBe(false);
    expect(cacheInvalidationChecklistManifest.riskLevel).toBe('read');
    expect(cacheInvalidationChecklistManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(cacheInvalidationChecklistManifest.cleanupRequired).toBe(true);
    expect(cacheInvalidationChecklistManifest.version).toBe('0.2.0');
    expect(cacheInvalidationChecklistManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(cacheInvalidationChecklistManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('reads cross-realm cache controls while rendering only in the panel owner document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.title = 'Cache Invalidation';
    contentDocument.body.innerHTML = '<h1>Cache Invalidation</h1><button>Clear Cache</button><label>SuiteCommerce Cache</label>';
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderCacheInvalidationChecklistPanel(container, NETSUITE_URL, undefined, contentDocument);

    expect(container.textContent).toContain('Clear Cache');
    expect(container.textContent).toContain('SuiteCommerce Cache');
    expect(panelDocument.querySelectorAll('caption')).toHaveLength(2);
    expect(document.querySelector('caption')).toBeNull();
  });
});
