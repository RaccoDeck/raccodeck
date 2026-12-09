#!/usr/bin/env node
/**
 * scan-conflicts.mjs — static cross-module conflict & refactor scanner.
 *
 * Purpose: RaccoDeck hosts many small tools that can all be enabled at
 * once. This script statically scans every module to surface (a) potential
 * runtime CONFLICTS when features co-exist and (b) REFACTOR opportunities where
 * modules duplicate logic or share the same DOM entry points.
 *
 * Usage:  node tools/scan-conflicts.mjs [--json]
 * Output: human-readable summary on stdout; add --json to also write
 *         docs/local/conflict-scan.json (gitignored).
 *
 * Heuristic and read-only. It parses source text (no type info), so treat
 * results as leads to verify, not proofs. Tune thresholds below as the catalog
 * grows. Intended to be cheap enough to run in CI as a regression guard.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SRCROOT = path.join(ROOT, 'src');
const MODROOT = path.join(SRCROOT, 'modules');
const WRITE_JSON = process.argv.includes('--json');
const Z_INDEX_CONTRACT_FILE = path.join(
  SRCROOT,
  'core',
  'ui-kit',
  'z-index.ts',
);

const listSources = (dir) => {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listSources(p));
    else if (/\.(?:css|ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
};
const projectPath = (file) =>
  path.relative(ROOT, file).split(path.sep).join('/');

const zIndexContractSource = fs.readFileSync(Z_INDEX_CONTRACT_FILE, 'utf8');
const menuSafeZIndexMatch = zIndexContractSource.match(
  /\bNETSUITE_MENU_SAFE_Z_INDEX_MAX\s*=\s*(\d+)\b/,
);
if (!menuSafeZIndexMatch) {
  throw new Error(
    'Could not read NETSUITE_MENU_SAFE_Z_INDEX_MAX from src/core/ui-kit/z-index.ts.',
  );
}
const NETSUITE_MENU_SAFE_Z_INDEX_MAX = Number(menuSafeZIndexMatch[1]);

const fixtureFlagIndex = process.argv.indexOf('--z-index-policy-fixture');
const Z_INDEX_POLICY_FIXTURE = fixtureFlagIndex >= 0
  ? process.argv[fixtureFlagIndex + 1]
  : '';
if (fixtureFlagIndex >= 0 && !Z_INDEX_POLICY_FIXTURE) {
  throw new Error('--z-index-policy-fixture requires a source file path.');
}

const zIndexScaleMatch = zIndexContractSource.match(
  /export const Z_INDEX\s*=\s*\{([\s\S]*?)\}\s*as const/,
);
if (!zIndexScaleMatch) {
  throw new Error('Could not read Z_INDEX tokens from src/core/ui-kit/z-index.ts.');
}
const Z_INDEX_TOKEN_VALUES = Object.freeze(Object.fromEntries(
  [...zIndexScaleMatch[1].matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\s*:\s*(-?\d+)\b/g)]
    .map((match) => [match[1], Number(match[2])]),
));

const maskComments = (source) => {
  const masked = source.split('');
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (current === '\n') {
        lineComment = false;
      } else {
        masked[index] = ' ';
      }
      continue;
    }
    if (blockComment) {
      if (current === '*' && next === '/') {
        masked[index] = ' ';
        masked[index + 1] = ' ';
        blockComment = false;
        index += 1;
      } else if (current !== '\n' && current !== '\r') {
        masked[index] = ' ';
      }
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === quote) {
        quote = '';
      }
      continue;
    }
    if (current === "'" || current === '"' || current === '`') {
      quote = current;
      continue;
    }
    if (current === '/' && next === '/') {
      masked[index] = ' ';
      masked[index + 1] = ' ';
      lineComment = true;
      index += 1;
      continue;
    }
    if (current === '/' && next === '*') {
      masked[index] = ' ';
      masked[index + 1] = ' ';
      blockComment = true;
      index += 1;
    }
  }
  return masked.join('');
};

const Z_INDEX_DECLARATION_PATTERNS = Object.freeze([
  Object.freeze({
    kind: 'numeric-literal',
    pattern: /(?:z-index|zIndex)(?:['"`])?\s*(?::|=)\s*(?:['"`]\s*)?(-?\d+)/g,
    valueGroup: 1,
  }),
  Object.freeze({
    kind: 'String-literal',
    pattern: /(?:z-index|zIndex)(?:['"`])?\s*(?::|=)\s*String\(\s*(-?\d+)\s*\)/g,
    valueGroup: 1,
  }),
  Object.freeze({
    kind: 'setProperty-literal',
    pattern: /\bsetProperty\s*\(\s*(['"])z-index\1\s*,\s*(['"`])\s*(-?\d+)\s*\2\s*\)/g,
    valueGroup: 3,
  }),
  Object.freeze({
    kind: 'setProperty-String',
    pattern: /\bsetProperty\s*\(\s*(['"])z-index\1\s*,\s*String\(\s*(-?\d+)\s*\)\s*\)/g,
    valueGroup: 2,
  }),
  Object.freeze({
    kind: 'setProperty-numeric',
    pattern: /\bsetProperty\s*\(\s*(['"])z-index\1\s*,\s*(-?\d+)\s*\)/g,
    valueGroup: 2,
  }),
]);

const findZIndexDeclarations = (source, searchableSource = maskComments(source)) => {
  const findings = [];

  for (const descriptor of Z_INDEX_DECLARATION_PATTERNS) {
    for (const match of searchableSource.matchAll(descriptor.pattern)) {
      findings.push({
        index: match.index,
        value: Number(match[descriptor.valueGroup]),
        kind: descriptor.kind,
        declaration: source.slice(match.index, match.index + match[0].length),
      });
    }
  }

  for (const match of searchableSource.matchAll(
    /\bZ_INDEX\.([A-Za-z][A-Za-z0-9_]*)\s*\+\s*(\d+)\b/g,
  )) {
    const baseValue = Z_INDEX_TOKEN_VALUES[match[1]];
    if (!Number.isInteger(baseValue)) continue;
    findings.push({
      index: match.index,
      value: baseValue + Number(match[2]),
      kind: 'Z_INDEX-offset',
      declaration: source.slice(match.index, match.index + match[0].length),
    });
  }

  return findings.sort((left, right) => left.index - right.index);
};

const appendZIndexPolicyViolations = (violations, file, source, searchableSource) => {
  for (const declaration of findZIndexDeclarations(source, searchableSource)) {
    const { index, value } = declaration;
    if (value <= NETSUITE_MENU_SAFE_Z_INDEX_MAX) continue;

    violations.push({
      file: projectPath(file),
      line: source.slice(0, index).split('\n').length,
      value,
      kind: declaration.kind,
      declaration: declaration.declaration,
    });
  }
};

const add = (map, key, id) => { (map[key] = map[key] || new Set()).add(id); };

const mod = {};
const shortcutMap = {}, domTokenMap = {}, dataAttrMap = {}, storageMap = {},
      ctxMenuMap = {}, windowMap = {}, styleIdMap = {}, selectorMap = {},
      helperMap = {}, helperNameMap = {}, nativeHooks = {};
// CSS-conflict maps
const zIndexByMod = {};        // id -> [numbers]
const importantByMod = {};     // id -> count
const globalStyleInjectors = new Set(); // ids that append a <style> to the page
const shadowUsers = new Set(); // ids that use Shadow DOM isolation
const bleedSelectorMap = {};   // non-namespaced selector -> Set(ids) (CSS that leaks)

const isBleedingSelector = (sel) => {
  const s = sel.trim();
  if (!s || /nsp/i.test(s)) return false;                 // namespaced = scoped, safe
  if (/:$/.test(s)) return false;                          // TypeScript object key, not CSS
  if (/[(=>;]|function|return|const |=>/.test(s)) return false; // looks like JS, skip
  // global/NetSuite-targeting selectors that leak onto the page and other injections
  return /^(\*|:root|html|body)\b/.test(s)
      || /^\.uir-|\buir-/.test(s)
      || /^(a|div|table|td|tr|th|span|button|input|select|textarea|ul|ol|li|label|form|p|h[1-6]|img|iframe)\b/.test(s);
};

// Selectors too generic to be a meaningful shared anchor.
const GENERIC_SELECTORS = new Set(['a', 'a[href]', 'tr', 'td', 'th', 'td, th', 'span', 'input', 'div', 'table', 'form', 'button']);
// Helper names that are lifecycle/naming conventions rather than duplicated logic.
const CONVENTION_HELPERS = new Set(['cleanup', 'refresh', 'render', 'init', 'run', 'apply', 'update', 'onAction']);

const findLocalFunctions = (source) => {
  const functions = [];
  const parsed = ts.createSourceFile('module.ts', source, ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      functions.push({
        name: node.name.text,
        body: node.body.getText(parsed).replace(/\s+/g, ' '),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return functions;
};

// This one UI-kit class intentionally belongs to multiple independent hosts.
// Exempt the literal occurrence only when syntax proves it sets a class;
// IDs, lookups, variables and unparsed/ambiguous uses retain collision checks.
const sharedScopeClassPositions = (file, source) => {
  const positions = new Set();
  if (!/\.tsx?$/.test(file)) return positions;
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (parsed.parseDiagnostics.length) return positions;
  const property = (node, name) => ts.isPropertyAccessExpression(node) && node.name.text === name;
  const visit = (node) => {
    if (ts.isStringLiteral(node) && node.text === 'nsp-rds-scope') {
      const parent = node.parent;
      const assignment = ts.isBinaryExpression(parent) && parent.right === node
        && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && property(parent.left, 'className');
      const call = ts.isCallExpression(parent) && (
        (property(parent.expression, 'add') && property(parent.expression.expression, 'classList') && parent.arguments.includes(node))
        || (property(parent.expression, 'setAttribute') && parent.arguments.length === 2
          && ts.isStringLiteral(parent.arguments[0]) && parent.arguments[0].text === 'class' && parent.arguments[1] === node)
      );
      const attribute = ts.isJsxAttribute(parent) ? parent
        : ts.isJsxExpression(parent) && parent.expression === node && ts.isJsxAttribute(parent.parent) ? parent.parent : undefined;
      const jsx = attribute && ts.isIdentifier(attribute.name) && attribute.name.text === 'className';
      if (assignment || call || jsx) positions.add(node.getStart(parsed));
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return positions;
};

// A membership test observes a class owned elsewhere. Exclude only that exact
// literal occurrence; writes, IDs, aliases, opaque calls and malformed source
// remain conservative collision candidates. This is syntax, not type proof.
const classMembershipReadPositions = (file, source) => {
  const positions = new Set();
  if (!/\.tsx?$/.test(file)) return positions;
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (parsed.parseDiagnostics.length) return positions;
  const visit = node => {
    if (ts.isCallExpression(node) && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
      && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'contains'
      && ts.isPropertyAccessExpression(node.expression.expression)
      && node.expression.expression.name.text === 'classList') {
      positions.add(node.arguments[0].getStart(parsed));
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return positions;
};

for (const d of fs.readdirSync(MODROOT, { withFileTypes: true }).filter((e) => e.isDirectory())) {
  const dir = path.join(MODROOT, d.name);
  const files = listSources(dir);
  const mf = files.find((f) => f.endsWith('module.manifest.ts'));
  const manifest = mf ? fs.readFileSync(mf, 'utf8') : '';
  const id = (manifest.match(/id:\s*'([^']+)'/) || [])[1] || d.name;
  mod[id] = {
    name: d.name,
    type: (manifest.match(/type:\s*'(auto|manual)'/) || [])[1] || '?',
    runtime: (manifest.match(/runtime:\s*'(content|background|both)'/) || [])[1] || '?',
    def: (manifest.match(/defaultEnabled:\s*(true|false)/) || [])[1] || '?',
    risk: (manifest.match(/riskLevel:\s*'([a-z]+)'/) || [])[1] || '?',
    match: /NETSUITE_MATCH_PATTERNS/.test(manifest) ? 'all-netsuite' : (/matchPatterns:/.test(manifest) ? 'custom' : 'none'),
    uiIsolation: (manifest.match(/uiIsolation:\s*'([a-z-]+)'/) || [])[1] || '',
    nativeImportantBudget: Number((manifest.match(/nativeImportantBudget:\s*(\d+)/) || [])[1]),
    nativeImportantJustification: (manifest.match(/nativeImportantJustification:\s*'([^']+)'/) || [])[1] || '',
  };

  const sourceFiles = files
    .filter((f) => !/\.(manifest|contributors|inspirations)\.ts$/.test(f) && !f.endsWith('.test.ts'))
    .map((file) => ({ file, source: fs.readFileSync(file, 'utf8') }));
  const src = sourceFiles.map(({ source }) => source).join('\n');

  for (const { file, source } of sourceFiles) {
    const sharedClasses = sharedScopeClassPositions(file, source);
    const classReads = classMembershipReadPositions(file, source);
    for (const m of source.matchAll(/['"](nsp[a-z0-9]*-[a-z0-9-]+)['"]/g)) {
      if (classReads.has(m.index)) continue;
      if (!sharedClasses.has(m.index)) add(domTokenMap, m[1], id);
      if (/-styles?$/.test(m[1])) add(styleIdMap, m[1], id);
    }
  }
  for (const m of src.matchAll(/(data-nsp[a-z-]*)/g)) add(dataAttrMap, m[1], id);
  for (const m of src.matchAll(/matchesPlainShortcut\([^,]+,\s*'([^']+)'/g)) add(shortcutMap, 'plain:' + m[1].toLowerCase(), id);
  for (const m of src.matchAll(/\b((?:Ctrl|Cmd|Meta|Alt|Shift)\+(?:Shift\+|Alt\+|Ctrl\+)?[A-Za-z0-9]+)\b/g)) add(shortcutMap, 'combo:' + m[1], id);
  for (const m of src.matchAll(/(?:e|ev|event|evt)\.key\s*===?\s*'([^']+)'/g)) {
    const k = m[1].toLowerCase();
    // Local widget-navigation keys are safe to reuse because only the focused
    // control receives them. Reserve collision reporting for actual shortcut
    // keys rather than accessible slider/separator/listbox navigation.
    if (!['escape', 'enter', 'tab', 'home', 'end', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) add(shortcutMap, 'key:' + k, id);
  }
  for (const m of src.matchAll(/(?:const|let|var)\s+[A-Za-z0-9_]*(?:KEY|Key)\s*=\s*'([^']+)'/g)) add(storageMap, m[1], id);
  for (const m of src.matchAll(/storage\.local\.(?:get|set|remove)\(\s*[[{]?\s*'([^']+)'/g)) add(storageMap, m[1], id);
  for (const m of src.matchAll(/contextMenus\.create\(\s*\{[\s\S]{0,220}?id:\s*'([^']+)'/g)) add(ctxMenuMap, m[1], id);
  for (const m of src.matchAll(/\(window as any\)\.([A-Za-z_$][\w$]*)\s*=/g)) add(windowMap, m[1], id);
  for (const m of src.matchAll(/window\.(__[\w$]+)\s*=/g)) add(windowMap, m[1], id);

  const hooks = [];
  if (/beforeunload/.test(src)) hooks.push('beforeunload');
  if (/addEventListener\(\s*'keydown'[\s\S]{0,140}?(?:true|capture\s*:\s*true)/.test(src)) hooks.push('keydown-capture');
  if (/stopImmediatePropagation/.test(src)) hooks.push('stopImmediatePropagation');
  if (/addEventListener\(\s*'submit'/.test(src)) hooks.push('submit');
  if (/(?:history\.(?:pushState|replaceState)\s*=|onpopstate)/.test(src)) hooks.push('history-override');
  if (hooks.length) nativeHooks[id] = [...new Set(hooks)];

  for (const helper of findLocalFunctions(src)) {
    if (CONVENTION_HELPERS.has(helper.name)) continue;
    add(helperNameMap, helper.name, id);
    add(helperMap, `${helper.name}\u0000${helper.body}`, id);
  }
  for (const m of src.matchAll(/querySelector(?:All)?\(\s*['"]([^'"]+)['"]/g)) if (!GENERIC_SELECTORS.has(m[1])) add(selectorMap, m[1], id);

  // --- CSS conflict pass ---
  for (const finding of findZIndexDeclarations(src)) (zIndexByMod[id] = zIndexByMod[id] || []).push(finding.value);
  const imp = (src.match(/!important/g) || []).length;
  if (imp) importantByMod[id] = imp;
  const usesShadowDom = /attachShadow|createShadowPanel/.test(src);
  if (usesShadowDom) shadowUsers.add(id);
  // A stylesheet appended inside a ShadowRoot is isolated; it must not be
  // reported as document CSS merely because the module creates a <style> node.
  if (
    !usesShadowDom &&
    mod[id].uiIsolation !== 'shadow' &&
    /createElement\(\s*['"]style['"]\s*\)|document\.head\b/.test(src)
  ) {
    globalStyleInjectors.add(id);
  }
  // Extract flat CSS rules ("selector { ... prop: value ... }") and flag
  // leaking selectors. Dynamic IDs such as `#${MODAL_ID}` are stable module
  // scopes, not a bare `table` selector. Treat them as a synthetic namespace
  // before parsing so a line break after the dynamic ID cannot create a false
  // positive. CSS stored in a module-local Shadow DOM is isolated by design.
  for (const { file, source } of sourceFiles) {
    if (/attachShadow|createShadowPanel/.test(source)) continue;
    const styleSources = file.endsWith('.css')
      ? [source]
      : [...source.matchAll(/`([\s\S]*?)`/g)].map((match) => match[1]);
    for (const styleSource of styleSources) {
      const cssSource = styleSource
        .replace(/#\$\{[^}]+\}/g, '.nsp-dynamic-css-scope')
        .replace(/\[\$\{[^}]+\}[^\]]*\]/g, '[data-nsp-dynamic-css-scope]');
      for (const m of cssSource.matchAll(/([.#*:\[a-zA-Z][^{}\n]{0,90}?)\{[^{}]*?[a-z-]+\s*:[^{}]*?\}/g)) {
        for (const sel of m[1].split(',')) if (isBleedingSelector(sel)) add(bleedSelectorMap, sel.trim(), id);
      }
    }
  }
}

const allSourceFiles = listSources(SRCROOT);
const shadowIsolationOwners = [];
const zIndexPolicyViolations = [];
for (const file of allSourceFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const searchableSource = maskComments(source);
  if (/\battachShadow\s*\(/.test(searchableSource)) {
    shadowIsolationOwners.push(projectPath(file));
  }
  appendZIndexPolicyViolations(zIndexPolicyViolations, file, source, searchableSource);
}
if (Z_INDEX_POLICY_FIXTURE) {
  const fixturePath = path.resolve(Z_INDEX_POLICY_FIXTURE);
  if (!fs.statSync(fixturePath).isFile()) {
    throw new Error(`Z-index policy fixture is not a file: ${fixturePath}`);
  }
  const fixtureSource = fs.readFileSync(fixturePath, 'utf8');
  appendZIndexPolicyViolations(
    zIndexPolicyViolations,
    fixturePath,
    fixtureSource,
    maskComments(fixtureSource),
  );
}
const zIndexPolicy = { violations: zIndexPolicyViolations };
const autoContent = new Set(Object.entries(mod).filter(([, m]) => m.type === 'auto' && (m.runtime === 'content' || m.runtime === 'both')).map(([id]) => id));

const isolationPolicyViolations = [];
for (const id of globalStyleInjectors) {
  const module = mod[id];
  if (!module?.uiIsolation) {
    isolationPolicyViolations.push(`${id} injects document CSS without uiIsolation.`);
  }
}
for (const [id, module] of Object.entries(mod)) {
  if (module.uiIsolation === 'document-theme' && id !== 'color-theme') {
    isolationPolicyViolations.push(`${id} declares document-theme; only color-theme may do so.`);
  }
  const importantCount = importantByMod[id] || 0;
  if (module.uiIsolation === 'shadow' && importantCount > 0) {
    isolationPolicyViolations.push(`${id} declares shadow but contains ${importantCount} !important declaration(s).`);
  }
  if (module.uiIsolation === 'native-bridge' && importantCount > 0) {
    if (!module.nativeImportantJustification) {
      isolationPolicyViolations.push(`${id} has native !important declarations without a local justification.`);
    }
    if (!Number.isInteger(module.nativeImportantBudget) || module.nativeImportantBudget < importantCount) {
      isolationPolicyViolations.push(`${id} has ${importantCount} native !important declaration(s), exceeding its declared budget.`);
    }
  }
}

const collide = (map, min = 2) => Object.entries(map)
  .map(([k, set]) => [k, [...set]])
  .filter(([, ids]) => ids.length >= min)
  .sort((a, b) => b[1].length - a[1].length);

const show = (title, rows, cap = 25) => {
  console.log('\n### ' + title + ' — ' + rows.length + ' finding(s)');
  for (const [k, ids] of rows.slice(0, cap)) {
    console.log('  ' + k + '  [' + ids.length + ']  ' + ids.slice(0, 10).join(', ') + (ids.length > 10 ? ' …' : ''));
  }
};

const byType = {};
for (const m of Object.values(mod)) byType[m.type + '/' + m.runtime] = (byType[m.type + '/' + m.runtime] || 0) + 1;

console.log('RaccoDeck — conflict & refactor scan');
console.log('modules: ' + Object.keys(mod).length + ' | auto+content co-run set: ' + autoContent.size + ' | ' + JSON.stringify(byType));

console.log('\n========== CONFLICTS (verify before acting) ==========');
show('Keyboard shortcut / key collisions', collide(shortcutMap));
show('DOM id / host / class token reuse (nsp-*)', collide(domTokenMap));
show('Style element id reuse', collide(styleIdMap));
show('Storage key reuse', collide(storageMap));
show('Context-menu id reuse', collide(ctxMenuMap));
show('window global reuse', collide(windowMap));
show('Shared NetSuite injection anchors (>=3 modules)', collide(selectorMap, 3));
console.log('\n### Native-control hooks (per module)');
for (const [id, h] of Object.entries(nativeHooks).sort()) console.log('  ' + id + ': ' + h.join(', '));

console.log('\n========== CSS CONFLICTS (z-index / bleed / override) ==========');
const EXTREME = 100000;
const zTop = Object.entries(zIndexByMod).map(([id, xs]) => [id, Math.max(...xs)]).sort((a, b) => b[1] - a[1]);
console.log('\n### z-index usage — ' + zTop.length + ' modules use z-index (no shared scale)');
console.log('  modules at extreme z-index (>= ' + EXTREME + '):');
for (const [id, z] of zTop.filter(([, z]) => z >= EXTREME)) console.log('    ' + id + '  max z-index=' + z);
const maxUsers = zTop.filter(([, z]) => z >= 2147483000).map(([id]) => id);
console.log('  near-INT_MAX stackers (fighting for the top): [' + maxUsers.length + '] ' + maxUsers.join(', '));
console.log(
  '\n### NetSuite menu-safe z-index policy — max ' +
    NETSUITE_MENU_SAFE_Z_INDEX_MAX +
    ' | ' +
    zIndexPolicy.violations.length +
    ' violation(s) | strict (no exceptions)',
);
for (const finding of zIndexPolicy.violations) {
  console.log(
    '    ' + finding.file + ':' + finding.line +
      '  z-index=' + finding.value + ' (above strict ceiling)',
  );
}

console.log('\n### Global <style> injectors (not Shadow-DOM isolated): ' + globalStyleInjectors.size + ' modules');
console.log(
  '    Document-style owners: ' +
    [...globalStyleInjectors].sort().join(', '),
);
console.log(
  '    Shadow-DOM isolation owners across src: ' +
    shadowIsolationOwners.length +
    ' file(s)',
);
for (const owner of shadowIsolationOwners) console.log('      ' + owner);
console.log('    Module-local Shadow-DOM users: ' + shadowUsers.size);
console.log('\n### !important pressure (override wars) — top modules');
for (const [id, n] of Object.entries(importantByMod).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log('    ' + id + ': ' + n);
show('Leaking (non-namespaced) CSS selectors shared by >=2 modules', collide(bleedSelectorMap), 25);
console.log('\n### UI isolation contract — ' + isolationPolicyViolations.length + ' violation(s) | strict');
for (const violation of isolationPolicyViolations) console.log('    ' + violation);

console.log('\n========== REFACTOR OPPORTUNITIES ==========');
const duplicatedHelpers = collide(helperMap, 2)
  .map(([key, ids]) => [key.split('\u0000')[0], ids]);
show('Duplicated local helpers (identical implementation)', duplicatedHelpers, 40);
const sameNameHelpersForReview = collide(helperNameMap, 4);
console.log(
  '\n### Same-name local helpers (manual review; implementation differs) — ' +
    sameNameHelpersForReview.length + ' family/families',
);

if (WRITE_JSON) {
  const outDir = path.join(ROOT, 'docs', 'local');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'conflict-scan.json');
  fs.writeFileSync(outFile, JSON.stringify({
    generatedAt: new Date().toISOString(),
    modules: mod,
    autoContentCoRun: [...autoContent],
    conflicts: {
      shortcuts: collide(shortcutMap), domTokens: collide(domTokenMap), styleIds: collide(styleIdMap),
      storage: collide(storageMap), ctxMenus: collide(ctxMenuMap), windowGlobals: collide(windowMap),
      sharedAnchors: collide(selectorMap, 3), nativeHooks,
    },
    css: {
      zIndexByMod, importantByMod,
      globalStyleInjectors: [...globalStyleInjectors], shadowUsers: [...shadowUsers],
      shadowIsolationOwners,
      bleedingSelectors: collide(bleedSelectorMap),
      menuSafeZIndexMax: NETSUITE_MENU_SAFE_Z_INDEX_MAX,
      menuSafePolicy: zIndexPolicy,
      isolationPolicyViolations,
    },
    refactor: { duplicatedHelpers, sameNameHelpersForReview },
  }, (k, v) => (v instanceof Set ? [...v] : v), 2));
  console.log('\n[wrote ' + projectPath(outFile) + ']');
}

// --check: exit non-zero if any HARD cross-module conflict exists (for CI).
// "Hard" = collisions that are almost always bugs when features co-exist,
// plus any numeric z-index above the strict central NetSuite-menu-safe maximum.
// Other CSS/refactor leads stay advisory.
if (process.argv.includes('--check')) {
  const hard = {
    'keyboard shortcut': collide(shortcutMap),
    'DOM id/class token': collide(domTokenMap),
    'style element id': collide(styleIdMap),
    'storage key': collide(storageMap),
    'context-menu id': collide(ctxMenuMap),
    'window global': collide(windowMap),
  };
  const failing = Object.entries(hard).filter(([, rows]) => rows.length);
  if (failing.length || zIndexPolicy.violations.length || isolationPolicyViolations.length) {
    console.error('\n✗ hard cross-module conflicts or z-index policy violations detected:');
    for (const [name, rows] of failing) {
      for (const [token, ids] of rows) console.error(`  ${name}: "${token}" shared by ${ids.join(', ')}`);
    }
    for (const finding of zIndexPolicy.violations) {
      console.error(
        `  z-index policy: ${finding.file}:${finding.line} [${finding.kind}] ${JSON.stringify(finding.declaration)} declares ${finding.value}; max is ${NETSUITE_MENU_SAFE_Z_INDEX_MAX}`,
      );
    }
    for (const violation of isolationPolicyViolations) console.error(`  UI isolation: ${violation}`);
    console.error('\nResolve the collision or policy violation, then re-run. Consult the local conflict-review notes if needed.');
    process.exit(1);
  }
  console.log('\n✓ no hard cross-module conflicts or above-menu z-index declarations');
}
