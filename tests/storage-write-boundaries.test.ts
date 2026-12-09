import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

type StorageMutation = 'clear' | 'remove' | 'set';
type StorageOrigin = 'browser.storage.local' | 'this.storage';

type Alias =
  | { kind: 'browser' }
  | { kind: 'browser-namespace' }
  | { kind: 'storage' }
  | { kind: 'local'; origin: StorageOrigin }
  | { kind: 'mutator'; operation: StorageMutation; origin: StorageOrigin };

type Binding = Alias | null;

type Scope = {
  bindings: Map<string, Binding>;
  parent?: Scope;
};

type StorageWrite = {
  argumentText: string;
  className?: string;
  column: number;
  filePath: string;
  line: number;
  methodName?: string;
  operation: StorageMutation;
  origin: StorageOrigin;
  sourceText: string;
};

const STORAGE_MUTATIONS = new Set<StorageMutation>(['clear', 'remove', 'set']);

const ALLOWED_STORAGE_WRITE_OWNERS = new Set([
  'src/core/page-bridge/fsm-mutation-queue.ts::<none>::noteFsmMutationCompletion',
  'src/core/page-bridge/fsm-mutation-queue.ts::<none>::runSerializedFsmMutation',
  'src/core/page-bridge/fsm-mutation-recovery.ts::<none>::acknowledgeFsmMutationRecovery',
  'src/core/storage/audit-storage-background.ts::AuditStorageMutationExecutor::executeNow',
  'src/core/storage/browser-session-storage.ts::BrowserSessionStorageMutationExecutor::remove',
  'src/core/storage/browser-session-storage.ts::BrowserSessionStorageMutationExecutor::set',
  'src/core/storage/collection-storage-background.ts::CollectionStorageMutationExecutor::executeNow',
  'src/core/storage/feature-storage-background.ts::FeatureStorageMutationExecutor::executeNow',
  'src/core/storage/feature-storage-background.ts::FeatureStorageMutationExecutor::executePresetNow',
  'src/core/icons/native-icon-catalog.ts::NativeIconCatalogStorageMutationExecutor::executeNow',
]);

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/');
}

function collectTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectTypeScriptFiles(path);
    return entry.isFile() && /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function scanProductionFile(filePath: string): StorageWrite[] {
  const source = readFileSync(filePath, 'utf8');
  if (!/\bstorage\b/.test(source) || !/\b(?:clear|remove|set)\b/.test(source)) {
    return [];
  }
  return scanStorageWrites(source, normalizePath(filePath));
}
function childScope(parent?: Scope): Scope {
  return { bindings: new Map(), parent };
}

function lookupBinding(scope: Scope, name: string): { binding: Binding; found: boolean } {
  let current: Scope | undefined = scope;
  while (current) {
    if (current.bindings.has(name)) {
      return { binding: current.bindings.get(name) ?? null, found: true };
    }
    current = current.parent;
  }
  return { binding: null, found: false };
}

function updateBinding(scope: Scope, name: string, binding: Binding): void {
  let current: Scope | undefined = scope;
  while (current) {
    if (current.bindings.has(name)) {
      current.bindings.set(name, binding);
      return;
    }
    current = current.parent;
  }
  scope.bindings.set(name, binding);
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isPartiallyEmittedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function propertyNameText(name: ts.PropertyName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  if (ts.isComputedPropertyName(name)) {
    const expression = unwrapExpression(name.expression);
    if (
      ts.isStringLiteral(expression) ||
      ts.isNumericLiteral(expression) ||
      ts.isNoSubstitutionTemplateLiteral(expression)
    ) {
      return expression.text;
    }
  }
  return undefined;
}

function accessedMemberName(expression: ts.Expression): string | undefined {
  const current = unwrapExpression(expression);
  if (ts.isPropertyAccessExpression(current)) return current.name.text;
  if (ts.isElementAccessExpression(current) && current.argumentExpression) {
    const argument = unwrapExpression(current.argumentExpression);
    if (
      ts.isStringLiteral(argument) ||
      ts.isNumericLiteral(argument) ||
      ts.isNoSubstitutionTemplateLiteral(argument)
    ) {
      return argument.text;
    }
  }
  return undefined;
}

function memberAlias(base: Alias | undefined, member: string): Alias | undefined {
  if (!base) return undefined;
  if (base.kind === 'browser-namespace' && member === 'browser') {
    return { kind: 'browser' };
  }
  if (base.kind === 'browser' && member === 'storage') {
    return { kind: 'storage' };
  }
  if (base.kind === 'storage' && member === 'local') {
    return { kind: 'local', origin: 'browser.storage.local' };
  }
  if (base.kind === 'local' && STORAGE_MUTATIONS.has(member as StorageMutation)) {
    return {
      kind: 'mutator',
      operation: member as StorageMutation,
      origin: base.origin,
    };
  }
  return undefined;
}

function resolveAlias(expression: ts.Expression | undefined, scope: Scope): Alias | undefined {
  if (!expression) return undefined;
  const current = unwrapExpression(expression);

  if (ts.isIdentifier(current)) {
    const resolved = lookupBinding(scope, current.text);
    if (resolved.found) return resolved.binding ?? undefined;
    return current.text === 'browser' ? { kind: 'browser' } : undefined;
  }

  if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
    const member = accessedMemberName(current);
    if (!member) return undefined;
    const receiver = unwrapExpression(current.expression);
    if (receiver.kind === ts.SyntaxKind.ThisKeyword && member === 'storage') {
      return { kind: 'local', origin: 'this.storage' };
    }
    return memberAlias(resolveAlias(receiver, scope), member);
  }

  return undefined;
}

function predeclareBindingName(name: ts.BindingName, scope: Scope): void {
  if (ts.isIdentifier(name)) {
    scope.bindings.set(name.text, null);
    return;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) predeclareBindingName(element.name, scope);
  }
}

function bindBindingName(name: ts.BindingName, alias: Alias | undefined, scope: Scope): void {
  if (ts.isIdentifier(name)) {
    scope.bindings.set(name.text, alias ?? null);
    return;
  }

  if (ts.isObjectBindingPattern(name)) {
    for (const element of name.elements) {
      if (element.dotDotDotToken) {
        bindBindingName(element.name, undefined, scope);
        continue;
      }
      const member = propertyNameText(element.propertyName) ??
        (ts.isIdentifier(element.name) ? element.name.text : undefined);
      bindBindingName(
        element.name,
        member ? memberAlias(alias, member) : undefined,
        scope,
      );
    }
    return;
  }

  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) bindBindingName(element.name, undefined, scope);
  }
}

function assignExpression(
  expression: ts.Expression,
  alias: Alias | undefined,
  scope: Scope,
): void {
  const target = unwrapExpression(expression);
  if (ts.isIdentifier(target)) {
    updateBinding(scope, target.text, alias ?? null);
    return;
  }

  if (!ts.isObjectLiteralExpression(target)) return;
  for (const property of target.properties) {
    if (ts.isShorthandPropertyAssignment(property)) {
      updateBinding(
        scope,
        property.name.text,
        memberAlias(alias, property.name.text) ?? null,
      );
      continue;
    }
    if (!ts.isPropertyAssignment(property)) continue;
    const member = propertyNameText(property.name);
    if (!member) continue;
    assignExpression(
      property.initializer,
      memberAlias(alias, member),
      scope,
    );
  }
}

function isFunctionLikeNode(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return ts.isArrowFunction(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isSetAccessorDeclaration(node);
}

function ownerOf(node: ts.Node): Pick<StorageWrite, 'className' | 'methodName'> {
  let className: string | undefined;
  let methodName: string | undefined;
  let functionName: string | undefined;
  let current: ts.Node | undefined = node.parent;

  while (current) {
    if (!methodName && ts.isMethodDeclaration(current)) {
      methodName = propertyNameText(current.name);
    }
    if (!functionName && ts.isFunctionDeclaration(current)) functionName = current.name?.text;
    if (!className && (ts.isClassDeclaration(current) || ts.isClassExpression(current))) {
      className = current.name?.text;
      break;
    }
    current = current.parent;
  }

  return { className, methodName: methodName ?? functionName };
}

function registerImports(sourceFile: ts.SourceFile, scope: Scope): void {
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.importClause) {
      continue;
    }

    const fromWxtBrowser = statement.moduleSpecifier.text === 'wxt/browser';
    if (statement.importClause.name) {
      scope.bindings.set(statement.importClause.name.text, null);
    }

    const bindings = statement.importClause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      scope.bindings.set(
        bindings.name.text,
        fromWxtBrowser ? { kind: 'browser-namespace' } : null,
      );
      continue;
    }
    if (!bindings || !ts.isNamedImports(bindings)) continue;

    for (const element of bindings.elements) {
      const importedName = element.propertyName?.text ?? element.name.text;
      scope.bindings.set(
        element.name.text,
        fromWxtBrowser && importedName === 'browser'
          ? { kind: 'browser' }
          : null,
      );
    }
  }
}

function scanStorageWrites(source: string, filePath: string): StorageWrite[] {
  const normalizedFilePath = normalizePath(filePath);
  const sourceFile = ts.createSourceFile(
    normalizedFilePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    normalizedFilePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const writes: StorageWrite[] = [];
  const sourceScope = childScope();
  registerImports(sourceFile, sourceScope);

  const visit = (node: ts.Node, scope: Scope): void => {
    if (ts.isImportDeclaration(node)) return;

    if (isFunctionLikeNode(node)) {
      const functionScope = childScope(scope);
      for (const parameter of node.parameters) {
        predeclareBindingName(parameter.name, functionScope);
        if (parameter.initializer) visit(parameter.initializer, functionScope);
      }
      if (node.body) visit(node.body, functionScope);
      return;
    }

    if (ts.isBlock(node)) {
      const blockScope = childScope(scope);
      for (const statement of node.statements) visit(statement, blockScope);
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      predeclareBindingName(node.name, scope);
      if (node.initializer) visit(node.initializer, scope);
      bindBindingName(node.name, resolveAlias(node.initializer, scope), scope);
      return;
    }

    if (ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      visit(node.right, scope);
      assignExpression(node.left, resolveAlias(node.right, scope), scope);
      return;
    }

    if (ts.isCallExpression(node)) {
      const alias = resolveAlias(node.expression, scope);
      if (alias?.kind === 'mutator') {
        const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        writes.push({
          argumentText: node.arguments.map((argument) => argument.getText(sourceFile).replace(/\s+/g, ' ').trim()).join(', '),
          ...ownerOf(node),
          column: position.character + 1,
          filePath: normalizedFilePath,
          line: position.line + 1,
          operation: alias.operation,
          origin: alias.origin,
          sourceText: node.getText(sourceFile).replace(/\s+/g, ' ').slice(0, 180),
        });
      }
    }

    ts.forEachChild(node, (child) => visit(child, scope));
  };

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) visit(statement, sourceScope);
  }
  return writes;
}

function ownerKey(write: StorageWrite): string {
  return `${write.filePath}::${write.className ?? '<none>'}::${write.methodName ?? '<none>'}`;
}

function formatWrite(write: StorageWrite): string {
  return `${write.filePath}:${write.line}:${write.column} ` +
    `${write.origin}.${write.operation} in ` +
    `${write.className ?? '<none>'}.${write.methodName ?? '<none>'}: ` +
    write.sourceText;
}

describe('storage write boundaries', () => {
  it('scopes FSM metadata writes to exact functions, fixed keys and source-free value contracts', () => {
    const queueFile = 'src/core/page-bridge/fsm-mutation-queue.ts';
    const recoveryFile = 'src/core/page-bridge/fsm-mutation-recovery.ts';
    const contracts: Record<string, string[]> = {
      [`${queueFile}::<none>::noteFsmMutationCompletion`]: [
        'set:{ [key]: { ...(stored as AccountLock), executionFinished: true } }',
      ],
      [`${queueFile}::<none>::runSerializedFsmMutation`]: [
        'set:{ [receiptKey]: receipts }', 'remove:consumed', 'set:{ [key]: lock }',
        'set:{ [receiptKey]: [...receipts.filter((entry) => entry.operationId !== lock.operationId), receipt] }',
        'remove:key', 'set:{ [key]: { ...lock, executionFinished: true } }',
      ],
      [`${recoveryFile}::<none>::acknowledgeFsmMutationRecovery`]: [
        'set:{ [`${FSM_RECOVERY_ACK_PREFIX}${operation.operationId}`]: { operationId: operation.operationId, intentId: operation.audit.intentId, payloadHash: fsmMutationPayloadHash(operation), accountId, } }',
      ],
    };
    const writes = [queueFile, recoveryFile].flatMap(scanProductionFile);
    expect(Array.from(new Set(writes.map(ownerKey))).sort()).toEqual(Object.keys(contracts).sort());
    for (const [owner, expected] of Object.entries(contracts)) {
      const owned = writes.filter((write) => ownerKey(write) === owner);
      expect(owned.map((write) => write.origin)).toEqual(expected.map(() => 'browser.storage.local'));
      expect(owned.map((write) => `${write.operation}:${write.argumentText}`)).toEqual(expected);
    }
    const initializers = (file: string, name: string): string[] => {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const values: string[] = [];
      const visit = (node: ts.Node): void => { if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) values.push(node.initializer.getText(source).replace(/\s+/g, ' ').trim()); ts.forEachChild(node, visit); };
      visit(source); return values;
    };
    expect(initializers(queueFile, 'key')).toEqual(['`fsmMutationLockV1:${account}`', '`fsmMutationLockV1:${account}`']);
    expect(initializers(queueFile, 'receiptKey')).toEqual(['`fsmMutationReceiptsV1:${account}`']);
    expect(initializers(queueFile, 'RECEIPT_LIMIT')).toEqual(['128']);
    expect(initializers(recoveryFile, 'FSM_RECOVERY_ACK_PREFIX')).toEqual(["'fsmMutationAcknowledgementV1:'"]);
    expect(initializers(queueFile, 'lock')).toContain('{ accountId: account, auditId: operation.audit.intentId, operationId: operation.operationId, payloadHash: fsmMutationPayloadHash(operation), startedAt: Date.now(), executionFinished: false }');
    const wrongFunction = scanStorageWrites('function rogue() { browser.storage.local.set({ arbitrary: true }); }', queueFile);
    expect(ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(wrongFunction[0]))).toBe(false);
    const extraWrite = scanStorageWrites('function runSerializedFsmMutation() { browser.storage.local.set({ arbitrary: true }); }', queueFile)[0];
    expect(contracts[ownerKey(extraWrite)]).not.toContain(`${extraWrite.operation}:${extraWrite.argumentText}`);
  });
  it('recognizes direct, optional, computed, aliased and destructured mutations', () => {
    const source = `
      import { browser as importedBrowser } from 'wxt/browser';
      import * as wxtBrowser from 'wxt/browser';

      browser.storage.local.set({ direct: true });
      browser?.['storage']?.local?.['remove']?.('direct');

      const browserAlias = browser;
      const storageAlias = browserAlias.storage;
      const localAlias = storageAlias.local;
      localAlias.clear();

      const { local: destructuredLocal } = importedBrowser.storage;
      destructuredLocal.set({ destructured: true });
      const { remove: removeLocal } = destructuredLocal;
      removeLocal('destructured');

      importedBrowser.storage.local.set({ imported: true });
      wxtBrowser.browser.storage.local.clear();

      let reassignedLocal: unknown;
      reassignedLocal = importedBrowser.storage.local;
      (reassignedLocal as any).remove('reassigned');

      class RogueStorageWriter {
        mutate() {
          this.storage.set({ direct: true });
          this['storage']?.['remove']?.('computed');
          const { clear } = this.storage;
          clear();
        }
      }
    `;

    expect(
      scanStorageWrites(source, 'fixtures/positive.ts')
        .map(({ operation, origin }) => `${origin}.${operation}`),
    ).toEqual([
      'browser.storage.local.set',
      'browser.storage.local.remove',
      'browser.storage.local.clear',
      'browser.storage.local.set',
      'browser.storage.local.remove',
      'browser.storage.local.set',
      'browser.storage.local.clear',
      'browser.storage.local.remove',
      'this.storage.set',
      'this.storage.remove',
      'this.storage.clear',
    ]);
  });

  it('ignores similarly named APIs, reads and shadowed browser bindings', () => {
    const source = `
      import { browser as importedBrowser } from 'wxt/browser';

      const map = new Map();
      map.set('key', 'value');
      new URLSearchParams().set('key', 'value');
      new FormData().set('key', 'value');
      setFeatureSetting('feature', 'setting', true);

      importedBrowser.storage.local.get('key');
      const { get: readLocal } = importedBrowser.storage.local;
      readLocal('key');

      const mapAlias = map;
      mapAlias.set('another', 'value');
      const { set: setMapValue } = map;
      setMapValue('third', 'value');

      function shadowImport(importedBrowser: any) {
        importedBrowser.storage.local.set({ notTheImportedBrowser: true });
      }

      const browser = {
        storage: {
          local: {
            set() {},
          },
        },
      };
      browser.storage.local.set({ notTheGlobalBrowser: true });

      class ReadOnlyStorage {
        read() {
          this.storage.get('key');
        }
      }
    `;

    expect(scanStorageWrites(source, 'fixtures/negative.ts')).toEqual([]);
  });

  it('allows writes only in the exact centralized mutation owners', () => {
    const allowedSource = `
      class AuditStorageMutationExecutor {
        private executeNow() {
          this.storage.set({ allowed: true });
        }
      }
    `;
    const wrongMethodSource = allowedSource.replace('executeNow', 'execute');
    const wrongClassSource = allowedSource.replace(
      'AuditStorageMutationExecutor',
      'UnreviewedStorageMutationExecutor',
    );

    const allowed = scanStorageWrites(
      allowedSource,
      'src/core/storage/audit-storage-background.ts',
    );
    const wrongMethod = scanStorageWrites(
      wrongMethodSource,
      'src/core/storage/audit-storage-background.ts',
    );
    const wrongClass = scanStorageWrites(
      wrongClassSource,
      'src/core/storage/audit-storage-background.ts',
    );
    const wrongFile = scanStorageWrites(allowedSource, 'src/modules/rogue.ts');

    expect(allowed).toHaveLength(1);
    expect(ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(allowed[0]))).toBe(true);
    for (const finding of [...wrongMethod, ...wrongClass, ...wrongFile]) {
      expect(ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(finding))).toBe(false);
    }

    const presetSource = allowedSource
      .replace('AuditStorageMutationExecutor', 'FeatureStorageMutationExecutor')
      .replace('executeNow', 'executePresetNow');
    const presetFile = 'src/core/storage/feature-storage-background.ts';
    const preset = scanStorageWrites(presetSource, presetFile);
    expect(preset).toHaveLength(1);
    expect(ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(preset[0]))).toBe(true);
    for (const finding of [
      ...scanStorageWrites(presetSource.replace('executePresetNow', 'executePreset'), presetFile),
      ...scanStorageWrites(presetSource.replace('FeatureStorageMutationExecutor', 'UnreviewedStorageMutationExecutor'), presetFile),
      ...scanStorageWrites(presetSource, 'src/modules/rogue.ts'),
    ]) {
      expect(ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(finding))).toBe(false);
    }
  });

  it('keeps every production storage mutation inside an approved owner', () => {
    const writes = ['src', 'entrypoints']
      .flatMap(collectTypeScriptFiles)
      .flatMap(scanProductionFile);
    const unapproved = writes.filter(
      (write) => !ALLOWED_STORAGE_WRITE_OWNERS.has(ownerKey(write)),
    );
    const observedOwners = Array.from(new Set(writes.map(ownerKey))).sort();

    expect(unapproved.map(formatWrite)).toEqual([]);
    expect(observedOwners).toEqual(Array.from(ALLOWED_STORAGE_WRITE_OWNERS).sort());
    expect(writes.length).toBeGreaterThan(0);
  }, 20_000);
});
