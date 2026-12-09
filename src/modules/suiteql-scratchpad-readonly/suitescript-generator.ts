/**
 * SuiteScript 2.1 query code generator.
 *
 * Inspired by Timothy Dietrich's SuiteQL Query Tool:
 * Generates production-ready SuiteScript 2.1 code snippets using N/query,
 * allowing developers to copy verified SuiteQL queries straight into their
 * Suitelets, UserEvents, and Scheduled scripts.
 */

import { formatSuiteQl } from './sql-formatter';

export interface SuiteScriptGeneratorOptions {
  functionName?: string;
  pageSize?: number;
  usePaging?: boolean;
}

function escapeTemplateString(str: string): string {
  return str.replace(/`/g, '\\`').replace(/\${/g, '\\${');
}

/**
 * Generates a compact SuiteScript 2.1 one-liner for running SuiteQL.
 */
export function generateSuiteScript21Snippet(sql: string): string {
  const formatted = formatSuiteQl(sql) || sql.trim();
  const escaped = escapeTemplateString(formatted);
  return `query.runSuiteQL({ query: \`\n${escaped}\n\` }).asMappedResults();`;
}

/**
 * Generates a complete AMD SuiteScript 2.1 module using query.runSuiteQL({ ... }).asMappedResults().
 */
export function generateSuiteScript21MappedQuery(
  sql: string,
  options: SuiteScriptGeneratorOptions = {},
): string {
  const fnName = options.functionName || 'runSuiteQlQuery';
  const formatted = formatSuiteQl(sql) || sql.trim();
  const escaped = escapeTemplateString(formatted);

  return [
    '/**',
    ' * @NApiVersion 2.1',
    ' * @NModuleScope SameAccount',
    ' */',
    "define(['N/query'], (query) => {",
    '  /**',
    '   * Executes the SuiteQL query and returns an array of mapped row objects.',
    '   * Inspired by Tim Dietrich’s SuiteQL Query Tool patterns.',
    '   *',
    '   * @returns {Array<Record<string, unknown>>}',
    '   */',
    `  const ${fnName} = () => {`,
    '    const sql = `',
    escaped,
    '    `.trim();',
    '',
    '    return query.runSuiteQL({ query: sql }).asMappedResults();',
    '  };',
    '',
    `  return { ${fnName} };`,
    '});',
    '',
  ].join('\n');
}

/**
 * Generates a complete AMD SuiteScript 2.1 module with runSuiteQLPaged for high-volume results.
 */
export function generateSuiteScript21PagedQuery(
  sql: string,
  options: SuiteScriptGeneratorOptions = {},
): string {
  const fnName = options.functionName || 'forEachQueryResult';
  const pageSize = options.pageSize && options.pageSize > 0 && options.pageSize <= 1000 ? options.pageSize : 1000;
  const formatted = formatSuiteQl(sql) || sql.trim();
  const escaped = escapeTemplateString(formatted);

  return [
    '/**',
    ' * @NApiVersion 2.1',
    ' * @NModuleScope SameAccount',
    ' */',
    "define(['N/query'], (query) => {",
    '  /**',
    '   * Executes the SuiteQL query using paged data iterator.',
    '   * Suitable for queries returning more than 5,000 rows.',
    '   *',
    '   * @param {(row: Record<string, unknown>) => boolean | void} callback',
    '   */',
    `  const ${fnName} = (callback) => {`,
    '    const sql = `',
    escaped,
    '    `.trim();',
    '',
    '    const pagedData = query.runSuiteQLPaged({',
    '      query: sql,',
    `      pageSize: ${pageSize},`,
    '    });',
    '',
    '    pagedData.pageRanges.forEach((pageRange) => {',
    '      const page = pagedData.fetch({ index: pageRange.index });',
    '      const rows = page.data.asMappedResults();',
    '      for (const row of rows) {',
    '        if (callback(row) === false) return false;',
    '      }',
    '    });',
    '  };',
    '',
    `  return { ${fnName} };`,
    '});',
    '',
  ].join('\n');
}
