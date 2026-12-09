import { escapeCsv as csvEscape, escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { getDocumentForRoot as documentForRoot } from '../../core/dom/document';
import { getFirstVisibleText } from '../../core/dom/visible';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { collectRelevantDomTables, getVisibleTableCaption, getVisibleTableHeaders, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton, appendMetric } from '../../core/ui-kit/content';

export const BUNDLE_SUITEAPP_FIELD_LIMIT = 100;
export const BUNDLE_SUITEAPP_ACTION_LIMIT = 100;
export const BUNDLE_SUITEAPP_ACTION_SCAN_LIMIT = 2_000;
export const BUNDLE_SUITEAPP_CARD_LIMIT = 500;
export const BUNDLE_SUITEAPP_CARD_SCAN_LIMIT = 1_000;
export const BUNDLE_SUITEAPP_TABLE_LIMIT = 50;
export const BUNDLE_SUITEAPP_TABLE_SCAN_LIMIT = 200;
export const BUNDLE_SUITEAPP_ROW_LIMIT = 5_000;
export const BUNDLE_SUITEAPP_VALUE_LENGTH_LIMIT = 2_000;

export type BundleSuiteAppPageKind =
  | 'bundle-detail'
  | 'control-center'
  | 'installed-bundles'
  | 'marketplace'
  | 'unsupported';

export interface BundleSuiteAppMetadataField {
  id: string;
  label: string;
  value: string;
}

export interface BundleSuiteAppVisibleAction {
  disabled: boolean;
  kind: 'install' | 'status' | 'uninstall' | 'update';
  label: string;
}

export interface BundleSuiteAppCard {
  id: string;
  name: string;
  publisher: string;
  status: string;
  version: string;
}

export interface BundleSuiteAppInventoryReport {
  actionLimit: number;
  actions: BundleSuiteAppVisibleAction[];
  capturedActionCount: number;
  capturedCardCount: number;
  capturedFieldCount: number;
  capturedRowCount: number;
  cardLimit: number;
  cards: BundleSuiteAppCard[];
  fieldLimit: number;
  isLikelyBundleSuiteAppPage: boolean;
  metadataFields: BundleSuiteAppMetadataField[];
  pageKind: BundleSuiteAppPageKind;
  rowLimit: number;
  tableLimit: number;
  tables: DomTableSnapshot[];
  totalRelevantActionCount: number;
  totalRelevantCardCount: number;
  totalRelevantFieldCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
}

const metadataPattern = /\b(bundle|suiteapp|application|version|managed|installed|install|publisher|vendor|owner|status|update|release|availability|id|name)\b/i;
const actionPattern = /\b(install|installed|update|upgrade|uninstall|managed|status)\b/i;
const tablePattern = /\b(bundle|suiteapp|application|version|managed|installed|upgrade|update|status|control center|publisher|vendor)\b/i;
const sensitivePattern = /(password|secret|token|credential|private.?key|certificate|signature|csrf)/i;

const sanitizeBundleSuiteAppValue = createVisibleTextSanitizer({ limit: BUNDLE_SUITEAPP_VALUE_LENGTH_LIMIT });

function visibleText(element: HTMLElement | null | undefined): string {
  if (!element) return '';
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    'script, style, noscript, template, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]',
  ).forEach((node) => node.remove());
  return sanitizeBundleSuiteAppValue(clone.textContent);
}

function classifyAction(label: string): BundleSuiteAppVisibleAction['kind'] | undefined {
  if (/\buninstall\b/i.test(label)) return 'uninstall';
  if (/\b(update|upgrade)\b/i.test(label)) return 'update';
  if (/\binstall(ed)?\b/i.test(label)) return 'install';
  if (/\b(managed|status)\b/i.test(label)) return 'status';
  return undefined;
}

function isVisibleElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    if (current.matches('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]')) return false;
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(current.getAttribute('style') ?? '')) return false;
    if (current.id || current.classList.length > 0) {
      const style = current.ownerDocument.defaultView?.getComputedStyle(current);
      if (style?.display === 'none' || style?.visibility === 'hidden') return false;
    }
  }
  return true;
}

const visiblePageHeading = (root: ParentNode): string =>
  getFirstVisibleText(root, 'h1, h2, .uir-page-title-firstline, .pt_title', isVisibleElement, visibleText);

export function detectBundleSuiteAppPageKind(
  root: ParentNode,
  url: string,
): BundleSuiteAppPageKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unsupported';
  }
  if (parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) return 'unsupported';

  const path = parsed.pathname.toLowerCase();
  if (path.endsWith('/app/bundler/installedbundles.nl')) return 'installed-bundles';
  if (path.startsWith('/app/bundler/')) return 'bundle-detail';
  if (path.endsWith('/suiteapp/ui/marketplace.nl')) return 'marketplace';
  if (path.endsWith('/suiteapp/ui/controlcenter.nl')) return 'control-center';

  const doc = documentForRoot(root);
  const titleAndHeading = `${cleanText(doc?.title)} ${visiblePageHeading(root)}`;
  if (/\bsuiteapp marketplace\b/i.test(titleAndHeading)) return 'marketplace';
  if (/\bsuiteapp control center\b/i.test(titleAndHeading)) return 'control-center';
  if (/\binstalled bundles?\b/i.test(titleAndHeading)) return 'installed-bundles';
  if (/\b(bundle details?|bundle installation|bundle builder|suiteapp details?)\b/i.test(titleAndHeading)) {
    return 'bundle-detail';
  }
  return 'unsupported';
}

function isDisabledElement(element: HTMLElement): boolean {
  if (element.getAttribute('aria-disabled') === 'true') return true;
  if (
    element instanceof HTMLButtonElement ||
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return element.disabled;
  }
  return false;
}

function controlLabel(element: HTMLElement): string {
  const inputValue = element instanceof HTMLInputElement ? element.value : '';
  return sanitizeBundleSuiteAppValue(
    inputValue ||
      element.textContent ||
      element.getAttribute('aria-label') ||
      element.getAttribute('title') ||
      element.getAttribute('value'),
  );
}

function collectMetadata(root: ParentNode): BundleSuiteAppMetadataField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => field.fieldKind !== 'hidden')
    .filter((field) => isVisibleElement(field.labelElement) && (!field.valueElement || isVisibleElement(field.valueElement)))
    .filter((field) => metadataPattern.test(`${field.id} ${field.label}`))
    .filter((field) => !sensitivePattern.test(`${field.id} ${field.label}`))
    .map((field) => ({
      id: cleanText(field.id),
      label: cleanText(field.label),
      value: sanitizeBundleSuiteAppValue(field.value),
    }))
    .filter((field) => field.label || field.value)
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
}

export function collectBundleSuiteAppMetadataFields(root: ParentNode = document): BundleSuiteAppMetadataField[] {
  return collectMetadata(root).slice(0, BUNDLE_SUITEAPP_FIELD_LIMIT);
}

function collectActions(root: ParentNode): { actions: BundleSuiteAppVisibleAction[]; truncated: boolean } {
  const seen = new Set<string>();
  const actions: BundleSuiteAppVisibleAction[] = [];
  const allControls = Array.from(root.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="submit"], a[role="button"], a.uir-button, .uir-button'));
  const controls = allControls.slice(0, BUNDLE_SUITEAPP_ACTION_SCAN_LIMIT);
  for (const control of controls) {
    if (!isVisibleElement(control)) continue;
    const label = controlLabel(control);
    if (!label || sensitivePattern.test(label) || !actionPattern.test(label)) continue;
    const kind = classifyAction(label);
    if (!kind) continue;
    const disabled = isDisabledElement(control);
    const key = `${kind}:${label.toLocaleLowerCase('en-US')}:${disabled}`;
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push({
      disabled,
      kind,
      label,
    });
  }
  return { actions, truncated: allControls.length > BUNDLE_SUITEAPP_ACTION_SCAN_LIMIT };
}

export function collectBundleSuiteAppVisibleActions(root: ParentNode = document): BundleSuiteAppVisibleAction[] {
  return collectActions(root).actions.slice(0, BUNDLE_SUITEAPP_ACTION_LIMIT);
}

function firstVisibleText(card: HTMLElement, selectors: string[]): string {
  for (const selector of selectors) {
    const candidate = card.querySelector<HTMLElement>(selector);
    if (!candidate || !isVisibleElement(candidate)) continue;
    const text = visibleText(candidate);
    if (text) return text;
  }
  return '';
}

function collectCards(root: ParentNode): {
  cards: BundleSuiteAppCard[];
  truncated: boolean;
} {
  const seen = new Set<string>();
  const cards: BundleSuiteAppCard[] = [];
  const allCandidates = Array.from(
    root.querySelectorAll<HTMLElement>('[data-widget="Card"], article, [role="listitem"], [data-testid*="card" i]'),
  );
  const candidates = allCandidates.slice(0, BUNDLE_SUITEAPP_CARD_SCAN_LIMIT);

  for (const card of candidates) {
    if (!isVisibleElement(card)) continue;

    const name = firstVisibleText(card, [
      '[class*="card__content__title" i]',
      '[data-card-title]',
      '[role="heading"]',
      'h2',
      'h3',
      '[class*="title" i]',
    ]);
    if (!name || sensitivePattern.test(name)) continue;

    const publisher = firstVisibleText(card, [
      '[class*="card__content__text" i]',
      '[data-card-subtitle]',
      '[class*="publisher" i]',
      '[class*="vendor" i]',
      '[class*="provider" i]',
    ]);
    const status = sanitizeBundleSuiteAppValue(card.getAttribute('data-status')) || firstVisibleText(card, ['[class*="status" i]']);
    const version = sanitizeBundleSuiteAppValue(card.getAttribute('data-version')) || firstVisibleText(card, ['[class*="version" i]']);
    const id = sanitizeBundleSuiteAppValue(
      card.getAttribute('data-id') || card.getAttribute('data-bundle-id') || card.getAttribute('data-suiteapp-id'),
    );
    const key = [id, name, publisher, version, status].join('\u0000').toLocaleLowerCase('en-US');
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({ id, name, publisher, status, version });
  }

  return {
    cards,
    truncated: allCandidates.length > BUNDLE_SUITEAPP_CARD_SCAN_LIMIT,
  };
}

export function collectBundleSuiteAppCards(root: ParentNode = document): BundleSuiteAppCard[] {
  return collectCards(root).cards.slice(0, BUNDLE_SUITEAPP_CARD_LIMIT);
}

const tableCaption = (table: HTMLTableElement, index: number): string => getVisibleTableCaption(table, index, sanitizeBundleSuiteAppValue);
const tableHeaders = (table: HTMLTableElement) => getVisibleTableHeaders(table, isVisibleElement, visibleText);

function hasValueAtLimit(
  fields: readonly BundleSuiteAppMetadataField[],
  actions: readonly BundleSuiteAppVisibleAction[],
  cards: readonly BundleSuiteAppCard[],
  tables: readonly DomTableSnapshot[],
): boolean {
  const values = [
    ...fields.flatMap((field) => [field.label, field.value]),
    ...actions.map((action) => action.label),
    ...cards.flatMap((card) => [card.id, card.name, card.publisher, card.version, card.status]),
    ...tables.flatMap((table) => [table.caption, ...table.headers, ...table.rows.flat()]),
  ];
  return values.some((value) => value.length >= BUNDLE_SUITEAPP_VALUE_LENGTH_LIMIT);
}

export function buildBundleSuiteAppInventoryReport(root: ParentNode = document, url = location.href): BundleSuiteAppInventoryReport {
  const pageKind = detectBundleSuiteAppPageKind(root, url);
  const likely = pageKind !== 'unsupported';
  const relevantFields = likely ? collectMetadata(root) : [];
  const actionCollection = likely ? collectActions(root) : { actions: [], truncated: false };
  const cardCollection = likely ? collectCards(root) : { cards: [], truncated: false };
  const tableCollection = likely
    ? collectRelevantDomTables(root, {
      tableScanLimit: BUNDLE_SUITEAPP_TABLE_SCAN_LIMIT,
      tableLimit: BUNDLE_SUITEAPP_TABLE_LIMIT,
      rowLimit: BUNDLE_SUITEAPP_ROW_LIMIT,
      isVisible: isVisibleElement,
      visibleText,
      getCaption: tableCaption,
      getHeaders: tableHeaders,
      isRelevant: (caption, headers) => tablePattern.test([caption, ...headers].join(' ')),
      retainHeader: (header) => !sensitivePattern.test(header),
    })
    : { tables: [], totalRelevantRowCount: 0, totalRelevantTableCount: 0, truncated: false };
  const metadataFields = relevantFields.slice(0, BUNDLE_SUITEAPP_FIELD_LIMIT);
  const actions = actionCollection.actions.slice(0, BUNDLE_SUITEAPP_ACTION_LIMIT);
  const cards = cardCollection.cards.slice(0, BUNDLE_SUITEAPP_CARD_LIMIT);
  const capturedRowCount = tableCollection.tables.reduce((count, table) => count + table.rows.length, 0);

  return {
    actionLimit: BUNDLE_SUITEAPP_ACTION_LIMIT,
    actions,
    capturedActionCount: actions.length,
    capturedCardCount: cards.length,
    capturedFieldCount: metadataFields.length,
    capturedRowCount,
    cardLimit: BUNDLE_SUITEAPP_CARD_LIMIT,
    cards,
    fieldLimit: BUNDLE_SUITEAPP_FIELD_LIMIT,
    isLikelyBundleSuiteAppPage: likely,
    metadataFields,
    pageKind,
    rowLimit: BUNDLE_SUITEAPP_ROW_LIMIT,
    tableLimit: BUNDLE_SUITEAPP_TABLE_LIMIT,
    tables: tableCollection.tables,
    totalRelevantActionCount: actionCollection.actions.length,
    totalRelevantCardCount: cardCollection.cards.length,
    totalRelevantFieldCount: relevantFields.length,
    totalRelevantRowCount: tableCollection.totalRelevantRowCount,
    totalRelevantTableCount: tableCollection.totalRelevantTableCount,
    truncated:
      cardCollection.truncated ||
      cardCollection.cards.length > BUNDLE_SUITEAPP_CARD_LIMIT ||
      actionCollection.truncated ||
      tableCollection.truncated ||
      relevantFields.length > BUNDLE_SUITEAPP_FIELD_LIMIT ||
      actionCollection.actions.length > BUNDLE_SUITEAPP_ACTION_LIMIT ||
      hasValueAtLimit(metadataFields, actions, cards, tableCollection.tables),
    url: sanitizeNetSuiteUrl(url),
    valueLengthLimit: BUNDLE_SUITEAPP_VALUE_LENGTH_LIMIT,
  };
}

function renderMetadataTable(fields: BundleSuiteAppMetadataField[]): string {
  if (fields.length === 0) return '_No visible bundle/SuiteApp metadata fields detected._';
  return [
    '| Field | ID | Value |',
    '| --- | --- | --- |',
    ...fields.map((field) => `| ${escapeMarkdown(field.label)} | \`${escapeMarkdown(field.id)}\` | ${escapeMarkdown(field.value)} |`),
  ].join('\n');
}

function renderActionTable(actions: BundleSuiteAppVisibleAction[]): string {
  if (actions.length === 0) return '_No visible install/update/status controls detected._';
  return [
    '| Control | Kind | State |',
    '| --- | --- | --- |',
    ...actions.map((action) => `| ${escapeMarkdown(action.label)} | ${action.kind} | ${action.disabled ? 'disabled' : 'visible'} |`),
  ].join('\n');
}

function renderCardTable(cards: BundleSuiteAppCard[]): string {
  if (cards.length === 0) return '_No visible SuiteApp cards detected._';
  return [
    '| SuiteApp | ID | Publisher | Version | Status |',
    '| --- | --- | --- | --- | --- |',
    ...cards.map((card) =>
      `| ${escapeMarkdown(card.name)} | ${escapeMarkdown(card.id)} | ${escapeMarkdown(card.publisher)} | ${escapeMarkdown(card.version)} | ${escapeMarkdown(card.status || 'visible')} |`,
    ),
  ].join('\n');
}

export function serializeBundleSuiteAppInventoryMarkdown(report: BundleSuiteAppInventoryReport): string {
  return [
    '# NetSuite bundle and SuiteApp inventory',
    '',
    `Source: ${report.url}`,
    `Page kind: ${report.pageKind}`,
    `Likely bundle/SuiteApp page: ${report.isLikelyBundleSuiteAppPage ? 'yes' : 'no'}`,
    `Metadata fields: ${report.capturedFieldCount}/${report.totalRelevantFieldCount}`,
    `Visible controls: ${report.capturedActionCount}/${report.totalRelevantActionCount}`,
    `SuiteApp cards: ${report.capturedCardCount}/${report.totalRelevantCardCount}`,
    `Inventory tables: ${report.tables.length}/${report.totalRelevantTableCount}`,
    `Inventory rows: ${report.capturedRowCount}/${report.totalRelevantRowCount}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Visible metadata',
    '',
    renderMetadataTable(report.metadataFields),
    '',
    '## Visible native controls',
    '',
    renderActionTable(report.actions),
    '',
    '## Visible SuiteApp cards',
    '',
    renderCardTable(report.cards),
    '',
    '## Visible inventory tables',
    '',
    report.tables.length ? report.tables.map(serializeTableToMarkdown).join('\n\n') : '_No visible bundle/SuiteApp inventory tables detected._',
  ].join('\n\n');
}

export function serializeBundleSuiteAppInventoryCsv(
  report: Pick<BundleSuiteAppInventoryReport, 'actions' | 'cards' | 'metadataFields' | 'tables'>,
): string {
  const headers = ['source', 'section', 'row', 'id', 'name', 'publisher', 'version', 'status', 'label', 'value', 'cellsJson'];
  const rows: Array<Array<string | number>> = [];
  report.metadataFields.forEach((field, index) => rows.push([
    'metadata', 'Visible metadata', index + 1, field.id, '', '', '', '', field.label, field.value, '',
  ]));
  report.actions.forEach((action, index) => rows.push([
    'control', 'Visible native controls', index + 1, '', action.label, '', '', action.disabled ? 'disabled' : 'visible', action.kind, '', '',
  ]));
  report.cards.forEach((card, index) => rows.push([
    'card', 'Visible SuiteApp cards', index + 1, card.id, card.name, card.publisher, card.version, card.status || 'visible', '', '', '',
  ]));
  report.tables.forEach((table) => table.rows.forEach((row, index) => rows.push([
    'table', table.caption, index + 1, '', '', '', '', '', '', '',
    JSON.stringify(Object.fromEntries(table.headers.map((header, cellIndex) => [header, row[cellIndex] ?? '']))),
  ])));
  return [headers.join(','), ...rows.map((row) => row.map(csvEscape).join(','))].join('\n');
}

export function renderBundleSuiteAppInventoryPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const report = buildBundleSuiteAppInventoryReport(target.contentDocument, target.expectedUrl);
  const root = document.createElement('div');

  if (!report.isLikelyBundleSuiteAppPage) {
    appendMetric(root, 'Bundle/SuiteApp page', 'Not detected. Open a NetSuite installed bundle, bundle detail, Marketplace, or Control Center page.');
    container.textContent = '';
    container.append(root);
    return;
  }

  appendMetric(root, 'Page kind', report.pageKind);
  appendMetric(root, 'Metadata fields', `${report.capturedFieldCount}/${report.totalRelevantFieldCount}`);
  appendMetric(root, 'Visible controls', `${report.capturedActionCount}/${report.totalRelevantActionCount}`);
  appendMetric(root, 'SuiteApp cards', `${report.capturedCardCount}/${report.totalRelevantCardCount}`);
  appendMetric(root, 'Inventory tables', `${report.tables.length}/${report.totalRelevantTableCount}`);
  appendMetric(root, 'Inventory rows', `${report.capturedRowCount}/${report.totalRelevantRowCount}`);
  if (report.truncated) {
    appendMetric(
      root,
      'Capture warning',
      `Visible export is bounded to ${report.fieldLimit} fields, ${report.actionLimit} controls, ${report.cardLimit} cards, ${report.tableLimit} tables, ${report.rowLimit} rows, and ${report.valueLengthLimit} characters per value.`,
    );
  }

  const toolbar = document.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeBundleSuiteAppInventoryMarkdown(report));
  appendCopyButton(toolbar, 'Copy CSV', () => serializeBundleSuiteAppInventoryCsv(report));

  const textarea = document.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = serializeBundleSuiteAppInventoryMarkdown(report);
  root.append(toolbar, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'bundle-suiteapp-inventory', context });
  },
  renderPanel(container, context) {
    renderBundleSuiteAppInventoryPanel(container, context);
  },
};

export default entry;
