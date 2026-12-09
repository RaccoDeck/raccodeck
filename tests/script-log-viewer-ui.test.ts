// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const runReadOnlySuiteQlMock = vi.hoisted(() => vi.fn());

vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runReadOnlySuiteQl: runReadOnlySuiteQlMock,
}));

import entry, {
  formatLogBadge,
  linkifyRecordReferences,
  renderLogDetailContent,
} from '../src/modules/script-log-viewer-ui/module.entry';
import { scriptLogViewerUiManifest } from '../src/modules/script-log-viewer-ui/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';

const helpers = () => ({
  close: vi.fn(),
  openFeature: vi.fn().mockResolvedValue(undefined),
  setBusy: vi.fn(),
  setStatus: vi.fn(),
});

describe('script-log-viewer-ui', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl');
    document.documentElement.innerHTML = '<head></head><body></body>';
    runReadOnlySuiteQlMock.mockReset();
  });

  it('renders in its owner document and safely escapes SuiteQL filters', async () => {
    const panelFrame = document.createElement('iframe');
    document.body.append(panelFrame);
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    runReadOnlySuiteQlMock.mockResolvedValue({
      ok: true,
      data: {
        rows: [{ date: '2026-08-19', type: 'AUDIT', script_name: 'OBrien', title: 'Safe', detail: 'Visible log' }],
      },
    });

    await entry.renderPanel?.(container, { url: window.location.href, uiAdapter: resolveNetSuiteUiAdapter(document) }, helpers());
    const inputs = container.querySelectorAll<HTMLInputElement>('input');
    inputs[0].value = "O'Brien'; DELETE FROM scriptNote; --";
    inputs[1].value = "title' OR '1'='1";
    container.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain('Visible log'));

    const query = String(runReadOnlySuiteQlMock.mock.calls[0][0]);
    expect(query).toContain("O''Brien''; DELETE FROM scriptNote; --");
    expect(query).toContain("title'' OR ''1''=''1");
    expect(panelDocument.querySelector('table')).toBeTruthy();
    expect(document.querySelector('table')).toBeNull();
  });

  it('formats Redwood status badges for log types with SVG icons', () => {
    const debugBadge = formatLogBadge(document, 'DEBUG');
    expect(debugBadge.className).toContain('nsp-log-debug');
    expect(debugBadge.textContent).toContain('DEBUG');

    const auditBadge = formatLogBadge(document, 'AUDIT');
    expect(auditBadge.className).toContain('nsp-log-audit');

    const errorBadge = formatLogBadge(document, 'ERROR');
    expect(errorBadge.className).toContain('nsp-log-error');
    expect(errorBadge.querySelector('svg[data-nsp-icon="warning"]')).toBeTruthy();

    const emergBadge = formatLogBadge(document, 'EMERGENCY');
    expect(emergBadge.className).toContain('nsp-log-emergency');
    expect(emergBadge.querySelector('svg[data-nsp-icon="warning"]')).toBeTruthy();
  });

  it('linkifies NetSuite record references in log strings', () => {
    const text = 'Failed syncing customer:1024 and salesorder:6606';
    const nodes = linkifyRecordReferences(document, text);
    const container = document.createElement('div');
    container.append(...nodes);

    const links = container.querySelectorAll('a');
    expect(links.length).toBe(2);
    expect(links[0].textContent).toBe('customer:1024');
    expect(links[0].getAttribute('href')).toContain('/app/common/entity/cust.nl?id=1024');
    expect(links[1].textContent).toBe('salesorder:6606');
    expect(links[1].getAttribute('href')).toContain('/app/accounting/transactions/transaction.nl?id=6606');
  });

  it('pretty-prints JSON payloads and surfaces copy button', () => {
    const rawJson = '{"orderId":9901,"status":"pending","retryCount":2}';
    const detailContainer = renderLogDetailContent(document, rawJson);

    expect(detailContainer.querySelector('.nsp-log-json-tag')?.textContent).toContain('JSON');
    const code = detailContainer.querySelector('code');
    expect(code?.textContent).toContain('"orderId": 9901');
    expect(code?.textContent).toContain('"status": "pending"');

    const copyBtn = detailContainer.querySelector<HTMLButtonElement>('.nsp-copy-log-btn');
    expect(copyBtn).toBeTruthy();
    expect(copyBtn?.querySelector('svg[data-nsp-icon="copy"]')).toBeTruthy();
  });

  it('renders Google Sheets streaming export and TSV export buttons when logs are retrieved', async () => {
    const container = document.createElement('section');
    document.body.append(container);
    runReadOnlySuiteQlMock.mockResolvedValue({
      ok: true,
      data: {
        rows: [
          { date: '2026-09-01', type: 'ERROR', script_name: 'customscript_sync', title: 'Payload err', detail: '{"err":"fail"}' },
        ],
      },
    });

    await entry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl' }, helpers());
    container.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(container.querySelector('.nsp-logs-sheets-btn')).toBeTruthy());

    expect(container.querySelector('.nsp-logs-tsv-btn')).toBeTruthy();
    expect(container.querySelector('.nsp-log-badge')).toBeTruthy();
    expect(container.querySelector('.nsp-log-json-tag')).toBeTruthy();
  });

  it('declares onAction on module entry', () => {
    expect(typeof entry.onAction).toBe('function');
  });

  it('does not fabricate custom-record rectype routes or interpret log HTML', () => {
    const result = renderLogDetailContent(document, '<img src=x onerror=alert(1)> customrecord_sample:12');
    expect(result.querySelector('img,script,a')).toBeNull();
    expect(result.textContent).toContain('customrecord_sample:12');
    expect(result.textContent).toContain('<img');
  });

  it('does not repopulate a panel after the owning scope closes during a read', async () => {
    let resolveRead!: (value: unknown) => void;
    runReadOnlySuiteQlMock.mockImplementation(() => new Promise((resolve) => resolveRead = resolve));
    const scope = new LifecycleScope();
    const container = document.createElement('section'); document.body.append(container);
    await entry.renderPanel?.(container, { url: window.location.href, scope }, helpers());
    container.querySelector<HTMLButtonElement>('button')!.click();
    expect(runReadOnlySuiteQlMock).toHaveBeenCalledTimes(1);
    await scope.dispose();
    resolveRead({ ok: true, data: { rows: [{ title: 'STALE_RESULT' }] } });
    await Promise.resolve(); await Promise.resolve();
    expect(container.textContent).not.toContain('STALE_RESULT');
    expect(container.querySelector('.nsp-inspection-panel')).toBeNull();
  });

  it('reports copy failure only after settlement and makes disposed controls inert', async () => {
    let rejectCopy!: (reason: Error) => void;
    const writeText = vi.fn(() => new Promise<void>((_resolve, reject) => rejectCopy = reject));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const scope = new LifecycleScope();
    const detail = renderLogDetailContent(document, '{"nativeValue":"sensitive"}', { scope });
    document.body.append(detail);
    const button = detail.querySelector<HTMLButtonElement>('button')!;
    button.click();
    expect(button.disabled).toBe(true);
    expect(detail.textContent).not.toContain('Copied');
    rejectCopy(new Error('denied'));
    await vi.waitFor(() => expect(detail.textContent).toContain('Copy failed'));
    await scope.dispose();
    button.click();
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('keeps account qualification pending and declares text/JSON capabilities honestly', () => {
    expect(scriptLogViewerUiManifest.browserSupport.safari).toBe(false);
    expect(scriptLogViewerUiManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(scriptLogViewerUiManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
    expect(scriptLogViewerUiManifest).toMatchObject({ experimental: false, defaultEnabled: false, riskLevel: 'read' });
    expect(scriptLogViewerUiManifest.keywords).not.toContain('html-notes');
  });
});
