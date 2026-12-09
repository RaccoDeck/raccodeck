import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';

// Inside the Workbench ShadowRoot; specificity also wins over its legacy table rules.
export const integrationReportCss = redwoodPrimitiveCss + `
  .nsp-integration-report, .nsp-integration-report * { box-sizing: border-box; }
  .nsp-integration-report { position: relative; display: grid; gap: var(--nsp-rds-space-sm); min-width: 0; padding: var(--nsp-rds-space-xs); }
  .nsp-integration-report [hidden] { display: none; }
  /* Workbench's legacy element rules outrank the primitives' :where selectors.
     Restore variants here, never by changing the host or sibling features. */
  .nsp-integration-report .nsp-rds-button { border: 1px solid transparent; border-radius: var(--nsp-rds-radius-md); background: var(--nsp-rds-button-secondary-surface); color: var(--nsp-rds-button-secondary-text); font: var(--nsp-rds-type-control); padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-md); }
  .nsp-integration-report .nsp-rds-button[data-variant="ghost"] { border: 0; background: transparent; color: var(--nsp-rds-text-primary); }
  .nsp-integration-report .nsp-rds-button[data-variant="primary"] { background: var(--nsp-rds-button-primary-surface); color: var(--nsp-rds-button-primary-text); }
  .nsp-integration-report .nsp-rds-button[data-icon-only="true"] { padding: 0; }
  .nsp-integration-report .nsp-rds-button:focus { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-integration-report .nsp-integration-controls { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); align-items: end; min-width: 0; }
  .nsp-integration-report .nsp-rds-field { flex: 1 1 240px; min-width: 0; }
  .nsp-integration-report .nsp-integration-service-field { flex: 0 1 220px; }
  .nsp-integration-report .nsp-rds-field-error:empty { display: none; }
  .nsp-integration-report .nsp-rds-field input, .nsp-integration-report .nsp-rds-field select { width: 100%; min-width: 0; max-width: 100%; background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-field-border); border-radius: var(--nsp-rds-radius-sm); color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body); padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-md); }
  .nsp-integration-report .nsp-rds-field input:focus-visible, .nsp-integration-report .nsp-rds-field select:focus-visible { border-color: var(--nsp-rds-border-selected); outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 1px; }
  .nsp-integration-report .nsp-integration-note { margin: 0; color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); overflow-wrap: anywhere; }
  .nsp-integration-report .nsp-integration-metadata { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-xs) var(--nsp-rds-space-md); align-items: center; min-width: 0; }
  .nsp-integration-report .nsp-integration-exports { display: flex; flex-wrap: wrap; margin-inline-start: auto; gap: var(--nsp-rds-space-xs); }
  .nsp-integration-report .nsp-rds-status[data-tone="neutral"] { border: 0; background: transparent; padding: 0; min-height: 0; }
  .nsp-integration-report .nsp-integration-sr-only, .nsp-integration-report .nsp-integration-table caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; padding: 0; margin: 0; border: 0; }
  .nsp-integration-report .nsp-integration-payload-host:empty, .nsp-integration-report .nsp-integration-results:empty { display: none; }
  .nsp-integration-report .nsp-integration-results { display: grid; gap: var(--nsp-rds-space-lg); min-width: 0; }
  .nsp-integration-report .nsp-integration-service { display: grid; gap: var(--nsp-rds-space-sm); min-width: 0; }
  .nsp-integration-report .nsp-integration-service h3 { margin: 0; font: var(--nsp-rds-type-subsection-title); }
  .nsp-integration-report .nsp-integration-accordion[data-variant="ghost"] { width: 100%; justify-content: start; text-align: start; font: inherit; padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); border-bottom: 1px solid var(--nsp-rds-border-divider); border-radius: 0; }
  .nsp-integration-report .nsp-integration-accordion .nsp-rds-badge[data-tone="neutral"] { border-color: transparent; background: transparent; color: var(--nsp-rds-text-secondary); }
  .nsp-integration-report .nsp-integration-page-summary { margin-inline-start: auto; color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-integration-report .nsp-integration-accordion[aria-expanded="true"] > svg { transform: rotate(90deg); }
  .nsp-integration-report .nsp-integration-service-content { display: grid; gap: var(--nsp-rds-space-sm); min-width: 0; }
  .nsp-integration-report .nsp-integration-service-content[hidden] { display: none; }
  /* Anchor decorative arrows to the full header cell, not the variable-height
     button label. Reserve their space so wrapped text never overlaps them. */
  .nsp-integration-report .nsp-integration-sort { position: static; text-align: start; justify-content: start; width: 100%; padding: var(--nsp-rds-space-xs) 0; padding-inline-end: calc(var(--nsp-rds-space-lg) + var(--nsp-rds-space-sm)); font: inherit; min-height: var(--nsp-rds-space-4xl); }
  /* Stretch the owning button's hit area without removing its label from table
     sizing. Paint interaction states on the cell, inside the scroll boundary. */
  .nsp-integration-report .nsp-integration-sort::before { content: ''; position: absolute; inset: 0; }
  .nsp-integration-report .nsp-integration-sort:hover:not(:disabled), .nsp-integration-report .nsp-integration-sort:active:not(:disabled) { box-shadow: none; }
  .nsp-integration-report .nsp-integration-sort:focus { outline: none; }
  /* aria-sort marks cells owning an enabled sort button. Avoid :has() here:
     the declared Firefox 115 minimum must retain hover and keyboard focus. */
  .nsp-integration-report .nsp-integration-table th[aria-sort]:hover { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-hover); }
  .nsp-integration-report .nsp-integration-table th[aria-sort]:active { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-active); }
  .nsp-integration-report .nsp-integration-table th[aria-sort]:focus-within { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: -2px; }
  .nsp-integration-report .nsp-integration-sort > svg { position: absolute; inset-inline-end: var(--nsp-rds-space-sm); top: 50%; transform: translateY(-50%); }
  .nsp-integration-report .nsp-integration-sort [data-nsp-button-label] { min-width: min-content; overflow-wrap: normal; word-break: normal; }
  .nsp-integration-report th[aria-sort="ascending"] .nsp-integration-sort > svg { transform: translateY(-50%) rotate(180deg); }
  .nsp-integration-report th[aria-sort="none"] .nsp-integration-sort > svg { opacity: .35; }
  .nsp-integration-report .nsp-integration-scroll { overflow: auto; min-width: 0; max-width: 100%; }
  .nsp-integration-report .nsp-integration-scroll:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 1px; }
  .nsp-integration-report .nsp-integration-table { border: 0; border-collapse: separate; border-spacing: 0; width: 100%; font: var(--nsp-rds-type-body); }
  .nsp-integration-report .nsp-integration-table td, .nsp-integration-report .nsp-integration-table th {
    border: 0; border-bottom: 1px solid var(--nsp-rds-border-divider); text-align: start; vertical-align: top;
    padding: var(--nsp-rds-space-sm); min-width: 100px; max-width: 320px; overflow-wrap: anywhere;
  }
  .nsp-integration-report .nsp-integration-table th { position: relative; padding-block: 0; background: var(--nsp-rds-surface-subtle); font: var(--nsp-rds-type-body-strong); }
  .nsp-integration-report .nsp-integration-payload { display: grid; gap: var(--nsp-rds-space-sm); min-width: 0; }
  .nsp-integration-report .nsp-integration-payload h3, .nsp-integration-report .nsp-integration-payload h4 { font: var(--nsp-rds-type-subsection-title); }
  .nsp-integration-report .nsp-integration-payload-text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 40vh; overflow: auto; padding: var(--nsp-rds-space-md); background: var(--nsp-rds-surface-subtle); font: var(--nsp-rds-type-body); }
`;
