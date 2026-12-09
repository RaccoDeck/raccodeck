import { element, button, select, type StudioViewContext } from './studio-ui';
import { extractFsmDependencies, type FsmDependencyScanResult, type FsmDependencyCategory } from './studio-dependencies';
import { validateFsmDependencies, type FsmDependencyValidationReport, type FsmValidatedDependency, type FsmDependencyStatus } from './studio-account-validator';
import { createSvgIcon, createRedwoodBadge, createRedwoodButton, createRedwoodStatus } from './studio-primitives';

export interface ValidationViewState {
  filter: 'all' | 'issues' | 'inactive' | 'missing';
  scanning: boolean;
  validating: boolean;
  scanResult: FsmDependencyScanResult | null;
  report: FsmDependencyValidationReport | null;
}

let cachedScan: { source: string; result: FsmDependencyScanResult } | null = null;

export function renderValidationView(
  container: HTMLElement,
  ctx: StudioViewContext,
  onNavigateToPath?: (path: (string | number)[]) => void,
) {
  const { dom } = ctx;
  container.replaceChildren();
  const root = element(dom, 'div', undefined, 'nsp-fsm-validation-view');

  const header = element(dom, 'div', undefined, 'nsp-fsm-validation-header');
  const title = element(dom, 'h2', ctx.tr('validationTitle'));
  const subtitle = element(dom, 'p', ctx.tr('validationSubtitle'), 'nsp-fsm-muted');
  header.append(title, subtitle);
  root.append(header);

  // Scan current document
  if (!cachedScan || cachedScan.source !== ctx.editor.source) {
    cachedScan = {
      source: ctx.editor.source,
      result: extractFsmDependencies(ctx.editor.value),
    };
  }

  const scan = cachedScan.result;
  let activeFilter: 'all' | 'issues' | 'inactive' | 'missing' = 'all';
  let report: FsmDependencyValidationReport | null = null;
  let validating = false;

  const summaryBar = element(dom, 'div', undefined, 'nsp-fsm-validation-summary');
  const tableContainer = element(dom, 'div', undefined, 'nsp-fsm-validation-table-container');

  async function runValidation() {
    validating = true;
    renderSummary();
    try {
      report = await validateFsmDependencies(scan.dependencies, {
        runQuery: ctx.runQuery as any,
      });
    } catch {
      // Keep existing report or null
    } finally {
      validating = false;
      renderSummary();
      renderTable();
    }
  }

  function renderSummary() {
    summaryBar.replaceChildren();

    const stats = element(dom, 'div', undefined, 'nsp-fsm-validation-stats');
    const totalBadge = createRedwoodBadge(dom, `${scan.dependencies.length} ${ctx.tr('objectsDetected')}`, 'neutral');
    stats.append(totalBadge);

    if (report) {
      const activeBadge = createRedwoodBadge(dom, `${report.summary.activeCount} ${ctx.tr('countActive')}`, 'success');
      stats.append(activeBadge);

      if (report.summary.inactiveCount > 0) {
        const inactiveBadge = createRedwoodBadge(dom, `⚠️ ${report.summary.inactiveCount} ${ctx.tr('countInactive')}`, 'warning');
        stats.append(inactiveBadge);
      }
      if (report.summary.missingCount > 0) {
        const missingBadge = createRedwoodBadge(dom, `❌ ${report.summary.missingCount} ${ctx.tr('countMissing')}`, 'danger');
        stats.append(missingBadge);
      }
      if (report.summary.undeployedCount > 0) {
        const undepBadge = createRedwoodBadge(dom, `⚠️ ${report.summary.undeployedCount} ${ctx.tr('countUndeployed')}`, 'warning');
        stats.append(undepBadge);
      }
    }

    const hasRunner = typeof ctx.runQuery === 'function';
    const checkBtn = createRedwoodButton(dom, {
      label: validating
        ? ctx.tr('validatingBtn')
        : hasRunner
          ? ctx.tr('validateAccountBtn')
          : ctx.tr('offlineValidationBtn'),
      icon: 'refresh',
      variant: 'primary',
      disabled: validating || !hasRunner,
    });
    checkBtn.dataset.testid = 'fsm-validate-account-btn';
    checkBtn.addEventListener('click', () => { void runValidation(); });

    summaryBar.append(stats, checkBtn);
  }

  function renderTable() {
    tableContainer.replaceChildren();

    // Filter controls
    const filterRow = element(dom, 'div', undefined, 'nsp-fsm-inline');
    filterRow.style.margin = '12px 0';
    const filterSelect = select(dom, [
      ['all', ctx.tr('filterAll')],
      ['issues', ctx.tr('filterIssues')],
      ['inactive', ctx.tr('filterInactive')],
      ['missing', ctx.tr('filterMissing')],
    ], activeFilter);
    filterSelect.onchange = () => {
      activeFilter = filterSelect.value as typeof activeFilter;
      renderTable();
    };
    filterRow.append(element(dom, 'label', ctx.tr('filterLabel')), filterSelect);
    tableContainer.append(filterRow);

    const items: Array<FsmValidatedDependency | {
      identifier: string;
      category: FsmDependencyCategory;
      status: FsmDependencyStatus;
      name?: string;
      details?: string;
      occurrences: typeof scan.dependencies[0]['occurrences'];
    }> = report ? report.items : scan.dependencies.map(d => ({
      ...d,
      status: 'unverifiable' as FsmDependencyStatus,
      details: ctx.locale === 'fr' ? 'Non vérifié (cliquez sur Vérifier avec le compte)' : 'Not checked (click Verify with NetSuite account)',
    }));

    const filtered = items.filter(item => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'issues') return item.status === 'inactive' || item.status === 'missing' || item.status === 'undeployed';
      if (activeFilter === 'inactive') return item.status === 'inactive';
      if (activeFilter === 'missing') return item.status === 'missing';
      return true;
    });

    if (filtered.length === 0) {
      const emptyStatus = createRedwoodStatus(dom, ctx.locale === 'fr' ? 'Aucun objet ne correspond à ce filtre.' : 'No objects match this filter.', 'neutral');
      tableContainer.append(emptyStatus.element);
      return;
    }

    const table = element(dom, 'table', undefined, 'nsp-fsm-validation-table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '13px';

    const thead = element(dom, 'thead');
    const headerRow = element(dom, 'tr');
    for (const text of [ctx.tr('colStatus'), ctx.tr('colCategory'), ctx.tr('colIdentifier'), ctx.tr('colDetails'), ctx.tr('colOccurrences'), 'Action']) {
      const th = element(dom, 'th', text);
      th.style.textAlign = 'left';
      th.style.padding = '8px 10px';
      th.style.borderBottom = '2px solid var(--nsp-rds-border-divider, #ccc)';
      headerRow.append(th);
    }
    thead.append(headerRow);
    table.append(thead);

    const tbody = element(dom, 'tbody');
    for (const item of filtered) {
      const row = element(dom, 'tr');
      row.style.borderBottom = '1px solid var(--nsp-rds-border-divider, #eee)';

      // Status
      const statusCell = element(dom, 'td');
      statusCell.style.padding = '8px 10px';
      const tone = item.status === 'active' ? 'success' : item.status === 'inactive' || item.status === 'undeployed' ? 'warning' : item.status === 'missing' ? 'danger' : 'neutral';
      const statusLabel = item.status === 'active'
        ? ctx.tr('statusActive')
        : item.status === 'inactive'
          ? ctx.tr('statusInactive')
          : item.status === 'missing'
            ? ctx.tr('statusMissing')
            : item.status === 'undeployed'
              ? ctx.tr('statusUndeployed')
              : ctx.tr('statusUnverifiable');
      const badge = createRedwoodBadge(dom, statusLabel, tone);
      statusCell.append(badge);

      // Category
      const catCell = element(dom, 'td', item.category);
      catCell.style.padding = '8px 10px';

      // Identifier
      const idCell = element(dom, 'td');
      idCell.style.padding = '8px 10px';
      const code = element(dom, 'code', item.identifier);
      code.style.fontWeight = 'bold';
      idCell.append(code);

      // Name / Details
      const detailsCell = element(dom, 'td', item.details || item.name || '—');
      detailsCell.style.padding = '8px 10px';

      // Occurrences count
      const refSuffix = ctx.locale === 'fr' ? 'réf.' : 'ref.';
      const occCell = element(dom, 'td', `${item.occurrences.length} ${refSuffix}`);
      occCell.style.padding = '8px 10px';

      // Action
      const actionCell = element(dom, 'td');
      actionCell.style.padding = '8px 10px';
      if (item.occurrences.length > 0 && onNavigateToPath) {
        const navBtn = button(dom, ctx.tr('inspect'), () => {
          onNavigateToPath(item.occurrences[0].path);
        });
        navBtn.style.padding = '2px 8px';
        actionCell.append(navBtn);
      }

      row.append(statusCell, catCell, idCell, detailsCell, occCell, actionCell);
      tbody.append(row);
    }

    table.append(tbody);
    tableContainer.append(table);
  }

  renderSummary();
  renderTable();

  root.append(summaryBar, tableContainer);
  container.append(root);
}
