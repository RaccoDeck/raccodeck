import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export function fingerprintPaths(root, paths) {
  const files = [];
  const visit = (path) => {
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) visit(join(path, name));
    } else files.push(path);
  };
  for (const path of paths) visit(join(root, path));
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    hash.update(relative(root, file).replaceAll('\\', '/'));
    hash.update('\0');
    hash.update(readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function sourceFingerprint(root) {
  return fingerprintPaths(root, ['src', 'entrypoints', 'modules', 'public', 'wxt.config.ts', 'package.json', 'package-lock.json',
    'tools/page-write-raw-plugin.mjs', 'tools/fsm-portable-plugin.mjs',
    // These public guides are imported as raw text into the extension runtime.
    'docs/guides/inline-ui-qol.md', 'docs/guides/navigation-platform-role.md',
    'docs/guides/record-fields.md', 'docs/guides/scripts-admin-files.md', 'docs/guides/search-export-suiteql.md']);
}
