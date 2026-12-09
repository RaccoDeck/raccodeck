// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import suiteScriptModuleNavigatorEntry, {
  SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT,
  SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT,
  analyzeSuiteScriptModuleNavigatorSource,
  parseSuiteScriptEntryPoints,
  qualifySuiteScriptModuleNavigatorTarget,
  readVisibleSuiteScriptSource,
  serializeSuiteScriptModuleNavigatorAnalysis,
} from '../src/modules/suitescript-module-navigator/module.entry';
import { suiteScriptModuleNavigatorManifest } from '../src/modules/suitescript-module-navigator/module.manifest';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=42&e=T';

function makeHelpers(): FeaturePanelHelpers {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('SuiteScript Module Navigator Workbench launch', () => {
  beforeEach(() => {
    window.location.href = NETSUITE_URL;
    document.title = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
  });

  it('exposes a real renderPanel and renders visible dependencies as inert text', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const maliciousPath = './lib/<img src=x onerror=alert(1)>';
    document.body.innerHTML =
      '<textarea id="mediaitemtxt" name="mediaitemtxt"></textarea>';
    document.querySelector<HTMLTextAreaElement>('#mediaitemtxt')!.value = `
      define(['N/record', '${maliciousPath}', 'SuiteScripts/shared/format'], function(record) {
        function beforeLoad(context) {}
        return { beforeLoad: beforeLoad };
      });
    `;
    const container = document.createElement('div');
    document.body.append(container);
    const scope = new LifecycleScope();

    expect(suiteScriptModuleNavigatorEntry.renderPanel).toEqual(expect.any(Function));
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { scope, url: NETSUITE_URL },
      makeHelpers(),
    );

    expect(container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="SuiteScript source"]',
    )?.value).toContain('N/record');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(container.textContent).toContain('N/module');
    expect(container.textContent).toContain('SuiteScripts/shared/format');
    expect(container.textContent).toContain(maliciousPath);
    expect(container.textContent).toContain('beforeLoad');
    expect(container.textContent).not.toContain('afterSubmit');
    expect(container.querySelector('img')).toBeNull();

    const searchLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('a'),
    );
    expect(searchLinks).toHaveLength(2);
    expect(searchLinks.every((link) => link.target === '_blank')).toBe(true);
    expect(
      searchLinks.every((link) => link.rel === 'noopener noreferrer'),
    ).toBe(true);
    expect(
      searchLinks.every(
        (link) => new URL(link.href).origin ===
          'https://td3050000.app.netsuite.com',
      ),
    ).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses panel input when supplied and bounds local analysis', () => {
    document.body.innerHTML = `
      <textarea id="mediaitemtxt">
        define(['N/search'], function(search) { return {}; });
      </textarea>
    `;
    const container = document.createElement('div');
    document.body.append(container);
    const panelSource =
      "define(['N/query', '../shared/query'], function(query) { function execute() {} return { execute: execute }; });";

    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      {
        panelInput: { source: panelSource },
        url: NETSUITE_URL,
      },
      makeHelpers(),
    );

    expect(container.textContent).toContain('N/query');
    expect(container.textContent).toContain('../shared/query');
    expect(container.textContent).not.toContain('N/search');
    expect(container.textContent).toContain('execute');

    const oversized = `${panelSource}${' '.repeat(100_001)}`;
    const analysis = analyzeSuiteScriptModuleNavigatorSource(oversized);
    expect(analysis.sourceTruncated).toBe(true);
    expect(analysis.sourceLength).toBe(100_000);
    expect(analysis.modules.map((module) => module.path)).toEqual([
      'N/query',
      '../shared/query',
    ]);
  });

  it('detects actual entry points and excludes a hidden native File Cabinet editor', () => {
    document.body.innerHTML = `
      <textarea>
        define(['N/runtime', 'N/search', 'N/record'], function() {
          function afterSubmit(context) {}
          return { afterSubmit: afterSubmit };
        });
      </textarea>
      <textarea id="mediaitemtxt" name="mediaitemtxt" style="display: none">
        define(['N/file'], function(file) {
          function beforeSubmit(context) {}
          return { beforeSubmit: beforeSubmit };
        });
      </textarea>
    `;

    const visibleSource = readVisibleSuiteScriptSource(document);

    expect(visibleSource).toContain('N/runtime');
    expect(visibleSource).not.toContain('N/file');
    expect(parseSuiteScriptEntryPoints(visibleSource)).toEqual([
      'afterSubmit',
    ]);
  });

  it('parses AMD require and ESM imports while ignoring comments and string examples', () => {
    const source = `
      // define(['N/ignored-comment'], function() {});
      const example = "require(['N/ignored-string'])";
      import record from 'N/record';
      import '../shared/bootstrap';
      export { format } from 'SuiteScripts/acme/format';
      require(['N/runtime', './relative/helper'], function(runtime) {});
      async function loadOptional() { return import('N/search'); }
      function beforeLoad(context) {}
      // function afterSubmit(context) {}
    `;

    const analysis = analyzeSuiteScriptModuleNavigatorSource(source);

    expect(analysis.modules.map((module) => module.path)).toEqual([
      'N/record',
      '../shared/bootstrap',
      'SuiteScripts/acme/format',
      'N/runtime',
      './relative/helper',
      'N/search',
    ]);
    expect(analysis.entryPoints).toEqual(['beforeLoad']);
    expect(analysis.dependenciesObserved).toBe(6);
    expect(analysis.dependenciesTruncated).toBe(false);
  });

  it('publishes the hardened 0.2 manifest contract', () => {
    expect(suiteScriptModuleNavigatorManifest.version).toBe('0.2.0');
    expect(suiteScriptModuleNavigatorManifest.riskLevel).toBe('export');
    expect(suiteScriptModuleNavigatorManifest.cleanupRequired).toBe(true);
    expect(suiteScriptModuleNavigatorManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(suiteScriptModuleNavigatorManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
  });

  it('reads and reloads embedded Classic source while keeping the panel in the Next host', async () => {
    vi.useFakeTimers();
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = '<textarea id="mediaitemtxt"></textarea>';
    const nativeSource = contentDocument.querySelector<HTMLTextAreaElement>('#mediaitemtxt')!;
    nativeSource.value = "define(['N/record'], function() {});";
    const container = document.createElement('section');
    document.body.append(container);

    suiteScriptModuleNavigatorEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NETSUITE_URL,
    }, makeHelpers());

    expect(container.textContent).toContain('N/record');
    expect(contentDocument.querySelector('[data-nsp-suitescript-module-navigator]')).toBeNull();
    nativeSource.value = "define(['N/query'], function() {});";
    const reload = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Reload visible source')!;
    reload.click();
    await vi.runAllTimersAsync();
    expect(container.textContent).toContain('N/query');
    expect(container.textContent).not.toContain('N/record');
  });

  it('fails closed for external, stale, login, Notice, permission, and error targets', () => {
    expect(
      qualifySuiteScriptModuleNavigatorTarget(
        'https://example.com/app/common/media/mediaitem.nl?id=42',
        document,
        NETSUITE_URL,
      ).allowed,
    ).toBe(false);
    expect(
      qualifySuiteScriptModuleNavigatorTarget(
        NETSUITE_URL,
        document,
        `${NETSUITE_URL}&changed=T`,
      ).reason,
    ).toContain('target changed');

    for (const blocked of [
      { title: 'NetSuite Login', html: '' },
      { title: 'Notice', html: '' },
      { title: '', html: '<p>Permission Violation: You do not have permission.</p>' },
      { title: '', html: '<p>Unexpected Error</p>' },
      { title: '', html: '<p>Your session has timed out.</p>' },
    ]) {
      document.title = blocked.title;
      document.body.innerHTML = blocked.html;
      expect(
        qualifySuiteScriptModuleNavigatorTarget(
          NETSUITE_URL,
          document,
          NETSUITE_URL,
        ).allowed,
      ).toBe(false);
    }
  });

  it('acknowledges analysis immediately and suppresses duplicate actions', async () => {
    vi.useFakeTimers();
    const helpers = makeHelpers();
    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source: "define(['N/record'], function() {});" }, url: NETSUITE_URL },
      helpers,
    );
    const source = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="SuiteScript source"]',
    )!;
    const analyze = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Analyze dependencies',
    ) as HTMLButtonElement;
    source.value = "define(['N/search'], function() {});";
    source.dispatchEvent(new Event('input'));

    analyze.click();
    analyze.click();
    expect(analyze.textContent).toBe('Analyzing...');
    expect(analyze.disabled).toBe(true);
    expect(analyze.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'Analyzing dependencies',
    );
    expect((helpers.setBusy as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([busy]) => busy === true,
    )).toHaveLength(1);

    await vi.runAllTimersAsync();
    expect(analyze.textContent).toBe('Analyze dependencies');
    expect(analyze.disabled).toBe(false);
    expect(container.textContent).toContain('N/search');
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'Analysis complete',
    );
  });

  it('copies only bounded analysis data and rejects stale source or navigation', async () => {
    let releaseClipboard!: () => void;
    const writeText = vi.fn((_text: string) => new Promise<void>((resolve) => {
      releaseClipboard = resolve;
    }));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const rawSecret = 'password = highly-sensitive-value';
    const panelSource = `define(['N/runtime'], function() { ${rawSecret}; });`;
    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source: panelSource }, url: NETSUITE_URL },
      makeHelpers(),
    );
    const copyJson = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Copy analysis JSON',
    ) as HTMLButtonElement;

    copyJson.click();
    copyJson.click();
    expect(copyJson.textContent).toBe('Copying...');
    expect(copyJson.disabled).toBe(true);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).not.toContain(rawSecret);
    expect(JSON.parse(writeText.mock.calls[0][0])).toMatchObject({
      capture: { dependenciesCaptured: 1, dependenciesObserved: 1 },
      modules: [{ path: 'N/runtime' }],
    });
    releaseClipboard();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy analysis JSON'));

    const source = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="SuiteScript source"]',
    )!;
    source.value += '\n// changed';
    source.dispatchEvent(new Event('input'));
    copyJson.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'Source changed',
    );

    const navigationContainer = document.createElement('div');
    document.body.append(navigationContainer);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      navigationContainer,
      { panelInput: { source: panelSource }, url: NETSUITE_URL },
      makeHelpers(),
    );
    window.location.href = `${NETSUITE_URL}&changed=T`;
    const copyPath = navigationContainer.querySelector<HTMLButtonElement>(
      'button[data-module-index="0"]',
    )!;
    copyPath.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(navigationContainer.querySelector('[role="status"]')?.textContent).toContain(
      'target changed',
    );
  });

  it('cleans up the selection-based clipboard fallback', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });
    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source: "define(['N/file'], function() {});" }, url: NETSUITE_URL },
      makeHelpers(),
    );

    container.querySelector<HTMLButtonElement>('button[data-module-index="0"]')!.click();
    await vi.waitFor(() => expect(execCommand).toHaveBeenCalledWith('copy'));
    expect(document.querySelector('textarea[readonly]')).toBeNull();
  });

  it('bounds clipboard waiting and restores the initiating control', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn((_text: string) => new Promise<void>(() => undefined));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source: "define(['N/query'], function() {});" }, url: NETSUITE_URL },
      makeHelpers(),
    );
    const copyJson = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Copy analysis JSON',
    ) as HTMLButtonElement;

    copyJson.click();
    expect(copyJson.textContent).toBe('Copying...');
    await vi.advanceTimersByTimeAsync(2_500);
    expect(copyJson.textContent).toBe('Copy analysis JSON');
    expect(copyJson.disabled).toBe(false);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'Clipboard timed out',
    );
  });

  it('caps captured dependencies and rendered rows with explicit completeness', () => {
    const dependencyNames = Array.from(
      { length: SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT + 1 },
      (_, index) => `'SuiteScripts/lib/module-${index}'`,
    );
    const source = `define([${dependencyNames.join(',')}], function() {});`;
    const analysis = analyzeSuiteScriptModuleNavigatorSource(source);
    expect(analysis.dependenciesObserved).toBe(
      SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT + 1,
    );
    expect(analysis.modules).toHaveLength(SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT);
    expect(analysis.dependenciesTruncated).toBe(true);
    expect(serializeSuiteScriptModuleNavigatorAnalysis(analysis)).toContain(
      '"dependenciesTruncated": true',
    );

    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source }, url: NETSUITE_URL },
      makeHelpers(),
    );
    expect(container.querySelectorAll('tbody tr')).toHaveLength(
      SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT,
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      '750 row(s) omitted',
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'dependency capture capped',
    );
  });

  it('reports truncation for oversized panel input without retaining raw overflow', () => {
    const overflowMarker = 'DO_NOT_RETAIN_THIS_OVERFLOW';
    const source = `${"define(['N/record'], function() {});"}${' '.repeat(100_000)}${overflowMarker}`;
    const container = document.createElement('div');
    document.body.append(container);
    suiteScriptModuleNavigatorEntry.renderPanel?.(
      container,
      { panelInput: { source }, url: NETSUITE_URL },
      makeHelpers(),
    );

    const textarea = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="SuiteScript source"]',
    )!;
    expect(textarea.value).toHaveLength(100_000);
    expect(textarea.value).not.toContain(overflowMarker);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'source truncated to 100,000 characters',
    );
  });

  it('removes the panel and event listeners when its lifecycle scope is disposed', async () => {
    document.body.innerHTML = `
      <textarea id="mediaitemtxt">
        define(['N/record'], function(record) { return {}; });
      </textarea>
    `;
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      'clipboard',
    );
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const container = document.createElement('div');
    document.body.append(container);
    const scope = new LifecycleScope();

    try {
      suiteScriptModuleNavigatorEntry.renderPanel?.(
        container,
        { scope, url: NETSUITE_URL },
        makeHelpers(),
      );
      const copyButton = container.querySelector<HTMLButtonElement>(
        'button[data-module-index="0"]',
      )!;

      copyButton.click();
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledWith('N/record');

      writeText.mockClear();
      await scope.dispose();
      expect(
        container.querySelector(
          '[data-nsp-suitescript-module-navigator="1"]',
        ),
      ).toBeNull();

      copyButton.click();
      await Promise.resolve();
      expect(writeText).not.toHaveBeenCalled();
    } finally {
      if (originalClipboard) {
        Object.defineProperty(
          navigator,
          'clipboard',
          originalClipboard,
        );
      } else {
        delete (navigator as unknown as { clipboard?: Clipboard }).clipboard;
      }
    }
  });
});
