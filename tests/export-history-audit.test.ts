// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearExportHistory,
  entry,
  isValidAuditEntry,
  loadExportHistory,
  logExportEvent,
  SAMPLE_ENTRIES,
  sanitizeCsvValue,
} from '../src/modules/export-history-audit/module.entry';

describe('export-history-audit module', () => {
  beforeEach(async () => {
    document.body.innerHTML = '';
    await clearExportHistory();
  });

  it('starts with an honest empty history and logs genuine export events', async () => {
    const initial = await loadExportHistory();
    expect(initial).toEqual([]);

    const logged = await logExportEvent({
      title: 'Customer Aging Summary',
      format: 'CSV',
      rowCount: 105,
      sourceModule: 'saved-search-exporter',
    });

    expect(logged.id).toContain('export-');
    expect(logged.title).toBe('Customer Aging Summary');

    const updated = await loadExportHistory();
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('Customer Aging Summary');
    expect(updated[0].format).toBe('CSV');
    expect(updated[0].rowCount).toBe(105);
  });

  it('clears export history cleanly', async () => {
    await logExportEvent({
      title: 'Temporary Export',
      format: 'JSON',
      rowCount: 10,
    });
    expect((await loadExportHistory()).length).toBe(1);

    const ok = await clearExportHistory();
    expect(ok).toBe(true);

    const afterClear = await loadExportHistory();
    expect(afterClear).toHaveLength(0);
  });

  it('validates candidate entries and rejects malformed objects', () => {
    expect(isValidAuditEntry(SAMPLE_ENTRIES[0])).toBe(true);
    expect(isValidAuditEntry(null)).toBe(false);
    expect(isValidAuditEntry({})).toBe(false);
    expect(isValidAuditEntry({ id: '', title: 'Test', timestamp: '2026-01-01', format: 'CSV' })).toBe(false);
    expect(isValidAuditEntry({ id: '1', title: 'Test', timestamp: '2026-01-01', format: 'INVALID_FORMAT' })).toBe(false);
    expect(isValidAuditEntry({ id: '1', title: 'Test', timestamp: '2026-01-01', format: 'XLSX' })).toBe(true);
  });

  it('sanitizes cells to neutralize spreadsheet formula injection', () => {
    expect(sanitizeCsvValue('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(sanitizeCsvValue('+12345')).toBe(`"'+12345"`);
    expect(sanitizeCsvValue('-SUM(A1:A10)')).toBe(`"'-SUM(A1:A10)"`);
    expect(sanitizeCsvValue('@SUM(A1:A10)')).toBe(`"'@SUM(A1:A10)"`);
    expect(sanitizeCsvValue('Standard Name')).toBe(`"Standard Name"`);
  });

  it('renders interactive panel with metrics, filters, Redwood SVG icons, and export table', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    await entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="export-history-audit-panel"]');
    expect(panel).not.toBeNull();

    const filterInput = container.querySelector('[data-testid="export-audit-filter-input"]');
    expect(filterInput).not.toBeNull();

    const downloadCsv = container.querySelector('[data-testid="export-audit-download-csv"]');
    expect(downloadCsv).not.toBeNull();
    // SVG icon verified inside button
    expect(downloadCsv?.querySelector('svg[data-nsp-icon="download"]')).not.toBeNull();

    const clearBtn = container.querySelector('[data-testid="export-audit-clear-btn"]');
    expect(clearBtn).not.toBeNull();
    expect(clearBtn?.querySelector('svg[data-nsp-icon="trash"]')).not.toBeNull();

    const headerShield = panel?.querySelector('svg[data-nsp-icon="shield"]');
    expect(headerShield).not.toBeNull();
  });
});
