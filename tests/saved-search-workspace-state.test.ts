import { describe, expect, it } from 'vitest';
import {
  createSavedSearchWorkspaceIdentity,
  getSavedSearchWorkspaceFrameName,
  isSavedSearchWorkspaceCurrent,
  readSavedSearchSplitRatio,
  resolveRuntimeSavedSearchUrl,
  writeSavedSearchSplitRatio,
} from '../src/modules/in-search-preview/workspace-state';

const FIRST = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42&whence=';
const SECOND = 'https://123.app.netsuite.com/app/common/search/search.nl?id=43';

class MemoryStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe('Saved Search live-workspace isolation', () => {
  it('creates stable search-scoped identities and distinct iframe names', () => {
    const first = createSavedSearchWorkspaceIdentity(FIRST)!;
    const firstWithNoise = createSavedSearchWorkspaceIdentity(`${FIRST}&nl=T&sc=-90`)!;
    const second = createSavedSearchWorkspaceIdentity(SECOND)!;

    expect(first.key).toBe(firstWithNoise.key);
    expect(first.key).not.toBe(second.key);
    expect(first.storageKey).not.toBe(second.storageKey);
    expect(getSavedSearchWorkspaceFrameName(first, 'docked', 'tab-a'))
      .not.toBe(getSavedSearchWorkspaceFrameName(second, 'docked', 'tab-a'));
    expect(getSavedSearchWorkspaceFrameName(first, 'docked', 'tab-a'))
      .not.toBe(getSavedSearchWorkspaceFrameName(first, 'split', 'tab-a'));
    expect(getSavedSearchWorkspaceFrameName(first, 'docked', 'tab-a'))
      .not.toBe(getSavedSearchWorkspaceFrameName(first, 'docked', 'tab-b'));
    expect(() => getSavedSearchWorkspaceFrameName(first, 'docked', '<>'))
      .toThrow(/instance token is required/);
  });

  it('rejects another search and non-search pages as the active workspace', () => {
    const first = createSavedSearchWorkspaceIdentity(FIRST)!;

    expect(isSavedSearchWorkspaceCurrent(first, FIRST)).toBe(true);
    expect(isSavedSearchWorkspaceCurrent(first, SECOND)).toBe(false);
    expect(isSavedSearchWorkspaceCurrent(
      first,
      'https://123.app.netsuite.com/app/common/scripting/scriptstatus.nl?id=42',
    )).toBe(false);
    expect(createSavedSearchWorkspaceIdentity('https://evil.example/app/common/search/search.nl?id=42'))
      .toBeUndefined();
  });

  it('stores split ratios per browser tab session and per search identity', () => {
    const storage = new MemoryStorage();
    const first = createSavedSearchWorkspaceIdentity(FIRST)!;
    const second = createSavedSearchWorkspaceIdentity(SECOND)!;

    writeSavedSearchSplitRatio(storage, first, 72);
    expect(readSavedSearchSplitRatio(storage, first)).toBe(72);
    expect(readSavedSearchSplitRatio(storage, second)).toBe(50);

    writeSavedSearchSplitRatio(storage, second, 200);
    expect(readSavedSearchSplitRatio(storage, second)).toBe(90);
  });

  it('uses a real NetSuite runtime URL but keeps detached tests on the mounted URL', () => {
    expect(resolveRuntimeSavedSearchUrl(FIRST, SECOND)).toBe(SECOND);
    expect(resolveRuntimeSavedSearchUrl(FIRST, 'about:blank')).toBe(FIRST);
    expect(resolveRuntimeSavedSearchUrl(
      FIRST,
      'https://123.app.netsuite.com/app/common/scripting/scriptstatus.nl?id=1',
    )).toContain('/scriptstatus.nl');
  });
});
