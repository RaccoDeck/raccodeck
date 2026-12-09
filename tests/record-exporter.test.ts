// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { BridgeResult, RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import {
  RECORD_EXPORT_FIELD_CANDIDATE_LIMIT,
  RECORD_EXPORT_FIELD_LIMIT,
  RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT,
  RECORD_EXPORT_SUBLIST_LIMIT,
  RECORD_EXPORT_SUBLIST_FIELD_LIMIT,
  RECORD_EXPORT_SUBLIST_LINE_LIMIT,
  RECORD_EXPORT_TEXT_LIMIT,
  buildRecordExportSnapshot,
  evaluateRecordExportPage,
  loadRecordExportPayload,
  renderRecordExporterPanel,
  serializeRecordFieldsToCsv,
  serializeRecordObjectFieldsToCsv,
} from '../src/modules/record-exporter/module.entry';
import { recordExporterManifest } from '../src/modules/record-exporter/module.manifest';

function loadFixture(): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', 'netsuite-redwood-record.html'), 'utf8');
}

it('keeps native cell data out of Exporter BODY fields', () => {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', 'semantic-field-identity.html'), 'utf8');
  const snapshot = buildRecordExportSnapshot('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1', document);
  expect(snapshot.fields.map(({ id }) => id)).toEqual(['grossamt']);
  expect(JSON.stringify(snapshot.fields)).not.toMatch(/GROSS_A|TAX_A|GROSS_B/);
});

function makeRecordObjectResult(): BridgeResult<RecordObjectSnapshot> {
  return {
    ok: true,
    data: {
      id: '1',
      type: 'salesorder',
      fields: [
        { id: 'entity', text: 'Acme Redwood', value: '123' },
        { id: 'memo', text: '', value: 'Review, then approve' },
        { id: 'custbody_api_token', text: '', value: 'do-not-export' },
      ],
      metadata: {
        source: 'xml',
        suiteScript1Enriched: true,
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&xml=T&_csrf=secret&h=secret',
        usedEditMode: false,
      },
      sublists: [
        {
          id: 'item',
          lineCount: 125,
          lineLimit: RECORD_EXPORT_SUBLIST_LINE_LIMIT,
          fieldLimit: RECORD_EXPORT_SUBLIST_FIELD_LIMIT,
          fields: ['item', 'quantity'],
          rows: [{
            line: 0,
            values: {
              item: { text: 'Consulting', value: '456' },
              quantity: { text: '', value: '2' },
            },
          }],
          source: 'xml+suiteScript1',
          truncated: true,
          warnings: [],
        },
      ],
      warnings: [],
    },
  };
}

describe('record exporter bounded enrichment', () => {
  it('combines the visible DOM snapshot with bounded record data and sanitized URLs', async () => {
    loadFixture();
    const sourceResult = makeRecordObjectResult();
    const readSnapshot = vi.fn(async () => sourceResult);
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&_csrf=page-secret&h=page-secret',
      document,
      readSnapshot,
    );

    expect(readSnapshot).toHaveBeenCalledWith({
      fieldLimit: RECORD_EXPORT_FIELD_LIMIT,
      sublistFieldLimit: RECORD_EXPORT_SUBLIST_FIELD_LIMIT,
      sublistLineLimit: RECORD_EXPORT_SUBLIST_LINE_LIMIT,
    }, 12000);
    expect(payload.fields.map((field) => field.id)).toEqual(['entity', 'trandate']);
    expect(payload.sublists.map((sublist) => sublist.id)).toEqual(['item']);
    expect(payload.limits).toEqual({
      fieldLimit: 250,
      sublistFieldLimit: 40,
      sublistLimit: 100,
      sublistLineLimit: 100,
    });
    expect(payload.url).toBe('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1');
    expect('error' in payload.recordObject).toBe(false);
    if ('error' in payload.recordObject) throw new Error(payload.recordObject.error);
    expect(payload.recordObject.metadata.url).toBe(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&xml=T',
    );
    expect(payload.recordObject.fields.some((field) => field.id === 'custbody_api_token')).toBe(false);
    expect(payload.recordObject.sublists[0]?.truncated).toBe(true);
    expect((sourceResult.ok && sourceResult.data.metadata.url) || '').toContain('_csrf=secret');
    expect(serializeRecordObjectFieldsToCsv(payload)).toContain('memo,"Review, then approve",');
  });

  it('accepts an exact NetSuite Next record route and preserves its path record id', async () => {
    loadFixture();
    const hiddenMessages = document.createElement('script');
    hiddenMessages.type = 'application/json';
    hiddenMessages.textContent = JSON.stringify({
      failed: 'An unexpected error occurred',
      permissions: 'You do not have permissions to set this value',
    });
    document.body.append(hiddenMessages);
    const readSnapshot = vi.fn(async () => makeRecordObjectResult());
    const url = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
    const payload = await loadRecordExportPayload(url, document, readSnapshot);

    expect(evaluateRecordExportPage(document, url)).toMatchObject({
      allowed: true,
      recordId: '6606',
      url,
    });
    expect(payload.supportedPage).toBe(true);
    expect(payload.url).toBe(url);
    expect(payload.fields.map((field) => field.id)).toEqual(['entity', 'trandate']);
    expect(readSnapshot).toHaveBeenCalledOnce();
    expect('error' in payload.recordObject).toBe(false);
  });

  it('still rejects a visible expired-session message', () => {
    loadFixture();
    document.body.innerHTML = '<main>Your session has timed out.</main>';

    expect(evaluateRecordExportPage(
      document,
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    ).allowed).toBe(false);
  });

  it('keeps a visible DOM fallback and sanitizes bridge errors', async () => {
    loadFixture();
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
      vi.fn(async () => {
        throw new Error('Failed (https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&_csrf=secret).');
      }),
    );

    expect(payload.fields).toHaveLength(2);
    expect(payload.sublists).toHaveLength(1);
    expect(payload.recordObject).toEqual({
      error: 'Failed (https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1).',
    });
    expect(serializeRecordObjectFieldsToCsv(payload)).toBe('id,value,text');
  });

  it('renders the enriched state, capture limits, truncation, and export actions', async () => {
    loadFixture();
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
      vi.fn(async () => makeRecordObjectResult()),
    );
    const container = document.createElement('section');

    renderRecordExporterPanel(container, payload);

    expect(container.textContent).toContain('Bounded record object: salesorder 1 | 2 fields | 1 sublists');
    expect(container.textContent).toContain('Visible capture: 2 fields from 2/2 candidates | 1 sublists from 1/1 candidates | complete');
    expect(container.textContent).toContain('Capture limits: 250 body fields | 100 sublists | 40 columns and 100 rows per sublist');
    expect(container.textContent).toContain('Truncated sublist: item: 1/125 rows captured');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy visible fields CSV',
      'Copy visible sublists CSV',
      'Copy record fields CSV',
    ]);
  });

  it('declares the page-context and legacy read APIs used by the bounded bridge', () => {
    expect(recordExporterManifest.version).toBe('0.3.0');
    expect(recordExporterManifest.netSuiteApis).toEqual(['dom', 'url', 'page-context', 'nlapi']);
    expect(recordExporterManifest.riskLevel).toBe('export');
    expect(recordExporterManifest.uiSupport?.next).toBe('supported');
  });

  it('rejects unsupported, edit, login, and non-NetSuite pages before invoking the bridge', async () => {
    loadFixture();
    const readSnapshot = vi.fn(async () => makeRecordObjectResult());

    for (const url of [
      'http://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      'https://example.com/app/accounting/transactions/salesord.nl?id=1',
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&e=T',
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=1',
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl',
    ]) {
      const payload = await loadRecordExportPayload(url, document, readSnapshot);
      expect(payload.supportedPage).toBe(false);
      expect(payload.fields).toEqual([]);
    }

    document.title = 'NetSuite Login';
    expect(evaluateRecordExportPage(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    ).allowed).toBe(false);
    expect(readSnapshot).not.toHaveBeenCalled();
  });

  it('bounds visible capture, excludes hidden and sensitive fields, sanitizes text, and neutralizes CSV formulas', async () => {
    document.title = 'Sales Order';
    document.body.innerHTML = '';
    for (let index = 0; index < RECORD_EXPORT_FIELD_LIMIT + 5; index += 1) {
      const label = document.createElement('label');
      label.htmlFor = `custbody_field_${index}`;
      label.textContent = `Field ${index}`;
      const input = document.createElement('input');
      input.id = `custbody_field_${index}`;
      input.value = index === 0 ? '=HYPERLINK("https://example.test")' : `value-${index}`;
      document.body.append(label, input);
    }
    const secretLabel = document.createElement('label');
    secretLabel.htmlFor = 'custbody_api_token';
    secretLabel.textContent = 'API token';
    const secret = document.createElement('input');
    secret.id = 'custbody_api_token';
    secret.value = 'do-not-export';
    const hiddenLabel = document.createElement('label');
    hiddenLabel.htmlFor = 'custbody_hidden_value';
    hiddenLabel.textContent = 'Hidden value';
    hiddenLabel.hidden = true;
    const hidden = document.createElement('input');
    hidden.id = 'custbody_hidden_value';
    hidden.value = 'hidden';
    document.body.append(secretLabel, secret, hiddenLabel, hidden);

    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&_csrf=secret',
      document,
      vi.fn(async () => makeRecordObjectResult()),
    );

    expect(payload.fields).toHaveLength(RECORD_EXPORT_FIELD_LIMIT);
    expect(payload.fields.some((field) => field.id === 'custbody_api_token')).toBe(false);
    expect(payload.fields.some((field) => field.id === 'custbody_hidden_value')).toBe(false);
    expect(payload.capture).toMatchObject({
      excludedSensitiveFields: 1,
      fieldCandidatesCaptured: RECORD_EXPORT_FIELD_LIMIT + 7,
      fieldCandidatesTotal: RECORD_EXPORT_FIELD_LIMIT + 7,
      fieldsCaptured: RECORD_EXPORT_FIELD_LIMIT,
      truncated: true,
    });
    expect(payload.context.url).not.toContain('_csrf');
    expect(serializeRecordFieldsToCsv(payload).split('\n')[1]).toContain("'=HYPERLINK");
    expect(payload.fields.every((field) => field.value.length <= RECORD_EXPORT_TEXT_LIMIT)).toBe(true);
    expect(RECORD_EXPORT_FIELD_CANDIDATE_LIMIT).toBe(1_000);
    expect(RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT).toBe(200);
  });

  it('reports field and sublist candidate limits separately from output limits', () => {
    document.title = 'Sales Order';
    document.body.innerHTML = '';
    for (let index = 0; index < RECORD_EXPORT_FIELD_CANDIDATE_LIMIT + 5; index += 1) {
      const label = document.createElement('label');
      label.htmlFor = `custbody_candidate_${index}`;
      label.textContent = `Candidate ${index}`;
      const input = document.createElement('input');
      input.id = `custbody_candidate_${index}`;
      input.value = String(index);
      document.body.append(label, input);
    }
    for (let index = 0; index < RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT + 5; index += 1) {
      const table = document.createElement('table');
      table.dataset.nsSublistId = `candidate_${index}`;
      table.innerHTML = '<thead><tr><th data-ns-column-id="memo">Memo</th></tr></thead><tbody></tbody>';
      document.body.append(table);
    }

    const snapshot = buildRecordExportSnapshot(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(snapshot.capture).toMatchObject({
      fieldCandidatesCaptured: RECORD_EXPORT_FIELD_CANDIDATE_LIMIT,
      fieldCandidatesTotal: RECORD_EXPORT_FIELD_CANDIDATE_LIMIT + 5,
      fieldsCaptured: RECORD_EXPORT_FIELD_LIMIT,
      sublistCandidatesCaptured: RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT,
      sublistCandidatesTotal: RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT + 5,
      sublistsCaptured: RECORD_EXPORT_SUBLIST_LIMIT,
      truncated: true,
    });
  });

  it('acknowledges copy work immediately, prevents duplicate copies, and reports success', async () => {
    loadFixture();
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
      vi.fn(async () => makeRecordObjectResult()),
    );
    const container = document.createElement('section');
    let resolveCopy: (() => void) | undefined;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderRecordExporterPanel(container, payload);
    const button = container.querySelector<HTMLButtonElement>('button')!;
    button.click();
    button.click();

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Copying...');
    expect(writeText).toHaveBeenCalledTimes(1);
    resolveCopy?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Copied');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Copy JSON copied.');
  });

  it('keeps copy failures visible and retryable', async () => {
    loadFixture();
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
      vi.fn(async () => makeRecordObjectResult()),
    );
    const container = document.createElement('section');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });

    renderRecordExporterPanel(container, payload);
    const button = container.querySelector<HTMLButtonElement>('button')!;
    button.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Retry copy');
    expect(container.querySelector('[role="status"]')?.textContent).toContain('could not be copied');
  });

  it('uses a removable selection fallback when clipboard permission is denied', async () => {
    loadFixture();
    const payload = await loadRecordExportPayload(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
      vi.fn(async () => makeRecordObjectResult()),
    );
    const container = document.createElement('section');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });

    renderRecordExporterPanel(container, payload);
    const button = container.querySelector<HTMLButtonElement>('button')!;
    button.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(button.textContent).toBe('Copied');
    expect(document.querySelector('textarea[readonly]')).toBeNull();
  });
});
