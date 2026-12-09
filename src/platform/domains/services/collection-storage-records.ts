export const EXPORT_AUDIT_STORAGE_KEY = 'nsp_export_audit_history';

export interface ExportAuditEntry {
  format: 'CSV' | 'XLSX' | 'JSON' | 'SUITESCRIPT' | 'XML' | 'TEXT';
  id: string;
  recordType?: string;
  rowCount?: number;
  sourceModule?: string;
  timestamp: string;
  title: string;
}

export const RECORD_TAB_PRESETS_STORAGE_KEY = 'nsp_record_tab_presets';

export interface TabPresetItem {
  id: string;
  recordType?: string;
  title: string;
  url: string;
}

export interface TabPreset {
  color?: string;
  createdAt: string;
  description?: string;
  id: string;
  name: string;
  tabs: TabPresetItem[];
}
