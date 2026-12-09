import { redwoodTokenCss } from './redwood-tokens';

export const redwoodPrimitiveCss = `${redwoodTokenCss}
  :where(.nsp-rds-scope) { color: var(--nsp-rds-text-primary); font-family: var(--nsp-rds-font-primary); }
  :where(.nsp-rds-button) {
    align-items: center;
    background: var(--nsp-rds-button-secondary-surface);
    border: 1px solid transparent;
    border-radius: var(--nsp-rds-radius-md);
    color: var(--nsp-rds-button-secondary-text);
    cursor: pointer;
    display: inline-flex;
    font: var(--nsp-rds-type-control);
    gap: var(--nsp-rds-space-sm);
    justify-content: center;
    min-height: 36px;
    padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-md);
  }
  :where(.nsp-rds-button[data-variant="primary"]) { background: var(--nsp-rds-button-primary-surface); color: var(--nsp-rds-button-primary-text); }
  :where(.nsp-rds-button[data-variant="ghost"]) { background: transparent; color: var(--nsp-rds-text-primary); }
  :where(.nsp-rds-button[data-variant="danger"]) { background: var(--nsp-rds-button-danger-surface); color: var(--nsp-rds-button-danger-text); }
  :where(.nsp-rds-button:hover:not(:disabled)) { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-hover); }
  :where(.nsp-rds-button:active:not(:disabled)) { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-active); }
  :where(.nsp-rds-button:focus-visible) { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  :where(.nsp-rds-button:disabled) { cursor: not-allowed; opacity: .6; }
  :where(.nsp-rds-button[data-icon-only="true"]) { height: 36px; padding: 0; width: 36px; }
  :where(.nsp-rds-button-spinner) { animation: nsp-rds-spin .75s linear infinite; }

  :where(.nsp-rds-field) { display: grid; gap: var(--nsp-rds-space-xs); }
  :where(.nsp-rds-field-label) { color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-body-strong); }
  :where(.nsp-rds-field input, .nsp-rds-field select, .nsp-rds-field textarea) {
    background: var(--nsp-rds-field-surface);
    border: 1px solid var(--nsp-rds-field-border);
    border-radius: var(--nsp-rds-radius-sm);
    color: var(--nsp-rds-text-primary);
    font: var(--nsp-rds-type-body);
    min-height: 36px;
    padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-md);
  }
  :where(.nsp-rds-field input:focus-visible, .nsp-rds-field select:focus-visible, .nsp-rds-field textarea:focus-visible) {
    border-color: var(--nsp-rds-border-selected);
    outline: 2px solid var(--nsp-rds-border-focus);
    outline-offset: 1px;
  }
  :where(.nsp-rds-field-help, .nsp-rds-field-error) { font: var(--nsp-rds-type-caption); }
  :where(.nsp-rds-field-help) { color: var(--nsp-rds-text-secondary); }
  :where(.nsp-rds-field-error) { color: var(--nsp-rds-text-danger); }
  :where(.nsp-rds-field[data-invalid="true"] input, .nsp-rds-field[data-invalid="true"] select, .nsp-rds-field[data-invalid="true"] textarea) { border-color: var(--nsp-rds-border-danger); }

  :where(.nsp-rds-badge) {
    align-items: center;
    background: var(--nsp-rds-surface-subtle);
    border: 1px solid var(--nsp-rds-border-divider);
    border-radius: var(--nsp-rds-radius-md);
    color: var(--nsp-rds-text-primary);
    display: inline-flex;
    font: var(--nsp-rds-type-badge);
    min-height: 20px;
    padding: 2px var(--nsp-rds-space-sm);
  }
  :where(.nsp-rds-badge[data-tone="info"], .nsp-rds-status[data-tone="info"]) { background: var(--nsp-rds-surface-info); color: var(--nsp-rds-text-info); }
  :where(.nsp-rds-badge[data-tone="success"], .nsp-rds-status[data-tone="success"]) { background: var(--nsp-rds-surface-success); color: var(--nsp-rds-text-success); }
  :where(.nsp-rds-badge[data-tone="warning"], .nsp-rds-status[data-tone="warning"]) { background: var(--nsp-rds-surface-warning); color: var(--nsp-rds-text-warning); }
  :where(.nsp-rds-badge[data-tone="danger"], .nsp-rds-status[data-tone="danger"]) { background: var(--nsp-rds-surface-danger); color: var(--nsp-rds-text-danger); }
  :where(.nsp-rds-status) {
    border: 1px solid var(--nsp-rds-border-divider);
    border-radius: var(--nsp-rds-radius-md);
    color: var(--nsp-rds-text-secondary);
    font: var(--nsp-rds-type-caption);
    margin: 0;
    min-height: 28px;
    padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm);
  }
  @keyframes nsp-rds-spin { to { transform: rotate(360deg); } }
`;
