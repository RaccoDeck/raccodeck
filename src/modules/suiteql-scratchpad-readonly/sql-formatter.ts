/**
 * Lightweight SuiteQL query formatter.
 *
 * Inspired by Timothy Dietrich's SuiteQL Query Tool formatter:
 * - Preserves string literals and SQL comments via tokenization.
 * - Word-boundary guarded keyword detection: NetSuite identifiers like
 *   "createdfrom" or "order_id" are never corrupted or split.
 * - Clean multi-line indentation for SELECT, JOIN, WHERE, ORDER BY, GROUP BY.
 */

const COMPOUND_KEYWORDS: readonly string[] = [
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'INNER JOIN',
  'CROSS JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'FULL JOIN',
  'UNION ALL',
  'ORDER BY',
  'GROUP BY',
  'FETCH FIRST',
  'FETCH NEXT',
  'ROWS ONLY',
  'IS NOT NULL',
  'NOT EXISTS',
  'NOT BETWEEN',
  'NOT LIKE',
  'NOT IN',
  'IS NULL',
  'NULLS FIRST',
  'NULLS LAST',
  'PARTITION BY',
  'BUILTIN.DF',
] as const;

const SINGLE_KEYWORDS: readonly string[] = [
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'ON',
  'AND',
  'OR',
  'HAVING',
  'DISTINCT',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'AS',
  'IN',
  'LIKE',
  'BETWEEN',
  'EXISTS',
  'WITH',
  'UNION',
  'LIMIT',
  'OFFSET',
  'ROWNUM',
  'BUILTIN',
  'DF',
  'NVL',
  'COALESCE',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'ROUND',
  'UPPER',
  'LOWER',
  'SUBSTR',
  'LENGTH',
  'TO_CHAR',
  'TO_DATE',
  'TO_NUMBER',
  'DECODE',
  'ASC',
  'DESC',
  'ALL',
] as const;

export function formatSuiteQl(sql: string): string {
  if (!sql || typeof sql !== 'string') return '';
  const trimmed = sql.trim();
  if (!trimmed) return '';

  // 1. Protect string literals: 'text' or 'it''s'
  const stringTokens: string[] = [];
  let query = trimmed.replace(/'([^']*(?:''[^']*)*)'/g, (match) => {
    stringTokens.push(match);
    return `{{__STR_${stringTokens.length - 1}__}}`;
  });

  // 2. Protect block comments: /* ... */
  const blockTokens: string[] = [];
  query = query.replace(/\/\*[\s\S]*?\*\//g, (match) => {
    blockTokens.push(match);
    return `{{__BLOCK_${blockTokens.length - 1}__}}`;
  });

  // 3. Protect single line comments: -- ...
  const lineCommentTokens: string[] = [];
  query = query.replace(/--[^\r\n]*/g, (match) => {
    lineCommentTokens.push(match);
    return `\n{{__LINE_${lineCommentTokens.length - 1}__}}\n`;
  });

  // 4. Normalize whitespace
  query = query.replace(/[ \t]+/g, ' ');
  query = query.replace(/\n\s+/g, '\n').trim();

  // 5. Uppercase compound keywords with word boundaries
  for (const keyword of COMPOUND_KEYWORDS) {
    const escaped = keyword.replace(/\./g, '\\.').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    query = query.replace(regex, keyword);
  }

  // 6. Uppercase single keywords with word boundaries
  for (const keyword of SINGLE_KEYWORDS) {
    const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
    query = query.replace(regex, keyword);
  }

  // 7. Format major clauses onto newlines
  const majorClauses = [
    'SELECT',
    'FROM',
    'WHERE',
    'GROUP BY',
    'HAVING',
    'ORDER BY',
    'FETCH FIRST',
    'FETCH NEXT',
    'LIMIT',
    'OFFSET',
    'UNION ALL',
    'UNION',
  ];

  for (const clause of majorClauses) {
    const regex = new RegExp(`\\s*\\b(${clause})\\b\\s*`, 'g');
    query = query.replace(regex, `\n$1 `);
  }

  // Break JOIN clauses
  const joinRegex = /\s*\b((?:(?:LEFT|RIGHT|FULL)\s+(?:OUTER\s+)?|INNER\s+|CROSS\s+)?JOIN)\b\s*/g;
  query = query.replace(joinRegex, `\n$1 `);

  // Break WHERE / ON conditions
  query = query.replace(/\s+\b(AND|OR)\b\s+/g, '\n  $1 ');

  // Format SELECT column list: split commas between SELECT and FROM
  query = query.replace(/\bSELECT\b([\s\S]*?)\bFROM\b/, (_match, selectColumns: string) => {
    let depth = 0;
    let formattedCols = '';
    for (let i = 0; i < selectColumns.length; i += 1) {
      const char = selectColumns[i];
      if (char === '(') depth += 1;
      else if (char === ')') depth = Math.max(0, depth - 1);

      if (char === ',' && depth === 0) {
        formattedCols += ',\n  ';
      } else {
        formattedCols += char;
      }
    }
    const cleanColumns = formattedCols
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n  ');

    return `SELECT\n  ${cleanColumns}\nFROM`;
  });

  // 8. Restore protected string literals
  for (let i = stringTokens.length - 1; i >= 0; i -= 1) {
    query = query.replace(`{{__STR_${i}__}}`, stringTokens[i]);
  }

  // 9. Restore protected block comments
  for (let i = blockTokens.length - 1; i >= 0; i -= 1) {
    query = query.replace(`{{__BLOCK_${i}__}}`, blockTokens[i]);
  }

  // 10. Restore protected line comments
  for (let i = lineCommentTokens.length - 1; i >= 0; i -= 1) {
    query = query.replace(`{{__LINE_${i}__}}`, lineCommentTokens[i]);
  }

  // 11. Clean up whitespace
  return query
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line, idx, arr) => {
      // remove duplicate empty lines
      if (!line && idx > 0 && !arr[idx - 1]) return false;
      return true;
    })
    .join('\n')
    .replace(/^\n+/, '')
    .trim();
}
