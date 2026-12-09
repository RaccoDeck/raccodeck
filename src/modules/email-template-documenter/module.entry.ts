import { escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { isComputedVisible } from '../../core/dom/visible';
import type { FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface EmailTemplateBlock {
  directives: string[];
  kind: 'body' | 'fragment' | 'subject';
  label: string;
  links: string[];
  mergeFields: string[];
  preview: string;
  variables: string[];
}

export interface EmailTemplateReport {
  blocks: EmailTemplateBlock[];
  totalDirectives: number;
  totalLinks: number;
  totalMergeFields: number;
  totalVariables: number;
  url: string;
}

function isTextControl(element: HTMLElement): element is HTMLInputElement | HTMLTextAreaElement {
  return element.tagName === 'TEXTAREA' || element.tagName === 'INPUT';
}

function readElementText(element: HTMLElement): string {
  if (isTextControl(element)) return element.value;
  return element.textContent ?? '';
}

function labelFor(element: HTMLElement, index: number): string {
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label]');
  return (
    cleanText(
      wrapper?.getAttribute('data-nsps-label') ??
        wrapper?.querySelector<HTMLElement>('[data-nsps-type="label"], .uir-label-span, label, [id$="_fs_lbl"]')?.textContent ??
        element.getAttribute('aria-label') ??
        element.getAttribute('name') ??
        element.id,
    ) || `template-block-${index + 1}`
  );
}

function inferKind(label: string, element: HTMLElement, text: string): EmailTemplateBlock['kind'] {
  const haystack = `${label} ${element.id} ${element.getAttribute('name') ?? ''}`.toLowerCase();
  if (/subject|title/.test(haystack) && text.length < 500) return 'subject';
  if (/body|message|content|template|html|editor/.test(haystack)) return 'body';
  return text.includes('<html') || text.includes('<body') ? 'body' : 'fragment';
}

function looksLikeEmailTemplate(text: string, label: string, element: HTMLElement): boolean {
  if (text.length < 3) return false;
  if (/\$\{[^}]+}|<#(?:if|list|assign|include|macro|compress)|\{\s*[a-z0-9_.]+\s*}/i.test(text)) return true;
  const haystack = `${label} ${element.id} ${element.getAttribute('name') ?? ''}`.toLowerCase();
  return /email|mail|subject|message|template|content/.test(haystack) && text.length >= 8;
}

function uniqueMatches(text: string, pattern: RegExp, mapper: (match: RegExpMatchArray) => string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(pattern), mapper).map((value) => cleanText(value)).filter(Boolean))).sort();
}

function extractLinks(text: string): string[] {
  return uniqueMatches(text, /https?:\/\/[^\s"'<>]+/gi, (match) => match[0]);
}

function extractVariables(text: string): string[] {
  return uniqueMatches(text, /\$\{([^}]+)}/g, (match) => match[1].trim());
}

function extractDirectives(text: string): string[] {
  return uniqueMatches(text, /<#\/?\s*([a-z_]+)\b/gi, (match) => match[1].toLowerCase());
}

function extractMergeFields(text: string): string[] {
  return uniqueMatches(text, /(^|[^\$])\{\s*([a-z][a-z0-9_.]*)\s*}/gi, (match) => match[2].trim());
}

export function collectEmailTemplateReport(root: ParentNode = document, url = location.href): EmailTemplateReport {
  const blocks: EmailTemplateBlock[] = [];
  const seen = new Set<string>();

  for (const element of Array.from(root.querySelectorAll<HTMLElement>('textarea, input[type="text"], pre, code, [contenteditable="true"]'))) {
    if (!isComputedVisible(element)) continue;
    const text = readElementText(element).trim();
    const label = labelFor(element, blocks.length);
    if (!looksLikeEmailTemplate(text, label, element)) continue;
    const key = `${label}\u0000${text.slice(0, 1000)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    blocks.push({
      directives: extractDirectives(text),
      kind: inferKind(label, element, text),
      label,
      links: extractLinks(text),
      mergeFields: extractMergeFields(text),
      preview: cleanText(text.slice(0, 260)),
      variables: extractVariables(text),
    });
  }

  return {
    blocks,
    totalDirectives: new Set(blocks.flatMap((block) => block.directives)).size,
    totalLinks: new Set(blocks.flatMap((block) => block.links)).size,
    totalMergeFields: new Set(blocks.flatMap((block) => block.mergeFields)).size,
    totalVariables: new Set(blocks.flatMap((block) => block.variables)).size,
    url,
  };
}

export function serializeEmailTemplateReportToMarkdown(report: EmailTemplateReport): string {
  const rows = report.blocks.map((block) =>
    `| ${escapeMarkdown(block.label)} | ${block.kind} | ${escapeMarkdown(block.variables.join(', '))} | ${escapeMarkdown(block.mergeFields.join(', '))} | ${escapeMarkdown(block.directives.join(', '))} | ${block.links.length} | ${escapeMarkdown(block.preview)} |`,
  );
  return [
    '# Email template documentation',
    '',
    `Source: ${report.url}`,
    `Blocks: ${report.blocks.length}`,
    `FreeMarker variables: ${report.totalVariables}`,
    `Legacy merge fields: ${report.totalMergeFields}`,
    `Directives: ${report.totalDirectives}`,
    `Links: ${report.totalLinks}`,
    '',
    '| Block | Kind | FreeMarker variables | Legacy merge fields | Directives | Links | Preview |',
    '| --- | --- | --- | --- | --- | ---: | --- |',
    ...rows,
  ].join('\n');
}

function renderTemplateBlock(block: EmailTemplateBlock, ownerDocument: Document): HTMLElement {
  const card = ownerDocument.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '6px';
  card.style.padding = '10px';

  const title = ownerDocument.createElement('strong');
  title.textContent = `${block.label} (${block.kind})`;
  const meta = ownerDocument.createElement('span');
  meta.className = 'muted';
  meta.textContent = `${block.variables.length} variables | ${block.mergeFields.length} merge fields | ${block.directives.length} directives | ${block.links.length} links`;
  const preview = ownerDocument.createElement('code');
  preview.textContent = block.preview;
  preview.style.whiteSpace = 'normal';
  card.append(title, meta, preview);
  return card;
}

export function renderEmailTemplateDocumenterPanel(
  container: HTMLElement,
  rootNode: ParentNode = document,
  url = location.href,
): void {
  const report = collectEmailTemplateReport(rootNode, url);
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.blocks.length} visible email template block(s) detected. This module only reads currently visible subject/body/template text.`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2), report.blocks.length === 0);
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeEmailTemplateReportToMarkdown(report), report.blocks.length === 0);

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  for (const block of report.blocks) list.append(renderTemplateBlock(block, ownerDocument));

  root.append(summary, toolbar, list);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'email-template-documenter', context });
  },
  renderPanel(container, context) {
    renderEmailTemplateDocumenterPanel(
      container,
      context.uiAdapter?.contentDocument ?? document,
      context.url || location.href,
    );
  },
};

export default entry;
