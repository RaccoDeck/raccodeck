import type { ExplorerFolder } from '../types';
import { createSvgIcon } from '../../../core/icons/svg-icon';

export interface FolderTreeOptions {
  activeFolderId: string;
  folders: Map<string, ExplorerFolder>;
  rootFolders: ExplorerFolder[];
  onSelectFolder: (folder: ExplorerFolder) => void;
  onSelectRoot?: () => void;
  onExpandFolder?: (folder: ExplorerFolder) => Promise<void> | void;
}

export function renderFolderTree(
  container: HTMLElement,
  options: FolderTreeOptions,
): void {
  container.innerHTML = '';

  const header = document.createElement('div');
  header.style.fontSize = '11px';
  header.style.fontWeight = '600';
  header.style.textTransform = 'uppercase';
  header.style.letterSpacing = '0.5px';
  header.style.padding = '4px 8px 6px';
  header.style.color = 'var(--nsp-fc-muted)';
  header.textContent = 'Folders';
  container.appendChild(header);

  // Top-level root item representing the entire File Cabinet
  const rootItem = document.createElement('div');
  rootItem.className = 'nsp-fc-tree-item nsp-fc-tree-root-item';
  rootItem.dataset.folderId = '';
  if (!options.activeFolderId) {
    rootItem.classList.add('is-active');
  }
  rootItem.style.paddingLeft = '8px';
  rootItem.style.fontWeight = '600';
  rootItem.style.marginBottom = '4px';

  const doc = container.ownerDocument;
  const rootIcon = doc.createElement('span');
  rootIcon.style.marginRight = '4px';
  rootIcon.append(createSvgIcon(doc, 'folder', { size: 14 }));
  rootItem.appendChild(rootIcon);

  const rootLabel = document.createElement('span');
  rootLabel.style.flex = '1';
  rootLabel.style.overflow = 'hidden';
  rootLabel.style.textOverflow = 'ellipsis';
  rootLabel.style.whiteSpace = 'nowrap';
  rootLabel.textContent = 'File Cabinet';
  rootItem.appendChild(rootLabel);

  rootItem.addEventListener('click', () => {
    options.onSelectRoot?.();
  });
  container.appendChild(rootItem);

  const rootList = document.createElement('div');
  rootList.className = 'nsp-fc-tree-roots';

  const renderItem = (folder: ExplorerFolder, depth = 1): HTMLElement => {
    const wrapper = document.createElement('div');
    wrapper.className = 'nsp-fc-tree-node';

    const item = document.createElement('div');
    item.className = 'nsp-fc-tree-item';
    item.dataset.folderId = folder.id;
    if (folder.id === options.activeFolderId) {
      item.classList.add('is-active');
    }
    item.style.paddingLeft = `${depth * 14 + 8}px`;

    const children = (folder.children ?? []).filter((child) => child.id !== folder.id);
    const hasChildren = folder.hasChildren ?? (children.length > 0);

    const icon = doc.createElement('span');
    icon.style.marginRight = '4px';
    const updateIcon = (): void => {
      icon.replaceChildren(createSvgIcon(doc, folder.id === '-15' ? 'file-code' : 'folder', { size: 14 }));
    };
    updateIcon();

    const expander = doc.createElement('span');
    expander.className = 'nsp-fc-tree-expander';
    if (hasChildren) {
      expander.append(createSvgIcon(doc, 'chevron-right', { size: 12 }));
      if (folder.isExpanded) {
        expander.classList.add('is-expanded');
      }
      expander.addEventListener('click', async (e) => {
        e.stopPropagation();
        folder.isExpanded = !folder.isExpanded;
        updateIcon();
        if (folder.isExpanded) {
          expander.classList.add('is-expanded');
          if ((!folder.children || folder.children.length === 0) && options.onExpandFolder) {
            await options.onExpandFolder(folder);
            return;
          }
          childContainer.style.display = 'block';
        } else {
          expander.classList.remove('is-expanded');
          childContainer.style.display = 'none';
        }
      });
    } else {
      expander.style.visibility = 'hidden';
    }
    item.appendChild(expander);
    item.appendChild(icon);

    const label = document.createElement('span');
    label.style.flex = '1';
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    label.style.whiteSpace = 'nowrap';
    label.textContent = folder.name;
    item.appendChild(label);

    item.addEventListener('click', () => {
      options.onSelectFolder(folder);
    });

    wrapper.appendChild(item);

    const childContainer = document.createElement('div');
    childContainer.className = 'nsp-fc-tree-children';
    childContainer.style.display = folder.isExpanded ? 'block' : 'none';

    if (children.length > 0) {
      for (const child of children) {
        childContainer.appendChild(renderItem(child, depth + 1));
      }
    }
    wrapper.appendChild(childContainer);

    return wrapper;
  };

  for (const root of options.rootFolders) {
    rootList.appendChild(renderItem(root, 1));
  }

  container.appendChild(rootList);
}
