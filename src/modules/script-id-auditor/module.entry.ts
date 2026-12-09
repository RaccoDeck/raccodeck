import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { escapeCsv as csvEscape, escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { appendCopyButton } from '../../core/ui-kit/content';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const SCRIPT_ID_NODE_LIMIT = 20_000;
export const SCRIPT_ID_OCCURRENCE_LIMIT = 5_000;
export const SCRIPT_ID_VALUE_LENGTH_LIMIT = 10_000;
export const SCRIPT_ID_RENDER_LIMIT = 100;

export type ScriptIdSource = 'attribute' | 'field-wrapper' | 'link' | 'text' | 'url-parameter';

export interface ScriptIdOccurrence {
  attribute?: string;
  context: string;
  href?: string;
  id: string;
  nodeIndex: number;
  prefix: string;
  source: ScriptIdSource;
}

export interface ScriptIdGroup {
  count: number;
  ids: string[];
  prefix: string;
}

export interface ScriptIdAuditReport {
  capturedOccurrenceCount: number;
  duplicateIds: string[];
  groups: ScriptIdGroup[];
  nodeLimit: number;
  occurrenceLimit: number;
  occurrences: ScriptIdOccurrence[];
  scannedNodeCount: number;
  totalIds: number;
  totalMatchedOccurrenceCount: number;
  truncated: boolean;
  url: string;
}

const SCRIPT_ID_PATTERN =
  /\b(?:(?:custbody|custcol|custentity|custitem|custitemnumber|custrecord|custpage|custevent|custworkflow|custform|custlist|custsearch|custdataset|custworkbook|custrole|custcenter|custtab|custcategory|customrecord|customlist|customsearch|customtransaction|customseg)_[a-z0-9][a-z0-9_]*|customscript[a-z0-9_]*[a-z0-9]|customdeploy[a-z0-9_]*[a-z0-9])\b/gi;

const SCANNED_ATTRIBUTE_NAMES = [
  'data-field-name',
  'data-name',
  'data-scriptid',
  'data-script-id',
  'id',
  'name',
  'onclick',
  'title',
  'value',
] as const;

const SENSITIVE_ELEMENT_PATTERN = /(password|secret|token|credential|private.?key|certificate)/i;

function getPrefix(id: string): string {
  if (id.startsWith('customscript')) return 'customscript';
  if (id.startsWith('customdeploy')) return 'customdeploy';
  return id.split('_')[0].toLowerCase();
}

function findScriptIds(value: string | null | undefined): string[] {
  const normalized = (value ?? '').slice(0, SCRIPT_ID_VALUE_LENGTH_LIMIT);
  return Array.from(new Set(Array.from(normalized.matchAll(SCRIPT_ID_PATTERN), (match) => match[0].toLowerCase()))).sort();
}

function sanitizeContext(value: string | null | undefined): string {
  return cleanText(value)
    .replace(/https?:\/\/[^\s<>"']+/gi, (url) => sanitizeNetSuiteUrl(url))
    .slice(0, 180);
}

function contextForElement(element: Element): string {
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-type="field"]');
  const label = sanitizeContext(
    wrapper?.getAttribute('data-nsps-label') ??
      wrapper?.querySelector<HTMLElement>('[data-nsps-type="label"], .uir-label-span, label, [id$="_fs_lbl"]')?.textContent,
  );
  if (label) return label;

  const cell = element.closest<HTMLTableCellElement>('td, th');
  const rowLabel = sanitizeContext(
    cell?.previousElementSibling?.textContent ??
      cell?.closest('tr')?.querySelector<HTMLElement>('th, td:first-child')?.textContent,
  );
  if (rowLabel && !findScriptIds(rowLabel).length) return rowLabel;

  const caption = sanitizeContext(cell?.closest('table')?.caption?.textContent);
  if (caption) return caption;

  if (element.tagName.toUpperCase() === 'A') {
    const linkLabel = sanitizeContext(element.textContent || element.getAttribute('title') || element.getAttribute('aria-label'));
    if (linkLabel) return linkLabel;
  }

  const accessibleLabel = sanitizeContext(element.getAttribute('aria-label') || element.getAttribute('title'));
  return accessibleLabel || element.tagName.toLowerCase();
}

function isDirectlyIgnoredElement(element: Element): boolean {
  if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(element.tagName)) return true;
  if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') return true;
  if (element.matches('#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]')) return true;
  if (element.tagName.toUpperCase() === 'INPUT') {
    const inputType = (element as HTMLInputElement).type;
    if (inputType === 'hidden' || inputType === 'password') return true;
  }

  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(element.getAttribute('style') ?? '')) return true;
  if (element.id || element.classList.length > 0) {
    const view = element.ownerDocument?.defaultView;
    const style = view?.getComputedStyle(element);
    if (style?.display === 'none' || style?.visibility === 'hidden') return true;
  }

  const wrapperLabel = element.matches('.uir-field-wrapper, [data-nsps-type="field"]')
    ? element.querySelector<HTMLElement>('label, [id$="_fs_lbl"], [data-nsps-type="label"]')?.textContent
    : undefined;
  const metadata = [
    element.id,
    element.getAttribute('name'),
    element.getAttribute('type'),
    element.getAttribute('autocomplete'),
    element.getAttribute('data-field-name'),
    element.getAttribute('data-nsps-label'),
    wrapperLabel,
  ].join(' ');
  return SENSITIVE_ELEMENT_PATTERN.test(metadata);
}

function isIgnoredElement(element: Element, cache: WeakMap<Element, boolean>): boolean {
  const cached = cache.get(element);
  if (cached !== undefined) return cached;

  const ancestors: Element[] = [];
  let current: Element | null = element;
  let ignored = false;
  while (current) {
    const ancestorCached = cache.get(current);
    if (ancestorCached !== undefined) {
      ignored = ancestorCached;
      break;
    }
    ancestors.push(current);
    if (isDirectlyIgnoredElement(current)) {
      ignored = true;
      break;
    }
    current = current.parentElement;
  }
  for (const ancestor of ancestors) cache.set(ancestor, ignored);
  return ignored;
}

interface OccurrenceCollector {
  occurrences: ScriptIdOccurrence[];
  seenOccurrenceKeys: Set<string>;
  totalMatchedOccurrenceCount: number;
}

function addOccurrences(
  collector: OccurrenceCollector,
  ids: string[],
  source: ScriptIdSource,
  context: string,
  nodeIndex: number,
  href?: string,
  attribute?: string,
): void {
  for (const id of ids) {
    const key = [id, nodeIndex, href ?? ''].join('\u0000');
    if (collector.seenOccurrenceKeys.has(key)) continue;
    collector.seenOccurrenceKeys.add(key);
    collector.totalMatchedOccurrenceCount += 1;
    if (collector.occurrences.length >= SCRIPT_ID_OCCURRENCE_LIMIT) continue;
    collector.occurrences.push({
      attribute,
      context,
      href,
      id,
      nodeIndex,
      prefix: getPrefix(id),
      source,
    });
  }
}

function linkHref(element: Element, currentUrl: string): string | undefined {
  const raw = element.getAttribute('href');
  const resolved = resolveSameOriginNetSuiteHttpsUrl(raw, currentUrl);
  return resolved ? sanitizeNetSuiteUrl(resolved.toString()) : undefined;
}

function idsFromUrlParameters(href: string): string[] {
  try {
    const url = new URL(href);
    const values = Array.from(url.searchParams.values()).join(' ');
    return findScriptIds(values);
  } catch {
    return [];
  }
}

function dedupeOccurrences(occurrences: ScriptIdOccurrence[]): ScriptIdOccurrence[] {
  const seen = new Set<string>();
  const unique: ScriptIdOccurrence[] = [];
  for (const occurrence of occurrences) {
    const key = [occurrence.id, occurrence.nodeIndex, occurrence.href ?? ''].join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(occurrence);
  }
  return unique.sort((a, b) =>
    a.id.localeCompare(b.id) || a.nodeIndex - b.nodeIndex || a.source.localeCompare(b.source),
  );
}

function buildGroups(occurrences: ScriptIdOccurrence[]): ScriptIdGroup[] {
  const grouped = new Map<string, Set<string>>();
  for (const occurrence of occurrences) {
    const ids = grouped.get(occurrence.prefix) ?? new Set<string>();
    ids.add(occurrence.id);
    grouped.set(occurrence.prefix, ids);
  }
  return Array.from(grouped.entries())
    .map(([prefix, ids]) => ({
      count: ids.size,
      ids: Array.from(ids).sort(),
      prefix,
    }))
    .sort((a, b) => b.count - a.count || a.prefix.localeCompare(b.prefix));
}

function duplicateIds(occurrences: ScriptIdOccurrence[]): string[] {
  const counts = new Map<string, number>();
  for (const occurrence of occurrences) counts.set(occurrence.id, (counts.get(occurrence.id) ?? 0) + 1);
  return Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .sort();
}

export function auditScriptIds(root: ParentNode = document, url = location.href): ScriptIdAuditReport {
  const collector: OccurrenceCollector = {
    occurrences: [],
    seenOccurrenceKeys: new Set<string>(),
    totalMatchedOccurrenceCount: 0,
  };
  const allElements = Array.from(root.querySelectorAll<HTMLElement>('*'));
  const elements = allElements.slice(0, SCRIPT_ID_NODE_LIMIT);
  const ignoredElementCache = new WeakMap<Element, boolean>();

  addOccurrences(
    collector,
    idsFromUrlParameters(sanitizeNetSuiteUrl(url)),
    'url-parameter',
    'Current page URL',
    -1,
    sanitizeNetSuiteUrl(url),
  );

  elements.forEach((element, nodeIndex) => {
    if (isIgnoredElement(element, ignoredElementCache)) return;

    const context = contextForElement(element);
    const isAnchor = element.tagName.toUpperCase() === 'A';
    const href = isAnchor ? linkHref(element, url) : undefined;

    for (const attributeName of SCANNED_ATTRIBUTE_NAMES) {
      const rawValue = element.getAttribute(attributeName);
      if (!rawValue) continue;
      const source: ScriptIdSource =
        attributeName === 'data-field-name' ? 'field-wrapper' : 'attribute';
      addOccurrences(collector, findScriptIds(rawValue), source, context, nodeIndex, href, attributeName);
    }

    if (href) addOccurrences(collector, idsFromUrlParameters(href), 'url-parameter', context, nodeIndex, href);

    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType !== 3) continue;
      addOccurrences(
        collector,
        findScriptIds(child.textContent),
        isAnchor ? 'link' : 'text',
        context,
        nodeIndex,
        href,
      );
    }
  });

  const uniqueOccurrences = dedupeOccurrences(collector.occurrences);
  const uniqueIds = new Set(uniqueOccurrences.map((occurrence) => occurrence.id));
  return {
    capturedOccurrenceCount: uniqueOccurrences.length,
    duplicateIds: duplicateIds(uniqueOccurrences),
    groups: buildGroups(uniqueOccurrences),
    nodeLimit: SCRIPT_ID_NODE_LIMIT,
    occurrenceLimit: SCRIPT_ID_OCCURRENCE_LIMIT,
    occurrences: uniqueOccurrences,
    scannedNodeCount: elements.length,
    totalIds: uniqueIds.size,
    totalMatchedOccurrenceCount: collector.totalMatchedOccurrenceCount,
    truncated:
      allElements.length > SCRIPT_ID_NODE_LIMIT ||
      collector.totalMatchedOccurrenceCount > SCRIPT_ID_OCCURRENCE_LIMIT,
    url: sanitizeNetSuiteUrl(url),
  };
}

export function serializeScriptIdAuditToMarkdown(report: ScriptIdAuditReport): string {
  const groupRows = report.groups.map((group) => `| ${group.prefix} | ${group.count} | ${group.ids.map(escapeMarkdown).join(', ')} |`);
  const occurrenceRows = report.occurrences.map((occurrence) =>
    `| ${escapeMarkdown(occurrence.id)} | ${occurrence.prefix} | ${occurrence.source}${occurrence.attribute ? `:${escapeMarkdown(occurrence.attribute)}` : ''} | ${escapeMarkdown(occurrence.context)} | ${escapeMarkdown(occurrence.href ?? '')} |`,
  );
  return [
    '# Script ID audit',
    '',
    `Source: ${report.url}`,
    `Unique IDs: ${report.totalIds}`,
    `Captured occurrences: ${report.capturedOccurrenceCount}/${report.totalMatchedOccurrenceCount}`,
    `Duplicate references: ${report.duplicateIds.length ? report.duplicateIds.join(', ') : 'none'}`,
    `Scanned nodes: ${report.scannedNodeCount}/${report.nodeLimit}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Groups',
    '',
    '| Prefix | IDs | Values |',
    '| --- | ---: | --- |',
    ...groupRows,
    '',
    '## Occurrences',
    '',
    '| ID | Prefix | Source | Context | URL |',
    '| --- | --- | --- | --- | --- |',
    ...occurrenceRows,
  ].join('\n');
}

export function serializeScriptIdAuditToCsv(report: Pick<ScriptIdAuditReport, 'occurrences'>): string {
  const headers = ['id', 'prefix', 'source', 'attribute', 'context', 'url', 'nodeIndex'];
  return [
    headers.join(','),
    ...report.occurrences.map((occurrence) => [
      occurrence.id,
      occurrence.prefix,
      occurrence.source,
      occurrence.attribute ?? '',
      occurrence.context,
      occurrence.href ?? '',
      occurrence.nodeIndex,
    ].map(csvEscape).join(',')),
  ].join('\n');
}

function renderGroupCard(group: ScriptIdGroup, ownerDocument: Document): HTMLElement {
  const card = ownerDocument.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '6px';
  card.style.padding = '10px';

  const title = ownerDocument.createElement('strong');
  title.textContent = `${group.prefix} (${group.count})`;
  const ids = ownerDocument.createElement('code');
  ids.textContent = group.ids.join(', ');
  ids.style.whiteSpace = 'normal';
  card.append(title, ids);
  return card;
}

function renderOccurrenceTable(report: ScriptIdAuditReport, ownerDocument: Document): HTMLElement {
  const section = ownerDocument.createElement('section');
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `Showing ${Math.min(report.occurrences.length, SCRIPT_ID_RENDER_LIMIT)} of ${report.occurrences.length} captured occurrence(s).`;
  const table = ownerDocument.createElement('table');
  table.innerHTML = '<thead><tr><th>ID</th><th>Prefix</th><th>Source</th><th>Context</th></tr></thead>';
  const body = ownerDocument.createElement('tbody');
  for (const occurrence of report.occurrences.slice(0, SCRIPT_ID_RENDER_LIMIT)) {
    const row = ownerDocument.createElement('tr');
    for (const value of [
      occurrence.id,
      occurrence.prefix,
      `${occurrence.source}${occurrence.attribute ? `:${occurrence.attribute}` : ''}`,
      occurrence.context,
    ]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  section.append(summary, table);
  return section;
}

export function renderScriptIdAuditorPanel(container: HTMLElement, context?: FeatureContext): void {
  const ownerDocument = container.ownerDocument;
  const sourceDocument = context?.uiAdapter?.contentDocument ?? ownerDocument;
  const sourceUrl = (() => {
    try {
      const parsed = new URL(sourceDocument.location?.href);
      return isNetSuiteHostname(parsed.hostname) && /^\/app\//i.test(parsed.pathname)
        ? parsed.href
        : context?.url ?? location.href;
    } catch {
      return context?.url ?? location.href;
    }
  })();
  const report = auditScriptIds(sourceDocument, sourceUrl);
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.totalIds} unique script/customization ID(s), ${report.capturedOccurrenceCount}/${report.totalMatchedOccurrenceCount} captured occurrence(s), ${report.duplicateIds.length} duplicate reference(s).`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2), report.occurrences.length === 0);
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeScriptIdAuditToMarkdown(report), report.occurrences.length === 0);
  appendCopyButton(toolbar, 'Copy CSV', () => serializeScriptIdAuditToCsv(report), report.occurrences.length === 0);

  const scanSummary = ownerDocument.createElement('p');
  scanSummary.className = 'muted';
  scanSummary.textContent = `Scanned ${report.scannedNodeCount}/${report.nodeLimit} DOM nodes; occurrence limit ${report.occurrenceLimit}.`;

  const warning = ownerDocument.createElement('p');
  warning.className = 'muted';
  warning.hidden = !report.truncated;
  warning.textContent = `Capture truncated at ${SCRIPT_ID_NODE_LIMIT} nodes or ${SCRIPT_ID_OCCURRENCE_LIMIT} matched occurrences.`;

  const groupList = ownerDocument.createElement('div');
  groupList.style.display = 'grid';
  groupList.style.gap = '8px';
  groupList.style.gridTemplateColumns = 'repeat(auto-fit, minmax(220px, 1fr))';
  for (const group of report.groups) groupList.append(renderGroupCard(group, ownerDocument));

  root.append(summary, scanSummary, warning, toolbar, groupList, renderOccurrenceTable(report, ownerDocument));
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-id-auditor', context });
  },
  renderPanel(container, context) {
    renderScriptIdAuditorPanel(container, context);
  },
};

export default entry;
