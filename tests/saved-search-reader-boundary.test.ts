import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { CoreModuleDependencyKind } from '../tools/check-core-module-boundary';

const PROJECT_ROOT = process.cwd();
const FORMULA_READER = 'src/core/netsuite/formula-inspection.ts';
const OPTION_READER = 'src/core/netsuite/field-options.ts';
const READERS = [FORMULA_READER, OPTION_READER];

interface Dependency {
  importer: string;
  kind: CoreModuleDependencyKind;
  line: number;
  names: string[];
  specifier: string;
  target?: string;
  typeOnly: boolean;
}
interface SourceAccess {
  read(file: string): string | undefined;
  resolve(importer: string, specifier: string): string | undefined;
}
const display = (file: string): string => relative(PROJECT_ROOT, file).replaceAll('\\', '/');

function projectAccess(): SourceAccess {
  const configPath = resolve(PROJECT_ROOT, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
  // Resolve the real extends/paths/compiler options without enumerating every
  // workspace source or generated build merely to inspect this small graph.
  const parsed = ts.parseJsonConfigFileContent(config.config, { ...ts.sys, readDirectory: () => [] }, PROJECT_ROOT);
  const errors = parsed.errors.filter((error) => error.code !== 18003); // No input enumeration is intentional.
  if (errors.length) throw new Error(errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'));
  return {
    read: (file) => existsSync(file) ? readFileSync(file, 'utf8') : undefined,
    resolve: (importer, specifier) => ts.resolveModuleName(specifier, importer, parsed.options, ts.sys).resolvedModule?.resolvedFileName,
  };
}

function dependencies(file: string, source: string, access: SourceAccess): Dependency[] {
  // Use the same TypeScript AST relation kinds as check-core-module-boundary.
  // That tool's exported scanner is deliberately limited to core -> modules;
  // this test additionally follows each reader's complete runtime dependency graph.
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const result: Dependency[] = [];
  const add = (node: ts.Node, specifier: string, kind: CoreModuleDependencyKind, typeOnly: boolean, names: string[] = []): void => {
    const target = access.resolve(file, specifier);
    result.push({ importer: file, kind, line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
      names, specifier, typeOnly, target: target ? resolve(target) : undefined });
  };
  for (const statement of ast.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : undefined;
      const typeOnly = Boolean(clause?.isTypeOnly || (!clause?.name && named?.length && named.every((item) => item.isTypeOnly)));
      add(statement, statement.moduleSpecifier.text, 'static-import', typeOnly,
        named?.map((item) => (item.propertyName ?? item.name).text) ?? []);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      const named = statement.exportClause && ts.isNamedExports(statement.exportClause) ? statement.exportClause.elements : undefined;
      add(statement, statement.moduleSpecifier.text, 'static-export',
        statement.isTypeOnly || Boolean(named?.length && named.every((item) => item.isTypeOnly)),
        named?.map((item) => (item.propertyName ?? item.name).text) ?? []);
    } else if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) {
      const value = statement.moduleReference.expression;
      if (value && ts.isStringLiteralLike(value)) add(statement, value.text, 'static-import', statement.isTypeOnly);
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const value = node.arguments[0];
      add(node, value && ts.isStringLiteralLike(value) ? value.text : '<non-literal dynamic import>', 'dynamic-import', false);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
      add(node, node.argument.literal.text, 'static-import', true);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return result;
}

function forbidden(dependency: Dependency): string | undefined {
  const path = dependency.target && display(dependency.target);
  // Feature-owned types would still reverse the shared ownership boundary.
  if (path?.startsWith('src/modules/')) return 'feature implementation or feature-owned contract';
  // Type-only contracts do not load their modules. In particular, traversing
  // FeatureContext's type imports would falsely load the UI and icon catalogue.
  if (dependency.typeOnly) return undefined;
  if (!path) return 'unresolved runtime dependency';
  if (/^src\/(?:ui\/|core\/ui-kit\/)/.test(path)) return 'UI or Workbench';
  if (/(?:^|\/)storage\//.test(path)) return 'storage';
  if (/^src\/core\/write\//.test(path)) return 'write service';
  // Local DOM readers do not need browser operation transports, including the
  // mixed read/write MAIN-world bridge and its dispatch message contracts.
  if (/^src\/core\/(?:page-bridge|messaging|browser)\//.test(path)) return 'browser operation transport';
  if (!path.startsWith('src/')) return 'runtime dependency outside the reviewed local source graph';
  return undefined;
}

function inspectGraph(start: string, access: SourceAccess) {
  const visited = new Set<string>();
  const violations: string[] = [];
  const edges: Dependency[] = [];
  const walk = (file: string, trail: string[]): void => {
    if (visited.has(file)) return;
    visited.add(file);
    const source = access.read(file);
    if (source === undefined) { violations.push(`${trail.join(' -> ')}: source unavailable`); return; }
    // JSON is a data leaf; declarations reached only via type imports are not walked.
    if (file.endsWith('.json')) return;
    for (const dependency of dependencies(file, source, access)) {
      edges.push(dependency);
      const next = `${display(file)}:${dependency.line} ${dependency.kind} ${dependency.specifier}`;
      const reason = forbidden(dependency);
      if (reason) violations.push(`${[...trail, next].join(' -> ')}: ${reason}`);
      else if (!dependency.typeOnly && dependency.target) walk(dependency.target, [...trail, next]);
    }
  };
  walk(resolve(PROJECT_ROOT, start), [start]);
  return { edges, violations, visited };
}

function virtualAccess(sources: Record<string, string>): SourceAccess {
  const files = new Map(Object.entries(sources).map(([path, source]) => [resolve(PROJECT_ROOT, path), source]));
  return {
    read: (file) => files.get(file),
    resolve: (importer, specifier) => {
      const base = specifier.startsWith('@/') ? resolve(PROJECT_ROOT, specifier.slice(2)) : resolve(dirname(importer), specifier);
      return [base, `${base}.ts`, `${base}/index.ts`].find((file) => files.has(file));
    },
  };
}

describe('Saved Search shared reader dependency boundaries', () => {
  it.each(READERS)('%s owns a runtime graph without feature implementations, UI, storage or operation transports', (reader) => {
    const graph = inspectGraph(reader, projectAccess());
    expect(graph.violations).toEqual([]);
    expect(graph.visited.size).toBeGreaterThan(1);
  });

  const consumers = [
    { file: 'src/modules/saved-search-exporter/module.entry.ts', reader: FORMULA_READER, names: ['collectFormulaReferences', 'serializeFormulaReferencesMarkdown'] },
    { file: 'src/modules/saved-search-exporter/module.entry.ts', reader: OPTION_READER, names: ['inspectFieldOptions', 'serializeFieldOptionsToMarkdown'] },
    { file: 'src/modules/formula-helper-documenter/module.runtime.ts', reader: FORMULA_READER, names: ['buildFormulaDocumentationReport', 'serializeFormulaReferencesMarkdown'] },
    { file: 'src/modules/field-option-inspector/module.entry.ts', reader: OPTION_READER, names: ['inspectFieldOptions', 'serializeFieldOptionsToMarkdown'] },
    { file: 'src/modules/multiselect-resizer/module.entry.ts', reader: OPTION_READER, names: ['inspectFieldOptions'] },
  ];
  it.each(consumers)('$file imports its reader bindings directly from $reader', ({ file, reader, names }) => {
    const access = projectAccess();
    const absolute = resolve(PROJECT_ROOT, file);
    const edges = dependencies(absolute, access.read(absolute)!, access);
    const direct = edges.filter((edge) => edge.kind === 'static-import' && !edge.typeOnly && edge.target === resolve(PROJECT_ROOT, reader));
    expect(direct.flatMap((edge) => edge.names)).toEqual(expect.arrayContaining(names));
    const ownDirectory = dirname(absolute);
    const peerReaders = edges.filter((edge) => edge.target &&
      /\/src\/modules\/(?:formula-helper-documenter|field-option-inspector)\//.test(edge.target.replaceAll('\\', '/')) &&
      !edge.target.startsWith(`${ownDirectory}/`) && !edge.target.startsWith(`${ownDirectory}\\`));
    expect(peerReaders).toEqual([]);
  });

  it.each([
    'export * from "../ui-kit/workbench";',
    'export { value } from "../ui-kit/workbench";',
    'import { value } from "../ui-kit/workbench"; export { value };',
    'export const load = () => import("../ui-kit/workbench");',
  ])('detects a forbidden transitive edge hidden behind a barrel: %s', (barrel) => {
    const access = virtualAccess({
      [OPTION_READER]: 'import { value } from "./barrel"; export { value };',
      'src/core/netsuite/barrel.ts': barrel,
      'src/core/ui-kit/workbench.ts': 'export const value = 1;',
    });
    expect(inspectGraph(OPTION_READER, access).violations).toEqual([expect.stringContaining('UI or Workbench')]);
  });

  it.each([
    ['../../modules/field-option-inspector/module.runtime', 'src/modules/field-option-inspector/module.runtime.ts', 'feature implementation'],
    ['../storage/preferences', 'src/core/storage/preferences.ts', 'storage'],
    ['../write/saved-search-draft', 'src/core/write/saved-search-draft.ts', 'write service'],
    ['../page-bridge/page-bridge', 'src/core/page-bridge/page-bridge.ts', 'browser operation transport'],
    ['../messaging/page-write-operations', 'src/core/messaging/page-write-operations.ts', 'browser operation transport'],
  ])('rejects the prohibited runtime dependency %s through a shared helper', (specifier, target, reason) => {
    const access = virtualAccess({
      [OPTION_READER]: 'export * from "./helper";',
      'src/core/netsuite/helper.ts': `export * from "${specifier}";`,
      [target]: 'export const value = 1;',
    });
    expect(inspectGraph(OPTION_READER, access).violations).toEqual([expect.stringContaining(reason)]);
  });

  it('does not load type-only graphs, while retaining mixed imports and forbidding feature-owned types', () => {
    const ui = 'src/core/ui-kit/workbench.ts';
    const typeOnly = virtualAccess({
      [OPTION_READER]: 'import type { API } from "../ui-kit/workbench"; export type { API } from "../ui-kit/workbench"; type Other = import("../ui-kit/workbench").API;',
      [ui]: 'import "../write/saved-search-draft"; export interface API {}',
    });
    const graph = inspectGraph(OPTION_READER, typeOnly);
    expect(graph.violations).toEqual([]); expect(graph.visited.size).toBe(1);
    const mixed = virtualAccess({
      [OPTION_READER]: 'import { type API, value } from "../ui-kit/workbench";',
      [ui]: 'export interface API {} export const value = 1;',
    });
    expect(inspectGraph(OPTION_READER, mixed).violations).toEqual([expect.stringContaining('UI or Workbench')]);
    const featureType = virtualAccess({
      [OPTION_READER]: 'import type { API } from "../../modules/field-option-inspector/module.entry";',
      'src/modules/field-option-inspector/module.entry.ts': 'export interface API {}',
    });
    expect(inspectGraph(OPTION_READER, featureType).violations).toEqual([expect.stringContaining('feature implementation or feature-owned contract')]);
  });

  it('follows aliased barrels once through cycles and rejects opaque dynamic imports', () => {
    const access = virtualAccess({
      [OPTION_READER]: 'export * from "@/src/core/netsuite/helper";',
      'src/core/netsuite/helper.ts': 'export * from "./field-options"; export const load = (path: string) => import(path);',
    });
    const graph = inspectGraph(OPTION_READER, access);
    expect(graph.visited.size).toBe(2);
    expect(graph.violations).toEqual([expect.stringContaining('<non-literal dynamic import>')]);
  });
});
