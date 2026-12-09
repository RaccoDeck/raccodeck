import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { normalizeText } from '../../core/utils/text';

export interface DownloadableFileCabinetLink {
  id?: string;
  kind: 'file' | 'folder' | 'media' | 'other';
  text: string;
  url: string;
}

export interface FileCabinetLocation {
  path?: string;
  title: string;
}

function classify(pathname: string): DownloadableFileCabinetLink['kind'] | undefined {
  if (/folder\.nl$/i.test(pathname)) return 'folder';
  if (/mediaitem\.nl$/i.test(pathname)) return 'file';
  if (/\/(?:core|app\/common)\/media\/media\.nl$/i.test(pathname)) return 'media';
  if (pathname.includes('/app/common/media/')) return 'other';
  return undefined;
}

function readOnlyUrl(raw: string | null | undefined, currentUrl: string): URL | undefined {
  if (!raw || /^javascript:/i.test(raw.trim())) return undefined;
  try {
    const base = new URL(currentUrl);
    const target = new URL(raw, base);
    if (!/^https?:$/i.test(target.protocol) || target.origin !== base.origin) return undefined;
    const sanitized = new URL(sanitizeNetSuiteUrl(target.href));
    sanitized.searchParams.delete('e');
    sanitized.searchParams.delete('edit');
    return sanitized;
  } catch {
    return undefined;
  }
}

const ACTION_WORD_RE = /^\s*(?:edit|modifier|bearbeiten|modifica|editar|view|voir|ansicht|visualizza|ver|download|t[eé]l[eé]charger|herunterladen|scarica|descargar|delete|supprimer|l[oö]schen|elimina|eliminar)\s*$/i;

export function collectDownloadableFileCabinetLinks(
  root: ParentNode,
  currentUrl: string,
): DownloadableFileCabinetLink[] {
  const table = root.querySelector<HTMLTableElement>('#tbl_medialist, table.uir-list-table') ?? root.querySelector('table');
  const fileCandidates = new Map<string, DownloadableFileCabinetLink>();
  const folderCandidates = new Map<string, DownloadableFileCabinetLink>();

  if (table) {
    // 1. Map column indices from the table header
    const headerCells = Array.from(table.querySelectorAll('thead th, thead td, tr.uir-list-header-row td, tr.uir-list-header-row th, tr:first-child th, tr:first-child td'));
    let nameCol = -1;
    let typeCol = -1;
    let downloadCol = -1;
    let idCol = -1;

    headerCells.forEach((cell, idx) => {
      const label = (cell.getAttribute('data-label') || (cell as HTMLElement).dataset?.label || cell.textContent || '').trim().toLowerCase();
      if (nameCol < 0 && (label.includes('name') || label.includes('nom') || label.includes('nombre'))) nameCol = idx;
      if (typeCol < 0 && (label.includes('type') || label.includes('tipo'))) typeCol = idx;
      if (downloadCol < 0 && (label.includes('download') || label.includes('télécharger') || label.includes('telecharger') || label.includes('descargar'))) downloadCol = idx;
      if (idCol < 0 && (label.includes('internal id') || label.includes('id interne') || label.includes('id interno') || label === 'id')) idCol = idx;
    });

    // 2. Iterate each row
    const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr.uir-list-row-tr, tbody tr'));
    for (const row of rows) {
      if (row.classList.contains('uir-list-header-row') || row.querySelector('th')) continue;
      const cells = Array.from(row.cells);
      if (cells.length === 0) continue;

      const anchors = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href]'));

      // Check if this row is a folder
      const typeText = typeCol >= 0 && cells[typeCol] ? normalizeText(cells[typeCol].textContent).toLowerCase() : '';
      const isFolderType = typeText === 'folder' || typeText === 'dossier' || typeText === 'carpeta';
      const folderAnchor = anchors.find((a) => {
        const h = a.getAttribute('href') || '';
        return /mediaitemfolders\.nl/i.test(h) || /folder\.nl/i.test(h);
      });

      if (isFolderType || Boolean(folderAnchor)) {
        let folderId: string | undefined;
        if (folderAnchor) {
          const u = readOnlyUrl(folderAnchor.getAttribute('href'), currentUrl);
          folderId = u?.searchParams.get('folder') ?? u?.searchParams.get('id') ?? undefined;
        }
        if (!folderId && idCol >= 0 && cells[idCol]) {
          const rawId = normalizeText(cells[idCol].textContent);
          if (/^-?\d+$/.test(rawId)) folderId = rawId;
        }
        if (folderId && folderId !== '0') {
          let folderName = nameCol >= 0 && cells[nameCol] ? normalizeText(cells[nameCol].textContent) : '';
          if (!folderName && folderAnchor) folderName = normalizeText(folderAnchor.textContent);
          if (!folderName || folderName.startsWith('..') || /^\s*(parent|parent folder|dossier parent)\s*$/i.test(folderName)) continue;

          const folderUrl = new URL('/app/common/media/mediaitemfolders.nl', currentUrl);
          folderUrl.searchParams.set('folder', folderId);
          folderCandidates.set(folderId, {
            id: folderId,
            kind: 'folder',
            text: folderName,
            url: folderUrl.href,
          });
        }
        continue;
      }

      // Check if this row is a file
      let downloadHref: string | undefined;
      if (downloadCol >= 0 && cells[downloadCol]) {
        const dlAnchor = cells[downloadCol].querySelector<HTMLAnchorElement>('a[href]');
        if (dlAnchor) downloadHref = dlAnchor.getAttribute('href') || undefined;
      }
      if (!downloadHref) {
        const mediaAnchor = anchors.find((a) => /\/core\/media\/media\.nl/i.test(a.getAttribute('href') || ''));
        if (mediaAnchor) downloadHref = mediaAnchor.getAttribute('href') || undefined;
      }

      let fileId: string | undefined;
      if (downloadHref) {
        const u = readOnlyUrl(downloadHref, currentUrl);
        fileId = u?.searchParams.get('id') ?? undefined;
      }
      if (!fileId && idCol >= 0 && cells[idCol]) {
        const rawId = normalizeText(cells[idCol].textContent);
        if (/^-?\d+$/.test(rawId)) fileId = rawId;
      }
      if (!fileId) {
        for (const a of anchors) {
          const u = readOnlyUrl(a.getAttribute('href'), currentUrl);
          const candidateId = u?.searchParams.get('id');
          if (candidateId && /^-?\d+$/.test(candidateId)) {
            fileId = candidateId;
            break;
          }
        }
      }
      if (!fileId) continue;

      const finalDownloadUrl = downloadHref
        ? new URL(downloadHref, currentUrl).href
        : new URL(`/core/media/media.nl?id=${fileId}`, currentUrl).href;

      let fileName = '';
      if (nameCol >= 0 && cells[nameCol]) {
        fileName = normalizeText(cells[nameCol].textContent);
      }
      if (!fileName || ACTION_WORD_RE.test(fileName)) {
        const nonActionAnchor = anchors.find((a) => {
          const t = normalizeText(a.textContent);
          return t && !ACTION_WORD_RE.test(t);
        });
        if (nonActionAnchor) fileName = normalizeText(nonActionAnchor.textContent);
      }
      if (!fileName || ACTION_WORD_RE.test(fileName)) {
        fileName = `file_${fileId}`;
      }

      fileCandidates.set(fileId, {
        id: fileId,
        kind: 'file',
        text: fileName,
        url: finalDownloadUrl,
      });
    }
  }

  // Fallback: if table parsing didn't find anything, fallback to anchor scanning
  if (fileCandidates.size === 0 && folderCandidates.size === 0) {
    for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      const rawHref = anchor.getAttribute('href');
      if (!rawHref) continue;

      const isEditLink = /edittextmediaitem\.nl/i.test(rawHref)
        || /[?&](?:e|edit)=T/i.test(rawHref)
        || /mediaitem\.nl/i.test(rawHref);
      const text = normalizeText(anchor.textContent);
      const isActionWord = ACTION_WORD_RE.test(text);

      if (isEditLink && (isActionWord || !text)) continue;

      const url = readOnlyUrl(rawHref, currentUrl);
      const kind = url ? classify(url.pathname) : undefined;
      if (!url || !kind) continue;

      if (kind === 'file' || kind === 'media') {
        const fileId = url.searchParams.get('id');
        if (!fileId) continue;

        const downloadUrl = new URL('/core/media/media.nl', url.origin);
        downloadUrl.searchParams.set('id', fileId);

        const existing = fileCandidates.get(fileId);
        const isBetterName = !isActionWord && text.length > 0 && (!existing || ACTION_WORD_RE.test(existing.text) || existing.text.startsWith('file_'));

        if (!existing || isBetterName) {
          fileCandidates.set(fileId, {
            id: fileId,
            kind: 'file',
            text: isActionWord || !text
              ? (existing?.text && !ACTION_WORD_RE.test(existing.text) ? existing.text : `file_${fileId}`)
              : text,
            url: downloadUrl.href,
          });
        }
      } else if (kind === 'folder') {
        const folderId = url.searchParams.get('folder') ?? url.searchParams.get('id');
        if (!folderId || folderId === '0') continue;
        if (/^\s*(\.\.|parent|parent folder|dossier parent)\s*$/i.test(text)) continue;

        if (!folderCandidates.has(folderId)) {
          folderCandidates.set(folderId, {
            id: folderId,
            kind: 'folder',
            text: text || `folder_${folderId}`,
            url: url.href,
          });
        }
      }
    }
  }

  const results = [...folderCandidates.values(), ...fileCandidates.values()];
  return results.sort((a, b) => `${a.kind}:${a.text}`.localeCompare(`${b.kind}:${b.text}`));
}

export function inspectDownloadFolderLocation(root: ParentNode): FileCabinetLocation {
  const ownerDocument = root.nodeType === Node.DOCUMENT_NODE ? root as Document : root.ownerDocument;
  const title = [
    'h1',
    '.uir-record-name',
    '.uir-page-title-firstline',
    '[data-page-title]',
    '[data-widget="page-title"]',
  ].map((selector) => normalizeText(root.querySelector<HTMLElement>(selector)?.textContent))
    .find(Boolean) ?? normalizeText(ownerDocument?.title) ?? 'Current File Cabinet folder';
  const crumbs = Array.from(root.querySelectorAll<HTMLElement>(
    '.uir-breadcrumb a, .uir-breadcrumb span, .breadcrumb a, .breadcrumb span, [data-ns-breadcrumb] a, [data-ns-breadcrumb] span',
  )).map((node) => normalizeText(node.textContent))
    .filter((crumb) => Boolean(crumb) && crumb !== '/' && crumb !== '>' && crumb !== '»');
  return { path: crumbs.length ? crumbs.join(' / ') : undefined, title };
}
