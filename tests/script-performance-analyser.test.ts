// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { scriptPerformanceAnalyserManifest } from '../src/modules/script-performance-analyser/module.manifest';
import scriptPerformanceAnalyserEntry from '../src/modules/script-performance-analyser/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  cleanupPerformanceAnalyser,
  clearRecordedLongTasks,
  closePerformanceModal,
  collectPerformanceReport,
  createApmBreakdownBar,
  getRecordedLongTasks,
  isNetSuitePage,
  mountPerformanceBadge,
  recordLongTask,
  renderPerformanceAnalyserPanel,
  renderPerformanceModal,
  serializePerformanceMarkdown,
  startLongTaskObserver,
} from '../src/modules/script-performance-analyser/module.entry';

describe('script-performance-analyser', () => {
  afterEach(async () => {
    await scriptPerformanceAnalyserEntry.onDisable?.({ url: window.location.href });
    vi.restoreAllMocks();
    cleanupPerformanceAnalyser(document);
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(scriptPerformanceAnalyserManifest).toMatchObject({
      categoryKey: 'categoryDeveloper',
      defaultEnabled: false,
      id: 'script-performance-analyser',
      pack: 'admin-developer',
      riskLevel: 'read',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(scriptPerformanceAnalyserManifest.settings?.length).toBe(2);
    expect(scriptPerformanceAnalyserManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(scriptPerformanceAnalyserManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
    expect(scriptPerformanceAnalyserManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(scriptPerformanceAnalyserManifest.experimental).toBe(false);
    expect(scriptPerformanceAnalyserManifest.keywords).not.toContain('profiler');
    expect(scriptPerformanceAnalyserManifest.keywords).not.toContain('bottlenecks');
  });

  it('detects NetSuite application pages', () => {
    expect(isNetSuitePage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(true);
    expect(isNetSuitePage('https://system.netsuite.com/pages/customer.nl')).toBe(true);
    expect(isNetSuitePage('https://google.com')).toBe(false);
  });

  it('collects navigation metrics and script/sublist counts as observations', () => {
    for (let i = 1; i <= 5; i++) {
      const script = document.createElement('script');
      script.setAttribute('data-src', `/customscript_test${i}.js`);
      document.body.appendChild(script);
    }
    for (let i = 1; i <= 7; i++) {
      const table = document.createElement('table');
      table.className = 'uir-list-table';
      document.body.appendChild(table);
    }

    const report = collectPerformanceReport(document, 'https://td3050000.app.netsuite.com/app/common/entity/cust.nl', {
      slowPageThresholdMs: 1000,
    });

    expect(report.clientScriptCount).toBe(5);
    expect(report.sublistCount).toBe(7);
    expect(report.metrics.length).toBe(4);
    expect(report.recommendations.some((r) => r.includes('client scripts'))).toBe(true);
    expect(report.recommendations.some((r) => r.includes('sublists'))).toBe(true);
  });

  it('serializes performance metrics to markdown correctly', () => {
    const report = {
      clientScriptCount: 3,
      clientTimeMs: 400,
      generatedAt: '2026-08-15T12:00:00.000Z',
      metrics: [
        {
          detail: 'Server response time',
          durationMs: 300,
          name: 'Server Response (TTFB)',
          rating: 'good' as const,
        },
      ],
      networkTimeMs: 100,
      recommendations: ['Page performance is healthy.'],
      serverTimeMs: 300,
      sublistCount: 2,
      totalLoadTimeMs: 800,
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100',
    };

    const markdown = serializePerformanceMarkdown(report);
    expect(markdown).toContain('# NetSuite Page & Script Performance Report');
    expect(markdown).toContain('Total Load Time: 800 ms');
    expect(markdown).toContain('Request wait (TTFB): 300 ms | Response transfer: 100 ms | Post-response load: 400 ms');
    expect(markdown).toContain('Server Response (TTFB)');
    expect(markdown).toContain('Page performance is healthy.');
  });

  it('mounts performance badge and opens profiler modal with theme segregation', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Sales Order #SO1001</div>
    `;

    mountPerformanceBadge(document);
    const badge = document.getElementById('nsp-perf-analyser-badge');
    expect(badge).toBeTruthy();
    expect(badge?.querySelector('svg[data-nsp-icon="timer"]')).toBeTruthy();
    expect(badge?.textContent).toContain('Timing unavailable');

    badge?.click();
    const modal = document.getElementById('nsp-perf-analyser-modal');
    expect(modal).toBeTruthy();

    const style = document.getElementById('nsp-perf-analyser-style');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('1. Base / Common Styles');
    expect(css).toContain('2. Classic NetSuite Theme');
    expect(css).toContain('3. Redwood NetSuite Theme');
    expect(css).toContain('4. NetSuite Next / SuiteExperience');

    closePerformanceModal(document);
    expect(document.getElementById('nsp-perf-analyser-modal')).toBeNull();
  });

  it('correctly mounts inside the inner title cell when #div__title is a table', () => {
    document.body.innerHTML = `
      <table id="div__title">
        <tbody>
          <tr>
            <td class="pagetitle"><h1 class="title_text">Lot Number Record</h1></td>
          </tr>
        </tbody>
      </table>
    `;

    mountPerformanceBadge(document);
    const badge = document.getElementById('nsp-perf-analyser-badge');
    expect(badge).toBeTruthy();
    expect(badge?.parentElement?.tagName).toBe('H1');
    expect(badge?.closest('td')?.className).toContain('pagetitle');
    expect(badge?.closest('table')?.id).toBe('div__title');
  });

  it('mounts and cleans the badge and managed modal in embedded Classic content', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<h1>Sales Order</h1><table class="uir-list-table"></table>';
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
    const context = { uiAdapter: resolveNetSuiteUiAdapter(document), url };

    await scriptPerformanceAnalyserEntry.onEnable?.(context);
    contentDocument.getElementById('nsp-perf-analyser-badge')?.click();

    expect(contentDocument.getElementById('nsp-perf-analyser-modal')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="script-performance-analyser"]')).toBeTruthy();
    expect(document.getElementById('nsp-perf-analyser-badge')).toBeNull();

    await scriptPerformanceAnalyserEntry.onDisable?.(context);
    expect(contentDocument.getElementById('nsp-perf-analyser-badge')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="script-performance-analyser"]')).toBeNull();
  });

  it('does not mount the header badge when that setting is disabled', () => {
    document.body.innerHTML = '<h1>Sales Order</h1>';
    mountPerformanceBadge(document, { showBadgeInHeader: false });
    expect(document.getElementById('nsp-perf-analyser-badge')).toBeNull();
  });

  it('renders 3-way APM breakdown bar with server, network and client segments', () => {
    const report = {
      clientScriptCount: 2,
      clientTimeMs: 400,
      generatedAt: '2026-08-15T12:00:00.000Z',
      metrics: [],
      networkTimeMs: 200,
      recommendations: [],
      serverTimeMs: 400,
      sublistCount: 1,
      totalLoadTimeMs: 1000,
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl',
    };

    const apmBar = createApmBreakdownBar(document, report);
    expect(apmBar.className).toBe('nsp-apm-bar-container');
    const segments = apmBar.querySelectorAll('.nsp-apm-bar > div');
    expect(segments.length).toBe(3);
    expect(segments[0].getAttribute('title')).toContain('Request wait: 400ms');
    expect(segments[1].getAttribute('title')).toContain('Response transfer: 200ms');
    expect(segments[2].getAttribute('title')).toContain('Post-response load: 400ms');
    expect(apmBar.querySelector('.nsp-apm-legend')).toBeTruthy();
  });

  it('renders Workbench performance analyser panel with metrics and action buttons', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const setStatus = vi.fn();
    renderPerformanceAnalyserPanel(
      container,
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl',
      },
      {
        close: vi.fn(),
        openFeature: vi.fn().mockResolvedValue(undefined),
        setBusy: vi.fn(),
        setStatus,
      },
    );

    expect(setStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: expect.stringMatching(/success|warning|neutral/),
      }),
    );
    expect(container.querySelector('.nsp-apm-bar-container')).toBeTruthy();
    expect(container.querySelector('.nsp-perf-copy-md-btn')).toBeTruthy();
    expect(container.querySelector('.nsp-perf-recs')).toBeTruthy();
  });

  it('declares onAction and renderPanel on module entry', () => {
    expect(typeof scriptPerformanceAnalyserEntry.onAction).toBe('function');
    expect(typeof scriptPerformanceAnalyserEntry.renderPanel).toBe('function');
  });

  it('does not invent timings or healthy results when navigation timing is missing', () => {
    vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([]);
    Object.defineProperty(window.performance, 'timing', { configurable: true, value: undefined });
    const report = collectPerformanceReport();
    expect(report.totalLoadTimeMs).toBeNull();
    expect(report.serverTimeMs).toBeNull();
    expect(report.networkTimeMs).toBeNull();
    expect(report.clientTimeMs).toBeNull();
    expect(report.metrics.every((metric) => metric.rating === 'unknown' && metric.durationMs === null)).toBe(true);
    expect(serializePerformanceMarkdown(report)).toContain('Unavailable');
    expect(createApmBreakdownBar(document, report).querySelector('.nsp-apm-bar')).toBeNull();
  });

  it('preserves zero-duration phases and never inflates small chart segments', () => {
    vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
      { startTime: 0, requestStart: 1, responseStart: 1, responseEnd: 2, loadEventEnd: 101 },
    ] as unknown as PerformanceNavigationTiming[]);
    const report = collectPerformanceReport();
    expect(report.serverTimeMs).toBe(0);
    expect(report.networkTimeMs).toBe(1);
    expect(report.clientTimeMs).toBe(99);
    expect(report.totalLoadTimeMs).toBe(101);
    const bar = createApmBreakdownBar(document, report);
    const segments = [...bar.querySelectorAll<HTMLElement>('.nsp-apm-bar > div')];
    expect(segments.map((segment) => segment.style.width)).toEqual(['0%', '1%', '99%']);
  });

  it('retains incomplete load as unknown and counts a nested sublist once', () => {
    vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
      { startTime: 0, requestStart: 5, responseStart: 10, responseEnd: 8, loadEventEnd: 0 },
    ] as unknown as PerformanceNavigationTiming[]);
    document.body.innerHTML = '<div class="uir-machine-table-container"><table class="uir-list-table"></table></div><div data-nsp-injected="sibling"><table class="uir-list-table"></table></div>';
    const report = collectPerformanceReport();
    expect(report.networkTimeMs).toBeNull();
    expect(report.totalLoadTimeMs).toBeNull();
    expect(report.sublistCount).toBe(1);
  });

  it('records long tasks and filters out internal extension tasks', () => {
    clearRecordedLongTasks();

    recordLongTask({
      startTime: 100,
      duration: 120,
      attribution: [{ containerSrc: 'https://test.netsuite.com/customscript_client.js', containerType: 'iframe' }],
    });
    recordLongTask({
      startTime: 250,
      duration: 80,
      attribution: [{ containerSrc: 'chrome-extension://xyz/content.js' }], // extension internal task
    });

    const tasks = getRecordedLongTasks();
    expect(tasks.length).toBe(1);
    expect(tasks[0].duration).toBe(120);
    expect(tasks[0].containerSrc).toContain('customscript_client.js');

    clearRecordedLongTasks();
    expect(getRecordedLongTasks().length).toBe(0);
  });

  it('collects long tasks in performance report, computes blocking time, and adds metrics', () => {
    clearRecordedLongTasks();
    recordLongTask({
      startTime: 50,
      duration: 150, // 150 - 50 = 100ms blocking
      attribution: [{ containerSrc: 'https://test.netsuite.com/cs_validate.js' }],
    });
    recordLongTask({
      startTime: 300,
      duration: 90, // 90 - 50 = 40ms blocking
      attribution: [{ containerSrc: 'https://test.netsuite.com/cs_fieldchanged.js' }],
    });

    const report = collectPerformanceReport(document, 'https://test.netsuite.com/app/common/entity/cust.nl');

    expect(report.longTasks?.length).toBe(2);
    expect(report.totalBlockingTimeMs).toBe(140); // 100 + 40
    expect(report.maxLongTaskDurationMs).toBe(150);

    const ltMetric = report.metrics.find((m) => m.name.includes('UI Blocking'));
    expect(ltMetric).toBeTruthy();
    expect(ltMetric?.durationMs).toBe(140);
    expect(report.recommendations.some((r) => r.includes('long tasks'))).toBe(true);

    // Test Markdown serialization
    const md = serializePerformanceMarkdown(report);
    expect(md).toContain('Long Tasks (UI Blocking): 2 detected (140 ms blocking)');
    expect(md).toContain('cs_validate.js');

    // Test modal rendering
    const modal = renderPerformanceModal(document, report);
    expect(modal.textContent).toContain('Long Tasks (>50ms)');
    expect(modal.querySelector('.nsp-perf-longtasks')).toBeTruthy();

    clearRecordedLongTasks();
  });
});

