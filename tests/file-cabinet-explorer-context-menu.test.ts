// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeContextMenu,
  openContextMenu,
} from '../src/modules/file-cabinet-explorer/components/context-menu';
import { renderFileGridList } from '../src/modules/file-cabinet-explorer/components/file-grid-list';
import type { ExplorerFile, ExplorerFolder, ViewMode } from '../src/modules/file-cabinet-explorer/types';

const folder: ExplorerFolder = { id: '42', name: 'SuiteScripts' };
const file: ExplorerFile = {
  id: '101',
  name: 'script.js',
  folderId: '42',
  size: 12,
  type: 'JAVASCRIPT',
  extension: 'js',
  url: '/core/media/media.nl?id=101',
  lastModified: '2026-09-13',
};

function iframeSurface(): { document: Document; window: typeof window } {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  return { document: frame.contentDocument!, window: frame.contentWindow! as typeof window };
}

function menuOptions(ownerDocument: Document, onOpen = vi.fn()) {
  const anchorElement = ownerDocument.createElement('div');
  ownerDocument.body.append(anchorElement);
  return {
    anchorElement,
    ownerDocument,
    x: 290,
    y: 190,
    item: file,
    isFolder: false,
    onOpen,
    onCopyId: vi.fn(),
    onCopyUrl: vi.fn(),
  };
}

afterEach(() => {
  closeContextMenu();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('File Cabinet Explorer context menu ownership', () => {
  it('mounts, positions and listens only in the owning iframe document and window', () => {
    const owner = iframeSurface();
    Object.defineProperty(owner.window, 'innerWidth', { configurable: true, value: 320 });
    Object.defineProperty(owner.window, 'innerHeight', { configurable: true, value: 220 });
    vi.spyOn(owner.window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 260,
      height: 80,
      left: 290,
      right: 410,
      top: 190,
      width: 120,
      x: 290,
      y: 190,
      toJSON: () => ({}),
    });

    openContextMenu(menuOptions(owner.document));

    const menu = owner.document.querySelector<HTMLElement>('.nsp-fc-context-menu');
    expect(menu).not.toBeNull();
    expect(document.querySelector('.nsp-fc-context-menu')).toBeNull();
    expect(menu?.style.left).toBe('190px');
    expect(menu?.style.top).toBe('130px');
    expect(menu?.querySelectorAll('svg[data-nsp-icon]').length).toBeGreaterThan(0);
    expect(menu?.textContent).not.toMatch(/[↗️✏️⬇️📋🔢🔗]/u);

    window.dispatchEvent(new MouseEvent('click'));
    expect(menu?.isConnected).toBe(true);
    owner.window.dispatchEvent(new owner.window.MouseEvent('click'));
    expect(menu?.isConnected).toBe(false);
  });

  it('supports owner-window keyboard navigation and removes those listeners on close', () => {
    const owner = iframeSurface();
    const removeListener = vi.spyOn(owner.window, 'removeEventListener');
    const onOpen = vi.fn();
    const trigger = owner.document.createElement('button');
    owner.document.body.append(trigger);
    trigger.focus();
    openContextMenu(menuOptions(owner.document, onOpen));
    const items = Array.from(owner.document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(items.length).toBeGreaterThan(1);
    expect(owner.document.activeElement).toBe(items[0]);

    items[0].dispatchEvent(new owner.window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    expect(owner.document.activeElement).toBe(items[1]);
    items[1].dispatchEvent(new owner.window.KeyboardEvent('keydown', { bubbles: true, key: 'Home' }));
    expect(owner.document.activeElement).toBe(items[0]);
    items[0].dispatchEvent(new owner.window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(owner.document.querySelector('.nsp-fc-context-menu')).toBeNull();
    expect(removeListener).toHaveBeenCalledWith('click', expect.any(Function), true);
    expect(removeListener).toHaveBeenCalledWith('contextmenu', expect.any(Function), true);
    expect(removeListener).toHaveBeenCalledWith('pagehide', expect.any(Function));
    expect(removeListener).toHaveBeenCalledWith('keydown', expect.any(Function));

    openContextMenu(menuOptions(owner.document));
    owner.window.dispatchEvent(new owner.window.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(owner.document.querySelector('.nsp-fc-context-menu')).toBeNull();
    expect(owner.document.activeElement).toBe(trigger);
  });

  it('leaves native Tab and outside-click focus movement intact and ignores arrows outside the menu', () => {
    const owner = iframeSurface();
    const trigger = owner.document.createElement('button');
    const field = owner.document.createElement('input');
    owner.document.body.append(trigger, field);
    trigger.focus();
    openContextMenu(menuOptions(owner.document));

    field.focus();
    field.dispatchEvent(new owner.window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    expect(owner.document.activeElement).toBe(field);
    expect(owner.document.querySelector('.nsp-fc-context-menu')).not.toBeNull();

    const tab = new owner.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab' });
    field.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(owner.document.querySelector('.nsp-fc-context-menu')).toBeNull();
    expect(owner.document.activeElement).toBe(field);

    trigger.focus();
    openContextMenu(menuOptions(owner.document));
    field.focus();
    field.dispatchEvent(new owner.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(owner.document.querySelector('.nsp-fc-context-menu')).toBeNull();
    expect(owner.document.activeElement).toBe(field);
  });

  it('closes and releases owner-window listeners when its source element is disposed', async () => {
    const owner = iframeSurface();
    const options = menuOptions(owner.document);
    const removeListener = vi.spyOn(owner.window, 'removeEventListener');
    openContextMenu(options);
    expect(owner.document.querySelector('.nsp-fc-context-menu')).not.toBeNull();

    options.anchorElement.remove();

    await vi.waitFor(() => expect(owner.document.querySelector('.nsp-fc-context-menu')).toBeNull());
    expect(removeListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(owner.document.activeElement).not.toBe(options.anchorElement);
  });

  it.each<ViewMode>(['list', 'grid'])(
    'passes the owning document from %s folder and file call sites',
    (viewMode) => {
      const owner = iframeSurface();
      const container = owner.document.createElement('div');
      owner.document.body.append(container);
      renderFileGridList(container, {
        files: [file],
        subfolders: [folder],
        viewMode,
        sortField: 'name',
        sortDirection: 'asc',
        onSelectFile: vi.fn(),
        onOpenFile: vi.fn(),
        onSelectFolder: vi.fn(),
        onSortChange: vi.fn(),
      });
      const targets = viewMode === 'list'
        ? Array.from(container.querySelectorAll<HTMLElement>('tbody tr'))
        : Array.from(container.querySelectorAll<HTMLElement>('.nsp-fc-grid-card'));
      expect(targets).toHaveLength(2);

      for (const target of targets) {
        target.dispatchEvent(new owner.window.MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 12,
          clientY: 14,
        }));
        expect(owner.document.querySelector('.nsp-fc-context-menu')).not.toBeNull();
        expect(document.querySelector('.nsp-fc-context-menu')).toBeNull();
        closeContextMenu();
      }
    },
  );
});
