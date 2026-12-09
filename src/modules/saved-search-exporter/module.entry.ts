import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { downloadTextFile } from '../../core/export/download';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { buildExportFilename } from '../../core/export/filenames';
import { readSavedSearchRouteContext } from '../../core/netsuite/saved-search-context';
import { buildSavedSearchResultExport, buildSavedSearchResultInspection, serializeSavedSearchColumnsToMarkdown, type SavedSearchResultInspection } from '../../core/netsuite/search-results';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { readSavedSearchDefinition, type SavedSearchDefinitionSnapshot } from '../../core/page-bridge/page-bridge';
import { t, translate, subscribeToLocale, type MessageKey } from '../../ui/i18n';
import { createRedwoodButton, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { collectFormulaReferences, serializeFormulaReferencesMarkdown, type FormulaReference } from '../../core/netsuite/formula-inspection';
import { inspectFieldOptions, serializeFieldOptionsToMarkdown, type FieldOptionInspection } from '../../core/netsuite/field-options';
import {
  SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT,
  SAVED_SEARCH_TEMPLATE_EXPORT_VERSION,
  extractSavedSearchTemplateImport,
  type SavedSearchDefinitionSection,
  type SavedSearchExportModel,
  type SavedSearchTemplate,
} from './template-schema';
import { getSavedSearchTemplates, importSavedSearchTemplates, removeSavedSearchTemplate, saveSavedSearchTemplate, SavedSearchTemplateStorageError } from './template-storage';
import { generateMoveAccountScript, generateSuiteScript10, generateSuiteScript21, normalizeSavedSearchVariableName } from './suitescript-export';
import { savedSearchExporterCss } from './styles';
import { collectVisibleSavedSearchDefinition } from './visible-definition';

export type { SavedSearchDefinitionSection, SavedSearchExportModel } from './template-schema';


export interface SavedSearchWorkbenchReport {
  definition: SavedSearchExportModel;
  fieldOptions: FieldOptionInspection;
  formulas: FormulaReference[];
  resultInspection: SavedSearchResultInspection;
  url: string;
}

const SAVED_SEARCH_TYPE_BY_TITLE: Record<string, string> = {
  account: 'account',
  case: 'supportcase',
  customer: 'customer',
  employee: 'employee',
  item: 'item',
  lead: 'lead',
  opportunity: 'opportunity',
  partner: 'partner',
  role: 'role',
  transaction: 'transaction',
  vendor: 'vendor',
};

export function findVisibleSavedSearchType(root: ParentNode = document): string {
  const explicit = root.querySelector<HTMLElement>('[data-search-type], input[name="searchtype"], input#searchtype');
  const value = explicit?.tagName === 'INPUT'
    ? (explicit as HTMLInputElement).value
    : explicit?.getAttribute('data-search-type');
  if (value && /^[a-z][a-z0-9_]{0,127}$/i.test(value.trim())) return value.trim().toLowerCase();
  const title = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, title'))
    .map((node) => (node.textContent ?? '').trim())
    .find((text) => /^saved\s+.+\s+search$/i.test(text));
  const typeLabel = title?.match(/^saved\s+(.+?)\s+search$/i)?.[1].trim().toLowerCase();
  return typeLabel ? SAVED_SEARCH_TYPE_BY_TITLE[typeLabel] ?? '' : '';
}

function getSearchParams(
  root: ParentNode = document,
  url = location.href,
): { id: string; searchType: string } {
  const route = readSavedSearchRouteContext(url, location.href);
  return {
    id: route.id,
    searchType: route.searchType || findVisibleSavedSearchType(root),
  };
}

export function buildSavedSearchExportModel(
  url = location.href,
  root: ParentNode = document,
): SavedSearchExportModel {
  const route = readSavedSearchRouteContext(url, location.origin);

  return {
    ...collectVisibleSavedSearchDefinition(root),
    id: route.id,
    searchType: route.searchType || findVisibleSavedSearchType(root),
  };
}

export function buildSavedSearchWorkbenchReport(
  url = location.href,
  root: ParentNode = document,
): SavedSearchWorkbenchReport {
  return {
    definition: buildSavedSearchExportModel(url, root),
    fieldOptions: inspectFieldOptions(root, url),
    formulas: collectFormulaReferences(root),
    resultInspection: buildSavedSearchResultInspection(url, root),
    url,
  };
}

function serializeDefinitionComment(model?: SavedSearchExportModel): string {
  if (!model || (!model.criteria.length && !model.columns.length)) {
    return ' * No visible criteria/column tables were detected on this page.';
  }

  return [
    ' * Visible saved search definition captured from the DOM:',
    ` * - criteria sections: ${model.criteria.length}`,
    ` * - result/column sections: ${model.columns.length}`,
    ' * The raw visible rows are included below so field IDs/operators can be reviewed before committing.',
  ].join('\n');
}

function serializeDefinitionSections(title: string, sections: SavedSearchDefinitionSection[]): string[] {
  if (!sections.length) return [`## ${title}`, '', 'No visible sections detected.', ''];
  return [
    `## ${title}`,
    '',
    ...sections.flatMap((section) => [
      `### ${section.title}`,
      '',
      `Headers: ${section.headers.join(', ') || '(none)'}`,
      '',
      ...section.rows.map((row, index) => `${index + 1}. ${row.join(' | ')}`),
      '',
    ]),
  ];
}

export function serializeSavedSearchWorkbenchMarkdown(report: SavedSearchWorkbenchReport): string {
  return [
    '# Saved Search Workbench',
    '',
    `Source: ${report.url}`,
    '',
    `Search ID: ${report.definition.id || '(not visible)'}`,
    `Search Type: ${report.definition.searchType || '(not visible)'}`,
    `Visible criteria sections: ${report.definition.criteria.length}`,
    `Visible result/column sections: ${report.definition.columns.length}`,
    `Visible result columns: ${report.resultInspection.columns.length}`,
    `Visible formula-like values: ${report.formulas.length}`,
    `Visible select/multiselect fields: ${report.fieldOptions.fields.length}`,
    '',
    'RaccoDeck reads only the current visible DOM. It does not click native Run, Save, Export, or preview controls and does not reconstruct hidden saved-search metadata.',
    '',
    ...serializeDefinitionSections('Visible criteria/filter sections', report.definition.criteria),
    ...serializeDefinitionSections('Visible result/column sections', report.definition.columns),
    '## Visible result columns',
    '',
    report.resultInspection.columns.length ? serializeSavedSearchColumnsToMarkdown(report.resultInspection.columns) : 'No visible result columns detected.',
    '',
    report.formulas.length ? serializeFormulaReferencesMarkdown(report.formulas) : '## Formula references\n\nNo visible formula-like values detected.',
    '',
    report.fieldOptions.fields.length ? serializeFieldOptionsToMarkdown(report.fieldOptions) : '## Field options\n\nNo visible select or multiselect options detected.',
  ].join('\n');
}

export function generateSavedSearchSnippet(id: string, searchType: string, model?: SavedSearchExportModel): string {
  const searchFactory = id
    ? `search.load({ id: ${JSON.stringify(id)} })`
    : `search.create({ type: ${JSON.stringify(searchType || 'transaction')}, filters: [], columns: [] })`;
  const visibleDefinition = JSON.stringify({
    columns: model?.columns ?? [],
    criteria: model?.criteria ?? [],
  }, null, 2);

  return `/**
 * @NApiVersion 2.1
 * Generated by RaccoDeck.
 * Review filters, columns, and governance before committing this snippet.
 * RaccoDeck includes visible DOM sections as review evidence; it does not infer hidden filters,
 * hidden result columns, or non-exportable saved-search metadata.
${serializeDefinitionComment(model)}
 */
define(['N/search'], (search) => {
  const PAGE_SIZE = 1000;
  const MAX_ROWS = 10000;
  const visibleDefinition = ${visibleDefinition};

  const cleanKeyPart = (value) => String(value ?? '').replace(/\\s+/g, ' ').trim().slice(0, 120);
  const buildColumns = (savedSearch) => {
    const seen = Object.create(null);
    return savedSearch.columns.map((column, index) => {
      const parts = [
        cleanKeyPart(column.label || column.name || ('column_' + (index + 1))),
        cleanKeyPart(column.join),
        cleanKeyPart(column.summary),
      ].filter(Boolean);
      const baseKey = parts.join('__') || ('column_' + (index + 1));
      seen[baseKey] = (seen[baseKey] || 0) + 1;
      return {
        column,
        key: seen[baseKey] === 1 ? baseKey : (baseKey + '__' + seen[baseKey]),
        label: cleanKeyPart(column.label),
        name: cleanKeyPart(column.name),
        join: cleanKeyPart(column.join),
        summary: cleanKeyPart(column.summary),
      };
    });
  };

  const runSavedSearch = ({ maxRows = MAX_ROWS } = {}) => {
    const boundedMaxRows = Math.max(1, Math.min(MAX_ROWS, Number(maxRows) || MAX_ROWS));
    const savedSearch = ${searchFactory};
    const columns = buildColumns(savedSearch);
    const pagedData = savedSearch.runPaged({ pageSize: PAGE_SIZE });
    const rows = [];

    for (const pageRange of pagedData.pageRanges) {
      if (rows.length >= boundedMaxRows) break;
      const page = pagedData.fetch({ index: pageRange.index });
      for (const result of page.data) {
        if (rows.length >= boundedMaxRows) break;
        const values = Object.create(null);
        const texts = Object.create(null);
        for (const descriptor of columns) {
          const value = result.getValue(descriptor.column);
          values[descriptor.key] = value;
          try {
            const text = result.getText(descriptor.column);
            if (text !== null && text !== '' && text !== value) texts[descriptor.key] = text;
          } catch {
            // Some formula or non-select columns do not expose display text.
          }
        }
        rows.push({
          id: result.id,
          recordType: result.recordType,
          values,
          texts,
        });
      }
    }

    return {
      columns: columns.map(({ column: _column, ...metadata }) => metadata),
      rowCount: rows.length,
      totalCount: pagedData.count,
      truncated: pagedData.count > rows.length,
      rows,
      visibleDefinition,
    };
  };

  return {
    runSavedSearch,
  };
});`;
}

export function buildSavedSearchTemplatesExport(
  templates: readonly SavedSearchTemplate[],
  exportedAt = new Date().toISOString(),
): { content: string; filename: string; mimeType: string } {
  return {
    content: JSON.stringify({
      exportedAt,
      format: SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT,
      templates,
      version: SAVED_SEARCH_TEMPLATE_EXPORT_VERSION,
    }, null, 2),
    filename: buildExportFilename(['netsuite', 'saved-search', 'local-templates'], 'json'),
    mimeType: 'application/json;charset=utf-8',
  };
}

export const SAVED_SEARCH_DEFINITION_PREVIEW_ROW_LIMIT = 100;

export function appendVisibleDefinitionPreview(parent: HTMLElement, model: SavedSearchExportModel): void {
  const document = parent.ownerDocument;
  const section = document.createElement('section');
  section.dataset.testid = 'saved-search-visible-definition-preview';
  const title = document.createElement('h3');
  title.textContent = t('savedSearchVisibleDefinitionPreview', 'Preview visible definition');
  const note = document.createElement('p');
  note.className = 'muted';
  note.textContent = t('savedSearchVisibleDefinitionNote', 'Shows only criteria and columns already visible on this page or in the selected local template. It does not run or save a search.');
  section.append(title, note);

  const hasDefinitionHeader = (definition: SavedSearchDefinitionSection, keywords: string[]): boolean =>
    !definition.headers.length || definition.headers.some((header) => {
      const normalized = header.toLowerCase();
      return keywords.some((keyword) => normalized.includes(keyword));
    });
  const groups: Array<{ label: string; sections: SavedSearchDefinitionSection[] }> = [
    {
      label: t('savedSearchVisibleDefinitionCriteria', 'Visible criteria/filter sections'),
      sections: model.criteria.filter((definition) => hasDefinitionHeader(definition, ['criteria', 'filter', 'operator', 'formula', 'description'])),
    },
    {
      label: t('savedSearchVisibleDefinitionColumns', 'Visible result/column sections'),
      sections: model.columns.filter((definition) => hasDefinitionHeader(definition, ['column', 'summary', 'sort', 'function'])),
    },
  ];
  let count = 0;
  for (const group of groups) {
    for (const definition of group.sections) {
      count += 1;
      const table = document.createElement('table');
      const caption = document.createElement('caption');
      caption.textContent = `${group.label}: ${definition.title || t('savedSearchVisibleDefinitionUntitled', 'Untitled section')}`;
      table.append(caption);
      if (definition.headers.length) {
        const head = document.createElement('thead');
        const row = document.createElement('tr');
        for (const value of definition.headers) {
          const cell = document.createElement('th');
          cell.scope = 'col';
          cell.textContent = value;
          row.append(cell);
        }
        head.append(row);
        table.append(head);
      }
      const body = document.createElement('tbody');
      for (const values of definition.rows.slice(0, SAVED_SEARCH_DEFINITION_PREVIEW_ROW_LIMIT)) {
        const row = document.createElement('tr');
        const width = Math.max(definition.headers.length, values.length);
        for (let index = 0; index < width; index += 1) {
          const cell = document.createElement('td');
          cell.textContent = values[index] ?? '';
          row.append(cell);
        }
        body.append(row);
      }
      table.append(body);
      section.append(table);
      if (definition.rows.length > SAVED_SEARCH_DEFINITION_PREVIEW_ROW_LIMIT) {
        const truncated = document.createElement('p');
        truncated.className = 'muted';
        truncated.textContent = t('savedSearchVisibleDefinitionTruncated', 'Preview limited to the first 100 visible rows in this section.');
        section.append(truncated);
      }
    }
  }
  if (!count) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = t('savedSearchVisibleDefinitionEmpty', 'No visible criteria or result-column sections were detected.');
    section.append(empty);
  }
  parent.append(section);
}
function appendVisibleResultsPreview(
  parent: HTMLElement,
  pageUrl = location.href,
  pageDocument: Document = document,
): void {
  const document = parent.ownerDocument;
  const visibleResults = buildSavedSearchResultExport(pageUrl, pageDocument);
  if (!visibleResults.columns.length || !visibleResults.rows.length) return;
  const section = document.createElement('section');
  const title = document.createElement('h3');
  title.dataset.testid = 'saved-search-visible-results-title';
  title.textContent = t('savedSearchVisibleResultsPreview', 'Preview visible results');
  const table = document.createElement('table');
  const head = document.createElement('thead');
  const header = document.createElement('tr');
  for (const column of visibleResults.columns) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = column.label; header.append(cell);
  }
  head.append(header);
  const body = document.createElement('tbody');
  for (const row of visibleResults.rows.slice(0, 100)) {
    const rendered = document.createElement('tr');
    for (const column of visibleResults.columns) {
      const cell = document.createElement('td'); cell.textContent = row.cells[column.index] ?? ''; rendered.append(cell);
    }
    body.append(rendered);
  }
  table.append(head, body); section.append(title, table); parent.append(section);
}

export function renderSavedSearchExporterPanel(
  container: HTMLElement,
  context?: Partial<Pick<FeatureContext, 'scope' | 'uiAdapter' | 'url'>>,
  helpers?: FeaturePanelHelpers,
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\/app\/common\/search\/(?:search|savedsearch|savedsearchresults)\.nl$/i.test(pathname),
  );
  const pageDocument = target.contentDocument;
  const pageUrl = target.expectedUrl;
  {
  const document = container.ownerDocument;
  const { id, searchType } = getSearchParams(pageDocument, pageUrl);
  const report = buildSavedSearchWorkbenchReport(pageUrl, pageDocument);
  const model = report.definition;
  const workbenchMarkdown = serializeSavedSearchWorkbenchMarkdown(report);
  const root = document.createElement('div');
  root.className = 'nsp-rds-scope nsp-inspection-panel nsp-saved-search-panel';
  root.dataset.testid = 'saved-search-exporter-panel';
  container.replaceChildren(root);
  let invalidate = (): void => {};
  const session = createInspectionPanelSession(root, {
    ...context, url: context?.url ?? document.defaultView!.location.href,
  }, 'saved-search-exporter', () => invalidate());
  const listen = (node: EventTarget, event: string, callback: EventListener): void => {
    session.scope.listen(node, event, callback);
  };
  const localeBindings: (() => void)[] = [];
  const bindText = (node: Node, key: MessageKey, fallback: string): void => {
    const refresh = () => { node.textContent = t(key, fallback); };
    refresh(); localeBindings.push(refresh);
  };
  const button = (testId: string, key: MessageKey, fallback: string, icon?: Parameters<typeof createRedwoodButton>[1]['icon']): HTMLButtonElement => {
    const node = createRedwoodButton(document, { label: t(key, fallback), icon });
    node.dataset.testid = `saved-search-${testId}`;
    localeBindings.push(() => setRedwoodButtonLabel(node, t(key, fallback)));
    return node;
  };
  const status = (testId: string): HTMLParagraphElement => {
    const node = document.createElement('p');
    node.dataset.testid = `saved-search-${testId}-status`;
    node.setAttribute('role', 'status'); node.setAttribute('aria-live', 'polite'); node.setAttribute('aria-atomic', 'true');
    return node;
  };
  type StatusMessage = { key: MessageKey; fallback: string; tone?: string };
  const messages = new Map<HTMLElement, StatusMessage>();
  let refreshUncertainty = (): void => {};
  const setStatus = (node: HTMLElement, key: MessageKey, fallback: string, tone = 'muted'): void => {
    messages.set(node, { key, fallback, tone }); node.className = tone; node.textContent = t(key, fallback);
    refreshUncertainty();
  };
  let definitionBusy = false;
  let templatesBusy = false;
  let clipboardBusy = false;
  let library: SavedSearchTemplate[] | undefined;
  let mutationUncertain = false;
  let syncControls = (): void => {};
  const updateBusy = (): void => {
    const busy = definitionBusy || templatesBusy || clipboardBusy;
    root.setAttribute('aria-busy', String(busy));
    helpers?.setBusy(busy); syncControls();
  };
  const copyStatus = status('copy');
  const copyText = async (read: () => string | Promise<string>, readFailure?: StatusMessage): Promise<void> => {
    if (clipboardBusy || !session.isCurrent()) return;
    clipboardBusy = true; updateBusy();
    setStatus(copyStatus, 'copyInProgress', 'Copying…');
    let prepared = false;
    try {
      const value = await read();
      prepared = true;
      if (!session.isCurrent()) return;
      await copyTextToClipboard(value, document, { signal: session.signal, timeoutMs: 5000, allowFallback: false });
      if (session.isCurrent()) setStatus(copyStatus, 'inspectionCopyComplete', 'Copied', 'success');
    } catch {
      if (session.isCurrent()) {
        if (!prepared && readFailure) setStatus(copyStatus, readFailure.key, readFailure.fallback, 'warning');
        else setStatus(copyStatus, 'savedSearchCopyFailed', 'Copy failed. Check clipboard access and try again.', 'warning');
      }
    } finally {
      clipboardBusy = false;
      if (session.isCurrent()) updateBusy();
    }
  };
  const style = document.createElement('style');
  style.textContent = savedSearchExporterCss;
  root.append(style);
  const message = document.createElement('p');
  message.className = id || searchType ? 'muted' : '';
  localeBindings.push(() => { message.textContent = translate('savedSearchDetectedContext', { fallback: 'Detected search id "{id}", search type "{type}". Visible capture: {criteria} criteria sections, {columns} column sections.', params: { id: id || t('snapshotUnknown', 'Unknown'), type: searchType || t('snapshotUnknown', 'Unknown'), criteria: model.criteria.length, columns: model.columns.length } }); });
  root.appendChild(message);

  const textarea = document.createElement('textarea');
  textarea.dataset.testid = 'saved-search-visible-dom-snippet';
  textarea.rows = 8;
  textarea.value = generateSavedSearchSnippet(id, searchType, model);

  const copy = button('copy-snippet', 'savedSearchCopySnippet', 'Copy snippet', 'copy');
  listen(copy, 'click', () => { void copyText(() => textarea.value); });

  const nativeExport = document.createElement('section');
  nativeExport.className = 'nsp-saved-search-exporter';
  const nativeExportTitle = document.createElement('h3');
  bindText(nativeExportTitle, 'savedSearchExportSuiteScript', 'Export as SuiteScript');
  const nativeExportNote = document.createElement('p');
  nativeExportNote.className = 'muted';
  // The typed bridge runs in its calling window, not in an adapter's iframe.
  let recognizedRoute = false;
  try { recognizedRoute = /\/app\/common\/search\/(?:search|savedsearch|savedsearchresults)\.nl$/i.test(new URL(pageUrl).pathname); } catch { /* Unsupported target stays unavailable. */ }
  const canReadDefinition = Boolean(id && recognizedRoute && pageDocument === globalThis.document);
  bindText(nativeExportNote, !id ? 'savedSearchDefinitionNeedsId' : !canReadDefinition ? 'savedSearchDefinitionEmbedded' : 'savedSearchDefinitionNote',
    !id ? 'A saved search ID is required to read its saved definition.' : !canReadDefinition
      ? 'Saved-definition reading is unavailable in this context. Visible DOM review remains available.'
      : 'Reads the saved definition through NetSuite N/search. It never runs, saves, or changes the search.');
  const controls = document.createElement('div');
  controls.className = 'nsp-saved-search-exporter-controls';
  const variableLabel = document.createElement('label');
  variableLabel.className = 'nsp-saved-search-exporter-variable';
  const variableCaption = document.createElement('span'); bindText(variableCaption, 'savedSearchVariableName', 'Variable name'); variableLabel.append(variableCaption);
  const variableName = document.createElement('input');
  variableName.type = 'text'; variableName.maxLength = 80; variableName.value = 'savedSearch'; variableName.placeholder = 'savedSearch';
  variableName.dataset.testid = 'saved-search-variable-name';
  variableLabel.append(variableName);
  const includeLabels = document.createElement('input'); includeLabels.type = 'checkbox'; includeLabels.checked = true;
  const includeLoop = document.createElement('input'); includeLoop.type = 'checkbox';
  includeLabels.dataset.testid = 'saved-search-include-labels'; includeLoop.dataset.testid = 'saved-search-include-loop';
  const labelsLabel = document.createElement('label'); labelsLabel.className = 'nsp-saved-search-exporter-option';
  const labelsCaption = document.createElement('span'); bindText(labelsCaption, 'savedSearchIncludeLabels', 'Include labels'); labelsLabel.append(includeLabels, labelsCaption);
  const loopLabel = document.createElement('label'); loopLabel.className = 'nsp-saved-search-exporter-option';
  const loopCaption = document.createElement('span'); bindText(loopCaption, 'savedSearchIncludeLoop', 'Include result loop'); loopLabel.append(includeLoop, loopCaption);
  const exportStatus = status('definition');
  if (!canReadDefinition) setStatus(exportStatus, !id ? 'savedSearchDefinitionNeedsId' : 'savedSearchDefinitionEmbedded', !id
    ? 'A saved search ID is required to read its saved definition.'
    : 'Saved-definition reading is unavailable in this context. Visible DOM review remains available.', 'warning');
  const loadDefinition = button('load-definition', 'savedSearchRefreshDefinition', 'Refresh definition', 'refresh');
  const tabs = document.createElement('div');
  const ss21 = document.createElement('textarea'); ss21.rows = 18; ss21.readOnly = true;
  const ss10 = document.createElement('textarea'); ss10.rows = 18; ss10.readOnly = true; ss10.hidden = true;
  const ssMove = document.createElement('textarea'); ssMove.rows = 18; ssMove.readOnly = true; ssMove.hidden = true;
  // SuiteScript version labels are product/language identifiers, not business translations.
  const tab21 = createRedwoodButton(document, { label: 'SuiteScript 2.1' }); tab21.dataset.testid = 'saved-search-version-21';
  const tab10 = createRedwoodButton(document, { label: 'SuiteScript 1.0' }); tab10.dataset.testid = 'saved-search-version-10';
  const tabMove = button('version-move', 'savedSearchMoveAccount', 'Move Account');
  const copyScript = button('copy-code', 'savedSearchCopyCode', 'Copy code', 'copy');
  const downloadScript = button('download-code', 'savedSearchDownloadCode', 'Download SuiteScript', 'download');
  ss21.dataset.testid = 'saved-search-code-21'; ss10.dataset.testid = 'saved-search-code-10'; ssMove.dataset.testid = 'saved-search-code-move';
  ss21.setAttribute('aria-label', 'SuiteScript 2.1'); ss10.setAttribute('aria-label', 'SuiteScript 1.0');
  localeBindings.push(() => ssMove.setAttribute('aria-label', t('savedSearchMoveAccount', 'Move Account')));
  let snapshot: SavedSearchDefinitionSnapshot | undefined;
  let activeVersion: '2.1' | '1.0' | 'move' = '2.1';
  const clearScripts = (): void => {
    snapshot = undefined;
    ss21.value = ss10.value = ssMove.value = '';
  };
  const failDefinition = (): void => {
    clearScripts();
    setStatus(exportStatus, 'savedSearchDefinitionFailed', 'The saved definition could not be read. Check access and refresh to retry.', 'warning');
    syncControls();
  };
  const renderScript = (definition: SavedSearchDefinitionSnapshot): void => {
    const options = { includeLabels: includeLabels.checked, includeResultLoop: includeLoop.checked, variableName: normalizeSavedSearchVariableName(variableName.value) };
    // Commit the definition and every format only after all generators succeed.
    const code21 = generateSuiteScript21(definition, options);
    const code10 = generateSuiteScript10(definition, options);
    const codeMove = generateMoveAccountScript(definition, { isPublic: false });
    ss21.value = code21; ss10.value = code10; ssMove.value = codeMove;
    snapshot = definition;
    syncControls();
  };
  for (const [node, version] of [[tab21, '2.1'], [tab10, '1.0'], [tabMove, 'move']] as const) {
    listen(node, 'click', () => { if (session.isCurrent()) { activeVersion = version; syncControls(); } });
  }
  for (const control of [variableName, includeLabels, includeLoop]) listen(control, 'input', () => {
    if (!session.isCurrent() || !snapshot) return;
    try { renderScript(snapshot); } catch { failDefinition(); }
  });
  const activeCode = (): string => activeVersion === '2.1' ? ss21.value : activeVersion === '1.0' ? ss10.value : ssMove.value;
  listen(copyScript, 'click', () => { if (snapshot && !definitionBusy) void copyText(activeCode); });
  listen(downloadScript, 'click', () => {
    if (!session.isCurrent() || !snapshot || definitionBusy) return;
    const code = activeCode();
    if (!code) return;
    const filename = activeVersion === 'move'
      ? `${normalizeSavedSearchVariableName(variableName.value)}-move-account.js`
      : `${normalizeSavedSearchVariableName(variableName.value)}-${activeVersion.replace('.', '_')}.js`;
    try { downloadTextFile(filename, code, 'text/javascript;charset=utf-8', document); }
    catch { setStatus(copyStatus, 'savedSearchDownloadFailed', 'The download could not be started.', 'warning'); }
  });
  const loadNativeDefinition = async (): Promise<void> => {
    if (!canReadDefinition || definitionBusy || !session.isCurrent()) return;
    definitionBusy = true; clearScripts();
    setStatus(exportStatus, 'savedSearchReadingDefinition', 'Reading saved definition…'); updateBusy();
    try {
      const result = await readSavedSearchDefinition(id, searchType || undefined);
      if (!session.isCurrent()) return;
      if (!result.ok) throw new Error('Definition unavailable');
      renderScript(result.data);
      setStatus(exportStatus, 'savedSearchDefinitionReady', 'Saved definition loaded. Review generated code before use.', 'success');
    } catch {
      if (session.isCurrent()) failDefinition();
    } finally {
      definitionBusy = false;
      if (session.isCurrent()) updateBusy();
    }
  };
  listen(loadDefinition, 'click', () => { void loadNativeDefinition(); });
  tabs.append(tab21, tab10, tabMove);
  const actions = document.createElement('div');
  actions.className = 'nsp-saved-search-exporter-actions';
  actions.append(copyScript, downloadScript);
  controls.append(variableLabel, labelsLabel, loopLabel, loadDefinition);
  nativeExport.append(nativeExportTitle, nativeExportNote, controls, exportStatus, tabs, ss21, ss10, ssMove, actions);
  root.append(nativeExport);

  const visibleSnippet = document.createElement('details');
  visibleSnippet.className = 'nsp-saved-search-exporter-secondary';
  const visibleSnippetTitle = document.createElement('summary');
  bindText(visibleSnippetTitle, 'savedSearchDomReview', 'Advanced: visible DOM review');
  localeBindings.push(() => textarea.setAttribute('aria-label', t('savedSearchDomReview', 'Advanced: visible DOM review')));
  const visibleSnippetNote = document.createElement('p');
  visibleSnippetNote.className = 'muted';
  bindText(visibleSnippetNote, 'savedSearchDomReviewNote', 'A local review scaffold based only on the currently visible page. It is separate from the N/search export above.');
  visibleSnippet.append(visibleSnippetTitle, visibleSnippetNote, textarea, copy);
  root.append(visibleSnippet);

  const workbenchReview = document.createElement('details');
  workbenchReview.className = 'nsp-saved-search-exporter-secondary';
  const workbenchSummary = document.createElement('summary');
  bindText(workbenchSummary, 'savedSearchWorkbenchReview', 'Advanced: workbench review data');
  const workbenchReviewBody = document.createElement('div');
  workbenchReviewBody.className = 'nsp-saved-search-exporter-secondary-body';
  const copyJson = button('copy-json', 'savedSearchCopyWorkbenchJson', 'Copy Workbench JSON', 'copy');
  listen(copyJson, 'click', () => { void copyText(() => JSON.stringify(report, null, 2)); });
  const copyMarkdown = button('copy-markdown', 'savedSearchCopyWorkbenchMarkdown', 'Copy Workbench Markdown', 'copy');
  listen(copyMarkdown, 'click', () => { void copyText(() => workbenchMarkdown); });
  workbenchReviewBody.append(copyJson, copyMarkdown);

  const definitionPreview = document.createElement('div');
  let previewModel = model;
  const renderDefinitionPreview = (previewModel: SavedSearchExportModel): void => {
    definitionPreview.textContent = '';
    appendVisibleDefinitionPreview(definitionPreview, previewModel);
  };
  renderDefinitionPreview(model);
  workbenchReviewBody.append(definitionPreview);
  workbenchReview.append(workbenchSummary, workbenchReviewBody);
  root.append(workbenchReview);

  appendVisibleResultsPreview(root, pageUrl, pageDocument);

  // Native operations have their own opt-in owner; this never delegates directly.
  if (helpers) {
    const nativeActions = createRedwoodButton(document, {
      label: t('savedSearchOpenNativeActions', 'Open native search actions'),
      icon: 'external-link', variant: 'ghost',
    });
    const refreshLabel = () => setRedwoodButtonLabel(nativeActions, t('savedSearchOpenNativeActions', 'Open native search actions'));
    localeBindings.push(refreshLabel);
    listen(nativeActions, 'click', () => {
      if (session.isCurrent()) void helpers.openFeature('saved-search-native-actions').catch(() => {
        if (session.isCurrent()) setStatus(copyStatus, 'savedSearchOpenActionsFailed', 'Native actions could not be opened.', 'warning');
      });
    });
    root.append(nativeActions);
  }

  const templateSection = document.createElement('details');
  templateSection.className = 'nsp-saved-search-exporter-secondary';
  const templateTitle = document.createElement('summary');
  bindText(templateTitle, 'savedSearchTemplatesTitle', 'Local saved-search templates');
  const templateNote = document.createElement('p');
  templateNote.className = 'muted';
  bindText(templateNote, 'savedSearchTemplatesNote', 'Templates contain only the visible criteria and columns captured on this page. Loading a template replaces the local snippet preview only.');
  const templateName = document.createElement('input');
  templateName.type = 'text'; templateName.maxLength = 120; templateName.dataset.testid = 'saved-search-template-name';
  const nameLabel = document.createElement('label');
  const nameCaption = document.createElement('span'); bindText(nameCaption, 'savedSearchTemplateName', 'Template name'); nameLabel.append(nameCaption, templateName);
  const saveTemplate = button('save-template', 'savedSearchSaveTemplate', 'Save local template', 'save');
  const templateImport = document.createElement('textarea');
  templateImport.rows = 4; templateImport.dataset.testid = 'saved-search-template-import';
  const importLabel = document.createElement('label');
  const importCaption = document.createElement('span'); bindText(importCaption, 'savedSearchTemplateImportPlaceholder', 'Paste a local template JSON export'); importLabel.append(importCaption, templateImport);
  localeBindings.push(() => {
    templateName.placeholder = t('savedSearchTemplateName', 'Template name');
    templateImport.placeholder = t('savedSearchTemplateImportPlaceholder', 'Paste a local template JSON export');
  });
  const importStatus = status('template');
  const uncertaintyStatus = status('template-uncertainty');
  uncertaintyStatus.hidden = true;
  setStatus(uncertaintyStatus, 'savedSearchTemplateUncertain', 'The previous local change was not confirmed. Review the library before reopening this tool; it will not retry automatically.', 'warning');
  refreshUncertainty = (): void => {
    // Keep the unresolved acknowledgement visible when a later read/export
    // status replaces it, without showing the same warning twice.
    uncertaintyStatus.hidden = !mutationUncertain || messages.get(importStatus)?.key === 'savedSearchTemplateUncertain';
  };
  const importTemplates = button('import-templates', 'savedSearchImportTemplates', 'Import local templates JSON', 'upload');
  const refreshTemplates = button('refresh-templates', 'savedSearchRefreshTemplates', 'Refresh local templates', 'refresh');
  const templateList = document.createElement('div');
  const copyTemplates = button('copy-templates', 'savedSearchCopyTemplates', 'Copy local templates JSON', 'copy');
  const downloadTemplates = button('download-templates', 'savedSearchDownloadTemplates', 'Download local templates JSON', 'download');
  const templateRows = new Map<string, { template: SavedSearchTemplate; load: HTMLButtonElement; remove: HTMLButtonElement }>();
  const renderTemplateLabels = (): void => {
    for (const { template, load, remove } of templateRows.values()) {
      setRedwoodButtonLabel(load, `${t('savedSearchTemplatePreview', 'Preview')}: ${template.name}`);
      setRedwoodButtonLabel(remove, t('savedSearchRemoveTemplate', 'Remove'));
      remove.setAttribute('aria-label', `${t('savedSearchRemoveTemplate', 'Remove')}: ${template.name}`);
    }
  };
  const renderTemplates = (templates: SavedSearchTemplate[]): void => {
    library = templates; templateRows.clear(); templateList.replaceChildren();
    for (const template of templates) {
      const row = document.createElement('div'); row.className = 'nsp-saved-search-template-row';
      const load = createRedwoodButton(document, { label: '', icon: 'eye' });
      const remove = createRedwoodButton(document, { label: '', icon: 'trash' });
      load.dataset.templateId = remove.dataset.templateId = template.id;
      load.dataset.templateAction = 'preview'; remove.dataset.templateAction = 'remove';
      templateRows.set(template.id, { template, load, remove }); row.append(load, remove); templateList.append(row);
    }
    renderTemplateLabels();
  };
  const refreshLibrary = async (): Promise<void> => {
    if (templatesBusy || !session.isCurrent()) return;
    templatesBusy = true; library = undefined; updateBusy();
    setStatus(importStatus, 'savedSearchTemplatesReading', 'Reading local templates…');
    try {
      const templates = await getSavedSearchTemplates(session.signal);
      if (!session.isCurrent()) return;
      renderTemplates(templates);
      setStatus(importStatus, mutationUncertain ? 'savedSearchTemplateUncertain' : templates.length ? 'savedSearchTemplatesReady' : 'savedSearchTemplatesEmpty',
        mutationUncertain ? 'The previous local change was not confirmed. Review the library before reopening this tool; it will not retry automatically.'
          : templates.length ? 'Local templates loaded.' : 'No local templates saved.', mutationUncertain ? 'warning' : 'muted');
    } catch {
      if (session.isCurrent()) { library = undefined; templateRows.clear(); templateList.replaceChildren(); setStatus(importStatus, 'savedSearchTemplatesUnavailable', 'Local templates are unavailable. Refresh to retry; this is not an empty library.', 'warning'); }
    } finally { templatesBusy = false; if (session.isCurrent()) updateBusy(); }
  };
  const mutateTemplates = async (work: (confirmed: () => void) => Promise<SavedSearchTemplate[]>, completed: () => void, message: StatusMessage): Promise<void> => {
    if (templatesBusy || mutationUncertain || library === undefined || !session.isCurrent()) return;
    templatesBusy = true; updateBusy();
    let confirmed = false;
    setStatus(importStatus, 'savedSearchTemplatesChanging', 'Updating local templates…');
    try {
      const templates = await work(() => { confirmed = true; });
      if (!session.isCurrent()) return;
      renderTemplates(templates); completed(); setStatus(importStatus, message.key, message.fallback, 'success');
    } catch (error) {
      if (!session.isCurrent()) return;
      library = undefined;
      if (error instanceof SavedSearchTemplateStorageError && error.code === 'invalid-input') {
        setStatus(importStatus, 'savedSearchTemplateInvalid', 'The template is invalid or too large. Check its name, search ID, type and content, then refresh the library.', 'warning');
      } else if (confirmed || (error instanceof SavedSearchTemplateStorageError && error.mutationStatus === 'confirmed')) {
        setStatus(importStatus, 'savedSearchTemplateChangedReadFailed', 'The local change was confirmed, but the library could not be reloaded. Refresh it before continuing.', 'warning');
      } else {
        mutationUncertain = true;
        setStatus(importStatus, 'savedSearchTemplateUncertain', 'The previous local change was not confirmed. Review the library before reopening this tool; it will not retry automatically.', 'warning');
      }
    } finally { templatesBusy = false; if (session.isCurrent()) updateBusy(); }
  };
  listen(refreshTemplates, 'click', () => { void refreshLibrary(); });
  listen(copyTemplates, 'click', () => {
    if (library !== undefined && !templatesBusy) void copyText(
      async () => buildSavedSearchTemplatesExport(await getSavedSearchTemplates(session.signal)).content,
      { key: 'savedSearchTemplateExportFailed', fallback: 'The template export could not be prepared. No empty replacement was exported.' },
    );
  });
  listen(downloadTemplates, 'click', () => {
    if (library === undefined || templatesBusy || !session.isCurrent()) return;
    templatesBusy = true; updateBusy();
    void (async () => {
      try {
        const templates = await getSavedSearchTemplates(session.signal);
        if (!session.isCurrent()) return;
        const artifact = buildSavedSearchTemplatesExport(templates);
        downloadTextFile(artifact.filename, artifact.content, artifact.mimeType, document);
      } catch {
        if (session.isCurrent()) setStatus(importStatus, 'savedSearchTemplateExportFailed', 'The template export could not be prepared. No empty replacement was exported.', 'warning');
      } finally { templatesBusy = false; if (session.isCurrent()) updateBusy(); }
    })();
  });
  listen(importTemplates, 'click', () => {
    if (templatesBusy || mutationUncertain || library === undefined || !session.isCurrent()) return;
    let payload: unknown;
    // Bound parsing before normalization; the central service separately enforces
    // its 1 MB request limit. Formatting whitespace does not bypass that limit.
    try { if (templateImport.value.length > 2_000_000) throw new Error('Import too large'); payload = JSON.parse(templateImport.value); }
    catch { setStatus(importStatus, 'savedSearchTemplateImportInvalid', 'Paste a valid local template JSON export.', 'warning'); return; }
    if (!extractSavedSearchTemplateImport(payload).length) { setStatus(importStatus, 'savedSearchTemplateImportEmpty', 'The JSON export contains no valid local templates.', 'warning'); return; }
    const draft = templateImport.value;
    void mutateTemplates(async (confirmed) => {
      await importSavedSearchTemplates(payload);
      confirmed();
      if (!session.isCurrent()) throw new DOMException('Template panel is no longer current.', 'AbortError');
      return getSavedSearchTemplates(session.signal);
    },
      () => { if (templateImport.value === draft) templateImport.value = ''; },
      { key: 'savedSearchTemplateImportComplete', fallback: 'Local templates imported. No NetSuite search was changed.' });
  });
  listen(templateList, 'click', (event) => {
    const node = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-template-action]');
    if (!node || !templateList.contains(node) || !session.isCurrent() || templatesBusy || library === undefined) return;
    const entry = templateRows.get(node.dataset.templateId ?? '');
    if (!entry || (node !== entry.load && node !== entry.remove)) return;
    if (node === entry.load) {
      textarea.value = generateSavedSearchSnippet(entry.template.model.id, entry.template.searchType, entry.template.model);
      previewModel = entry.template.model; renderDefinitionPreview(previewModel);
    } else {
      void mutateTemplates(() => removeSavedSearchTemplate(entry.template.id, session.signal), () => {}, { key: 'savedSearchTemplateRemoved', fallback: 'Local template removed. No NetSuite search was changed.' });
    }
  });
  listen(saveTemplate, 'click', () => {
    if (!session.isCurrent()) return;
    const name = templateName.value.trim();
    if (!name) { setStatus(importStatus, 'savedSearchTemplateName', 'Template name', 'warning'); return; }
    const draft = templateName.value;
    void mutateTemplates(() => saveSavedSearchTemplate({ id: `${id || 'search'}:${searchType}:${name}`.slice(0, 80), name, createdAt: new Date().toISOString(), searchType, model }, session.signal),
      () => { if (templateName.value === draft) templateName.value = ''; },
      { key: 'savedSearchTemplateSaved', fallback: 'Local template saved. No NetSuite search was changed.' });
  });
  templateSection.append(templateTitle, templateNote, refreshTemplates, nameLabel, saveTemplate, copyTemplates, downloadTemplates, importLabel, importTemplates, importStatus, uncertaintyStatus, templateList); root.append(templateSection, copyStatus);
  syncControls = (): void => {
    if (!session.isCurrent()) return;
    for (const node of [copy, copyJson, copyMarkdown, copyScript, copyTemplates]) {
      node.disabled = clipboardBusy || (node === copyScript && (!snapshot || definitionBusy)) || (node === copyTemplates && (library === undefined || templatesBusy));
      node.setAttribute('aria-busy', String(clipboardBusy));
    }
    loadDefinition.disabled = !canReadDefinition || definitionBusy;
    loadDefinition.setAttribute('aria-busy', String(definitionBusy));
    exportStatus.setAttribute('aria-busy', String(definitionBusy));
    downloadScript.disabled = !snapshot || definitionBusy;
    for (const node of [saveTemplate, importTemplates]) node.disabled = templatesBusy || library === undefined || mutationUncertain;
    refreshTemplates.disabled = templatesBusy;
    downloadTemplates.disabled = templatesBusy || library === undefined;
    importStatus.setAttribute('aria-busy', String(templatesBusy));
    for (const { load, remove } of templateRows.values()) { load.disabled = templatesBusy || library === undefined; remove.disabled = load.disabled || mutationUncertain; }
    for (const [node, code, version] of [[tab21, ss21, '2.1'], [tab10, ss10, '1.0'], [tabMove, ssMove, 'move']] as const) {
      node.setAttribute('aria-pressed', String(activeVersion === version)); code.hidden = activeVersion !== version;
    }
  };
  invalidate = (): void => {
    for (const node of root.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement>('button, input, textarea')) node.disabled = true;
    for (const node of root.querySelectorAll('[aria-busy]')) node.setAttribute('aria-busy', 'false');
    root.setAttribute('aria-busy', 'false'); helpers?.setBusy(false);
    setStatus(copyStatus, 'savedSearchPanelStale', 'The page changed. Reopen this tool to capture the current search.', 'warning');
  };
  const refreshLocale = (): void => {
    if (session.scope.signal.aborted) return;
    for (const refresh of localeBindings) refresh();
    for (const [node, value] of messages) { node.textContent = t(value.key, value.fallback); }
    renderTemplateLabels();
    // Preview tables have no inputs/actions; retain the surrounding disclosure,
    // editable snippet, code textareas and every user's draft node.
    renderDefinitionPreview(previewModel);
    const resultsTitle = root.querySelector('[data-testid="saved-search-visible-results-title"]');
    if (resultsTitle) resultsTitle.textContent = t('savedSearchVisibleResultsPreview', 'Preview visible results');
    syncControls();
  };
  session.scope.add(subscribeToLocale(refreshLocale));
  session.scope.add(() => helpers?.setBusy(false));
  refreshLocale();
  if (session.isCurrent()) { void loadNativeDefinition(); void refreshLibrary(); }
  }
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'saved-search-exporter', context });
  },
  renderPanel(container, context, helpers) {
    renderSavedSearchExporterPanel(container, context, helpers);
  },
};

export default entry;
