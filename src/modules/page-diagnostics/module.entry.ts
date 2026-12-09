import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { renderPlatformDiagnostics } from './platform-panel';

export interface PageDiagnostics {
  context: NetSuiteUrlContext;
  fieldCount: number;
  fieldIds: string[];
  sublistCount: number;
  sublistIds: string[];
}

export function buildPageDiagnostics(url: string, root: ParentNode = document): PageDiagnostics {
  const adapter = resolveNetSuiteUiAdapter(root);
  const fields = adapter.collectFields();
  const sublists = adapter.collectSublists().map((sublist) => sublist.id);

  return {
    context: getNetSuiteUrlContext(url, root),
    fieldCount: fields.length,
    fieldIds: fields.map((field) => field.id),
    sublistCount: sublists.length,
    sublistIds: sublists,
  };
}

function appendRow(table: HTMLTableElement, label: string, value: string): void {
  const ownerDocument = table.ownerDocument;
  const row = ownerDocument.createElement('tr');
  const th = ownerDocument.createElement('th');
  const td = ownerDocument.createElement('td');
  th.textContent = label;
  td.textContent = value;
  row.append(th, td);
  table.appendChild(row);
}

export function renderPageDiagnosticsPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const ownerDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    context,
    ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const diagnostics = buildPageDiagnostics(target.expectedUrl, target.contentDocument);
  const root = ownerDocument.createElement('div');
  const table = ownerDocument.createElement('table');
  appendRow(table, 'Host', diagnostics.context.hostname);
  appendRow(table, 'Account', diagnostics.context.accountId ?? '(unknown)');
  appendRow(table, 'Environment', diagnostics.context.environment);
  appendRow(table, 'Page type', diagnostics.context.pageType);
  appendRow(table, 'UI mode', diagnostics.context.uiMode);
  appendRow(table, 'Fields', diagnostics.fieldCount.toString());
  appendRow(table, 'Sublists', diagnostics.sublistCount.toString());
  root.appendChild(table);

  const fieldBlock = ownerDocument.createElement('p');
  fieldBlock.className = 'muted';
  fieldBlock.textContent = diagnostics.fieldIds.length
    ? `Fields: ${diagnostics.fieldIds.slice(0, 25).join(', ')}`
    : 'No field labels detected on this page.';
  root.appendChild(fieldBlock);

  if (diagnostics.sublistIds.length) {
    const sublistBlock = ownerDocument.createElement('p');
    sublistBlock.className = 'muted';
    sublistBlock.textContent = `Sublists: ${diagnostics.sublistIds.join(', ')}`;
    root.appendChild(sublistBlock);
  }

  container.textContent = '';
  container.appendChild(root);
  renderPlatformDiagnostics(container, context);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'page-diagnostics', context });
  },
  renderPanel(container, context) {
    renderPageDiagnosticsPanel(container, context);
  },
};

export default entry;
