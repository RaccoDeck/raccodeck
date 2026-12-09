#!/usr/bin/env node

/**
 * Portable, dependency-free source hygiene guard.
 *
 * Usage:
 *   node tools/check-source-hygiene.mjs
 *   node tools/check-source-hygiene.mjs <file-or-directory> [...]
 *
 * The default scan covers shipped/runtime source, build tooling and CI config.
 * Tests are intentionally exercised through dedicated fixtures because some
 * security tests contain forbidden syntax as data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');

const DEFAULT_TARGETS = Object.freeze([
  'src',
  'entrypoints',
  'public',
  'tools',
  '.github',
  'wxt.config.ts',
  'vitest.config.ts',
]);

const SCANNED_EXTENSIONS = new Set([
  '.cjs', '.css', '.html', '.js', '.jsx', '.json', '.md', '.mjs',
  '.mts', '.cts', '.ts', '.tsx', '.xml', '.yaml', '.yml',
]);
const SCRIPT_EXTENSIONS = new Set([
  '.cjs', '.js', '.jsx', '.mjs', '.mts', '.cts', '.ts', '.tsx',
]);
const SKIPPED_DIRECTORIES = new Set([
  '.git', '.output', 'coverage', 'dist', 'node_modules', 'reference-extensions',
]);

const RULE_MESSAGES = Object.freeze({
  bom: 'Byte-order marks are forbidden in source files.',
  'conflict-marker': 'Unresolved merge conflict marker.',
  debugger: 'debugger statements are forbidden.',
  'document-write': 'document.write() is forbidden.',
  eval: 'eval() is forbidden.',
  'new-function': 'new Function() is forbidden.',
  nul: 'NUL bytes are forbidden in source files.',
  'ts-suppression': 'TypeScript suppression directives are forbidden.',
  'runtime-lucide': 'Runtime imports of lucide-react are forbidden; use the central icon registry.',
  'netsuite-sprite-url': 'NetSuite sprite URLs must be discovered from the current DOM, not hard-coded.',
  'dispersed-interface-svg': 'Interface SVG must use the central icon registry unless it is a documented data visualization.',
});

function normalizeProjectPath(filePath, root = PROJECT_ROOT) {
  const relative = path.relative(root, filePath);
  return (relative && !relative.startsWith('..') ? relative : filePath)
    .split(path.sep)
    .join('/');
}

function isScannableFile(filePath) {
  return SCANNED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function listFiles(targetPath) {
  const stat = fs.lstatSync(targetPath);
  if (stat.isSymbolicLink()) return [];
  if (stat.isFile()) return isScannableFile(targetPath) ? [targetPath] : [];
  if (!stat.isDirectory()) return [];

  const files = [];
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.has(entry.name)) continue;
    files.push(...listFiles(path.join(targetPath, entry.name)));
  }
  return files;
}

function locationAt(source, index) {
  const prefix = source.slice(0, Math.max(0, index));
  const lines = prefix.split('\n');
  return {
    column: (lines.at(-1)?.length ?? 0) + 1,
    line: lines.length,
  };
}

function blankRange(mask, source, start, end) {
  for (let index = start; index < end; index += 1) {
    if (source[index] !== '\n' && source[index] !== '\r') mask[index] = ' ';
  }
}

function canStartRegex(source, slashIndex) {
  let index = slashIndex - 1;
  while (index >= 0 && /\s/.test(source[index])) index -= 1;
  if (index < 0) return true;
  if (/[[({,:;=!?&|+*%^~<>-]/.test(source[index])) return true;

  const prefix = source.slice(0, index + 1);
  const keyword = prefix.match(/([A-Za-z_$][\w$]*)\s*$/)?.[1];
  return new Set([
    'await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'of',
    'return', 'throw', 'typeof', 'void', 'yield',
  ]).has(keyword ?? '');
}

/**
 * Masks strings, regex literals and comments while retaining character
 * offsets/newlines. Comment ranges are returned separately for TS directives.
 */
function analyzeScript(source) {
  const code = source.split('');
  const comments = [];
  const templateExpressionDepth = [];
  let index = 0;
  let mode = 'code';
  let modeStart = 0;
  let escaped = false;
  let regexCharacterClass = false;

  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];

    if (mode === 'line-comment') {
      if (current === '\n') {
        comments.push({ end: index, start: modeStart, text: source.slice(modeStart, index) });
        mode = 'code';
      } else {
        code[index] = ' ';
      }
      index += 1;
      continue;
    }

    if (mode === 'block-comment') {
      if (current === '*' && next === '/') {
        code[index] = ' ';
        code[index + 1] = ' ';
        comments.push({
          end: index + 2,
          start: modeStart,
          text: source.slice(modeStart, index + 2),
        });
        index += 2;
        mode = 'code';
      } else {
        if (current !== '\n' && current !== '\r') code[index] = ' ';
        index += 1;
      }
      continue;
    }

    if (mode === 'single-string' || mode === 'double-string') {
      const quote = mode === 'single-string' ? "'" : '"';
      if (current !== '\n' && current !== '\r') code[index] = ' ';
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === quote) {
        mode = 'code';
      }
      index += 1;
      continue;
    }

    if (mode === 'template') {
      if (current !== '\n' && current !== '\r') code[index] = ' ';
      if (escaped) {
        escaped = false;
        index += 1;
        continue;
      }
      if (current === '\\') {
        escaped = true;
        index += 1;
        continue;
      }
      if (current === '`') {
        mode = 'code';
        index += 1;
        continue;
      }
      if (current === '$' && next === '{') {
        code[index + 1] = ' ';
        templateExpressionDepth.push(1);
        mode = 'code';
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (mode === 'regex') {
      if (current !== '\n' && current !== '\r') code[index] = ' ';
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === '[') {
        regexCharacterClass = true;
      } else if (current === ']' && regexCharacterClass) {
        regexCharacterClass = false;
      } else if (current === '/' && !regexCharacterClass) {
        index += 1;
        while (index < source.length && /[A-Za-z]/.test(source[index])) {
          code[index] = ' ';
          index += 1;
        }
        mode = 'code';
        continue;
      }
      index += 1;
      continue;
    }

    if (current === '/' && next === '/') {
      code[index] = ' ';
      code[index + 1] = ' ';
      modeStart = index;
      mode = 'line-comment';
      index += 2;
      continue;
    }
    if (current === '/' && next === '*') {
      code[index] = ' ';
      code[index + 1] = ' ';
      modeStart = index;
      mode = 'block-comment';
      index += 2;
      continue;
    }
    if (current === "'") {
      code[index] = ' ';
      escaped = false;
      mode = 'single-string';
      index += 1;
      continue;
    }
    if (current === '"') {
      code[index] = ' ';
      escaped = false;
      mode = 'double-string';
      index += 1;
      continue;
    }
    if (current === '`') {
      code[index] = ' ';
      escaped = false;
      mode = 'template';
      index += 1;
      continue;
    }
    if (current === '/' && canStartRegex(source, index)) {
      code[index] = ' ';
      escaped = false;
      regexCharacterClass = false;
      mode = 'regex';
      index += 1;
      continue;
    }

    if (templateExpressionDepth.length > 0) {
      const last = templateExpressionDepth.length - 1;
      if (current === '{') templateExpressionDepth[last] += 1;
      if (current === '}') {
        templateExpressionDepth[last] -= 1;
        if (templateExpressionDepth[last] === 0) {
          code[index] = ' ';
          templateExpressionDepth.pop();
          mode = 'template';
        }
      }
    }
    index += 1;
  }

  if (mode === 'line-comment' || mode === 'block-comment') {
    comments.push({ end: source.length, start: modeStart, text: source.slice(modeStart) });
  }

  // Unterminated literal contents have already been masked by the loop.
  return { code: code.join(''), comments };
}

function addFinding(findings, file, source, index, rule, detail = '') {
  const location = locationAt(source, index);
  findings.push({
    ...location,
    detail,
    file,
    message: RULE_MESSAGES[rule],
    rule,
  });
}

function scanBuffer(buffer, displayPath, extension) {
  const findings = [];
  const hasUtf8Bom = buffer.length >= 3
    && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const hasUtf16Bom = buffer.length >= 2
    && ((buffer[0] === 0xff && buffer[1] === 0xfe)
      || (buffer[0] === 0xfe && buffer[1] === 0xff));
  const source = buffer.toString('utf8');

  if (hasUtf8Bom || hasUtf16Bom) {
    addFinding(findings, displayPath, source, 0, 'bom');
  }
  const nulIndex = buffer.indexOf(0);
  if (nulIndex >= 0) {
    addFinding(findings, displayPath, source, nulIndex, 'nul');
  }

  const isScript = SCRIPT_EXTENSIONS.has(extension);
  const analysis = isScript ? analyzeScript(source) : { code: source, comments: [] };

  for (const match of analysis.code.matchAll(/^(?:<{7}|={7}|>{7})(?=\s|$)/gm)) {
    addFinding(findings, displayPath, source, match.index, 'conflict-marker', match[0]);
  }

  if (!isScript) return findings;

  // Tooling may import Lucide to generate declarative fallbacks. Shipped
  // surfaces may only consume src/core/icons or src/ui/icons.
  if (displayPath.startsWith('src/')) {
    for (const match of source.matchAll(/from\s+['"]lucide-react['"]|import\s*\(\s*['"]lucide-react['"]\s*\)/g)) {
      addFinding(findings, displayPath, source, match.index, 'runtime-lucide', match[0]);
    }
    for (const match of source.matchAll(/https:\/\/[^'"\s]*\/assets\/[^'"\s]*\.svg/gi)) {
      addFinding(findings, displayPath, source, match.index, 'netsuite-sprite-url', match[0]);
    }
    const svgException = displayPath === 'src/core/icons/svg-icon.ts'
      || displayPath === 'src/ui/feature-icons.tsx'
      || displayPath === 'src/modules/color-theme/module.entry.ts'
      || displayPath === 'src/modules/suiteql-query-visualizer/erd-renderer.ts';
    if (!svgException) {
      for (const match of source.matchAll(/createElementNS\([^)]*(?:svg|SVG_NAMESPACE)|<svg\b/g)) {
        addFinding(findings, displayPath, source, match.index, 'dispersed-interface-svg', match[0]);
      }
    }
  }

  for (const comment of analysis.comments) {
    for (const match of comment.text.matchAll(/@ts-(?:ignore|nocheck)\b/gi)) {
      addFinding(
        findings,
        displayPath,
        source,
        comment.start + (match.index ?? 0),
        'ts-suppression',
        match[0],
      );
    }
  }

  const executableRules = [
    ['debugger', /\bdebugger\b(?=\s*(?:;|$|\r?\n|}))/g],
    ['eval', /\beval\s*\(/g],
    ['new-function', /\bnew\s+Function\s*\(/g],
    ['document-write', /\bdocument\s*\.\s*write\s*\(/g],
  ];
  for (const [rule, pattern] of executableRules) {
    for (const match of analysis.code.matchAll(pattern)) {
      addFinding(findings, displayPath, source, match.index, rule, match[0]);
    }
  }
  return findings;
}

export function scanSourceHygiene(targets, options = {}) {
  const root = path.resolve(options.root ?? PROJECT_ROOT);
  const resolvedTargets = targets.length > 0
    ? targets.map((target) => path.resolve(root, target))
    : DEFAULT_TARGETS.map((target) => path.resolve(root, target));
  const files = [];

  for (const target of resolvedTargets) {
    if (!fs.existsSync(target)) {
      if (targets.length > 0) throw new Error(`Source hygiene target does not exist: ${target}`);
      continue;
    }
    files.push(...listFiles(target));
  }

  const uniqueFiles = [...new Set(files.map((file) => path.resolve(file)))].sort();
  const findings = [];
  for (const file of uniqueFiles) {
    const displayPath = normalizeProjectPath(file, root);
    const extension = path.extname(file).toLowerCase();
    findings.push(...scanBuffer(fs.readFileSync(file), displayPath, extension));
  }

  findings.sort((left, right) =>
    left.file.localeCompare(right.file)
      || left.line - right.line
      || left.column - right.column
      || left.rule.localeCompare(right.rule));
  return Object.freeze({
    filesScanned: uniqueFiles.length,
    findings: Object.freeze(findings.map((finding) => Object.freeze(finding))),
  });
}

export function formatSourceHygieneReport(result) {
  if (result.findings.length === 0) {
    return `Source hygiene: OK (${result.filesScanned} file(s) scanned).`;
  }
  const lines = result.findings.map((finding) =>
    `${finding.file}:${finding.line}:${finding.column} [${finding.rule}] ${finding.message}`
      + (finding.detail ? ` Found: ${JSON.stringify(finding.detail)}.` : ''));
  lines.push(
    `Source hygiene: FAILED (${result.findings.length} finding(s) in ${result.filesScanned} file(s)).`,
  );
  return lines.join('\n');
}

function printHelp() {
  process.stdout.write([
    'Usage: node tools/check-source-hygiene.mjs [file-or-directory ...]',
    '',
    'With no target, scans runtime source, tooling and CI configuration.',
    'Exits 0 when clean, 1 for hygiene findings, and 2 for invocation errors.',
    '',
  ].join('\n'));
}

function runCli(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return 0;
  }
  const unknownOption = argv.find((argument) => argument.startsWith('-'));
  if (unknownOption) throw new Error(`Unknown source hygiene option: ${unknownOption}`);

  const result = scanSourceHygiene(argv);
  const report = formatSourceHygieneReport(result);
  const stream = result.findings.length > 0 ? process.stderr : process.stdout;
  stream.write(`${report}\n`);
  return result.findings.length > 0 ? 1 : 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `Source hygiene: ERROR: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}
