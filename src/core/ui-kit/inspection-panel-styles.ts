import { redwoodPrimitiveCss } from './redwood-primitives';

/** Shared layout for bounded, read-only inspection/report panels in Workbench. */
export const inspectionPanelCss = `${redwoodPrimitiveCss}
  .nsp-inspection-panel { display: grid; min-width: 0; gap: var(--nsp-rds-space-md); color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body); }
  .nsp-inspection-panel, .nsp-inspection-panel * { box-sizing: border-box; }
  .nsp-inspection-panel [hidden] { display: none !important; }
  .nsp-inspection-panel__toolbar { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); align-items: center; }
  .nsp-inspection-panel__list { display: grid; gap: var(--nsp-rds-space-sm); max-height: 280px; overflow: auto; }
  .nsp-inspection-panel__candidate { justify-content: flex-start; text-align: start; overflow-wrap: anywhere; }
  .nsp-inspection-panel__candidate[aria-pressed="true"] { background: var(--nsp-rds-surface-selected); border-color: var(--nsp-rds-border-selected); }
  .nsp-inspection-panel__detail { display: grid; min-width: 0; gap: var(--nsp-rds-space-sm); }
  .nsp-inspection-panel__detail h3 { margin: 0; font: var(--nsp-rds-type-subsection-title); overflow-wrap: anywhere; }
  .nsp-inspection-panel__muted, .nsp-inspection-panel__meta { margin: 0; color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); overflow-wrap: anywhere; }
  .nsp-inspection-panel__metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: var(--nsp-rds-space-sm); margin: 0; }
  .nsp-inspection-panel__metrics dt { color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-inspection-panel__metrics dd { margin: var(--nsp-rds-space-xs) 0 0; font: var(--nsp-rds-type-subsection-title); }
  .nsp-inspection-panel__preview { min-width: 0; max-width: 100%; width: 100%; max-height: 480px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; padding: var(--nsp-rds-space-md); background: var(--nsp-rds-surface-subtle); color: var(--nsp-rds-text-primary); border: 1px solid var(--nsp-rds-border-divider); border-radius: var(--nsp-rds-radius-md); }
  .nsp-inspection-panel__preview:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
`;
