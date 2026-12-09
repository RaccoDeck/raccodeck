/**
 * Browser source-fixture entry only. The driver must mock page-bridge, Workbench,
 * wxt/browser and locale persistence as documented in reporting-browser-entry.md.
 * Real UI renderers/locale dictionaries are exercised; no native NetSuite requests.
 */
import { renderCustomizationFinderPanel } from '../../src/modules/customization-quick-finder/module.entry';
import { renderIntegrationLogReportingPanel } from '../../src/modules/integration-log-reporting/module.entry';
import { showSoapXmlModal, closeSoapXmlModal } from '../../src/modules/soap-log-modal-viewer/module.entry';
import { LifecycleScope } from '../../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../../src/platform/netsuite/page-context';
import { initializeLocale, setLocalePreference } from '../../src/ui/i18n';
import { isReadOnlySuiteQl } from '../../src/core/page-bridge/suiteql-readonly';
import type { FeaturePanelHelpers } from '../../src/core/feature-contract';
import type { BridgeResult, SuiteQlResult } from '../../src/core/page-bridge/page-bridge';
import queryFixture from './customization-quick-finder-results.json';

const PAGE = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=42';
type Mode = 'success' | 'partial' | 'error' | 'defer';
let lifecycle: LifecycleScope | undefined;
let networkMode: Mode = 'success';
let clipboardMode: 'resolve' | 'reject' = 'resolve';
const requests: { kind: string; value: string }[] = [];
const copies: string[] = [];
let abortedRequests = 0;
const pending: (() => void)[] = [];
const response = (text: string, mime = 'text/html', status = 200) => new Response(text, { status, headers: { 'content-type': mime } });
const defer = <T,>(value: T, signal?: AbortSignal): Promise<T> => new Promise((resolve, reject) => {
  const abort = () => { abortedRequests++; reject(new DOMException('Synthetic request cancelled.', 'AbortError')); };
  if (signal?.aborted) { abort(); return; }
  signal?.addEventListener('abort', abort, { once: true });
  pending.push(() => { signal?.removeEventListener('abort', abort); resolve(value); });
});

export async function fixtureCustomizationQuery(query: string): Promise<BridgeResult<SuiteQlResult>> {
  requests.push({ kind: 'suiteql', value: query });
  if (!isReadOnlySuiteQl(query)) return { ok: false, error: 'Rejected by the real read-only validator.' };
  if (networkMode === 'error' || (networkMode === 'partial' && !query.includes('FROM script '))) return { ok: false, error: 'Synthetic unsupported table.' };
  const value: BridgeResult<SuiteQlResult> = { ok: true, data: query.includes('FROM script ') ? queryFixture : { columns: [], rows: [] } };
  return networkMode === 'defer' ? defer(value) : value;
}

/** No request is forwarded, even for an unexpected URL. */
export const fixtureIntegrationFetch: typeof fetch = async (input, options = {}) => {
  const url = new URL(String(input));
  requests.push({ kind: 'fetch', value: url.href });
  if (url.origin !== 'https://123.app.netsuite.com' || !url.pathname.startsWith('/app/common/integration/')) throw new Error('Fixture denied an unexpected network target.');
  if (networkMode === 'error') return response('Synthetic failure', 'text/html', 503);
  let value: Response;
  if (url.pathname === '/app/common/integration/integrapplist.nl') value = response('<table><tr><td><a href="integrapp.nl?id=42">Synthetic integration</a></td></tr></table>');
  else if (url.pathname.endsWith('soapresponse.nl')) value = response('<response><status>Fixture response ' + url.searchParams.get('id') + '</status></response>', 'application/xml');
  else if (url.pathname.endsWith('soaplog.nl')) value = response('<html><body><a href="soapresponse.nl?id=' + url.searchParams.get('id') + '">Response</a></body></html>');
  else if (url.pathname.endsWith('integrapp.nl')) {
    const machine = url.searchParams.get('machine');
    if (!machine) value = response('<div id="name">Synthetic integration</div>');
    else if (networkMode === 'partial' && url.searchParams.get('si') === '1') value = response('Synthetic denied page', 'text/html', 403);
    else {
      const headers = machine === 'soaplog' ? ['Time', 'Duration', 'Status', 'User', 'HTTP Status', 'URL', 'Method', 'Name', 'Details']
        : machine === 'restwslog' ? ['Timestamp', 'HTTP Status', 'HTTP Method', 'Request URL']
          : machine === 'restletlog' ? ['Timestamp', 'Status', 'Script', 'Deployment'] : ['Timestamp', 'Status', 'Tool Name'];
      const rows = machine === 'soaplog' ? [2, 3].map((id) =>
        '<tr id="soaplogrow' + id + '"><td>2026-09-09 09:3' + id + '</td><td>1.5</td><td>SUCCESS</td><td>Fixture user</td><td>200</td><td>/services/NetSuitePort</td><td>get</td><td>Fixture integration</td><td><a href="/app/common/integration/soaplog.nl?id=' + id + '">Details</a></td></tr>'
      ).join('') : '';
      const pages = networkMode === 'partial' && machine === 'soaplog' ? '<select name="soaplogrange"><option value="0">1</option><option value="1">2</option></select>' : '';
      value = response(pages + '<table id="' + machine + '"><thead><tr>'
        + headers.map((label) => '<th scope="col">' + label + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table>');
    }
  } else throw new Error('Fixture denied an unexpected route.');
  return networkMode === 'defer' ? defer(value, options?.signal ?? undefined) : value;
};

function findDeep(root: ParentNode, selector: string): HTMLElement | null {
  const own = root.querySelector<HTMLElement>(selector);
  if (own) return own;
  for (const node of root.querySelectorAll<HTMLElement>('*')) {
    if (!node.shadowRoot) continue;
    const match = findDeep(node.shadowRoot, selector);
    if (match) return match;
  }
  return null;
}
export async function closeReportingFixture(): Promise<void> {
  await lifecycle?.dispose(); lifecycle = undefined;
  closeSoapXmlModal(document); document.getElementById('fixture-reporting')?.remove();
}
export async function mountReportingFixture(kind: 'quick-finder' | 'integration' | 'soap'): Promise<void> {
  await closeReportingFixture(); lifecycle = new LifecycleScope();
  const host = document.createElement('div'); host.id = 'fixture-reporting'; host.dataset.fixtureKind = kind;
  const shadow = host.attachShadow({ mode: 'open' });
  const panel = document.createElement('div'); shadow.append(panel);
  document.body.append(host);
  const helpers: FeaturePanelHelpers = { close: () => { void closeReportingFixture(); }, openFeature: async () => undefined, setBusy: () => undefined, setStatus: () => undefined };
  const context = { url: PAGE, scope: lifecycle };
  if (kind === 'quick-finder') await renderCustomizationFinderPanel(panel, context, helpers);
  else if (kind === 'integration') {
    // Keep localhost presentation separate from a real inert native-content
    // Document. Its absent location uses the existing adapter context fallback;
    // no real browser location property or production guard is overridden.
    const nativeDoc = document.implementation.createHTMLDocument('Synthetic integration context');
    nativeDoc.body.innerHTML = '<div id="name">Synthetic integration</div>';
    const uiAdapter = resolveNetSuiteUiAdapter(nativeDoc, resolveNetSuitePageContext(nativeDoc, { hostUrl: PAGE }));
    renderIntegrationLogReportingPanel(panel, { ...context, uiAdapter }, helpers);
  }
  else showSoapXmlModal('Synthetic SOAP response', '<response><id>42</id><status>Fixture only</status></response>', document);
}

export const reportingFixture = {
  mount: mountReportingFixture, close: closeReportingFixture,
  query: fixtureCustomizationQuery,
  language: (language: 'en' | 'fr') => setLocalePreference(language),
  network: (mode: Mode) => { networkMode = mode; },
  clipboard: (mode: 'resolve' | 'reject') => { clipboardMode = mode; },
  release: () => pending.splice(0).forEach((resolve) => resolve()),
  calls: () => ({ requests: [...requests], copies: [...copies], abortedRequests }),
  clearCalls: () => { requests.length = 0; copies.length = 0; abortedRequests = 0; },
  find: (selector: string) => findDeep(document, selector),
  state: () => ({
    quickFinderRows: findDeep(document, '.nsp-qf-table tbody')?.children.length || 0,
    integrationRows: findDeep(document, '.nsp-integration-table tbody')?.children.length || 0,
    quickFinderStatus: findDeep(document, '[data-testid="quick-finder-status"]')?.textContent || '',
    integrationStatus: findDeep(document, '[data-testid="integration-report-status"]')?.textContent || '',
    soapStatus: findDeep(document, '[data-testid="soap-copy-status"]')?.textContent || '',
    payload: findDeep(document, '.nsp-integration-payload-text')?.textContent || '',
    language: findDeep(document, '[data-nsp-quick-finder], [data-nsp-integration-log-reporting], [data-testid="soap-xml-modal"]')?.lang || '',
    overlayCount: document.querySelectorAll('[data-nsp-overlay-owner="soap-log-modal-viewer"]').length,
  }),
};
Object.assign(window, { reportingFixture });

export async function initializeReportingFixture(): Promise<void> {
  window.fetch = fixtureIntegrationFetch;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (text: string) => { copies.push(text); if (clipboardMode === 'reject') throw new Error('Synthetic clipboard rejection.'); },
  } });
  await initializeLocale(); await setLocalePreference('en');
}
