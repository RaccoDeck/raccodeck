// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import relatedRecordsTreeLiteEntry, {
  RELATED_RECORD_LINK_CANDIDATE_LIMIT,
  RELATED_RECORD_LINK_LIMIT,
  buildRelatedRecordsTreeReport,
  collectRelatedRecordLinks,
  evaluateRelatedRecordsTreePage,
  renderRelatedRecordsTreeLitePanel,
  writeRelatedRecordsClipboardText,
} from '../src/modules/related-records-tree-lite/module.entry';
import { relatedRecordsTreeLiteManifest } from '../src/modules/related-records-tree-lite/module.manifest';

const BASE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';

describe('related records tree lite', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL(BASE_URL);
    document.documentElement.innerHTML = '<head><title>Sales Order</title></head><body></body>';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('allows authenticated record views and rejects unsafe or blocked sources', () => {
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL)).toMatchObject({ allowed: true });
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL.replace('https:', 'http:')).allowed).toBe(false);
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL.replace('id=6606', 'e=T&id=6606')).allowed).toBe(false);
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL.replace('?id=6606', '')).allowed).toBe(false);
    expect(evaluateRelatedRecordsTreePage(document, 'https://example.com/app/accounting/transactions/salesord.nl?id=6606').allowed).toBe(false);

    document.body.innerHTML = '<script>const fallback = "Unexpected error";</script><p hidden>Page not found</p><main>Sales Order</main>';
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL).allowed).toBe(true);

    document.body.innerHTML = '<main>Your session has <strong>timed out</strong>.</main>';
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL).allowed).toBe(false);

    document.body.innerHTML = '<input type="password">';
    expect(evaluateRelatedRecordsTreePage(document, BASE_URL).allowed).toBe(false);
  });

  it('reads embedded Classic links while rendering only in the Next host panel', () => {
    expect(relatedRecordsTreeLiteManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'supported',
    });
    expect(relatedRecordsTreeLiteManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001">Invoice 1001</a>`;
    const container = document.createElement('section');
    document.body.append(container);

    relatedRecordsTreeLiteEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: BASE_URL,
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.textContent).toContain('Invoice 1001');
    expect(contentDocument.querySelector('table')).toBeNull();
    expect(container.querySelector('table')?.ownerDocument).toBe(document);
  });

  it('supports stable saved-search identities and sanitizes the source URL', () => {
    const source = 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=79&csrf=secret&whence=4#row';
    const result = evaluateRelatedRecordsTreePage(document, source);

    expect(result.allowed).toBe(true);
    expect(result.url).toBe('https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=79');
  });

  it('collects only visible, same-origin, identified links and emits minimal URLs', () => {
    document.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001&csrf=secret&whence=9#frag">Invoice 1001</a>
      <a href="/app/accounting/transactions/custinvc.nl?id=1001&e=T">Duplicate edit URL</a>
      <a href="/app/common/entity/custjob.nl?id=312&token=secret">Customer ACME</a>
      <a href="/app/common/custom/custrecordentry.nl?id=44&rectype=123">Custom record</a>
      <a href="/app/common/search/searchresults.nl?searchid=79">Related search</a>
      <a href="/app/common/entity/custjob.nl?id=316" aria-label="Accessible icon link"></a>
      <a href="/app/common/entity/custjob.nl">Missing identity</a>
      <a hidden href="/app/common/entity/custjob.nl?id=313">Hidden</a>
      <div id="nsp-command-center"><a href="/app/common/entity/custjob.nl?id=314">RaccoDeck owned</a></div>
      <a href="https://example.com/app/common/entity/custjob.nl?id=315">External</a>
    `;

    const links = collectRelatedRecordLinks(document, BASE_URL);

    expect(links).toHaveLength(5);
    expect(links.map((link) => link.category)).toEqual(['custom', 'entity', 'entity', 'other', 'transaction']);
    expect(links.find((link) => link.id === '316')?.text).toBe('Accessible icon link');
    expect(links.find((link) => link.id === '1001')?.url).toBe(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=1001',
    );
    expect(links.every((link) => !/[#]|csrf|token|whence|[?&]e=/i.test(link.url))).toBe(true);
  });

  it('bounds both candidate scanning and captured output', () => {
    document.body.innerHTML = Array.from(
      { length: RELATED_RECORD_LINK_CANDIDATE_LIMIT + 1 },
      (_, index) => `<a href="/app/accounting/transactions/custinvc.nl?id=${index + 1}">Invoice ${index + 1}</a>`,
    ).join('');

    const report = buildRelatedRecordsTreeReport(document, BASE_URL);

    expect(report.capture).toMatchObject({
      linkCandidatesCaptured: RELATED_RECORD_LINK_CANDIDATE_LIMIT,
      linkCandidatesTotal: RELATED_RECORD_LINK_CANDIDATE_LIMIT + 1,
      linksCaptured: RELATED_RECORD_LINK_LIMIT,
      linksDisplayed: 100,
      truncated: true,
    });
    expect(report.links).toHaveLength(RELATED_RECORD_LINK_LIMIT);
    expect(report.links.some((link) => link.id === String(RELATED_RECORD_LINK_CANDIDATE_LIMIT + 1))).toBe(false);
  });

  it('fails closed when the document target no longer matches the requested record', () => {
    const report = buildRelatedRecordsTreeReport(document, BASE_URL.replace('6606', '6607'));

    expect(report.supportedPage).toBe(false);
    expect(report.supportReason).toContain('target changed');
    expect(report.links).toEqual([]);

    (window as any).happyDOM?.setURL(`${BASE_URL}&e=T`);
    const changedToEdit = buildRelatedRecordsTreeReport(document, BASE_URL);
    expect(changedToEdit.supportedPage).toBe(false);
    expect(changedToEdit.supportReason).toContain('target changed');
  });

  it('renders bounded explicit links and a complete sanitized report', () => {
    document.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001&csrf=secret">Invoice 1001</a>
      <a href="/app/common/entity/custjob.nl?id=312">Customer ACME</a>
    `;
    const container = document.createElement('section');

    renderRelatedRecordsTreeLitePanel(container, BASE_URL);

    expect(container.textContent).toContain('2 visible related NetSuite link(s)');
    expect(container.textContent).toContain('transaction (1/1)');
    const openLinks = [...container.querySelectorAll<HTMLAnchorElement>('a')];
    expect(openLinks).toHaveLength(2);
    expect(openLinks.every((link) => link.target === '_blank' && link.rel === 'noopener noreferrer')).toBe(true);
    expect(openLinks.every((link) => !link.href.includes('csrf'))).toBe(true);
  });

  it('acknowledges copy immediately and prevents duplicate writes', async () => {
    document.body.innerHTML = '<a href="/app/accounting/transactions/custinvc.nl?id=1001">Invoice 1001</a>';
    let resolveCopy: (() => void) | undefined;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    renderRelatedRecordsTreeLitePanel(container, BASE_URL);
    const button = container.querySelector<HTMLButtonElement>('button')!;

    button.click();
    button.click();

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Copy JSON started.');
    expect(writeText).toHaveBeenCalledTimes(1);
    resolveCopy?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(button.textContent).toBe('Copied');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Copy JSON copied.');
  });

  it('uses and cleans up the selection fallback when clipboard access fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });

    await expect(writeRelatedRecordsClipboardText('safe report')).resolves.toBeUndefined();

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea[readonly]')).toBeNull();
  });

  it('keeps unsupported and failed-copy states visible and non-destructive', async () => {
    const unsupported = document.createElement('section');
    renderRelatedRecordsTreeLitePanel(unsupported, 'https://example.com/app/common/entity/custjob.nl?id=1');
    expect(unsupported.querySelector('[role="status"]')?.textContent).toContain('HTTPS NetSuite');
    expect(unsupported.querySelector('button')).toBeNull();

    document.body.innerHTML = '<a href="/app/common/entity/custjob.nl?id=312">Customer ACME</a>';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    const container = document.createElement('section');
    renderRelatedRecordsTreeLitePanel(container, BASE_URL);
    const button = container.querySelector<HTMLButtonElement>('button')!;
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe('Retry copy'));
    expect(button.disabled).toBe(false);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('failed');
    expect(document.querySelector('textarea')).toBeNull();
  });
});
