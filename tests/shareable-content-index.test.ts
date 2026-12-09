// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { checkShareableIndex } from '../tools/check-shareable-content.mjs';

const workspaces: string[] = [];
const policy = {
  schemaVersion: 1,
  rootFiles: ['README.md', '.gitignore'],
  sourceDirectories: ['config/', 'src/'],
  documentationFiles: ['docs/PARTICIPATE.md'],
  documentationDirectories: ['docs/templates/module/'],
  localOnlyPaths: ['docs/agent-memory/'],
};

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'raccodeck-shareable-git-'));
  workspaces.push(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  git('init', '--quiet');
  write('config/shareable-content.json', JSON.stringify(policy));
  write('README.md', '# Product\n');
  write('.gitignore', '/docs/agent-memory/\n/AGENTS.md\n');
  git('add', '--', 'config/shareable-content.json', 'README.md', '.gitignore');
  return { root, git, write };
}

afterEach(() => {
  for (const root of workspaces.splice(0)) {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('raccodeck-shareable-git-')) {
      throw new Error('Unsafe temporary test path.');
    }
    rmSync(root, { recursive: true, force: true });
  }
});

describe('shareable Git index boundary', () => {
  it('allows local internal notes without publishing them', () => {
    const { root, write } = fixture();
    write('docs/agent-memory/current-work.md', 'Internal fixture only.');
    expect(checkShareableIndex(root)).toEqual({ files: 3 });
  });

  it('rejects force-added internal documentation despite ignore rules', () => {
    const { root, git, write } = fixture();
    write('docs/agent-memory/current-work.md', 'Internal fixture only.');
    git('add', '--force', '--', 'docs/agent-memory/current-work.md');
    expect(() => checkShareableIndex(root)).toThrow('local-only or unreviewed paths');
  });

  it('uses the staged allowlist rather than an unstaged expansion', () => {
    const { root, git, write } = fixture();
    write('docs/internal-review.md', 'Internal fixture only.');
    git('add', '--', 'docs/internal-review.md');
    write('config/shareable-content.json', JSON.stringify({
      ...policy, documentationFiles: [...policy.documentationFiles, 'docs/internal-review.md'],
    }));
    expect(() => checkShareableIndex(root)).toThrow('docs/internal-review.md');
  });

  it('rejects agent instructions even if a policy accidentally names them', () => {
    const { root, git, write } = fixture();
    write('AGENTS.md', 'Local workflow fixture only.');
    write('config/shareable-content.json', JSON.stringify({ ...policy, rootFiles: [...policy.rootFiles, 'AGENTS.md'] }));
    git('add', '--force', '--', 'AGENTS.md', 'config/shareable-content.json');
    expect(() => checkShareableIndex(root)).toThrow('AGENTS.md');
  });

  it('rejects an indexed symlink to local material without needing a filesystem symlink', () => {
    const { root, git, write } = fixture();
    write('link-target.txt', '../docs/agent-memory/current-work.md');
    const object = git('hash-object', '-w', 'link-target.txt').toString('utf8').trim();
    git('update-index', '--add', '--cacheinfo', `120000,${object},src/README.md`);
    expect(() => checkShareableIndex(root)).toThrow('Non-regular or unmerged Git entries');
  });
});
