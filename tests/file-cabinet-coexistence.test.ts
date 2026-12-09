// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import explorerEntry from '../src/modules/file-cabinet-explorer/module.entry';
import folderDownloadEntry from '../src/modules/file-cabinet-folder-download/module.entry';
import uploadEntry from '../src/modules/filing-cabinet-upload/secured-entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { requestFileCabinetUpload, subscribeFileCabinetUpload } from '../src/core/write/filing-cabinet-upload-session';

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';

function fixture(): void {
  document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
  document.body.innerHTML = `
    <div id="div__body" style="display: block !important">
      <div class="uir-list-name">File Cabinet</div>
    </div>
    <form id="body_actions" class="uir-mediaitems-body">
      <div class="uir-nav-tree-wrapper"><div id="div__nav"></div></div>
    </form>
  `;
}

function expectVisibleThroughAncestors(element: HTMLElement): void {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    expect(getComputedStyle(current).display).not.toBe('none');
  }
}

describe('File Cabinet module coexistence', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE_URL);
    fixture();
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ items: [] }),
    }));
  });

  afterEach(async () => {
    await uploadEntry.onDisable?.();
    await folderDownloadEntry.onDisable?.();
    await explorerEntry.onDisable?.();
    vi.restoreAllMocks();
  });

  it.each(['folder-first', 'explorer-first'])('keeps Folder Download visible for %s mount order and preserves it when Explorer disables', async (order) => {
    if (order === 'folder-first') {
      await folderDownloadEntry.onPageLoad?.({ url: PAGE_URL });
      await explorerEntry.onEnable?.({ url: PAGE_URL });
    } else {
      await explorerEntry.onEnable?.({ url: PAGE_URL });
      await folderDownloadEntry.onPageLoad?.({ url: PAGE_URL });
    }
    const button = document.getElementById('nsp-file-cabinet-folder-download')!;
    expectVisibleThroughAncestors(button);

    await explorerEntry.onDisable?.();
    expect(button.isConnected).toBe(true);
    expect(document.getElementById('div__body')!.style.getPropertyValue('display')).toBe('block');
    expect(document.getElementById('div__body')!.style.getPropertyPriority('display')).toBe('important');
  });

  it.each(['upload-first', 'explorer-first'])('keeps Upload available for %s mount order and cleans each owner independently', async (order) => {
    if (order === 'upload-first') {
      await uploadEntry.onPageLoad?.({ frame: { isTopFrame: true }, url: PAGE_URL });
      await explorerEntry.onEnable?.({ url: PAGE_URL });
    } else {
      await explorerEntry.onEnable?.({ url: PAGE_URL });
      await uploadEntry.onPageLoad?.({ frame: { isTopFrame: true }, url: PAGE_URL });
    }

    const zone = document.getElementById('filing-cabinet-drop-zone')!;
    const uploadButton = document.getElementById('nsp-fc-btn-upload') as HTMLButtonElement;
    expectVisibleThroughAncestors(zone);
    expect(uploadButton.dataset.providerAvailable).toBe('true');
    expect(document.getElementById('filing-cabinet-upload-iframe')).toBeNull();

    await uploadEntry.onDisable?.();
    expect(document.getElementById('nsp-fc-explorer-root')).not.toBeNull();
    expect(uploadButton.dataset.providerAvailable).toBe('false');
  });

  it('does not overwrite an external display change while restoring Explorer-owned native styles', async () => {
    await explorerEntry.onEnable?.({ url: PAGE_URL });
    const native = document.getElementById('div__body')!;
    expect(native.style.getPropertyValue('display')).toBe('none');
    native.style.setProperty('display', 'grid', 'important');

    await explorerEntry.onDisable?.();
    expect(native.style.getPropertyValue('display')).toBe('grid');
    expect(native.style.getPropertyPriority('display')).toBe('important');
  });

  it('retains the original native display lease across repeated page loads', async () => {
    const native = document.getElementById('div__body')!;
    native.style.setProperty('display', 'block', 'important');
    await explorerEntry.onEnable?.({ url: PAGE_URL });
    await explorerEntry.onPageLoad?.({ url: `${PAGE_URL.replace('42', '43')}` });
    await explorerEntry.onDisable?.();
    expect(native.style.getPropertyValue('display')).toBe('block');
    expect(native.style.getPropertyPriority('display')).toBe('important');
  });

  it('unregisters Upload and prevents lazy native work when its parent scope disposes', async () => {
    const scope = new LifecycleScope();
    const availability = vi.fn();
    const unsubscribe = subscribeFileCabinetUpload(document, availability);
    await uploadEntry.onPageLoad?.({ frame: { isTopFrame: true }, scope, url: PAGE_URL });
    await scope.dispose();
    expect(availability).toHaveBeenLastCalledWith(false);
    await expect(requestFileCabinetUpload({
      document,
      pageUrl: PAGE_URL,
      folderId: '42',
      files: [new File(['x'], 'x.txt')],
      signal: new AbortController().signal,
      isCurrent: () => true,
    })).resolves.toMatchObject({ state: 'blocked' });
    expect(document.getElementById('filing-cabinet-upload-iframe')).toBeNull();
    expect(document.getElementById('nsp-file-cabinet-shared-actions')).toBeNull();
    unsubscribe();
  });
});
