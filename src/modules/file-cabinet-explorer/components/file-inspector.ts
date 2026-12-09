import type { ExplorerFile } from '../types';

export interface FileInspectorOptions {
  file?: ExplorerFile;
  fullPath?: string;
  onClose: () => void;
  onOpenInNewTab: (file: ExplorerFile) => void;
  onEditScript?: (file: ExplorerFile) => void;
  onDownload?: (file: ExplorerFile) => void;
}

export function formatFileSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const size = bytes / Math.pow(1024, i);
  return `${size.toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

export function renderFileInspector(
  container: HTMLElement,
  options: FileInspectorOptions,
): void {
  container.innerHTML = '';

  const topHeader = document.createElement('div');
  topHeader.style.display = 'flex';
  topHeader.style.alignItems = 'center';
  topHeader.style.justifyContent = 'space-between';

  const title = document.createElement('strong');
  title.style.fontSize = '12px';
  title.style.textTransform = 'uppercase';
  title.style.letterSpacing = '0.5px';
  title.style.color = 'var(--nsp-fc-muted)';
  title.textContent = 'Inspector';
  topHeader.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'nsp-fc-btn nsp-fc-btn-icon';
  closeBtn.innerHTML = '✕';
  closeBtn.title = 'Close inspector';
  closeBtn.addEventListener('click', options.onClose);
  topHeader.appendChild(closeBtn);

  container.appendChild(topHeader);

  if (!options.file) {
    const emptyMsg = document.createElement('p');
    emptyMsg.style.color = 'var(--nsp-fc-muted)';
    emptyMsg.style.textAlign = 'center';
    emptyMsg.style.marginTop = '40px';
    emptyMsg.textContent = 'Select a file to view details and preview.';
    container.appendChild(emptyMsg);
    return;
  }

  const file = options.file;

  // File Icon & Title
  const fileHeader = document.createElement('div');
  fileHeader.style.display = 'flex';
  fileHeader.style.flexDirection = 'column';
  fileHeader.style.alignItems = 'center';
  fileHeader.style.textAlign = 'center';
  fileHeader.style.gap = '6px';
  fileHeader.style.padding = '8px 0';

  const bigIcon = document.createElement('div');
  bigIcon.style.fontSize = '40px';
  const ext = file.extension.toLowerCase();
  if (['js', 'ts', 'ssp', 'ss'].includes(ext)) bigIcon.textContent = '📜';
  else if (['json', 'xml', 'yaml', 'yml'].includes(ext)) bigIcon.textContent = '⚙️';
  else if (['png', 'jpg', 'jpeg', 'svg', 'gif'].includes(ext)) bigIcon.textContent = '🖼️';
  else if (['pdf'].includes(ext)) bigIcon.textContent = '📕';
  else if (['zip', 'gz', 'tar'].includes(ext)) bigIcon.textContent = '📦';
  else bigIcon.textContent = '📄';
  fileHeader.appendChild(bigIcon);

  const fileName = document.createElement('div');
  fileName.style.fontWeight = '600';
  fileName.style.fontSize = '14px';
  fileName.style.wordBreak = 'break-word';
  fileName.textContent = file.name;
  fileHeader.appendChild(fileName);

  container.appendChild(fileHeader);

  // Quick Action Buttons
  const actionGroup = document.createElement('div');
  actionGroup.style.display = 'flex';
  actionGroup.style.flexWrap = 'wrap';
  actionGroup.style.gap = '6px';
  actionGroup.style.justifyContent = 'center';

  const openBtn = document.createElement('button');
  openBtn.className = 'nsp-fc-btn';
  openBtn.innerHTML = '↗️ Open';
  openBtn.addEventListener('click', () => options.onOpenInNewTab(file));
  actionGroup.appendChild(openBtn);

  if (['js', 'ts', 'ss', 'ssp', 'html', 'css', 'json', 'xml', 'txt'].includes(ext) && options.onEditScript) {
    const editBtn = document.createElement('button');
    editBtn.className = 'nsp-fc-btn is-primary';
    editBtn.innerHTML = '✏️ Edit Script';
    editBtn.addEventListener('click', () => options.onEditScript?.(file));
    actionGroup.appendChild(editBtn);
  }

  if (options.onDownload) {
    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'nsp-fc-btn';
    downloadBtn.innerHTML = '⬇️ Download';
    downloadBtn.addEventListener('click', () => options.onDownload?.(file));
    actionGroup.appendChild(downloadBtn);
  }

  container.appendChild(actionGroup);

  // Metadata Details List
  const metaSection = document.createElement('div');
  metaSection.style.display = 'grid';
  metaSection.style.gap = '6px';
  metaSection.style.fontSize = '12px';
  metaSection.style.borderTop = '1px solid var(--nsp-fc-border)';
  metaSection.style.paddingTop = '10px';

  const addMetaRow = (label: string, value: string, copyable = false) => {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.alignItems = 'center';
    row.style.gap = '6px';

    const lbl = document.createElement('span');
    lbl.style.color = 'var(--nsp-fc-muted)';
    lbl.textContent = label;
    row.appendChild(lbl);

    const val = document.createElement('span');
    val.style.fontWeight = '500';
    val.style.fontFamily = copyable ? 'monospace' : 'inherit';
    val.style.overflow = 'hidden';
    val.style.textOverflow = 'ellipsis';
    val.style.whiteSpace = 'nowrap';
    val.textContent = value;

    if (copyable) {
      val.style.cursor = 'pointer';
      val.title = 'Click to copy';
      val.addEventListener('click', async () => {
        await navigator.clipboard.writeText(value);
        val.textContent = 'Copied!';
        setTimeout(() => { val.textContent = value; }, 1500);
      });
    }
    row.appendChild(val);
    metaSection.appendChild(row);
  };

  addMetaRow('Internal ID', `#${file.id}`, true);
  addMetaRow('Size', formatFileSize(file.size));
  addMetaRow('Type', file.type || ext.toUpperCase() || 'File');
  if (file.lastModified) addMetaRow('Modified', file.lastModified);

  if (options.fullPath) {
    const copyPathBtn = document.createElement('button');
    copyPathBtn.className = 'nsp-fc-btn';
    copyPathBtn.style.marginTop = '4px';
    copyPathBtn.style.width = '100%';
    copyPathBtn.style.justifyContent = 'center';
    copyPathBtn.innerHTML = '📋 Copy SuiteScript Path';
    copyPathBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(options.fullPath!);
      copyPathBtn.innerHTML = '✓ Path Copied!';
      setTimeout(() => { copyPathBtn.innerHTML = '📋 Copy SuiteScript Path'; }, 1500);
    });
    metaSection.appendChild(copyPathBtn);
  }

  container.appendChild(metaSection);

  // Preview Box
  const previewContainer = document.createElement('div');
  previewContainer.style.borderTop = '1px solid var(--nsp-fc-border)';
  previewContainer.style.paddingTop = '10px';

  const previewLabel = document.createElement('div');
  previewLabel.style.fontSize = '11px';
  previewLabel.style.fontWeight = '600';
  previewLabel.style.textTransform = 'uppercase';
  previewLabel.style.color = 'var(--nsp-fc-muted)';
  previewLabel.style.marginBottom = '6px';
  previewLabel.textContent = 'Preview';
  previewContainer.appendChild(previewLabel);

  const previewBox = document.createElement('div');
  previewBox.className = 'nsp-fc-preview-box';

  if (['png', 'jpg', 'jpeg', 'svg', 'gif'].includes(ext)) {
    const img = document.createElement('img');
    img.className = 'nsp-fc-preview-img';
    img.src = file.url;
    img.alt = file.name;
    previewBox.appendChild(img);
  } else if (['js', 'ts', 'json', 'xml', 'css', 'html', 'txt', 'sql'].includes(ext)) {
    previewBox.textContent = 'Loading preview...';
    fetch(file.url, { credentials: 'include' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((text) => {
        previewBox.textContent = text.slice(0, 3000) + (text.length > 3000 ? '\n\n... (truncated preview)' : '');
      })
      .catch((err) => {
        previewBox.textContent = `Preview unavailable: ${err.message}`;
      });
  } else {
    previewBox.style.color = 'var(--nsp-fc-muted)';
    previewBox.textContent = 'No inline preview for this file type.';
  }

  previewContainer.appendChild(previewBox);
  container.appendChild(previewContainer);
}
