import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export type CoreModuleDependencyKind =
  | 'dynamic-import'
  | 'static-export'
  | 'static-import';

export interface CoreModuleDependency {
  importer: string;
  kind: CoreModuleDependencyKind;
  line: number;
  moduleImplementation: boolean;
  specifier: string;
  target: string;
}

export interface CoreModuleDependencyDebt {
  importer: string;
  specifier: string;
}

export interface CoreModuleBoundaryReport {
  dependencies: CoreModuleDependency[];
  missingDeclaredDebt: CoreModuleDependencyDebt[];
  unexpectedDependencies: CoreModuleDependency[];
}

/**
 * Transitional schema/config dependencies that still point from core into a
 * feature directory. This list is a ratchet: additions fail the boundary
 * check, and removals require deleting the matching declaration here.
 */
export const CORE_MODULE_SCHEMA_DEBT = Object.freeze<CoreModuleDependencyDebt[]>([]);

function normalizePath(value: string): string {
  return value.split(sep).join('/');
}

function listTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(path);
    return entry.isFile() && /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function moduleTarget(
  projectRoot: string,
  importerPath: string,
  specifier: string,
): string | undefined {
  if (specifier.startsWith('.')) {
    const target = normalizePath(relative(projectRoot, resolve(dirname(importerPath), specifier)));
    return target === 'src/modules' || target.startsWith('src/modules/')
      ? target
      : undefined;
  }

  const normalized = specifier.replaceAll('\\', '/').replace(/^@\//, 'src/');
  return normalized === 'src/modules' || normalized.startsWith('src/modules/')
    ? normalized
    : undefined;
}

function isModuleImplementationTarget(target: string): boolean {
  const basename = target.split('/').at(-1) ?? '';
  return /^(?:background|content|fusion|lifecycle|main-world|module|secured)(?:[.-].*)?\.entry$/i.test(basename) ||
    /^module\.definition$/i.test(basename);
}

function dependencyKey(dependency: Pick<CoreModuleDependencyDebt, 'importer' | 'specifier'>): string {
  return `${dependency.importer}\u0000${dependency.specifier}`;
}

function scanFile(projectRoot: string, filePath: string): CoreModuleDependency[] {
  const source = readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const importer = normalizePath(relative(projectRoot, filePath));
  const dependencies: CoreModuleDependency[] = [];

  function record(
    specifierNode: ts.StringLiteralLike,
    kind: CoreModuleDependencyKind,
  ): void {
    const specifier = specifierNode.text;
    const target = moduleTarget(projectRoot, filePath, specifier);
    if (!target) return;
    dependencies.push({
      importer,
      kind,
      line: sourceFile.getLineAndCharacterOfPosition(specifierNode.getStart(sourceFile)).line + 1,
      moduleImplementation: isModuleImplementationTarget(target),
      specifier,
      target,
    });
  }

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      record(statement.moduleSpecifier, 'static-import');
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      record(statement.moduleSpecifier, 'static-export');
    }
  }

  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      record(node.arguments[0], 'dynamic-import');
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);

  return dependencies;
}

export function scanCoreModuleBoundary(
  projectRoot = process.cwd(),
): CoreModuleBoundaryReport {
  const normalizedRoot = resolve(projectRoot);
  const coreRoot = join(normalizedRoot, 'src', 'core');
  const dependencies = listTypeScriptFiles(coreRoot)
    .flatMap((filePath) => scanFile(normalizedRoot, filePath))
    .sort((left, right) =>
      dependencyKey(left).localeCompare(dependencyKey(right)) ||
      left.kind.localeCompare(right.kind),
    );
  const declaredDebt = new Set(CORE_MODULE_SCHEMA_DEBT.map(dependencyKey));
  const discovered = new Set(dependencies.map(dependencyKey));

  return {
    dependencies,
    missingDeclaredDebt: CORE_MODULE_SCHEMA_DEBT.filter(
      (dependency) => !discovered.has(dependencyKey(dependency)),
    ),
    unexpectedDependencies: dependencies.filter(
      (dependency) => !declaredDebt.has(dependencyKey(dependency)),
    ),
  };
}

function formatDependency(dependency: CoreModuleDependency): string {
  return `${dependency.importer}:${dependency.line} -> ${dependency.specifier} (${dependency.kind})`;
}

const cliEntryPath = normalizePath(resolve('tools', 'check-core-module-boundary.ts'));
const invokedAsCli = process.argv.slice(1).some((argument) =>
  !argument.startsWith('-') && normalizePath(resolve(argument)) === cliEntryPath,
);
const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedAsCli || invokedPath === import.meta.url) {
  const report = scanCoreModuleBoundary();
  if (report.unexpectedDependencies.length > 0 || report.missingDeclaredDebt.length > 0) {
    for (const dependency of report.unexpectedDependencies) {
      console.error(`Unexpected core-to-module dependency: ${formatDependency(dependency)}`);
    }
    for (const dependency of report.missingDeclaredDebt) {
      console.error(`Remove resolved core-to-module debt declaration: ${dependencyKey(dependency)}`);
    }
    process.exitCode = 1;
  } else {
    console.log(`Core-to-module boundary: ${report.dependencies.length} declared schema/config dependencies, 0 unexpected.`);
  }
}
