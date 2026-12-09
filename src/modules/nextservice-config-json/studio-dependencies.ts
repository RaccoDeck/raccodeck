import type { JsonPath } from './studio-document';

export type FsmDependencyCategory =
  | 'customfield'
  | 'customrecord'
  | 'script'
  | 'scriptdeployment'
  | 'workflow'
  | 'file'
  | 'customform'
  | 'savedsearch';

export interface FsmDependencyOccurrence {
  path: JsonPath;
  raw?: string;
  sourceContext?: string;
}

export interface FsmExtractedDependency {
  identifier: string;
  category: FsmDependencyCategory;
  occurrences: FsmDependencyOccurrence[];
}

export interface FsmDependencyScanResult {
  dependencies: FsmExtractedDependency[];
  totalReferences: number;
  byCategory: Record<FsmDependencyCategory, number>;
}

const CUSTOM_FIELD_PATTERN = /\b(cust(?:body|col|record|entity|event|item|itemnumber)_[a-z0-9_]+)\b/gi;
const CUSTOM_RECORD_PATTERN = /\b(customrecord_[a-z0-9_]+)\b/gi;
const CUSTOM_SCRIPT_PATTERN = /\b(customscript_[a-z0-9_]+)\b/gi;
const CUSTOM_DEPLOY_PATTERN = /\b(customdeploy_[a-z0-9_]+)\b/gi;
const CUSTOM_WORKFLOW_PATTERN = /\b(customworkflow_[a-z0-9_]+)\b/gi;
const SAVED_SEARCH_PATTERN = /\b(customsearch_[a-z0-9_]+)\b/gi;
const FILE_PATH_PATTERN = /(?:\/SuiteScripts\/|suiteapp\/)[a-zA-Z0-9_\-\.\/]+\.[a-zA-Z0-9]+/gi;

const FORM_KEYS = new Set(['customform', 'formid', 'entryform', 'transactionform', 'printform']);

function formatPath(path: JsonPath): string {
  return path.map(String).join('.') || '$';
}

/**
 * Scans an FSM configuration document object and extracts all NetSuite customization
 * references, with exact JSON paths and locations.
 */
export function extractFsmDependencies(root: unknown): FsmDependencyScanResult {
  const map = new Map<string, FsmExtractedDependency>();
  let totalReferences = 0;

  function register(id: string, category: FsmDependencyCategory, path: JsonPath, sourceContext?: string) {
    const normalized = id.trim().toLowerCase();
    if (!normalized) return;
    totalReferences++;
    const key = `${category}:${normalized}`;
    let item = map.get(key);
    if (!item) {
      item = { identifier: normalized, category, occurrences: [] };
      map.set(key, item);
    }
    item.occurrences.push({ path: [...path], sourceContext: sourceContext || formatPath(path) });
  }

  function scanString(text: string, path: JsonPath) {
    if (!text || text.length > 500_000) return;

    // Scan Custom Fields
    CUSTOM_FIELD_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = CUSTOM_FIELD_PATTERN.exec(text)) !== null) {
      register(match[1], 'customfield', path, match[0]);
    }

    // Scan Custom Records
    CUSTOM_RECORD_PATTERN.lastIndex = 0;
    while ((match = CUSTOM_RECORD_PATTERN.exec(text)) !== null) {
      register(match[1], 'customrecord', path, match[0]);
    }

    // Scan Scripts
    CUSTOM_SCRIPT_PATTERN.lastIndex = 0;
    while ((match = CUSTOM_SCRIPT_PATTERN.exec(text)) !== null) {
      register(match[1], 'script', path, match[0]);
    }

    // Scan Script Deployments
    CUSTOM_DEPLOY_PATTERN.lastIndex = 0;
    while ((match = CUSTOM_DEPLOY_PATTERN.exec(text)) !== null) {
      register(match[1], 'scriptdeployment', path, match[0]);
    }

    // Scan Workflows
    CUSTOM_WORKFLOW_PATTERN.lastIndex = 0;
    while ((match = CUSTOM_WORKFLOW_PATTERN.exec(text)) !== null) {
      register(match[1], 'workflow', path, match[0]);
    }

    // Scan Saved Searches
    SAVED_SEARCH_PATTERN.lastIndex = 0;
    while ((match = SAVED_SEARCH_PATTERN.exec(text)) !== null) {
      register(match[1], 'savedsearch', path, match[0]);
    }

    // Scan File Paths
    FILE_PATH_PATTERN.lastIndex = 0;
    while ((match = FILE_PATH_PATTERN.exec(text)) !== null) {
      register(match[0], 'file', path, match[0]);
    }
  }

  let visited = 0;
  function visit(node: unknown, path: JsonPath) {
    if (++visited > 100_000) return;
    if (node === null || node === undefined) return;

    if (typeof node === 'string') {
      scanString(node, path);
      return;
    }

    if (typeof node === 'number') {
      const lastKey = String(path.at(-1) ?? '').toLowerCase();
      if (FORM_KEYS.has(lastKey) && Number.isInteger(node) && node > 0) {
        register(String(node), 'customform', path, `Form #${node}`);
      }
      return;
    }

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        visit(node[i], [...path, i]);
      }
      return;
    }

    if (typeof node === 'object') {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        // A property key itself might be a custom field identifier, e.g. element: { custbody_my_field: { ... } }
        CUSTOM_FIELD_PATTERN.lastIndex = 0;
        let keyMatch: RegExpExecArray | null;
        while ((keyMatch = CUSTOM_FIELD_PATTERN.exec(key)) !== null) {
          register(keyMatch[1], 'customfield', [...path, key], `Key: ${key}`);
        }

        CUSTOM_RECORD_PATTERN.lastIndex = 0;
        while ((keyMatch = CUSTOM_RECORD_PATTERN.exec(key)) !== null) {
          register(keyMatch[1], 'customrecord', [...path, key], `Key: ${key}`);
        }

        visit(child, [...path, key]);
      }
    }
  }

  visit(root, []);

  const dependencies = Array.from(map.values()).sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.identifier.localeCompare(b.identifier);
  });

  const byCategory: Record<FsmDependencyCategory, number> = {
    customfield: 0,
    customrecord: 0,
    script: 0,
    scriptdeployment: 0,
    workflow: 0,
    file: 0,
    customform: 0,
    savedsearch: 0,
  };

  for (const dep of dependencies) {
    byCategory[dep.category]++;
  }

  return { dependencies, totalReferences, byCategory };
}
