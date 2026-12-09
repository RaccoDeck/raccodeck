// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import dragDropEntry from '../src/modules/file-cabinet-drag-drop/module.entry';
import { fileCabinetDragDropManifest } from '../src/modules/file-cabinet-drag-drop/module.manifest';
import { LifecycleScope } from '../src/core/lifecycle-scope';

const FILE_CABINET_URL =
  'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
const LOOKALIKE_FILE_CABINET_URL =
  'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl/child?folder=42';
const DRAG_EVENT_TYPES = ['dragenter', 'dragleave'];

function previewHost(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-nsp-overlay-owner=file-cabinet-drag-drop][data-nsp-overlay-slot=drop-zone]',
  );
}

function previewZone(): HTMLElement | null {
  return previewHost()?.shadowRoot?.querySelector<HTMLElement>('#pt-file-cabinet-drop-zone') ?? null;
}

function fileDragEvent(type: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { files: { length: 0, item: () => null }, items: [{ kind: 'file' }], types: ['Files'] },
  });
  return event;
}

function dropEvent(files: readonly File[]): Event {
  const list = {
    length: files.length,
    item: (index: number) => files[index] ?? null,
    ...Object.fromEntries(files.map((file, index) => [index, file])),
  } as unknown as FileList;
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { files: list, items: files.map(() => ({ kind: 'file' })), types: ['Files'] },
  });
  return event;
}

function dragListenerTypes(
  spy: { mock: { calls: readonly (readonly unknown[])[] } },
): string[] {
  return spy.mock.calls
    .map((call) => String(call[0]))
    .filter((type) => DRAG_EVENT_TYPES.includes(type));
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FILE_CABINET_URL);
});

afterEach(async () => {
  await dragDropEntry.onDisable?.({ url: FILE_CABINET_URL });
  window.history.replaceState({}, '', '/');
  vi.restoreAllMocks();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('File Cabinet Drag & Drop overlay', () => {
  it('remounts from its enabled lifetime after history navigation without a page-load hook', async () => {
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: FILE_CABINET_URL });
    const oldHost = previewHost();
    expect(oldHost).not.toBeNull();

    const nextUrl = FILE_CABINET_URL.replace('folder=42', 'folder=43');
    window.history.replaceState({}, '', nextUrl);
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => {
      expect(previewHost()).not.toBeNull();
      expect(previewHost()).not.toBe(oldHost);
    });
    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(previewHost()?.hidden).toBe(false);

    await scope.dispose();
    window.history.replaceState({}, '', FILE_CABINET_URL);
    document.body.append(document.createElement('div'));
    await Promise.resolve();
    expect(previewHost()).toBeNull();
  });

  it('stays singleton across same-route signals and remounts after exact route exit and return', async () => {
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: FILE_CABINET_URL });
    const first = previewHost();
    window.history.replaceState({}, '', FILE_CABINET_URL);
    document.body.append(document.createElement('div'));
    await Promise.resolve();
    expect(previewHost()).toBe(first);

    window.history.replaceState({}, '', 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=1');
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => expect(previewHost()).toBeNull());
    window.history.replaceState({}, '', FILE_CABINET_URL);
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => expect(previewHost()).not.toBeNull());
    await dragDropEntry.onAction?.({ scope, url: FILE_CABINET_URL });
    expect(previewHost()?.hidden).toBe(false);
  });

  it('reconciles an observable embedded File Cabinet document replacement', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const originalFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    originalFrame.src = FILE_CABINET_URL;
    originalFrame.contentDocument!.body.innerHTML = '<div class="uir-page-title">File Cabinet</div>';
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: FILE_CABINET_URL,
    });
    const oldHost = previewHost();
    const replacement = document.createElement('iframe');
    replacement.id = 'classicIframe';
    originalFrame.replaceWith(replacement);
    const replacementUrl = FILE_CABINET_URL.replace('folder=42', 'folder=43');
    Object.defineProperty(replacement.contentDocument!, 'location', {
      configurable: true,
      value: { href: replacementUrl },
    });
    replacement.contentDocument!.body.innerHTML = '<div class="uir-page-title">File Cabinet 43</div>';
    replacement.dispatchEvent(new Event('load', { bubbles: true }));
    await vi.waitFor(() => {
      expect(previewHost()).not.toBeNull();
      expect(previewHost()).not.toBe(oldHost);
    });
    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(previewHost()?.hidden).toBe(false);
  });

  it('remounts after silent history navigation in the current embedded document', async () => {
    const nextShellUrl = 'https://td3050000.app.netsuite.com/next/file-cabinet';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(nextShellUrl);
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const frameWindow = frame.contentWindow!;
    expect(frameWindow.history).not.toBe(window.history);
    const frameLocation = { href: FILE_CABINET_URL };
    Object.defineProperty(frame.contentDocument!, 'location', { configurable: true, value: frameLocation });
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: nextShellUrl });
    const oldHost = previewHost();
    expect(oldHost).not.toBeNull();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(previewHost()).toBe(oldHost);

    frameLocation.href = FILE_CABINET_URL.replace('folder=42', 'folder=43');
    frameWindow.history.replaceState({}, '', '');
    await vi.waitFor(() => {
      expect(previewHost()).not.toBeNull();
      expect(previewHost()).not.toBe(oldHost);
    });
    frameWindow.dispatchEvent(fileDragEvent('dragenter'));
    expect(previewHost()?.hidden).toBe(false);
  });

  it('rewatches a new embedded document that keeps the same iframe window', async () => {
    const nextShellUrl = 'https://td3050000.app.netsuite.com/next/file-cabinet';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(nextShellUrl);
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const frameWindow = frame.contentWindow!;
    const firstDocument = frame.contentDocument!;
    Object.defineProperty(firstDocument, 'location', {
      configurable: true,
      value: { href: FILE_CABINET_URL },
    });
    let currentDocument = firstDocument;
    Object.defineProperty(frame, 'contentDocument', {
      configurable: true,
      get: () => currentDocument,
    });
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: nextShellUrl });
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    const secondDocument = document.implementation.createHTMLDocument('File Cabinet 43');
    const secondLocation = { href: FILE_CABINET_URL.replace('folder=42', 'folder=43') };
    Object.defineProperty(secondDocument, 'defaultView', { configurable: true, value: frameWindow });
    Object.defineProperty(secondDocument, 'location', { configurable: true, value: secondLocation });
    currentDocument = secondDocument;
    frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(previewHost()).not.toBeNull());
    const afterDocumentLoad = previewHost();

    secondLocation.href = FILE_CABINET_URL.replace('folder=42', 'folder=44');
    frameWindow.history.replaceState({}, '', '');
    await vi.waitFor(() => {
      expect(previewHost()).not.toBeNull();
      expect(previewHost()).not.toBe(afterDocumentLoad);
    });
  });

  it('declares a host overlay contract and stays in the Next shell', async () => {
    expect(fileCabinetDragDropManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(fileCabinetDragDropManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'overlay-host',
    ]);
    const nextShellUrl = 'https://td3050000.app.netsuite.com/next/file-cabinet';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(nextShellUrl);
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    Object.defineProperty(contentDocument, 'location', {
      configurable: true,
      value: { href: FILE_CABINET_URL },
    });

    await dragDropEntry.onEnable?.({
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: nextShellUrl,
    });

    const host = document.querySelector<HTMLElement>('[data-nsp-overlay-owner="file-cabinet-drag-drop"]');
    expect(host).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="file-cabinet-drag-drop"]')).toBeNull();
    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(host?.hidden).toBe(false);
    document.querySelector('#classicIframe')?.remove();
    await vi.waitFor(() => expect(previewHost()).toBeNull());
  });

  it('requires an observable NetSuite document and follows the parent scope lifetime', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FILE_CABINET_URL);
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: FILE_CABINET_URL });
    expect(previewHost()).not.toBeNull();
    await scope.dispose();
    expect(previewHost()).toBeNull();
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('about:blank');
    await dragDropEntry.onEnable?.({ url: FILE_CABINET_URL });
    expect(previewHost()).toBeNull();
  });

  it('uses the context URL, stays singleton, and cleans then remounts on exact navigation', async () => {
    const addListener = vi.spyOn(window, 'addEventListener');

    await dragDropEntry.onEnable?.({ url: FILE_CABINET_URL });
    const firstDropZone = previewZone();
    const firstOverlayHost = previewHost();

    expect(firstDropZone).not.toBeNull();
    expect(firstOverlayHost?.getAttribute('data-nsp-overlay-layer')).toBe('overlay');
    expect(firstOverlayHost?.getAttribute('data-nsp-overlay-lane')).toBe('free');
    expect(firstOverlayHost?.style.zIndex).toBe('20');
    expect(firstDropZone?.getRootNode()).toBe(firstOverlayHost?.shadowRoot);
    expect(firstDropZone?.style.zIndex).toBe('');
    expect(dragListenerTypes(addListener)).toEqual(DRAG_EVENT_TYPES);

    await dragDropEntry.onPageLoad?.({ url: FILE_CABINET_URL });
    expect(previewZone()).toBe(firstDropZone);
    expect(document.querySelectorAll(
      '[data-nsp-overlay-owner=file-cabinet-drag-drop][data-nsp-overlay-slot=drop-zone]',
    )).toHaveLength(1);
    expect(dragListenerTypes(addListener)).toEqual(DRAG_EVENT_TYPES);

    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(firstOverlayHost?.hidden).toBe(false);

    window.history.replaceState({}, '', LOOKALIKE_FILE_CABINET_URL);
    await dragDropEntry.onPageLoad?.({ url: LOOKALIKE_FILE_CABINET_URL });
    expect(previewZone()).toBeNull();
    expect(document.querySelector(
      '[data-nsp-overlay-owner=file-cabinet-drag-drop][data-nsp-overlay-slot=drop-zone]',
    )).toBeNull();
    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(previewHost()).toBeNull();

    window.history.replaceState({}, '', FILE_CABINET_URL);
    await dragDropEntry.onPageLoad?.({ url: FILE_CABINET_URL });
    const secondDropZone = previewZone();
    expect(secondDropZone).not.toBeNull();
    expect(secondDropZone).not.toBe(firstDropZone);
    expect(dragListenerTypes(addListener)).toEqual([
      ...DRAG_EVENT_TYPES,
      ...DRAG_EVENT_TYPES,
    ]);

    await dragDropEntry.onDisable?.({ url: FILE_CABINET_URL });
    expect(previewZone()).toBeNull();
    expect(document.querySelector(
      '[data-nsp-overlay-owner=file-cabinet-drag-drop][data-nsp-overlay-slot=drop-zone]',
    )).toBeNull();
  });

  it('previews at most 100 FileList entries, clears the chooser, and never delegates a native upload', async () => {
    const nativeClick = vi.fn();
    document.body.innerHTML = '<form><input id="native-upload" type="file"></form>';
    document.getElementById('native-upload')!.addEventListener('click', nativeClick);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await dragDropEntry.onEnable?.({ url: FILE_CABINET_URL });
    const host = previewHost()!;
    const shadow = host.shadowRoot!;
    const zone = previewZone()!;
    const files = Array.from({ length: 105 }, (_, index) => new File(
      [String(index)],
      `file-${index}.txt`,
      { type: 'text/plain' },
    ));

    const event = dropEvent(files);
    zone.dispatchEvent(event);
    const chooser = shadow.querySelector<HTMLInputElement>('[data-testid="file-drop-choose"]')!;
    expect(event.defaultPrevented).toBe(true);
    expect(shadow.querySelectorAll('tbody tr')).toHaveLength(100);
    expect(shadow.querySelector('[data-testid="file-drop-status"]')?.textContent).toContain('100');
    expect(shadow.querySelector('[data-testid="file-drop-status"]')?.textContent).toContain('5');
    expect(chooser.value).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(nativeClick).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();

    shadow.querySelector<HTMLButtonElement>('[data-testid="file-drop-clear"]')!.click();
    expect(shadow.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(host.hidden).toBe(false);

    const nativeDrop = dropEvent([new File(['native'], 'native.txt')]);
    document.getElementById('native-upload')!.dispatchEvent(nativeDrop);
    expect(nativeDrop.defaultPrevented).toBe(false);

    await dragDropEntry.onDisable?.({ url: FILE_CABINET_URL });
    expect(previewHost()).toBeNull();
    await dragDropEntry.onEnable?.({ url: FILE_CABINET_URL });
    expect(previewHost()).not.toBeNull();
    expect(previewHost()?.shadowRoot?.querySelectorAll('tbody tr')).toHaveLength(0);
  });

  it('does not unhide preview host on dragenter when filing-cabinet-upload is active', async () => {
    const scope = new LifecycleScope();
    await dragDropEntry.onEnable?.({ scope, url: FILE_CABINET_URL });
    expect(previewHost()?.hidden).toBe(true);

    const uploadZone = document.createElement('div');
    uploadZone.id = 'filing-cabinet-drop-zone';
    document.body.appendChild(uploadZone);

    window.dispatchEvent(fileDragEvent('dragenter'));
    expect(previewHost()?.hidden).toBe(true);

    uploadZone.remove();
    await scope.dispose();
  });
});
