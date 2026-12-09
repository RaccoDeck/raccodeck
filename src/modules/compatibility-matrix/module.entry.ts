import type { FeatureEntry } from '../../core/feature-contract';
import { buildCompatibilityRows } from '../../core/compatibility';
import { featureRegistry } from '../../core/feature-registry';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';

export function renderCompatibilityMatrixPanel(container: HTMLElement): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView;
  const rows = buildCompatibilityRows(featureRegistry);
  const root = ownerDocument.createElement('div');
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${rows.length} registered modules. UI support and required capabilities are tracked independently for Classic, Redwood, and Next; needs-uat remains conservative until fixture or live evidence is recorded.`;
  const copy = ownerDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy JSON';
  copy.addEventListener('click', () => ownerWindow?.navigator.clipboard?.writeText(JSON.stringify(rows, null, 2)).catch(() => undefined));
  const { table, body } = createDataTable(['Feature', 'Surface', 'Risk', 'Capabilities', 'Classic', 'Redwood', 'Next', 'Browsers'], {
    caption: 'RaccoDeck module compatibility status',
    document: ownerDocument,
  });
  for (const rowData of rows) {
    const row = ownerDocument.createElement('tr');
    const browsers = [
      rowData.chromium ? 'Chromium' : '',
      rowData.firefox ? 'Firefox' : '',
      rowData.safari ? 'Safari' : '',
    ].filter(Boolean).join(', ');
    for (const value of [
      rowData.featureId,
      rowData.surface,
      rowData.riskLevel,
      rowData.capabilities.join(', ') || 'shell-agnostic',
      rowData.classic,
      rowData.redwood,
      rowData.next,
      browsers,
    ]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  root.append(summary, copy, table);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'compatibility-matrix', context });
  },
  renderPanel(container) {
    renderCompatibilityMatrixPanel(container);
  },
};

export default entry;
