// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  registerFileCabinetUploadProvider,
  requestFileCabinetUpload,
  subscribeFileCabinetUpload,
} from '../src/core/write/filing-cabinet-upload-session';

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';

function request(files: readonly File[] = [new File(['a'], 'a.txt')]) {
  return requestFileCabinetUpload({
    document,
    pageUrl: PAGE_URL,
    folderId: '42',
    files,
    signal: new AbortController().signal,
    isCurrent: () => true,
  });
}

describe('File Cabinet upload session', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('blocks without an activated provider and creates no native frame', async () => {
    await expect(request()).resolves.toMatchObject({
      state: 'blocked',
      delegatedCount: 0,
      totalCount: 1,
    });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('publishes provider availability and removes it with its exact lifecycle', async () => {
    const availability = vi.fn();
    const unsubscribe = subscribeFileCabinetUpload(document, availability);
    const handler = vi.fn(async ({ files }: { files: readonly File[] }) => ({
      state: 'delegated-unverified' as const,
      delegatedCount: files.length,
      totalCount: files.length,
      message: 'Delegated; verify in NetSuite.',
    }));

    const dispose = registerFileCabinetUploadProvider(document, handler);
    await expect(request()).resolves.toMatchObject({ state: 'delegated-unverified' });
    dispose();
    await expect(request()).resolves.toMatchObject({ state: 'blocked' });
    unsubscribe();

    expect(availability.mock.calls.map(([available]) => available)).toEqual([false, true, false]);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('rejects concurrent requests and revalidates the consumer before dispatch', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const handler = vi.fn(async (input: { files: readonly File[] }) => {
      await pending;
      return {
        state: 'delegated-unverified' as const,
        delegatedCount: input.files.length,
        totalCount: input.files.length,
        message: 'Delegated.',
      };
    });
    const dispose = registerFileCabinetUploadProvider(document, handler);
    const first = request();
    await expect(request([new File(['b'], 'b.txt')])).resolves.toMatchObject({ state: 'blocked' });
    release();
    await expect(first).resolves.toMatchObject({ state: 'delegated-unverified' });

    let current = false;
    await expect(requestFileCabinetUpload({
      document,
      pageUrl: PAGE_URL,
      folderId: '42',
      files: [new File(['c'], 'c.txt')],
      signal: new AbortController().signal,
      isCurrent: () => current,
    })).resolves.toMatchObject({ state: 'blocked' });
    expect(handler).toHaveBeenCalledTimes(1);
    current = true;
    dispose();
  });
});
