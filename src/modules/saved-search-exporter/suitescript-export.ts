import type { SavedSearchDefinitionSnapshot } from '../../core/page-bridge/page-bridge';
import { validatePageReadData } from '../../core/messaging/page-read-operations';

export interface SavedSearchScriptOptions {
  includeLabels: boolean;
  includeResultLoop: boolean;
  variableName: string;
}

const FALLBACK_VARIABLE_NAME = 'savedSearch';

function requireSavedSearchDefinition(snapshot: SavedSearchDefinitionSnapshot): void {
  if (!validatePageReadData('savedSearchDefinition', snapshot)) throw new Error('Saved Search definition is unavailable or invalid.');
}

export function normalizeSavedSearchVariableName(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9_$]/g, '').replace(/^\d+/, '');
  return normalized || FALLBACK_VARIABLE_NAME;
}

function literal(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function searchTypeExpression(searchType: string): string {
  // Captured types are API string values, not enum keys (inventoryitem != INVENTORY_ITEM).
  return literal(searchType);
}

function columnSource(column: Record<string, string>, includeLabels: boolean): string {
  const properties: Array<[string, string]> = [];
  for (const key of ['name', 'join', 'formula', 'function', 'summary', 'sort'] as const) {
    if (key === 'function' && column[key]?.trim().toLowerCase() === 'none') continue;
    if (column[key]) {
      const enumValue = key === 'summary' ? `search.Summary.${column[key].toUpperCase()}`
        : key === 'sort' ? `search.Sort.${column[key].toUpperCase()}`
          : literal(column[key]);
      properties.push([key, enumValue]);
    }
  }
  if (includeLabels && column.label) properties.push(['label', literal(column.label)]);
  const body = properties.map(([key, value]) => `${key}: ${value}`).join(', ');
  const base = `search.createColumn({ ${body} })`;
  if (!column.whenOrderedBy) return base;
  const order = [`name: ${literal(column.whenOrderedBy)}`];
  if (column.whenOrderedByJoin) order.push(`join: ${literal(column.whenOrderedByJoin)}`);
  return `${base}.setWhenOrderedBy({ ${order.join(', ')} })`;
}

function titleCase(value: string): string {
  return value ? `${value[0].toUpperCase()}${value.slice(1)}` : 'SavedSearch';
}

function resultLoop(variableName: string): string {
  const suffix = titleCase(variableName);
  return [
    '',
    `  const forEach${suffix}Result = (callback) => {`,
    `    return create${suffix}().run().each((result) => callback(result) !== false);`,
    '    // N/search run().each is capped at 4,000 rows.',
    '  };',
  ].join('\n');
}

function exportedMembers(variableName: string, includeResultLoop: boolean): string {
  const suffix = titleCase(variableName);
  return includeResultLoop
    ? `  return { create${suffix}, forEach${suffix}Result };`
    : `  return { create${suffix} };`;
}

function searchFactory(variableName: string, snapshot: SavedSearchDefinitionSnapshot, includeLabels: boolean): string[] {
  const suffix = titleCase(variableName);
  const settings = snapshot.settings.length ? `\n      settings: ${literal(snapshot.settings)},` : '';
  const columns = snapshot.columns.map((column) => `        ${columnSource(column, includeLabels)}`).join(',\n');
  return [
    `  const create${suffix} = () => {`,
    `    const ${variableName} = search.create({`,
    `      type: ${searchTypeExpression(snapshot.searchType)},${settings}`,
    `      filters: ${literal(snapshot.filterExpression)},`,
    '      columns: [',
    columns,
    '      ],',
    '    });',
    `    return ${variableName};`,
    '  };',
  ];
}

export function generateSuiteScript21(snapshot: SavedSearchDefinitionSnapshot, options: SavedSearchScriptOptions): string {
  requireSavedSearchDefinition(snapshot);
  const variableName = normalizeSavedSearchVariableName(options.variableName);
  return [
    '/**',
    ' * @NApiVersion 2.1',
    ' * @NModuleScope SameAccount',
    ' * Purpose: Reusable N/search factory generated from a Saved Search definition.',
    ' * Inputs: The caller supplies an optional result callback.',
    ' * Constraints: Review permissions, governance, and account-specific field availability before use.',
    ' */',
    "define(['N/search'], (search) => {",
    ...searchFactory(variableName, snapshot, options.includeLabels),
    options.includeResultLoop ? resultLoop(variableName) : '',
    exportedMembers(variableName, options.includeResultLoop),
    '});',
  ].filter(Boolean).join('\n');
}

function legacyResultLoop(variableName: string): string {
  return [
    `var resultSet = ${variableName}.runSearch();`,
    'resultSet.forEachResult(function (result) {',
    '  // Read result values here; return false to stop iteration.',
    '  return true;',
    '});',
  ].join('\n');
}

function legacyColumnSource(column: Record<string, string>, includeLabels: boolean): string {
  const args = [
    literal(column.name || ''),
    column.join ? literal(column.join) : 'null',
    column.summary ? literal(column.summary) : 'null',
  ];
  let source = `new nlobjSearchColumn(${args.join(', ')})`;
  if (column.formula) source += `.setFormula(${literal(column.formula)})`;
  if (includeLabels && column.label) source += `.setLabel(${literal(column.label)})`;
  const sort = column.sort?.toUpperCase();
  if (sort === 'ASC' || sort === 'DESC') source += `.setSort(${sort === 'DESC'})`;
  return source;
}

export function generateSuiteScript10(snapshot: SavedSearchDefinitionSnapshot, options: SavedSearchScriptOptions): string {
  requireSavedSearchDefinition(snapshot);
  const variableName = normalizeSavedSearchVariableName(options.variableName);
  const filters = literal(snapshot.filterExpression);
  const columns = snapshot.columns.map((column) => legacyColumnSource(column, options.includeLabels)).join(',\n    ');
  return [
    '// LEGACY SuiteScript 1.0 compatibility representation — not compliant with the SuiteScript 2.1 standard.',
    '// Search settings, labels, formulas, joins, summaries, sort and filter expressions may need manual adaptation.',
    `var ${variableName} = nlapiCreateSearch(${literal(snapshot.searchType)}, ${filters}, [`,
    `    ${columns}`,
    ']);',
    options.includeResultLoop ? legacyResultLoop(variableName) : '',
  ].filter(Boolean).join('\n');
}

export interface MoveAccountScriptOptions {
  isPublic?: boolean;
  scriptId?: string;
  title?: string;
}

export function generateMoveAccountScript(
  snapshot: SavedSearchDefinitionSnapshot,
  options: MoveAccountScriptOptions = {},
): string {
  requireSavedSearchDefinition(snapshot);
  const columns = snapshot.columns.map((column) => `        ${columnSource(column, true)}`).join(',\n');
  const filters = literal(snapshot.filterExpression);
  const title = options.title || 'Migrated Search';
  const isPublic = options.isPublic ?? false;

  return [
    '// ============================================================',
    '// Move Saved Search to Another NetSuite Account',
    '// ============================================================',
    '// Instructions:',
    '// 1. Copy this code using "Copy code"',
    '// 2. Log in to the target NetSuite account',
    '// 3. Open browser developer console (F12 or Ctrl+Shift+J)',
    '// 4. Paste this code into the console and press Enter',
    '// 5. The saved search will be created and saved in the target account',
    '// ============================================================',
    '',
    "require(['N/search'], (search) => {",
    '  try {',
    '    const newSearch = search.create({',
    `      type: ${searchTypeExpression(snapshot.searchType)},`,
    `      title: ${literal(title)},`,
    ...(options.scriptId ? [`      id: ${literal(options.scriptId)},`] : []),
    `      isPublic: ${isPublic},`,
    `      filters: ${filters},`,
    '      columns: [',
    columns,
    '      ],',
    '    });',
    '    const searchId = newSearch.save();',
    "    console.log('[RaccoDeck] Search created successfully. Internal ID: ' + searchId);",
    "    window.open('/app/common/search/search.nl?cu=T&e=T&id=' + searchId, '_blank');",
    '  } catch (err) {',
    "    console.error('[RaccoDeck] Failed to create saved search in target account:', err);",
    '  }',
    '});',
  ].join('\n');
}
