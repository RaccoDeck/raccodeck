import type { FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface SplitViewPane {
  normalizedUrl?: string;
  valid: boolean;
}

export function normalizePaneWidth(value: unknown, fallback = 50): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(75, Math.max(25, Math.round(parsed)));
}

export function buildSplitViewColumns(leftWidth: number): string {
  const normalizedLeft = normalizePaneWidth(leftWidth);
  return `${normalizedLeft}fr ${100 - normalizedLeft}fr`;
}

export function normalizeSplitViewUrl(urlLike: string, baseUrl = location.href): SplitViewPane {
  try {
    const base = new URL(baseUrl);
    const parsed = new URL(urlLike, base.origin);
    const sameOrigin = parsed.origin === base.origin;
    return {
      normalizedUrl: sameOrigin && isNetSuiteHostname(parsed.hostname) ? parsed.href : undefined,
      valid: sameOrigin && isNetSuiteHostname(parsed.hostname),
    };
  } catch {
    return { valid: false };
  }
}

function createPane(root: Document, url: string): HTMLElement {
  const wrapper = root.createElement('section');
  wrapper.style.border = '1px solid #cbd5e1';
  wrapper.style.borderRadius = '6px';
  wrapper.style.minHeight = '420px';
  wrapper.style.overflow = 'hidden';
  const iframe = root.createElement('iframe');
  iframe.src = url;
  iframe.title = url;
  iframe.style.border = '0';
  iframe.style.height = '620px';
  iframe.style.width = '100%';
  wrapper.append(iframe);
  return wrapper;
}

export function renderSplitViewShellPanel(container: HTMLElement, baseUrl = location.href): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Loads same-origin NetSuite pages only, and only after you click Load split view.';
  const toolbar = panelDocument.createElement('div');
  toolbar.className = 'toolbar';
  const left = panelDocument.createElement('input');
  left.value = baseUrl;
  const right = panelDocument.createElement('input');
  right.placeholder = 'Paste another same-account NetSuite URL';
  const widthLabel = panelDocument.createElement('label');
  widthLabel.textContent = 'Left pane width';
  const width = panelDocument.createElement('input');
  width.type = 'range';
  width.min = '25';
  width.max = '75';
  width.step = '5';
  width.value = '50';
  width.setAttribute('aria-label', 'Left pane width');
  const load = panelDocument.createElement('button');
  load.type = 'button';
  load.textContent = 'Load split view';
  widthLabel.append(width);
  toolbar.append(left, right, widthLabel, load);
  const status = panelDocument.createElement('p');
  status.className = 'muted';
  const panes = panelDocument.createElement('div');
  panes.style.display = 'grid';
  panes.style.gap = '10px';
  panes.style.gridTemplateColumns = buildSplitViewColumns(Number(width.value));
  width.addEventListener('input', () => {
    panes.style.gridTemplateColumns = buildSplitViewColumns(Number(width.value));
  });
  load.addEventListener('click', () => {
    panes.textContent = '';
    const leftPane = normalizeSplitViewUrl(left.value, baseUrl);
    const rightPane = normalizeSplitViewUrl(right.value || left.value, baseUrl);
    if (!leftPane.valid || !rightPane.valid || !leftPane.normalizedUrl || !rightPane.normalizedUrl) {
      status.textContent = 'Both URLs must be same-origin NetSuite pages.';
      return;
    }
    status.textContent = 'Split view loaded with same-origin NetSuite pages.';
    panes.append(createPane(panelDocument, leftPane.normalizedUrl), createPane(panelDocument, rightPane.normalizedUrl));
  });
  root.append(summary, toolbar, status, panes);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'split-view-shell', context });
  },
  renderPanel(container, context) {
    renderSplitViewShellPanel(container, context.url);
  },
};

export default entry;
