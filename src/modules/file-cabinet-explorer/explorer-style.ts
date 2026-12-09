export const EXPLORER_CSS = `
.nsp-fc-explorer {
  --nsp-fc-bg: #ffffff;
  --nsp-fc-surface: #fbfaf8;
  --nsp-fc-surface-2: #f6f5f3;
  --nsp-fc-border: #d7d7d4;
  --nsp-fc-text: #111827;
  --nsp-fc-muted: #4d5663;
  --nsp-fc-primary: #2f6678;
  --nsp-fc-primary-hover: #174253;
  --nsp-fc-primary-light: #e5f1f4;
  --nsp-fc-hover: #f6f5f3;
  --nsp-fc-active: #edece8;
  --nsp-fc-danger: #ef4444;
  --nsp-fc-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.08), 0 2px 6px -1px rgba(0, 0, 0, 0.04);
  
  display: flex;
  flex-direction: column;
  width: 100%;
  height: calc(100vh - 160px);
  min-height: 580px;
  background-color: var(--nsp-fc-bg);
  color: var(--nsp-fc-text);
  border: 1px solid var(--nsp-fc-border);
  border-radius: 8px;
  box-shadow: var(--nsp-fc-shadow);
  font-family: "Open Sans", Arial, Helvetica, sans-serif;
  font-size: 13px;
  overflow: hidden;
  position: relative;
  box-sizing: border-box;
  margin: 6px 0 20px 0;
}

@media (prefers-color-scheme: dark) {
  body[data-page-theme="dark"] .nsp-fc-explorer,
  body.dark-mode .nsp-fc-explorer {
    --nsp-fc-bg: #0f172a;
    --nsp-fc-surface: #1e293b;
    --nsp-fc-surface-2: #334155;
    --nsp-fc-border: #334155;
    --nsp-fc-text: #f8fafc;
    --nsp-fc-muted: #94a3b8;
    --nsp-fc-primary: #38bdf8;
    --nsp-fc-primary-hover: #0ea5e9;
    --nsp-fc-primary-light: #0369a1;
    --nsp-fc-hover: #1e293b;
    --nsp-fc-active: #334155;
  }
}

.nsp-fc-explorer * {
  box-sizing: border-box;
}

/* Toolbar Header */
.nsp-fc-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: var(--nsp-fc-surface);
  border-bottom: 1px solid var(--nsp-fc-border);
  gap: 12px;
  flex-shrink: 0;
}

.nsp-fc-breadcrumbs {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
  scrollbar-width: none;
}
.nsp-fc-breadcrumbs::-webkit-scrollbar { display: none; }

.nsp-fc-crumb-btn {
  background: none;
  border: none;
  padding: 4px 8px;
  border-radius: 4px;
  color: var(--nsp-fc-text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.nsp-fc-crumb-btn:hover {
  background-color: var(--nsp-fc-hover);
  color: var(--nsp-fc-primary);
}
.nsp-fc-crumb-btn.is-active {
  color: var(--nsp-fc-primary);
  font-weight: 600;
}
.nsp-fc-crumb-sep {
  color: var(--nsp-fc-muted);
  font-size: 11px;
}

/* Actions in Toolbar */
.nsp-fc-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nsp-fc-search-input {
  background-color: var(--nsp-fc-bg);
  border: 1px solid var(--nsp-fc-border);
  border-radius: 5px;
  padding: 5px 10px;
  font-size: 12px;
  color: var(--nsp-fc-text);
  width: 200px;
  outline: none;
  transition: width 0.2s, border-color 0.2s;
}
.nsp-fc-search-input:focus {
  border-color: var(--nsp-fc-primary);
  width: 240px;
}

.nsp-fc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  font-family: "Open Sans", Arial, Helvetica, sans-serif;
  font-size: 12px;
  font-weight: 500;
  border-radius: 5px;
  border: 1px solid var(--nsp-fc-border);
  background-color: var(--nsp-fc-bg);
  color: var(--nsp-fc-text);
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
  box-sizing: border-box;
  user-select: none;
  white-space: nowrap;
}
.nsp-fc-btn:hover {
  background-color: var(--nsp-fc-hover);
}
.nsp-fc-btn:active {
  transform: translateY(1px);
}
.nsp-fc-btn.is-primary {
  background-color: var(--nsp-fc-primary);
  border-color: var(--nsp-fc-primary-hover);
  color: #ffffff;
}
.nsp-fc-btn.is-primary:hover {
  background-color: var(--nsp-fc-primary-hover);
}
.nsp-fc-btn-icon {
  width: 28px;
  height: 28px;
  padding: 0;
}

/* 3 Panes Shell */
.nsp-fc-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

/* Left Pane: Tree */
.nsp-fc-tree {
  width: 230px;
  min-width: 180px;
  max-width: 340px;
  background-color: var(--nsp-fc-surface);
  border-right: 1px solid var(--nsp-fc-border);
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px 4px;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}
.nsp-fc-tree-item {
  display: flex;
  align-items: center;
  padding: 5px 8px;
  border-radius: 4px;
  cursor: pointer;
  user-select: none;
  font-size: 12px;
  color: var(--nsp-fc-text);
  gap: 6px;
  transition: background-color 0.1s;
}
.nsp-fc-tree-item:hover {
  background-color: var(--nsp-fc-hover);
}
.nsp-fc-tree-item.is-active {
  background-color: var(--nsp-fc-primary-light);
  color: var(--nsp-fc-primary-hover);
  font-weight: 600;
}
.nsp-fc-tree-root-item {
  font-weight: 600;
  border-bottom: 1px solid var(--nsp-fc-border);
  padding: 6px 8px;
  margin-bottom: 6px;
}
.nsp-fc-tree-expander {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--nsp-fc-muted);
  font-size: 10px;
  transition: transform 0.15s ease;
}
.nsp-fc-tree-expander.is-expanded {
  transform: rotate(90deg);
}

/* Center Pane: File Area */
.nsp-fc-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  background-color: var(--nsp-fc-bg);
  position: relative;
}

.nsp-fc-content-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
}

/* List View */
.nsp-fc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  text-align: left;
}
.nsp-fc-table th {
  position: sticky;
  top: 0;
  background-color: var(--nsp-fc-bg);
  padding: 6px 10px;
  border-bottom: 2px solid var(--nsp-fc-border);
  color: var(--nsp-fc-muted);
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}
.nsp-fc-table th:hover {
  color: var(--nsp-fc-text);
}
.nsp-fc-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--nsp-fc-border);
}
.nsp-fc-table tr.nsp-fc-row {
  cursor: pointer;
  transition: background-color 0.1s;
}
.nsp-fc-table tr.nsp-fc-row:hover {
  background-color: var(--nsp-fc-hover);
}
.nsp-fc-table tr.nsp-fc-row.is-selected {
  background-color: var(--nsp-fc-primary-light);
}

/* Grid View */
.nsp-fc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 12px;
  padding: 4px;
}
.nsp-fc-grid-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  text-align: center;
  user-select: none;
  transition: background-color 0.12s, border-color 0.12s, transform 0.12s;
}
.nsp-fc-grid-card:hover {
  background-color: var(--nsp-fc-hover);
  border-color: var(--nsp-fc-border);
}
.nsp-fc-grid-card.is-selected {
  background-color: var(--nsp-fc-primary-light);
  border-color: var(--nsp-fc-primary);
}
.nsp-fc-grid-icon {
  font-size: 32px;
  margin-bottom: 6px;
}
.nsp-fc-grid-name {
  font-size: 12px;
  font-weight: 500;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.nsp-fc-grid-size {
  font-size: 10px;
  color: var(--nsp-fc-muted);
  margin-top: 2px;
}

/* Right Pane: Inspector */
.nsp-fc-inspector {
  width: 300px;
  min-width: 260px;
  max-width: 360px;
  background-color: var(--nsp-fc-surface);
  border-left: 1px solid var(--nsp-fc-border);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 16px;
  gap: 14px;
  flex-shrink: 0;
}
.nsp-fc-inspector.is-closed {
  display: none;
}
.nsp-fc-preview-box {
  width: 100%;
  max-height: 200px;
  min-height: 100px;
  border-radius: 6px;
  border: 1px solid var(--nsp-fc-border);
  background-color: var(--nsp-fc-bg);
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  font-family: monospace;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
}
.nsp-fc-preview-img {
  max-width: 100%;
  max-height: 180px;
  object-fit: contain;
}

/* Status bar */
.nsp-fc-statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 12px;
  font-size: 11px;
  color: var(--nsp-fc-muted);
  background-color: var(--nsp-fc-surface);
  border-top: 1px solid var(--nsp-fc-border);
  flex-shrink: 0;
}

/* Drag & Drop Overlay */
.nsp-fc-drop-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgba(2, 132, 199, 0.15);
  backdrop-filter: blur(3px);
  border: 3px dashed var(--nsp-fc-primary);
  border-radius: 8px;
  display: none;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  z-index: 50;
  pointer-events: none;
  color: var(--nsp-fc-primary-hover);
  font-weight: 600;
  font-size: 16px;
  gap: 8px;
}
.nsp-fc-drop-overlay.is-active {
  display: flex;
}

/* Context Menu */
.nsp-fc-context-menu {
  position: fixed;
  z-index: 90;
  background-color: #ffffff;
  color: #0f172a;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
  padding: 4px 0;
  min-width: 190px;
  font-family: "Open Sans", Arial, Helvetica, sans-serif;
  font-size: 12px;
  box-sizing: border-box;
}
.nsp-fc-menu-item {
  padding: 7px 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  color: #0f172a;
  user-select: none;
  font-size: 12px;
  line-height: 1.4;
  box-sizing: border-box;
  transition: background-color 0.1s ease, color 0.1s ease;
}
.nsp-fc-menu-item:hover {
  background-color: #f1f5f9;
  color: #0284c7;
}
.nsp-fc-menu-sep {
  height: 1px;
  background-color: #e2e8f0;
  margin: 4px 0;
}

@media (prefers-color-scheme: dark) {
  body[data-page-theme="dark"] .nsp-fc-context-menu,
  body.dark-mode .nsp-fc-context-menu {
    background-color: #1e293b;
    color: #f8fafc;
    border-color: #334155;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.4);
  }
  body[data-page-theme="dark"] .nsp-fc-menu-item,
  body.dark-mode .nsp-fc-menu-item {
    color: #f8fafc;
  }
  body[data-page-theme="dark"] .nsp-fc-menu-item:hover,
  body.dark-mode .nsp-fc-menu-item:hover {
    background-color: #334155;
    color: #38bdf8;
  }
  body[data-page-theme="dark"] .nsp-fc-menu-sep,
  body.dark-mode .nsp-fc-menu-sep {
    background-color: #334155;
  }
}

/* Floating Upload Progress Box */
.nsp-fc-upload-progress {
  position: absolute;
  bottom: 36px;
  right: 16px;
  background-color: var(--nsp-fc-bg);
  border: 1px solid var(--nsp-fc-border);
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(0,0,0,0.15);
  padding: 10px 14px;
  width: 280px;
  z-index: 60;
  font-size: 12px;
}
.nsp-fc-progress-bar {
  height: 6px;
  background-color: var(--nsp-fc-border);
  border-radius: 3px;
  overflow: hidden;
  margin-top: 6px;
}
.nsp-fc-progress-fill {
  height: 100%;
  background-color: var(--nsp-fc-primary);
  transition: width 0.2s ease;
}

/* Native/Modern View Toggle Switch in Page Header */
.nsp-fc-view-toggle-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  margin-left: 14px;
  background-color: #ffffff;
  color: #174253;
  border: 1px solid #a9afb6;
  border-radius: 5px;
  font-family: "Open Sans", Arial, Helvetica, sans-serif;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  vertical-align: middle;
  transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  box-sizing: border-box;
  text-decoration: none;
  user-select: none;
  white-space: nowrap;
}
.nsp-fc-view-toggle-btn:hover {
  background-color: #f6f5f3;
  border-color: #4d5663;
  color: #111827;
}
.nsp-fc-view-toggle-btn:active {
  background-color: #edece8;
  transform: translateY(1px);
}
.nsp-fc-view-toggle-btn:focus-visible {
  outline: 2px solid #087994;
  outline-offset: 1px;
}
.nsp-fc-view-toggle-btn svg {
  flex-shrink: 0;
  color: #2f6678;
}
.nsp-fc-view-toggle-btn.is-native-mode {
  background-color: #2f6678;
  color: #ffffff;
  border-color: #174253;
  box-shadow: 0 1px 2px rgba(47, 102, 120, 0.25);
}
.nsp-fc-view-toggle-btn.is-native-mode svg {
  color: #ffffff;
}
.nsp-fc-view-toggle-btn.is-native-mode:hover {
  background-color: #174253;
  border-color: #0e2a35;
}
.nsp-fc-view-toggle-btn.is-native-mode:active {
  background-color: #0e2a35;
  transform: translateY(1px);
}
.nsp-fc-view-toggle-btn.is-disabled {
  opacity: 0.65;
  cursor: not-allowed;
  filter: grayscale(40%);
}
.nsp-fc-view-toggle-btn.is-disabled:hover {
  transform: none;
}
.nsp-fc-view-toggle-btn.is-native-mode.is-disabled {
  background-color: #64748b;
  border-color: #475569;
  box-shadow: none;
}
.nsp-fc-view-toggle-btn.is-native-mode.is-disabled:hover {
  background-color: #64748b;
  border-color: #475569;
  transform: none;
}

@media (prefers-color-scheme: dark) {
  body[data-page-theme="dark"] .nsp-fc-view-toggle-btn:not(.is-native-mode),
  body.dark-mode .nsp-fc-view-toggle-btn:not(.is-native-mode) {
    background-color: #1e293b;
    color: #f8fafc;
    border-color: #334155;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
  }
  body[data-page-theme="dark"] .nsp-fc-view-toggle-btn:not(.is-native-mode):hover,
  body.dark-mode .nsp-fc-view-toggle-btn:not(.is-native-mode):hover {
    background-color: #334155;
    border-color: #475569;
  }
  body[data-page-theme="dark"] .nsp-fc-view-toggle-btn:not(.is-native-mode) svg,
  body.dark-mode .nsp-fc-view-toggle-btn:not(.is-native-mode) svg {
    color: #94a3b8;
  }
}
`;
