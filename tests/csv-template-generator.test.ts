// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { csvTemplateGeneratorManifest } from '../src/modules/csv-template-generator/module.manifest';
import entry from '../src/modules/csv-template-generator/module.entry';
import { claimOverlay, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import {
  buildCsvTemplate,
  cleanupCsvTemplateGenerator,
  closeCsvTemplateModal,
  escapeCsvCell,
  extractCsvColumns,
  isRecordPage,
  mountCsvTemplateButton,
  renderCsvTemplateModal,
  serializeCsvMappingMarkdown,
} from '../src/modules/csv-template-generator/module.entry';

describe('csv-template-generator', () => {
  it('omits sample data by default while retaining explicit benign samples', () => {
    const columns = [{id:'memo',isSublist:false,label:'Memo',sampleValue:'Example'}];
    expect(buildCsvTemplate(columns).fullCsv).toBe('memo');
    expect(buildCsvTemplate(columns, {includeSampleData:true}).fullCsv).toBe('memo\nExample');
    expect(csvTemplateGeneratorManifest.settings?.find(setting => setting.key === 'includeSampleData')?.defaultValue).toBe(false);
  });
  it('omits formula-like import samples without changing them into different business values', () => {
    const result = buildCsvTemplate([
      {id:'memo',isSublist:false,label:'=label',sampleValue:'\t=1+1'},
      {id:'entity',isSublist:false,label:'Entity',mandatory:true,sampleValue:'@SUM(1)'},
    ], {headerMode:'labels',includeSampleData:true});
    expect(result.csvHeader).toBe("'=label,Entity");
    expect(result.csvSampleRow).toBe(',REQUIRED_VALUE');
    expect(result.fullCsv).not.toContain('SUM(');
  });
  it('preserves pre-existing and externally changed stylesheet nodes on close', () => {
    const foreign = document.createElement('style'); foreign.id = 'nsp-csv-template-style'; foreign.textContent = '/* Other owner */'; document.head.append(foreign);
    renderCsvTemplateModal(document, buildCsvTemplate([])); closeCsvTemplateModal(document);
    expect(foreign.isConnected).toBe(true); foreign.remove();
    renderCsvTemplateModal(document, buildCsvTemplate([]));
    const changed = document.getElementById('nsp-csv-template-style')!; changed.textContent = '/* External change */';
    closeCsvTemplateModal(document); expect(changed.isConnected).toBe(true); expect(changed.textContent).toBe('/* External change */');
  });
  it('uses real iframe fields, revokes the old scope and closes on iframe replacement', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<div class="uir-field-wrapper" data-field-name="memo"><span id="memo_fs_lbl">Memo</span><input id="memo" name="memo" value="Demo memo"></div>';
    const first = new LifecycleScope(); const current = new LifecycleScope();
    const context = { url: 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123', uiAdapter: resolveNetSuiteUiAdapter(document) };
    await entry.onAction?.({ ...context, scope: first });
    const old = doc.getElementById('nsp-csv-template-modal')!;
    expect(old.textContent).toContain('memo');
    await entry.onAction?.({ ...context, scope: current });
    const newer = doc.getElementById('nsp-csv-template-modal')!;
    expect(newer).not.toBe(old); await first.dispose(); expect(newer.isConnected).toBe(true);
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; frame.replaceWith(replacement);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(doc.getElementById('nsp-csv-template-modal')).toBeNull(); expect(doc.getElementById('nsp-csv-template-style')).toBeNull();
    await current.dispose();
  });
  it('closed modal never announces a pending clipboard result or changes the replacement modal', async () => {
    let resolve!: () => void;
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
    const old = renderCsvTemplateModal(document, buildCsvTemplate([]));
    const copy = [...old.querySelectorAll('button')].find(button => button.textContent === 'Copy CSV Text')!;
    copy.click(); closeCsvTemplateModal(document);
    const newer = renderCsvTemplateModal(document, buildCsvTemplate([])); resolve(); await Promise.resolve(); await Promise.resolve();
    expect(copy.textContent).toBe('Copy CSV Text'); expect(newer.isConnected).toBe(true);
    expect(newer.textContent).not.toContain('Copied!');
  });
  it('disable cleans the actual iframe modal and owned style while preserving another overlay', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const doc = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    const foreign = claimOverlay({ document: doc, owner: 'other-module', slot: 'fixture', layer: OVERLAY_LAYER.panel });
    foreign.host.textContent = 'Keep me';
    renderCsvTemplateModal(doc, buildCsvTemplate([]));
    await entry.onDisable?.({ url: location.href, uiAdapter: resolveNetSuiteUiAdapter(document) });
    expect(doc.getElementById('nsp-csv-template-modal')).toBeNull();
    expect(doc.getElementById('nsp-csv-template-style')).toBeNull();
    expect(foreign.host.isConnected).toBe(true); foreign.release();
  });
  it('Escape reaches the modal disposer and removes owned styles', () => {
    renderCsvTemplateModal(document, buildCsvTemplate([]));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('nsp-csv-template-modal')).toBeNull();
    expect(document.getElementById('nsp-csv-template-style')).toBeNull();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupCsvTemplateGenerator(document);
    entry.onDisable?.({ url: location.href }); resetObserverBus();
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(csvTemplateGeneratorManifest).toMatchObject({
      categoryKey: 'categoryDeveloper',
      defaultEnabled: false,
      id: 'csv-template-generator',
      pack: 'record-fields',
      riskLevel: 'read',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(csvTemplateGeneratorManifest.settings?.length).toBe(2);
  });

  it('detects NetSuite record and transaction pages', () => {
    expect(isRecordPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=500')).toBe(true);
    expect(isRecordPage('https://td3050000.app.netsuite.com/app/common/entity/cust.nl?id=100')).toBe(true);
    expect(isRecordPage('https://google.com')).toBe(false);
  });

  it('escapes CSV cells with commas, quotes, and newlines properly', () => {
    expect(escapeCsvCell('simple')).toBe('simple');
    expect(escapeCsvCell('Hello, World')).toBe('"Hello, World"');
    expect(escapeCsvCell('He said "Hello"')).toBe('"He said ""Hello"""');
  });

  it('extracts columns and builds CSV template with field IDs and labels', () => {
    const columns = [
      { id: 'entity', isSublist: false, label: 'Customer', mandatory: true, sampleValue: 'Acme Corp' },
      { id: 'trandate', isSublist: false, label: 'Date', mandatory: true, sampleValue: '2026-08-15' },
      { id: 'memo', isSublist: false, label: 'Memo', mandatory: false, sampleValue: 'Test Order, Priority' },
      { id: 'item', isSublist: true, label: 'Item', sampleValue: 'WIDGET-01', sublistId: 'item' },
    ];

    const resultIds = buildCsvTemplate(columns, { headerMode: 'fieldIds', includeSampleData: true });
    expect(resultIds.csvHeader).toBe('entity,trandate,memo,item');
    expect(resultIds.fullCsv).toContain('entity,trandate,memo,item');
    expect(resultIds.fullCsv).toContain('Acme Corp,2026-08-15,"Test Order, Priority",WIDGET-01');

    const resultLabels = buildCsvTemplate(columns, { headerMode: 'labels', includeSampleData: false });
    expect(resultLabels.csvHeader).toBe('Customer,Date,Memo,Item');
    expect(resultLabels.fullCsv).toBe('Customer,Date,Memo,Item');

    const md = serializeCsvMappingMarkdown(resultIds);
    expect(md).toContain('# NetSuite CSV Import Template Mapping Reference');
    expect(md).toContain('`entity`');
    expect(md).toContain('Customer');
  });

  it('keeps the legacy title button absent while rendering the modal safely', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Sales Order #SO100</div>
    `;

    mountCsvTemplateButton(document);
    const btn = document.getElementById('nsp-csv-template-btn');
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain('Generate CSV Template');
    // The runtime no longer calls this compatibility helper; RaccoDeck opens the modal directly.
    const modal = renderCsvTemplateModal(document, buildCsvTemplate([]));
    expect(modal).toBeTruthy();
    expect(modal?.textContent).toContain('CSV Import Template Generator');

    const style = document.getElementById('nsp-csv-template-style');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('1. Base / Common Styles');
    expect(css).toContain('2. Classic NetSuite Theme');
    expect(css).toContain('3. Redwood NetSuite Theme');
    expect(css).toContain('4. NetSuite Next / SuiteExperience');

    closeCsvTemplateModal(document);
    expect(document.getElementById('nsp-csv-template-modal')).toBeNull();
  });
});
