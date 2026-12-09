// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveSameOriginNetSuiteHttpsUrl } from '../src/core/netsuite/hosts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import {
  detachAdvancedFieldHelpEnhancer,
  replaceNativeFieldHelpContent,
} from '../src/modules/advanced-field-help-panel/module.entry';
import customRecordListEnhancerEntry, {
  enhanceCustomRecordList,
} from '../src/modules/custom-record-list-enhancer/module.entry';
import { FileCabinetFolderDownloadEntry } from '../src/modules/file-cabinet-folder-download/module.entry';
import { fileCabinetFolderDownloadManifest } from '../src/modules/file-cabinet-folder-download/module.manifest';
import nativeCodeEditorEntry from '../src/modules/native-code-editor/module.entry';
import newSearchFavoritesEntry from '../src/modules/new-search-favorites/module.entry';
import { collectPageLocalIndex } from '../src/modules/page-local-index/module.entry';
import scriptEditorNewTabEntry from '../src/modules/script-editor-new-tab/module.entry';

vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(() => Promise.resolve({ ok: false, error: 'not used' })),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({
  runRecordWriteOperation: vi.fn(() => Promise.resolve({ ok: false, error: 'not used' })),
}));
vi.mock('../src/core/storage/write-power-mode', () => ({
  recordHighRiskAction: vi.fn(() => Promise.resolve(undefined)),
}));

const NETSUITE_ORIGIN = 'https://td3050000.app.netsuite.com';
const SEARCH_URL = `${NETSUITE_ORIGIN}/app/common/search/search.nl`;
const FILE_CABINET_URL = `${NETSUITE_ORIGIN}/app/common/media/mediaitemfolders.nl?folder=42`;

afterEach(async () => {
  await newSearchFavoritesEntry.onDisable?.({ url: SEARCH_URL });
  await nativeCodeEditorEntry.onDisable?.({ url: NETSUITE_ORIGIN });
  await scriptEditorNewTabEntry.onDisable?.();
  customRecordListEnhancerEntry.onDisable?.({ url: `${NETSUITE_ORIGIN}/app/common/custom/custrecords.nl` });
  detachAdvancedFieldHelpEnhancer();
  resetObserverBus();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.innerHTML = '';
});

describe('P1 lifecycle and URL hardening', () => {
  it('accepts only HTTPS, same-origin NetSuite URLs', () => {
    expect(resolveSameOriginNetSuiteHttpsUrl('/app/common/search/search.nl?id=1', SEARCH_URL)?.href)
      .toBe(`${SEARCH_URL}?id=1`);
    expect(resolveSameOriginNetSuiteHttpsUrl('http://td3050000.app.netsuite.com/app/center/card.nl', SEARCH_URL))
      .toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl('https://other.app.netsuite.com/app/center/card.nl', SEARCH_URL))
      .toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl('https://example.com/app/center/card.nl', SEARCH_URL))
      .toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl('javascript:alert(1)', SEARCH_URL)).toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl(
      'https://user:password@td3050000.app.netsuite.com/app/center/card.nl', SEARCH_URL,
    )).toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl(
      '/app/center/card.nl',
      'https://user:password@td3050000.app.netsuite.com/app/center/card.nl',
    )).toBeUndefined();
    expect(resolveSameOriginNetSuiteHttpsUrl(
      'https://td3050000.app.netsuite.com:8443/app/center/card.nl', SEARCH_URL,
    )).toBeUndefined();
  });

  it('indexes only safe link hrefs and never promotes hostile URL schemes', () => {
    document.body.innerHTML = `
      <a href="/app/common/entity/custjob.nl?id=1">Safe customer</a>
      <a href="javascript:alert(1)">Unsafe script</a>
      <a href="http://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=2">Unsafe HTTP</a>
      <a href="https://example.com/app/common/entity/custjob.nl?id=3">Unsafe origin</a>
    `;

    const items = collectPageLocalIndex(document, SEARCH_URL);
    const hrefs = items.flatMap((item) => item.href ? [item.href] : []);

    expect(hrefs).toEqual([`${NETSUITE_ORIGIN}/app/common/entity/custjob.nl?id=1`]);
    expect(hrefs.join(' ')).not.toMatch(/javascript:|example\.com|^http:/i);
  });

  it('keeps New Search Favorites singleton over ten reconciliations and rejects hostile pills', async () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div class="uir-page-title">New Search</div>
      <div>
        <table class="listtable"><tbody>
          <tr id="safe"><td><a href="/app/common/search/search.nl?searchtype=Customer">Customer</a></td></tr>
          <tr id="evil"><td><a href="javascript:alert('searchtype=Evil')">Evil</a></td></tr>
          <tr id="external"><td><a href="https://example.com/?searchtype=External">External</a></td></tr>
        </tbody></table>
      </div>
    `;
    localStorage.setItem('nsp-search-favorites', JSON.stringify(['Customer', 'Evil', 'External']));

    let scope: LifecycleScope | undefined;
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await newSearchFavoritesEntry.onPageLoad?.({ scope, url: SEARCH_URL });
      expect(document.querySelectorAll('#nsp-search-favorites-container')).toHaveLength(1);
      expect(document.querySelector('#nsp-search-favorites-container')?.shadowRoot).not.toBeNull();
      expect(document.querySelectorAll('.nsp-nsf-star')).toHaveLength(1);
    }

    const surfaceRoot = document.querySelector('#nsp-search-favorites-container')?.shadowRoot;
    expect(surfaceRoot?.querySelectorAll('.nsp-search-favorite-pill')).toHaveLength(1);
    expect(surfaceRoot?.querySelector<HTMLAnchorElement>('.nsp-search-favorite-pill')?.href)
      .toBe(`${SEARCH_URL}?searchtype=Customer`);
    const filter = surfaceRoot?.querySelector<HTMLInputElement>('.nsp-search-filter')!;
    filter.value = 'missing';
    filter.dispatchEvent(new Event('input'));
    expect(document.querySelector<HTMLTableRowElement>('#safe')?.style.display).toBe('none');

    await scope?.dispose();
    expect(document.querySelectorAll('#nsp-search-favorites-container, .nsp-nsf-star'))
      .toHaveLength(0);
    expect(document.querySelector('[data-nsp-native-bridge="new-search-favorites"]')).toBeNull();
    expect(document.querySelector('[data-nsp-new-search-favorites]')).toBeNull();
    expect(document.querySelector<HTMLTableRowElement>('#safe')?.style.display).toBe('');
  });

  it('renders Script editor links and file record link on script view pages only for validated same-origin targets and remains singleton', async () => {
    document.body.innerHTML = `
      <div><a id="safe" onclick="nlOpenWindow('/app/common/scripting/edittextmediaitem.nl?id=1')">Edit safe</a></div>
      <div><a id="evil" onclick="nlOpenWindow('https://example.com/edittextmediaitem.nl?id=2')">Edit evil</a></div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({ url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=1` });
    await scriptEditorNewTabEntry.onPageLoad?.({ url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=1` });

    expect(document.querySelectorAll('.nsp-script-editor-new-tab-btn')).toHaveLength(1);
    expect(document.querySelector<HTMLAnchorElement>('#safe + .nsp-script-editor-new-tab-btn')?.href)
      .toBe(`${NETSUITE_ORIGIN}/app/common/scripting/edittextmediaitem.nl?id=1`);
    expect(document.querySelector('#evil + .nsp-script-editor-new-tab-btn')).toBeNull();

    expect(document.querySelectorAll('.nsp-script-editor-file-record-btn')).toHaveLength(1);
    const fileRecordLink = document.querySelector<HTMLAnchorElement>('.nsp-script-editor-file-record-btn');
    expect(fileRecordLink?.href)
      .toBe(`${NETSUITE_ORIGIN}/app/common/media/mediaitem.nl?uploadrectype=script&id=1`);
    expect(fileRecordLink?.textContent).toBe('Open File Record');
    expect(fileRecordLink?.target).toBe('_blank');
    expect(fileRecordLink?.rel).toBe('noopener noreferrer');
    expect(document.querySelector('#evil ~ .nsp-script-editor-file-record-btn')).toBeNull();

    await scriptEditorNewTabEntry.onDisable?.();
    expect(document.querySelectorAll('.nsp-script-editor-new-tab-btn')).toHaveLength(0);
    expect(document.querySelectorAll('.nsp-script-editor-file-record-btn')).toHaveLength(0);

    // Edit mode (e=T): Open in new tab is added, Open File Record is NOT added
    await scriptEditorNewTabEntry.onPageLoad?.({ url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=1&e=T` });
    expect(document.querySelectorAll('.nsp-script-editor-new-tab-btn')).toHaveLength(1);
    expect(document.querySelectorAll('.nsp-script-editor-file-record-btn')).toHaveLength(0);

    await scriptEditorNewTabEntry.onDisable?.();

    // Non-script page (mediaitemfolders.nl): Open in new tab is added, Open File Record is NOT added
    await scriptEditorNewTabEntry.onPageLoad?.({ url: `${NETSUITE_ORIGIN}/app/common/media/mediaitemfolders.nl?folder=42` });
    expect(document.querySelectorAll('.nsp-script-editor-new-tab-btn')).toHaveLength(1);
    expect(document.querySelectorAll('.nsp-script-editor-file-record-btn')).toHaveLength(0);

    await scriptEditorNewTabEntry.onDisable?.();
  });

  it('restores Native Code Editor wrappers, exact textarea styles and listeners across reactivation', async () => {
    const parent = document.createElement('div');
    const textarea = document.createElement('textarea');
    const sibling = document.createElement('span');
    textarea.id = 'script-source';
    textarea.setAttribute('style', 'width: 320px; color: rgb(1, 2, 3);');
    textarea.value = `define(['N/record'], function(record) {\n  return '<img src=x onerror=alert(1)>';\n});`;
    sibling.textContent = 'after';
    parent.append(textarea, sibling);
    document.body.append(parent);
    const originalStyle = textarea.getAttribute('style');

    nativeCodeEditorEntry.onEnable?.({ url: NETSUITE_ORIGIN });
    expect(document.querySelectorAll('[data-nsp-native-code-editor-wrapper="1"]')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"] code img')).toBeNull();

    await nativeCodeEditorEntry.onDisable?.({ url: NETSUITE_ORIGIN });
    expect(parent.childNodes[0]).toBe(textarea);
    expect(parent.childNodes[1]).toBe(sibling);
    expect(textarea.getAttribute('style')).toBe(originalStyle);
    expect(textarea.hasAttribute('data-nsp-editor-attached')).toBe(false);
    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"]')).toBeNull();

    nativeCodeEditorEntry.onEnable?.({ url: NETSUITE_ORIGIN });
    expect(document.querySelectorAll('[data-nsp-native-code-editor-wrapper="1"]')).toHaveLength(1);
  });

  it('restores original Field Help and custom-record nodes without reparsing HTML', () => {
    const nativeHelp = document.createElement('div');
    const nativeButton = document.createElement('button');
    nativeButton.textContent = '<img src=x onerror=alert(1)>';
    let nativeClicks = 0;
    nativeButton.addEventListener('click', () => { nativeClicks += 1; });
    nativeHelp.append(nativeButton);
    document.body.append(nativeHelp);
    replaceNativeFieldHelpContent(nativeHelp, document.createElement('section'));
    detachAdvancedFieldHelpEnhancer();
    expect(nativeHelp.firstChild).toBe(nativeButton);
    nativeButton.click();
    expect(nativeClicks).toBe(1);

    document.body.insertAdjacentHTML('beforeend', `
      <table id="div__body"><thead><tr>
        <th>Name</th><th>Description</th><th>Owner</th><th>List</th><th>Internal ID</th>
      </tr></thead><tbody><tr>
        <td>Name</td><td>Description</td><td>Owner</td><td><a id="list-link" class="dottedlink">List</a></td><td>1</td>
      </tr></tbody></table>
    `);
    const listLink = document.querySelector<HTMLAnchorElement>('#list-link')!;
    const originalChild = document.createElement('span');
    originalChild.textContent = '<svg onload=alert(1)>';
    listLink.replaceChildren(originalChild);
    let listClicks = 0;
    originalChild.addEventListener('click', () => { listClicks += 1; });

    expect(enhanceCustomRecordList(
      document,
      `${NETSUITE_ORIGIN}/app/common/custom/custrecords.nl`,
      3,
    )).toBe(true);
    customRecordListEnhancerEntry.onDisable?.({
      url: `${NETSUITE_ORIGIN}/app/common/custom/custrecords.nl`,
    });

    expect(listLink.firstChild).toBe(originalChild);
    expect(listLink.className).toBe('dottedlink');
    originalChild.click();
    expect(listClicks).toBe(1);
  });

  it('aborts folder fetches and removes button, overlay and timers on navigation after ten reconciliations', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FILE_CABINET_URL);
    document.body.innerHTML = '<div class="uir-page-title">SuiteScripts</div>';
    let observedSignal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      observedSignal = init?.signal ?? undefined;
      observedSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    })));

    const entry = new FileCabinetFolderDownloadEntry();
    let scope: LifecycleScope | undefined;
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await entry.onPageLoad({ scope, url: FILE_CABINET_URL });
      expect(document.querySelectorAll('#nsp-file-cabinet-folder-download')).toHaveLength(1);
    }

    document.querySelector<HTMLButtonElement>('#nsp-file-cabinet-folder-download')?.click();
    await Promise.resolve();
    expect(document.querySelectorAll('#nsp-file-cabinet-folder-download-progress')).toHaveLength(1);
    const progressHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner=file-cabinet-folder-download][data-nsp-overlay-slot=progress]',
    );
    expect(progressHost?.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(progressHost?.getAttribute('data-nsp-overlay-lane')).toBe('bottom-end');
    expect(progressHost?.style.zIndex).toBe('10');
    const progressOverlay = document.querySelector<HTMLElement>(
      '#nsp-file-cabinet-folder-download-progress',
    );
    expect(progressOverlay?.style.position).toBe('');
    expect(progressOverlay?.style.zIndex).toBe('');
    expect(observedSignal?.aborted).toBe(false);

    await scope?.dispose();
    await Promise.resolve();
    expect(observedSignal?.aborted).toBe(true);
    expect(document.querySelector('#nsp-file-cabinet-folder-download')).toBeNull();
    expect(document.querySelector('#nsp-file-cabinet-folder-download-progress')).toBeNull();
    expect(document.querySelector(
      '[data-nsp-overlay-owner=file-cabinet-folder-download][data-nsp-overlay-slot=progress]',
    )).toBeNull();
    await entry.onDisable();
  });

  it('keeps the File Cabinet control in Next content and its progress overlay in the host shell', async () => {
    expect(fileCabinetFolderDownloadManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(fileCabinetFolderDownloadManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
      'overlay-host',
    ]);
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
    const classicFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    classicFrame.src = FILE_CABINET_URL;
    const contentDocument = classicFrame.contentDocument!;
    contentDocument.body.innerHTML = '<div class="uir-page-title">SuiteScripts</div>';
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => reject(new DOMException('aborted', 'AbortError')),
        { once: true },
      );
    })));

    const entry = new FileCabinetFolderDownloadEntry();
    const scope = new LifecycleScope();
    await entry.onPageLoad({
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: FILE_CABINET_URL,
    });

    expect(document.getElementById('nsp-file-cabinet-folder-download')).toBeNull();
    const button = contentDocument.querySelector<HTMLButtonElement>('#nsp-file-cabinet-folder-download');
    expect(button).toBeTruthy();
    button?.click();
    await Promise.resolve();
    expect(contentDocument.getElementById('nsp-file-cabinet-folder-download-progress')).toBeNull();
    expect(document.querySelector(
      '[data-nsp-overlay-owner=file-cabinet-folder-download][data-nsp-overlay-slot=progress]',
    )).toBeTruthy();

    await scope.dispose();
    await entry.onDisable();
  });
});
