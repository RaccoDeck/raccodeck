import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchIntegrationDocument,
  fetchIntegrationPayload,
  INTEGRATION_PAYLOAD_MAX_BYTES,
  INTEGRATION_PAYLOAD_TIMEOUT_MS,
  normalizeIntegrationDocumentUrl,
  normalizeIntegrationPayloadUrl,
  type IntegrationDocumentKind,
} from '../src/core/netsuite/integration-payload';

const page = 'https://123.app.netsuite.com/app/center/card.nl';
// Literal owner-confirmed native request shape; account, integration and timestamp are synthetic.
const bootstrap = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?r=T&id=2&machine=mcpwslog&dotmachine=soaplog&dotmachine=restwslog&dotmachine=restletlog&ts=1789056000000';
const html = '<!doctype html><html><body><table id="mcpwslog_splits"></table></body></html>';
const mcpRange = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=42&q=mcpwslogrange&si=1&machine=mcpwslog&f=T&si_mcpwslogsortfld=time&si_mcpwslogsortdir=DOWN&si_mcpwslogsortfld2=&si_mcpwslogsortdir2=';

function response(body: BodyInit | null = html, mime = 'text/html', headers: Record<string, string> = {}): Response {
  const result = new Response(body, { headers: { 'content-type': mime, ...headers } });
  Object.defineProperty(result, 'url', { value: bootstrap, configurable: true });
  return result;
}

function changeParameter(key: string, value: string | undefined): string {
  const url = new URL(bootstrap);
  if (value === undefined) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  return url.href;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('native integration bootstrap URL boundary', () => {
  it('accepts the complete owner-observed MCP range sort contract only', () => {
    expect(normalizeIntegrationDocumentUrl(mcpRange, page, 'machine')).toBe(mcpRange);
    for (const key of ['si_mcpwslogsortfld', 'si_mcpwslogsortdir', 'si_mcpwslogsortfld2', 'si_mcpwslogsortdir2']) {
      const missing = new URL(mcpRange); missing.searchParams.delete(key);
      expect(normalizeIntegrationDocumentUrl(missing.href, page, 'machine')).toBeUndefined();
      const changed = new URL(mcpRange); changed.searchParams.set(key, 'unverified');
      expect(normalizeIntegrationDocumentUrl(changed.href, page, 'machine')).toBeUndefined();
      expect(normalizeIntegrationDocumentUrl(mcpRange + '&' + key + '=', page, 'machine')).toBeUndefined();
    }
    for (const href of [mcpRange.replace('machine=mcpwslog', 'machine=soaplog').replace('q=mcpwslogrange', 'q=soaplogrange'),
      mcpRange + '&submit=T', mcpRange + '&1789064000000=']) {
      expect(normalizeIntegrationDocumentUrl(href, page, 'machine')).toBeUndefined();
    }
    for (const kind of ['record', 'list', 'bootstrap', 'detail'] as const) expect(normalizeIntegrationDocumentUrl(mcpRange, page, kind)).toBeUndefined();
    expect(normalizeIntegrationPayloadUrl(mcpRange, page)).toBeUndefined();
  });
  it('accepts the literal native MCP bootstrap with only repeated complementary machine parameters', async () => {
    const fetcher = vi.fn(async () => response());

    expect(normalizeIntegrationDocumentUrl(bootstrap, page, 'bootstrap')).toBe(bootstrap);
    expect(normalizeIntegrationDocumentUrl(bootstrap.replace('https://123.app.netsuite.com', ''), page, 'bootstrap')).toBe(bootstrap);
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).resolves.toBe(html);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(bootstrap, {
      method: 'GET', credentials: 'same-origin', redirect: 'error', signal: expect.any(AbortSignal),
    });
  });

  it('recognizes the complementary machine set regardless of query order', () => {
    const reordered = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?ts=1789056000000&dotmachine=restletlog&id=2&dotmachine=soaplog&r=T&dotmachine=restwslog&machine=mcpwslog';
    expect(normalizeIntegrationDocumentUrl(reordered, page, 'bootstrap')).toBe(reordered);
  });

  const unsafeUrls = [
    ...['r', 'id', 'machine', 'dotmachine', 'ts'].map((key) => ['missing ' + key, changeParameter(key, undefined)]),
    ...['r', 'id', 'machine', 'ts'].map((key) => ['duplicate ' + key, bootstrap + '&' + key + '=' + new URL(bootstrap).searchParams.get(key)]),
    ...['', 'F', 'true', 't'].map((value) => ['invalid refresh flag ' + value, changeParameter('r', value)]),
    ...['', '-2', '2.1', '2x', ' 2'].map((value) => ['invalid integration ID ' + value, changeParameter('id', value)]),
    ...['', '-1', '1.5', '1e3', 'now', ' 123'].map((value) => ['invalid timestamp ' + value, changeParameter('ts', value)]),
    ...['soaplog', 'restwslog', 'restletlog', 'unknown', ''].map((value) => ['unverified selected machine ' + value, changeParameter('machine', value)]),
    ...['q=mcpwslogrange', 'f=T', 'si=0', 'download=T', 'xml=T', 'whence=', 'e=T', 'submit=T', 'unknown=x']
      .map((query) => ['mixed or unknown parameter ' + query, bootstrap + '&' + query]),
    ['too few complementary machines', bootstrap.replace('&dotmachine=restletlog', '')],
    ['repeated complementary value', bootstrap.replace('dotmachine=restletlog', 'dotmachine=soaplog')],
    ['extra repeated complementary value', bootstrap + '&dotmachine=soaplog'],
    ['selected machine repeated as complementary', bootstrap.replace('dotmachine=restletlog', 'dotmachine=mcpwslog')],
    ['unknown complementary machine', bootstrap.replace('dotmachine=restletlog', 'dotmachine=unknown')],
    ['empty complementary machine', bootstrap.replace('dotmachine=restletlog', 'dotmachine=')],
    ['duplicate encoded singleton key', bootstrap + '&%69d=2'],
    ['wrong native route', bootstrap.replace('integrapp.nl', 'integrapplist.nl')],
    ['unexpected path suffix', bootstrap.replace('integrapp.nl', 'integrapp.nl/extra')],
    ['foreign account', bootstrap.replace('123.app', 'other.app')],
    ['non-NetSuite host', bootstrap.replace('123.app.netsuite.com', 'example.test')],
    ['HTTP', bootstrap.replace('https:', 'http:')],
    ['credentials', bootstrap.replace('https://', 'https://reader@')],
    ['fragment', bootstrap + '#logs'],
  ];

  it.each(unsafeUrls)('rejects %s before fetching', async (_label, href) => {
    const fetcher = vi.fn(async () => response());
    expect(normalizeIntegrationDocumentUrl(href, page, 'bootstrap')).toBeUndefined();
    await expect(fetchIntegrationDocument(href, page, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'unsafe-url' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['http://123.app.netsuite.com/app/center/card.nl', 'https://example.test/app/center/card.nl'])
    ('rejects an unsafe initiating page %s before fetching', async (unsafePage) => {
      const fetcher = vi.fn(async () => response());
      await expect(fetchIntegrationDocument(bootstrap, unsafePage, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'unsafe-url' });
      expect(fetcher).not.toHaveBeenCalled();
    });

  it.each(['record', 'list', 'machine', 'detail'] as const)('does not accept a bootstrap URL as %s', async (kind) => {
    const fetcher = vi.fn(async () => response());
    expect(normalizeIntegrationDocumentUrl(bootstrap, page, kind)).toBeUndefined();
    await expect(fetchIntegrationDocument(bootstrap, page, kind, fetcher)).rejects.toMatchObject({ code: 'unsafe-url' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each<[IntegrationDocumentKind, string]>([
    ['record', '/app/common/integration/integrapp.nl?id=2'],
    ['list', '/app/common/integration/integrapplist.nl'],
    ['machine', '/app/common/integration/integrapp.nl?id=2&q=mcpwslogrange&machine=mcpwslog&f=T&si=0'],
    ['detail', '/app/common/integration/soaplog.nl?id=2'],
  ])('preserves the existing %s URL contract and rejects bootstrap parameters', async (kind, href) => {
    expect(normalizeIntegrationDocumentUrl(href, page, kind)).toBe(new URL(href, page).href);
    for (const parameter of ['r=T', 'ts=1789056000000', 'dotmachine=soaplog', 'dotmachine=soaplog&dotmachine=restwslog']) {
      const mixed = href + (href.includes('?') ? '&' : '?') + parameter;
      const fetcher = vi.fn(async () => response());
      expect(normalizeIntegrationDocumentUrl(mixed, page, kind)).toBeUndefined();
      await expect(fetchIntegrationDocument(mixed, page, kind, fetcher)).rejects.toMatchObject({ code: 'unsafe-url' });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it('keeps bootstrap parameters out of the separate SOAP payload contract', async () => {
    const payload = 'https://123.app.netsuite.com/app/common/integration/soapresponse.nl?id=2';
    expect(normalizeIntegrationPayloadUrl(payload, page)).toBe(payload);
    for (const href of [bootstrap, payload + '&dotmachine=soaplog', payload + '&r=T', payload + '&ts=1789056000000']) {
      const fetcher = vi.fn(async () => response('<response/>', 'application/xml'));
      expect(normalizeIntegrationPayloadUrl(href, page)).toBeUndefined();
      await expect(fetchIntegrationPayload(href, fetcher, undefined, page)).rejects.toMatchObject({ code: 'unsafe-url' });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });
});

describe('bounded inert HTML bootstrap transport', () => {
  it.each(['text/plain', 'text/javascript', 'application/javascript', 'application/json', 'application/xml', ''])
    ('rejects non-HTML MIME %s', async (mime) => {
      const fetcher = vi.fn(async () => response(html, mime));
      await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'mime' });
    });

  it('accepts HTML MIME with charset parameters', async () => {
    const fetcher = vi.fn(async () => response(html, 'Text/HTML; charset=UTF-8'));
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).resolves.toBe(html);
  });

  it.each(['redirected', 'foreign response', 'changed integration', 'base record'])('rejects %s', async (reason) => {
    const result = response();
    if (reason === 'redirected') Object.defineProperty(result, 'redirected', { value: true });
    else Object.defineProperty(result, 'url', {
      value: reason === 'foreign response' ? bootstrap.replace('123.app', 'other.app')
        : reason === 'changed integration' ? bootstrap.replace('id=2', 'id=3')
          : 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=2',
    });
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', vi.fn(async () => result))).rejects.toMatchObject({ code: 'redirect' });
  });

  it('rejects an HTTP failure', async () => {
    const fetcher = vi.fn(async () => new Response('Unavailable', { status: 503, headers: { 'content-type': 'text/html' } }));
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'http' });
  });

  it.each([String(INTEGRATION_PAYLOAD_MAX_BYTES + 1), '-1', 'NaN'])('rejects invalid or excessive declared byte length %s', async (length) => {
    const fetcher = vi.fn(async () => response(html, 'text/html', { 'content-length': length }));
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'too-large' });
  });

  it('bounds streamed UTF-8 bytes without trusting a declared size', async () => {
    const fetcher = vi.fn(async () => response('é'.repeat(INTEGRATION_PAYLOAD_MAX_BYTES / 2 + 1)));
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher)).rejects.toMatchObject({ code: 'too-large' });
  });

  it('rejects a response without a readable body', async () => {
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', vi.fn(async () => response(null))))
      .rejects.toMatchObject({ code: 'unsupported' });
  });

  it('does not fetch when its owner is already aborted', async () => {
    const owner = new AbortController();
    owner.abort();
    const fetcher = vi.fn(async () => response());
    await expect(fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher, owner.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('aborts a stalled fetch when the shared timeout expires', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    const pending = fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(INTEGRATION_PAYLOAD_TIMEOUT_MS);
    await rejected;
    expect(requestSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels an owned stalled stream without awaiting its cancellation', async () => {
    let didRead!: () => void;
    const reading = new Promise<void>((resolve) => { didRead = resolve; });
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const body = new ReadableStream<Uint8Array>({ pull: () => { didRead(); }, cancel });
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return response(body);
    });
    const owner = new AbortController();
    const pending = fetchIntegrationDocument(bootstrap, page, 'bootstrap', fetcher, owner.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await reading;
    owner.abort();
    await rejected;
    expect(requestSignal?.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
