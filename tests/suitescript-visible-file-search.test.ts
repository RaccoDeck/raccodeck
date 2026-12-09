// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import suiteScriptVisibleFileSearchEntry, {
  SUITESCRIPT_CONTEXT_LIMIT,
  SUITESCRIPT_DISPLAY_LIMIT,
  SUITESCRIPT_MATCH_LIMIT,
  SUITESCRIPT_QUERY_LIMIT,
  SUITESCRIPT_SOURCE_CANDIDATE_LIMIT,
  SUITESCRIPT_SOURCE_LIMIT,
  SUITESCRIPT_SOURCE_TEXT_LIMIT,
  buildSuiteScriptSearchReport,
  collectVisibleSuiteScriptSourcesWithReport,
  qualifySuiteScriptVisibleFileSearchTarget,
  renderSuiteScriptVisibleFileSearchPanel,
  suiteScriptMatchesToCsv,
} from '../src/modules/suitescript-visible-file-search/module.entry';
import { suiteScriptVisibleFileSearchManifest } from '../src/modules/suitescript-visible-file-search/module.manifest';

const FILE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203&e=T&token=secret#private';
const SAFE_FILE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203&e=T';
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');

function source(id: string, body = 'record.load({ type: "customer", id: 1 });'): string {
  return `<textarea id="${id}">define(['N/record'], function(record) {\n${body}\n});</textarea>`;
}

describe('SuiteScript File Search 0.2', () => {
  beforeEach(() => {
    location.href = FILE_URL;
    document.documentElement.innerHTML = '<head><title>SuiteScript File</title></head><body></body>';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    if (originalExecCommand) Object.defineProperty(document, 'execCommand', originalExecCommand);
    else delete (document as unknown as { execCommand?: unknown }).execCommand;
    document.documentElement.innerHTML = '';
  });

  it('requires an exact authenticated same-origin HTTPS NetSuite application target', () => {
    expect(qualifySuiteScriptVisibleFileSearchTarget(FILE_URL, document, FILE_URL)).toEqual({
      allowed: true,
      url: SAFE_FILE_URL,
    });
    expect(qualifySuiteScriptVisibleFileSearchTarget('https://example.com/app/common/media/mediaitem.nl', document, FILE_URL).allowed).toBe(false);
    expect(qualifySuiteScriptVisibleFileSearchTarget(FILE_URL, document, `${SAFE_FILE_URL}&changed=1`).reason).toContain('target changed');
    document.title = 'Notice';
    expect(qualifySuiteScriptVisibleFileSearchTarget(FILE_URL, document, FILE_URL).reason).toContain('unavailable');
    document.title = 'SuiteScript File';
    document.body.innerHTML = '<input type="password">';
    expect(qualifySuiteScriptVisibleFileSearchTarget(FILE_URL, document, FILE_URL).allowed).toBe(false);
  });

  it('collects only bounded unique visible non-RaccoDeck source blocks', () => {
    document.body.innerHTML = `
      ${source('visible')}
      ${source('duplicate')}
      <div hidden>${source('hidden')}</div>
      <div data-nsp-workbench>${source('owned')}</div>
      <div class="CodeMirror-code" id="editor"><code>define(['N/search'], function(search) { return search; });</code></div>
    `;
    let collection = collectVisibleSuiteScriptSourcesWithReport(document);
    expect(collection.sources.map((item) => item.id)).toEqual(['visible', 'editor']);
    expect(collection.capture).toMatchObject({ sourcesCaptured: 2, truncated: false });

    document.body.innerHTML = Array.from({ length: SUITESCRIPT_SOURCE_LIMIT + 2 }, (_, index) =>
      source(`source-${index}`, `record.load({ id: ${index} });`)).join('');
    collection = collectVisibleSuiteScriptSourcesWithReport(document);
    expect(collection.sources).toHaveLength(SUITESCRIPT_SOURCE_LIMIT);
    expect(collection.capture.truncated).toBe(true);

    document.body.innerHTML = [
      ...Array.from({ length: SUITESCRIPT_SOURCE_CANDIDATE_LIMIT + 1 }, () => '<textarea hidden>plain</textarea>'),
      source('outside-bound'),
    ].join('');
    collection = collectVisibleSuiteScriptSourcesWithReport(document);
    expect(collection.capture.candidateSourcesExamined).toBe(SUITESCRIPT_SOURCE_CANDIDATE_LIMIT);
    expect(collection.sources).toHaveLength(0);
    expect(collection.capture.truncated).toBe(true);
  });

  it('caps source text, queries, contexts, and matches with explicit metadata', () => {
    document.body.innerHTML = source('large', `const marker = "${'x'.repeat(SUITESCRIPT_SOURCE_TEXT_LIMIT)}";`);
    let collection = collectVisibleSuiteScriptSourcesWithReport(document);
    expect(collection.sources[0].text.length).toBe(SUITESCRIPT_SOURCE_TEXT_LIMIT);
    expect(collection.sources[0].truncated).toBe(true);
    expect(collection.capture.truncated).toBe(true);

    document.body.innerHTML = source('matches', Array.from({ length: SUITESCRIPT_MATCH_LIMIT + 1 }, (_, index) =>
      `const needle${index} = record.load({ id: ${index} });`).join('\n'));
    const report = buildSuiteScriptSearchReport(document, `record.load${'x'.repeat(SUITESCRIPT_QUERY_LIMIT)}`, {}, FILE_URL, FILE_URL);
    expect(report.query).toHaveLength(SUITESCRIPT_QUERY_LIMIT);

    const capped = buildSuiteScriptSearchReport(document, 'record.load', {}, FILE_URL, FILE_URL);
    expect(capped.matches).toHaveLength(SUITESCRIPT_MATCH_LIMIT);
    expect(capped.capture.matchesTruncated).toBe(true);
    expect(capped.capture.truncated).toBe(true);
    expect(capped.matches.every((match) => match.context.length <= SUITESCRIPT_CONTEXT_LIMIT)).toBe(true);
  });

  it('sanitizes and redacts matched context and formula-neutralizes CSV cells', () => {
    document.body.innerHTML = `
      <textarea id="media" aria-label="=CMD">define(['N/record'], function(record) {
        const token = "secret"; const link = "${FILE_URL}"; record.load({ id: 1 });
      });</textarea>
    `;
    const report = buildSuiteScriptSearchReport(document, 'record.load', {}, FILE_URL, FILE_URL);
    expect(report.url).toBe(SAFE_FILE_URL);
    expect(report.matches).toHaveLength(1);
    expect(report.matches[0].context).toContain('[redacted]');
    expect(report.matches[0].context).not.toContain('token=secret');
    expect(report.matches[0].context).not.toContain('#private');
    expect(suiteScriptMatchesToCsv(report.matches)).toContain("'=CMD");
  });

  it('renders a bounded table and exposes immediate duplicate-safe copy feedback', async () => {
    document.body.innerHTML = source('media');
    const container = document.createElement('div');
    document.body.append(container);
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderSuiteScriptVisibleFileSearchPanel(container, { url: FILE_URL });
    const copy = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Copy JSON')!;

    copy.click();
    copy.click();
    expect(copy.disabled).toBe(true);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(copy.textContent).toBe('Copying...');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Copying JSON...');
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(SUITESCRIPT_DISPLAY_LIMIT);

    resolveCopy();
    await vi.waitFor(() => expect(copy.disabled).toBe(false));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('JSON copied');
  });

  it('uses a removable selection fallback and rejects stale copy targets', async () => {
    document.body.innerHTML = source('media');
    const container = document.createElement('div');
    document.body.append(container);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    renderSuiteScriptVisibleFileSearchPanel(container, { url: FILE_URL });
    const copy = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Copy CSV')!;

    copy.click();
    await vi.waitFor(() => expect(execCommand).toHaveBeenCalledWith('copy'));
    expect(document.querySelector('textarea[readonly]')).toBeNull();

    document.querySelector<HTMLTextAreaElement>('#media')!.value += '\n// changed';
    copy.click();
    await Promise.resolve();
    expect(execCommand).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Visible source changed');
    document.querySelector<HTMLTextAreaElement>('#media')!.value = "define(['N/record'], function(record) {\nrecord.load({ type: \"customer\", id: 1 });\n});";

    window.history.replaceState({}, '', `${SAFE_FILE_URL}&changed=1`);
    copy.click();
    await Promise.resolve();
    expect(execCommand).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('refreshes visible sources and removes pending UI through the lifecycle scope', async () => {
    document.body.innerHTML = source('first');
    const container = document.createElement('div');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderSuiteScriptVisibleFileSearchPanel(container, { scope, url: FILE_URL });
    const refresh = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Refresh visible source')!;
    document.body.insertAdjacentHTML('beforeend', source('second', 'search.run();'));

    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(container.textContent).toContain('2 visible SuiteScript source block(s)'));

    refresh.click();
    await scope.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.querySelector('[data-nsp-suitescript-visible-file-search="1"]')).toBeNull();
  });

  it('publishes the hardened module as version 0.2', () => {
    expect(suiteScriptVisibleFileSearchManifest.version).toBe('0.2.0');
    expect(suiteScriptVisibleFileSearchManifest.defaultEnabled).toBe(false);
    expect(suiteScriptVisibleFileSearchManifest.riskLevel).toBe('export');
    expect(suiteScriptVisibleFileSearchManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(suiteScriptVisibleFileSearchManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
  });

  it('searches and refreshes embedded Classic source while rendering in the Next host', async () => {
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = source('embedded', 'record.load({ id: 1 });');
    const container = document.createElement('section');
    document.body.append(container);

    suiteScriptVisibleFileSearchEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: FILE_URL,
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.textContent).toContain("define(['N/record']");
    expect(contentDocument.querySelector('[data-nsp-suitescript-visible-file-search]')).toBeNull();
    contentDocument.querySelector<HTMLTextAreaElement>('#embedded')!.value =
      "define(['N/query'], function(query) { query.runSuiteQL({ query: 'SELECT 1' }); });";
    const searchInput = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    searchInput.value = 'query.runSuiteQL';
    searchInput.dispatchEvent(new Event('input'));
    const refresh = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Refresh visible source')!;
    refresh.click();
    await vi.waitFor(() => expect(container.textContent).toContain('query.runSuiteQL'));
    expect(container.querySelector('table')?.ownerDocument).toBe(document);
  });
});
