// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detachAdvancedFieldHelpEnhancer, loadCustomFieldRelations, parseCustomFieldRelations } from '../src/modules/advanced-field-help-panel/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: vi.fn(), completeHighRiskAction: vi.fn() }));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const ORIGIN = 'https://1234567.app.netsuite.com';
const PAGE = ORIGIN + '/app/accounting/transactions/salesord.nl?id=42';
const LIST = ORIGIN + '/app/common/custom/bodycustfields.nl?frame=B';
const DEFINITION = ORIGIN + '/app/common/custom/bodycustfield.nl?id=12';
const FIELD = 'custbody_project';
const UNSAFE = ORIGIN + '/app/site/hosting/scriptlet.nl?script=123&deploy=1';
const LIST_HTML = '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Project</a></td><td>custbody_project</td><td>List/Record</td></tr></table>';
const fetchSpy = vi.fn();

function response(text: string, url: string, mime = 'text/html', headers: Record<string, string> = {}): Response {
  const result = new Response(text, { status: 200, headers: { 'content-type': mime, ...headers } });
  Object.defineProperty(result, 'url', { value: url });
  return result;
}

describe('Field Help customization transport and metadata security', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE);
    document.documentElement.innerHTML = '<head><title>Sales Order</title></head><body><form id="main_form"></form></body>';
    fetchSpy.mockReset(); vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    detachAdvancedFieldHelpEnhancer(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });

  it('does not start any request with an already aborted parent signal', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(loadCustomFieldRelations(FIELD, PAGE, controller.signal, DEFINITION)).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not start discovery when the owning content is already stale', async () => {
    const isContentCurrent = vi.fn(() => false);
    const contentUrl = ORIGIN + '/app/common/custom/custrecordentry.nl?id=42&rectype=205';
    await expect(loadCustomFieldRelations('custrecord157', PAGE, undefined, undefined, '', contentUrl, isContentCurrent))
      .resolves.toBeUndefined();
    expect(isContentCurrent).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(location.href).toBe(PAGE);
  });

  it('does not fetch XML or return a result after the content document is replaced during discovery', async () => {
    const contentUrl = ORIGIN + '/app/common/custom/custrecordentry.nl?id=42&rectype=205';
    const discoveryUrl = ORIGIN + '/app/common/custom/custrecord.nl?id=205';
    const originalFrame = document.createElement('iframe'); originalFrame.id = 'classicIframe'; document.body.append(originalFrame);
    const originalDocument = originalFrame.contentDocument!;
    Object.defineProperty(originalDocument, 'location', { configurable: true, value: new URL(contentUrl) });
    const isContentCurrent = () => document.querySelector<HTMLIFrameElement>('#classicIframe')?.contentDocument === originalDocument;
    expect(isContentCurrent()).toBe(true);
    fetchSpy.mockImplementation(async (url: string) => {
      if (url !== discoveryUrl) throw new Error(`Unexpected request after content replacement: ${url}`);
      const replacement = document.createElement('iframe'); replacement.id = 'classicIframe';
      originalFrame.replaceWith(replacement);
      // Keep the URL identical: the changed Document identity must invalidate
      // the original owner even when the new form has the same native route.
      Object.defineProperty(replacement.contentDocument!, 'location', { configurable: true, value: new URL(contentUrl) });
      return response('<table><tr><td><a href="custreccustfield.nl?id=91&rectype=205">Project reference</a></td><td>custrecord157</td></tr></table>', discoveryUrl);
    });
    await expect(loadCustomFieldRelations('custrecord157', PAGE, undefined, undefined, '', contentUrl, isContentCurrent))
      .resolves.toBeUndefined();
    expect(isContentCurrent()).toBe(false);
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      'https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205',
    ]);
    expect(location.href).toBe(PAGE);
    expect(document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!.location.href).toBe(contentUrl);
  });

  it('does not read persisted metadata for a custpage field', async () => {
    await expect(loadCustomFieldRelations('custpage_project', PAGE, undefined, DEFINITION)).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reads canonical XML directly for an already validated native definition link', async () => {
    fetchSpy.mockResolvedValue(response('<record><scriptid>custbody_project</scriptid><isformula>T</isformula><defaultvalue>{amount} * 2</defaultvalue></record>', DEFINITION + '&xml=T', 'text/xml'));
    const result = await loadCustomFieldRelations(FIELD, PAGE, undefined, DEFINITION + '&e=T&whence=');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(DEFINITION + '&xml=T', expect.objectContaining({ credentials: 'same-origin', redirect: 'error', signal: expect.any(AbortSignal) }));
    expect(result?.customField?.href).toBe(DEFINITION);
    expect(result?.formula).toBe('{amount} * 2');
    expect(result?.definition).toEqual({
      provenance: 'native-field-link',
      status: 'resolved',
      value: { href: DEFINITION, label: '' },
    });
  });

  it('adds native selected-value destinations to the bounded automatic relation cycle', async () => {
    const fieldRoot = document.createElement('div');
    fieldRoot.dataset.fieldName = FIELD;
    fieldRoot.innerHTML = `<span data-nsps-type="field_input"><span data-fieldtype="multiselect">
      <a href="/app/setup/role.nl?id=1233">Accounts payable</a><br>
      <a href="/app/setup/role.nl?id=1135">A/P Analyst</a>
    </span></span>`;
    document.body.append(fieldRoot);
    fetchSpy.mockResolvedValue(response(
      '<record id="12"><scriptid>custbody_project</scriptid><fieldtype>MULTISELECT</fieldtype>'
        + '<fldselectislist>F</fldselectislist><selectrecordtype>-118</selectrecordtype><storevalue>T</storevalue></record>',
      DEFINITION + '&xml=T',
      'text/xml',
    ));

    const result = await loadCustomFieldRelations(
      FIELD, PAGE, undefined, DEFINITION, 'Roles', PAGE, () => true, fieldRoot,
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result?.storage).toEqual({ provenance: 'definition-metadata', status: 'resolved', value: true });
    expect(result?.selectedValues).toEqual({
      provenance: 'native-field-value-link',
      status: 'resolved',
      value: [
        { href: `${ORIGIN}/app/setup/role.nl?id=1233`, kind: 'record', text: 'Accounts payable', value: '1233' },
        { href: `${ORIGIN}/app/setup/role.nl?id=1135`, kind: 'record', text: 'A/P Analyst', value: '1135' },
      ],
    });
  });

  it('never fetches a same-origin Suitelet from native-link input or the exact list row', async () => {
    fetchSpy.mockResolvedValue(response(LIST_HTML.replace('/app/common/custom/bodycustfield.nl?id=12', UNSAFE), LIST));
    const result = await loadCustomFieldRelations(FIELD, PAGE, undefined, UNSAFE);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(LIST, expect.anything());
    expect(result?.customField).toBeUndefined();
  });

  it('does not fetch metadata for an ambiguous exact script-ID match', async () => {
    fetchSpy.mockResolvedValue(response(LIST_HTML + LIST_HTML.replace('id=12', 'id=13'), LIST));
    const result = await loadCustomFieldRelations(FIELD, PAGE);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result?.customField).toBeUndefined();
  });

  it.each(['application/json', 'text/plain', '', 'text/html-unsafe'])('rejects a non-HTML list MIME %s without metadata requests', async (mime) => {
    fetchSpy.mockResolvedValue(response(LIST_HTML, LIST, mime));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({ definitionStatus: 'unavailable', metadataStatus: 'not-read' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each(['1300000', '-1', 'not-a-number'])('rejects excessive or invalid content-length %s', async (length) => {
    fetchSpy.mockResolvedValue(response(LIST_HTML, LIST, 'text/html', { 'content-length': length }));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({ definitionStatus: 'unavailable', metadataStatus: 'not-read' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects a streamed response that exceeds the byte limit without a length header', async () => {
    fetchSpy.mockResolvedValue(response('x'.repeat(1_000_001), LIST));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({ definitionStatus: 'unavailable', metadataStatus: 'not-read' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending body reader when its owning request is aborted', async () => {
    let didRead!: () => void;
    const reading = new Promise<void>((resolve) => { didRead = resolve; });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull: () => { didRead(); }, cancel });
    const streamResponse = new Response(body, { headers: { 'content-type': 'text/html' } });
    Object.defineProperty(streamResponse, 'url', { value: LIST });
    fetchSpy.mockResolvedValue(streamResponse);
    const owner = new AbortController();
    const pending = loadCustomFieldRelations(FIELD, PAGE, owner.signal);
    await reading;
    owner.abort();
    await expect(pending).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not wait on a stalled cancellation after the byte limit is exceeded', async () => {
    const neverCompletes = new Promise<void>(() => undefined);
    const cancel = vi.fn(() => neverCompletes);
    let emitted = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { if (!emitted) { emitted = true; controller.enqueue(new Uint8Array(1_000_001)); } },
      cancel,
    });
    const streamResponse = new Response(body, { headers: { 'content-type': 'text/html' } });
    Object.defineProperty(streamResponse, 'url', { value: LIST });
    fetchSpy.mockResolvedValue(streamResponse);
    const owner = new AbortController();
    let guard: ReturnType<typeof setTimeout> | undefined;
    try {
      const pending = loadCustomFieldRelations(FIELD, PAGE, owner.signal);
      const bounded = Promise.race([pending.then(() => 'settled'), new Promise<string>((resolve) => {
        guard = setTimeout(() => resolve('blocked-on-cancel'), 100);
      })]);
      await expect(bounded).resolves.toBe('settled');
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      owner.abort();
      if (guard) clearTimeout(guard);
    }
  });

  it('rejects an unexpected response URL before parsing its otherwise valid contents', async () => {
    fetchSpy.mockResolvedValue(response(LIST_HTML, UNSAFE));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({ definitionStatus: 'unavailable', metadataStatus: 'not-read' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects permission and login pages instead of interpreting their HTML as an empty list', async () => {
    fetchSpy.mockResolvedValue(response('<html><head><title>Notice</title></head><body>Permission violation</body></html>', LIST));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({
      definition: {
        provenance: 'customization-list',
        reason: 'definition-unavailable',
        status: 'unavailable',
      },
      definitionStatus: 'unavailable',
      metadataStatus: 'not-read',
      selectedValues: { provenance: 'none', reason: 'not-requested', status: 'not-read' },
      source: { provenance: 'none', reason: 'definition-unavailable', status: 'not-read' },
      storage: { provenance: 'none', reason: 'definition-unavailable', status: 'not-read' },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps an exact navigation link but discards metadata on non-XML response', async () => {
    fetchSpy.mockResolvedValue(response('<script>not metadata</script>', DEFINITION + '&xml=T', 'text/html'));
    const result = await loadCustomFieldRelations(FIELD, PAGE, undefined, DEFINITION);
    expect(result?.customField?.href).toBe(DEFINITION);
    expect(result?.formula).toBeUndefined();
    expect(result?.sourceList).toBeUndefined();
  });

  it.each([
    '<record><scriptid>custbody_other</scriptid><isformula>T</isformula><defaultvalue>wrong formula</defaultvalue><staticlistrecordtype>5</staticlistrecordtype></record>',
    '<record scriptid="custbody_other"><isformula>T</isformula><defaultvalue>wrong formula</defaultvalue><staticlistrecordtype>5</staticlistrecordtype></record>',
    '<record><scriptid>custbody_project</scriptid><scriptid>custbody_other</scriptid><isformula>T</isformula><defaultvalue>wrong formula</defaultvalue><staticlistrecordtype>5</staticlistrecordtype></record>',
  ])('ignores explicitly mismatched or ambiguous metadata identity', (xml) => {
    const result = parseCustomFieldRelations(LIST_HTML, xml, FIELD, PAGE);
    expect(result.customField?.href).toBe(DEFINITION);
    expect(result.formula).toBeUndefined();
    expect(result.sourceList).toBeUndefined();
  });

  it('does not select the first of conflicting source-list values or an invalid record type', () => {
    const result = parseCustomFieldRelations(LIST_HTML, '<record><staticlistrecordtype>5</staticlistrecordtype><staticlistrecordtype>6</staticlistrecordtype><selectrecordtype>-1</selectrecordtype></record>', FIELD, PAGE);
    expect(result.sourceList).toBeUndefined();
  });

  it('rechecks the target after asynchronous reads and discards a previous page result', async () => {
    fetchSpy.mockImplementation(async () => {
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE.replace('42', '43'));
      return response(LIST_HTML, LIST);
    });
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves the exact native name when direct metadata is unavailable', async () => {
    fetchSpy.mockRejectedValue(new Error('Network unavailable'));
    const result = await loadCustomFieldRelations(FIELD, PAGE, undefined, DEFINITION, 'Priority definition');
    expect(result).toMatchObject({
      definition: {
        provenance: 'native-field-link',
        status: 'resolved',
        value: { href: DEFINITION, label: 'Priority definition' },
      },
      definitionStatus: 'resolved', metadataStatus: 'unavailable', sourceStatus: 'not-read',
      customField: { href: DEFINITION, label: 'Priority definition' },
      source: { provenance: 'none', reason: 'metadata-unavailable', status: 'not-read' },
      storage: { provenance: 'none', reason: 'metadata-unavailable', status: 'not-read' },
    });
    expect(fetchSpy).toHaveBeenCalledWith(DEFINITION + '&xml=T', expect.objectContaining({ redirect: 'error', credentials: 'same-origin' }));
  });

  it('keeps an already verified definition after the twelve-second cycle times out, without retrying', async () => {
    vi.useFakeTimers();
    try {
      let requestSignal: AbortSignal | undefined;
      fetchSpy.mockImplementation((url: string, options: RequestInit) => {
        expect(url).toBe(DEFINITION + '&xml=T');
        requestSignal = options.signal ?? undefined;
        return new Promise((_resolve, reject) => options.signal!.addEventListener('abort',
          () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
      });
      const pending = loadCustomFieldRelations(FIELD, PAGE, undefined, DEFINITION, 'Priority definition');
      await vi.advanceTimersByTimeAsync(6_001);
      expect(requestSignal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(6_000);
      await expect(pending).resolves.toMatchObject({
        definitionStatus: 'resolved', metadataStatus: 'unavailable', customField: { href: DEFINITION, label: 'Priority definition' },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('keeps distinct list mismatch and ambiguity states instead of reporting read failure', async () => {
    fetchSpy.mockResolvedValueOnce(response('<table><tr><td>custbody_other</td></tr></table>', LIST));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({
      definitionStatus: 'not-found', metadataStatus: 'not-read', sourceStatus: 'not-read',
    });
    fetchSpy.mockResolvedValueOnce(response(LIST_HTML + LIST_HTML, LIST));
    await expect(loadCustomFieldRelations(FIELD, PAGE)).resolves.toMatchObject({
      definitionStatus: 'ambiguous', metadataStatus: 'not-read', sourceStatus: 'not-read',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
