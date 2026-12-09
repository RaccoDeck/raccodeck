import type { FeatureContext, FeaturePanelHelpers } from '../../platform/contracts';
import type { LifecycleScope } from '../../core/lifecycle-scope';
import { escapeFormulaSafeCsv } from '../../core/utils/text';
import { downloadTextFile } from '../../core/export/download';
import { createDataTable } from '../../core/ui-kit/data-table';
import { installTableHeaderTracking } from '../../core/ui-kit/table-header-tracking';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { createRedwoodBadge, createRedwoodButton, createRedwoodField, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { normalizeIntegrationDocumentUrl, normalizeIntegrationPayloadUrl } from '../../core/netsuite/integration-payload';
import { formatNumber, getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';
import { integrationIdFromUrl, loadIntegrationChoices, loadIntegrationReport, type IntegrationLogReport, type IntegrationLogRow } from './report-reader';
import { renderIntegrationPayload } from './payload-panel';
import { integrationReportCss } from './report-styles';
import { readIntegrationRecordName } from './integration-name';
import { sortIntegrationLogRows, type IntegrationLogSort } from './report-sort';

let panelSequence = 0;
/** Native headers/values are data, not RaccoDeck translations. Keep service namespaces in mixed exports. */
export function integrationReportCsv(rows: readonly IntegrationLogRow[]): string {
  const columns = new Map<string, string>();
  for (const row of rows) for (const field of row.fields ?? []) columns.set(row.type + ':' + field.key, row.type + ': ' + field.label);
  const legacy = rows.some((row) => !row.fields?.length);
  const headers = ['Type', ...(legacy ? ['Time', 'Duration', 'Status', 'User', 'HTTP status', 'URL', 'Method', 'Name', 'Resource'] : []), ...columns.values()];
  return [headers, ...rows.map((row) => {
    const fields = new Map((row.fields ?? []).map((field) => [row.type + ':' + field.key, field.value]));
    return [row.type, ...(legacy ? [row.time, row.duration ?? '', row.status, row.user, row.httpStatus, row.url, row.method, row.name, row.resource] : []),
      ...Array.from(columns.keys(), (key) => fields.get(key) ?? '')];
  })].map((row) => row.map(escapeFormulaSafeCsv).join(',')).join('\n');
}

export function renderIntegrationLogReportingPanel(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): void {
  if (context.scope?.signal.aborted) return;
  const doc = container.ownerDocument;
  const root = doc.createElement('section');
  root.dataset.nspIntegrationLogReporting = '1'; root.className = 'nsp-rds-scope nsp-integration-report';
  const style = doc.createElement('style'); style.textContent = integrationReportCss;
  const translations: (() => void)[] = [];
  let rowTranslations: (() => void)[] = [];
  let headerTracking: ReturnType<typeof installTableHeaderTracking> | undefined;
  const field = (control: HTMLInputElement | HTMLSelectElement, key: string, fallback: string, testId: string) => {
    control.dataset.testid = testId;
    const result = createRedwoodField(doc, { label: '', control });
    translations.push(() => { result.element.querySelector('.nsp-rds-field-label')!.textContent = t(key, fallback); });
    return result.element;
  };
  const button = (key: string, fallback: string, testId: string, icon: 'download' | 'refresh' | 'search', primary = false) => {
    const result = createRedwoodButton(doc, { label: '', icon, variant: primary ? 'primary' : 'ghost' });
    result.dataset.testid = testId; translations.push(() => setRedwoodButtonLabel(result, t(key, fallback))); return result;
  };
  const id = doc.createElement('select');
  const idField = field(id, 'integrationReportIntegration', 'Integration', 'integration-report-id');
  const emptyOption = doc.createElement('option'); emptyOption.value = ''; id.append(emptyOption);
  translations.push(() => { emptyOption.textContent = t('integrationReportChoose', 'Choose an integration'); });
  const addChoice = (value: string, name: string) => { const option = doc.createElement('option'); option.value = value; option.textContent = name + ' (#' + value + ')'; id.append(option); return option; };
  const names = new Map<string, string>();
  let pageId = integrationIdFromUrl(context.url);
  try { pageId = integrationIdFromUrl(context.uiAdapter?.contentDocument.location?.href || context.url); } catch { /* Protected embedded locations cannot supply an ID. */ }
  if (pageId) {
    const currentOption = addChoice(pageId, '');
    const name = readIntegrationRecordName(context.uiAdapter?.contentDocument ?? doc);
    if (name) { names.set(pageId, name); currentOption.dataset.named = 'true'; currentOption.textContent = name + ' (#' + pageId + ')'; }
    translations.push(() => {
      if (currentOption.dataset.named !== 'true') currentOption.textContent = t('integrationReportCurrent', 'Current integration') + ' (#' + pageId + ')';
    });
    id.value = pageId;
  }
  const choices = button('integrationReportListRefresh', 'Refresh integrations', 'integration-report-integrations-load', 'refresh');
  const load = button('integrationReportRefresh', 'Refresh logs', 'integration-report-load', 'refresh', true);
  let selectedIntegrationId = id.value;
  const service = doc.createElement('select');
  const serviceField = field(service, 'integrationReportService', 'Service', 'integration-report-service');
  for (const label of ['all', 'SOAP', 'REST Web Services', 'RESTlets', 'MCP']) {
    const option = doc.createElement('option'); option.value = label; option.textContent = label; service.append(option);
    if (label === 'all') translations.push(() => { option.textContent = t('integrationReportAllServices', 'All services'); });
  }
  const filter = doc.createElement('input'); filter.type = 'search';
  const filterField = field(filter, 'integrationReportSearchLoaded', 'Search loaded rows', 'integration-report-filter');
  translations.push(() => { filter.placeholder = t('integrationReportSearchHint', 'Status, user, method, tool name…'); });
  const filterHelp = doc.createElement('p'); filterHelp.className = 'nsp-integration-note';
  // Unique within this panel; aria-describedby can resolve within the Workbench ShadowRoot.
  filterHelp.id = 'nsp-integration-filter-help-' + ++panelSequence; filter.setAttribute('aria-describedby', filterHelp.id);
  translations.push(() => { filterHelp.textContent = t('integrationReportFilterHelp', 'Filters only the logs already loaded below. It does not change NetSuite’s date range or fetch older logs.'); });
  const reset = button('integrationReportReset', 'Clear filters', 'integration-report-reset', 'refresh');
  const exportCsv = button('integrationReportCsv', 'Download CSV', 'integration-report-csv', 'download');
  const exportJson = button('integrationReportJson', 'Download JSON', 'integration-report-json', 'download');
  // Format names stay compact; full localized actions remain accessible and discoverable.
  translations.push(() => {
    for (const [control, key, label, format] of [[exportCsv, 'integrationReportCsv', 'Download CSV', 'CSV'],
      [exportJson, 'integrationReportJson', 'Download JSON', 'JSON']] as const) {
      setRedwoodButtonLabel(control, format); control.title = t(key, label); control.setAttribute('aria-label', control.title);
    }
  });
  const emptyServices = createRedwoodButton(doc, { label: '', variant: 'ghost', icon: 'chevron-down' });
  emptyServices.dataset.testid = 'integration-report-empty-services';
  const status = createRedwoodStatus(doc); status.element.dataset.testid = 'integration-report-status';
  const listStatus = createRedwoodStatus(doc); listStatus.element.dataset.testid = 'integration-report-list-status';
  const summary = doc.createElement('p'); summary.className = 'nsp-integration-note';
  const result = doc.createElement('div'); result.className = 'nsp-integration-results';
  const payload = doc.createElement('div');
  let session: InspectionPanelSession;
  let scope: LifecycleScope;
  let report: IntegrationLogReport | undefined;
  let showEmpty = false;
  const expanded = new Map<string, boolean>();
  const sorts = new Map<string, IntegrationLogSort>();
  let pending: AbortController | undefined;
  let pendingChoices: AbortController | undefined;
  let payloadScope: LifecycleScope | undefined;
  let sequence = 0; let choiceSequence = 0;
  let state: 'idle' | 'loading' | 'invalid' | 'complete' | 'partial' | 'unsupported' | 'error' | 'stale' = 'idle';
  let listState: 'idle' | 'loading' | 'complete' | 'partial' | 'unsupported' | 'error' = 'idle';
  let progress = '';
  const messages = {
    idle: ['integrationReportSelectPrompt', 'Choose an integration to view its logs.'],
    loading: ['integrationReportLoading', 'Loading integration logs…'],
    invalid: ['integrationReportChoose', 'Choose an integration'],
    complete: ['integrationReportComplete', 'Log report ready.'],
    partial: ['integrationReportPartial', 'Partial report: some log pages failed, were unrecognized or reached the configured limit.'],
    unsupported: ['integrationReportUnsupported', 'The log tables are not recognized. No complete report is available.'],
    error: ['integrationReportError', 'Logs unavailable: check access, network and supported response formats.'],
    stale: ['integrationReportStale', 'The NetSuite page changed. Reopen this tool before loading or exporting logs.'],
  };
  const listMessages = {
    idle: ['integrationReportListIdle', 'Available integrations load automatically when this tool opens.'],
    loading: ['integrationReportListLoading', 'Loading available integrations…'],
    complete: ['integrationReportListReady', 'Integration list loaded from the current role’s accessible list.'],
    partial: ['integrationReportListPartial', 'Partial integration list: additional pages or records were not loaded. Open a missing integration record directly.'],
    unsupported: ['integrationReportListUnsupported', 'The integration list could not be recognized completely. Open an integration record and launch this tool there.'],
    error: ['integrationReportListError', 'The integration list could not be loaded. Check access and connection, or open the integration record directly.'],
  };
  const clearPayload = () => { void payloadScope?.dispose(); payloadScope = undefined; payload.replaceChildren(); };
  const filtered = () => (report?.rows ?? []).filter((row) => (service.value === 'all' || row.type === service.value)
    && [row.type, row.time, row.status, row.user, row.httpStatus, row.url, row.method, row.name, row.resource,
      ...(row.fields ?? []).map((item) => item.value)].join(' ').toLocaleLowerCase().includes(filter.value.trim().toLocaleLowerCase()));
  const ordered = () => {
    const rows = filtered();
    return (report?.services ?? []).flatMap((group) => {
      const groupRows = rows.filter((row) => row.type === group.label);
      const sort = sorts.get(group.machine); const column = group.columns.find((item) => item.key === sort?.key);
      return sort && column ? sortIntegrationLogRows(groupRows, column, sort.direction) : groupRows;
    }).concat(rows.filter((row) => !report?.services?.some((group) => group.label === row.type)));
  };
  const confirmedEmpty = (group: NonNullable<IntegrationLogReport['services']>[number]) => group.status === 'complete' && !group.rowCount && !group.issues.length;
  const updateControls = () => {
    const stale = state === 'stale';
    load.disabled = stale || !id.value || state === 'loading';
    choices.disabled = stale || listState === 'loading';
    id.disabled = stale;
    service.disabled = filter.disabled = !report || state === 'loading' || stale;
    reset.disabled = service.disabled || (!filter.value && service.value === 'all');
    exportCsv.disabled = exportJson.disabled = stale || state === 'loading' || !filtered().length;
    status.setBusy(state === 'loading'); load.setAttribute('aria-busy', String(state === 'loading'));
    listStatus.setBusy(listState === 'loading'); choices.setAttribute('aria-busy', String(listState === 'loading'));
    root.setAttribute('aria-busy', String(state === 'loading' || listState === 'loading'));
    helpers?.setBusy(state === 'loading' || listState === 'loading');
  };
  const localizeStatus = () => {
    const text = t(...messages[state] as [string, string]) + (state === 'loading' && progress ? ' ' + progress : '');
    status.setText(text);
    // Retain live announcements without repeating a successful result above the table.
    status.element.classList.toggle('nsp-integration-sr-only', state === 'complete');
    status.setTone(['partial', 'unsupported', 'error', 'invalid', 'stale'].includes(state) ? 'warning' : 'neutral');
    helpers?.setStatus({ text, tone: ['partial', 'unsupported', 'invalid', 'stale'].includes(state) ? 'warning' : state === 'error' ? 'error' : 'neutral' });
    listStatus.setText(t(...listMessages[listState] as [string, string]));
    listStatus.element.classList.toggle('nsp-integration-sr-only', listState === 'complete' || listState === 'idle');
    listStatus.setTone(['partial', 'unsupported', 'error'].includes(listState) ? 'warning' : 'neutral');
    summary.textContent = report ? (names.get(report.integrationId) ?? report.integrationName) + ' (#' + report.integrationId + ') — '
      + t('integrationReportCount', '{shown} / {total} log rows.').replace('{shown}', formatNumber(filtered().length)).replace('{total}', formatNumber(report.rows.length)) : '';
    summary.hidden = !report;
    const emptyCount = report?.services?.filter(confirmedEmpty).length ?? 0;
    emptyServices.hidden = !emptyCount || service.value !== 'all';
    emptyServices.setAttribute('aria-expanded', String(showEmpty));
    setRedwoodButtonLabel(emptyServices, (showEmpty ? t('integrationReportHideEmpty', 'Hide empty services ({count})')
      : t('integrationReportShowEmpty', 'Show empty services ({count})')).replace('{count}', formatNumber(emptyCount)));
    updateControls();
    // A list/status message above the tables can change position without
    // resizing the tables themselves (for example a late list response).
    headerTracking?.refresh();
  };
  const reasonText = (reason: string) => reason === 'request-failed' ? t('integrationReportReasonRequest', 'Request failed: access, connection or response validation.')
    : reason === 'limit' ? t('integrationReportReasonLimit', 'Configured read limit reached; more logs may exist.')
    : t('integrationReportReasonStructure', 'Native log structure not recognized; this does not mean there are no logs.');
  const draw = () => {
    const top = container.scrollTop;
    const left = container.scrollLeft;
    const horizontal = new Map(Array.from(result.querySelectorAll<HTMLElement>('[data-scroll-machine]'),
      (scroll) => [scroll.dataset.scrollMachine!, scroll.scrollLeft]));
    headerTracking?.setTables([]);
    const tables: HTMLTableElement[] = [];
    result.replaceChildren(); rowTranslations = [];
    const visibleRows = ordered();
    for (const group of report?.services ?? []) {
      if (service.value !== 'all' && service.value !== group.label) continue;
      if (service.value === 'all' && !showEmpty && confirmedEmpty(group)) continue;
      const section = doc.createElement('section'); section.className = 'nsp-integration-service'; section.dataset.service = group.label;
      const heading = doc.createElement('h3');
      const toggle = createRedwoodButton(doc, { label: group.label, icon: 'chevron-right', variant: 'ghost', className: 'nsp-integration-accordion' });
      toggle.dataset.testid = 'integration-report-service-toggle';
      const badge = createRedwoodBadge(doc, '', group.status === 'complete' ? 'neutral' : 'warning'); toggle.append(badge);
      const pageSummary = doc.createElement('span'); pageSummary.className = 'nsp-integration-page-summary'; toggle.append(pageSummary);
      const content = doc.createElement('div'); content.className = 'nsp-integration-service-content';
      content.id = filterHelp.id + '-' + group.machine; toggle.setAttribute('aria-controls', content.id);
      const setExpanded = (open: boolean) => { expanded.set(group.machine, open); content.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); };
      setExpanded(expanded.get(group.machine) ?? true);
      toggle.onclick = () => { if (session.isCurrent()) { setExpanded(content.hidden); headerTracking?.refresh(); } };
      heading.append(toggle); section.append(heading, content);
      const issues = createRedwoodStatus(doc, '', group.status === 'complete' ? 'neutral' : 'warning');
      const rows = visibleRows.filter((row) => row.type === group.label);
      rowTranslations.push(() => {
        badge.textContent = formatNumber(rows.length) + (group.status !== 'complete' ? ' — ' + t('integrationReportIncomplete', 'Incomplete') : '');
        const pages = group.pagesDeclared !== undefined && group.pagesLoaded !== undefined
          ? t('integrationReportPages', '{loaded} / {total} pages loaded.').replace('{loaded}', formatNumber(group.pagesLoaded)).replace('{total}', formatNumber(group.pagesDeclared)) + ' ' : '';
        pageSummary.textContent = pages;
        pageSummary.hidden = !pages;
        // Empty/filtered-out results and every incomplete state remain visible.
        issues.element.classList.toggle('nsp-integration-sr-only', group.status === 'complete' && !group.issues.length && rows.length > 0);
        issues.setText(pages + (group.issues.length ? group.issues.map((issue) => {
          const reason = issue.reason === 'unsupported-structure' && group.rowCount > 0
            ? t('integrationReportReasonPageStructure', 'This page could not be recognized; previously loaded rows are preserved.') : reasonText(issue.reason);
          return issue.page !== undefined ? t('integrationReportPageIssue', 'Page {page}: {reason}').replace('{page}', formatNumber(issue.page)).replace('{reason}', reason)
            : issue.stage === 'bootstrap' ? t('integrationReportBootstrapIssue', 'Initial response: {reason}').replace('{reason}', reason) : reason;
        }).join(' ')
        : !group.rowCount ? t('integrationReportServiceEmpty', 'No logs in the recognized table for NetSuite’s current range.')
        : !rows.length ? t('integrationReportNoMatches', 'No loaded rows match these filters.')
        : t('integrationReportServiceCount', '{count} loaded rows shown.').replace('{count}', formatNumber(rows.length))));
      });
      content.append(issues.element);
      if (group.columns.length && rows.length) {
        const columns = group.columns;
        const detailLink = (row: IntegrationLogRow) => group.machine !== 'mcpwslog' && row.detailUrl && (normalizeIntegrationDocumentUrl(row.detailUrl, context.url)
          || normalizeIntegrationPayloadUrl(row.detailUrl, context.url));
        const hasDetails = rows.some((row) => Boolean(detailLink(row)));
        const { table, body } = createDataTable([...columns.map((column) => column.label), ...(hasDetails ? [t('integrationReportDetails', 'Details')] : [])],
          { document: doc, caption: group.label + ' — ' + t('integrationReportCaption', 'Integration execution logs'), className: 'nsp-integration-table' });
        rowTranslations.push(() => {
          table.querySelector('caption')!.textContent = group.label + ' — ' + t('integrationReportCaption', 'Integration execution logs');
          if (hasDetails) table.querySelector('th:last-child')!.textContent = t('integrationReportDetails', 'Details');
        });
        columns.forEach((column, index) => {
          const th = table.querySelectorAll('th')[index];
          const sort = sorts.get(group.machine); const active = sort?.key === column.key;
          th.setAttribute('aria-sort', active ? sort.direction : 'none');
          const sortButton = createRedwoodButton(doc, { label: column.label, icon: 'chevron-down', variant: 'ghost', className: 'nsp-integration-sort' });
          sortButton.dataset.sortKey = column.key; sortButton.dataset.sortMachine = group.machine;
          rowTranslations.push(() => sortButton.setAttribute('aria-label', (active && sort.direction === 'ascending'
            ? t('integrationReportSortDescending', 'Sort {column} descending') : t('integrationReportSortAscending', 'Sort {column} ascending')).replace('{column}', column.label)));
          sortButton.onclick = () => {
            if (!session.isCurrent()) return;
            sorts.set(group.machine, { key: column.key, direction: active && sort.direction === 'ascending' ? 'descending' : 'ascending' });
            draw();
            Array.from(result.querySelectorAll<HTMLButtonElement>('[data-sort-key]')).find((item) => item.dataset.sortKey === column.key && item.dataset.sortMachine === group.machine)?.focus({ preventScroll: true });
          };
          th.replaceChildren(sortButton);
        });
        for (const row of rows) {
          const tr = doc.createElement('tr'); tr.dataset.logId = row.id;
          const values = new Map((row.fields ?? []).map((item) => [item.key, item.value]));
          for (const column of columns) { const cell = doc.createElement('td'); cell.textContent = values.get(column.key) ?? ''; tr.append(cell); }
          if (!hasDetails) { body.append(tr); continue; }
          const cell = doc.createElement('td');
          const supported = detailLink(row);
          if (!supported) { tr.append(cell); body.append(tr); continue; }
          const details = createRedwoodButton(doc, { label: '', icon: 'eye', iconOnly: true, disabled: !supported });
          details.dataset.testid = 'integration-report-details';
          rowTranslations.push(() => {
            const label = supported ? t('integrationReportViewDetails', 'View log details') : t('integrationReportDetailsUnavailable', 'No supported payload link for this log');
            setRedwoodButtonLabel(details, label); details.title = label;
          });
          details.onclick = () => {
            if (!supported || !session.isCurrent() || !filtered().includes(row)) return;
            clearPayload(); payloadScope = renderIntegrationPayload(payload, row, context.url, session.isCurrent, session.signal);
          };
          cell.append(details); tr.append(cell); body.append(tr);
        }
        const scroll = doc.createElement('div'); scroll.className = 'nsp-integration-scroll'; scroll.tabIndex = 0;
        scroll.dataset.scrollMachine = group.machine;
        scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', group.label);
        scroll.append(table); content.append(scroll);
        tables.push(table);
      }
      result.append(section);
    }
    rowTranslations.forEach((apply) => apply()); localizeStatus();
    // Redrawing must not reset a user's place or let refocusing a sort control
    // pull the stage back to the table's original header position.
    for (const scroll of result.querySelectorAll<HTMLElement>('[data-scroll-machine]')) {
      scroll.scrollLeft = horizontal.get(scroll.dataset.scrollMachine!) ?? 0;
    }
    container.scrollTop = top; container.scrollLeft = left;
    headerTracking?.setTables(tables);
  };
  const clearReport = () => {
    pending?.abort(); pending = undefined; sequence++; clearPayload(); report = undefined; state = 'idle'; progress = '';
    expanded.clear(); sorts.clear(); showEmpty = false;
  };
  const doLoad = async () => {
    if (!session.isCurrent()) return;
    // Clear stale data before starting a replacement read, without briefly
    // reporting the panel as idle between two selected integrations.
    clearReport();
    const integrationId = id.value;
    if (!/^\d{1,20}$/.test(integrationId)) { state = integrationId ? 'invalid' : 'idle'; draw(); return; }
    pending = new AbortController(); const request = ++sequence;
    state = 'loading'; draw();
    try {
      const next = await loadIntegrationReport(integrationId, context.url, pending.signal, (machine, page, total) => {
        if (request !== sequence || !session.isCurrent()) return;
        progress = machine + ' ' + formatNumber(page) + '/' + formatNumber(total); localizeStatus();
      });
      if (request !== sequence || !session.isCurrent() || id.value !== integrationId) return;
      report = next; state = next.status;
      if (next.integrationName && next.integrationName !== integrationId) {
        names.set(integrationId, next.integrationName);
        const option = Array.from(id.options).find((item) => item.value === integrationId);
        if (option) { option.dataset.named = 'true'; option.textContent = next.integrationName + ' (#' + integrationId + ')'; }
      }
    } catch { if (request === sequence && session.isCurrent()) state = 'error'; }
    finally { if (request === sequence && session.isCurrent()) { pending = undefined; draw(); } }
  };
  const doChoices = async () => {
    if (!session.isCurrent() || listState === 'loading') return;
    pendingChoices?.abort(); pendingChoices = new AbortController(); const request = ++choiceSequence;
    listState = 'loading'; localizeStatus();
    try {
      const next = await loadIntegrationChoices(context.url, pendingChoices.signal);
      if (request !== choiceSequence || !session.isCurrent()) return;
      listState = next.status;
      const selected = id.value;
      if (next.status === 'complete') {
        const visibleIds = new Set(next.items.map((item) => item.id));
        for (const option of Array.from(id.options)) {
          if (option.value && option.value !== selected && !visibleIds.has(option.value)) option.remove();
        }
      }
      // Reuse selected nodes and never replace a selection while logs are pending.
      for (const item of next.items) {
        const existing = Array.from(id.options).find((option) => option.value === item.id);
        const option = existing ?? addChoice(item.id, item.name);
        if (item.name !== item.id) names.set(item.id, item.name);
        option.textContent = (names.get(item.id) ?? item.name) + ' (#' + item.id + ')'; option.dataset.named = 'true';
      }
      id.value = selected;
    } catch { if (request === choiceSequence && session.isCurrent()) listState = 'error'; }
    finally { if (request === choiceSequence && session.isCurrent()) { pendingChoices = undefined; localizeStatus(); } }
  };
  const localize = () => {
    root.lang = getLocaleSnapshot().language; translations.forEach((apply) => apply());
    rowTranslations.forEach((apply) => apply()); localizeStatus();
    headerTracking?.refresh();
  };
  const controls = doc.createElement('div'); controls.className = 'nsp-integration-controls'; controls.append(idField, choices, load);
  const filters = doc.createElement('div'); filters.className = 'nsp-integration-controls nsp-integration-filters'; filters.append(serviceField, filterField, reset);
  serviceField.classList.add('nsp-integration-service-field');
  const exports = doc.createElement('div'); exports.className = 'nsp-integration-exports'; exports.append(exportCsv, exportJson);
  const metadata = doc.createElement('div'); metadata.className = 'nsp-integration-metadata'; metadata.append(summary, emptyServices, exports);
  // Empty placeholders must not create grid tracks or extra vertical gaps.
  payload.className = 'nsp-integration-payload-host';
  root.append(style, controls, listStatus.element, filters, filterHelp, status.element, metadata, result, payload);
  container.replaceChildren(root);
  session = createInspectionPanelSession(root, context, 'integration-log-reporting', () => {
    pending?.abort(); pendingChoices?.abort(); sequence++; choiceSequence++; clearPayload();
    report = undefined; state = 'stale'; listState = 'idle'; helpers?.setBusy(false); draw();
  });
  scope = session.scope;
  headerTracking = installTableHeaderTracking(container, scope);
  scope.listen(session.signal, 'abort', () => { pending?.abort(); pendingChoices?.abort(); clearPayload(); });
  scope.listen(load, 'click', () => { if (state !== 'loading') void doLoad(); });
  scope.listen(choices, 'click', () => { void doChoices(); });
  scope.listen(emptyServices, 'click', () => { if (session.isCurrent()) { showEmpty = !showEmpty; draw(); } });
  scope.listen(id, 'change', () => {
    if (!session.isCurrent() || id.value === selectedIntegrationId) return;
    selectedIntegrationId = id.value; service.value = 'all'; filter.value = '';
    void doLoad();
  });
  const changeFilters = () => { if (!session.isCurrent()) return; clearPayload(); draw(); };
  scope.listen(filter, 'input', changeFilters); scope.listen(service, 'change', changeFilters);
  scope.listen(reset, 'click', () => { if (!session.isCurrent()) return; filter.value = ''; service.value = 'all'; changeFilters(); });
  scope.listen(exportCsv, 'click', () => {
    // A MIME charset alone does not guide Excel's local-file detection. Keep the
    // UTF-8 BOM at this download boundary, out of the model and JSON export.
    if (report && id.value === report.integrationId && state !== 'loading' && session.isCurrent() && filtered().length)
      downloadTextFile('integration-' + report.integrationId + '-logs.csv', '\uFEFF' + integrationReportCsv(ordered()), 'text/csv;charset=utf-8', doc);
  });
  scope.listen(exportJson, 'click', () => {
    if (report && id.value === report.integrationId && state !== 'loading' && session.isCurrent() && filtered().length)
      downloadTextFile('integration-' + report.integrationId + '-logs.json', JSON.stringify({ ...report,
        integrationName: names.get(report.integrationId) ?? report.integrationName,
        filters: { service: service.value, search: filter.value }, sorts: Object.fromEntries(sorts), rows: ordered() }, null, 2), 'application/json;charset=utf-8', doc);
  });
  scope.add(subscribeToLocale(localize));
  scope.add(() => { pending?.abort(); pendingChoices?.abort(); sequence++; choiceSequence++; clearPayload(); helpers?.setBusy(false); });
  localize(); draw();
  if (session.isCurrent()) {
    void doChoices();
    if (id.value) void doLoad();
  }
}
