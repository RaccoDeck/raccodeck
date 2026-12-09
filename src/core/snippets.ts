import type { FeatureRiskLevel, NetSuiteApi } from './feature-contract';

export interface SnippetInputDefinition {
  key: string;
  label: string;
  required: boolean;
}

export interface SnippetExample {
  label: string;
  value: string;
}

export interface SnippetFixtureTest {
  expectedIncludes: string[];
  name: string;
}

export interface DeclarativeSnippet {
  author: string;
  code: string;
  description: string;
  examples: SnippetExample[];
  id: string;
  inputs: SnippetInputDefinition[];
  license: string;
  output: 'code' | 'json' | 'markdown' | 'url';
  requiredApis: NetSuiteApi[];
  riskLevel: FeatureRiskLevel;
  tests: SnippetFixtureTest[];
  title: string;
}

export interface SnippetValidationResult {
  errors: string[];
  ok: boolean;
}

export interface SnippetTestResult {
  failures: string[];
  name: string;
  ok: boolean;
}

export const builtInSnippets: readonly DeclarativeSnippet[] = [
  {
    author: 'RaccoDeck maintainers',
    code: `const currentRecord = require('N/currentRecord').get();
const values = {};
currentRecord.getFields().forEach((fieldId) => {
  values[fieldId] = currentRecord.getValue({ fieldId });
});
return values;`,
    description: 'Read visible currentRecord field values from a page-context script.',
    examples: [{ label: 'Current record fields', value: 'Use from an authenticated record page.' }],
    id: 'current-record-field-values',
    inputs: [],
    license: 'MIT',
    output: 'json',
    requiredApis: ['N/currentRecord'],
    riskLevel: 'read',
    tests: [{ name: 'mentions currentRecord API', expectedIncludes: ['N/currentRecord', 'getFields', 'getValue'] }],
    title: 'Current record field values',
  },
  {
    author: 'RaccoDeck maintainers',
    code: `define(['N/search'], (search) => {
  const savedSearch = search.load({ id: 'customsearch_replace_me' });
  return savedSearch.run().getRange({ start: 0, end: 10 });
});`,
    description: 'Small read-only saved search loader scaffold.',
    examples: [{ label: 'Saved search smoke read', value: 'Replace customsearch_replace_me before use.' }],
    id: 'saved-search-load-smoke-read',
    inputs: [{ key: 'searchId', label: 'Saved search ID', required: true }],
    license: 'MIT',
    output: 'code',
    requiredApis: ['N/search'],
    riskLevel: 'export',
    tests: [{ name: 'uses N/search load', expectedIncludes: ['N/search', 'search.load', 'getRange'] }],
    title: 'Saved search load smoke read',
  },
  {
    author: 'RaccoDeck maintainers',
    code: `define(['N/query'], (query) => {
  return query.runSuiteQL({
    query: 'SELECT id, entityid FROM customer FETCH FIRST 10 ROWS ONLY',
  }).asMappedResults();
});`,
    description: 'Read-only SuiteQL SELECT template with a small row cap.',
    examples: [{ label: 'Customer sample', value: 'SELECT id, entityid FROM customer FETCH FIRST 10 ROWS ONLY' }],
    id: 'suiteql-select-template',
    inputs: [{ key: 'suiteql', label: 'SuiteQL SELECT', required: true }],
    license: 'MIT',
    output: 'code',
    requiredApis: ['N/query'],
    riskLevel: 'export',
    tests: [{ name: 'uses SuiteQL read API', expectedIncludes: ['N/query', 'runSuiteQL', 'SELECT'] }],
    title: 'SuiteQL SELECT template',
  },
];

export function validateSnippetDefinition(snippet: DeclarativeSnippet): SnippetValidationResult {
  const errors: string[] = [];
  if (!snippet.id.trim()) errors.push('id is required');
  if (!snippet.author.trim()) errors.push('author is required');
  if (!snippet.license.trim()) errors.push('license is required');
  if (!snippet.title.trim()) errors.push('title is required');
  if (!snippet.code.trim()) errors.push('code is required');
  if (snippet.riskLevel === 'write' || snippet.riskLevel === 'destructive') {
    errors.push('write/destructive snippets require a separate gated package');
  }
  return { errors, ok: errors.length === 0 };
}

export function runSnippetFixtureTests(snippet: DeclarativeSnippet): SnippetTestResult[] {
  return snippet.tests.map((test) => {
    const failures = test.expectedIncludes.filter((expected) => !snippet.code.includes(expected));
    return {
      failures,
      name: test.name,
      ok: failures.length === 0,
    };
  });
}

export function filterSnippets(snippets: readonly DeclarativeSnippet[], query: string): DeclarativeSnippet[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...snippets];
  return snippets.filter((snippet) =>
    [
      snippet.id,
      snippet.title,
      snippet.description,
      snippet.author,
      snippet.riskLevel,
      snippet.output,
      ...snippet.requiredApis,
    ].join(' ').toLowerCase().includes(normalized)
  );
}
