export const FILE_CABINET_EDITOR_WORKSPACE_CSS = `
  .nsp-file-cabinet-editor-field[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-field[data-nsp-file-cabinet-layout="tall"],
  .nsp-file-cabinet-editor-input[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-input[data-nsp-file-cabinet-layout="tall"],
  .nsp-file-cabinet-editor-workspace[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-workspace[data-nsp-file-cabinet-layout="tall"] {
    box-sizing: border-box !important;
    display: block !important;
    min-width: 0 !important;
    width: 100% !important;
    max-width: calc(100dvw - 32px) !important;
  }

  .nsp-file-cabinet-editor-workspace {
    --nsp-fce-bg: var(--nsp-theme-bg-elevated, #ffffff);
    --nsp-fce-surface: var(--nsp-theme-surface-2, #f3f6f8);
    --nsp-fce-surface-strong: var(--nsp-theme-row-hover, #e8f0f4);
    --nsp-fce-ink: var(--nsp-theme-text, #17232d);
    --nsp-fce-muted: var(--nsp-theme-muted, #536574);
    --nsp-fce-line: var(--nsp-theme-border, #ccd6dd);
    --nsp-fce-line-strong: var(--nsp-theme-border-strong, #9baab5);
    --nsp-fce-accent: var(--nsp-theme-link, #176b87);
    --nsp-fce-accent-strong: var(--nsp-theme-link-hover, #0e4f68);
    --nsp-fce-focus: var(--nsp-theme-focus, #137c9f);
    --nsp-fce-danger: var(--nsp-theme-danger-text, #9b2735);
    --nsp-fce-radius: 6px;
    --nsp-fce-duration: 140ms;
    display: block !important;
    white-space: normal !important;
  }

  .nsp-file-cabinet-editor-wrapper[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-wrapper[data-nsp-file-cabinet-layout="tall"] {
    box-sizing: border-box !important;
    display: block !important;
    min-width: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
    height: 650px !important;
  }

  .nsp-file-cabinet-editor-wrapper[data-nsp-file-cabinet-layout="tall"] {
    height: clamp(650px, 78dvh, 900px) !important;
  }

  /*
   * Redwood wraps its Code widget in one or more auto-height containers. Keep
   * percentage heights resolvable through that native chain without changing
   * the containers' display, inline styles, or Native layout.
   */
  .nsp-file-cabinet-editor-height-bridge[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-height-bridge[data-nsp-file-cabinet-layout="tall"] {
    box-sizing: border-box !important;
    height: 100% !important;
    min-height: 0 !important;
    vertical-align: top !important;
  }

  .nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="tall"] {
    box-sizing: border-box !important;
    display: block !important;
    min-width: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
    height: 100% !important;
    margin-block: 0 !important;
  }

  .nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="page"] > .cm-editor,
  .nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="tall"] > .cm-editor {
    height: 100% !important;
    min-height: 0 !important;
  }

  /*
   * CodeMirror 6 virtualizes long files by replacing measured line gaps while
   * scrolling. In every layout, let CM6 keep sole control of scrollTop and
   * keep the editor out of Chrome's page-level anchor selection.
   */
  .nsp-file-cabinet-editor-code-widget > .cm-editor,
  .nsp-file-cabinet-editor-code-widget > .cm-editor > .cm-scroller {
    overflow-anchor: none !important;
  }

  .nsp-file-cabinet-editor-source[data-nsp-file-cabinet-layout="page"],
  .nsp-file-cabinet-editor-source[data-nsp-file-cabinet-layout="tall"] {
    box-sizing: border-box !important;
    min-width: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
    height: 100% !important;
    resize: both;
  }

  #nsp-file-cabinet-editor-panel {
    box-sizing: border-box;
    position: relative;
    width: 100%;
    margin: 0 0 8px;
    overflow: hidden;
    border: 1px solid var(--nsp-fce-line);
    border-radius: var(--nsp-fce-radius);
    background: var(--nsp-fce-bg);
    color: var(--nsp-fce-ink);
    box-shadow: 0 1px 2px rgba(23, 35, 45, 0.08);
    font: 12px/1.4 "Open Sans", Arial, Helvetica, sans-serif;
  }

  #nsp-file-cabinet-editor-panel::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--nsp-fce-accent);
  }

  .nsp-file-cabinet-editor-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 48px;
    padding: 8px 10px 8px 12px;
    background: linear-gradient(180deg, var(--nsp-fce-bg), var(--nsp-fce-surface));
  }

  .nsp-file-cabinet-editor-identity,
  .nsp-file-cabinet-editor-controls,
  .nsp-file-cabinet-editor-layout-group,
  .nsp-file-cabinet-editor-dependency-actions,
  .nsp-file-cabinet-editor-api-row {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .nsp-file-cabinet-editor-identity {
    min-width: 0;
  }

  .nsp-file-cabinet-editor-mark {
    display: inline-grid;
    flex: 0 0 auto;
    width: 30px;
    height: 30px;
    place-items: center;
    border-radius: 4px;
    background: var(--nsp-fce-accent-strong);
    color: #ffffff;
    font: 700 10px/1 ui-monospace, SFMono-Regular, Consolas, monospace;
    letter-spacing: -0.02em;
  }

  .nsp-file-cabinet-editor-heading {
    display: grid;
    min-width: 0;
    gap: 1px;
  }

  .nsp-file-cabinet-editor-title {
    color: var(--nsp-fce-ink);
    font-size: 13px;
    font-weight: 700;
  }

  .nsp-file-cabinet-editor-meta,
  .nsp-file-cabinet-editor-status,
  .nsp-file-cabinet-editor-dependency-summary,
  .nsp-file-cabinet-editor-empty {
    color: var(--nsp-fce-muted);
  }

  .nsp-file-cabinet-editor-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .nsp-file-cabinet-editor-controls {
    flex: 0 0 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .nsp-file-cabinet-editor-layout-group {
    gap: 0;
    padding: 2px;
    border: 1px solid var(--nsp-fce-line);
    border-radius: 5px;
    background: var(--nsp-fce-surface);
  }

  .nsp-file-cabinet-editor-button {
    appearance: none;
    display: inline-flex;
    min-height: 30px;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 5px 9px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--nsp-fce-ink);
    cursor: pointer;
    font: inherit;
    font-weight: 600;
    line-height: 1;
    transition: background var(--nsp-fce-duration) ease, border-color var(--nsp-fce-duration) ease, color var(--nsp-fce-duration) ease;
  }

  .nsp-file-cabinet-editor-button:hover:not(:disabled) {
    border-color: var(--nsp-fce-line);
    background: var(--nsp-fce-bg);
    color: var(--nsp-fce-accent-strong);
  }

  .nsp-file-cabinet-editor-button:focus-visible {
    outline: 2px solid var(--nsp-fce-focus);
    outline-offset: 2px;
  }

  .nsp-file-cabinet-editor-button:disabled {
    cursor: wait;
    opacity: 0.62;
  }

  .nsp-file-cabinet-editor-utility-action {
    flex: 0 0 auto;
    white-space: nowrap;
    border-color: var(--nsp-fce-line-strong);
    background: var(--nsp-fce-bg);
    color: var(--nsp-fce-ink);
  }

  .nsp-file-cabinet-editor-utility-action:hover:not(:disabled) {
    border-color: var(--nsp-fce-accent);
    background: var(--nsp-fce-surface-strong);
    color: var(--nsp-fce-accent-strong);
  }

  .nsp-file-cabinet-editor-layout-button[aria-pressed="true"] {
    border-color: var(--nsp-fce-line-strong);
    background: var(--nsp-fce-bg);
    color: var(--nsp-fce-accent-strong);
    box-shadow: 0 1px 2px rgba(23, 35, 45, 0.08);
  }

  .nsp-file-cabinet-editor-dependencies-button {
    border-color: var(--nsp-fce-line);
    background: var(--nsp-fce-bg);
  }

  .nsp-file-cabinet-editor-dependencies-button::after {
    content: attr(data-count);
    min-width: 18px;
    padding: 2px 5px;
    border-radius: 999px;
    background: var(--nsp-fce-surface-strong);
    color: var(--nsp-fce-accent-strong);
    font-size: 10px;
    text-align: center;
  }

  .nsp-file-cabinet-editor-status {
    min-height: 18px;
    padding: 0 12px 6px;
    font-size: 11px;
  }

  .nsp-file-cabinet-editor-status:empty {
    display: none;
  }

  .nsp-file-cabinet-editor-status[data-tone="success"] {
    color: var(--nsp-theme-success-text, #23653b);
  }

  .nsp-file-cabinet-editor-status[data-tone="error"] {
    color: var(--nsp-fce-danger);
  }

  #nsp-file-cabinet-editor-dependencies {
    display: grid;
    gap: 9px;
    padding: 10px 12px 12px;
    border-top: 1px solid var(--nsp-fce-line);
    background: var(--nsp-fce-bg);
  }

  .nsp-file-cabinet-editor-dependencies-header,
  .nsp-file-cabinet-editor-dependency-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .nsp-file-cabinet-editor-dependencies-title {
    margin: 0;
    color: var(--nsp-fce-ink);
    font-size: 12px;
    font-weight: 700;
  }

  .nsp-file-cabinet-editor-api-row {
    align-items: flex-start;
    justify-content: space-between;
    padding: 8px;
    border: 1px solid var(--nsp-fce-line);
    border-radius: 5px;
    background: var(--nsp-fce-surface);
  }

  .nsp-file-cabinet-editor-api-list {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 5px;
  }

  .nsp-file-cabinet-editor-api-chip,
  .nsp-file-cabinet-editor-dependency-type {
    display: inline-flex;
    align-items: center;
    padding: 2px 6px;
    border: 1px solid var(--nsp-fce-line);
    border-radius: 999px;
    background: var(--nsp-fce-bg);
    color: var(--nsp-fce-muted);
    font: 11px/1.35 ui-monospace, SFMono-Regular, Consolas, monospace;
  }

  .nsp-file-cabinet-editor-dependency-list {
    display: grid;
    gap: 6px;
  }

  .nsp-file-cabinet-editor-dependency-row {
    padding: 8px;
    border: 1px solid var(--nsp-fce-line);
    border-radius: 5px;
    background: var(--nsp-fce-bg);
  }

  .nsp-file-cabinet-editor-dependency-info {
    display: grid;
    min-width: 0;
    gap: 4px;
  }

  .nsp-file-cabinet-editor-dependency-path {
    overflow-wrap: anywhere;
    color: var(--nsp-fce-ink);
    font: 12px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace;
  }

  .nsp-file-cabinet-editor-dependency-actions {
    flex: 0 0 auto;
  }

  @media (max-width: 720px) {
    .nsp-file-cabinet-editor-field[data-nsp-file-cabinet-layout="page"],
    .nsp-file-cabinet-editor-field[data-nsp-file-cabinet-layout="tall"],
    .nsp-file-cabinet-editor-input[data-nsp-file-cabinet-layout="page"],
    .nsp-file-cabinet-editor-input[data-nsp-file-cabinet-layout="tall"],
    .nsp-file-cabinet-editor-workspace[data-nsp-file-cabinet-layout="page"],
    .nsp-file-cabinet-editor-workspace[data-nsp-file-cabinet-layout="tall"] {
      max-width: calc(100dvw - 16px) !important;
    }

    .nsp-file-cabinet-editor-toolbar,
    .nsp-file-cabinet-editor-dependency-row,
    .nsp-file-cabinet-editor-dependencies-header {
      align-items: stretch;
      flex-direction: column;
    }

    .nsp-file-cabinet-editor-controls,
    .nsp-file-cabinet-editor-dependency-actions {
      justify-content: flex-start;
    }

    .nsp-file-cabinet-editor-layout-group {
      width: fit-content;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .nsp-file-cabinet-editor-button {
      transition-duration: 0.001ms !important;
    }
  }
`;
