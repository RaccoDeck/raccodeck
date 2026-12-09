import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkShareableIndex } from './check-shareable-content.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shareable = checkShareableIndex(root);
console.log(`Shareable Git content: ${shareable.files} indexed paths verified.`);
const memory = ['README', 'project-brief', 'current-work', 'decisions', 'known-issues', 'prompts']
  .map((name) => `docs/agent-memory/${name}.md`);
const required = ['AGENTS.md', '.agents/skills/raccodeck-audit-guardrails/SKILL.md', ...memory,
  'scripts/ai-status.ps1', 'scripts/ai-status.cmd'];
if (!required.some(path => existsSync(resolve(root, path)))) {
  console.log('Shareable checkout: internal agent memory is absent; local-memory validation skipped.');
  process.exit(0);
}
for (const path of required) {
  if (!existsSync(resolve(root, path))) throw new Error(`Missing agent memory file: ${path}`);
}
const agents = readFileSync(resolve(root, 'AGENTS.md'), 'utf8');
if (agents.trimEnd().split(/\r?\n/).length >= 100) throw new Error('AGENTS.md must stay below 100 lines.');
if (!agents.includes('docs/agent-memory/README.md')) throw new Error('AGENTS.md must route to local internal memory.');
if (!agents.includes('Local-only consolidation')) throw new Error('Missing local-only owner decision.');
for (const path of memory) {
  const content = readFileSync(resolve(root, path), 'utf8');
  if (/\bTODO\b|No active work has been recorded|None documented yet/.test(content)) {
    throw new Error(`Unreviewed scaffold text in ${path}`);
  }
  for (const match of content.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^[a-z]+:/i.test(target)) continue;
    const absolute = resolve(root, dirname(path), target);
    const local = relative(root, absolute);
    if (local.startsWith('..') || isAbsolute(local) || !existsSync(absolute)) {
      throw new Error(`Invalid local memory link in ${path}: ${target}`);
    }
  }
}
console.log(`Local agent memory: ${memory.length} internal documents, router and local status scripts verified.`);
