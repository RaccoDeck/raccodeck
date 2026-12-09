import type { ExplorerFile, ExplorerFolder } from '../types';
import { createSvgIcon } from '../../../core/icons/svg-icon';
import type { IconName } from '../../../core/icons/icon-registry';

export interface ContextMenuOptions {
  anchorElement: Element;
  ownerDocument: Document;
  x: number;
  y: number;
  item: ExplorerFile | ExplorerFolder;
  isFolder: boolean;
  fullPath?: string;
  onOpen: () => void;
  onEditScript?: () => void;
  onDownload?: () => void;
  onCopyPath?: () => void;
  onCopyId: () => void;
  onCopyUrl: () => void;
}

let activeMenu: HTMLElement | null = null;
let cleanupListeners: (() => void) | null = null;
let restoreFocus: (() => void) | null = null;

export function closeContextMenu(options: { restoreFocus?: boolean } = {}): void {
  if (cleanupListeners) {
    cleanupListeners();
    cleanupListeners = null;
  }
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
  if (options.restoreFocus) restoreFocus?.();
  restoreFocus = null;
}

export function openContextMenu(options: ContextMenuOptions): void {
  closeContextMenu();
  const ownerDocument = options.ownerDocument;
  const ownerWindow = ownerDocument.defaultView;
  if (!ownerWindow || !ownerDocument.body) return;
  const previouslyFocused = ownerDocument.activeElement as HTMLElement | null;

  const menu = ownerDocument.createElement('div');
  menu.className = 'nsp-fc-context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'File Cabinet actions');
  menu.style.left = `${options.x}px`;
  menu.style.top = `${options.y}px`;
  menu.style.backgroundColor = '#ffffff';

  const items: HTMLElement[] = [];
  const addAction = (label: string, icon: IconName, onClick: () => void) => {
    const row = ownerDocument.createElement('div');
    row.className = 'nsp-fc-menu-item';
    row.setAttribute('role', 'menuitem');
    row.tabIndex = -1;
    const iconSlot = ownerDocument.createElement('span');
    iconSlot.style.cssText = 'width:20px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;';
    iconSlot.append(createSvgIcon(ownerDocument, icon, { size: 14 }));
    const text = ownerDocument.createElement('span');
    text.textContent = label;
    row.append(iconSlot, text);
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      closeContextMenu({ restoreFocus: true });
      onClick();
    });
    menu.appendChild(row);
    items.push(row);
  };

  const addSeparator = () => {
    const sep = ownerDocument.createElement('div');
    sep.className = 'nsp-fc-menu-sep';
    sep.setAttribute('role', 'separator');
    menu.appendChild(sep);
  };

  // Open action
  addAction(options.isFolder ? 'Open Folder' : 'Open in New Tab', 'external-link', options.onOpen);

  if (!options.isFolder && options.onEditScript) {
    addAction('Edit in Script Editor', 'edit', options.onEditScript);
  }

  if (!options.isFolder && options.onDownload) {
    addAction('Download', 'download', options.onDownload);
  }

  addSeparator();

  if (options.onCopyPath) {
    addAction('Copy SuiteScript Path', 'copy', options.onCopyPath);
  }

  addAction(`Copy ID (#${options.item.id})`, 'badge', options.onCopyId);
  addAction('Copy URL', 'link', options.onCopyUrl);

  ownerDocument.body.appendChild(menu);
  activeMenu = menu;
  restoreFocus = () => {
    if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
  };

  // Reposition if off screen
  const rect = menu.getBoundingClientRect();
  if (rect.right > ownerWindow.innerWidth) {
    menu.style.left = `${Math.max(10, ownerWindow.innerWidth - rect.width - 10)}px`;
  }
  if (rect.bottom > ownerWindow.innerHeight) {
    menu.style.top = `${Math.max(10, ownerWindow.innerHeight - rect.height - 10)}px`;
  }

  const handleOutsideClick = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) {
      closeContextMenu();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeContextMenu({ restoreFocus: true });
      return;
    }
    if (e.key === 'Tab') {
      closeContextMenu();
      return;
    }
    const currentIndex = items.indexOf(ownerDocument.activeElement as HTMLElement);
    if (currentIndex < 0) return;
    let nextIndex: number | undefined;
    if (e.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
    if (e.key === 'ArrowUp') nextIndex = currentIndex === 0 ? items.length - 1 : currentIndex - 1;
    if (e.key === 'Home') nextIndex = 0;
    if (e.key === 'End') nextIndex = items.length - 1;
    if (nextIndex !== undefined) {
      e.preventDefault();
      items[nextIndex]?.focus();
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && currentIndex >= 0) {
      e.preventDefault();
      items[currentIndex]?.click();
    }
  };

  ownerWindow.addEventListener('click', handleOutsideClick, true);
  ownerWindow.addEventListener('contextmenu', handleOutsideClick, true);
  const handlePageHide = () => closeContextMenu();
  ownerWindow.addEventListener('pagehide', handlePageHide);
  const observer = new ownerWindow.MutationObserver(() => {
    if (!options.anchorElement.isConnected) closeContextMenu();
  });
  observer.observe(ownerDocument, { childList: true, subtree: true });

  cleanupListeners = () => {
    observer.disconnect();
    ownerWindow.removeEventListener('click', handleOutsideClick, true);
    ownerWindow.removeEventListener('contextmenu', handleOutsideClick, true);
    ownerWindow.removeEventListener('pagehide', handlePageHide);
    ownerWindow.removeEventListener('keydown', handleKeyDown);
  };

  // Close context menu when Escape key is pressed (non-capture)
  ownerWindow.addEventListener('keydown', handleKeyDown);
  items[0]?.focus({ preventScroll: true });
}
