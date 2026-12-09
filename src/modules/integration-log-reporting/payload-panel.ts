import { LifecycleScope } from '../../core/lifecycle-scope';
import { downloadTextFile } from '../../core/export/download';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { buildResponsePreview } from '../../core/netsuite/response-preview';
import { fetchIntegrationDocument, fetchIntegrationPayload, normalizeIntegrationDocumentUrl, normalizeIntegrationPayloadUrl } from '../../core/netsuite/integration-payload';
import { getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';
import type { IntegrationLogRow } from './report-reader';

/** A selected row owns its requests and rendering; selection/reload/close disposes it. */
export function renderIntegrationPayload(
  container: HTMLElement, row: IntegrationLogRow, pageUrl: string,
  isCurrent: () => boolean = () => true, parentSignal?: AbortSignal,
): LifecycleScope {
  const scope = new LifecycleScope();
  const active = () => !scope.signal.aborted && isCurrent();
  const abort = () => { void scope.dispose(); };
  parentSignal?.addEventListener('abort', abort, { once: true });
  scope.add(() => parentSignal?.removeEventListener('abort', abort));
  const doc = container.ownerDocument;
  const root = scope.trackNode(doc.createElement('section'));
  root.dataset.nspIntegrationPayload = row.id;
  root.className = 'nsp-integration-payload';
  const title = doc.createElement('h3'); title.textContent = row.type + ' · ' + row.time;
  const note = doc.createElement('p');
  const status = createRedwoodStatus(doc);
  const load = createRedwoodButton(doc, { label: '', icon: 'download' });
  load.dataset.testid = 'integration-payload-load';
  const output = doc.createElement('div');
  let state: 'idle' | 'loading' | 'ready' | 'empty' | 'partial' | 'unsupported' | 'error' = 'idle';
  const payloadLabels: (() => void)[] = [];
  const messages = {
    idle: ['integrationReportPayloadIdle', 'Payloads are loaded on demand and may contain sensitive data.'],
    loading: ['integrationReportPayloadLoading', 'Loading request and response…'],
    ready: ['integrationReportPayloadReady', 'Payloads loaded locally.'],
    empty: ['integrationReportPayloadEmpty', 'No supported request or response link was exposed for this log.'],
    partial: ['integrationReportPayloadPartial', 'Some payloads could not be loaded. The displayed payload is incomplete.'],
    unsupported: ['integrationReportPayloadUnsupported', 'This log detail or payload route is not supported.'],
    error: ['integrationReportPayloadError', 'Payload unavailable: access, response type, size or network validation failed.'],
  };
  const localize = () => {
    root.lang = getLocaleSnapshot().language;
    note.textContent = t('integrationReportPayloadSensitive', 'Payload contents stay in memory and are excluded from report exports.');
    setRedwoodButtonLabel(load, t('integrationReportPayloadLoad', 'Load request / response'));
    status.setText(t(...messages[state] as [string, string]));
    status.setBusy(state === 'loading');
    status.setTone(['error', 'unsupported', 'partial'].includes(state) ? 'warning' : 'neutral');
    payloadLabels.forEach((apply) => apply());
  };
  const appendPayload = (raw: string, url: string) => {
    const section = doc.createElement('section');
    const heading = doc.createElement('h4');
    const pre = doc.createElement('pre'); pre.className = 'nsp-integration-payload-text';
    pre.textContent = buildResponsePreview(raw).formatted;
    const download = createRedwoodButton(doc, { label: '', icon: 'download' });
    payloadLabels.push(() => {
      heading.textContent = url.includes('soapresponse.nl') ? t('integrationReportResponse', 'Response') : t('integrationReportRequest', 'Request');
      setRedwoodButtonLabel(download, t('integrationReportDownloadOriginal', 'Download original'));
    });
    download.onclick = () => {
      if (active()) downloadTextFile('netsuite-integration-payload.txt', raw, 'text/plain;charset=utf-8', doc);
    };
    section.append(heading, pre, download); output.append(section);
  };
  scope.listen(load, 'click', () => void (async () => {
    if (!active() || state === 'loading') return;
    state = 'loading'; load.disabled = true; output.replaceChildren(); payloadLabels.length = 0; localize();
    try {
      const detail = row.detailUrl && normalizeIntegrationDocumentUrl(row.detailUrl, pageUrl);
      const direct = row.detailUrl && normalizeIntegrationPayloadUrl(row.detailUrl, pageUrl);
      if (!detail && !direct) { state = 'unsupported'; return; }
      let urls: string[] = direct ? [direct] : [];
      if (detail) {
        const html = await fetchIntegrationDocument(detail, pageUrl, 'detail', fetch, scope.signal);
        if (!active()) return;
        const inert = new DOMParser().parseFromString(html, 'text/html');
        urls = [...new Set(Array.from(inert.querySelectorAll<HTMLAnchorElement>('a[href]'))
          .map((anchor) => normalizeIntegrationPayloadUrl(anchor.getAttribute('href') || '', detail))
          .filter((url): url is string => Boolean(url)))].slice(0, 2);
      }
      let loaded = 0; let failed = 0;
      for (const url of urls) {
        if (!active()) return;
        try {
          const raw = await fetchIntegrationPayload(url, fetch, scope.signal, pageUrl);
          if (!active()) return;
          appendPayload(raw, url); loaded += 1;
        } catch { if (!active()) return; failed += 1; }
      }
      state = failed ? loaded ? 'partial' : 'error' : loaded ? 'ready' : 'empty';
    } catch { if (active()) state = 'error'; }
    finally { if (active()) { load.disabled = false; localize(); } }
  })());
  scope.add(subscribeToLocale(localize));
  root.append(title, note, load, status.element, output); container.replaceChildren(root); localize();
  if (parentSignal?.aborted) abort();
  return scope;
}

