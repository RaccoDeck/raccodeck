import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REGISTRY_PATH = join('src', 'platform', 'netsuite', 'anchor-registry.ts');
const OUTPUT_PATH = join('docs', 'ANCHOR_CATALOG.md');

function propertyName(property, source) {
  if (!property.name) return undefined;
  if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) return property.name.text;
  return property.name.getText(source);
}

function propertyMap(object, source) {
  return new Map(object.properties
    .filter(ts.isPropertyAssignment)
    .map((property) => [propertyName(property, source), property.initializer]));
}

function unwrap(expression) {
  let current = expression;
  while (
    ts.isAsExpression(current)
    || ts.isParenthesizedExpression(current)
    || ts.isSatisfiesExpression(current)
    || ts.isTypeAssertionExpression(current)
  ) current = current.expression;
  return current;
}

function stringLiteral(expression, label, source) {
  const value = expression && unwrap(expression);
  if (!value || !ts.isStringLiteral(value)) throw new Error(`${label} must be a string literal in ${source.fileName}.`);
  return value.text;
}

function optionalStringArray(expression, label, source) {
  if (!expression) return [];
  const value = unwrap(expression);
  if (!ts.isArrayLiteralExpression(value)) throw new Error(`${label} must be a literal array in ${source.fileName}.`);
  return value.elements.map((element, index) => stringLiteral(element, `${label}[${index}]`, source));
}

function findDefaultAnchorArray(source) {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'DEFAULT_ANCHORS' || !declaration.initializer) continue;
      const initializer = unwrap(declaration.initializer);
      if (!ts.isCallExpression(initializer) || initializer.expression.getText(source) !== 'Object.freeze') {
        throw new Error('DEFAULT_ANCHORS must remain a static Object.freeze([...]) declaration.');
      }
      const array = initializer.arguments[0] && unwrap(initializer.arguments[0]);
      if (!array || !ts.isArrayLiteralExpression(array)) throw new Error('DEFAULT_ANCHORS must freeze a literal array.');
      return array;
    }
  }
  throw new Error('DEFAULT_ANCHORS was not found.');
}

export function readAnchorDefinitions(root = process.cwd()) {
  const path = resolve(root, REGISTRY_PATH);
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const definitions = findDefaultAnchorArray(source).elements.map((element, definitionIndex) => {
    const object = unwrap(element);
    if (!ts.isObjectLiteralExpression(object)) throw new Error(`DEFAULT_ANCHORS[${definitionIndex}] must be an object literal.`);
    const properties = propertyMap(object, source);
    const id = stringLiteral(properties.get('id'), `DEFAULT_ANCHORS[${definitionIndex}].id`, source);
    const target = stringLiteral(properties.get('target'), `${id}.target`, source);
    const variantsNode = properties.get('variants') && unwrap(properties.get('variants'));
    if (!variantsNode || !ts.isArrayLiteralExpression(variantsNode)) throw new Error(`${id}.variants must be a literal array.`);
    const variants = variantsNode.elements.map((variantNode, variantIndex) => {
      const variant = unwrap(variantNode);
      if (!ts.isObjectLiteralExpression(variant)) throw new Error(`${id}.variants[${variantIndex}] must be an object literal.`);
      const variantProperties = propertyMap(variant, source);
      return {
        id: stringLiteral(variantProperties.get('id'), `${id}.variants[${variantIndex}].id`, source),
        target: variantProperties.has('target')
          ? stringLiteral(variantProperties.get('target'), `${id}.variants[${variantIndex}].target`, source)
          : target,
        selectors: optionalStringArray(variantProperties.get('selectors'), `${id}.variants[${variantIndex}].selectors`, source),
        shellModes: optionalStringArray(variantProperties.get('shellModes'), `${id}.variants[${variantIndex}].shellModes`, source),
        contentKinds: optionalStringArray(variantProperties.get('contentKinds'), `${id}.variants[${variantIndex}].contentKinds`, source),
        hasPredicate: variantProperties.has('accept'),
      };
    });
    return {
      id,
      description: stringLiteral(properties.get('description'), `${id}.description`, source),
      reviewOwner: stringLiteral(properties.get('reviewOwner'), `${id}.reviewOwner`, source),
      target,
      pageTypes: optionalStringArray(properties.get('pageTypes'), `${id}.pageTypes`, source),
      variants,
    };
  });

  const ids = new Set();
  for (const definition of definitions) {
    if (ids.has(definition.id)) throw new Error(`Duplicate anchor definition: ${definition.id}.`);
    ids.add(definition.id);
    if (!definition.description.trim()) throw new Error(`${definition.id} requires a description.`);
    if (!definition.reviewOwner.trim()) throw new Error(`${definition.id} requires a review owner or "unassigned".`);
    if (!['host', 'content'].includes(definition.target)) throw new Error(`${definition.id} has invalid target ${definition.target}.`);
    if (definition.variants.length === 0) throw new Error(`${definition.id} requires at least one variant.`);
    const variantIds = new Set();
    for (const variant of definition.variants) {
      if (variantIds.has(variant.id)) throw new Error(`Duplicate ${definition.id} variant: ${variant.id}.`);
      variantIds.add(variant.id);
      if (!['host', 'content'].includes(variant.target)) throw new Error(`${definition.id}/${variant.id} has invalid target ${variant.target}.`);
      if (variant.selectors.length === 0) throw new Error(`${definition.id}/${variant.id} requires at least one selector.`);
    }
  }
  return definitions;
}

function sourceFilesUnder(path) {
  const files = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) files.push(...sourceFilesUnder(child));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(child);
  }
  return files;
}

export function discoverAnchorConsumers(root = process.cwd()) {
  const modulesRoot = resolve(root, 'src', 'modules');
  const consumers = [];
  for (const path of sourceFilesUnder(modulesRoot).sort()) {
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true,
      path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.expression.getText(source).endsWith('createNetSuitePlacementLease')) {
        const options = node.arguments[0] && unwrap(node.arguments[0]);
        if (!options || !ts.isObjectLiteralExpression(options)) {
          throw new Error(`Placement lease options must be a static object in ${relative(root, path)}.`);
        }
        const properties = propertyMap(options, source);
        const anchorId = stringLiteral(properties.get('anchorId'), 'anchorId', source);
        const ownerId = stringLiteral(properties.get('ownerId'), 'ownerId', source);
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        const sourcePath = relative(root, path).replaceAll('\\', '/');
        const moduleId = relative(modulesRoot, path).split(/[\\/]/)[0];
        consumers.push({ anchorId, ownerId, moduleId, sourcePath, line: position.line + 1 });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return consumers.sort((left, right) => (
    left.anchorId.localeCompare(right.anchorId)
    || left.moduleId.localeCompare(right.moduleId)
    || left.sourcePath.localeCompare(right.sourcePath)
    || left.line - right.line
  ));
}

function escapeCell(value) {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function codeList(values, fallback = 'all') {
  return values.length ? values.map((value) => `\`${value}\``).join(', ') : fallback;
}

function consumerLinks(consumers) {
  if (consumers.length === 0) return 'None detected';
  return consumers.map((consumer) => (
    `[\`${consumer.moduleId}\`](../${consumer.sourcePath}) (owner \`${consumer.ownerId}\`)`
  )).join('<br>');
}

export function buildAnchorCatalogMarkdown(root = process.cwd()) {
  const definitions = readAnchorDefinitions(root);
  const consumers = discoverAnchorConsumers(root);
  const definitionIds = new Set(definitions.map((definition) => definition.id));
  const unknownConsumer = consumers.find((consumer) => !definitionIds.has(consumer.anchorId));
  if (unknownConsumer) {
    throw new Error(`${unknownConsumer.sourcePath}:${unknownConsumer.line} consumes unknown anchor ${unknownConsumer.anchorId}.`);
  }

  const lines = [
    '# NetSuite anchor catalog',
    '',
    '<!-- Generated by tools/generate-anchor-catalog.mjs. Do not edit by hand. -->',
    '',
    'This catalog is generated from `DEFAULT_ANCHORS` in `src/platform/netsuite/anchor-registry.ts`. Consumers are discovered from literal `createNetSuitePlacementLease(...)` calls under `src/modules`; they are not maintained in a parallel table.',
    '',
    'Generate with `node tools/generate-anchor-catalog.mjs`; verify freshness with `node tools/generate-anchor-catalog.mjs --check`.',
    '',
    `- Registered anchors: ${definitions.length}`,
    `- Verifiable runtime consumers: ${consumers.length}`,
    '- `unassigned` is intentional: no selector-review owner has accepted accountability yet.',
    '',
    '| Anchor | Purpose | Review owner | Page families | Default document | Source-verified consumers |',
    '|---|---|---|---|---|---|',
  ];

  for (const definition of definitions) {
    const matchingConsumers = consumers.filter((consumer) => consumer.anchorId === definition.id);
    lines.push(`| ${[
      `\`${definition.id}\``,
      definition.description,
      `\`${definition.reviewOwner}\``,
      codeList(definition.pageTypes),
      `\`${definition.target}\``,
      consumerLinks(matchingConsumers),
    ].map(escapeCell).join(' | ')} |`);
  }

  lines.push('', '## Variants', '');
  for (const definition of definitions) {
    lines.push(
      `### \`${definition.id}\``,
      '',
      '| Variant | Target document | Shell modes | Content kinds | Selectors | Additional predicate |',
      '|---|---|---|---|---|---|',
    );
    for (const variant of definition.variants) {
      lines.push(`| ${[
        `\`${variant.id}\``,
        `\`${variant.target}\``,
        codeList(variant.shellModes),
        codeList(variant.contentKinds),
        variant.selectors.map((selector) => `\`${selector}\``).join('<br>'),
        variant.hasPredicate ? 'yes' : 'no',
      ].map(escapeCell).join(' | ')} |`);
    }
    lines.push('');
  }
  lines.push('## Runtime guarantees and limits', '',
    'Multiple accepted elements produce `ambiguous`, not an arbitrary first match. Leases inject nothing until the resolver is unambiguous, re-evaluate child and attribute changes, and release only their owned placement.', '',
    'This catalogue verifies declarations and source consumers, not NetSuite browser UAT. Current default resolvers query their declared document; they do not pierce closed Shadow DOM or claim exhaustive virtualized-list coverage. Additional JET component adapters require real page fixtures and explicit qualification before support is advertised.', '');
  return `${lines.join('\n').trimEnd()}\n`;
}

export function isAnchorCatalogFresh(root = process.cwd()) {
  const output = resolve(root, OUTPUT_PATH);
  if (!existsSync(output) || !statSync(output).isFile()) return false;
  const normalize = (value) => value.replaceAll('\r\n', '\n');
  return normalize(readFileSync(output, 'utf8')) === normalize(buildAnchorCatalogMarkdown(root));
}

function run(root = process.cwd()) {
  const output = resolve(root, OUTPUT_PATH);
  const expected = buildAnchorCatalogMarkdown(root);
  if (process.argv.includes('--check')) {
    if (!isAnchorCatalogFresh(root)) throw new Error(`${OUTPUT_PATH} is stale. Run node tools/generate-anchor-catalog.mjs.`);
    console.log(`Anchor catalog is current (${readAnchorDefinitions(root).length} anchors).`);
    return;
  }
  writeFileSync(output, expected, 'utf8');
  console.log(`Wrote ${OUTPUT_PATH} (${readAnchorDefinitions(root).length} anchors).`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedPath === fileURLToPath(import.meta.url)) run();
