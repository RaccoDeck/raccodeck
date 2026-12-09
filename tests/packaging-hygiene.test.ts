import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('source packaging hygiene', () => {
  it('does not track local env or private documentation files for distributable source packaging', () => {
    const tracked = execFileSync('git', ['ls-files', '.env*', 'docs/private/**'], { encoding: 'utf8' })
      .split(/\r?\n/g)
      .filter(Boolean);

    expect(tracked).toEqual([]);
  });
});
