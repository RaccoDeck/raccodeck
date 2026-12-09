import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, sep } from 'node:path';
import ts from 'typescript';

/** Read literal metadata and relative const references without evaluating modules. */
export function readStaticManifestProjection(root, file, manifestName, keys) {
  const sourceRoot = resolve(root, 'src') + sep;
  const sources = new Map(), resolving = new Set();
  function sourceAt(filePath) {
    const absolute = resolve(filePath);
    if (!absolute.startsWith(sourceRoot)) throw new Error('Static metadata reference outside src.');
    if (!sources.has(absolute)) sources.set(absolute, ts.createSourceFile(absolute, readFileSync(absolute, 'utf8'), ts.ScriptTarget.Latest, true));
    return sources.get(absolute);
  }
  function constant(source, name) {
    const identity = source.fileName + ':' + name;
    if (resolving.has(identity)) throw new Error('Static metadata constant cycle: ' + identity);
    resolving.add(identity);
    try {
      for (const statement of source.statements) {
        if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const)) {
          const declaration = statement.declarationList.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === name);
          if (declaration?.initializer) return value(source, declaration.initializer);
        }
        if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)
          || !statement.moduleSpecifier.text.startsWith('.')) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        const binding = bindings.elements.find(item => !item.isTypeOnly && item.name.text === name);
        if (!binding) continue;
        const target = resolve(dirname(source.fileName), statement.moduleSpecifier.text);
        const targetFile = existsSync(target + '.ts') ? target + '.ts' : target;
        return constant(sourceAt(targetFile), binding.propertyName?.text ?? binding.name.text);
      }
      throw new Error('Static metadata requires a literal const: ' + identity);
    } finally { resolving.delete(identity); }
  }
  function value(source, node) {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return value(source, node.expression);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) {
      const number = Number(node.text); if (!Number.isFinite(number)) throw new Error('Static metadata requires finite numbers.');
      return number;
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(node) && node.text === 'undefined') return undefined;
    if (ts.isIdentifier(node)) return constant(source, node.text);
    if (ts.isPrefixUnaryExpression(node) && [ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken].includes(node.operator)
      && ts.isNumericLiteral(node.operand)) return (node.operator === ts.SyntaxKind.MinusToken ? -1 : 1) * value(source, node.operand);
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(item => value(source, item));
    if (ts.isObjectLiteralExpression(node)) {
      const result = {};
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) throw new Error('Static metadata requires literal object properties.');
        const key = property.name.text;
        if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key) || Object.hasOwn(result, key)) throw new Error('Invalid static metadata property.');
        result[key] = value(source, property.initializer);
      }
      return result;
    }
    throw new Error('Unsupported static metadata expression: ' + ts.SyntaxKind[node.kind]);
  }
  const source = sourceAt(resolve(root, file));
  const declaration = source.statements.filter(s => ts.isVariableStatement(s) && (s.declarationList.flags & ts.NodeFlags.Const)).flatMap(s => [...s.declarationList.declarations])
    .find(d => ts.isIdentifier(d.name) && d.name.text === manifestName);
  if (!declaration?.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) throw new Error('Manifest must be a static object: ' + file);
  const projection = {};
  for (const property of declaration.initializer.properties) {
    if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) throw new Error('Manifest must use literal properties: ' + file);
    if (keys.includes(property.name.text)) {
      if (Object.hasOwn(projection, property.name.text)) throw new Error('Duplicate manifest metadata property: ' + file);
      projection[property.name.text] = value(source, property.initializer);
    }
  }
  return projection;
}
