import { isNetSuiteHostname } from './hosts';

export const INTEGRATION_PAYLOAD_MAX_BYTES = 2_000_000;
export const INTEGRATION_PAYLOAD_TIMEOUT_MS = 12_000;
export type IntegrationDocumentKind = 'record' | 'list' | 'bootstrap' | 'machine' | 'detail';
export type IntegrationReadFailure = 'unsafe-url' | 'http' | 'redirect' | 'mime' | 'too-large' | 'unsupported' | 'html-payload';

export class IntegrationReadError extends Error {
  constructor(readonly code: IntegrationReadFailure) {
    // Deliberately exclude authenticated URLs, response bodies and server error text.
    super('Integration response rejected: ' + code + '.');
    this.name = 'IntegrationReadError';
  }
}

const DETAIL_PATHS = new Set(['soaplog.nl', 'wslog.nl', 'webserviceslog.nl']);
const PAYLOAD_PATHS = new Set(['soaprequest.nl', 'soapresponse.nl']);
const MACHINES = new Set(['soaplog', 'restwslog', 'restletlog', 'mcpwslog']);
const BOOTSTRAP_COMPLEMENTARY_MACHINES = new Set(['soaplog', 'restwslog', 'restletlog']);
const MCP_SORT_PARAMETERS = ['si_mcpwslogsortfld', 'si_mcpwslogsortdir', 'si_mcpwslogsortfld2', 'si_mcpwslogsortdir2'];

function normalizeUrl(href: string, pageUrl: string, kind: IntegrationDocumentKind | 'payload'): string | undefined {
  try {
    const page = new URL(pageUrl);
    const candidate = new URL(href, page);
    if (page.protocol !== 'https:' || !isNetSuiteHostname(page.hostname)
      || candidate.protocol !== 'https:' || candidate.origin !== page.origin
      || candidate.username || candidate.password || candidate.hash) return undefined;
    const prefix = '/app/common/integration/';
    if (!candidate.pathname.startsWith(prefix)) return undefined;
    const path = candidate.pathname.slice(prefix.length);
    if (kind === 'payload' ? !PAYLOAD_PATHS.has(path)
      : kind === 'detail' ? !DETAIL_PATHS.has(path)
        : kind === 'list' ? path !== 'integrapplist.nl' : path !== 'integrapp.nl') return undefined;
    if (kind !== 'list' && !/^\d+$/.test(candidate.searchParams.get('id') || '')) return undefined;
    const allowed = kind === 'list' ? []
      : kind === 'bootstrap' ? ['r', 'id', 'machine', 'dotmachine', 'ts']
        : kind === 'machine' ? ['id', 'q', 'machine', 'f', 'si', ...MCP_SORT_PARAMETERS] : ['id', 'download', 'xml', 'whence'];
    for (const key of candidate.searchParams.keys()) {
      if (!allowed.includes(key)
        || ((kind !== 'bootstrap' || key !== 'dotmachine') && candidate.searchParams.getAll(key).length !== 1)) return undefined;
    }
    if (kind === 'bootstrap') {
      // Only the observed native MCP bootstrap is established; other selections are unverified.
      const complementary = candidate.searchParams.getAll('dotmachine');
      if (candidate.searchParams.get('r') !== 'T' || candidate.searchParams.get('machine') !== 'mcpwslog'
        || !/^\d+$/.test(candidate.searchParams.get('ts') || '')
        || complementary.length !== BOOTSTRAP_COMPLEMENTARY_MACHINES.size
        || new Set(complementary).size !== complementary.length
        || complementary.some((machine) => !BOOTSTRAP_COMPLEMENTARY_MACHINES.has(machine))) return undefined;
    }
    if (kind === 'machine') {
      const machine = candidate.searchParams.get('machine') || '';
      if (!MACHINES.has(machine) || candidate.searchParams.get('q') !== machine + 'range'
        || candidate.searchParams.get('f') !== 'T' || !/^\d+$/.test(candidate.searchParams.get('si') || '')) return undefined;
      // Only the owner-observed native MCP sort contract is established. Do not
      // forward arbitrary sort fields or infer parameters for other services.
      if (MCP_SORT_PARAMETERS.some((key) => candidate.searchParams.has(key))
        && (machine !== 'mcpwslog' || !MCP_SORT_PARAMETERS.every((key) => candidate.searchParams.has(key))
          || candidate.searchParams.get(MCP_SORT_PARAMETERS[0]) !== 'time'
          || candidate.searchParams.get(MCP_SORT_PARAMETERS[1]) !== 'DOWN'
          || candidate.searchParams.get(MCP_SORT_PARAMETERS[2]) !== ''
          || candidate.searchParams.get(MCP_SORT_PARAMETERS[3]) !== '')) return undefined;
    }
    for (const key of ['download', 'xml']) {
      if (candidate.searchParams.has(key) && candidate.searchParams.get(key) !== 'T') return undefined;
    }
    if (candidate.searchParams.has('whence') && candidate.searchParams.get('whence') !== '') return undefined;
    return candidate.href;
  } catch { return undefined; }
}

/** Only fixture-backed payload routes are accepted; other log families remain unsupported. */
export function normalizeIntegrationPayloadUrl(href: string, pageUrl: string): string | undefined {
  return normalizeUrl(href, pageUrl, 'payload');
}

export function normalizeIntegrationDocumentUrl(href: string, pageUrl: string, kind: IntegrationDocumentKind = 'detail'): string | undefined {
  return normalizeUrl(href, pageUrl, kind);
}

async function fetchBoundedIntegrationText(
  href: string, pageUrl: string, kind: IntegrationDocumentKind | 'payload', fetcher: typeof fetch, signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new DOMException('Integration read aborted.', 'AbortError');
  const url = normalizeUrl(href, pageUrl, kind);
  if (!url) throw new IntegrationReadError('unsafe-url');
  const controller = new AbortController();
  const relayAbort = () => controller.abort();
  signal?.addEventListener('abort', relayAbort, { once: true });
  const timer = setTimeout(relayAbort, INTEGRATION_PAYLOAD_TIMEOUT_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let rejectAborted: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    rejectAborted = () => reject(new DOMException('Integration read aborted or timed out.', 'AbortError'));
    controller.signal.addEventListener('abort', rejectAborted, { once: true });
  });
  try {
    return await Promise.race([aborted, (async () => {
      const response = await fetcher(url, { method: 'GET', credentials: 'same-origin', redirect: 'error', signal: controller.signal });
      if (controller.signal.aborted) throw new DOMException('Integration read aborted.', 'AbortError');
      if (response.redirected || (response.url && normalizeUrl(response.url, pageUrl, kind) !== url)) throw new IntegrationReadError('redirect');
      if (!response.ok) throw new IntegrationReadError('http');
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const allowedMime = kind === 'payload'
        ? /^(?:text\/(?:plain|xml)|application\/(?:xml|json|soap\+xml|[^/]+\+xml|[^/]+\+json))$/
        : kind === 'machine' ? /^(?:text\/(?:html|javascript|plain)|application\/javascript)$/ : /^text\/html$/;
      if (!allowedMime.test(mime)) throw new IntegrationReadError('mime');
      const length = Number(response.headers.get('content-length') || '0');
      if (!Number.isFinite(length) || length < 0 || length > INTEGRATION_PAYLOAD_MAX_BYTES) throw new IntegrationReadError('too-large');
      // Stream bytes, rather than allocating an unbounded response.text() first.
      if (!response.body?.getReader) throw new IntegrationReadError('unsupported');
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      const chunks: string[] = [];
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (controller.signal.aborted) throw new DOMException('Integration read aborted.', 'AbortError');
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > INTEGRATION_PAYLOAD_MAX_BYTES) throw new IntegrationReadError('too-large');
        chunks.push(decoder.decode(chunk.value, { stream: true }));
      }
      const text = chunks.join('') + decoder.decode();
      if (kind === 'payload' && /<\s*(?:!doctype\s+html|html\b|head\b|body\b|script\b|form\b)/i.test(text)) throw new IntegrationReadError('html-payload');
      return text;
    })()]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', relayAbort);
    if (rejectAborted) controller.signal.removeEventListener('abort', rejectAborted);
    controller.abort();
    // Cancellation must not itself block cleanup if a stream is stalled.
    if (reader) void reader.cancel().catch(() => undefined);
  }
}

export function fetchIntegrationPayload(url: string, fetcher: typeof fetch = fetch, signal?: AbortSignal, pageUrl = url): Promise<string> {
  return fetchBoundedIntegrationText(url, pageUrl, 'payload', fetcher, signal);
}

/** HTML is parsed inertly by callers and must never be inserted in an owned/live DOM. */
export function fetchIntegrationDocument(url: string, pageUrl: string, kind: IntegrationDocumentKind, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<string> {
  return fetchBoundedIntegrationText(url, pageUrl, kind, fetcher, signal);
}
