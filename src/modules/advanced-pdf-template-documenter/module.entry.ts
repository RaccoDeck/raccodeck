import type { FeatureEntry } from '../../core/feature-contract';
import { normalizeText as clean } from '../../core/utils/text';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { installAdvancedPdfRaccoDeck } from './advanced-pdf-power-tools';

export interface PdfTemplateMetadataField {
  id: string;
  label: string;
  value: string;
}

export interface PdfTemplateSummary {
  directives: string[];
  hasPdfRoot: boolean;
  label: string;
  preview: string;
  variables: string[];
}

export interface PdfTemplateWorkbenchReport {
  fields: PdfTemplateMetadataField[];
  generatedAt: string;
  pageTitle: string;
  templates: PdfTemplateSummary[];
  url: string;
}

function readTemplateText(element: HTMLElement): string {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) return element.value;
  return element.textContent ?? '';
}

function looksLikeTemplate(text: string): boolean {
  return /<pdf[\s>]|<#(?:list|if|assign|macro)|\$\{[^}]+}/i.test(text);
}

function labelFor(element: HTMLElement, index: number): string {
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label]');
  return clean(wrapper?.getAttribute('data-nsps-label') || element.getAttribute('name') || element.id) || `template-${index + 1}`;
}

export function collectPdfTemplateSummaries(root: ParentNode = document): PdfTemplateSummary[] {
  const summaries: PdfTemplateSummary[] = [];
  const seen = new Set<string>();

  for (const element of Array.from(root.querySelectorAll<HTMLElement>('textarea, pre, code'))) {
    const text = readTemplateText(element).trim();
    if (text.length < 10 || !looksLikeTemplate(text)) continue;
    const key = text.slice(0, 500);
    if (seen.has(key)) continue;
    seen.add(key);

    summaries.push({
      directives: [...new Set(Array.from(text.matchAll(/<#([a-z_]+)\b/gi)).map((match) => match[1].toLowerCase()))].sort(),
      hasPdfRoot: /<pdf[\s>]/i.test(text),
      label: labelFor(element, summaries.length),
      preview: clean(text.slice(0, 260)),
      variables: [...new Set(Array.from(text.matchAll(/\$\{([^}]+)\}/g)).map((match) => match[1].trim()))].sort(),
    });
  }

  return summaries;
}

export function collectPdfTemplateMetadataFields(root: ParentNode = document): PdfTemplateMetadataField[] {
  const seen = new Set<string>();
  const fields: PdfTemplateMetadataField[] = [];
  for (const field of resolveNetSuiteUiAdapter(root).collectFields()) {
    if (field.fieldKind === 'hidden') continue;
    const id = field.id.toLowerCase();
    const label = clean(field.label);
    const value = clean(field.value);
    if (!label && !value) continue;
    const key = `${id}:${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fields.push({ id, label: label || id, value });
    if (fields.length >= 40) break;
  }
  return fields;
}

export function collectPdfTemplateWorkbenchReport(
  root: ParentNode = document,
  url = location.href,
): PdfTemplateWorkbenchReport {
  return {
    fields: collectPdfTemplateMetadataFields(root),
    generatedAt: new Date().toISOString(),
    pageTitle: clean((root as Document).title || document.title),
    templates: collectPdfTemplateSummaries(root),
    url,
  };
}

export function serializePdfTemplateMarkdown(summaries: PdfTemplateSummary[]): string {
  const escapeCell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  return [
    '# Advanced PDF/template notes',
    '',
    '| Template | PDF root | FreeMarker directives | Variables | Preview |',
    '| --- | --- | --- | --- | --- |',
    ...summaries.map((summary) =>
      `| ${escapeCell(summary.label)} | ${summary.hasPdfRoot ? 'yes' : 'no'} | ${escapeCell(summary.directives.join(', '))} | ${escapeCell(summary.variables.join(', '))} | ${escapeCell(summary.preview)} |`
    ),
  ].join('\n');
}

export function serializePdfTemplateWorkbenchMarkdown(report: PdfTemplateWorkbenchReport): string {
  const escapeCell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const lines = [
    '# Advanced PDF / HTML Template Workbench',
    '',
    `- Page: ${report.pageTitle || '(unknown)'}`,
    `- URL: ${report.url}`,
    `- Visible metadata fields: ${report.fields.length}`,
    `- Visible template blocks: ${report.templates.length}`,
    '',
    '## Visible Metadata Fields',
    '',
    '| Field | Label | Value |',
    '| --- | --- | --- |',
    ...report.fields.map((field) =>
      `| ${escapeCell(field.id)} | ${escapeCell(field.label)} | ${escapeCell(field.value)} |`
    ),
    '',
    '## Template Blocks',
    '',
    serializePdfTemplateMarkdown(report.templates),
    '',
    '> Visible DOM only. This report does not generate previews, save templates, fetch hidden source, or execute NetSuite template actions.',
  ];
  return lines.join('\n');
}

export function renderAdvancedPdfTemplateDocumenterPanel(container: HTMLElement): void {
  const report = collectPdfTemplateWorkbenchReport(document);
  const markdown = serializePdfTemplateWorkbenchMarkdown(report);
  const root = document.createElement('div');
  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.templates.length} ${t('advancedPdfVisibleTemplateBlocks', 'visible template block(s)')} ${t('advancedPdfAnd', 'and')} ${report.fields.length} ${t('advancedPdfVisibleMetadataFields', 'visible metadata field(s)')} ${t('advancedPdfDetected', 'detected')}. ${t('advancedPdfCurrentPageOnly', 'The template is only read from the current page.')}`;
  const copyJson = document.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = t('advancedPdfCopyJson', 'Copy JSON');
  copyJson.addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(report, null, 2)).catch(() => undefined));
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = t('advancedPdfCopyMarkdown', 'Copy Markdown');
  copy.addEventListener('click', () => navigator.clipboard?.writeText(markdown).catch(() => undefined));
  const textarea = document.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = markdown;
  root.append(summary, copyJson, copy, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onEnable() {},
  onDisable() {},
  onPageLoad(context) {
    installAdvancedPdfRaccoDeck(document, context.url, {
      scope: context.scope,
      settings: context.settings,
    });
  },
  onAction(context) {
    if (!document.getElementById('nsp-advanced-pdf-toolbar')) {
      installAdvancedPdfRaccoDeck(document, context.url, {
        scope: context.scope,
        settings: context.settings,
      });
    }
    openWorkbench({ initialFeatureId: 'advanced-pdf-template-documenter', context });
  },
  renderPanel(container) {
    renderAdvancedPdfTemplateDocumenterPanel(container);
  },
};

export default entry;
