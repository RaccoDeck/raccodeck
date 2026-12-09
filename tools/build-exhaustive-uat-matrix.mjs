import { readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readStaticManifestProjection } from './static-module-metadata.mjs';

const MODES = ['classic', 'redwood', 'next'];
const SUPPORT = new Set(['supported', 'limited', 'not-applicable', 'blocked', 'needs-uat']);
const RISKS = new Set(['read', 'export', 'write', 'destructive', 'debug', 'session']);
function metadata(root, path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const candidates = source.statements.filter(ts.isVariableStatement).flatMap(statement => [...statement.declarationList.declarations])
    .filter(declaration => ts.isIdentifier(declaration.name) && declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer)
      && declaration.initializer.properties.some(property => ts.isPropertyAssignment(property) && property.name.text === 'id'));
  if (candidates.length !== 1) throw new Error('Ambiguous static manifest: ' + path);
  return readStaticManifestProjection(root, relative(root, path), candidates[0].name.text, ['id', 'riskLevel', 'uiSupport', 'surface', 'type', 'groupKey']);
}
function definitionMetadata(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const exported = source.statements.find(ts.isExportAssignment)?.expression;
  const object = exported && ts.isCallExpression(exported) && exported.expression.getText(source) === 'defineModule' ? exported.arguments[0] : undefined;
  if (!object || !ts.isObjectLiteralExpression(object)) throw new Error('Definition must be a static defineModule object: ' + path);
  const properties = new Map(object.properties.filter(ts.isPropertyAssignment).map(property => [property.name.text, property.initializer]));
  const status = properties.get('status'), owner = properties.get('absorbedBy');
  if (!status || !ts.isStringLiteral(status) || (owner && !ts.isStringLiteral(owner))) throw new Error('Invalid literal definition metadata: ' + path);
  return { status: status.text, absorbedBy: owner?.text };
}
function cell(value) {
  return String(value ?? 'unknown').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Static inventory only. No source token, declaration or folder count is an
 * execution receipt. Real qualification stays in its dedicated evidence store. */
export function collectUatInventory(root) {
  const modules = join(root, 'src/modules');
  return readdirSync(modules).filter(folder => existsSync(join(modules, folder, 'module.definition.ts'))).sort().map(folder => {
    const directory = join(modules, folder), manifestPath = join(directory, 'module.manifest.ts');
    if (!existsSync(manifestPath)) throw new Error('Missing module manifest: ' + folder);
    const manifest = readFileSync(manifestPath, 'utf8');
    const definitionPath = join(directory, 'module.definition.ts');
    const definition = definitionMetadata(definitionPath, readFileSync(definitionPath, 'utf8'));
    const projection = metadata(root, manifestPath, manifest);
    const { id, riskLevel } = projection;
    if (!id || !RISKS.has(riskLevel)) throw new Error('Incomplete module identity/risk: ' + folder);
    const declaredUiSupport = Object.fromEntries(MODES.map(mode => {
      const declaration = projection.uiSupport?.[mode];
      if (!SUPPORT.has(declaration)) throw new Error('Missing or invalid ' + mode + ' declaration: ' + id);
      return [mode, declaration];
    }));
    const isAbsorbed = definition.status === 'absorbed';
    const absorbedBy = isAbsorbed ? definition.absorbedBy : undefined;
    if (isAbsorbed && !absorbedBy) throw new Error('Missing canonical owner: ' + id);
    const readme = join(directory, 'README.md');
    const name = existsSync(readme) ? readFileSync(readme, 'utf8').match(/^#\s+(.+)$/m)?.[1] ?? id : id;
    return {
      id, name, folder, isAbsorbed, ...(absorbedBy ? { absorbedBy } : {}),
      surface: projection.surface ?? 'unknown', type: projection.type ?? 'unknown',
      groupKey: projection.groupKey ?? 'unknown', riskLevel, declaredUiSupport,
      // Retain the inventory row/JSON layout; execution outcomes are unknown.
      verdict: Object.fromEntries(MODES.map(mode => [mode, 'not-run'])),
      executionEvidence: [], qualificationScope: 'not-evaluated',
      domFamily: 'Not evaluated', nextBehavior: 'Not executed; inspect the actual Next document during UAT.',
      selectors: [], anchors: [], humanVerify: !['read', 'export'].includes(riskLevel),
      humanVerifyReason: !['read', 'export'].includes(riskLevel) ? 'Sensitive operations require a separate approved synthetic/write test plan.' : '',
    };
  });
}

export function renderUatInventory(rows) {
  const absorbed = rows.filter(row => row.isAbsorbed).length;
  const counts = MODES.map(mode => {
    const values = [...SUPPORT].map(status => status + ': ' + rows.filter(row => row.declaredUiSupport[mode] === status).length);
    return '- ' + mode + ' — declarations: ' + values.join(', ');
  });
  const lines = [
    '# Inventaire de préparation UAT — ' + rows.length + ' modules',
    '',
    'Ce document est un inventaire statique et un plan de recette, pas un rapport de tests exécutés.',
    'Aucun mode n’a été exécuté par ce générateur. Une déclaration supported ne prouve pas la compatibilité du compte.',
    'Les preuves existantes ailleurs ne sont pas importées ici ; leur absence dans cet inventaire ne les invalide pas.',
    '',
    '- Modules inventoriés : ' + rows.length,
    '- Modules non consolidés : ' + (rows.length - absorbed),
    '- Modules consolidés : ' + absorbed,
    '- Résultats d’exécution créés : 0',
    ...counts,
    '',
    'Exécution authentifiée : à tester. Les contrôles, fixtures et inspections statiques doivent rester distincts de cette exécution.',
    'Chaque futur résultat qualifié doit référencer le build/empreinte, le navigateur, le mode, le rôle, le scénario et sa preuve.',
    'Les opérations sensibles restent sur fixtures synthétiques tant qu’aucun protocole d’écriture dédié n’est autorisé.',
    '',
    '| Module | État du catalogue | Propriétaire | Risque déclaré | Classic déclaré | Redwood déclaré | Next déclaré | Exécution Classic / Redwood / Next |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map(row => '| ' + [row.id, row.isAbsorbed ? 'consolidé' : 'inventorié', row.absorbedBy ?? row.id, row.riskLevel,
      row.declaredUiSupport.classic, row.declaredUiSupport.redwood, row.declaredUiSupport.next, 'à tester / à tester / à tester'].map(cell).join(' | ') + ' |'),
    '',
    'Génération : node tools/build-exhaustive-uat-matrix.mjs ; vérification sans écriture : ajouter --check.',
    'Les inventaires et décisions de retrait officiels restent ceux des projections de modules et du registre de parité.',
    '',
  ];
  return lines.join('\n');
}

export function generateUatInventory(root, { check = false } = {}) {
  const rows = collectUatInventory(root);
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate module IDs.');
  const outputs = [
    [join(root, 'docs/UAT_EXHAUSTIVE_3_MODES.md'), renderUatInventory(rows)],
    [join(root, 'docs/uat-exhaustive-3-modes.json'), JSON.stringify(rows, null, 2) + '\n'],
  ];
  // In check mode, never repair or replace an unreviewed output.
  if (check) {
    const stale = outputs.filter(([path, expected]) => !existsSync(path) || readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== expected);
    if (stale.length) throw new Error('UAT inventory drift: ' + stale.map(([path]) => path).join(', '));
  } else for (const [path, contents] of outputs) writeFileSync(path, contents, 'utf8');
  return rows;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || args.some(arg => arg !== '--check')) throw new Error('Use only --check, or no arguments to generate the inventory.');
    const rows = generateUatInventory(process.cwd(), { check: args.includes('--check') });
    console.log('Static UAT inventory: ' + rows.length + ' modules; no execution receipts produced.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
