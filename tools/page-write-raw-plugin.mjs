import { transform } from 'esbuild';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RECEIVER = 'public/page-write-runner.js';
const READ_RECEIVER = 'public/page-bridge.js';
const BINDING = '__raccodeck_write_receiver__';
const CANONICAL_CACHE_MAX_ENTRIES = 8;
const CANONICAL_CACHE_MAX_BYTES = 2 * 1024 * 1024;
const canonicalReceiverCache = new Map();
let canonicalReceiverCacheBytes = 0;
let canonicalReceiverCacheHits = 0;
let canonicalReceiverCacheMisses = 0;
const normalize = path => path.replaceAll('\\', '/');
const unwrap = node => ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;
function parse(source) {
  const ast = ts.createSourceFile('receiver.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw new Error('Page-write receiver is not a valid expression.');
  return ast;
}
function assertInvokedFunction(expression) {
  const call = unwrap(expression);
  if (!ts.isCallExpression(call) || call.arguments.length || !ts.isFunctionExpression(unwrap(call.expression))) {
    throw new Error('Page-write receiver must be one invoked function expression.');
  }
}
function legalNotices(trivia, allowTerminator = false) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, trivia);
  const notices = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.WhitespaceTrivia || token === ts.SyntaxKind.NewLineTrivia) continue;
    if (allowTerminator && token === ts.SyntaxKind.SemicolonToken) { allowTerminator = false; continue; }
    if (token !== ts.SyntaxKind.MultiLineCommentTrivia && token !== ts.SyntaxKind.SingleLineCommentTrivia) {
      throw new Error('Unsupported page-write source trivia.');
    }
    const comment = scanner.getTokenText();
    if (/^\/\*!|^\/\/!|@license|@preserve/i.test(comment)) notices.push(comment);
  }
  return notices;
}
function lexicalLeaves(node, ast) {
  const leaves = [];
  function visit(current) {
    if (current.kind >= ts.SyntaxKind.FirstJSDocNode && current.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = current.getChildren(ast);
    if (children.length) { children.forEach(visit); return; }
    if (current.kind === ts.SyntaxKind.SyntaxList || current.kind === ts.SyntaxKind.EndOfFileToken) return;
    const start = current.getStart(ast), end = current.end;
    if (current.kind > ts.SyntaxKind.LastToken || start >= end || (leaves.length && start < leaves[leaves.length - 1].end)) {
      throw new Error('Unsupported or overlapping page-write lexical leaves.');
    }
    leaves.push({ kind: current.kind, text: ast.text.slice(start, end), start, end });
  }
  visit(node);
  return leaves;
}
function isDelimiter(kind) {
  return kind === ts.SyntaxKind.OpenParenToken || kind === ts.SyntaxKind.CloseParenToken ||
    kind === ts.SyntaxKind.OpenBraceToken || kind === ts.SyntaxKind.CloseBraceToken ||
    kind === ts.SyntaxKind.OpenBracketToken || kind === ts.SyntaxKind.CloseBracketToken ||
    kind === ts.SyntaxKind.CommaToken || kind === ts.SyntaxKind.SemicolonToken;
}
// These punctuators cannot merge with a neighbouring name or literal. Two
// adjacent operators still keep their space (for example "a + +b").
const spacedOperators = new Set([
  ts.SyntaxKind.EqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.ColonToken,
]);
function isWordOrLiteral(kind) {
  return kind === ts.SyntaxKind.Identifier || kind === ts.SyntaxKind.NumericLiteral ||
    kind === ts.SyntaxKind.StringLiteral || kind >= ts.SyntaxKind.FirstKeyword && kind <= ts.SyntaxKind.LastKeyword;
}
function compactTrivia(gap, left, right) {
  if (!gap) return '';
  // Retain every existing line-terminator boundary, including one inside a
  // comment. This preserves ASI and restrictive return/throw/postfix/async grammar.
  const separator = /[\r\n\u2028\u2029]/.test(gap) ? '\n' : ' ';
  const notices = legalNotices(gap);
  if (notices.length) return separator + notices.join(separator) + separator;
  // Delimiters are already separate tokens. Preserve every line break, including ASI boundaries.
  if (separator === ' ' && (isDelimiter(left.kind) || isDelimiter(right.kind) ||
    spacedOperators.has(left.kind) && isWordOrLiteral(right.kind) ||
    spacedOperators.has(right.kind) && isWordOrLiteral(left.kind))) return '';
  return separator;
}

/** Compact only a used expression; never optimize a discarded script's completion value. */
export async function compactPageWriteReceiver(source) {
  const input = parse(source);
  if (input.statements.length !== 1 || !ts.isExpressionStatement(input.statements[0])) {
    throw new Error('Page-write receiver must contain exactly one expression.');
  }
  assertInvokedFunction(input.statements[0].expression);
  const expressionNode = input.statements[0].expression;
  const expression = expressionNode.getText(input);
  // esbuild validates the protected expression with optimization disabled. Its
  // printer still rewrites shorthands/undefined and disambiguates some names;
  // NEVER consume that output as a whitespace-only representation.
  const result = await transform(`const ${BINDING} = ${expression};`, {
    loader: 'js', target: 'esnext', charset: 'utf8', legalComments: 'inline',
    minifyWhitespace: true, minifySyntax: false, minifyIdentifiers: false,
    treeShaking: false, sourcemap: false,
  });
  const output = parse(result.code);
  const statement = output.statements[0];
  if (output.statements.length !== 1 || !statement || !ts.isVariableStatement(statement)
    || statement.declarationList.declarations.length !== 1) throw new Error('Ambiguous compact page-write receiver output.');
  const binding = statement.declarationList.declarations[0];
  if (!ts.isIdentifier(binding.name) || binding.name.text !== BINDING || !binding.initializer) {
    throw new Error('Compact page-write receiver lost its protected expression.');
  }
  assertInvokedFunction(binding.initializer);
  const leaves = lexicalLeaves(expressionNode, input);
  let compact = '', previous;
  for (const leaf of leaves) {
    if (previous) compact += compactTrivia(source.slice(previous.end, leaf.start), previous, leaf);
    compact += leaf.text; previous = leaf;
  }
  const outside = legalNotices(source.slice(0, leaves[0].start))
    .concat(legalNotices(source.slice(leaves[leaves.length - 1].end), true));
  // A leading notice with newlines must remain inside parentheses after return.
  if (outside.length) compact = '(' + outside.join('\n') + '\n' + compact + '\n)';
  const verified = parse(compact);
  if (verified.statements.length !== 1 || !ts.isExpressionStatement(verified.statements[0])) throw new Error('Invalid compact receiver expression.');
  assertInvokedFunction(verified.statements[0].expression);
  const signature = (node, ast) => lexicalLeaves(unwrap(node), ast).map(({ kind, text }) => [kind, text]);
  if (JSON.stringify(signature(expressionNode, input)) !== JSON.stringify(signature(verified.statements[0].expression, verified))) {
    throw new Error('Compact page-write receiver changed runtime tokens.');
  }
  return compact;
}

/** The page-read caller also returns one invoked function expression. Use the
 * identical lexical-only model; do not rewrite the original public asset. */
export async function compactPageReadReceiver(source) {
  return compactPageWriteReceiver(source);
}

function boundProgram(source) {
  const file = 'canonical-receiver.js', ast = parse(source);
  const program = ts.createProgram([file], { allowJs: true, checkJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest }, {
    getSourceFile: name => name === file ? ast : undefined,
    getDefaultLibFileName: () => '', writeFile() { throw new Error('Canonical binding must not emit files.'); },
    getCurrentDirectory: () => '', getDirectories: () => [], fileExists: name => name === file,
    readFile: name => name === file ? source : undefined, getCanonicalFileName: name => name,
    useCaseSensitiveFileNames: () => true, getNewLine: () => '\n',
  });
  return { ast, checker: program.getTypeChecker() };
}
function includesFunction(node) {
  if (ts.isFunctionLike(node) || ts.isClassExpression(node)) return true;
  return ts.forEachChild(node, includesFunction) === true;
}
function shortIdentifier(index) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let name = '';
  do { name = alphabet[index % alphabet.length] + name; index = Math.floor(index / alphabet.length) - 1; } while (index >= 0);
  return name;
}

function cacheByteLength(source, output) {
  return Buffer.byteLength(source, 'utf8') + Buffer.byteLength(output, 'utf8');
}

function readCanonicalReceiverCache(source) {
  const entry = canonicalReceiverCache.get(source);
  if (!entry) return;
  // Map insertion order is the LRU order. Refresh only fully verified output.
  canonicalReceiverCache.delete(source);
  canonicalReceiverCache.set(source, entry);
  return entry.output;
}

function cacheCanonicalReceiver(source, output) {
  const existing = canonicalReceiverCache.get(source);
  if (existing) {
    // Concurrent compactions may both finish after their independent checks.
    // Retain the first verified result without counting its bytes twice.
    canonicalReceiverCache.delete(source);
    canonicalReceiverCache.set(source, existing);
    return;
  }
  const bytes = cacheByteLength(source, output);
  // A single unbounded caller input must not become retained process memory.
  if (bytes > CANONICAL_CACHE_MAX_BYTES) return;
  while (canonicalReceiverCache.size >= CANONICAL_CACHE_MAX_ENTRIES ||
    canonicalReceiverCacheBytes + bytes > CANONICAL_CACHE_MAX_BYTES) {
    const oldest = canonicalReceiverCache.entries().next().value;
    if (!oldest) break;
    canonicalReceiverCache.delete(oldest[0]);
    canonicalReceiverCacheBytes -= oldest[1].bytes;
  }
  canonicalReceiverCache.set(source, { output, bytes });
  canonicalReceiverCacheBytes += bytes;
}

export function getCanonicalReceiverCacheDiagnostics() {
  return Object.freeze({
    entries: canonicalReceiverCache.size,
    bytes: canonicalReceiverCacheBytes,
    hits: canonicalReceiverCacheHits,
    misses: canonicalReceiverCacheMisses,
    maxEntries: CANONICAL_CACHE_MAX_ENTRIES,
    maxBytes: CANONICAL_CACHE_MAX_BYTES,
  });
}

/** Canonical build mode changes only proven local identifier tokens. The public
 * assets and the distinct lexical-only exported contract remain untouched. */
export async function compactCanonicalReceiver(source) {
  const cached = readCanonicalReceiverCache(source);
  if (cached !== undefined) {
    canonicalReceiverCacheHits += 1;
    return cached;
  }
  canonicalReceiverCacheMisses += 1;
  const lexical = await compactPageWriteReceiver(source);
  const { ast, checker } = boundProgram(lexical);
  const identifiers = [], candidates = new Map(), protectedSymbols = new Set(), reserved = new Set();
  let dynamicScope = false;
  function symbol(node) { return checker.getSymbolAtLocation(node); }
  function protect(node) { const value = node && symbol(node); if (value) protectedSymbols.add(value); }
  function visit(node) {
    if (ts.isIdentifier(node)) { identifiers.push(node); reserved.add(node.text); }
    if (ts.isWithStatement(node) || ts.isCallExpression(node) && ts.isIdentifier(unwrap(node.expression)) && unwrap(node.expression).text === 'eval') dynamicScope = true;
    const reflectsSource = ts.isPropertyAccessExpression(node) && node.name.text === 'toString'
      || ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'toString';
    if (reflectsSource) {
      const value = symbol(node.expression);
      if (value?.declarations?.some(declaration => ts.isFunctionLike(declaration) || ts.isClassLike(declaration)
        || ts.isVariableDeclaration(declaration) && declaration.initializer && includesFunction(declaration.initializer))) dynamicScope = true;
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'prototype'
        && node.expression.expression.getText(ast).endsWith('Function')) dynamicScope = true;
    }
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      const value = symbol(node.name);
      if (value) candidates.set(value, node.name.text);
      if (node.initializer && includesFunction(node.initializer)) protect(node.name);
      if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && !node.propertyName && !node.dotDotDotToken) protect(node.name);
    }
    // Preserve inferred Function.name, including a later anonymous assignment.
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.BarBarEqualsToken,
      ts.SyntaxKind.AmpersandAmpersandEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken].includes(node.operatorToken.kind)
      && ts.isIdentifier(node.left) && includesFunction(node.right)) protect(node.left);
    if (ts.isShorthandPropertyAssignment(node)) { const value = checker.getShorthandAssignmentValueSymbol(node); if (value) protectedSymbols.add(value); }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  // Strings evaluated in local scope cannot be rebound from static references.
  if (dynamicScope) return lexical;
  const changes = new Map(), groups = new Map();
  let sequence = 0;
  for (const [value, oldName] of candidates) {
    if (protectedSymbols.has(value)) continue;
    let name;
    do { name = shortIdentifier(sequence++); } while (reserved.has(name) || ts.isIdentifierText(name, ts.ScriptTarget.Latest) === false
      || ts.stringToToken(name) !== undefined);
    if (name.length >= oldName.length) continue;
    reserved.add(name); groups.set(value, { name, nodes: [], declarations: value.declarations?.length ?? 0 });
  }
  for (const node of identifiers) {
    const group = groups.get(symbol(node)); if (!group) continue;
    const parent = node.parent;
    // Property names, labels and declaration names outside the selected plain
    // bindings are observable syntax, never variable-reference replacements.
    if (parent.name === node && !ts.isVariableDeclaration(parent) && !ts.isParameter(parent) && !ts.isBindingElement(parent)
      || ts.isPropertyAccessExpression(parent) && parent.name === node || ts.isBreakOrContinueStatement(parent) || ts.isLabeledStatement(parent)) continue;
    group.nodes.push(node); changes.set(node.getStart(ast) + ':' + node.end, group.name);
  }
  const expression = ast.statements[0].expression;
  const leaves = lexicalLeaves(expression, ast);
  let output = lexical;
  for (const leaf of [...leaves].reverse()) {
    const name = changes.get(leaf.start + ':' + leaf.end);
    if (name) output = output.slice(0, leaf.start) + name + output.slice(leaf.end);
  }
  const verified = boundProgram(output), statement = verified.ast.statements[0];
  if (verified.ast.statements.length !== 1 || !ts.isExpressionStatement(statement)) throw new Error('Canonical receiver lost its expression.');
  assertInvokedFunction(statement.expression);
  const actual = lexicalLeaves(statement.expression, verified.ast).map(({ kind, text }) => [kind, text]);
  const expected = leaves.map(leaf => [leaf.kind, changes.get(leaf.start + ':' + leaf.end) ?? leaf.text]);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Canonical receiver changed tokens beyond bound identifiers.');
  const references = new Map();
  function check(node) {
    if (ts.isIdentifier(node)) { const list = references.get(node.text) ?? []; list.push(node); references.set(node.text, list); }
    ts.forEachChild(node, check);
  }
  check(verified.ast);
  for (const group of groups.values()) {
    const nodes = references.get(group.name) ?? [];
    const value = nodes[0] && verified.checker.getSymbolAtLocation(nodes[0]);
    if (nodes.length !== group.nodes.length || !value || value.declarations?.length !== group.declarations
      || nodes.some(node => verified.checker.getSymbolAtLocation(node) !== value)) throw new Error('Canonical receiver changed local binding edges.');
  }
  // Cache only after lexical tokens and binding edges have independently passed.
  cacheCanonicalReceiver(source, output);
  return output;
}

/** @param {string} receiver @param {string} name
 * @param {{root?: string}} options @returns {import('vite').Plugin} */
function createCanonicalRawPlugin(receiver, name, options, compactSource = compactCanonicalReceiver) {
  let root = resolve(options.root ?? PROJECT_ROOT);
  const canonical = () => normalize(resolve(root, receiver));
  function matches(id, importer) {
    const normalized = normalize(id);
    const query = normalized.indexOf('?');
    if (query < 0 || normalized.slice(query) !== '?raw' || normalized.includes('\0')) return false;
    let path = normalized.slice(0, query);
    if (path.startsWith('/@fs/')) path = path.slice(5);
    if (path.startsWith('.')) {
      if (!importer || importer.includes('\0')) return false;
      path = resolve(dirname(normalize(importer).split('?')[0]), path);
    }
    return normalize(path) === canonical();
  }
  return {
    name, apply: 'build', enforce: 'pre',
    configResolved(config) { if (!options.root) root = resolve(config.root); },
    resolveId(id, importer) { return matches(id, importer) ? canonical() + '?raw' : null; },
    async load(id) {
      if (!matches(id)) return null;
      const path = resolve(root, receiver);
      this.addWatchFile(path);
      const compact = await compactSource(readFileSync(path, 'utf8'));
      return 'export default ' + JSON.stringify(compact).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + ';';
    },
  };
}

/** @param {{root?: string}} options @returns {import('vite').Plugin} */
export function createPageWriteRawPlugin(options = {}) {
  return createCanonicalRawPlugin(RECEIVER, 'raccodeck:page-write-raw-expression', options);
}

/** Only the canonical page-read asset's exact ?raw query is eligible.
 * @param {{root?: string}} options @returns {import('vite').Plugin} */
export function createPageReadRawPlugin(options = {}) {
  return createCanonicalRawPlugin(READ_RECEIVER, 'raccodeck:page-read-raw-expression', options);
}

async function compactReaderFunction(source) {
  // The shared verifier accepts an IIFE. Return only the enclosed function
  // expression so injecting it still creates an inert, lexically scoped reader.
  const wrapped = await compactCanonicalReceiver('(function(){return (' + source + '\n);})()');
  const ast = parse(wrapped);
  const call = unwrap(ast.statements[0].expression);
  const statements = unwrap(call.expression).body.statements;
  const result = statements[0];
  if (statements.length !== 1 || !ts.isReturnStatement(result) || !result.expression
    || !ts.isFunctionExpression(unwrap(result.expression))) throw new Error('Expected an inert reader function.');
  return result.expression.getText(ast);
}

/** @param {{root?: string}} options @returns {import('vite').Plugin[]} */
export function createPageReaderFunctionRawPlugins(options = {}) {
  return ['fsm-exact-source', 'native-popup-evidence', 'stock-inventory-reader'].map(name =>
    createCanonicalRawPlugin('src/core/page-bridge/' + name + '.js', 'raccodeck:reader-' + name, options, compactReaderFunction));
}
