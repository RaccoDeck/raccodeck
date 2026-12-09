import { normalizeText } from '../../core/utils/text';
import type { ExplorerFile, ExplorerFolder } from './types';

function parseFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

function parseSizeToBytes(sizeText: string): number {
  const match = sizeText.trim().match(/^([\d.,]+)\s*([KkMmGg]?[Bb])?$/);
  if (!match) return 0;
  const num = parseFloat(match[1].replace(/,/g, ''));
  if (isNaN(num)) return 0;
  const unit = (match[2] || 'B').toUpperCase();
  if (unit.startsWith('K')) return Math.round(num * 1024);
  if (unit.startsWith('M')) return Math.round(num * 1024 * 1024);
  if (unit.startsWith('G')) return Math.round(num * 1024 * 1024 * 1024);
  return Math.round(num);
}

export function parseFoldersFromDom(doc: Document = document): ExplorerFolder[] {
  const folders: ExplorerFolder[] = [];
  const seen = new Set<string>();

  const candidates = doc.querySelectorAll<HTMLElement>(
    'a[href*="mediaitemfolders"], a[href*="folder="], #div__nav a, .uir-nav-tree-wrapper a, #div__nav [data-id], .uir-nav-tree-wrapper [data-id], [data-folder-id], [data-id].uir-tree-node, a[onclick*="folder"]',
  );

  for (const el of Array.from(candidates)) {
    try {
      let folderId = el.getAttribute('data-folder-id');

      if (!folderId && el instanceof HTMLAnchorElement) {
        const rawHref = el.getAttribute('href') || el.href;
        if (rawHref && !rawHref.startsWith('javascript:')) {
          const url = new URL(rawHref, 'https://system.netsuite.com/app/common/media/mediaitemfolders.nl');
          folderId = url.searchParams.get('folder') ?? url.searchParams.get('id');
        }
      }

      if (!folderId) {
        const onclick = el.getAttribute('onclick') || '';
        const match = onclick.match(/[?&]folder=(-?\d+)/i)
          || onclick.match(/(?:selectFolder|loadFolder|folder)\s*[(:=]\s*['"]?(-?\d+)/i);
        if (match) {
          folderId = match[1];
        }
      }

      if (!folderId) {
        const dataId = el.getAttribute('data-id');
        if (dataId && /^-?\d+$/.test(dataId) && (el.closest('#div__nav, .uir-nav-tree-wrapper') || el.classList.contains('uir-tree-node'))) {
          folderId = dataId;
        }
      }

      if (!folderId || !/^-?\d+$/.test(folderId) || seen.has(folderId)) continue;
      seen.add(folderId);

      const name = normalizeText(el.textContent) || `Folder #${folderId}`;
      folders.push({
        id: folderId,
        name,
      });
    } catch {
      // Ignore parsing errors for malformed elements
    }
  }

  return folders;
}

export function parseFilesFromDom(currentFolderId: string, doc: Document = document): ExplorerFile[] {
  const files: ExplorerFile[] = [];
  const seen = new Set<string>();

  const fileLinks = doc.querySelectorAll<HTMLAnchorElement>(
    'a[href*="mediaitem.nl"], a[href*="edittextmediaitem.nl"], #tbl_medialist tr a[href*="id="], #div__body tr a[href*="id="]',
  );

  for (const link of Array.from(fileLinks)) {
    try {
      const rawHref = link.getAttribute('href') || link.href;
      if (!rawHref || rawHref.includes('mediaitemfolders.nl') || rawHref.includes('folder=')) continue;

      const url = new URL(rawHref, 'https://system.netsuite.com/app/common/media/mediaitem.nl');
      const fileId = url.searchParams.get('id');
      if (!fileId || !/^\d+$/.test(fileId) || seen.has(fileId)) continue;
      seen.add(fileId);

      const name = normalizeText(link.textContent) || `File #${fileId}`;
      let size = 0;
      let lastModified = '';
      let fileType = '';

      // Check containing row
      const tr = link.closest('tr');
      if (tr) {
        const cells = Array.from(tr.querySelectorAll('td'));
        for (const cell of cells) {
          const text = normalizeText(cell.textContent);
          if (/\b(?:KB|MB|Bytes|B)\b/i.test(text)) {
            size = parseSizeToBytes(text);
          } else if (/\b\d{1,2}\/\d{1,2}\/\d{4}\b/.test(text)) {
            lastModified = text;
          }
        }
      }

      files.push({
        id: fileId,
        name,
        folderId: currentFolderId,
        size,
        type: fileType || parseFileExtension(name).toUpperCase(),
        extension: parseFileExtension(name),
        url: url.href,
        lastModified,
      });
    } catch {
      // Ignore malformed links
    }
  }

  return files;
}
