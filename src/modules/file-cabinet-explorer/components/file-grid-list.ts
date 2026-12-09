import type { ExplorerFile, ExplorerFolder, SortDirection, SortField, ViewMode } from '../types';
import { formatFileSize } from './file-inspector';
import { openContextMenu } from './context-menu';
import { createSvgIcon } from '../../../core/icons/svg-icon';
import type { IconName } from '../../../core/icons/icon-registry';

export interface FileGridListOptions {
  files: ExplorerFile[];
  subfolders: ExplorerFolder[];
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  selectedFileId?: string;
  searchQuery?: string;
  fullFolderPath?: string;
  onSelectFile: (file: ExplorerFile) => void;
  onOpenFile: (file: ExplorerFile) => void;
  onSelectFolder: (folder: ExplorerFolder) => void;
  onSortChange: (field: SortField) => void;
  onEditScript?: (file: ExplorerFile) => void;
  onDownloadFile?: (file: ExplorerFile) => void;
}

function getFileIcon(ext: string): IconName {
  const clean = ext.toLowerCase();
  if (['js', 'ts', 'ssp', 'ss'].includes(clean)) return 'file-code';
  if (['json', 'xml', 'yaml', 'yml'].includes(clean)) return 'settings';
  if (['png', 'jpg', 'jpeg', 'svg', 'gif'].includes(clean)) return 'eye';
  if (clean === 'pdf') return 'book-open';
  if (['zip', 'gz', 'tar'].includes(clean)) return 'package';
  return 'file-search';
}

export function renderFileGridList(
  container: HTMLElement,
  options: FileGridListOptions,
): void {
  container.innerHTML = '';
  const ownerDocument = container.ownerDocument;
  // Names stay literal in every view, including native names containing markup.
  const namedCell = (parent: HTMLElement, name: string, icon: IconName, folder = false): void => {
    const svg = createSvgIcon(ownerDocument, icon);
    svg.style.marginRight = '6px';
    const label = ownerDocument.createElement(folder ? 'strong' : 'span');
    label.textContent = name;
    if (folder) label.style.color = 'var(--nsp-fc-text)';
    parent.append(svg, label);
  };
  const gridContent = (card: HTMLElement, name: string, icon: IconName, size: string, folder = false): void => {
    const iconNode = ownerDocument.createElement('div');
    iconNode.className = 'nsp-fc-grid-icon';
    iconNode.append(createSvgIcon(ownerDocument, icon, { size: 32 }));
    const label = ownerDocument.createElement('div');
    label.className = 'nsp-fc-grid-name';
    label.textContent = name;
    if (folder) label.style.fontWeight = '600';
    const detail = ownerDocument.createElement('div');
    detail.className = 'nsp-fc-grid-size';
    detail.textContent = size;
    card.append(iconNode, label, detail);
  };
  const ownerWindow = ownerDocument.defaultView;
  const copyText = (value: string): void => {
    void ownerWindow?.navigator.clipboard?.writeText(value);
  };
  const folderUrl = (folderId: string): string => {
    if (!ownerWindow) return '';
    return new URL(
      `/app/common/media/mediaitemfolders.nl?folder=${encodeURIComponent(folderId)}`,
      ownerWindow.location.href,
    ).href;
  };

  const filteredSubfolders = options.subfolders.filter((f) => {
    if (!options.searchQuery) return true;
    return f.name.toLowerCase().includes(options.searchQuery.toLowerCase());
  });

  const filteredFiles = options.files.filter((f) => {
    if (!options.searchQuery) return true;
    return f.name.toLowerCase().includes(options.searchQuery.toLowerCase());
  });

  if (filteredSubfolders.length === 0 && filteredFiles.length === 0) {
    const emptyState = ownerDocument.createElement('div');
    emptyState.style.padding = '60px 20px';
    emptyState.style.textAlign = 'center';
    emptyState.style.color = 'var(--nsp-fc-muted)';
    emptyState.innerHTML = `
      <div class="nsp-fc-empty-icon" style="margin-bottom: 8px;"></div>
      <div style="font-weight: 500; font-size: 14px;">${options.searchQuery ? 'No matching items found' : 'This folder is empty'}</div>
      <div style="font-size: 12px; margin-top: 4px;">Drag and drop files here to upload.</div>
    `;
    emptyState.querySelector('.nsp-fc-empty-icon')?.append(createSvgIcon(ownerDocument, 'folder', { size: 36 }));
    container.appendChild(emptyState);
    return;
  }

  if (options.viewMode === 'list') {
    // List / Table View
    const table = ownerDocument.createElement('table');
    table.className = 'nsp-fc-table';

    const thead = ownerDocument.createElement('thead');
    const headerRow = ownerDocument.createElement('tr');

    const createHeaderCell = (label: string, field: SortField) => {
      const th = ownerDocument.createElement('th');
      const isCurrentSort = options.sortField === field;
      th.scope = 'col';
      th.textContent = label;
      if (isCurrentSort) {
        const arrow = createSvgIcon(ownerDocument, 'chevron-down', { size: 12 });
        if (options.sortDirection === 'asc') arrow.style.transform = 'rotate(180deg)';
        th.append(arrow);
        th.setAttribute('aria-sort', options.sortDirection === 'asc' ? 'ascending' : 'descending');
      }
      th.addEventListener('click', () => options.onSortChange(field));
      return th;
    };

    headerRow.appendChild(createHeaderCell('Name', 'name'));
    headerRow.appendChild(createHeaderCell('Type', 'type'));
    headerRow.appendChild(createHeaderCell('Size', 'size'));
    headerRow.appendChild(createHeaderCell('Modified', 'lastModified'));
    headerRow.appendChild(createHeaderCell('ID', 'id'));
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = ownerDocument.createElement('tbody');

    // Render Subfolders
    for (const folder of filteredSubfolders) {
      const tr = ownerDocument.createElement('tr');
      tr.className = 'nsp-fc-row';

      const tdName = ownerDocument.createElement('td');
      namedCell(tdName, folder.name, 'folder', true);
      tdName.style.cursor = 'pointer';
      tdName.title = `Open ${folder.name}`;
      tdName.addEventListener('click', (e) => {
        e.stopPropagation();
        options.onSelectFolder(folder);
      });
      tr.appendChild(tdName);

      const tdType = ownerDocument.createElement('td');
      tdType.style.color = 'var(--nsp-fc-muted)';
      tdType.textContent = 'Folder';
      tr.appendChild(tdType);

      const tdSize = ownerDocument.createElement('td');
      tdSize.style.color = 'var(--nsp-fc-muted)';
      tdSize.textContent = '—';
      tr.appendChild(tdSize);

      const tdDate = ownerDocument.createElement('td');
      tdDate.style.color = 'var(--nsp-fc-muted)';
      tdDate.textContent = folder.lastModified || '—';
      tr.appendChild(tdDate);

      const tdId = ownerDocument.createElement('td');
      tdId.style.color = 'var(--nsp-fc-muted)';
      tdId.textContent = `#${folder.id}`;
      tr.appendChild(tdId);

      tr.addEventListener('click', () => {
        tbody.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
      });

      tr.addEventListener('dblclick', () => {
        options.onSelectFolder(folder);
      });

      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openContextMenu({
          anchorElement: tr,
          ownerDocument,
          x: e.clientX,
          y: e.clientY,
          item: folder,
          isFolder: true,
          onOpen: () => options.onSelectFolder(folder),
          onCopyId: () => copyText(folder.id),
          onCopyUrl: () => copyText(folderUrl(folder.id)),
        });
      });

      tbody.appendChild(tr);
    }

    // Render Files
    for (const file of filteredFiles) {
      const tr = ownerDocument.createElement('tr');
      tr.className = 'nsp-fc-row';
      if (file.id === options.selectedFileId) {
        tr.classList.add('is-selected');
      }

      const tdName = ownerDocument.createElement('td');
      namedCell(tdName, file.name, getFileIcon(file.extension));
      tr.appendChild(tdName);

      const tdType = ownerDocument.createElement('td');
      tdType.style.color = 'var(--nsp-fc-muted)';
      tdType.textContent = file.type || file.extension.toUpperCase() || 'File';
      tr.appendChild(tdType);

      const tdSize = ownerDocument.createElement('td');
      tdSize.textContent = formatFileSize(file.size);
      tr.appendChild(tdSize);

      const tdDate = ownerDocument.createElement('td');
      tdDate.style.color = 'var(--nsp-fc-muted)';
      tdDate.textContent = file.lastModified || '—';
      tr.appendChild(tdDate);

      const tdId = ownerDocument.createElement('td');
      tdId.style.color = 'var(--nsp-fc-muted)';
      tdId.textContent = `#${file.id}`;
      tr.appendChild(tdId);

      tr.addEventListener('click', () => {
        tbody.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
        tr.classList.add('is-selected');
        options.onSelectFile(file);
      });

      tr.addEventListener('dblclick', () => {
        options.onOpenFile(file);
      });

      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const suiteScriptPath = options.fullFolderPath ? `${options.fullFolderPath}/${file.name}` : undefined;
        openContextMenu({
          anchorElement: tr,
          ownerDocument,
          x: e.clientX,
          y: e.clientY,
          item: file,
          isFolder: false,
          fullPath: suiteScriptPath,
          onOpen: () => options.onOpenFile(file),
          onEditScript: ['js', 'ts', 'ssp', 'ss'].includes(file.extension.toLowerCase())
            ? () => options.onEditScript?.(file)
            : undefined,
          onDownload: () => options.onDownloadFile?.(file),
          onCopyPath: suiteScriptPath ? () => copyText(suiteScriptPath) : undefined,
          onCopyId: () => copyText(file.id),
          onCopyUrl: () => copyText(file.url),
        });
      });

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    container.appendChild(table);
  } else {
    // Grid View
    const grid = ownerDocument.createElement('div');
    grid.className = 'nsp-fc-grid';

    // Subfolders in Grid
    for (const folder of filteredSubfolders) {
      const card = ownerDocument.createElement('div');
      card.className = 'nsp-fc-grid-card';
      card.title = `${folder.name} (Folder #${folder.id})`;

      gridContent(card, folder.name, 'folder', 'Folder', true);

      card.addEventListener('click', () => {
        grid.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
        card.classList.add('is-selected');
      });

      card.addEventListener('dblclick', () => {
        options.onSelectFolder(folder);
      });

      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openContextMenu({
          anchorElement: card,
          ownerDocument,
          x: e.clientX,
          y: e.clientY,
          item: folder,
          isFolder: true,
          onOpen: () => options.onSelectFolder(folder),
          onCopyId: () => copyText(folder.id),
          onCopyUrl: () => copyText(folderUrl(folder.id)),
        });
      });

      grid.appendChild(card);
    }

    // Files in Grid
    for (const file of filteredFiles) {
      const card = ownerDocument.createElement('div');
      card.className = 'nsp-fc-grid-card';
      if (file.id === options.selectedFileId) {
        card.classList.add('is-selected');
      }
      card.title = `${file.name} (${formatFileSize(file.size)})`;

      gridContent(card, file.name, getFileIcon(file.extension), formatFileSize(file.size));

      card.addEventListener('click', () => {
        grid.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
        card.classList.add('is-selected');
        options.onSelectFile(file);
      });

      card.addEventListener('dblclick', () => {
        options.onOpenFile(file);
      });

      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const suiteScriptPath = options.fullFolderPath ? `${options.fullFolderPath}/${file.name}` : undefined;
        openContextMenu({
          anchorElement: card,
          ownerDocument,
          x: e.clientX,
          y: e.clientY,
          item: file,
          isFolder: false,
          fullPath: suiteScriptPath,
          onOpen: () => options.onOpenFile(file),
          onEditScript: ['js', 'ts', 'ssp', 'ss'].includes(file.extension.toLowerCase())
            ? () => options.onEditScript?.(file)
            : undefined,
          onDownload: () => options.onDownloadFile?.(file),
          onCopyPath: suiteScriptPath ? () => copyText(suiteScriptPath) : undefined,
          onCopyId: () => copyText(file.id),
          onCopyUrl: () => copyText(file.url),
        });
      });

      grid.appendChild(card);
    }

    container.appendChild(grid);
  }
}
