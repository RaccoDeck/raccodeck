import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import {
  EXPORT_AUDIT_STORAGE_KEY,
  type ExportAuditEntry,
} from './storage-schema';

export type { ExportAuditEntry } from './storage-schema';

export const STORAGE_KEY = EXPORT_AUDIT_STORAGE_KEY;
const MAX_ENTRIES = 200;

export const VALID_AUDIT_FORMATS = Object.freeze([
  'CSV',
  'XLSX',
  'JSON',
  'SUITESCRIPT',
  'XML',
  'TEXT',
] as const);

/**
 * Validates an unknown candidate against the ExportAuditEntry contract.
 */
export function isValidAuditEntry(candidate: unknown): candidate is ExportAuditEntry {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    c.id.trim().length > 0 &&
    typeof c.timestamp === 'string' &&
    typeof c.title === 'string' &&
    typeof c.format === 'string' &&
    (VALID_AUDIT_FORMATS as readonly string[]).includes(c.format)
  );
}

/**
 * Neutralizes potential spreadsheet formula injection in CSV cells.
 */
export function sanitizeCsvValue(val: unknown): string {
  const str = String(val ?? '');
  const trimmed = str.trimStart();
  const needsNeutralization = /^[=+@\t\r-]/.test(trimmed);
  const safeStr = needsNeutralization ? `'${str}` : str;
  return `"${safeStr.replace(/"/g, '""')}"`;
}

/**
 * Historical sample entries preserved for isolated fixture/demonstration testing.
 * @deprecated Must not be used as an automatic fallback for genuine user audit logs.
 */
export const SAMPLE_ENTRIES: ExportAuditEntry[] = [
  {
    id: 'audit-1',
    timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
    title: 'Open Invoices by Aging',
    format: 'CSV',
    rowCount: 248,
    sourceModule: 'saved-search-exporter',
    recordType: 'Saved Search',
  },
  {
    id: 'audit-2',
    timestamp: new Date(Date.now() - 3600000 * 5).toISOString(),
    title: 'Sales Order #SO10423 Full Data',
    format: 'JSON',
    rowCount: 1,
    sourceModule: 'record-exporter',
    recordType: 'Sales Order',
  },
  {
    id: 'audit-3',
    timestamp: new Date(Date.now() - 3600000 * 24).toISOString(),
    title: 'Item Master Valuation Report',
    format: 'XLSX',
    rowCount: 1250,
    sourceModule: 'dataset-workbook-report-exporter',
    recordType: 'Dataset Report',
  },
];

export async function loadExportHistory(): Promise<ExportAuditEntry[]> {
  try {
    if (typeof browser !== 'undefined' && browser.storage?.local) {
      const res = await browser.storage.local.get(STORAGE_KEY);
      if (Array.isArray(res[STORAGE_KEY])) {
        return (res[STORAGE_KEY] as unknown[]).filter(isValidAuditEntry);
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(isValidAuditEntry);
        }
      }
    }
  } catch {
    // Return honest empty state on uninitialized storage or parse failure
  }
  return [];
}

export async function logExportEvent(entry: Omit<ExportAuditEntry, 'id' | 'timestamp'>): Promise<ExportAuditEntry> {
  const newEntry: ExportAuditEntry = {
    ...entry,
    id: `export-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };

  const history = await loadExportHistory();
  history.unshift(newEntry);
  if (history.length > MAX_ENTRIES) {
    history.length = MAX_ENTRIES;
  }

  try {
    if (typeof browser !== 'undefined' && browser.storage?.local) {
      await runCollectionStorageMutation({
        entries: history,
        type: 'export-audit.history-replace',
      });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    }
  } catch {
    // ignore
  }

  return newEntry;
}

export async function clearExportHistory(): Promise<boolean> {
  try {
    if (typeof browser !== 'undefined' && browser.storage?.local) {
      await runCollectionStorageMutation({
        entries: [],
        type: 'export-audit.history-replace',
      });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    }
    return true;
  } catch {
    return false;
  }
}

export const entry: FeatureEntry = {
  async renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const panelDocument = container.ownerDocument;
    const panelWindow = panelDocument.defaultView ?? window;

    const history = await loadExportHistory();

    const wrapper = panelDocument.createElement('div');
    wrapper.className = 'nsp-export-audit-panel';
    wrapper.setAttribute('data-testid', 'export-history-audit-panel');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b; max-height: 80vh; overflow-y: auto;';

    // Header
    const header = panelDocument.createElement('div');
    header.style.cssText = 'display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;';
    
    const titleDiv = panelDocument.createElement('div');
    titleDiv.style.cssText = 'font-weight: 600; font-size: 15px; display: inline-flex; align-items: center; gap: 6px;';
    const shieldIcon = createSvgIcon(panelDocument, 'shield', { size: 16 });
    shieldIcon.style.color = '#2563eb';
    const titleText = panelDocument.createElement('span');
    titleText.textContent = 'Export History & Privacy Audit';
    titleDiv.append(shieldIcon, titleText);

    const countDiv = panelDocument.createElement('div');
    countDiv.style.cssText = 'font-size: 11px; color: #64748b;';
    countDiv.textContent = `${history.length} Exports Tracked (Local Only)`;

    header.append(titleDiv, countDiv);
    wrapper.appendChild(header);

    // Metrics Bar
    const totalRows = history.reduce((sum, item) => sum + (item.rowCount || 0), 0);
    const metrics = panelDocument.createElement('div');
    metrics.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; font-size: 12px; text-align: center;';
    metrics.innerHTML = `
      <div><div style="font-weight: 700; font-size: 14px; color: #2563eb;">${history.length}</div><div style="color: #64748b;">Total Exports</div></div>
      <div><div style="font-weight: 700; font-size: 14px; color: #059669;">${totalRows.toLocaleString()}</div><div style="color: #64748b;">Rows Exported</div></div>
      <div><div style="font-weight: 700; font-size: 14px; color: #7c3aed;">100%</div><div style="color: #64748b;">Private & Local</div></div>
    `;
    wrapper.appendChild(metrics);

    // Filter and Actions Bar
    const actionsBar = panelDocument.createElement('div');
    actionsBar.style.cssText = 'display: flex; justify-content: space-between; align-items: center; gap: 8px;';

    const searchInput = panelDocument.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Filter exports (title, format)...';
    searchInput.setAttribute('data-testid', 'export-audit-filter-input');
    searchInput.style.cssText = 'flex: 1; padding: 4px 8px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px;';
    actionsBar.appendChild(searchInput);

    const exportCsvBtn = panelDocument.createElement('button');
    exportCsvBtn.type = 'button';
    exportCsvBtn.className = 'nsp-export-audit-btn is-primary';
    exportCsvBtn.setAttribute('data-testid', 'export-audit-download-csv');
    exportCsvBtn.style.cssText = 'display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 11px; font-weight: 600; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white; white-space: nowrap;';
    const dlIcon = createSvgIcon(panelDocument, 'download', { size: 13 });
    const dlLabel = panelDocument.createElement('span');
    dlLabel.textContent = 'Export Audit CSV';
    exportCsvBtn.append(dlIcon, dlLabel);

    exportCsvBtn.onclick = () => {
      const headers = ['Timestamp', 'Title', 'Format', 'Row Count', 'Source Module', 'Record Type'];
      const rows = history.map((h) => [
        sanitizeCsvValue(h.timestamp),
        sanitizeCsvValue(h.title),
        sanitizeCsvValue(h.format),
        h.rowCount != null ? String(h.rowCount) : '0',
        sanitizeCsvValue(h.sourceModule),
        sanitizeCsvValue(h.recordType),
      ]);
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new panelWindow.Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = panelWindow.URL.createObjectURL(blob);
      const a = panelDocument.createElement('a');
      a.href = url;
      a.download = `netsuite_export_audit_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      panelWindow.URL.revokeObjectURL(url);
      helpers.setStatus({ iconKey: 'check', text: `Audit log downloaded (${history.length} entries)`, tone: 'success' });
    };
    actionsBar.appendChild(exportCsvBtn);

    const clearBtn = panelDocument.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'nsp-export-audit-btn is-danger';
    clearBtn.setAttribute('data-testid', 'export-audit-clear-btn');
    clearBtn.style.cssText = 'display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; font-size: 11px; cursor: pointer; border-radius: 4px; border: 1px solid #fecdd3; background: #fff1f2; color: #9f1239; white-space: nowrap;';
    const trashIcon = createSvgIcon(panelDocument, 'trash', { size: 13 });
    const clearLabel = panelDocument.createElement('span');
    clearLabel.textContent = 'Clear';
    clearBtn.append(trashIcon, clearLabel);

    clearBtn.onclick = async () => {
      if (panelWindow.confirm('Clear all local export audit history?')) {
        await clearExportHistory();
        helpers.setStatus({ text: 'Export history cleared.', tone: 'warning' });
        entry.renderPanel?.(container, context, helpers);
      }
    };
    actionsBar.appendChild(clearBtn);

    wrapper.appendChild(actionsBar);

    // Table
    const tableContainer = panelDocument.createElement('div');
    tableContainer.style.cssText = 'border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: white;';

    const table = panelDocument.createElement('table');
    table.setAttribute('data-testid', 'export-audit-table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;';

    table.innerHTML = `
      <thead style="background: #f1f5f9; border-bottom: 1px solid #cbd5e1;">
        <tr>
          <th style="padding: 6px 8px; font-weight: 600;">Time</th>
          <th style="padding: 6px 8px; font-weight: 600;">Title / Search</th>
          <th style="padding: 6px 8px; font-weight: 600;">Format</th>
          <th style="padding: 6px 8px; font-weight: 600;">Rows</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector('tbody')!;

    const renderExportHistoryRows = (query = '') => {
      tbody.innerHTML = '';
      const q = query.trim().toLowerCase();
      const filtered = history.filter((h) => !q || h.title.toLowerCase().includes(q) || h.format.toLowerCase().includes(q));

      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="padding: 16px; text-align: center; color: #94a3b8;">No exports recorded yet</td></tr>';
        return;
      }

      filtered.forEach((h) => {
        const tr = panelDocument.createElement('tr');
        tr.style.cssText = 'border-bottom: 1px solid #f1f5f9;';

        const timeStr = new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' });
        const formatColor = h.format === 'XLSX' ? '#059669' : h.format === 'CSV' ? '#2563eb' : '#7c3aed';

        tr.innerHTML = `
          <td style="padding: 6px 8px; color: #64748b; white-space: nowrap;">${timeStr}</td>
          <td style="padding: 6px 8px; font-weight: 500;">${h.title}</td>
          <td style="padding: 6px 8px;"><span style="font-weight: 600; color: ${formatColor}; background: #f8fafc; border: 1px solid #e2e8f0; padding: 2px 5px; border-radius: 4px;">${h.format}</span></td>
          <td style="padding: 6px 8px; color: #475569;">${h.rowCount != null ? h.rowCount.toLocaleString() : '-'}</td>
        `;
        tbody.appendChild(tr);
      });
    };

    renderExportHistoryRows();
    searchInput.oninput = () => renderExportHistoryRows(searchInput.value);

    tableContainer.appendChild(table);
    wrapper.appendChild(tableContainer);

    container.appendChild(wrapper);
  },
};

export default entry;
