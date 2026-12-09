import { escapeCsv as csvEscape, escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { getDocumentForRoot as documentForRoot } from '../../core/dom/document';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { collectDomTables, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton, appendMetric } from '../../core/ui-kit/content';

export const ROLE_PERMISSION_TABLE_LIMIT = 50;
export const ROLE_PERMISSION_ROW_LIMIT = 5000;

export interface RolePermissionMetadataField {
  id: string;
  label: string;
  value: string;
}

export interface RolePermissionEntry {
  cells: Record<string, string>;
  level: string;
  permission: string;
  row: number;
  section: string;
}

export interface RolePermissionLevelCount {
  count: number;
  level: string;
}

export interface RolePermissionReport {
  capturedRowCount: number;
  entries: RolePermissionEntry[];
  isLikelyRolePage: boolean;
  levelCounts: RolePermissionLevelCount[];
  metadataFields: RolePermissionMetadataField[];
  rowLimit: number;
  tableLimit: number;
  tables: DomTableSnapshot[];
  totalVisibleRowCount: number;
  truncated: boolean;
  url: string;
}

const permissionKeywords = [
  'permission', 'permissions', 'level', 'access', 'transaction',
  'reports', 'lists', 'setup', 'custom record', 'forms',
];
const roleMetadataPattern = /\b(role|name|id|center|subsidiary|employee|restriction|authentication|two.?factor|ip|inactive|single.?sign|web.?services)\b/i;
const sensitiveMetadataPattern = /\b(password|secret|token|credential|private.?key)\b/i;

const sanitizeRolePermissionValue = createVisibleTextSanitizer({ normalize: false });

export function isLikelyNetSuiteRolePage(root: ParentNode, url: string): boolean {
  try {
    if (/\/role\.nl$/i.test(new URL(url).pathname)) return true;
  } catch {
    return false;
  }

  const doc = documentForRoot(root);
  const title = cleanText(doc?.title);
  const heading = cleanText(root.querySelector?.('h1, h2, .uir-page-title-firstline, .pt_title')?.textContent);
  return /\brole\b/i.test(`${title} ${heading}`);
}

export function collectRoleMetadataFields(root: ParentNode = document): RolePermissionMetadataField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => roleMetadataPattern.test(`${field.id} ${field.label}`))
    .filter((field) => !sensitiveMetadataPattern.test(`${field.id} ${field.label}`))
    .map((field) => ({
      id: field.id,
      label: cleanText(field.label),
      value: sanitizeRolePermissionValue(cleanText(field.value)),
    }))
    .filter((field) => field.label || field.value)
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id))
    .slice(0, 80);
}

function uniqueHeaderKeys(headers: readonly string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((header, index) => {
    const base = cleanText(header) || `Column ${index + 1}`;
    const count = (counts.get(base.toLowerCase()) ?? 0) + 1;
    counts.set(base.toLowerCase(), count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function firstMatchingCell(cells: Record<string, string>, pattern: RegExp): string {
  const key = Object.keys(cells).find((header) => pattern.test(header));
  return key ? cells[key] ?? '' : '';
}

export function normalizeRolePermissionEntries(tables: readonly DomTableSnapshot[]): RolePermissionEntry[] {
  const entries: RolePermissionEntry[] = [];
  for (const table of tables) {
    const headers = uniqueHeaderKeys(table.headers);
    table.rows.forEach((row, rowIndex) => {
      const cells = Object.fromEntries(headers.map((header, index) => [header, cleanText(row[index])]));
      entries.push({
        cells,
        level: firstMatchingCell(cells, /\b(level|access)\b/i),
        permission: firstMatchingCell(cells, /\b(permission|record|transaction|report|list|setup|custom|form)\b/i) || cleanText(row[0]),
        row: rowIndex + 1,
        section: table.caption,
      });
    });
  }
  return entries;
}

function countLevels(entries: readonly RolePermissionEntry[]): RolePermissionLevelCount[] {
  const levels = new Map<string, RolePermissionLevelCount>();
  for (const entry of entries) {
    const level = cleanText(entry.level);
    if (!level) continue;
    const key = level.toLocaleLowerCase('en-US');
    const current = levels.get(key);
    levels.set(key, { count: (current?.count ?? 0) + 1, level: current?.level ?? level });
  }
  return [...levels.values()].sort((left, right) => right.count - left.count || left.level.localeCompare(right.level));
}

function boundTables(tables: readonly DomTableSnapshot[]): {
  tables: DomTableSnapshot[];
  totalVisibleRowCount: number;
  truncated: boolean;
} {
  const totalVisibleRowCount = tables.reduce((count, table) => count + table.rows.length, 0);
  let remainingRows = ROLE_PERMISSION_ROW_LIMIT;
  const bounded = tables.slice(0, ROLE_PERMISSION_TABLE_LIMIT).map((table) => {
    const rows = table.rows.slice(0, Math.max(0, remainingRows));
    remainingRows -= rows.length;
    return {
      caption: table.caption,
      headers: [...table.headers],
      rows: rows.map((row) => [...row]),
    };
  }).filter((table) => table.rows.length > 0);

  return {
    tables: bounded,
    totalVisibleRowCount,
    truncated: tables.length > bounded.length || totalVisibleRowCount > ROLE_PERMISSION_ROW_LIMIT,
  };
}

export function collectRolePermissionTables(root: ParentNode = document): DomTableSnapshot[] {
  const normalizedKeywords = permissionKeywords.map((keyword) => keyword.toLowerCase());
  return collectDomTables(root).filter((table) => {
    const structuralText = [table.caption, ...table.headers].join(' ').toLowerCase();
    return normalizedKeywords.some((keyword) => structuralText.includes(keyword));
  });
}

export function buildRolePermissionReport(root: ParentNode = document, url = location.href): RolePermissionReport {
  const isLikelyRolePage = isLikelyNetSuiteRolePage(root, url);
  const sourceTables = isLikelyRolePage ? collectRolePermissionTables(root) : [];
  const bounded = boundTables(sourceTables);
  const entries = normalizeRolePermissionEntries(bounded.tables);
  return {
    capturedRowCount: entries.length,
    entries,
    isLikelyRolePage,
    levelCounts: countLevels(entries),
    metadataFields: isLikelyRolePage ? collectRoleMetadataFields(root) : [],
    rowLimit: ROLE_PERMISSION_ROW_LIMIT,
    tableLimit: ROLE_PERMISSION_TABLE_LIMIT,
    tables: bounded.tables,
    totalVisibleRowCount: bounded.totalVisibleRowCount,
    truncated: bounded.truncated,
    url: sanitizeNetSuiteUrl(url),
  };
}

function renderMetadataMarkdown(fields: readonly RolePermissionMetadataField[]): string {
  if (fields.length === 0) return '_No visible role metadata fields detected._';
  return [
    '| Field | ID | Value |',
    '| --- | --- | --- |',
    ...fields.map((field) => `| ${escapeMarkdown(field.label)} | \`${escapeMarkdown(field.id)}\` | ${escapeMarkdown(field.value)} |`),
  ].join('\n');
}

function renderLevelCountsMarkdown(levelCounts: readonly RolePermissionLevelCount[]): string {
  if (levelCounts.length === 0) return '_No explicit permission level/access column detected._';
  return [
    '| Level/access | Visible rows |',
    '| --- | ---: |',
    ...levelCounts.map((item) => `| ${escapeMarkdown(item.level)} | ${item.count} |`),
  ].join('\n');
}

export function serializeRolePermissionMarkdown(report: RolePermissionReport): string {
  return [
    '# NetSuite role permissions',
    '',
    `Source: ${report.url}`,
    `Visible permission tables: ${report.tables.length}`,
    `Captured rows: ${report.capturedRowCount}/${report.totalVisibleRowCount}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Visible role metadata',
    '',
    renderMetadataMarkdown(report.metadataFields),
    '',
    '## Visible permission-level summary',
    '',
    renderLevelCountsMarkdown(report.levelCounts),
    '',
    ...report.tables.map(serializeTableToMarkdown),
  ].join('\n\n');
}

export function serializeRolePermissionCsv(report: Pick<RolePermissionReport, 'entries'>): string {
  const detailHeaders = [...new Set(report.entries.flatMap((entry) => Object.keys(entry.cells)))]
    .filter((header) => !/\b(permission|level|access)\b/i.test(header));
  const headers = ['section', 'row', 'permission', 'level', ...detailHeaders];
  return [
    headers.map(csvEscape).join(','),
    ...report.entries.map((entry) => [
      entry.section,
      entry.row,
      entry.permission,
      entry.level,
      ...detailHeaders.map((header) => entry.cells[header] ?? ''),
    ].map(csvEscape).join(',')),
  ].join('\n');
}

export function renderRolePermissionExporterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const report = buildRolePermissionReport(target.contentDocument, target.expectedUrl);
  const markdown = serializeRolePermissionMarkdown(report);
  const root = document.createElement('div');

  if (!report.isLikelyRolePage) {
    appendMetric(root, 'Role page', 'Not detected. Open a visible NetSuite role page to export permissions.');
    container.textContent = '';
    container.append(root);
    return;
  }

  appendMetric(root, 'Visible role metadata fields', report.metadataFields.length);
  appendMetric(root, 'Permission-like tables', report.tables.length);
  appendMetric(root, 'Captured permission rows', `${report.capturedRowCount}/${report.totalVisibleRowCount}`);
  appendMetric(root, 'Permission levels/access values', report.levelCounts.length);
  if (report.truncated) {
    appendMetric(root, 'Capture warning', `Visible export is bounded to ${ROLE_PERMISSION_TABLE_LIMIT} tables and ${ROLE_PERMISSION_ROW_LIMIT} rows.`);
  }

  const toolbar = document.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  appendCopyButton(toolbar, 'Copy Markdown', () => markdown);
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
  appendCopyButton(toolbar, 'Copy CSV', () => serializeRolePermissionCsv(report));

  const textarea = document.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = markdown;
  root.append(toolbar, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'role-permission-exporter', context });
  },
  renderPanel(container, context) {
    renderRolePermissionExporterPanel(container, context);
  },
};

export default entry;
