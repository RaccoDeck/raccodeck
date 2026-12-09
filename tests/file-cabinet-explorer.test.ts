// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileCabinetExplorerManifest } from '../src/modules/file-cabinet-explorer/module.manifest';
import explorerEntry from '../src/modules/file-cabinet-explorer/module.entry';
import folderDownloadEntry from '../src/modules/file-cabinet-folder-download/module.entry';
import {
  clearParentFolderCache,
  escapeSuiteQLLike,
  escapeSuiteQLString,
  fetchFilesInFolderViaSuiteQL,
  fetchFolderByIdViaSuiteQL,
  fetchFoldersViaSuiteQL,
  fetchSubfoldersViaSuiteQL,
  runSuiteQLQuery,
  searchFilesViaSuiteQL,
  isSuiteQLPermissionError,
  SuiteQLPermissionError,
  isFileCabinetRestAccessDenied,
  setFileCabinetRestAccessDenied,
  FILE_CABINET_REST_DENIED_STORAGE_KEY,
} from '../src/modules/file-cabinet-explorer/suiteql-service';
import {
  parseFilesFromDom,
  parseFoldersFromDom,
} from '../src/modules/file-cabinet-explorer/dom-fallback';
import { formatFileSize } from '../src/modules/file-cabinet-explorer/components/file-inspector';
import { ExplorerShell } from '../src/modules/file-cabinet-explorer/components/explorer-shell';
import { registerFileCabinetUploadProvider, type UploadRequest } from '../src/core/write/filing-cabinet-upload-session';

const FOLDER_PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';

describe('File Cabinet Explorer Manifest & Helpers', () => {
  it('declares the correct manifest and match patterns', () => {
    expect(fileCabinetExplorerManifest.id).toBe('file-cabinet-explorer');
    expect(fileCabinetExplorerManifest.surface).toBe('inline');
    expect(fileCabinetExplorerManifest.matchPatterns).toBeDefined();
    expect(fileCabinetExplorerManifest.uiSupport?.classic).toBe('supported');
    expect(fileCabinetExplorerManifest.uiSupport?.redwood).toBe('supported');
  });

  it('formats file sizes accurately', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1.0 KB');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(1048576)).toBe('1.0 MB');
    expect(formatFileSize(1073741824)).toBe('1.0 GB');
  });

  it('reports an attempted native effect with unknown outcome instead of zero delegation', () => {
    const shell = new ExplorerShell(document.createElement('div'), {
      initialFolderId: '42',
      onSwitchToNative: () => undefined,
    });
    const text = (shell as unknown as { uploadResultText(result: unknown): string }).uploadResultText({
      state: 'partial',
      delegatedCount: 0,
      totalCount: 1,
      message: 'The native upload frame did not finish loading.',
    });
    expect(text).toContain('may already have started');
    expect(text).toContain('outcome is unknown');
    expect(text).toContain('did not confirm');
    expect(text).not.toContain('0/1 delegated');
  });

  it('escapes SuiteQL strings and LIKE patterns correctly', () => {
    expect(escapeSuiteQLString("user's script")).toBe("user''s script");
    expect(escapeSuiteQLLike('100%_done\\test')).toBe('100\\%\\_done\\\\test');
  });
});

function explorerDrag(type: string, target: Element, files: readonly File[] = [], types: readonly string[] = ['Files']): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files, items: files.map(() => ({ kind: 'file' })), types } });
  target.dispatchEvent(event);
  return event;
}

describe('SuiteQL Service', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FOLDER_PAGE_URL);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resolves the SuiteQL endpoint against the observable NetSuite HTTPS origin', async () => {
    const signal = new AbortController().signal;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ items: [] })));
    vi.stubGlobal('fetch', mockFetch);

    await runSuiteQLQuery('SELECT id FROM file', signal, { limit: 1000, offset: 0 });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://td3050000.app.netsuite.com/services/rest/query/v1/suiteql?limit=1000&offset=0',
      expect.objectContaining({
        body: JSON.stringify({ q: 'SELECT id FROM file' }),
        credentials: 'include',
        method: 'POST',
        signal,
      }),
    );
    expect(mockFetch.mock.calls[0]?.[1]?.headers).toEqual({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Prefer: 'transient',
    });
  });

  it.each([
    ['unobservable', 'about:blank'],
    ['insecure', 'http://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42'],
    ['external', 'https://example.org/app/common/media/mediaitemfolders.nl?folder=42'],
  ])('rejects an %s query origin before fetch', async (_label, pageUrl) => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(pageUrl);
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);

    await expect(runSuiteQLQuery('SELECT id FROM file')).rejects.toThrow(
      'The current NetSuite query origin is unavailable.',
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('fetches folder hierarchy from SuiteQL endpoint using MediaItemFolder', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '1', name: 'Root Folder', parent: null, lastmodifieddate: '2026-01-01' },
          { id: '42', name: 'SuiteScripts', parent: '1', lastmodifieddate: '2026-02-01' },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const folders = await fetchFoldersViaSuiteQL();
    expect(folders).toHaveLength(2);
    expect(folders[0].name).toBe('Root Folder');
    expect(folders[1].parent).toBe('1');
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/services/rest/query/v1/suiteql'),
      expect.objectContaining({ method: 'POST' }),
    );

    const calledBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(calledBody.q).toContain('FROM MediaItemFolder');
    expect(calledBody.q).not.toContain('FROM folder');
  });

  it('paginates SuiteQL results when hasMore is true for large folders', async () => {
    const page1Items = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i + 1),
      name: `file_${i + 1}.js`,
      folder: '42',
      filesize: 100,
      filetype: 'JAVASCRIPT',
    }));
    const page2Items = Array.from({ length: 250 }, (_, i) => ({
      id: String(i + 1001),
      name: `file_${i + 1001}.js`,
      folder: '42',
      filesize: 100,
      filetype: 'JAVASCRIPT',
    }));

    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          hasMore: true,
          totalResults: 1250,
          items: page1Items,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({
          hasMore: false,
          totalResults: 1250,
          items: page2Items,
        }),
      });
    vi.stubGlobal('fetch', mockFetch);

    const files = await fetchFilesInFolderViaSuiteQL('42');
    expect(files).toHaveLength(1250);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain('limit=1000&offset=0');
    expect(mockFetch.mock.calls[1][0]).toContain('limit=1000&offset=1000');
  });

  it('fetches files in folder from SuiteQL without non-standard description column', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '101', name: 'main.js', filesize: 2048, filetype: 'JAVASCRIPT', url: '/file/101.js', lastmodifieddate: '2026-03-01' },
          { id: '102', name: 'config.json', filesize: 512, filetype: 'JSON', url: '/file/102.json', lastmodifieddate: '2026-03-02' },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const files = await fetchFilesInFolderViaSuiteQL('42');
    expect(files).toHaveLength(2);
    expect(files[0].name).toBe('main.js');
    expect(files[0].extension).toBe('js');
    expect(files[0].size).toBe(2048);
    expect(files[1].name).toBe('config.json');
    expect(files[1].extension).toBe('json');

    const calledBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(calledBody.q).toContain('FROM file');
    expect(calledBody.q).not.toContain('description');
  });

  it('searches files via SuiteQL pattern without description column', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '101', name: 'my-script.js', folder: '42', filesize: 1024, filetype: 'JAVASCRIPT' },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const results = await searchFilesViaSuiteQL('script');
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe('my-script.js');

    const calledBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(calledBody.q).toContain('FROM file');
    expect(calledBody.q).not.toContain('description');
  });

  it('fetches subfolders for parent from SuiteQL endpoint using MediaItemFolder', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '201', name: 'Child Folder A', parent: '42', lastmodifieddate: '2026-03-01' },
          { id: '202', name: 'Child Folder B', parent: '42', lastmodifieddate: '2026-03-02' },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const subfolders = await fetchSubfoldersViaSuiteQL('42');
    expect(subfolders).toHaveLength(2);
    expect(subfolders[0].name).toBe('Child Folder A');
    expect(subfolders[0].parent).toBe('42');
    expect(subfolders[1].name).toBe('Child Folder B');

    const calledBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(calledBody.q).toContain('FROM MediaItemFolder');
    expect(calledBody.q).not.toContain('FROM folder');
  });

  it('fetches single folder by id from SuiteQL endpoint using MediaItemFolder', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '42', name: 'SuiteScripts', parent: '1', lastmodifieddate: '2026-03-01' },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const folder = await fetchFolderByIdViaSuiteQL('42');
    expect(folder).toBeDefined();
    expect(folder?.id).toBe('42');
    expect(folder?.name).toBe('SuiteScripts');
    expect(folder?.parent).toBe('1');

    const calledBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(calledBody.q).toContain('FROM MediaItemFolder');
    expect(calledBody.q).not.toContain('FROM folder');
  });
});

describe('DOM Fallback Parser', () => {
  it('parses folders from DOM links when SuiteQL is unavailable', () => {
    document.body.innerHTML = `
      <div id="medialisthdr_t">
        <a href="/app/common/media/mediaitemfolders.nl?folder=-15">SuiteScripts</a>
        <a href="/app/common/media/mediaitemfolders.nl?folder=99">Custom Bundles</a>
      </div>
    `;

    const folders = parseFoldersFromDom(document);
    expect(folders).toHaveLength(2);
    expect(folders[0].id).toBe('-15');
    expect(folders[0].name).toBe('SuiteScripts');
    expect(folders[1].id).toBe('99');
  });

  it('parses folders from tree wrapper, relative links, onclick, and data-folder-id', () => {
    document.body.innerHTML = `
      <div class="uir-nav-tree-wrapper">
        <div id="div__nav">
          <a href="?folder=10">SuiteScripts Root</a>
          <a href="javascript:void(0)" onclick="nlTreeSelectFolder('20')">Custom Scripts</a>
          <span data-folder-id="30">Templates</span>
          <div class="uir-tree-node" data-id="40">Images</div>
        </div>
      </div>
    `;

    const folders = parseFoldersFromDom(document);
    expect(folders).toHaveLength(4);
    expect(folders.map((f) => f.id)).toEqual(['10', '20', '30', '40']);
    expect(folders[0].name).toBe('SuiteScripts Root');
    expect(folders[1].name).toBe('Custom Scripts');
    expect(folders[2].name).toBe('Templates');
    expect(folders[3].name).toBe('Images');
  });

  it('parses files from table rows in DOM', () => {
    document.body.innerHTML = `
      <table>
        <tr>
          <td><a href="/app/common/media/mediaitem.nl?id=456">invoice_helper.js</a></td>
          <td>14.2 KB</td>
          <td>09/01/2026</td>
        </tr>
      </table>
    `;

    const files = parseFilesFromDom('42', document);
    expect(files).toHaveLength(1);
    expect(files[0].id).toBe('456');
    expect(files[0].name).toBe('invoice_helper.js');
    expect(files[0].extension).toBe('js');
    expect(files[0].size).toBeGreaterThan(14000);
  });
});

describe('Explorer Entry Integration & Toggle', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FOLDER_PAGE_URL);
    localStorage.clear();
    sessionStorage.clear();
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div class="uir-list-name">
        <span class="text">File Cabinet</span>
        <button id="nsp-file-cabinet-folder-download">Download as ZIP</button>
      </div>
      <form class="uir-mediaitems-footer" name="footer_actions_form">
        <button>Native Add File</button>
      </form>
      <form id="body_actions" class="uir-mediaitems-body">
        <div class="uir-nav-tree-wrapper">
          <div id="div__nav">Native Folder Tree</div>
          <div id="div__maincontent">
            <div id="div__medialisthdr">Header</div>
            <div class="uir-list-body-wrapper">
              <div id="div__body">
                <table id="tbl_medialist"><tr><td>Native Table</td></tr></table>
              </div>
            </div>
          </div>
        </div>
      </form>
    `;
    vi.stubGlobal('location', {
      origin: 'https://td3050000.app.netsuite.com',
      href: FOLDER_PAGE_URL,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '42', name: 'SuiteScripts', parent: null },
        ],
      }),
    }));
  });

  afterEach(async () => {
    await explorerEntry.onDisable();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('mounts toggle button, hides native elements, and mounts modern explorer by default', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });

    const toggleBtn = document.getElementById('nsp-fc-header-toggle-btn');
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn?.textContent).toContain('Classic View');
    expect(toggleBtn?.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('external-link');

    const explorerRoot = document.getElementById('nsp-fc-explorer-root');
    expect(explorerRoot).not.toBeNull();

    // Verify native tree and wrappers are hidden
    expect(document.querySelector<HTMLElement>('.uir-nav-tree-wrapper')?.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('form.uir-mediaitems-footer')?.style.display).toBe('none');
    expect(document.getElementById('div__body')?.style.display).toBe('none');
    const siblingButton = document.getElementById('nsp-file-cabinet-folder-download') as HTMLElement;
    expect(siblingButton.style.display).not.toBe('none');
    for (let current: HTMLElement | null = siblingButton; current; current = current.parentElement) {
      expect(getComputedStyle(current).display).not.toBe('none');
    }

    const style = document.getElementById('nsp-fc-explorer-style');
    expect(style).not.toBeNull();
  });

  it('switches between Modern Explorer and Classic View when toggle is clicked', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });

    const toggleBtn = document.getElementById('nsp-fc-header-toggle-btn') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();

    // Click to switch to Classic
    toggleBtn.click();
    expect(document.getElementById('nsp-fc-explorer-root')).toBeNull();
    expect(document.querySelector<HTMLElement>('.uir-nav-tree-wrapper')?.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('form.uir-mediaitems-footer')?.style.display).toBe('');
    expect(document.getElementById('div__body')?.style.display).toBe('');
    expect(document.getElementById('nsp-file-cabinet-folder-download')?.style.display).toBe('');
    expect(toggleBtn.textContent).toContain('Modern Explorer');
    expect(toggleBtn.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('rocket');
    expect(localStorage.getItem('pt-file-cabinet-view-mode')).toBe('native');

    // Click to switch back to Modern
    toggleBtn.click();
    expect(document.getElementById('nsp-fc-explorer-root')).not.toBeNull();
    expect(document.querySelector<HTMLElement>('.uir-nav-tree-wrapper')?.style.display).toBe('none');
    expect(document.getElementById('div__body')?.style.display).toBe('none');
    expect(toggleBtn.textContent).toContain('Classic View');
    expect(toggleBtn.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('external-link');
    expect(localStorage.getItem('pt-file-cabinet-view-mode')).toBe('modern');
  });

  it('cleans up completely on onDisable', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    expect(document.getElementById('nsp-fc-explorer-root')).not.toBeNull();

    await explorerEntry.onDisable();
    expect(document.getElementById('nsp-fc-explorer-root')).toBeNull();
    expect(document.getElementById('nsp-fc-header-toggle-btn')).toBeNull();
    expect(document.getElementById('nsp-fc-explorer-style')).toBeNull();
    expect(document.getElementById('div__body')?.style.display).toBe('');
  });

  it('mounts folder download button with modern style class, SVG download icon, and injects styles', async () => {
    await folderDownloadEntry.onPageLoad({ url: FOLDER_PAGE_URL });

    const btn = document.getElementById('nsp-file-cabinet-folder-download') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.classList.contains('nsp-fc-download-zip-btn')).toBe(true);
    expect(btn.textContent).toContain('Download as ZIP');
    expect(btn.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('download');

    const style = document.getElementById('nsp-file-cabinet-folder-download-style');
    expect(style).not.toBeNull();
    expect(style?.textContent).toContain('.nsp-fc-download-zip-btn');

    await folderDownloadEntry.onDisable();
    expect(document.getElementById('nsp-file-cabinet-folder-download')).toBeNull();
    expect(document.getElementById('nsp-file-cabinet-folder-download-style')).toBeNull();
  });

  it('auto-heals invalid folder=-15 from URL in native mode by redirecting to clean URL', async () => {
    localStorage.setItem('pt-file-cabinet-view-mode', 'native');
    const replaceMock = vi.fn();
    vi.stubGlobal('location', {
      origin: 'https://td3050000.app.netsuite.com',
      href: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=-15',
      replace: replaceMock,
    });

    await explorerEntry.onPageLoad({
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=-15',
    });

    expect(replaceMock).toHaveBeenCalledWith('/app/common/media/mediaitemfolders.nl');
  });

  it('standardizes fonts and colors conforming to RaccoDeck design tokens', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    await folderDownloadEntry.onPageLoad({ url: FOLDER_PAGE_URL });

    const explorerStyle = document.getElementById('nsp-fc-explorer-style')?.textContent ?? '';
    const downloadStyle = document.getElementById('nsp-file-cabinet-folder-download-style')?.textContent ?? '';

    // Verify typography
    expect(explorerStyle).toContain('font-family: "Open Sans", Arial, Helvetica, sans-serif');
    expect(downloadStyle).toContain('font-family: "Open Sans", Arial, Helvetica, sans-serif');

    // Verify brand colors
    expect(explorerStyle).toContain('--nsp-fc-primary: #2f6678');
    expect(explorerStyle).toContain('--nsp-fc-primary-hover: #174253');
    expect(downloadStyle).toContain('color: #174253');
    expect(downloadStyle).toContain('outline: 2px solid #087994');
  });

  it('preserves explorer shell instance across onPageLoad events triggered by location changes', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    const root1 = document.getElementById('nsp-fc-explorer-root');
    expect(root1).not.toBeNull();

    // Mark a test attribute on the root element
    root1?.setAttribute('data-test-marker', 'active-shell');

    // Simulate subsequent location change event with same or subfolder URL
    await explorerEntry.onPageLoad({
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
    });

    const root2 = document.getElementById('nsp-fc-explorer-root');
    // Root element should be preserved, not wiped or destroyed
    expect(root2).toBe(root1);
    expect(root2?.getAttribute('data-test-marker')).toBe('active-shell');
  });

  it('claims only file drags on Explorer-owned space and excludes native or sibling controls', async () => {
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    await vi.waitFor(() => expect(document.querySelector('#nsp-fc-status-left')?.textContent).not.toContain('Loading'));
    const body = document.querySelector('.nsp-fc-body')!;
    const textDrag = explorerDrag('dragover', body, [], ['text/plain']);
    const native = document.createElement('input');
    body.append(native);
    const nativeDrag = explorerDrag('dragover', native, [new File(['a'], 'a.txt')]);
    const sibling = document.createElement('div');
    sibling.dataset.nspInjected = 'file-cabinet-sibling';
    body.append(sibling);
    const siblingDrag = explorerDrag('dragover', sibling, [new File(['b'], 'b.txt')]);
    const fileDrag = explorerDrag('dragover', body, [new File(['c'], 'c.txt')]);
    const fileDrop = explorerDrag('drop', body, [new File(['d'], 'd.txt')]);
    expect(textDrag.defaultPrevented).toBe(false);
    expect(nativeDrag.defaultPrevented).toBe(false);
    expect(siblingDrag.defaultPrevented).toBe(false);
    expect(fileDrag.defaultPrevented).toBe(true);
    expect(fileDrop.defaultPrevented).toBe(true);
    expect(document.getElementById('filing-cabinet-upload-iframe')).toBeNull();
  });

  it('invalidates an upload request when navigation leaves and returns to the same folder', async () => {
    let captured: UploadRequest | undefined;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const disposeProvider = registerFileCabinetUploadProvider(document, async (request) => {
      captured = request;
      await pending;
      return { state: 'cancelled', delegatedCount: 0, totalCount: request.files.length, message: 'cancelled' };
    });
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    await vi.waitFor(() => expect(document.querySelector('#nsp-fc-status-left')?.textContent).not.toContain('Loading'));
    const shell = (explorerEntry as unknown as { explorerShell: ExplorerShell }).explorerShell;
    const work = (shell as unknown as { handleUploadFiles(files: File[]): Promise<void> })
      .handleUploadFiles([new File(['a'], 'a.txt')]);
    await vi.waitFor(() => expect(captured).toBeDefined());
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL.replace('42', '43') });
    await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });
    expect(captured!.isCurrent()).toBe(false);
    release();
    await work;
    disposeProvider();
  });
});

describe('Explorer Shell Component', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        items: [
          { id: '1', name: 'SuiteScripts', parent: null },
          { id: '2', name: 'acme', parent: '1' },
        ],
      }),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders topbar, tree, center content, inspector, and statusbar', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const onSwitch = vi.fn();
    const shell = new ExplorerShell(container, {
      initialFolderId: '1',
      onSwitchToNative: onSwitch,
    });

    await shell.init();

    expect(container.querySelector('#nsp-fc-breadcrumbs')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-search')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-tree')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-content')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-inspector')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-statusbar')).not.toBeNull();
    expect(container.querySelector('#nsp-fc-btn-upload svg')?.getAttribute('data-nsp-icon')).toBe('upload');
    expect(container.querySelector('#nsp-fc-btn-zip svg')?.getAttribute('data-nsp-icon')).toBe('download');
    expect(container.querySelector('#nsp-fc-btn-refresh svg')?.getAttribute('data-nsp-icon')).toBe('refresh');
    expect(container.querySelector('#nsp-fc-btn-native svg')?.getAttribute('data-nsp-icon')).toBe('external-link');

    shell.destroy();
    expect(container.innerHTML).toBe('');
  });

  it('does not let an older folder response replace the newly selected folder', async () => {
    let resolveFolderOne!: (value: unknown) => void;
    const folderOne = new Promise((resolve) => { resolveFolderOne = resolve; });
    const response = (items: unknown[]) => ({
      ok: true,
      json: vi.fn().mockResolvedValue({ hasMore: false, items, totalResults: items.length }),
    });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const query = JSON.parse(String(init?.body ?? '{}')).q as string;
      if (/FROM file/i.test(query) && /folder = '1'/i.test(query)) return folderOne;
      if (/FROM file/i.test(query) && /folder = '2'/i.test(query)) {
        return response([{ id: '2', name: 'new-folder.js', folder: '2', filesize: 2, filetype: 'JAVASCRIPT', url: '/new-folder.js' }]);
      }
      if (/parent IS NULL/i.test(query)) {
        return response([{ id: '1', name: 'One', parent: null }, { id: '2', name: 'Two', parent: null }]);
      }
      return response([]);
    }));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const shell = new ExplorerShell(container, { initialFolderId: '', onSwitchToNative: vi.fn(), pageUrl: FOLDER_PAGE_URL });
    await shell.init();

    const oldLoad = shell.loadFilesInFolder('1');
    const newLoad = shell.loadFilesInFolder('2');
    await newLoad;
    resolveFolderOne(response([{ id: '1', name: 'old-folder.js', folder: '1', filesize: 1, filetype: 'JAVASCRIPT', url: '/old-folder.js' }]));
    await oldLoad;

    expect(shell.getCurrentFolderId()).toBe('2');
    expect(container.textContent).toContain('new-folder.js');
    expect(container.textContent).not.toContain('old-folder.js');
    shell.destroy();
  });

  it('loads at File Cabinet root when initialFolderId is empty, rendering top-level root folders', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();

    expect(shell.getCurrentFolderId()).toBe('');

    // Root breadcrumb active
    const rootCrumb = container.querySelector('#nsp-fc-breadcrumbs .nsp-fc-crumb-btn.is-active');
    expect(rootCrumb).not.toBeNull();
    expect(rootCrumb?.textContent).toContain('File Cabinet');

    // Tree shows root item active
    const treeRootItem = container.querySelector('#nsp-fc-tree .nsp-fc-tree-root-item.is-active');
    expect(treeRootItem).not.toBeNull();
    expect(treeRootItem?.textContent).toContain('File Cabinet');

    // Center content shows root folders
    const content = container.querySelector('#nsp-fc-content');
    expect(content?.textContent).toContain('SuiteScripts');

    // Status bar indicates root folders count
    const statusLeft = container.querySelector('#nsp-fc-status-left');
    expect(statusLeft?.textContent).toContain('top-level folder(s)');

    shell.destroy();
  });

  it('navigates to subfolder and back to File Cabinet root via breadcrumbs and tree', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '1',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();
    expect(shell.getCurrentFolderId()).toBe('1');

    // Click root crumb to return to root
    const rootCrumb = container.querySelector('#nsp-fc-breadcrumbs .nsp-fc-crumb-btn') as HTMLButtonElement;
    expect(rootCrumb.textContent).toContain('File Cabinet');
    rootCrumb.click();

    expect(shell.getCurrentFolderId()).toBe('');
    expect(container.querySelector('#nsp-fc-tree .nsp-fc-tree-root-item.is-active')).not.toBeNull();

    // In root, click tree folder '1' to enter SuiteScripts
    const suiteScriptTreeItem = container.querySelector('#nsp-fc-tree .nsp-fc-tree-item[data-folder-id="1"]') as HTMLElement;
    expect(suiteScriptTreeItem).not.toBeNull();
    suiteScriptTreeItem.click();

    expect(shell.getCurrentFolderId()).toBe('1');

    // In folder '1', click tree root item to return to root
    const treeRoot = container.querySelector('#nsp-fc-tree .nsp-fc-tree-root-item') as HTMLElement;
    treeRoot.click();

    expect(shell.getCurrentFolderId()).toBe('');

    shell.destroy();
  });

  it('only includes true root folders (parent is empty) in rootFolders even when orphan subfolders are present', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      if (body.includes('parent IS NULL')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [
              { id: '1', name: 'SuiteScripts', parent: null },
              { id: '2', name: 'Documents', parent: null },
            ],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      });
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();

    // Verify only the 2 true roots are in rootFolders
    const statusLeft = container.querySelector('#nsp-fc-status-left');
    expect(statusLeft?.textContent).toContain('2 top-level folder(s)');

    shell.destroy();
  });

  it('lazy-loads subfolders when expander icon is clicked', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      if (body.includes('parent IS NULL')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [
              { id: '1', name: 'SuiteScripts', parent: null },
            ],
          }),
        });
      }
      if (body.includes('SELECT DISTINCT parent')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ parent: '1' }],
          }),
        });
      }
      if (body.includes("parent = '1'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [
              { id: '10', name: 'Client Scripts', parent: '1' },
            ],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      });
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();

    // Expander should exist because hasChildren is true
    const expander = container.querySelector('.nsp-fc-tree-item[data-folder-id="1"] .nsp-fc-tree-expander') as HTMLElement;
    expect(expander).not.toBeNull();
    expect(expander.classList.contains('is-empty')).toBe(false);

    // Click expander
    expander.click();

    // Wait microtasks for async fetchSubfolders to complete
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Subfolder Client Scripts should now be rendered in tree
    const subTreeItem = container.querySelector('.nsp-fc-tree-item[data-folder-id="10"]');
    expect(subTreeItem).not.toBeNull();
    expect(subTreeItem?.textContent).toContain('Client Scripts');

    shell.destroy();
  });

  it('preserves sibling subfolders under parent when expanding or navigating into a child folder', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      if (body.includes('parent IS NULL')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ id: '1', name: 'SuiteBundles', parent: null }],
          }),
        });
      }
      if (body.includes('SELECT DISTINCT parent')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ parent: '1' }, { parent: '11' }],
          }),
        });
      }
      if (body.includes("parent = '1'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [
              { id: '10', name: 'Bundle 116144', parent: '1' },
              { id: '11', name: 'Bundle 117426', parent: '1' },
              { id: '12', name: 'Bundle 123426', parent: '1' },
            ],
          }),
        });
      }
      if (body.includes("parent = '11'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ id: '110', name: 'Inner Folder', parent: '11' }],
          }),
        });
      }
      if (body.includes("WHERE folder = '11'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ id: '99', name: 'script.js', filesize: 100, filetype: 'JAVASCRIPT' }],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      });
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();

    // Expand SuiteBundles (id: 1)
    const expander = container.querySelector('.nsp-fc-tree-item[data-folder-id="1"] .nsp-fc-tree-expander') as HTMLElement;
    expect(expander).not.toBeNull();
    expander.click();

    await new Promise((resolve) => setTimeout(resolve, 50));

    // All 3 bundles should be present
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="10"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="11"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="12"]')).not.toBeNull();

    // Now navigate into Bundle 117426 (id: 11)
    await shell.loadFilesInFolder('11');

    // Sibling bundles 10 and 12 MUST STILL BE VISIBLE in the tree under SuiteBundles
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="10"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="11"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="12"]')).not.toBeNull();

    // Bundle 11 should be active
    const activeItem = container.querySelector('.nsp-fc-tree-item[data-folder-id="11"]');
    expect(activeItem?.classList.contains('is-active')).toBe(true);

    shell.destroy();
  });

  it('resolves all sibling folders for parent and ancestors on direct subfolder URL load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      if (body.includes('parent IS NULL')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ id: '1', name: 'SuiteBundles', parent: null }],
          }),
        });
      }
      if (body.includes("id = '11'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [{ id: '11', name: 'Bundle 117426', parent: '1' }],
          }),
        });
      }
      if (body.includes("parent = '1'")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            items: [
              { id: '10', name: 'Bundle 116144', parent: '1' },
              { id: '11', name: 'Bundle 117426', parent: '1' },
              { id: '12', name: 'Bundle 123426', parent: '1' },
            ],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      });
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);

    const shell = new ExplorerShell(container, {
      initialFolderId: '11',
      onSwitchToNative: vi.fn(),
    });

    await shell.init();

    // SuiteBundles should be expanded and all 3 siblings must be present
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="1"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="10"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="11"]')).not.toBeNull();
    expect(container.querySelector('.nsp-fc-tree-item[data-folder-id="12"]')).not.toBeNull();

    shell.destroy();
  });

  describe('REST Web Services Permission & Automatic Classic Fallback', () => {
    beforeEach(() => {
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FOLDER_PAGE_URL);
      localStorage.clear();
      sessionStorage.clear();
      document.head.innerHTML = '';
      document.body.innerHTML = `
        <div class="uir-list-name">
          <span class="text">File Cabinet</span>
        </div>
        <form class="uir-mediaitems-footer" name="footer_actions_form">
          <button>Native Add File</button>
        </form>
        <form id="body_actions" class="uir-mediaitems-body">
          <div class="uir-nav-tree-wrapper">
            <div id="div__nav">Native Folder Tree</div>
            <div id="div__maincontent">
              <div id="div__medialisthdr">Header</div>
              <div class="uir-list-body-wrapper">
                <div id="div__body">
                  <table id="tbl_medialist"><tr><td>Native Table</td></tr></table>
                </div>
              </div>
            </div>
          </div>
        </form>
      `;
      vi.stubGlobal('location', {
        origin: 'https://td3050000.app.netsuite.com',
        href: FOLDER_PAGE_URL,
      });
    });

    afterEach(async () => {
      await explorerEntry.onDisable();
      document.head.innerHTML = '';
      document.body.innerHTML = '';
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('throws SuiteQLPermissionError on HTTP 403 Forbidden with INSUFFICIENT_PERMISSION', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: () => Promise.resolve(JSON.stringify({
          type: 'https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.4',
          title: 'Forbidden',
          status: 403,
          'o:errorDetails': [{
            detail: 'You do not have permission to access the REST Web Services feature.',
            'o:errorCode': 'INSUFFICIENT_PERMISSION',
          }],
        })),
      });
      vi.stubGlobal('fetch', mockFetch);

      let caught: unknown;
      try {
        await runSuiteQLQuery('SELECT id FROM file');
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(SuiteQLPermissionError);
      expect(isSuiteQLPermissionError(caught)).toBe(true);
      expect((caught as Error).message).toContain('INSUFFICIENT_PERMISSION');
    });

    it('automatically unmounts modern explorer and falls back to classic view when SuiteQL returns 403', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: () => Promise.resolve(JSON.stringify({
          'o:errorDetails': [{
            detail: 'You do not have permission to access the REST Web Services feature.',
            'o:errorCode': 'INSUFFICIENT_PERMISSION',
          }],
        })),
      }));

      await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });

      // Wait for async init / onPermissionDenied to execute
      await vi.waitFor(() => {
        expect(document.getElementById('nsp-fc-explorer-root')).toBeNull();
      });

      // Native elements should be restored
      expect(document.querySelector<HTMLElement>('.uir-nav-tree-wrapper')?.style.display).toBe('');
      expect(document.querySelector<HTMLElement>('form.uir-mediaitems-footer')?.style.display).toBe('');
      expect(document.getElementById('div__body')?.style.display).toBe('');

      // View mode persisted as native
      expect(localStorage.getItem('pt-file-cabinet-view-mode')).toBe('native');

      // Session storage records permission denial
      expect(isFileCabinetRestAccessDenied()).toBe(true);

      // Toggle button is rendered disabled with lock icon and explaining title
      const toggleBtn = document.getElementById('nsp-fc-header-toggle-btn') as HTMLButtonElement;
      expect(toggleBtn).not.toBeNull();
      expect(toggleBtn.classList.contains('is-disabled')).toBe(true);
      expect(toggleBtn.getAttribute('aria-disabled')).toBe('true');
      expect(toggleBtn.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('lock');
      expect(toggleBtn.title).toContain('REST Web Services');
      expect(toggleBtn.title).toContain('INSUFFICIENT_PERMISSION');

      // Toast notification is displayed
      const toastHost = document.querySelector('[data-nsp-shadow-surface="file-cabinet-explorer"]');
      expect(toastHost).not.toBeNull();
    });

    it('prevents switching to modern and shows toast when clicking disabled toggle button', async () => {
      setFileCabinetRestAccessDenied(true);

      await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });

      const toggleBtn = document.getElementById('nsp-fc-header-toggle-btn') as HTMLButtonElement;
      expect(toggleBtn).not.toBeNull();
      expect(toggleBtn.classList.contains('is-disabled')).toBe(true);

      // Clicking disabled toggle should NOT mount modern explorer
      toggleBtn.click();
      expect(document.getElementById('nsp-fc-explorer-root')).toBeNull();

      // Native elements remain visible
      expect(document.querySelector<HTMLElement>('.uir-nav-tree-wrapper')?.style.display).toBe('');
    });

    it('avoids mounting modern explorer or calling SuiteQL when session denial flag is active', async () => {
      setFileCabinetRestAccessDenied(true);
      const mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      await explorerEntry.onPageLoad({ url: FOLDER_PAGE_URL });

      expect(document.getElementById('nsp-fc-explorer-root')).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();

      const toggleBtn = document.getElementById('nsp-fc-header-toggle-btn') as HTMLButtonElement;
      expect(toggleBtn).not.toBeNull();
      expect(toggleBtn.classList.contains('is-disabled')).toBe(true);
      expect(toggleBtn.title).toContain('REST Web Services');
    });
  });
});
