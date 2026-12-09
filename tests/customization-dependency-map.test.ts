// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import customizationDependencyMapEntry, {
  buildCustomizationMermaid,
  buildCustomizationDependencyReport,
  collectCustomizationDependencies,
  evaluateCustomizationDependencyPage,
  renderCustomizationDependencyMapPanel,
  writeCustomizationClipboardText,
} from '../src/modules/customization-dependency-map/module.entry';
import { customizationDependencyMapManifest } from '../src/modules/customization-dependency-map/module.manifest';

const BASE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
const NEXT_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

describe('customization dependency map', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL(BASE_URL);
    document.documentElement.innerHTML = '<head><title>Sales Order</title></head><body></body>';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('classifies visible same-origin customization links', () => {
    document.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=12">User Event Script</a>
      <a href="/app/common/scripting/scriptdeployment.nl?id=34">Deployment</a>
      <a href="/app/common/search/savedsearch.nl?id=56">Saved Search</a>
      <a href="/app/common/media/mediaitem.nl?id=78&csrf=secret&whence=volatile#frag">SuiteScript File</a>
      <a href="https://example.com/app/common/scripting/script.nl?id=99">External</a>
      <a hidden href="/app/common/scripting/script.nl?id=100">Hidden</a>
      <div id="nsp-command-center"><a href="/app/common/scripting/script.nl?id=101">Owned</a></div>
    `;

    const dependencies = collectCustomizationDependencies(document, BASE_URL);

    expect(dependencies.map((dependency) => [dependency.type, dependency.id, dependency.label])).toEqual([
      ['deployment', '34', 'Deployment'],
      ['file-cabinet', '78', 'SuiteScript File'],
      ['saved-search', '56', 'Saved Search'],
      ['script', '12', 'User Event Script'],
    ]);
    expect(dependencies.find((dependency) => dependency.id === '78')?.url).toBe(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=78',
    );
  });

  it('reads embedded Classic dependencies while rendering only in the Next host panel', () => {
    (window as any).happyDOM?.setURL(NEXT_URL);
    expect(customizationDependencyMapManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'supported',
    });
    expect(customizationDependencyMapManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=12">Embedded User Event</a>`;
    const container = document.createElement('section');
    document.body.append(container);

    customizationDependencyMapEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_URL,
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.textContent).toContain('Embedded User Event');
    expect(contentDocument.querySelector('table')).toBeNull();
    expect(container.querySelector('table')?.ownerDocument).toBe(document);
  });

  it('fails closed on blocked and unsupported pages', () => {
    expect(evaluateCustomizationDependencyPage(document, BASE_URL).allowed).toBe(true);
    expect(evaluateCustomizationDependencyPage(document, NEXT_URL)).toMatchObject({
      allowed: true,
      url: NEXT_URL,
    });
    expect(evaluateCustomizationDependencyPage(document, 'https://example.com/app/common/custom/custrecord.nl?id=1').allowed).toBe(false);
    expect(evaluateCustomizationDependencyPage(document, 'https://td3050000.app.netsuite.com/app/center/card.nl').allowed).toBe(false);
    expect(evaluateCustomizationDependencyPage(document, 'https://td3050000.app.netsuite.com/next/../app/login/secure/enterpriselogin.nl').allowed).toBe(false);

    document.body.innerHTML = '<script>const fallback = "Unexpected error";</script><p hidden>Page not found</p><main>Customization</main>';
    expect(evaluateCustomizationDependencyPage(document, NEXT_URL).allowed).toBe(true);

    document.body.innerHTML = '<main>Unexpected <strong>error</strong></main>';
    expect(evaluateCustomizationDependencyPage(document, NEXT_URL).allowed).toBe(false);

    document.body.innerHTML = '<input type="password">';
    expect(evaluateCustomizationDependencyPage(document, BASE_URL).allowed).toBe(false);
  });

  it('reports bounded capture and sanitized source URLs', () => {
    document.body.innerHTML = '<a href="/app/common/scripting/script.nl?id=12&h=secret">Script</a>';

    const report = buildCustomizationDependencyReport(document, `${BASE_URL}&csrf=secret#frag`);

    expect(report).toMatchObject({
      capture: {
        dependenciesCaptured: 1,
        linkCandidatesCaptured: 1,
        linkCandidatesTotal: 1,
        truncated: false,
      },
      supportedPage: true,
    });
    expect(report.url).not.toContain('csrf');
    expect(report.url).not.toContain('#frag');
    expect(report.dependencies[0]?.url).not.toContain('h=secret');
    expect(buildCustomizationDependencyReport(document, BASE_URL.replace('6606', '6607')).supportedPage).toBe(false);
  });

  it('bounds candidate scanning and dependency output', () => {
    document.body.innerHTML = Array.from(
      { length: 2_001 },
      (_, index) => `<a href="/app/common/scripting/script.nl?id=${index + 1}">Script ${index + 1}</a>`,
    ).join('');

    const report = buildCustomizationDependencyReport(document, BASE_URL);

    expect(report.capture).toEqual({
      dependenciesCaptured: 500,
      linkCandidatesCaptured: 2_000,
      linkCandidatesTotal: 2_001,
      truncated: true,
    });
    expect(report.dependencies).toHaveLength(500);
    expect(report.dependencies.some((dependency) => dependency.id === '2001')).toBe(false);
  });

  it('builds a Mermaid dependency sketch', () => {
    const mermaid = buildCustomizationMermaid(
      [
        {
          id: '12',
          label: 'User Event Script',
          type: 'script',
          url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12',
        },
      ],
      'Sales Order',
    );

    expect(mermaid).toContain('graph LR');
    expect(mermaid).toContain('Sales Order');
    expect(mermaid).toContain('script: User Event Script');
    const hostile = buildCustomizationMermaid([], 'Bad<script> `"] --> injected["node');
    expect(hostile).not.toContain('source --> injected');
    expect(hostile).not.toContain('<script>');
    expect(hostile).not.toContain('`');
  });

  it('renders a read-only panel', () => {
    document.body.innerHTML = '<a href="https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9">Approval Workflow</a>';
    const container = document.createElement('div');

    renderCustomizationDependencyMapPanel(container);

    expect(container.textContent).toContain('1 visible NetSuite customization');
    expect(container.textContent).toContain('workflow');
    expect(container.textContent).toContain('Approval Workflow');
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  it('acknowledges copy immediately and prevents duplicate requests', async () => {
    document.body.innerHTML = '<a href="/app/common/workflow/setup/workflow.nl?id=9">Approval Workflow</a>';
    const container = document.createElement('div');
    document.body.append(container);
    let resolveCopy: (() => void) | undefined;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderCustomizationDependencyMapPanel(container);
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'Copy JSON')!;

    button.click();
    button.click();

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Copying...');
    expect(container.querySelector('[role="status"]')?.textContent).toContain('started');
    expect(writeText).toHaveBeenCalledTimes(1);

    resolveCopy?.();
    await vi.waitFor(() => expect(button.textContent).toBe('Copied'));
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('falls back to a temporary selection and always removes it', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });

    await expect(writeCustomizationClipboardText('safe payload')).resolves.toBeUndefined();

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('exposes a retry state when both clipboard paths fail', async () => {
    document.body.innerHTML = '<a href="/app/common/workflow/setup/workflow.nl?id=9">Approval Workflow</a>';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    const container = document.createElement('div');
    document.body.append(container);
    renderCustomizationDependencyMapPanel(container);
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'Copy Mermaid')!;

    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe('Retry copy'));

    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toContain('failed');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it.each(['disable', 'route', 'reopen'] as const)('does not fallback or update another dependency panel after a held copy and %s', async reason => {
    document.body.innerHTML = '<a href="/app/common/scripting/script.nl?id=12">Script</a>';
    const container = document.createElement('section'); document.body.append(container);
    const scope = new LifecycleScope();
    let reject!: (error: Error) => void;
    const writeText = vi.fn(() => new Promise<void>((_resolve, rejectCopy) => { reject = rejectCopy; }));
    const execCommand = vi.fn(() => true);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    renderCustomizationDependencyMapPanel(container, document, BASE_URL, { url: BASE_URL, scope });
    const button = Array.from(container.querySelectorAll('button')).find(item => item.textContent === 'Copy Mermaid')!;
    button.click(); expect(writeText).toHaveBeenCalledOnce();
    const captured = writeText.mock.calls[0] as unknown[];
    expect(captured[0]).toContain('Sales Order'); document.title = 'New title';
    if (reason === 'disable') await scope.dispose();
    if (reason === 'route') (window as any).happyDOM.setURL(BASE_URL.replace('6606', '6607'));
    if (reason === 'reopen') renderCustomizationDependencyMapPanel(container, document, BASE_URL, { url: BASE_URL });
    const after = container.textContent;
    reject(new Error('denied after invalidation'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(execCommand).not.toHaveBeenCalled();
    if (reason === 'route') expect(container.textContent).toBe('');
    else expect(container.textContent).toBe(after);
    expect(button.textContent).not.toBe('Copied');
    await scope.dispose();
  });
});
