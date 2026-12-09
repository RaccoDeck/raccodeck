import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { runReadOnlySuiteQl } from '../../core/page-bridge/page-bridge';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { formatNumber, getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { escapeFormulaSafeCsv } from '../../core/utils/text';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createRedwoodBadge, createRedwoodButton, createRedwoodField, createRedwoodStatus, redwoodPrimitiveCss, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import type { IconName } from '../../core/icons/icon-registry';

export type CustomizationKind =
  | 'script'
  | 'workflow'
  | 'customrecord'
  | 'customfield'
  | 'savedsearch'
  | 'advancedpdftemplate'
  | 'file'
  | 'scriptdeployment'
  | 'customlist';

export interface CustomizationItem {
  id: string;
  kind: CustomizationKind;
  kindDetail: string;
  name: string;
  scriptId: string;
  status?: string;
  url: string;
}

export interface CustomizationCategoryMeta {
  kind: CustomizationKind;
  labelKey: string;
  fallbackLabel: string;
  icon: IconName;
}

export const CUSTOMIZATION_CATEGORIES: readonly CustomizationCategoryMeta[] = [
  { kind: 'script', labelKey: 'customizationQuickFinderScripts', fallbackLabel: 'Scripts', icon: 'code' },
  { kind: 'workflow', labelKey: 'customizationQuickFinderWorkflows', fallbackLabel: 'Workflows', icon: 'activity' },
  { kind: 'customrecord', labelKey: 'customizationQuickFinderRecords', fallbackLabel: 'Custom Records', icon: 'database' },
  { kind: 'customfield', labelKey: 'customizationQuickFinderFields', fallbackLabel: 'Custom Fields', icon: 'tag' },
  { kind: 'savedsearch', labelKey: 'customizationQuickFinderSearches', fallbackLabel: 'Saved Searches', icon: 'table' },
  { kind: 'advancedpdftemplate', labelKey: 'customizationQuickFinderTemplates', fallbackLabel: 'PDF Templates', icon: 'file-code' },
  { kind: 'file', labelKey: 'customizationQuickFinderFiles', fallbackLabel: 'Files', icon: 'folder' },
  { kind: 'scriptdeployment', labelKey: 'customizationQuickFinderDeployments', fallbackLabel: 'Deployments', icon: 'rocket' },
  { kind: 'customlist', labelKey: 'customizationQuickFinderLists', fallbackLabel: 'Custom Lists', icon: 'list' },
] as const;

export function getCustomFieldUrl(fieldType: unknown, scriptId: unknown, id: unknown): string {
  const t = String(fieldType ?? '').toUpperCase();
  const s = String(scriptId ?? '').toLowerCase();
  let page = 'othercustfield.nl';
  if (t === 'BODY' || s.startsWith('custbody')) page = 'bodycustfield.nl';
  else if (t === 'COLUMN' || s.startsWith('custcol')) page = 'columncustfield.nl';
  else if (t === 'ENTITY' || s.startsWith('custentity')) page = 'entitycustfield.nl';
  else if (t === 'ITEMNUMBER' || s.startsWith('custitemnumber')) page = 'itemnumbercustfield.nl';
  else if (t === 'ITEM' || s.startsWith('custitem')) page = 'itemcustfield.nl';
  else if (t === 'EVENT' || s.startsWith('custevent')) page = 'crmcustfield.nl';
  else if (t === 'RECORD' || s.startsWith('custrecord')) page = 'othercustfield.nl';
  return `/app/common/custom/${page}?id=${encodeURIComponent(String(id ?? ''))}`;
}

export function escapeSqlString(value: string): string {
  return value.replace(/'/g, "''").trim();
}

export function buildCustomizationQuery(kind: CustomizationKind, term?: string): string {
  const clean = term ? escapeSqlString(term) : '';
  const hasFilter = clean.length > 0;

  switch (kind) {
    case 'script': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT id, name, scriptid, scripttype FROM script ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'workflow': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT internalid, name, scriptid, releasestatus FROM workflow ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'customrecord': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT internalid, name, scriptid FROM customrecordtype ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'customfield': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT internalid, name, scriptid, fieldtype FROM customfield ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'savedsearch': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT id, name, scriptid, searchtype FROM savedsearch ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'advancedpdftemplate': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT id, name, scriptid, printtype FROM advancedpdftemplate ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'file': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT id, name, filetype FROM file ${where} ORDER BY id DESC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'scriptdeployment': {
      const where = hasFilter
        ? `WHERE LOWER(title) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT id, title, scriptid, status FROM scriptdeployment ${where} ORDER BY title ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
    case 'customlist': {
      const where = hasFilter
        ? `WHERE LOWER(name) LIKE '%${clean.toLowerCase()}%' OR LOWER(scriptid) LIKE '%${clean.toLowerCase()}%'`
        : '';
      return `SELECT internalid, name, scriptid FROM customlist ${where} ORDER BY name ASC FETCH FIRST 50 ROWS ONLY`.trim();
    }
  }
}

export function mapRowToCustomizationItem(kind: CustomizationKind, row: Record<string, unknown>): CustomizationItem {
  switch (kind) {
    case 'script': {
      const id = String(row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: [String(row.scripttype ?? ''), scriptId].filter(Boolean).join(' · '),
        name: String(row.name ?? ''),
        scriptId,
        url: `/app/common/scripting/script.nl?id=${encodeURIComponent(id)}`,
      };
    }
    case 'workflow': {
      const id = String(row.internalid ?? row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: [String(row.releasestatus ?? ''), scriptId].filter(Boolean).join(' · '),
        name: String(row.name ?? ''),
        scriptId,
        status: String(row.releasestatus ?? ''),
        url: `/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=${encodeURIComponent(id)}&whence=`,
      };
    }
    case 'customrecord': {
      const id = String(row.internalid ?? row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: scriptId || 'customrecord',
        name: String(row.name ?? ''),
        scriptId,
        url: `/app/common/custom/custrecord.nl?id=${encodeURIComponent(id)}`,
      };
    }
    case 'customfield': {
      const id = String(row.internalid ?? row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      const fieldType = String(row.fieldtype ?? '');
      return {
        id,
        kind,
        kindDetail: [fieldType, scriptId].filter(Boolean).join(' · '),
        name: String(row.name ?? ''),
        scriptId,
        url: getCustomFieldUrl(fieldType, scriptId, id),
      };
    }
    case 'savedsearch': {
      const id = String(row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: [String(row.searchtype ?? ''), scriptId].filter(Boolean).join(' · '),
        name: String(row.name ?? ''),
        scriptId,
        url: `/app/common/search/search.nl?e=T&id=${encodeURIComponent(id)}`,
      };
    }
    case 'advancedpdftemplate': {
      const id = String(row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: [String(row.printtype ?? ''), scriptId].filter(Boolean).join(' · '),
        name: String(row.name ?? ''),
        scriptId,
        url: `/app/common/custom/advancedprint/pdftemplate.nl?id=${encodeURIComponent(id)}`,
      };
    }
    case 'file': {
      const id = String(row.id ?? '');
      return {
        id,
        kind,
        kindDetail: String(row.filetype ?? 'file'),
        name: String(row.name ?? ''),
        scriptId: '',
        url: `/app/common/media/mediaitem.nl?id=${encodeURIComponent(id)}`,
      };
    }
    case 'scriptdeployment': {
      const id = String(row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: [String(row.status ?? ''), scriptId].filter(Boolean).join(' · '),
        name: String(row.title ?? row.name ?? ''),
        scriptId,
        status: String(row.status ?? ''),
        url: `/app/common/scripting/scriptrecord.nl?id=${encodeURIComponent(id)}`,
      };
    }
    case 'customlist': {
      const id = String(row.internalid ?? row.id ?? '');
      const scriptId = String(row.scriptid ?? '');
      return {
        id,
        kind,
        kindDetail: scriptId || 'customlist',
        name: String(row.name ?? ''),
        scriptId,
        url: `/app/common/custom/custlist.nl?id=${encodeURIComponent(id)}`,
      };
    }
  }
}

export interface CustomizationSearchResult {
  status: 'complete' | 'partial' | 'error' | 'unsupported' | 'cancelled';
  items: CustomizationItem[];
  completedKinds: CustomizationKind[];
  issues: { kind: CustomizationKind; reason: 'query-error' | 'unsupported-result' | 'row-limit' }[];
}

/** Cancel the local wait and the remaining categories; the typed bridge owns its in-flight timeout. */
async function awaitCustomizationQuery<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return pending;
  if (signal.aborted) throw new DOMException('Search cancelled.', 'AbortError');
  let listener: (() => void) | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_, reject) => {
      listener = () => reject(new DOMException('Search cancelled.', 'AbortError'));
      signal.addEventListener('abort', listener, { once: true });
    })]);
  } finally {
    if (listener) signal.removeEventListener('abort', listener);
  }
}

export async function executeCustomizationSearch(
  kind: CustomizationKind | 'all',
  term: string,
  runner = runReadOnlySuiteQl,
  signal?: AbortSignal,
): Promise<CustomizationSearchResult> {
  const result: CustomizationSearchResult = { status: 'complete', items: [], completedKinds: [], issues: [] };
  const kinds = kind === 'all' ? CUSTOMIZATION_CATEGORIES.map((category) => category.kind) : [kind];
  for (const currentKind of kinds) {
    if (signal?.aborted) return { ...result, status: 'cancelled' };
    try {
      const response = await awaitCustomizationQuery(runner(buildCustomizationQuery(currentKind, term), 50), signal);
      if (signal?.aborted) return { ...result, status: 'cancelled' };
      if (!response.ok) {
        result.issues.push({ kind: currentKind, reason: 'query-error' });
        continue;
      }
      if (!Array.isArray(response.data?.rows)) {
        result.issues.push({ kind: currentKind, reason: 'unsupported-result' });
        continue;
      }
      let unsupported = false;
      for (const row of response.data.rows.slice(0, 50)) {
        if (!row || typeof row !== 'object' || !/^\d+$/.test(String(row.internalid ?? row.id ?? ''))) {
          unsupported = true;
          continue;
        }
        result.items.push(mapRowToCustomizationItem(currentKind, row));
      }
      if (unsupported) result.issues.push({ kind: currentKind, reason: 'unsupported-result' });
      else result.completedKinds.push(currentKind);
      if (response.data.rows.length >= 50) result.issues.push({ kind: currentKind, reason: 'row-limit' });
    } catch {
      if (signal?.aborted) return { ...result, status: 'cancelled' };
      result.issues.push({ kind: currentKind, reason: 'query-error' });
    }
  }
  if (result.issues.length) {
    result.status = result.completedKinds.length || result.items.length ? 'partial'
      : result.issues.every((issue) => issue.reason === 'unsupported-result') ? 'unsupported' : 'error';
  }
  return result;
}

export function exportCustomizationsToCsv(items: readonly CustomizationItem[]): string {
  const headers = ['Category', 'Name', 'Script ID', 'Internal ID', 'Details', 'URL'];
  const rows = items.map((item) => [
    escapeFormulaSafeCsv(item.kind),
    escapeFormulaSafeCsv(item.name),
    escapeFormulaSafeCsv(item.scriptId),
    escapeFormulaSafeCsv(item.id),
    escapeFormulaSafeCsv(item.kindDetail),
    escapeFormulaSafeCsv(item.url),
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

const finderPanels = new WeakMap<HTMLElement, LifecycleScope>();

export async function renderCustomizationFinderPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers: FeaturePanelHelpers,
): Promise<void> {
  await finderPanels.get(container)?.dispose();
  const scope = new LifecycleScope();
  finderPanels.set(container, scope);
  context.scope?.add(() => scope.dispose());
  if (context.scope?.signal.aborted) { await scope.dispose(); return; }
  const doc = container.ownerDocument;
  const root = scope.trackNode(doc.createElement('section'));
  root.className = 'nsp-rds-scope nsp-quick-finder';
  root.dataset.nspQuickFinder = '1';
  const style = doc.createElement('style');
  style.textContent = redwoodPrimitiveCss + ' .nsp-quick-finder { display:grid; gap:var(--nsp-rds-space-md); width:100%; } .nsp-qf-controls, .nsp-qf-categories { display:flex; flex-wrap:wrap; gap:var(--nsp-rds-space-sm); align-items:end; } .nsp-qf-controls .nsp-rds-field { flex:1; min-width:0; } .nsp-qf-results { overflow:auto; } .nsp-qf-table { border-collapse:collapse; width:100%; font:var(--nsp-rds-type-body); } .nsp-qf-table th, .nsp-qf-table td { padding:var(--nsp-rds-space-sm); text-align:start; border-bottom:1px solid var(--nsp-rds-border-divider); } .nsp-qf-table a { color:var(--nsp-rds-text-link); } .nsp-qf-table a:focus-visible { outline:2px solid var(--nsp-rds-border-focus); }';
  root.append(style);
  const translations: (() => void)[] = [];
  let rowTranslations: (() => void)[] = [];
  const bind = (node: HTMLElement, key: string, fallback: string) => {
    const apply = () => { node.textContent = t(key, fallback); };
    translations.push(apply); apply();
  };
  const button = (key: string, fallback: string, icon?: IconName, primary = false) => {
    const result = createRedwoodButton(doc, { label: '', icon, variant: primary ? 'primary' : 'secondary' });
    const apply = () => setRedwoodButtonLabel(result, t(key, fallback));
    translations.push(apply); apply(); return result;
  };
  const searchInput = doc.createElement('input');
  searchInput.type = 'search';
  searchInput.dataset.testid = 'quick-finder-search';
  searchInput.maxLength = 200;
  const searchField = createRedwoodField(doc, { label: '', control: searchInput });
  bind(searchField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!, 'quickFinderSearchLabel', 'Name or script ID');
  const searchButton = button('quickFinderSearch', 'Search', 'search', true);
  searchButton.dataset.testid = 'quick-finder-search-button';
  const exportButton = button('quickFinderExport', 'Download CSV', 'download');
  const controls = doc.createElement('div'); controls.className = 'nsp-qf-controls';
  controls.append(searchField.element, searchButton, exportButton);
  const categories = doc.createElement('div'); categories.className = 'nsp-qf-categories';
  let activeKind: CustomizationKind | 'all' = 'all';
  let result: CustomizationSearchResult | undefined;
  let pending: AbortController | undefined;
  let sequence = 0;
  let busy = false;
  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'quick-finder-status';
  const copyStatus = createRedwoodStatus(doc);
  let copyState = '';
  const results = doc.createElement('div'); results.className = 'nsp-qf-results';
  const tabButtons = new Map<string, HTMLButtonElement>();
  for (const category of [{ kind: 'all' as const, labelKey: 'quickFinderAll', fallbackLabel: 'All', icon: 'search' as IconName }, ...CUSTOMIZATION_CATEGORIES]) {
    const tab = button(category.labelKey, category.fallbackLabel, category.icon);
    tab.dataset.kind = category.kind;
    tab.setAttribute('aria-pressed', String(category.kind === activeKind));
    scope.listen(tab, 'click', () => {
      activeKind = category.kind;
      for (const [kind, control] of tabButtons) control.setAttribute('aria-pressed', String(kind === activeKind));
      draw();
    });
    tabButtons.set(category.kind, tab); categories.append(tab);
  }
  const filtered = () => (result?.items ?? []).filter((item) => activeKind === 'all' || item.kind === activeKind);
  const localizeStatus = () => {
    status.setBusy(busy);
    status.setTone(result && result.status !== 'complete' ? 'warning' : 'neutral');
    const messages = {
      complete: ['quickFinderComplete', 'Search complete.'],
      partial: ['quickFinderPartial', 'Partial results: some categories failed, are unsupported or reached the 50-row limit.'],
      error: ['quickFinderError', 'Search failed. Check the connection, role permissions and supported metadata tables.'],
      unsupported: ['quickFinderUnsupported', 'The returned metadata structure is not supported.'],
      cancelled: ['quickFinderCancelled', 'Search cancelled.'],
    };
    const message = busy ? ['quickFinderLoading', 'Searching NetSuite metadata…']
      : result ? messages[result.status] : ['quickFinderPrompt', 'Enter a name or script ID, then search.'];
    const issueNames = result?.issues.map((issue) => {
      const category = CUSTOMIZATION_CATEGORIES.find((candidate) => candidate.kind === issue.kind)!;
      return t(category.labelKey, category.fallbackLabel);
    });
    status.setText(t(message[0], message[1]) + (issueNames?.length ? ' ' + [...new Set(issueNames)].join(', ') : ''));
    copyStatus.setText(copyState ? t(copyState, copyState === 'quickFinderCopied' ? 'Copied.' : copyState === 'quickFinderCopying' ? 'Copying…' : 'Copy failed. Check clipboard permissions.') : '');
  };
  let copySequence = 0;
  const draw = () => {
    results.replaceChildren(); rowTranslations = [];
    const items = filtered(); exportButton.disabled = !items.length || busy;
    const headerKeys = [
      ['quickFinderCategory', 'Category'], ['quickFinderName', 'Name'], ['quickFinderScriptId', 'Script ID'],
      ['quickFinderInternalId', 'Internal ID'], ['quickFinderDetails', 'Details'],
    ];
    const { table, body } = createDataTable(headerKeys.map(([key, fallback]) => t(key, fallback)), { document: doc, caption: t('quickFinderResults', 'Customization search results'), className: 'nsp-qf-table' });
    rowTranslations.push(() => {
      table.querySelector('caption')!.textContent = t('quickFinderResults', 'Customization search results') + ' (' + formatNumber(items.length) + ')';
      table.querySelectorAll('th').forEach((cell, index) => { cell.textContent = t(...headerKeys[index] as [string, string]); });
    });
    for (const item of items) {
      const row = doc.createElement('tr');
      const categoryCell = doc.createElement('td');
      const category = CUSTOMIZATION_CATEGORIES.find((candidate) => candidate.kind === item.kind)!;
      const badge = createRedwoodBadge(doc, ''); categoryCell.append(badge);
      rowTranslations.push(() => { badge.textContent = t(category.labelKey, category.fallbackLabel); });
      const name = doc.createElement('td'); const link = doc.createElement('a');
      link.href = new URL(item.url, context.url).href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      rowTranslations.push(() => { link.textContent = item.name || t('quickFinderUnnamed', 'Unnamed'); });
      name.append(link); row.append(categoryCell, name);
      for (const [value, key, fallback] of [[item.scriptId, 'quickFinderCopyScriptId', 'Copy script ID'], [item.id, 'quickFinderCopyInternalId', 'Copy internal ID']]) {
        const cell = doc.createElement('td'); const code = doc.createElement('code'); code.textContent = value || '—'; cell.append(code);
        if (value) {
          const copy = createRedwoodButton(doc, { label: '', icon: 'copy', iconOnly: true, variant: 'ghost' });
          rowTranslations.push(() => { setRedwoodButtonLabel(copy, t(key, fallback)); copy.title = t(key, fallback); });
          // The node owns this handler; it is dropped with the result table.
          copy.onclick = () => void (async () => {
            if (scope.signal.aborted) return;
            const copyRequest = ++copySequence; copyState = 'quickFinderCopying'; localizeStatus(); copy.setAttribute('aria-busy', 'true');
            try {
              await copyTextToClipboard(value, doc, { allowFallback: false, signal: scope.signal, timeoutMs: 5000 });
              if (!scope.signal.aborted && copyRequest === copySequence) copyState = 'quickFinderCopied';
            } catch {
              if (!scope.signal.aborted && copyRequest === copySequence) copyState = 'quickFinderCopyFailed';
            } finally {
              if (!scope.signal.aborted) {
                copy.setAttribute('aria-busy', 'false');
                if (copyRequest === copySequence) localizeStatus();
              }
            }
          })();
          cell.append(copy);
        }
        row.append(cell);
      }
      const details = doc.createElement('td'); details.textContent = item.kindDetail; row.append(details); body.append(row);
    }
    results.append(table); rowTranslations.forEach((apply) => apply());
  };
  const doSearch = async () => {
    pending?.abort(); pending = new AbortController();
    const request = ++sequence;
    busy = true; result = undefined; copyState = ''; helpers.setBusy(true); root.setAttribute('aria-busy', 'true');
    searchButton.setAttribute('aria-busy', 'true'); localizeStatus(); draw();
    const next = await executeCustomizationSearch('all', searchInput.value.trim(), runReadOnlySuiteQl, pending.signal);
    if (scope.signal.aborted || request !== sequence) return;
    result = next; busy = false; helpers.setBusy(false); root.setAttribute('aria-busy', 'false'); searchButton.setAttribute('aria-busy', 'false');
    localizeStatus(); draw();
  };
  scope.listen(searchButton, 'click', () => { if (!scope.signal.aborted) void doSearch(); });
  scope.listen(searchInput, 'keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter') { event.preventDefault(); if (!scope.signal.aborted) void doSearch(); }
  });
  scope.listen(exportButton, 'click', () => {
    if (!scope.signal.aborted && !busy && filtered().length) downloadTextFile(buildExportFilename(['customizations', activeKind], 'csv'), exportCustomizationsToCsv(filtered()), 'text/csv;charset=utf-8', doc);
  });
  const localize = () => {
    root.lang = getLocaleSnapshot().language;
    translations.forEach((apply) => apply()); rowTranslations.forEach((apply) => apply()); localizeStatus();
  };
  scope.add(subscribeToLocale(localize));
  scope.add(() => { pending?.abort(); sequence += 1; copySequence += 1; });
  root.append(controls, categories, status.element, copyStatus.element, results);
  container.replaceChildren(root); localize(); draw();
}

export class CustomizationQuickFinderEntry implements FeatureEntry {
  onAction(context: FeatureContext): void {
    openWorkbench({ initialFeatureId: 'customization-quick-finder', context });
  }

  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers): Promise<void> {
    return renderCustomizationFinderPanel(container, context, helpers);
  }
}

export default new CustomizationQuickFinderEntry();
