import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/');
}

function collectProductionFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectProductionFiles(path);
    return entry.isFile() && /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(entry.name)
      ? [normalizePath(path)]
      : [];
  });
}

interface AuditIntentDescriptor {
  actionId: string;
  operation: string;
}

interface ParsedSource {
  source: string;
  sourceFile: ts.SourceFile;
}

interface DomainSourceRegistration {
  expected: readonly string[];
  file: string;
  kind: 'function-returns' | 'object-property' | 'type-property';
  name: string;
  propertyName?: string;
}

interface WrapperCallsiteRegistration {
  callsites: Readonly<Record<string, number>>;
  symbol: string;
}

interface ProducerRegistration {
  actionDomainSources: readonly DomainSourceRegistration[];
  actionIds: readonly string[];
  authorizeCallCount: number;
  beginCallCount: number;
  file: string;
  operationDomainSources: readonly DomainSourceRegistration[];
  operations: readonly string[];
  wrapper?: WrapperCallsiteRegistration;
}

function normalizeExpression(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const PARSED_SOURCE_CACHE = new Map<string, ParsedSource>();

function parseSource(filePath: string, source?: string): ParsedSource {
  if (source === undefined) {
    const cached = PARSED_SOURCE_CACHE.get(filePath);
    if (cached) return cached;
  }
  const sourceText = source ?? readFileSync(filePath, 'utf8');
  const parsed = {
    source: sourceText,
    sourceFile: ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true),
  };
  if (source === undefined) PARSED_SOURCE_CACHE.set(filePath, parsed);
  return parsed;
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function getStaticString(expression: ts.Expression): string | undefined {
  const current = unwrapExpression(expression);
  if (ts.isStringLiteralLike(current)) return current.text;
  if (
    ts.isBinaryExpression(current)
    && current.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = getStaticString(current.left);
    const right = getStaticString(current.right);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  return undefined;
}

function getStaticPropertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return ts.isComputedPropertyName(name) ? getStaticString(name.expression) : undefined;
}

function getAuditPropertyExpression(
  property: ts.ObjectLiteralElementLike,
  propertyName: 'actionId' | 'operation',
  sourceFile: ts.SourceFile,
): string | undefined {
  if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
    return undefined;
  }
  if (getStaticPropertyName(property.name) !== propertyName) return undefined;
  return normalizeExpression(
    ts.isPropertyAssignment(property)
      ? unwrapExpression(property.initializer).getText(sourceFile)
      : property.name.getText(sourceFile),
  );
}

function collectImportBindings(sourceFile: ts.SourceFile, importedName: string): {
  directNames: Set<string>;
  namespaceNames: Set<string>;
} {
  const directNames = new Set<string>();
  const namespaceNames = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings) continue;
    const bindings = statement.importClause.namedBindings;
    if (ts.isNamespaceImport(bindings)) {
      namespaceNames.add(bindings.name.text);
      continue;
    }
    for (const element of bindings.elements) {
      if ((element.propertyName ?? element.name).text === importedName) {
        directNames.add(element.name.text);
      }
    }
  }
  return { directNames, namespaceNames };
}

const ALIAS_INITIALIZER_CACHE = new WeakMap<ts.SourceFile, Map<string, ts.Expression>>();

function collectAliasInitializers(sourceFile: ts.SourceFile): Map<string, ts.Expression> {
  const cached = ALIAS_INITIALIZER_CACHE.get(sourceFile);
  if (cached) return cached;
  const aliases = new Map<string, ts.Expression>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer
    ) {
      aliases.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  ALIAS_INITIALIZER_CACHE.set(sourceFile, aliases);
  return aliases;
}

interface ObjectBindingAlias {
  initializer: ts.Expression;
  propertyName: string;
}

const OBJECT_BINDING_ALIAS_CACHE = new WeakMap<
  ts.SourceFile,
  Map<string, ObjectBindingAlias>
>();

function collectObjectBindingAliases(sourceFile: ts.SourceFile): Map<string, ObjectBindingAlias> {
  const cached = OBJECT_BINDING_ALIAS_CACHE.get(sourceFile);
  if (cached) return cached;
  const aliases = new Map<string, ObjectBindingAlias>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isObjectBindingPattern(node.name)
      && node.initializer
    ) {
      for (const element of node.name.elements) {
        if (!ts.isIdentifier(element.name)) continue;
        const propertyName = element.propertyName
          ? getStaticPropertyName(element.propertyName)
          : element.name.text;
        if (propertyName) {
          aliases.set(element.name.text, { initializer: node.initializer, propertyName });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  OBJECT_BINDING_ALIAS_CACHE.set(sourceFile, aliases);
  return aliases;
}

function referencesTypedConstructorApi(
  expression: ts.PropertyAccessExpression,
  sourceFile: ts.SourceFile,
  apiName: string,
): boolean {
  const receiver = unwrapExpression(expression.expression);
  if (!ts.isPropertyAccessExpression(receiver) || receiver.expression.kind !== ts.SyntaxKind.ThisKeyword) return false;
  let owner: ts.Node | undefined = expression.parent;
  while (owner && !ts.isClassDeclaration(owner) && !ts.isClassExpression(owner)) owner = owner.parent;
  if (!owner || (!ts.isClassDeclaration(owner) && !ts.isClassExpression(owner))) return false;
  const constructor = owner.members.find(ts.isConstructorDeclaration);
  const parameter = constructor?.parameters.find((entry) => ts.isIdentifier(entry.name) && entry.name.text === receiver.name.text
    && entry.modifiers?.some((modifier) => [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.ReadonlyKeyword].includes(modifier.kind)));
  if (!parameter?.type || !ts.isTypeReferenceNode(parameter.type) || !ts.isIdentifier(parameter.type.typeName)) return false;
  const typeName = parameter.type.typeName.text;
  const contract = sourceFile.statements.find((statement) => ts.isInterfaceDeclaration(statement) && statement.name.text === typeName);
  if (!contract || !ts.isInterfaceDeclaration(contract)) return false;
  const property = contract.members.find((member) => ts.isPropertySignature(member) && getStaticPropertyName(member.name) === expression.name.text);
  return !!property && ts.isPropertySignature(property) && !!property.type && ts.isTypeQueryNode(property.type)
    && ts.isIdentifier(property.type.exprName) && collectImportBindings(sourceFile, apiName).directNames.has(property.type.exprName.text);
}

function expressionReferencesApi(
  expression: ts.Expression,
  apiName: string,
  sourceFile: ts.SourceFile,
  seenAliases = new Set<string>(),
  bindings = collectImportBindings(sourceFile, apiName),
  aliases = collectAliasInitializers(sourceFile),
  objectAliases = collectObjectBindingAliases(sourceFile),
): boolean {
  const current = unwrapExpression(expression);
  const { directNames, namespaceNames } = bindings;
  if (ts.isIdentifier(current)) {
    if (directNames.has(current.text)) return true;
    if (seenAliases.has(current.text)) return false;
    if (objectAliases.get(current.text)?.propertyName === apiName) return true;
    const initializer = aliases.get(current.text);
    if (!initializer) return false;
    seenAliases.add(current.text);
    return expressionReferencesApi(
      initializer,
      apiName,
      sourceFile,
      seenAliases,
      bindings,
      aliases,
      objectAliases,
    );
  }
  if (ts.isPropertyAccessExpression(current)) {
    return referencesTypedConstructorApi(current, sourceFile, apiName) || current.name.text === apiName
      && (!ts.isIdentifier(current.expression)
        || namespaceNames.has(current.expression.text)
        || current.expression.text === 'runtime'
        || current.expression.text === 'options'
        || current.expression.text === 'dependencies');
  }
  if (ts.isElementAccessExpression(current) && current.argumentExpression) {
    return getStaticString(current.argumentExpression) === apiName;
  }
  if (ts.isBinaryExpression(current)) {
    return expressionReferencesApi(
      current.left,
      apiName,
      sourceFile,
      new Set(seenAliases),
      bindings,
      aliases,
      objectAliases,
    ) || expressionReferencesApi(
      current.right,
      apiName,
      sourceFile,
      new Set(seenAliases),
      bindings,
      aliases,
      objectAliases,
    );
  }
  if (ts.isConditionalExpression(current)) {
    return expressionReferencesApi(
      current.whenTrue,
      apiName,
      sourceFile,
      new Set(seenAliases),
      bindings,
      aliases,
      objectAliases,
    ) || expressionReferencesApi(
      current.whenFalse,
      apiName,
      sourceFile,
      new Set(seenAliases),
      bindings,
      aliases,
      objectAliases,
    );
  }
  return false;
}

const API_CALL_CACHE = new WeakMap<
  ts.SourceFile,
  Map<string, ts.CallExpression[]>
>();

function collectApiCalls(sourceFile: ts.SourceFile, apiName: string): ts.CallExpression[] {
  const cached = API_CALL_CACHE.get(sourceFile)?.get(apiName);
  if (cached) return cached;
  const calls: ts.CallExpression[] = [];
  const bindings = collectImportBindings(sourceFile, apiName);
  const aliases = collectAliasInitializers(sourceFile);
  const objectAliases = collectObjectBindingAliases(sourceFile);
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node)
      && expressionReferencesApi(
        node.expression,
        apiName,
        sourceFile,
        new Set(),
        bindings,
        aliases,
        objectAliases,
      )
    ) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  let sourceCache = API_CALL_CACHE.get(sourceFile);
  if (!sourceCache) {
    sourceCache = new Map();
    API_CALL_CACHE.set(sourceFile, sourceCache);
  }
  sourceCache.set(apiName, calls);
  return calls;
}

function findLocalFunctions(sourceFile: ts.SourceFile, name: string): ts.FunctionLikeDeclaration[] {
  const functions: ts.FunctionLikeDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) functions.push(node);
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === name
      && node.initializer
      && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      functions.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return functions;
}

function collectFunctionReturns(declaration: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!declaration.body) return [];
  if (!ts.isBlock(declaration.body)) return [declaration.body];
  const returns: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (node !== declaration.body && ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) returns.push(node.expression);
    ts.forEachChild(node, visit);
  };
  visit(declaration.body);
  return returns;
}

function findIdentifierSource(
  sourceFile: ts.SourceFile,
  identifier: ts.Identifier,
): ts.Expression | undefined {
  const candidates: Array<{ expression: ts.Expression; position: number }> = [];
  const visit = (node: ts.Node): void => {
    if (node.getStart(sourceFile) >= identifier.getStart(sourceFile)) return;
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name) && node.name.text === identifier.text) {
        candidates.push({ expression: node.initializer, position: node.getStart(sourceFile) });
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          if (ts.isIdentifier(element.name) && element.name.text === identifier.text) {
            candidates.push({ expression: node.initializer, position: node.getStart(sourceFile) });
          }
        }
      }
    }
    if (
      ts.isForOfStatement(node)
      && ts.isVariableDeclarationList(node.initializer)
      && node.initializer.declarations.some((declaration) =>
        ts.isIdentifier(declaration.name) && declaration.name.text === identifier.text)
    ) {
      candidates.push({ expression: node.expression, position: node.getStart(sourceFile) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return candidates.sort((left, right) => right.position - left.position)[0]?.expression;
}

function resolveAuditDescriptors(
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
  environment = new Map<string, ts.Expression>(),
  seen = new Set<number>(),
): AuditIntentDescriptor[] {
  const current = unwrapExpression(expression);
  const position = current.getStart(sourceFile);
  if (seen.has(position)) return [];
  seen.add(position);
  if (ts.isObjectLiteralExpression(current)) {
    const actionId = current.properties
      .map((property) => getAuditPropertyExpression(property, 'actionId', sourceFile))
      .find((value) => value !== undefined);
    const operation = current.properties
      .map((property) => getAuditPropertyExpression(property, 'operation', sourceFile))
      .find((value) => value !== undefined);
    if (actionId && operation) return [{ actionId, operation }];
    return current.properties.flatMap((property) =>
      ts.isSpreadAssignment(property)
        ? resolveAuditDescriptors(property.expression, sourceFile, environment, new Set(seen))
        : [],
    );
  }
  if (ts.isIdentifier(current)) {
    const mapped = environment.get(current.text);
    if (mapped) {
      const remainingEnvironment = new Map(environment);
      remainingEnvironment.delete(current.text);
      return resolveAuditDescriptors(
        mapped,
        sourceFile,
        remainingEnvironment,
        new Set(seen),
      );
    }
    const source = findIdentifierSource(sourceFile, current);
    return source
      ? resolveAuditDescriptors(source, sourceFile, environment, new Set(seen))
      : [];
  }
  if (ts.isConditionalExpression(current)) {
    return [current.whenTrue, current.whenFalse].flatMap((branch) =>
      resolveAuditDescriptors(branch, sourceFile, environment, new Set(seen)),
    );
  }
  if (ts.isCallExpression(current)) {
    if (
      ts.isPropertyAccessExpression(current.expression)
      && current.expression.name.text === 'map'
      && current.arguments[0]
      && (ts.isArrowFunction(current.arguments[0]) || ts.isFunctionExpression(current.arguments[0]))
    ) {
      return collectFunctionReturns(current.arguments[0]).flatMap((returned) =>
        resolveAuditDescriptors(returned, sourceFile, environment, new Set(seen)),
      );
    }
    const callee = unwrapExpression(current.expression);
    if (ts.isIdentifier(callee)) {
      return findLocalFunctions(sourceFile, callee.text).flatMap((declaration) => {
        const callEnvironment = new Map(environment);
        declaration.parameters.forEach((parameter, index) => {
          if (ts.isIdentifier(parameter.name) && current.arguments[index]) {
            callEnvironment.set(parameter.name.text, current.arguments[index]);
          }
        });
        return collectFunctionReturns(declaration).flatMap((returned) =>
          resolveAuditDescriptors(returned, sourceFile, callEnvironment, new Set(seen)),
        );
      });
    }
  }
  return [];
}

function collectLinkedAuditIntentDescriptors(filePath: string): AuditIntentDescriptor[] {
  const { sourceFile } = parseSource(filePath);
  const descriptors = collectApiCalls(sourceFile, 'beginHighRiskAction').flatMap((call) =>
    call.arguments[0] ? resolveAuditDescriptors(call.arguments[0], sourceFile) : [],
  );
  return descriptors
    .filter((descriptor, index, all) => all.findIndex((candidate) =>
      candidate.actionId === descriptor.actionId && candidate.operation === descriptor.operation) === index)
    .sort((left, right) => `${left.actionId}:${left.operation}`.localeCompare(`${right.actionId}:${right.operation}`));
}

function collectPossibleStaticStrings(
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
  environment = new Map<string, ts.Expression>(),
  seen = new Set<number>(),
): string[] {
  const current = unwrapExpression(expression);
  const position = current.getStart(sourceFile);
  if (seen.has(position)) return [];
  seen.add(position);
  if (ts.isStringLiteralLike(current)) return [current.text];
  if (ts.isIdentifier(current)) {
    const mapped = environment.get(current.text);
    if (mapped) {
      const remainingEnvironment = new Map(environment);
      remainingEnvironment.delete(current.text);
      return collectPossibleStaticStrings(
        mapped,
        sourceFile,
        remainingEnvironment,
        new Set(seen),
      );
    }
    const source = findIdentifierSource(sourceFile, current);
    return source
      ? collectPossibleStaticStrings(source, sourceFile, environment, new Set(seen))
      : [];
  }
  if (ts.isConditionalExpression(current)) {
    return [current.whenTrue, current.whenFalse].flatMap((branch) =>
      collectPossibleStaticStrings(branch, sourceFile, environment, new Set(seen)),
    );
  }
  if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = collectPossibleStaticStrings(current.left, sourceFile, environment, new Set(seen));
    const right = collectPossibleStaticStrings(current.right, sourceFile, environment, new Set(seen));
    return left.flatMap((leftValue) => right.map((rightValue) => leftValue + rightValue));
  }
  if (ts.isTemplateExpression(current)) {
    let values = [current.head.text];
    for (const span of current.templateSpans) {
      const substitutions = collectPossibleStaticStrings(
        span.expression,
        sourceFile,
        environment,
        new Set(seen),
      );
      if (substitutions.length === 0) return [];
      values = values.flatMap((prefix) =>
        substitutions.map((substitution) => prefix + substitution + span.literal.text),
      );
    }
    return values;
  }
  if (ts.isCallExpression(current)) {
    const callee = unwrapExpression(current.expression);
    if (ts.isIdentifier(callee)) {
      return findLocalFunctions(sourceFile, callee.text).flatMap((declaration) => {
        const callEnvironment = new Map(environment);
        declaration.parameters.forEach((parameter, index) => {
          if (ts.isIdentifier(parameter.name) && current.arguments[index]) {
            callEnvironment.set(parameter.name.text, current.arguments[index]);
          }
        });
        return collectFunctionReturns(declaration).flatMap((returned) =>
          collectPossibleStaticStrings(returned, sourceFile, callEnvironment, new Set(seen)),
        );
      });
    }
  }
  return [];
}

function collectObjectPropertyDomain(filePath: string, propertyName: string): string[] {
  const { sourceFile } = parseSource(filePath);
  const values: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (
          (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property))
          && getStaticPropertyName(property.name) === propertyName
        ) {
          const expression = ts.isPropertyAssignment(property) ? property.initializer : property.name;
          values.push(...collectPossibleStaticStrings(expression, sourceFile));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...new Set(values)].sort();
}

function collectFunctionReturnDomain(filePath: string, functionName: string): string[] {
  const { sourceFile } = parseSource(filePath);
  return [...new Set(findLocalFunctions(sourceFile, functionName).flatMap((declaration) =>
    collectFunctionReturns(declaration).flatMap((returned) =>
      collectPossibleStaticStrings(returned, sourceFile),
    ),
  ))].sort();
}

function collectLiteralTypeValues(type: ts.TypeNode, propertyName?: string): string[] {
  if (ts.isLiteralTypeNode(type) && ts.isStringLiteralLike(type.literal)) return [type.literal.text];
  if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
    return type.types.flatMap((member) => collectLiteralTypeValues(member, propertyName));
  }
  if (ts.isParenthesizedTypeNode(type)) return collectLiteralTypeValues(type.type, propertyName);
  if (propertyName && ts.isTypeLiteralNode(type)) {
    return type.members.flatMap((member) =>
      ts.isPropertySignature(member)
      && member.type
      && member.name
      && getStaticPropertyName(member.name) === propertyName
        ? collectLiteralTypeValues(member.type)
        : [],
    );
  }
  return [];
}

function collectTypeDomain(filePath: string, typeName: string, propertyName?: string): string[] {
  const { sourceFile } = parseSource(filePath);
  const values: string[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === typeName) {
      values.push(...collectLiteralTypeValues(statement.type, propertyName));
    }
    if (ts.isInterfaceDeclaration(statement) && statement.name.text === typeName && propertyName) {
      values.push(...statement.members.flatMap((member) =>
        ts.isPropertySignature(member)
        && member.type
        && member.name
        && getStaticPropertyName(member.name) === propertyName
          ? collectLiteralTypeValues(member.type)
          : [],
      ));
    }
  }
  return [...new Set(values)].sort();
}

function collectDomainSource(registration: DomainSourceRegistration): string[] {
  if (registration.kind === 'object-property') {
    return collectObjectPropertyDomain(registration.file, registration.name);
  }
  if (registration.kind === 'function-returns') {
    return collectFunctionReturnDomain(registration.file, registration.name);
  }
  return collectTypeDomain(registration.file, registration.name, registration.propertyName);
}

function countImportedSymbolCalls(
  sourceFile: ts.SourceFile,
  symbol: string,
  includeLocalSymbol = false,
): number {
  const bindings = collectImportBindings(sourceFile, symbol);
  if (includeLocalSymbol) bindings.directNames.add(symbol);
  const aliases = collectAliasInitializers(sourceFile);
  const objectAliases = collectObjectBindingAliases(sourceFile);
  const referencesSymbol = (
    expression: ts.Expression,
    seenAliases = new Set<string>(),
  ): boolean => {
    const current = unwrapExpression(expression);
    if (ts.isIdentifier(current)) {
      if (bindings.directNames.has(current.text)) return true;
      if (seenAliases.has(current.text)) return false;
      if (objectAliases.get(current.text)?.propertyName === symbol) return true;
      const initializer = aliases.get(current.text);
      if (!initializer) return false;
      seenAliases.add(current.text);
      return referencesSymbol(initializer, seenAliases);
    }
    if (ts.isPropertyAccessExpression(current)) {
      return current.name.text === symbol
        && ts.isIdentifier(current.expression)
        && bindings.namespaceNames.has(current.expression.text);
    }
    if (ts.isElementAccessExpression(current) && current.argumentExpression) {
      return getStaticString(current.argumentExpression) === symbol;
    }
    return false;
  };
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && referencesSymbol(node.expression)) count += 1;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

function collectImportedSymbolCallsites(
  symbol: string,
  ownerFile: string,
): Record<string, number> {
  return Object.fromEntries(PRODUCTION_FILES.flatMap((filePath) => {
    const count = countImportedSymbolCalls(
      parseSource(filePath).sourceFile,
      symbol,
      filePath === ownerFile,
    );
    return count > 0 ? [[filePath, count] as const] : [];
  }));
}

function collectRestrictedApiReferences(source: string, apiNames: readonly string[]): string[] {
  const { sourceFile } = parseSource('restricted-api-fixture.ts', source);
  const findings = new Set<string>();
  const apiSet = new Set(apiNames);
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node)) {
      const importedName = (node.propertyName ?? node.name).text;
      if (apiSet.has(importedName)) findings.add(importedName);
    } else if (ts.isPropertyAccessExpression(node) && apiSet.has(node.name.text)) {
      findings.add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && node.argumentExpression) {
      const name = getStaticString(node.argumentExpression);
      if (name && apiSet.has(name)) findings.add(name);
    } else if (ts.isBindingElement(node) && node.propertyName) {
      const name = getStaticPropertyName(node.propertyName);
      if (name && apiSet.has(name)) findings.add(name);
    } else if (ts.isIdentifier(node) && apiSet.has(node.text)) {
      findings.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...findings].sort();
}

function collectObjectPropertyOccurrences(
  source: string | ts.SourceFile,
  propertyName: string,
): number {
  const sourceFile = typeof source === 'string'
    ? parseSource('object-property-fixture.ts', source).sourceFile
    : source;
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      count += node.properties.filter((property) =>
        property.name && getStaticPropertyName(property.name) === propertyName).length;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

const LEGACY_API_OWNER = 'src/core/storage/write-power-mode.ts';
const AUDIT_STORAGE_CLIENT = 'src/core/storage/audit-storage-client.ts';
const BACKGROUND_MUTATION_OWNERS = new Set([
  'entrypoints/background.ts',
  'src/core/storage/audit-storage-background.ts',
]);
const LEGACY_MUTATION_OWNERS = new Set([
  'src/core/messaging/audit-storage-mutations.ts',
  'src/core/storage/audit-storage-background.ts',
  LEGACY_API_OWNER,
]);
const PRODUCTION_FILES = ['entrypoints', 'public', 'src']
  .flatMap((root) => collectProductionFiles(root))
  .sort();

const PAGE_WRITE_RUNNER = 'src/core/page-bridge/page-write-runner.ts';
const FSM_AUDIT_PRODUCER = 'src/modules/nextservice-config-json/studio-account-mutations.ts';
const SCRIPT_NOTE_RANGE_PRODUCER = 'src/modules/sublist-pagination-enhancer/script-note-range-probe.ts';
const FSM_AUDIT_HOST = 'src/modules/nextservice-config-json/studio-account-host.ts';
const FSM_MUTATION_CONTRACT = 'src/core/page-bridge/fsm-mutation-contract.ts';
const FSM_OPERATIONS = ['fsmConfigurationUpdateWithBackup', 'fsmConfigurationCreateVersion', 'fsmConfigurationActivate'] as const;

function propertyDomain(
  file: string,
  name: string,
  expected: readonly string[],
): DomainSourceRegistration {
  return { expected, file, kind: 'object-property', name };
}

function returnDomain(
  file: string,
  name: string,
  expected: readonly string[],
): DomainSourceRegistration {
  return { expected, file, kind: 'function-returns', name };
}

function typeDomain(
  file: string,
  name: string,
  expected: readonly string[],
  propertyName?: string,
): DomainSourceRegistration {
  return { expected, file, kind: 'type-property', name, propertyName };
}

const PRODUCER_CONTRACTS: readonly ProducerRegistration[] = [
  {
    actionDomainSources: [propertyDomain(SCRIPT_NOTE_RANGE_PRODUCER, 'actionId', ['script-note-range-probe.next-range'])],
    actionIds: ['script-note-range-probe.next-range'], authorizeCallCount: 1, beginCallCount: 1,
    file: SCRIPT_NOTE_RANGE_PRODUCER,
    operationDomainSources: [propertyDomain(SCRIPT_NOTE_RANGE_PRODUCER, 'operation', ['sessionAutomation'])],
    operations: ['sessionAutomation'],
  },
  {
    actionDomainSources: [propertyDomain('src/modules/role-account-switcher/module.entry.ts', 'actionId', ['switch-to-netsuite-next'])],
    actionIds: ['switch-to-netsuite-next'], authorizeCallCount: 1, beginCallCount: 1,
    file: 'src/modules/role-account-switcher/module.entry.ts',
    operationDomainSources: [propertyDomain('src/modules/role-account-switcher/module.entry.ts', 'operation', ['sessionAutomation'])],
    operations: ['sessionAutomation'],
  },
  {
    actionDomainSources: [propertyDomain('src/core/netsuite/record-edit-save-action.ts', 'actionId', ['record-edit-and-save'])],
    actionIds: ['record-edit-and-save'], authorizeCallCount: 1, beginCallCount: 1,
    file: 'src/core/netsuite/record-edit-save-action.ts',
    operationDomainSources: [propertyDomain('src/core/netsuite/record-edit-save-action.ts', 'operation', ['recordEditAndSave'])],
    operations: ['recordEditAndSave'],
  },
  {
    actionDomainSources: [propertyDomain('src/core/write/saved-search-draft.ts', 'actionId', ['edit-current-draft'])],
    actionIds: ['edit-current-draft'],
    authorizeCallCount: 0, beginCallCount: 1,
    file: 'src/core/write/saved-search-draft.ts',
    operationDomainSources: [propertyDomain('src/core/write/saved-search-draft.ts', 'operation', ['savedSearchDraftEdit'])],
    operations: ['savedSearchDraftEdit'],
    wrapper: { callsites: { 'src/modules/field-option-inspector/module.entry.ts': 1 }, symbol: 'runAuditedSavedSearchDraft' },
  },
  {
    actionDomainSources: [
      returnDomain('src/modules/file-cabinet-write-lab/module.entry.ts', 'fileActionId', [
        'create-disposable-file',
        'replace-disposable-file',
        'delete-disposable-file',
      ]),
      returnDomain('src/modules/script-file-lab/module.entry.ts', 'scriptFileActionId', [
        'create-disposable-script-file',
        'replace-disposable-script-file',
        'delete-disposable-script-file',
      ]),
    ],
    actionIds: [
      'create-disposable-file',
      'replace-disposable-file',
      'delete-disposable-file',
      'create-disposable-script-file',
      'replace-disposable-script-file',
      'delete-disposable-script-file',
    ],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/core/write/file-write-audit.ts',
    operationDomainSources: [
      typeDomain(PAGE_WRITE_RUNNER, 'FileWriteOperation', ['fileCreate', 'fileUpdate', 'fileDelete'], 'kind'),
    ],
    operations: ['fileCreate', 'fileUpdate', 'fileDelete'],
    wrapper: {
      callsites: {
        'src/modules/file-cabinet-write-lab/module.entry.ts': 1,
        'src/modules/script-file-lab/module.entry.ts': 1,
      },
      symbol: 'runAuditedFileWriteOperation',
    },
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/file-cabinet-write-lab/module.entry.ts', 'actionId', [
        'create-disposable-file',
        'delegate-native-upload',
        'delete-disposable-file',
        'replace-disposable-file',
      ]),
      propertyDomain('src/modules/script-file-lab/module.entry.ts', 'actionId', [
        'create-disposable-script-file',
        'delegate-native-upload',
        'delete-disposable-script-file',
        'replace-disposable-script-file',
      ]),
      typeDomain('src/core/write/native-file-upload.ts', 'NativeFileUploadTarget', ['create', 'replace'], 'mode'),
    ],
    actionIds: ['delegate-native-upload-create', 'delegate-native-upload-replace'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/core/write/native-file-upload.ts',
    operationDomainSources: [
      propertyDomain('src/core/write/native-file-upload.ts', 'operation', ['fileCreate', 'fileUpdate']),
    ],
    operations: ['fileCreate', 'fileUpdate'],
    wrapper: {
      callsites: {
        'src/modules/file-cabinet-write-lab/module.entry.ts': 1,
        'src/modules/script-file-lab/module.entry.ts': 1,
      },
      symbol: 'appendNativeFileUploadAssistant',
    },
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/formula-helper-documenter/module.runtime.ts', 'actionId', [
        'formula-library.insert',
      ]),
      propertyDomain('src/modules/search-formula-autocomplete/module.entry.ts', 'actionId', [
        'formula-autocomplete.insert',
      ]),
    ],
    actionIds: ['formula-library.insert', 'formula-autocomplete.insert'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/core/write/formula-draft-insertion.ts',
    operationDomainSources: [
      propertyDomain('src/core/write/formula-draft-insertion.ts', 'operation', ['formulaDraftInsert']),
    ],
    operations: ['formulaDraftInsert'],
    wrapper: {
      callsites: {
        'src/modules/formula-helper-documenter/module.runtime.ts': 1,
        'src/modules/search-formula-autocomplete/module.entry.ts': 1,
      },
      symbol: 'runAuditedFormulaDraftInsertion',
    },
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/saved-search-formula-debugger/module.entry.ts', 'actionId', ['formula-debugger.replace-draft']),
    ],
    actionIds: ['formula-debugger.replace-draft'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/core/write/formula-draft-replacement.ts',
    operationDomainSources: [
      propertyDomain('src/core/write/formula-draft-replacement.ts', 'operation', ['formulaDraftReplace']),
    ],
    operations: ['formulaDraftReplace'],
    wrapper: {
      callsites: { 'src/modules/saved-search-formula-debugger/module.entry.ts': 1 },
      symbol: 'runAuditedFormulaDraftReplacement',
    },
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/advanced-field-help-panel/module.entry.ts', 'actionId', [
        'set-live-value',
        'set-mandatory',
        'set-disabled',
        'set-view-body-field',
      ]),
    ],
    actionIds: ['set-live-value', 'set-mandatory', 'set-disabled', 'set-view-body-field'],
    authorizeCallCount: 0,
    beginCallCount: 2,
    file: 'src/modules/advanced-field-help-panel/module.entry.ts',
    operationDomainSources: [
      typeDomain(PAGE_WRITE_RUNNER, 'FieldHelpWriteOperation', [
        'fieldHelpSetValue',
        'fieldHelpSetMandatory',
        'fieldHelpSetDisabled',
      ], 'kind'),
      propertyDomain('src/modules/advanced-field-help-panel/module.entry.ts', 'operation', ['bodyField']),
    ],
    operations: ['fieldHelpSetValue', 'fieldHelpSetMandatory', 'fieldHelpSetDisabled', 'bodyField'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/advanced-pdf-template-documenter/advanced-pdf-power-tools.ts', 'actionId', [
        'save-template',
        'save-edit-template',
      ]),
    ],
    actionIds: ['save-template', 'save-edit-template'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/advanced-pdf-template-documenter/advanced-pdf-power-tools.ts',
    operationDomainSources: [
      propertyDomain('src/modules/advanced-pdf-template-documenter/advanced-pdf-power-tools.ts', 'operation', ['advancedPdfSave']),
    ],
    operations: ['advancedPdfSave'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/automated-string-ids/module.entry.ts', 'actionId', ['apply-proposed-id']),
    ],
    actionIds: ['apply-proposed-id'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/automated-string-ids/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/automated-string-ids/module.entry.ts', 'operation', ['fieldHelpSetValue']),
    ],
    operations: ['fieldHelpSetValue'],
  },
  {
    actionDomainSources: [propertyDomain('src/modules/advanced-pdf-formatter-diff/module.entry.ts', 'actionId', ['apply-formatted-source'])],
    actionIds: ['apply-formatted-source'], authorizeCallCount: 0, beginCallCount: 1,
    file: 'src/modules/advanced-pdf-formatter-diff/module.entry.ts',
    operationDomainSources: [propertyDomain('src/modules/advanced-pdf-formatter-diff/module.entry.ts', 'operation', ['advancedPdfEditorReplace'])],
    operations: ['advancedPdfEditorReplace'],
  },
  {
    actionDomainSources: [
      typeDomain(PAGE_WRITE_RUNNER, 'BulkRecordOperation', ['bulkRecordSubmitFields', 'bulkRecordDelete'], 'kind'),
    ],
    actionIds: ['bulkRecordSubmitFields.row', 'bulkRecordDelete.row'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/bulk-admin-studio/module.entry.ts',
    operationDomainSources: [
      typeDomain(PAGE_WRITE_RUNNER, 'BulkRecordOperation', ['bulkRecordSubmitFields', 'bulkRecordDelete'], 'kind'),
    ],
    operations: ['bulkRecordSubmitFields', 'bulkRecordDelete'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/console-module-loader/module.entry.ts', 'actionId', ['expose-console-modules']),
    ],
    actionIds: ['expose-console-modules'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/console-module-loader/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/console-module-loader/module.entry.ts', 'operation', ['consoleModulesExpose']),
    ],
    operations: ['consoleModulesExpose'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/filing-cabinet-upload/secured-entry.ts', 'actionId', ['delegate-native-upload-create']),
    ],
    actionIds: ['delegate-native-upload-create'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/filing-cabinet-upload/secured-entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/filing-cabinet-upload/secured-entry.ts', 'operation', ['fileCreate']),
    ],
    operations: ['fileCreate'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/global-shortcuts-manager/module.entry.ts', 'actionId', ['shortcut.open']),
    ],
    actionIds: ['shortcut.open'],
    authorizeCallCount: 1,
    beginCallCount: 2,
    file: 'src/modules/global-shortcuts-manager/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/global-shortcuts-manager/module.entry.ts', 'operation', ['sessionAutomation']),
    ],
    operations: ['sessionAutomation'],
  },
  {
    actionDomainSources: [
      typeDomain(FSM_MUTATION_CONTRACT, 'FsmMutationOperation', FSM_OPERATIONS, 'kind'),
    ],
    actionIds: FSM_OPERATIONS,
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: FSM_AUDIT_PRODUCER,
    operationDomainSources: [
      typeDomain(FSM_MUTATION_CONTRACT, 'FsmMutationOperation', FSM_OPERATIONS, 'kind'),
    ],
    operations: FSM_OPERATIONS,
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/record-editor-power-mode/module.entry.ts', 'actionId', [
        'apply-record-template',
        'apply-sublist-batch',
        'apply-record-object-json',
        'delegate-native-delete',
        'delete-disposable-record',
        'apply-body-field',
        'apply-sublist-field',
        'cancel-body-field',
        'cancel-sublist-field',
      ]),
    ],
    actionIds: [
      'apply-record-template',
      'apply-sublist-batch',
      'apply-record-object-json',
      'delegate-native-delete',
      'delete-disposable-record',
      'apply-body-field',
      'apply-sublist-field',
      'cancel-body-field',
      'cancel-sublist-field',
    ],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/record-editor-power-mode/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/record-editor-power-mode/module.entry.ts', 'operation', [
        'recordTemplateApply',
        'recordSublistBatchApply',
      ]),
      typeDomain(PAGE_WRITE_RUNNER, 'RecordWriteOperation', ['bodyField', 'sublistField', 'recordDelete'], 'kind'),
    ],
    operations: [
      'bodyField',
      'sublistField',
      'recordDelete',
      'recordTemplateApply',
      'recordSublistBatchApply',
    ],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/record-inspector/module.entry.ts', 'actionId', ['inline-edit-field']),
    ],
    actionIds: ['inline-edit-field'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/record-inspector/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/record-inspector/module.entry.ts', 'operation', ['bodyField']),
    ],
    operations: ['bodyField'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/save-and-edit-button/module.entry.ts', 'actionId', ['delegate-save-and-edit']),
    ],
    actionIds: ['delegate-save-and-edit'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/save-and-edit-button/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/save-and-edit-button/module.entry.ts', 'operation', ['recordSaveAndEdit']),
    ],
    operations: ['recordSaveAndEdit'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/saved-search-native-actions/native-action-executor.ts', 'actionId', ['save-preview.delegate']),
    ],
    actionIds: ['save-preview.delegate'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/saved-search-native-actions/native-action-executor.ts',
    operationDomainSources: [
      propertyDomain('src/modules/saved-search-native-actions/native-action-executor.ts', 'operation', ['savedSearchSavePreview']),
    ],
    operations: ['savedSearchSavePreview'],
  },
  {
    actionDomainSources: [
      propertyDomain(
        'src/modules/saved-search-summary-mass-setter/module.entry.ts',
        'actionId',
        ['apply-visible-summary-controller', 'apply-visible-summary-types'],
      ),
    ],
    actionIds: ['apply-visible-summary-controller', 'apply-visible-summary-types'],
    authorizeCallCount: 0,
    beginCallCount: 2,
    file: 'src/modules/saved-search-summary-mass-setter/module.entry.ts',
    operationDomainSources: [
      propertyDomain(
        'src/modules/saved-search-summary-mass-setter/module.entry.ts',
        'operation',
        ['savedSearchSummaryApply'],
      ),
    ],
    operations: ['savedSearchSummaryApply'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/script-auto-name/lifecycle-entry.ts', 'actionId', ['apply-generated-script-names']),
    ],
    actionIds: ['apply-generated-script-names'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/script-auto-name/lifecycle-entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/script-auto-name/lifecycle-entry.ts', 'operation', ['recordTemplateApply']),
    ],
    operations: ['recordTemplateApply'],
  },
  {
    actionDomainSources: [
      typeDomain('src/core/messaging/session-browser-actions.ts', 'SessionBrowserActionKind', [
        'recover-login-redirects',
        'refresh-dashboard-tabs',
      ]),
    ],
    actionIds: ['recover-login-redirects', 'refresh-dashboard-tabs'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/session-browser-studio/background-actions.ts',
    operationDomainSources: [
      propertyDomain('src/modules/session-browser-studio/background-actions.ts', 'operation', ['sessionAutomation']),
    ],
    operations: ['sessionAutomation'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/session-browser-studio/module.entry.ts', 'actionId', [
        'settings.export',
        'settings.import',
        'session-ui.meeting-mode.apply',
        'session-ui.local.restore',
      ]),
    ],
    actionIds: [
      'settings.export',
      'settings.import',
      'session-ui.meeting-mode.apply',
      'session-ui.local.restore',
    ],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/session-browser-studio/module.entry.ts',
    operationDomainSources: [
      typeDomain('src/modules/session-browser-studio/module.entry.ts', 'SettingsAuditOperation', [
        'settingsExport',
        'settingsImport',
        'sessionAutomation',
      ]),
    ],
    operations: ['settingsExport', 'settingsImport', 'sessionAutomation'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/session-health-diagnostics/module.entry.ts', 'actionId', [
        'session-diagnostics.run',
      ]),
    ],
    actionIds: ['session-diagnostics.run'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/modules/session-health-diagnostics/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/session-health-diagnostics/module.entry.ts', 'operation', [
        'sessionDiagnostics',
      ]),
    ],
    operations: ['sessionDiagnostics'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/session-redirect-recovery/module.entry.ts', 'actionId', ['recover-login-redirect']),
    ],
    actionIds: ['recover-login-redirect'],
    authorizeCallCount: 1,
    beginCallCount: 1,
    file: 'src/modules/session-redirect-recovery/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/session-redirect-recovery/module.entry.ts', 'operation', ['sessionAutomation']),
    ],
    operations: ['sessionAutomation'],
  },
  {
    actionDomainSources: [
      typeDomain(PAGE_WRITE_RUNNER, 'SuiteRunnerExecutionType', ['suiteql', 'suitescript1', 'suitescript2']),
    ],
    actionIds: ['suiteql.execute', 'suitescript1.execute', 'suitescript2.execute'],
    authorizeCallCount: 0,
    beginCallCount: 1,
    file: 'src/core/suite-runner/execution-service.ts',
    operationDomainSources: [
      returnDomain('src/core/suite-runner/execution-service.ts', 'highRiskOperationForExecution', [
        'suiteqlExecute',
        'suitescript1Execute',
        'suitescript2Execute',
      ]),
    ],
    operations: ['suiteqlExecute', 'suitescript1Execute', 'suitescript2Execute'],
  },
  {
    actionDomainSources: [
      propertyDomain('src/modules/suitelet-context-panel/module.entry.ts', 'actionId', [
        'preview.current-response',
        'clear-deploy-logs.delegate',
      ]),
    ],
    actionIds: ['preview.current-response', 'clear-deploy-logs.delegate'],
    authorizeCallCount: 1,
    beginCallCount: 2,
    file: 'src/modules/suitelet-context-panel/module.entry.ts',
    operationDomainSources: [
      propertyDomain('src/modules/suitelet-context-panel/module.entry.ts', 'operation', [
        'suiteletPreview',
        'suiteletClearDeployLogs',
      ]),
    ],
    operations: ['suiteletPreview', 'suiteletClearDeployLogs'],
  },
];

const PRODUCER_REGISTRY = [
  {
    actionTokens: ['ACTION_ID'], file: SCRIPT_NOTE_RANGE_PRODUCER,
    intentDescriptors: [{ actionId: 'ACTION_ID', operation: "'sessionAutomation'" }],
    operationTokens: ["'sessionAutomation'"],
  },
  {
    actionTokens: ["'switch-to-netsuite-next'"], file: 'src/modules/role-account-switcher/module.entry.ts',
    intentDescriptors: [{ actionId: "'switch-to-netsuite-next'", operation: "'sessionAutomation'" }],
    operationTokens: ["'sessionAutomation'"],
  },
  {
    actionTokens: ["'record-edit-and-save'"], file: 'src/core/netsuite/record-edit-save-action.ts',
    intentDescriptors: [{ actionId: "'record-edit-and-save'", operation: "'recordEditAndSave'" }],
    operationTokens: ["'recordEditAndSave'"],
  },
  {
    actionTokens: ["'edit-current-draft'"],
    file: 'src/core/write/saved-search-draft.ts',
    intentDescriptors: [{ actionId: "'edit-current-draft'", operation: "'savedSearchDraftEdit'" }],
    operationTokens: ["'savedSearchDraftEdit'"],
  },
  {
    actionTokens: ['options.actionId'],
    file: 'src/core/write/file-write-audit.ts',
    intentDescriptors: [{ actionId: 'options.actionId', operation: 'operation.kind' }],
    operationTokens: ["'fileCreate'", "'fileDelete'", "'fileUpdate'"],
  },
  {
    actionTokens: ['auditContext.actionId'],
    file: 'src/core/write/native-file-upload.ts',
    intentDescriptors: [{
      actionId: "auditContext.actionId + '-' + target.mode",
      operation: "target.mode === 'replace' ? 'fileUpdate' : 'fileCreate'",
    }],
    operationTokens: ["'fileCreate'", "'fileUpdate'"],
  },
  {
    actionTokens: ['request.actionId'],
    file: 'src/core/write/formula-draft-insertion.ts',
    intentDescriptors: [{ actionId: 'request.actionId', operation: "'formulaDraftInsert'" }],
    operationTokens: ["'formulaDraftInsert'"],
  },
  {
    actionTokens: ['request.actionId'],
    file: 'src/core/write/formula-draft-replacement.ts',
    intentDescriptors: [{ actionId: 'request.actionId', operation: "'formulaDraftReplace'" }],
    operationTokens: ["'formulaDraftReplace'"],
  },
  {
    actionTokens: ["'set-live-value'", "'set-mandatory'", "'set-disabled'", "'set-view-body-field'"],
    file: 'src/modules/advanced-field-help-panel/module.entry.ts',
    intentDescriptors: [{ actionId: 'actionId', operation: 'operation.kind' }, { actionId: "'set-view-body-field'", operation: "'bodyField'" }],
    operationTokens: ["'fieldHelpSetValue'", "'fieldHelpSetMandatory'", "'fieldHelpSetDisabled'", "'bodyField'"],
  },
  {
    actionTokens: ["'save-template'", "'save-edit-template'"],
    file: 'src/modules/advanced-pdf-template-documenter/advanced-pdf-power-tools.ts',
    intentDescriptors: [{
      actionId: "mode === 'save' ? 'save-template' : 'save-edit-template'",
      operation: "'advancedPdfSave'",
    }],
    operationTokens: ["'advancedPdfSave'"],
  },
  {
    actionTokens: ["'apply-proposed-id'"],
    file: 'src/modules/automated-string-ids/module.entry.ts',
    intentDescriptors: [{ actionId: "'apply-proposed-id'", operation: "'fieldHelpSetValue'" }],
    operationTokens: ["'fieldHelpSetValue'"],
  },
  {
    actionTokens: ["'apply-formatted-source'"], file: 'src/modules/advanced-pdf-formatter-diff/module.entry.ts',
    intentDescriptors: [{ actionId: "'apply-formatted-source'", operation: "'advancedPdfEditorReplace'" }],
    operationTokens: ["'advancedPdfEditorReplace'"],
  },
  {
    actionTokens: ['operation.kind}.row'],
    file: 'src/modules/bulk-admin-studio/module.entry.ts',
    intentDescriptors: [{ actionId: '`${operation.kind}.row`', operation: 'operation.kind' }],
    operationTokens: ["'bulkRecordSubmitFields'", "'bulkRecordDelete'"],
  },
  {
    actionTokens: ["'expose-console-modules'"],
    file: 'src/modules/console-module-loader/module.entry.ts',
    intentDescriptors: [{ actionId: "'expose-console-modules'", operation: "'consoleModulesExpose'" }],
    operationTokens: ["'consoleModulesExpose'"],
  },
  {
    actionTokens: ["'delegate-native-upload-create'"],
    file: 'src/modules/filing-cabinet-upload/secured-entry.ts',
    intentDescriptors: [{ actionId: "'delegate-native-upload-create'", operation: "'fileCreate'" }],
    operationTokens: ["'fileCreate'"],
  },
  {
    actionTokens: ["'shortcut.open'"],
    file: 'src/modules/global-shortcuts-manager/module.entry.ts',
    intentDescriptors: [{ actionId: "'shortcut.open'", operation: "'sessionAutomation'" }],
    operationTokens: ["'sessionAutomation'"],
  },
  {
    actionTokens: ['proposal.kind'],
    file: FSM_AUDIT_PRODUCER,
    intentDescriptors: [{ actionId: 'proposal.kind', operation: 'proposal.kind' }],
    operationTokens: FSM_OPERATIONS,
  },
  {
    actionTokens: [
      "'apply-record-template'",
      "'apply-sublist-batch'",
      "'apply-record-object-json'",
      "'delegate-native-delete'",
      "'delete-disposable-record'",
      "'apply-body-field'",
      "'apply-sublist-field'",
      "'cancel-body-field'",
      "'cancel-sublist-field'",
    ],
    file: 'src/modules/record-editor-power-mode/module.entry.ts',
    intentDescriptors: [{ actionId: 'details.actionId', operation: 'entry.operation' }],
    operationTokens: [
      "'bodyField'",
      "'sublistField'",
      "'recordDelete'",
      "'recordTemplateApply'",
      "'recordSublistBatchApply'",
    ],
  },
  {
    actionTokens: ["'inline-edit-field'"],
    file: 'src/modules/record-inspector/module.entry.ts',
    intentDescriptors: [{ actionId: "'inline-edit-field'", operation: "'bodyField'" }],
    operationTokens: ["'bodyField'"],
  },
  {
    actionTokens: ["'delegate-save-and-edit'"],
    file: 'src/modules/save-and-edit-button/module.entry.ts',
    intentDescriptors: [{ actionId: "'delegate-save-and-edit'", operation: "'recordSaveAndEdit'" }],
    operationTokens: ["'recordSaveAndEdit'"],
  },
  {
    actionTokens: ["'save-preview.delegate'"],
    file: 'src/modules/saved-search-native-actions/native-action-executor.ts',
    intentDescriptors: [{ actionId: "'save-preview.delegate'", operation: "'savedSearchSavePreview'" }],
    operationTokens: ["'savedSearchSavePreview'"],
  },
  {
    actionTokens: ["'apply-visible-summary-controller'", "'apply-visible-summary-types'"],
    file: 'src/modules/saved-search-summary-mass-setter/module.entry.ts',
    intentDescriptors: [
      { actionId: "'apply-visible-summary-controller'", operation: "'savedSearchSummaryApply'" },
      { actionId: "'apply-visible-summary-types'", operation: "'savedSearchSummaryApply'" },
    ],
    operationTokens: ["'savedSearchSummaryApply'"],
  },
  {
    actionTokens: ["'apply-generated-script-names'"],
    file: 'src/modules/script-auto-name/lifecycle-entry.ts',
    intentDescriptors: [{ actionId: "'apply-generated-script-names'", operation: "'recordTemplateApply'" }],
    operationTokens: ["'recordTemplateApply'"],
  },
  {
    actionTokens: ['actionId: kind'],
    file: 'src/modules/session-browser-studio/background-actions.ts',
    intentDescriptors: [{ actionId: 'kind', operation: "'sessionAutomation'" }],
    operationTokens: ["'sessionAutomation'"],
  },
  {
    actionTokens: [
      "'settings.export'",
      "'settings.import'",
      "'session-ui.meeting-mode.apply'",
      "'session-ui.local.restore'",
    ],
    file: 'src/modules/session-browser-studio/module.entry.ts',
    intentDescriptors: [{ actionId: 'options.actionId', operation: 'operation' }],
    operationTokens: ["'settingsExport'", "'settingsImport'", "'sessionAutomation'"],
  },
  {
    actionTokens: ["'session-diagnostics.run'"],
    file: 'src/modules/session-health-diagnostics/module.entry.ts',
    intentDescriptors: [{ actionId: "'session-diagnostics.run'", operation: "'sessionDiagnostics'" }],
    operationTokens: ["'sessionDiagnostics'"],
  },
  {
    actionTokens: ["'recover-login-redirect'"],
    file: 'src/modules/session-redirect-recovery/module.entry.ts',
    intentDescriptors: [{ actionId: "'recover-login-redirect'", operation: "'sessionAutomation'" }],
    operationTokens: ["'sessionAutomation'"],
  },
  {
    actionTokens: ['operation.executionType}.execute'],
    file: 'src/core/suite-runner/execution-service.ts',
    intentDescriptors: [{
      actionId: '`${operation.executionType}.execute`',
      operation: 'highRiskOperationForExecution(operation.executionType)',
    }],
    operationTokens: ["'suiteqlExecute'", "'suitescript1Execute'", "'suitescript2Execute'"],
  },
  {
    actionTokens: ["'preview.current-response'", "'clear-deploy-logs.delegate'"],
    file: 'src/modules/suitelet-context-panel/module.entry.ts',
    intentDescriptors: [
      { actionId: "'clear-deploy-logs.delegate'", operation: "'suiteletClearDeployLogs'" },
      { actionId: "'preview.current-response'", operation: "'suiteletPreview'" },
    ],
    operationTokens: ["'suiteletPreview'", "'suiteletClearDeployLogs'"],
  },
] as const;

describe('audit descriptor runtime-erased wrappers', () => {
  it.each([
    ['parentheses', "('delegate-save-and-edit')", "('recordSaveAndEdit')"],
    ['as const', "'delegate-save-and-edit' as const", "'recordSaveAndEdit' as const"],
    ['type assertion', "<string>'delegate-save-and-edit'", "<string>'recordSaveAndEdit'"],
    ['satisfies', "'delegate-save-and-edit' satisfies string", "'recordSaveAndEdit' satisfies string"],
    ['non-null', "'delegate-save-and-edit'!", "'recordSaveAndEdit'!"],
    ['nested wrappers', "((('delegate-save-and-edit' as const) satisfies string)!)", "((('recordSaveAndEdit' as const) satisfies string)!)"],
  ])('links equivalent %s values through direct and identifier/spread begin calls', (_name, actionId, operation) => {
    const { sourceFile } = parseSource('erased-audit-descriptor-fixture.ts', `
      import { beginHighRiskAction as begin } from './write-power-mode';
      const input = { actionId: ${actionId}, operation: ${operation} };
      const linked = { ...input };
      begin({ actionId: ${actionId}, operation: ${operation} });
      begin(linked);
    `);
    const calls = collectApiCalls(sourceFile, 'beginHighRiskAction');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(resolveAuditDescriptors(call.arguments[0], sourceFile)).toEqual([{
        actionId: "'delegate-save-and-edit'",
        operation: "'recordSaveAndEdit'",
      }]);
    }
  });

  it.each([
    ['different action', "'other-action' as const", "'recordSaveAndEdit'", "'other-action'", "'recordSaveAndEdit'"],
    ['different operation', "'delegate-save-and-edit'", "'otherOperation' as const", "'delegate-save-and-edit'", "'otherOperation'"],
    ['dynamic identifier', "'delegate-save-and-edit'", '(operation as Operation)!', "'delegate-save-and-edit'", 'operation'],
    ['dynamic call', "'delegate-save-and-edit'", '(readOperation() as Operation)!', "'delegate-save-and-edit'", 'readOperation()'],
    ['dynamic conditional', "'delegate-save-and-edit'", "(choose ? 'recordSaveAndEdit' : 'otherOperation') as Operation", "'delegate-save-and-edit'", "choose ? 'recordSaveAndEdit' : 'otherOperation'"],
    ['literal wrapper text', "'delegate-save-and-edit'", "'recordSaveAndEdit as const'", "'delegate-save-and-edit'", "'recordSaveAndEdit as const'"],
  ])('preserves %s instead of borrowing the registered descriptor', (_name, actionId, operation, expectedAction, expectedOperation) => {
    const { sourceFile } = parseSource('distinct-audit-descriptor-fixture.ts', `
      import { beginHighRiskAction } from './write-power-mode';
      declare const operation: Operation;
      declare const choose: boolean;
      declare function readOperation(): Operation;
      const input = { actionId: ${actionId}, operation: ${operation} };
      beginHighRiskAction({ ...input });
    `);
    const calls = collectApiCalls(sourceFile, 'beginHighRiskAction');
    expect(calls).toHaveLength(1);
    const descriptors = resolveAuditDescriptors(calls[0].arguments[0], sourceFile);
    expect(descriptors).toEqual([{ actionId: expectedAction, operation: expectedOperation }]);
    expect(descriptors).not.toContainEqual({
      actionId: "'delegate-save-and-edit'",
      operation: "'recordSaveAndEdit'",
    });
  });

  it('retains shorthand identifiers rather than substituting their unrelated literal initializers', () => {
    const { sourceFile } = parseSource('shorthand-audit-descriptor-fixture.ts', `
      import { beginHighRiskAction } from './write-power-mode';
      const actionId = 'delegate-save-and-edit' as const;
      const operation = 'recordSaveAndEdit' as const;
      const input = { actionId, operation };
      beginHighRiskAction(input);
    `);
    const calls = collectApiCalls(sourceFile, 'beginHighRiskAction');
    expect(calls).toHaveLength(1);
    expect(resolveAuditDescriptors(calls[0].arguments[0], sourceFile)).toEqual([{
      actionId: 'actionId', operation: 'operation',
    }]);
  });
});

describe('high-risk audit producer boundary', () => {
  it('recognizes typed audit injection only through an actual constructor property and verifies the FSM host wiring', () => {
    const fixture = `import type { beginHighRiskAction } from './write-power-mode';
      interface AuditOptions { begin: typeof beginHighRiskAction; unrelated: () => void; }
      class TypedProducer { constructor(private readonly options: AuditOptions) {} run() { this.options.begin({}); this.options.unrelated(); } }
      class NotAProperty { constructor(options: AuditOptions) {} run() { this.options.begin({}); } }
      class UntypedProducer { constructor(private options: any) {} run() { this.options.begin({}); } }`;
    expect(collectApiCalls(parseSource('typed-injection-fixture.ts', fixture).sourceFile, 'beginHighRiskAction')).toHaveLength(1);
    const injections: Array<{ file: string; expression: ts.NewExpression; source: ts.SourceFile }> = [];
    for (const file of PRODUCTION_FILES) {
      const parsed = parseSource(file);
      if (!parsed.source.includes('FsmAccountMutations')) continue;
      const visit = (node: ts.Node): void => { if (ts.isNewExpression(node) && expressionReferencesApi(node.expression, 'FsmAccountMutations', parsed.sourceFile)) injections.push({ file, expression: node, source: parsed.sourceFile }); ts.forEachChild(node, visit); };
      visit(parsed.sourceFile);
    }
    expect(injections.map(({ file }) => file)).toEqual([FSM_AUDIT_HOST]);
    const injection = injections[0]; const options = injection.expression.arguments?.[0];
    expect(options && ts.isObjectLiteralExpression(options)).toBe(true);
    if (!options || !ts.isObjectLiteralExpression(options)) return;
    for (const [propertyName, api] of [['begin', 'beginHighRiskAction'], ['complete', 'completeHighRiskAction']] as const) {
      const property = options.properties.find((entry) => entry.name && getStaticPropertyName(entry.name) === propertyName);
      expect(property && ts.isPropertyAssignment(property)).toBe(true);
      if (!property || !ts.isPropertyAssignment(property)) continue;
      const value = unwrapExpression(property.initializer);
      expect(ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken).toBe(true);
      if (!ts.isBinaryExpression(value)) continue;
      expect(expressionReferencesApi(value.left, api, injection.source)).toBe(true);
      expect(ts.isIdentifier(value.right) && collectImportBindings(injection.source, api).directNames.has(value.right.text)).toBe(true);
    }
  });

  it('requires durable FSM intent and recovery before dispatch and finalizes a proven no-dispatch outcome', async () => {
    const { FsmAccountMutations } = await import('../src/modules/nextservice-config-json/studio-account-mutations');
    const { expectedFromSnapshot, fsmMutationPayloadHash } = await import('../src/core/page-bridge/fsm-mutation-contract');
    const { createHighRiskAuditEntryV2 } = await import('../src/core/storage/high-risk-audit');
    const source = '{"privateConfig":"unchanged-data"}';
    const proposal = { kind: 'fsmConfigurationCreateVersion' as const, operationId: '12345678-1234-4123-8123-123456789abc', context: { accountId: '12345', roleId: '3' }, url: 'https://12345.app.netsuite.com/app/center/card.nl',
      expected: expectedFromSnapshot({ id: '7', name: 'Base', externalId: '', isInactive: false, source: '{}' }), source,
      version: { name: 'Base v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7' } };
    for (const failIntent of [true, false]) {
      const events: string[] = []; const auditInputs: unknown[] = [];
      const options: ConstructorParameters<typeof FsmAccountMutations>[0] = {
        begin: async (input) => { events.push('begin'); auditInputs.push(input); if (failIntent) throw new Error('Audit storage unavailable'); return createHighRiskAuditEntryV2({ ...input, id: 'fsm-boundary-intent', status: 'intent-recorded', result: 'Intent recorded.' }); },
        complete: async (intent, transition) => { events.push('complete'); return { ...intent, status: transition.status, resultPreview: transition.result }; },
        persist: async () => { events.push('persist'); }, clear: async () => { events.push('clear'); },
        run: async (operation) => { events.push('dispatch'); expect(operation.audit.payloadHash).toBe(fsmMutationPayloadHash(proposal)); return { ok: true, data: { kind: operation.kind, operationId: operation.operationId, recordId: operation.expected.id, status: 'blocked', outcome: 'unchanged', observed: [], message: 'Execution unavailable; no mutation dispatched.' } }; },
        read: async () => { throw new Error('A no-dispatch outcome must not be represented as a successful save.'); },
        onSaved: () => { throw new Error('No configuration was saved.'); },
        isCurrent: () => true, getState: () => ({ source, originalSource: '{}', revision: 1, valid: true, dirty: true }),
      };
      const service = new FsmAccountMutations(options);
      expect(await service.execute(proposal, 1)).toMatchObject({ ok: false, code: failIntent ? 'audit' : 'blocked' });
      expect(events).toEqual(failIntent ? ['begin'] : ['begin', 'persist', 'dispatch', 'complete', 'persist', 'clear']);
      expect(JSON.stringify(auditInputs)).not.toContain('privateConfig');
      expect(service.recovery).toBeNull();
    }
  });
  it('routes all three typed File and Script mutation handlers through their single guarded audit wrapper', () => {
    for (const file of [
      'src/modules/file-cabinet-write-lab/module.entry.ts',
      'src/modules/script-file-lab/module.entry.ts',
    ]) {
      expect(
        countImportedSymbolCalls(parseSource(file).sourceFile, 'runGuardedFileWrite', true),
        file + ' changed the create/update/delete guarded-handler count',
      ).toBe(3);
    }
  });

  it('keeps owner-only storage APIs private even through import and member aliases', () => {
    const policies = [
      { api: 'appendHighRiskAuditEntry', owners: new Set([LEGACY_API_OWNER]) },
      { api: 'appendHighRiskAuditEntryV2', owners: new Set([LEGACY_API_OWNER]) },
      { api: 'recordHighRiskAction', owners: new Set([LEGACY_API_OWNER]) },
      {
        api: 'runAuditStorageMutation',
        owners: new Set([AUDIT_STORAGE_CLIENT, LEGACY_API_OWNER]),
      },
      {
        api: 'runAuditStorageMutationInBackground',
        owners: BACKGROUND_MUTATION_OWNERS,
      },
    ] as const;
    const restrictedApis = policies.map(({ api }) => api);
    const referencesByFile = new Map(PRODUCTION_FILES.map((filePath) => [
      filePath,
      new Set(collectRestrictedApiReferences(readFileSync(filePath, 'utf8'), restrictedApis)),
    ]));

    for (const policy of policies) {
      const findings = PRODUCTION_FILES
        .filter((filePath) => !policy.owners.has(filePath))
        .filter((filePath) => referencesByFile.get(filePath)?.has(policy.api));
      expect(findings, policy.api + ' escaped its registered owners').toEqual([]);
    }

    const aliasFixture = `
      import { runAuditStorageMutation as namedAlias } from './audit-storage-client';
      import * as auditClient from './audit-storage-client';
      const memberAlias = auditClient.runAuditStorageMutation;
      const computedAlias = auditClient['runAuditStorageMutation'];
      const { runAuditStorageMutation: destructuredAlias } = auditClient;
      void [namedAlias, memberAlias, computedAlias, destructuredAlias];
    `;
    expect(collectRestrictedApiReferences(aliasFixture, ['runAuditStorageMutation']))
      .toEqual(['runAuditStorageMutation']);

    const destructuredAuditFixture = parseSource('destructured-audit-fixture.ts', `
      const runtime = {};
      const {
        beginHighRiskAction: begin,
        authorizeHighRiskDelegation: authorize,
      } = runtime;
      const { ['beginHighRiskAction']: computedBegin } = runtime;
      const { beginHighRiskAction } = runtime;
      begin({});
      computedBegin({});
      beginHighRiskAction({});
      authorize({});
    `).sourceFile;
    expect(collectApiCalls(destructuredAuditFixture, 'beginHighRiskAction')).toHaveLength(3);
    expect(collectApiCalls(destructuredAuditFixture, 'authorizeHighRiskDelegation')).toHaveLength(1);
  }, 90_000);

  it('keeps raw audit storage mutations private to compatibility owners', () => {
    const legacyFindings = PRODUCTION_FILES
      .filter((filePath) => !LEGACY_MUTATION_OWNERS.has(filePath))
      .filter((filePath) => /audit\.append-high-risk(?!-v2)/.test(readFileSync(filePath, 'utf8')));
    const v2Findings = PRODUCTION_FILES
      .filter((filePath) => !LEGACY_MUTATION_OWNERS.has(filePath))
      .filter((filePath) =>
        /audit\.(?:append|transition)-high-risk-v2/.test(readFileSync(filePath, 'utf8')),
      );

    expect(legacyFindings).toEqual([]);
    expect(v2Findings).toEqual([]);
  });

  it('links every durable producer to begin calls and exact registered domains', () => {
    const destructuredWrapperFixture = parseSource('destructured-wrapper-fixture.ts', `
      import * as writeAudit from './file-write-audit';
      const { runAuditedFileWriteOperation: run } = writeAudit;
      const { ['runAuditedFileWriteOperation']: computedRun } = writeAudit;
      const { runAuditedFileWriteOperation } = writeAudit;
      run();
      computedRun();
      runAuditedFileWriteOperation();
    `).sourceFile;
    expect(
      countImportedSymbolCalls(
        destructuredWrapperFixture,
        'runAuditedFileWriteOperation',
      ),
    ).toBe(3);

    const actualProducers: string[] = [];
    let beginCount = 0;
    let completeCount = 0;
    for (const filePath of PRODUCTION_FILES.filter((file) => file !== LEGACY_API_OWNER)) {
      const { sourceFile } = parseSource(filePath);
      const begins = collectApiCalls(sourceFile, 'beginHighRiskAction').length;
      const completes = collectApiCalls(sourceFile, 'completeHighRiskAction').length;
      expect(begins > 0, filePath + ' has an unmatched complete API').toBe(completes > 0);
      if (begins > 0) actualProducers.push(filePath);
      beginCount += begins;
      completeCount += completes;
    }

    const descriptorFiles = PRODUCER_REGISTRY.map(({ file }) => file).sort();
    const contractFiles = PRODUCER_CONTRACTS.map(({ file }) => file).sort();
    expect(actualProducers.sort()).toEqual(descriptorFiles);
    expect(contractFiles).toEqual(descriptorFiles);

    for (const producer of PRODUCER_REGISTRY) {
      const contract = PRODUCER_CONTRACTS.find(({ file }) => file === producer.file);
      expect(contract, producer.file + ' is missing its exact producer contract').toBeDefined();
      if (!contract) continue;
      const { sourceFile } = parseSource(producer.file);
      const expectedDescriptors = [...producer.intentDescriptors]
        .sort((left, right) => `${left.actionId}:${left.operation}`.localeCompare(`${right.actionId}:${right.operation}`));
      expect(
        collectLinkedAuditIntentDescriptors(producer.file),
        producer.file + ' changed the descriptors linked to its real begin call',
      ).toEqual(expectedDescriptors);
      expect(
        collectApiCalls(sourceFile, 'beginHighRiskAction').length,
        producer.file + ' changed its registered begin call count',
      ).toBe(contract.beginCallCount);
      expect(
        collectApiCalls(sourceFile, 'authorizeHighRiskDelegation').length,
        producer.file + ' changed its registered delegation authorization count',
      ).toBe(contract.authorizeCallCount);

      for (const domain of [...contract.actionDomainSources, ...contract.operationDomainSources]) {
        expect(
          collectDomainSource(domain),
          producer.file + ' changed registered domain source ' + domain.file + ':' + domain.name,
        ).toEqual([...domain.expected].sort());
      }
      expect(new Set(contract.actionIds).size).toBe(contract.actionIds.length);
      expect(new Set(contract.operations).size).toBe(contract.operations.length);

      if (contract.wrapper) {
        expect(
          collectImportedSymbolCallsites(contract.wrapper.symbol, contract.file),
          contract.wrapper.symbol + ' gained or lost a dynamic caller',
        ).toEqual(contract.wrapper.callsites);
      }
    }

    expect(beginCount).toBe(PRODUCER_CONTRACTS.reduce((total, item) => total + item.beginCallCount, 0));
    expect(beginCount).toBeGreaterThan(10);
    expect(completeCount).toBeGreaterThan(10);
  }, 90_000);

  it('maintains an explicit census of every delegation authorization caller', () => {
    const actual = PRODUCTION_FILES
      .filter((filePath) => filePath !== LEGACY_API_OWNER)
      .filter((filePath) =>
        collectApiCalls(parseSource(filePath).sourceFile, 'authorizeHighRiskDelegation').length > 0)
      .sort();
    const expected = PRODUCER_CONTRACTS
      .filter(({ authorizeCallCount }) => authorizeCallCount > 0)
      .map(({ file }) => file)
      .sort();

    expect(actual).toEqual(expected);
  });

  it('rejects identifier, quoted, shorthand, and static computed confirmation properties', () => {
    const fixture = `
      const confirmationPhrase = 'legacy';
      const identifier = { confirmationPhrase: 'legacy' };
      const shorthand = { confirmationPhrase };
      const quoted = { 'confirmationPhrase': 'legacy' };
      const computed = { ['confirmationPhrase']: 'legacy' };
      const folded = { ['confirmation' + 'Phrase']: 'legacy' };
      void [identifier, shorthand, quoted, computed, folded];
    `;
    expect(collectObjectPropertyOccurrences(fixture, 'confirmationPhrase')).toBe(5);

    const findings = PRODUCTION_FILES.filter((filePath) =>
      collectObjectPropertyOccurrences(parseSource(filePath).sourceFile, 'confirmationPhrase') > 0);
    expect(findings).toEqual([]);
  }, 90_000);
});
