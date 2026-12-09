import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';

/** Feature-owned styles inside Workbench's shared ShadowRoot, never native DOM. */
export const savedSearchExporterCss = `${inspectionPanelCss}
  .nsp-saved-search-panel .nsp-saved-search-exporter { display: grid; gap: var(--nsp-rds-space-md); padding: var(--nsp-rds-space-md); border: 1px solid var(--nsp-rds-border-divider); border-radius: var(--nsp-rds-radius-xl); }
  .nsp-saved-search-panel .nsp-saved-search-exporter h3, .nsp-saved-search-panel .nsp-saved-search-exporter p { margin: 0; }
  .nsp-saved-search-panel .nsp-saved-search-exporter h3 { font: var(--nsp-rds-type-subsection-title); }
  .nsp-saved-search-panel .nsp-saved-search-exporter-controls, .nsp-saved-search-panel .nsp-saved-search-exporter-actions { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm) var(--nsp-rds-space-md); }
  .nsp-saved-search-panel .nsp-saved-search-exporter-controls { align-items: end; }
  .nsp-saved-search-panel .nsp-saved-search-exporter-actions { align-items: center; justify-content: flex-end; }
  .nsp-saved-search-panel textarea { width: 100%; min-width: 0; box-sizing: border-box; }
  .nsp-saved-search-panel .nsp-saved-search-exporter-variable { display: grid; gap: var(--nsp-rds-space-xs); font: var(--nsp-rds-type-caption); min-width: 0; }
  .nsp-saved-search-panel .nsp-saved-search-exporter-option { display: inline-flex; align-items: center; gap: var(--nsp-rds-space-xs); min-height: var(--nsp-rds-space-3xl); }
  .nsp-saved-search-panel .nsp-saved-search-exporter-option input { width: auto; }
  .nsp-saved-search-panel .nsp-saved-search-exporter-secondary { border-top: 1px solid var(--nsp-rds-border-divider); padding-block: var(--nsp-rds-space-md); }
  .nsp-saved-search-panel .nsp-saved-search-exporter-secondary summary { cursor: pointer; font: var(--nsp-rds-type-control); }
  .nsp-saved-search-panel .nsp-saved-search-exporter-secondary-body { display: grid; gap: var(--nsp-rds-space-sm); margin-top: var(--nsp-rds-space-md); }
  .nsp-saved-search-panel .nsp-saved-search-template-row { display: flex; gap: var(--nsp-rds-space-sm); flex-wrap: wrap; }
`;
