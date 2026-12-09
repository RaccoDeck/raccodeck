import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const POLICY_PATH = 'config/shareable-content.json';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE_COMPONENT = /^(?:\.local|\.codex-local|\.codex|\.agents|\.git|node_modules|\.output|\.wxt|coverage|scratch)$/i;
const PRIVATE_FILE = /^(?:AGENTS\.md|SUIVI\.md|goals(?:[.-].*)?\.md|\.env(?:\..*)?)$/i;

export function validateShareablePolicy(value) {
  if (value?.schemaVersion !== 1) throw new Error('Invalid shareable-content policy version.');
  for (const name of ['rootFiles', 'sourceDirectories', 'documentationFiles', 'documentationDirectories', 'localOnlyPaths']) {
    if (!Array.isArray(value[name]) || value[name].some(item => typeof item !== 'string'
      || !item || item.startsWith('/') || item.includes('\\') || item.split('/').includes('..'))
      || new Set(value[name]).size !== value[name].length) {
      throw new Error(`Invalid shareable-content policy list: ${name}`);
    }
  }
  if (value.rootFiles.some(file => file.includes('/'))
    || value.sourceDirectories.some(prefix => !prefix.endsWith('/') || prefix.toLowerCase().startsWith('docs/'))
    || value.documentationFiles.some(file => !file.startsWith('docs/') || file.endsWith('/'))
    || value.documentationDirectories.some(prefix => !prefix.startsWith('docs/') || prefix === 'docs/' || !prefix.endsWith('/'))) {
    throw new Error('Shareable-content policy must use explicit documentation exceptions.');
  }
  return value;
}

export function unshareablePaths(paths, inputPolicy) {
  const policy = validateShareablePolicy(inputPolicy);
  const rootFiles = new Set(policy.rootFiles);
  const documentation = new Set(policy.documentationFiles);
  return paths.filter(file => {
    if (!file || /[\u0000-\u001f\u007f]/.test(file) || file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')) return true;
    const parts = file.split('/');
    if (parts.some(part => PRIVATE_COMPONENT.test(part) || PRIVATE_FILE.test(part))) return true;
    const lower = file.toLowerCase();
    if (policy.localOnlyPaths.some(entry => entry.endsWith('/')
      ? lower.startsWith(entry.toLowerCase()) : lower === entry.toLowerCase())) return true;
    if (parts.length === 1) return !rootFiles.has(file);
    if (parts[0].toLowerCase() === 'docs') {
      return !documentation.has(file) && !policy.documentationDirectories.some(prefix => file.startsWith(prefix));
    }
    if (!policy.sourceDirectories.some(prefix => file.startsWith(prefix))) return true;
    if (/\.(?:pem|p12|pfx|key|zip|log)$/i.test(file)) return true;
    if (/\.md$/i.test(file)) {
      return !file.endsWith('/README.md') && !file.startsWith('LICENSES/') && !file.startsWith('tests/fixtures/');
    }
    return false;
  });
}

export function checkShareableIndex(root = ROOT, { policySource = 'index' } = {}) {
  const git = args => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  // Hooks validate the staged policy, so an unstaged allowlist cannot silently
  // change what the pending commit is allowed to publish.
  const raw = policySource === 'working-tree'
    ? readFileSync(resolve(root, POLICY_PATH), 'utf8')
    : git(['show', `:${POLICY_PATH}`]);
  const entries = git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean);
  const files = entries.map(entry => {
    const separator = entry.indexOf('\t');
    const metadata = entry.slice(0, separator).split(' ');
    if (separator < 0 || !['100644', '100755'].includes(metadata[0]) || metadata[2] !== '0') {
      throw new Error('Non-regular or unmerged Git entries are not shareable publication inputs.');
    }
    return entry.slice(separator + 1);
  });
  const blocked = unshareablePaths(files, JSON.parse(raw));
  if (blocked.length) throw new Error(`Git contains ${blocked.length} local-only or unreviewed paths:\n${blocked.slice(0, 30).join('\n')}`);
  return { files: files.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.slice(2).some(arg => arg !== '--working-policy')) throw new Error('Unknown argument.');
    const result = checkShareableIndex(ROOT, { policySource: process.argv.includes('--working-policy') ? 'working-tree' : 'index' });
    console.log(`Shareable Git content: ${result.files} indexed paths verified.`);
  } catch (error) {
    console.error(error.message?.startsWith('Command failed')
      ? 'Shareable-content verification failed. Check the staged policy and Git index.' : error.message);
    process.exitCode = 1;
  }
}
