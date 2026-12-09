/** Layout only: colors, typography and controls come from the shared Redwood kit. */
export const advancedFieldHelpCss = `
  :host { display: block; height: 100%; min-height: 0; min-width: 0; width: 100%; }
  .nsp-afh, .nsp-afh * { box-sizing: border-box; }
  .nsp-afh { background: var(--nsp-rds-surface-base); color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body); display: flex; flex-direction: column; height: 100%; max-height: 100%; min-height: 0; min-width: 0; overflow: hidden; }
  .nsp-afh__banner { display: grid; flex: 0 0 auto; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: 6px 14px; padding: 8px 14px; background: var(--nsp-rds-surface-page); border-bottom: 1px solid var(--nsp-rds-border-divider); }
  .nsp-afh__banner-copy { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .nsp-afh__eyebrow { display: none; }
  .nsp-afh__title { margin: 0; font-size: 14px; font-weight: 700; line-height: 26px; height: 26px; color: var(--nsp-rds-text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nsp-afh__field-id-chip { display: flex; align-items: center; justify-content: space-between; gap: 6px; background: var(--nsp-rds-surface-base); border: 1px solid var(--nsp-rds-border-subtle); border-radius: var(--nsp-rds-radius-sm); padding: 2px 6px; height: 26px; min-height: 26px; min-width: 0; cursor: pointer; transition: background-color 0.15s, border-color 0.15s; }
  .nsp-afh__field-id-chip:hover { background: var(--nsp-rds-surface-hover, rgba(0,0,0,0.03)); border-color: var(--nsp-rds-border-focus); }
  .nsp-afh__badge-tag, .nsp-afh__id-tag, .nsp-afh__val-tag, .nsp-afh__txt-tag { display: inline-flex; align-items: center; justify-content: center; height: 16px; min-height: 16px; max-height: 16px; font-size: 9px; font-weight: 700; line-height: 16px; padding: 0 4px; border-radius: 3px; letter-spacing: 0.5px; flex-shrink: 0; text-transform: uppercase; box-sizing: border-box; align-self: center; }
  .nsp-afh__id-tag { color: rgb(180, 83, 9); background: rgba(245, 158, 11, 0.15); }
  .nsp-afh__val-tag { color: rgb(3, 105, 161); background: rgba(14, 165, 233, 0.15); }
  .nsp-afh__txt-tag { color: rgb(15, 118, 110); background: rgba(20, 184, 166, 0.15); }
  .nsp-afh__script-id { font-family: inherit; font-size: 12px; font-weight: 600; color: var(--nsp-rds-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1 1 auto; line-height: 1; display: flex; align-items: center; }
  .nsp-afh__actions { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); }
  .nsp-afh__current-value { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .nsp-afh__current-value .nsp-afh__field-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; background: var(--nsp-rds-surface-base); border: 1px solid var(--nsp-rds-border-subtle); border-radius: var(--nsp-rds-radius-sm); padding: 2px 6px; height: 26px; min-height: 26px; min-width: 0; margin: 0; }
  .nsp-afh__current-value .nsp-afh__field-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; flex-shrink: 0; }
  .nsp-afh__current-value .nsp-afh__field-value { font-family: inherit; font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1 1 auto; line-height: 1; display: flex; align-items: center; }
  .nsp-afh__row-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; align-self: center; }
  .nsp-afh__row-actions .nsp-rds-button, .nsp-afh__value-actions .nsp-rds-button, .nsp-afh__field-id-chip .nsp-rds-button { font: var(--nsp-rds-type-caption); min-height: 20px; min-width: 20px; padding: 1px; border: 0; }
  .nsp-afh__row-actions .nsp-rds-button[data-icon-only="true"], .nsp-afh__value-actions .nsp-rds-button[data-icon-only="true"], .nsp-afh__field-id-chip [data-testid="advanced-field-help-copy-id"] { min-height: 20px; min-width: 20px; padding: 1px; }
  .nsp-afh__value-actions { display: flex; justify-content: flex-end; align-items: center; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__help-dock .nsp-rds-button { font: var(--nsp-rds-type-caption); padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); }
  .nsp-afh__help-dock { flex: 0 0 auto; min-width: 0; padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-lg) var(--nsp-rds-space-md); border-bottom: 1px solid var(--nsp-rds-border-divider); }
  .nsp-afh__help-dock-header { display: flex; justify-content: space-between; align-items: center; gap: var(--nsp-rds-space-sm); }
  .nsp-afh__help-dock-header > strong { font: var(--nsp-rds-type-caption); }
  .nsp-afh__help-preview { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; }
  .nsp-afh__tabs { display: flex; flex: 0 0 auto; overflow-x: auto; border-bottom: 1px solid var(--nsp-rds-border-divider); padding: 0 var(--nsp-rds-space-sm); }
  .nsp-afh__tab { flex: 0 0 auto; border-radius: 0; min-height: 40px; border-bottom: 2px solid transparent; }
  .nsp-afh__tab[aria-selected="true"] { color: var(--nsp-rds-text-link); border-bottom-color: var(--nsp-rds-border-selected); }
  .nsp-afh__tab:focus-visible, .nsp-afh__tab-panel:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: -3px; }
  .nsp-afh__body { flex: 1 1 auto; min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-gutter: stable; padding: var(--nsp-rds-space-md) var(--nsp-rds-space-lg); }
  .nsp-afh__tab-panel { min-width: 0; }
  .nsp-afh__panel, .nsp-afh__inspector { min-width: 0; background: var(--nsp-rds-surface-base); }
  .nsp-afh__panel-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--nsp-rds-space-sm); padding-bottom: var(--nsp-rds-space-sm); }
  .nsp-afh__panel-title { font: var(--nsp-rds-type-body-strong); }
  .nsp-afh__native-help { white-space: pre-wrap; overflow-wrap: anywhere; }
  .nsp-afh__native-help.is-empty { color: var(--nsp-rds-text-secondary); }
  .nsp-afh__field-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--nsp-rds-space-md) var(--nsp-rds-space-lg); }
  .nsp-afh__field-row { display: grid; align-content: start; gap: var(--nsp-rds-space-xs); min-width: 0; }
  .nsp-afh__field-label { font: var(--nsp-rds-type-caption); color: var(--nsp-rds-text-secondary); }
  .nsp-afh__field-value { min-width: 0; font: var(--nsp-rds-type-body-strong); white-space: pre-wrap; overflow-wrap: anywhere; }
  .nsp-afh__relation-link { color: var(--nsp-rds-text-link); text-decoration: underline; overflow-wrap: anywhere; }
  .nsp-afh__relation-link:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-afh__native-action-shell { align-items: center; border-radius: var(--nsp-rds-radius-md); color: var(--nsp-rds-text-link); display: inline-flex; gap: var(--nsp-rds-space-xs); min-height: 36px; padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); }
  .nsp-afh__native-action-shell:hover { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-hover); }
  .nsp-afh__native-action-shell:focus-within { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-afh__native-action-shell > svg { flex: 0 0 auto; pointer-events: none; }
  .nsp-afh__native-action { appearance: none !important; background: transparent !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; color: inherit !important; cursor: pointer; font: var(--nsp-rds-type-caption) !important; line-height: normal !important; margin: 0 !important; min-height: 0 !important; padding: 0 !important; text-decoration: none !important; }
  .nsp-afh__native-action:focus { outline: 0; }
  .nsp-afh__relation-loader { font: var(--nsp-rds-type-caption); color: var(--nsp-rds-text-secondary); }
  .nsp-afh__relations { display: grid; gap: var(--nsp-rds-space-sm); margin-top: var(--nsp-rds-space-md); padding: var(--nsp-rds-space-md); background: var(--nsp-rds-surface-page); border-inline-start: 2px solid var(--nsp-rds-border-selected); }
  .nsp-afh__relations .nsp-rds-button { justify-self: start; }
  .nsp-afh__flag-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--nsp-rds-space-sm); padding: var(--nsp-rds-space-sm); }
  .nsp-afh__flag-toggle { display: flex; flex-wrap: wrap; align-items: center; gap: var(--nsp-rds-space-sm); }
  .nsp-afh__flag-label { font: var(--nsp-rds-type-caption); }
  .nsp-afh__segmented { display: inline-flex; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__toggle-option.is-active { background: var(--nsp-rds-surface-selected); border-color: var(--nsp-rds-border-selected); }
  .nsp-afh__editor, .nsp-afh__direct-edit-area { padding: var(--nsp-rds-space-sm); border-top: 1px solid var(--nsp-rds-border-divider); }
  .nsp-afh__editor label, .nsp-afh__direct-edit-area label { display: grid; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__editor-inputs { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: var(--nsp-rds-space-sm); align-items: start; }
  .nsp-afh__editor input, .nsp-afh__editor textarea, .nsp-afh__direct-edit-area input, .nsp-afh__options-search { min-width: 0; width: 100%; min-height: 36px; padding: var(--nsp-rds-space-sm); background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-field-border); border-radius: var(--nsp-rds-radius-sm); color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body); }
  .nsp-afh__editor textarea { resize: vertical; }
  .nsp-afh input:focus-visible, .nsp-afh textarea:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-afh__status { flex: 0 0 auto; min-height: 32px; margin: 0; padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-lg); border-top: 1px solid var(--nsp-rds-border-divider); color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); overflow-wrap: anywhere; }
  .nsp-afh__status.is-success { color: var(--nsp-rds-text-success); }
  .nsp-afh__status.is-error { color: var(--nsp-rds-text-danger); }
  .nsp-afh__view-mode-badge { margin-inline-start: var(--nsp-rds-space-xs); }
  .nsp-afh__options { min-width: 0; }
  .nsp-afh [hidden], .nsp-afh-index [hidden] { display: none !important; }
  .nsp-afh__options-filter { display: flex; align-items: center; gap: var(--nsp-rds-space-sm); padding: var(--nsp-rds-space-sm); }
  .nsp-afh__options-count { font: var(--nsp-rds-type-caption); white-space: nowrap; }
  .nsp-afh__options-empty { margin: 0; padding: var(--nsp-rds-space-md); color: var(--nsp-rds-text-secondary); }
  .nsp-afh__options-scroll { overflow-x: auto; overflow-y: hidden; }
  .nsp-afh__options table { border-collapse: collapse; width: 100%; font: var(--nsp-rds-type-caption); }
  .nsp-afh__options th, .nsp-afh__options td { text-align: start; padding: var(--nsp-rds-space-sm); border-bottom: 1px solid var(--nsp-rds-border-divider); }
  .nsp-afh__options th { background: var(--nsp-rds-surface-subtle); }
  .nsp-afh__options tr.is-current td { background: var(--nsp-rds-surface-selected); }
  .nsp-afh__audit { min-width: 0; }
  .nsp-afh__audit-scroll { overflow-x: auto; overflow-y: hidden; }
  .nsp-afh__audit table { border-collapse: collapse; width: 100%; font: var(--nsp-rds-type-caption); }
  .nsp-afh__audit th, .nsp-afh__audit td { text-align: start; padding: var(--nsp-rds-space-sm); border-bottom: 1px solid var(--nsp-rds-border-divider); }
  .nsp-afh__audit th { background: var(--nsp-rds-surface-subtle); }
  .nsp-afh__audit-status { padding: var(--nsp-rds-space-sm); font: var(--nsp-rds-type-caption); }
  .nsp-afh__direct-edit { display: flex; align-items: center; gap: var(--nsp-rds-space-sm); margin-top: var(--nsp-rds-space-sm); }
  .nsp-afh__direct-edit-input { flex: 1; }
  .nsp-afh__link { color: var(--nsp-rds-text-link); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; }
  .nsp-afh__link:hover { text-decoration: underline; }
  .nsp-afh__option-action { text-align: end; }
  .nsp-afh__reader-hint { margin: 0 0 var(--nsp-rds-space-md); color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-afh__value-reader h3 { font: var(--nsp-rds-type-body-strong); margin: var(--nsp-rds-space-md) 0 var(--nsp-rds-space-sm); }
  .nsp-afh__full-value, .nsp-afh__full-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .nsp-afh__code-container { display: grid; gap: var(--nsp-rds-space-sm); padding: var(--nsp-rds-space-xs) 0; }
  .nsp-afh__code-card { border: 1px solid var(--nsp-rds-border-divider); border-radius: var(--nsp-rds-radius-md); padding: var(--nsp-rds-space-sm); background: var(--nsp-rds-bg-surface-elevated, rgba(0,0,0,0.02)); display: flex; flex-direction: column; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__code-header { display: flex; justify-content: space-between; align-items: center; gap: var(--nsp-rds-space-sm); }
  .nsp-afh__code-title { font: var(--nsp-rds-type-body-strong); font-size: 13px; color: var(--nsp-rds-text-primary); }
  .nsp-afh__code-pre { margin: 0; padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); background: rgba(0,0,0,0.04); border-radius: var(--nsp-rds-radius-sm); font-family: monospace; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-all; }
  .nsp-afh__cc-tools-grid { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-xs); padding-top: var(--nsp-rds-space-xs); }
  .nsp-afh__diff-del { background-color: rgba(239, 68, 68, 0.15); color: var(--nsp-rds-text-danger, rgb(220, 38, 38)); text-decoration: line-through; padding: 1px 3px; border-radius: 2px; }
  .nsp-afh__diff-ins { background-color: rgba(34, 197, 94, 0.15); color: var(--nsp-rds-text-success, rgb(22, 163, 74)); text-decoration: none; padding: 1px 3px; border-radius: 2px; }
  .nsp-afh__audit-actions { display: flex; align-items: center; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__audit-pagination { display: flex; align-items: center; justify-content: space-between; gap: var(--nsp-rds-space-sm); padding: var(--nsp-rds-space-sm) 0 var(--nsp-rds-space-xs); border-top: 1px solid var(--nsp-rds-border-divider); margin-top: var(--nsp-rds-space-sm); }
  .nsp-afh__audit-pagination-info { font: var(--nsp-rds-type-caption); color: var(--nsp-rds-text-secondary); white-space: nowrap; }
  .nsp-afh__audit-page-select { font: var(--nsp-rds-type-caption); padding: 2px 6px; border-radius: var(--nsp-rds-radius-sm); border: 1px solid var(--nsp-rds-border-control, var(--nsp-rds-border-divider)); background: var(--nsp-rds-surface-card, transparent); color: var(--nsp-rds-text-primary); }
  .nsp-afh__audit-pagination-nav { display: flex; align-items: center; gap: var(--nsp-rds-space-xs); }
  .nsp-afh__scripts-container { display: grid; gap: var(--nsp-rds-space-sm); padding: var(--nsp-rds-space-xs) 0; }
  .nsp-afh__event-badge { display: inline-block; padding: 2px 6px; font-size: 11px; border-radius: 9999px; background: rgba(59, 130, 246, 0.1); color: var(--nsp-rds-text-info, rgb(37, 99, 235)); margin: 2px; }
  .nsp-afh__dep-section { margin-top: var(--nsp-rds-space-md); border-top: 1px solid var(--nsp-rds-border-divider); padding-top: var(--nsp-rds-space-sm); }
  .nsp-afh__dep-title { font: var(--nsp-rds-type-body-strong); margin-bottom: var(--nsp-rds-space-xs); }
  .nsp-afh-index { display: grid; gap: var(--nsp-rds-space-md); color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body); }
  .nsp-afh-index__toolbar { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); align-items: end; }
  .nsp-afh-index__toolbar .nsp-rds-field { flex: 1 1 220px; }
  .nsp-afh-index__table-scroll { overflow: auto; }
  .nsp-afh-index table { width: 100%; border-collapse: collapse; }
  .nsp-afh-index th, .nsp-afh-index td { padding: var(--nsp-rds-space-sm); border-bottom: 1px solid var(--nsp-rds-border-divider); text-align: start; overflow-wrap: anywhere; }
  .nsp-afh-index__detail { display: grid; gap: var(--nsp-rds-space-sm); }
  .nsp-afh-index__detail > [data-nsp-shadow-surface] { height: min(680px, 75vh); min-height: 280px; }
  @media (max-width: 599px) {
    .nsp-afh__field-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .nsp-afh__flag-bar, .nsp-afh__editor-inputs { grid-template-columns: 1fr; }
    .nsp-afh__banner { grid-template-columns: 1fr; gap: var(--nsp-rds-space-sm); }
    .nsp-afh__help-preview { -webkit-line-clamp: 3; }
    .nsp-afh__tab { padding-inline: var(--nsp-rds-space-sm); font: var(--nsp-rds-type-caption); }
    .nsp-afh__help-dock-header { flex-wrap: wrap; }
  }
  @media (max-height: 480px) {
    .nsp-afh__banner { padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-md); }
    .nsp-afh__eyebrow { display: none; }
    .nsp-afh__help-dock { padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-md) var(--nsp-rds-space-sm); }
    .nsp-afh__help-preview, .nsp-afh__current-value .nsp-afh__field-value { -webkit-line-clamp: 2; }
    .nsp-afh__current-value .nsp-afh__field-row { margin: 0; }
    .nsp-afh__current-value [data-testid="advanced-field-help-read-value"], .nsp-afh__value-actions [data-testid="advanced-field-help-read-value"] { width: 28px; min-width: 28px; padding: 0; }
    .nsp-afh__current-value [data-testid="advanced-field-help-read-value"] [data-nsp-button-label], .nsp-afh__value-actions [data-testid="advanced-field-help-read-value"] [data-nsp-button-label] { display: none; }
  }
`;
