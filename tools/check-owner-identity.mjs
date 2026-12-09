import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const MAX_BUFFER = 128 * 1024 * 1024;
function git(args, root, encoding = 'utf8', input) {
  return execFileSync('git', args, { cwd: root, encoding, input, maxBuffer: MAX_BUFFER, windowsHide: true });
}

function readIndexedBlobs(entries, root) {
  const objects = new Map();
  const ids = [...new Set(entries.map(entry => entry.slice(0, entry.indexOf('\t')).split(' ')[1]))];
  // Bounded batches avoid one Git process per file on large Windows checkouts.
  for (let start = 0; start < ids.length; start += 128) {
    const batch = ids.slice(start, start + 128);
    const bytes = git(['cat-file', '--batch'], root, null, batch.join('\n') + '\n');
    let offset = 0;
    for (const expectedId of batch) {
      const newline = bytes.indexOf(10, offset);
      if (newline < offset) throw new Error('Invalid indexed object response.');
      const [id, type, sizeText] = bytes.subarray(offset, newline).toString('ascii').split(' ');
      const size = Number(sizeText);
      const end = newline + 1 + size;
      if (id !== expectedId || type !== 'blob' || !Number.isSafeInteger(size) || size < 0
        || end >= bytes.length || bytes[end] !== 10) throw new Error('Invalid indexed blob response.');
      objects.set(id, bytes.subarray(newline + 1, end));
      offset = end + 1;
    }
    if (offset !== bytes.length) throw new Error('Unexpected indexed object data.');
  }
  return objects;
}

export function validateIdentityRules(value) {
  if (!value || value.schemaVersion !== 1 || !Array.isArray(value.forbiddenLiterals)
    || value.forbiddenLiterals.length === 0
    || value.forbiddenLiterals.some(term => typeof term !== 'string' || term.trim().length < 3)
    || value.authorName !== 'RaccoDeck' || value.authorEmail !== 'git@raccodeck.invalid') {
    throw new Error('Private identity rules are missing or invalid.');
  }
  return value;
}

export function containsPrivateIdentity(bytes, rules) {
  // Binary metadata and common encoded textual forms are included. This does
  // not inspect text rendered inside images or prove absence of unknown aliases.
  const strings = [bytes.toString('utf8'), bytes.toString('utf16le')];
  for (const value of [...strings]) {
    strings.push(value.replace(/(?:%[0-9a-f]{2})+/gi, sequence => {
      try { return decodeURIComponent(sequence); } catch { return sequence; }
    }));
    strings.push(value.replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
  }
  const normalized = strings.map(value => value.normalize('NFKC').toLowerCase());
  return rules.forbiddenLiterals.some(term => normalized.some(value => value.includes(term.normalize('NFKC').toLowerCase())));
}

export function scanOwnerIdentity({ root = process.cwd(), index = false, history = false, messageFile } = {}) {
  const rulesPath = '.local/owner-identity-rules.json';
  // A detector containing the identifiers it detects must never be tracked.
  git(['check-ignore', '--no-index', '--quiet', '--', rulesPath], root);
  if (git(['ls-files', '--', rulesPath], root).trim()) throw new Error('Private identity rules must not be tracked.');
  const rules = validateIdentityRules(JSON.parse(readFileSync(resolve(root, rulesPath), 'utf8').replace(/^\uFEFF/u, '')));
  const entries = git(['ls-files', '--stage', '-z'], root).split('\0').filter(Boolean);
  const indexedBlobs = index ? readIndexedBlobs(entries, root) : undefined;
  let matchedFiles = 0;
  for (const entry of entries) {
    const split = entry.indexOf('\t');
    const [mode, oid, stage] = entry.slice(0, split).split(' ');
    const path = entry.slice(split + 1);
    if (stage !== '0' || mode === '160000') throw new Error('Unmerged entries or unaudited submodules block identity validation.');
    const bytes = index ? indexedBlobs.get(oid) : readFileSync(resolve(root, path));
    if (!bytes) throw new Error('Missing indexed blob.');
    if (containsPrivateIdentity(Buffer.from(path), rules) || containsPrivateIdentity(bytes, rules)) matchedFiles++;
  }
  const expected = `${rules.authorName} <${rules.authorEmail}> `;
  const identityValid = ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].every(variable => git(['var', variable], root).startsWith(expected));
  const signingDisabled = git(['config', '--get', '--bool', 'commit.gpgsign'], root).trim() === 'false';
  const messageClean = !messageFile || !containsPrivateIdentity(readFileSync(resolve(root, messageFile)), rules);
  const refs = git(['for-each-ref', history ? '--format=%(refname)%00%(taggername)%00%(taggeremail)%00%(contents)' : '--format=%(refname)'], root);
  const refsClean = !containsPrivateIdentity(Buffer.from(refs), rules);
  const metadataClean = !history || !containsPrivateIdentity(Buffer.from(git(['log', '--all', '--format=%an%n%ae%n%cn%n%ce%n%B'], root)), rules);
  return { ok: matchedFiles === 0 && identityValid && signingDisabled && messageClean && refsClean && metadataClean, mode:index?'index':'worktree', scannedFiles:entries.length, matchedFiles, identityValid, signingDisabled, messageClean, refsClean, historyMetadataChecked:history, historyMetadataClean:history?metadataClean:null };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const messageIndex = args.indexOf('--message');
    const messageFile = messageIndex < 0 ? undefined : args[messageIndex + 1];
    if (messageIndex >= 0) {
      if (!messageFile || messageFile.startsWith('--')) throw new Error('Missing message file.');
      args.splice(messageIndex, 2);
    }
    if (args.some(arg => !['--index', '--history'].includes(arg))) throw new Error('Unknown identity-check option.');
    const result = scanOwnerIdentity({ index:args.includes('--index'), history:args.includes('--history'), messageFile });
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } catch {
    // Never echo raw paths, rules, Git metadata or exception payloads.
    console.error('Owner identity check blocked: inspect private rules and repository state locally.');
    process.exitCode = 1;
  }
}
