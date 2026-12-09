import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import type { NetSuiteFieldKind } from '../../core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { collectDomTables, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

const CONFIG_PAGE_HINTS = [
  'accounting preferences',
  'company information',
  'configuration',
  'enable features',
  'feature preferences',
  'preferences',
  'set preferences',
  'setup',
];

const HELP_ATTRIBUTE_NAMES = ['title', 'aria-label', 'data-original-title', 'data-tooltip', 'data-help'] as const;
const GENERIC_HELP_TEXT = /^(field help|help|more information|\?|show help|click for help)$/i;

export interface ConfigPageField {
  fieldKind: NetSuiteFieldKind;
  helpText: string;
  id: string;
  label: string;
  section: string;
  uiMode: string;
  value: string;
}

export interface ConfigPageSnapshot {
  capturedAt: string;
  context: NetSuiteUrlContext;
  fields: ConfigPageField[];
  isLikelyConfigPage: boolean;
  tables: DomTableSnapshot[];
  title: string;
  url: string;
}

function markdownTable(headers: string[], rows: string[][]): string {
  return [
    `| ${headers.map(escapeMarkdown).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${headers.map((_, index) => escapeMarkdown(row[index] ?? '')).join(' | ')} |`),
  ].join('\n');
}

function getPageTitle(root: ParentNode): string {
  const doc = getDocument(root);
  return cleanText(
    doc.querySelector('h1, .uir-page-title-firstline, .pt_title')?.textContent ||
      doc.title ||
      doc.querySelector('.uir-record-type')?.textContent,
  ) || 'NetSuite configuration page';
}

function isLikelyConfigPage(root: ParentNode, url: string): boolean {
  const doc = getDocument(root);
  const haystack = [
    url,
    doc.title,
    ...Array.from(root.querySelectorAll<HTMLElement>('h1, h2, .uir-page-title-firstline, .uir-record-type'))
      .map((element) => cleanText(element.textContent)),
  ].join(' ').toLowerCase();

  return CONFIG_PAGE_HINTS.some((hint) => haystack.includes(hint));
}

function addHelpCandidate(values: Set<string>, value: string | null | undefined): void {
  const text = cleanText(value);
  if (!text || GENERIC_HELP_TEXT.test(text)) return;
  values.add(text);
}

function collectHelpText(labelElement: HTMLElement): string {
  const values = new Set<string>();
  const helpRoot = labelElement.closest<HTMLElement>('.uir-label, .uir-field-wrapper, tr, td') ?? labelElement;
  const candidates = [labelElement, ...Array.from(helpRoot.querySelectorAll<HTMLElement>('[title], [aria-label], [data-original-title], [data-tooltip], [data-help]'))];

  for (const candidate of candidates) {
    for (const attribute of HELP_ATTRIBUTE_NAMES) {
      addHelpCandidate(values, candidate.getAttribute(attribute));
    }
  }

  return [...values].join(' ');
}

function matchesSectionHeading(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (/^H[1-6]$/i.test(element.tagName)) return true;
  return element.matches('.uir-field-group-title, .uir-list-header-td, .uir-machine-headerrow, .listheader, [data-nsp-config-section]');
}

function findPreviousSectionHeading(element: HTMLElement): string {
  let current: HTMLElement | null = element;
  while (current && current !== current.ownerDocument.body) {
    const fieldset = current.closest('fieldset');
    if (fieldset instanceof HTMLFieldSetElement) {
      const legend = cleanText(fieldset.querySelector('legend')?.textContent);
      if (legend) return legend;
    }

    let previous = current.previousElementSibling;
    let guard = 0;
    while (previous && guard < 8) {
      if (matchesSectionHeading(previous)) {
        const text = cleanText(previous.textContent);
        if (text) return text;
      }
      previous = previous.previousElementSibling;
      guard += 1;
    }

    current = current.parentElement;
  }

  return '';
}

function collectConfigFields(root: ParentNode): ConfigPageField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => field.fieldKind !== 'hidden')
    .map((field) => ({
      fieldKind: field.fieldKind,
      helpText: collectHelpText(field.labelElement),
      id: field.id,
      label: field.label,
      section: findPreviousSectionHeading(field.labelElement),
      uiMode: field.uiMode,
      value: field.value,
    }));
}

export function buildConfigPageSnapshot(
  root: ParentNode = document,
  url = location.href,
  capturedAt = new Date().toISOString(),
): ConfigPageSnapshot {
  return {
    capturedAt,
    context: getNetSuiteUrlContext(url, root),
    fields: collectConfigFields(root),
    isLikelyConfigPage: isLikelyConfigPage(root, url),
    tables: collectDomTables(root).slice(0, 20),
    title: getPageTitle(root),
    url,
  };
}

export function serializeConfigPageSnapshotToMarkdown(snapshot: ConfigPageSnapshot): string {
  const fieldRows = snapshot.fields.map((field) => [
    field.section,
    field.id,
    field.label,
    field.value,
    field.helpText,
  ]);

  return [
    `# ${snapshot.title}`,
    '',
    `Source: ${snapshot.url}`,
    `Captured: ${snapshot.capturedAt}`,
    `Likely configuration page: ${snapshot.isLikelyConfigPage ? 'yes' : 'no'}`,
    `Context: ${snapshot.context.pageType} / ${snapshot.context.uiMode} / ${snapshot.context.environment}`,
    `Fields: ${snapshot.fields.length}`,
    `Tables: ${snapshot.tables.length}`,
    '',
    '## Fields',
    '',
    fieldRows.length
      ? markdownTable(['Section', 'ID', 'Label', 'Value', 'Help'], fieldRows)
      : '_No visible configuration fields detected._',
    '',
    '## Tables',
    '',
    snapshot.tables.length ? snapshot.tables.map(serializeTableToMarkdown).join('\n\n') : '_No visible tables detected._',
  ].join('\n');
}

function buildConfigExportFilename(snapshot: ConfigPageSnapshot, extension: 'json' | 'md'): string {
  return buildExportFilename(
    ['netsuite', 'config-page', snapshot.context.pageType, snapshot.title, `${snapshot.fields.length}-fields`],
    extension,
    'netsuite-config-page',
  );
}

function appendActionButton(parent: HTMLElement, label: string, onClick: () => void): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', onClick);
  parent.append(button);
}

function renderSummary(snapshot: ConfigPageSnapshot): HTMLElement {
  const list = document.createElement('dl');
  list.style.display = 'grid';
  list.style.gap = '8px';
  list.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';

  for (const [label, value] of [
    [t('configPageExporterFieldsLabel', 'Fields'), snapshot.fields.length],
    [t('configPageExporterTablesLabel', 'Tables'), snapshot.tables.length],
    [
      t('configPageExporterConfigPageLabel', 'Config page'),
      snapshot.isLikelyConfigPage ? t('configPageExporterYes', 'yes') : t('configPageExporterCheck', 'check'),
    ],
  ] as const) {
    const item = document.createElement('div');
    item.style.border = '1px solid #d8dee9';
    item.style.borderRadius = '6px';
    item.style.padding = '8px';
    const term = document.createElement('dt');
    term.className = 'muted';
    term.textContent = String(label);
    const description = document.createElement('dd');
    description.style.fontSize = '18px';
    description.style.fontWeight = '700';
    description.style.margin = '2px 0 0';
    description.textContent = String(value);
    item.append(term, description);
    list.append(item);
  }

  return list;
}

function renderFieldsTable(snapshot: ConfigPageSnapshot): HTMLElement {
  const { table, body } = createDataTable(
    [
      t('configPageExporterSectionHeader', 'Section'),
      t('configPageExporterFieldIdHeader', 'Field ID'),
      t('configPageExporterLabelHeader', 'Label'),
      t('configPageExporterValueHeader', 'Value'),
      t('configPageExporterHelpHeader', 'Help'),
    ],
    {
      caption: t('configPageExporterFieldCaption', 'Visible configuration fields'),
    },
  );

  for (const field of snapshot.fields.slice(0, 80)) {
    const row = document.createElement('tr');
    for (const value of [field.section, field.id, field.label, field.value, field.helpText]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }

  if (!snapshot.fields.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 5;
    cell.textContent = t('configPageExporterNoFields', 'No visible configuration fields detected.');
    row.append(cell);
    body.append(row);
  }

  return table;
}

export function renderConfigPageExporterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const snapshot = buildConfigPageSnapshot(target.contentDocument, target.expectedUrl);
  const json = JSON.stringify(snapshot, null, 2);
  const markdown = serializeConfigPageSnapshotToMarkdown(snapshot);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = t(
    'configPageExporterSummary',
    'Export visible configuration fields, help hints, and tables from the current NetSuite page without changing values.',
  );

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  appendActionButton(toolbar, t('configPageExporterCopyJson', 'Copy JSON'), () => navigator.clipboard?.writeText(json).catch(() => undefined));
  appendActionButton(toolbar, t('configPageExporterCopyMarkdown', 'Copy Markdown'), () => navigator.clipboard?.writeText(markdown).catch(() => undefined));
  appendActionButton(toolbar, t('configPageExporterDownloadJson', 'Download JSON'), () =>
    downloadTextFile(buildConfigExportFilename(snapshot, 'json'), json, 'application/json;charset=utf-8'),
  );
  appendActionButton(toolbar, t('configPageExporterDownloadMarkdown', 'Download Markdown'), () =>
    downloadTextFile(buildConfigExportFilename(snapshot, 'md'), markdown, 'text/markdown;charset=utf-8'),
  );

  root.append(summary, toolbar, renderSummary(snapshot), renderFieldsTable(snapshot));
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'config-page-exporter', context });
  },
  renderPanel(container, context) {
    renderConfigPageExporterPanel(container, context);
  },
};

export default entry;
