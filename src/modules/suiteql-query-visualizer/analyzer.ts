/**
 * SuiteQL Query Visualizer & Formatter Engine
 * Pure logic for formatting, join graph extraction, and SuiteScript 2.1 code generation.
 */

export interface SuiteQlJoinInfo {
  type: 'FROM' | 'INNER JOIN' | 'LEFT OUTER JOIN' | 'RIGHT OUTER JOIN' | 'FULL OUTER JOIN' | 'CROSS JOIN' | 'JOIN';
  table: string;
  alias?: string;
  onClause?: string;
}

export interface SuiteQlErdColumn {
  name: string;
  isKey: boolean;
}

export interface SuiteQlErdTableNode {
  name: string;
  alias?: string;
  columns: SuiteQlErdColumn[];
  isFromRoot: boolean;
}

export interface SuiteQlErdRelationship {
  fromTable: string;
  fromAlias?: string;
  fromColumn?: string;
  toTable: string;
  toAlias?: string;
  toColumn?: string;
  joinType: SuiteQlJoinInfo['type'];
  onClause?: string;
}

export interface SuiteQlErdGraph {
  nodes: SuiteQlErdTableNode[];
  relationships: SuiteQlErdRelationship[];
}

export interface SuiteQlAnalysisResult {
  formattedQuery: string;
  tables: string[];
  joins: SuiteQlJoinInfo[];
  erdGraph: SuiteQlErdGraph;
  hasSafeLimit: boolean;
  safeQuery: string;
  suiteScriptStandard: string;
  suiteScriptPaged: string;
}

const SUITEQL_KEYWORDS = [
  'SELECT', 'DISTINCT', 'AS', 'FROM', 'WHERE', 'AND', 'OR', 'NOT',
  'INNER JOIN', 'LEFT OUTER JOIN', 'LEFT JOIN', 'RIGHT OUTER JOIN', 'RIGHT JOIN',
  'FULL OUTER JOIN', 'FULL JOIN', 'CROSS JOIN', 'JOIN', 'ON',
  'GROUP BY', 'ORDER BY', 'HAVING', 'ASC', 'DESC', 'NULLS FIRST', 'NULLS LAST',
  'FETCH FIRST', 'ROWS ONLY', 'ROW ONLY', 'LIMIT', 'OFFSET',
  'UNION ALL', 'UNION', 'INTERSECT', 'MINUS',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'LIKE', 'IN', 'BETWEEN', 'IS NULL', 'IS NOT NULL', 'EXISTS'
];

/**
 * Format and beautify a raw SuiteQL query.
 */
export function formatSuiteQlQuery(rawSql: string): string {
  if (!rawSql || !rawSql.trim()) return '';

  let sql = rawSql.trim();

  // Normalize multiple whitespace characters
  sql = sql.replace(/\s+/g, ' ');

  // Uppercase standard keywords with word boundary matching
  for (const keyword of SUITEQL_KEYWORDS) {
    const pattern = new RegExp(`\\b${keyword}\\b`, 'gi');
    sql = sql.replace(pattern, keyword);
  }

  // Clause splitters for newline formatting
  const newlineClauses = [
    'SELECT',
    'FROM',
    'WHERE',
    'GROUP BY',
    'HAVING',
    'ORDER BY',
    'FETCH FIRST',
    'INNER JOIN',
    'LEFT OUTER JOIN',
    'LEFT JOIN',
    'RIGHT OUTER JOIN',
    'RIGHT JOIN',
    'FULL OUTER JOIN',
    'FULL JOIN',
    'CROSS JOIN',
    'JOIN',
    'UNION ALL',
    'UNION'
  ];

  for (const clause of newlineClauses) {
    const regex = new RegExp(`(\\s*\\b${clause}\\b)`, 'g');
    sql = sql.replace(regex, '\n$1');
  }

  // Format comma separated select items onto clean lines
  const lines = sql.split('\n').map((l) => l.trim()).filter(Boolean);
  const formattedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('SELECT') && line.length > 30 && line.includes(',')) {
      const parts = line.slice(6).split(',').map((p) => p.trim());
      formattedLines.push('SELECT');
      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        const comma = pIdx < parts.length - 1 ? ',' : '';
        formattedLines.push(`  ${parts[pIdx]}${comma}`);
      }
    } else if (line.startsWith('FROM') || line.startsWith('WHERE') || line.startsWith('ORDER BY') || line.startsWith('GROUP BY')) {
      formattedLines.push(line);
    } else if (line.includes('JOIN')) {
      formattedLines.push(`  ${line}`);
    } else {
      formattedLines.push(line);
    }
  }

  return formattedLines.join('\n').trim();
}

/**
 * Detect tables and JOIN relationships from a SuiteQL query.
 */
export function extractSuiteQlTablesAndJoins(sql: string): SuiteQlJoinInfo[] {
  if (!sql || !sql.trim()) return [];

  const results: SuiteQlJoinInfo[] = [];
  const normalized = sql.replace(/\s+/g, ' ');

  // Match FROM table [alias]
  const fromMatch = normalized.match(/\bFROM\s+([a-zA-Z0-9_#]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_#]+))?/i);
  if (fromMatch && fromMatch[1]) {
    const table = fromMatch[1].toUpperCase();
    const aliasCandidate = fromMatch[2];
    const isKeyword = aliasCandidate && SUITEQL_KEYWORDS.includes(aliasCandidate.toUpperCase());
    const alias = !isKeyword && aliasCandidate ? aliasCandidate.toUpperCase() : undefined;
    results.push({
      type: 'FROM',
      table,
      alias,
    });
  }

  // Match all JOIN variations: [JOIN TYPE] table [alias] ON [condition]
  const joinRegex = /\b(INNER JOIN|LEFT OUTER JOIN|LEFT JOIN|RIGHT OUTER JOIN|RIGHT JOIN|FULL OUTER JOIN|FULL JOIN|CROSS JOIN|JOIN)\s+([a-zA-Z0-9_#]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_#]+))?(?:\s+ON\s+([^,]+?))?(?=\s+(?:WHERE|INNER|LEFT|RIGHT|FULL|CROSS|JOIN|GROUP|ORDER|HAVING|FETCH|$))/gi;

  let match: RegExpExecArray | null;
  while ((match = joinRegex.exec(normalized)) !== null) {
    const joinTypeRaw = match[1].toUpperCase();
    const table = match[2].toUpperCase();
    const aliasCandidate = match[3];
    const isKeyword = aliasCandidate && SUITEQL_KEYWORDS.includes(aliasCandidate.toUpperCase());
    const alias = !isKeyword && aliasCandidate ? aliasCandidate.toUpperCase() : undefined;
    const onClause = match[4]?.trim().toUpperCase();

    results.push({
      type: joinTypeRaw.includes('LEFT') ? 'LEFT OUTER JOIN' : (joinTypeRaw as SuiteQlJoinInfo['type']),
      table,
      alias,
      onClause,
    });
  }

  return results;
}

/**
 * Check if the query contains a safe limit guard (FETCH FIRST or LIMIT).
 */
export function hasSafeLimitGuard(sql: string): boolean {
  return /\b(FETCH\s+FIRST|LIMIT\s+\d+|ROWNUM\s*<=)/i.test(sql);
}

/**
 * Append a safe limit clause if missing.
 */
export function ensureSafeLimit(sql: string, maxRows = 50): string {
  if (!sql.trim()) return '';
  if (hasSafeLimitGuard(sql)) return sql;
  return `${sql.trim()}\nFETCH FIRST ${maxRows} ROWS ONLY`;
}

/**
 * Generate ready-to-run SuiteScript 2.1 code snippets.
 */
export function generateSuiteScript21Snippets(sql: string): { standard: string; paged: string } {
  const safeSql = ensureSafeLimit(sql, 50);
  const escapedSql = safeSql.replace(/`/g, '\\`');

  const standard = `/**
 * @NApiVersion 2.1
 * SuiteQL Direct Execution Snippet
 */
require(['N/query'], (query) => {
  const suiteQl = \`${escapedSql}\`;

  const results = query.runSuiteQL({ query: suiteQl }).asMappedResults();
  log.audit({ title: 'SuiteQL Results Count', details: results.length });
  results.slice(0, 10).forEach((row, i) => {
    log.debug({ title: \`Row \${i}\`, details: row });
  });
});`;

  const paged = `/**
 * @NApiVersion 2.1
 * SuiteQL Paged Execution Snippet
 */
require(['N/query'], (query) => {
  const suiteQl = \`${sql.trim().replace(/`/g, '\\`')}\`;

  const pagedData = query.runSuiteQLPaged({
    query: suiteQl,
    pageSize: 50
  });

  log.audit({ title: 'Total Query Records', details: pagedData.count });
  pagedData.iterator().each((page) => {
    const pageResults = page.data.asMappedResults();
    log.debug({ title: 'Page Chunk', details: pageResults });
    return true; // continue iteration
  });
});`;

  return { standard, paged };
}

/**
 * Build graph of tables, columns and relationships for ERD diagram rendering.
 */
export function buildSuiteQlErdGraph(sql: string): SuiteQlErdGraph {
  const joins = extractSuiteQlTablesAndJoins(sql);
  if (joins.length === 0) {
    return { nodes: [], relationships: [] };
  }

  const aliasToTable = new Map<string, string>();
  for (const j of joins) {
    aliasToTable.set(j.table.toUpperCase(), j.table.toUpperCase());
    if (j.alias) {
      aliasToTable.set(j.alias.toUpperCase(), j.table.toUpperCase());
    }
  }

  const tableColumns = new Map<string, Set<string>>();
  for (const j of joins) {
    if (!tableColumns.has(j.table)) {
      tableColumns.set(j.table, new Set());
    }
  }

  const colRegex = /\b([a-zA-Z0-9_#]+)\.([a-zA-Z0-9_#]+)\b/g;
  let colMatch: RegExpExecArray | null;
  while ((colMatch = colRegex.exec(sql)) !== null) {
    const prefix = colMatch[1].toUpperCase();
    const colName = colMatch[2].toLowerCase();
    const resolvedTable = aliasToTable.get(prefix);
    if (resolvedTable && tableColumns.has(resolvedTable)) {
      tableColumns.get(resolvedTable)!.add(colName);
    }
  }

  const nodes: SuiteQlErdTableNode[] = [];
  const seenTables = new Set<string>();

  for (const j of joins) {
    if (seenTables.has(j.table)) continue;
    seenTables.add(j.table);
    const cols = Array.from(tableColumns.get(j.table) || []).map((col) => ({
      name: col,
      isKey: /^(id|entity|item|transaction|internalid|custbody|custrecord)$/i.test(col) || col.endsWith('id'),
    }));
    nodes.push({
      name: j.table,
      alias: j.alias,
      columns: cols,
      isFromRoot: j.type === 'FROM',
    });
  }

  const relationships: SuiteQlErdRelationship[] = [];
  const fromTable = joins.find((j) => j.type === 'FROM');

  for (const j of joins) {
    if (j.type === 'FROM') continue;

    let fromT = fromTable?.table || '';
    let fromCol: string | undefined;
    let toT = j.table;
    let toCol: string | undefined;

    if (j.onClause) {
      const eqMatch = j.onClause.match(/([a-zA-Z0-9_#]+)\.([a-zA-Z0-9_#]+)\s*=\s*([a-zA-Z0-9_#]+)\.([a-zA-Z0-9_#]+)/i);
      if (eqMatch) {
        const leftTarget = aliasToTable.get(eqMatch[1].toUpperCase());
        const leftCol = eqMatch[2].toLowerCase();
        const rightTarget = aliasToTable.get(eqMatch[3].toUpperCase());
        const rightCol = eqMatch[4].toLowerCase();

        if (leftTarget === j.table) {
          toCol = leftCol;
          fromT = rightTarget || fromT;
          fromCol = rightCol;
        } else if (rightTarget === j.table) {
          toCol = rightCol;
          fromT = leftTarget || fromT;
          fromCol = leftCol;
        } else {
          fromCol = leftCol;
          toCol = rightCol;
          if (leftTarget) fromT = leftTarget;
          if (rightTarget) toT = rightTarget;
        }
      }
    }

    relationships.push({
      fromTable: fromT,
      fromAlias: fromTable?.alias,
      fromColumn: fromCol,
      toTable: toT,
      toAlias: j.alias,
      toColumn: toCol,
      joinType: j.type,
      onClause: j.onClause,
    });
  }

  return { nodes, relationships };
}

/**
 * Complete analysis of a SuiteQL statement.
 */
export function analyzeSuiteQl(rawSql: string): SuiteQlAnalysisResult {
  const formattedQuery = formatSuiteQlQuery(rawSql);
  const joins = extractSuiteQlTablesAndJoins(formattedQuery);
  const tables = Array.from(new Set(joins.map((j) => j.table)));
  const erdGraph = buildSuiteQlErdGraph(formattedQuery);
  const hasSafeLimit = hasSafeLimitGuard(formattedQuery);
  const safeQuery = ensureSafeLimit(formattedQuery, 50);
  const { standard, paged } = generateSuiteScript21Snippets(formattedQuery);

  return {
    formattedQuery,
    tables,
    joins,
    erdGraph,
    hasSafeLimit,
    safeQuery,
    suiteScriptStandard: standard,
    suiteScriptPaged: paged,
  };
}
