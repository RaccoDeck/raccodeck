/** Resolves a valid File Cabinet folder ID from a supported native page URL. */
export function getCurrentFileCabinetFolderId(urlText = location.href): string {
  try {
    const url = new URL(urlText);
    const path = url.pathname.toLocaleLowerCase();
    if (path !== '/app/common/media/mediaitem.nl' && path !== '/app/common/media/mediaitemfolders.nl') return '';
    const folderId = url.searchParams.get('folder')
      ?? (path === '/app/common/media/mediaitemfolders.nl' ? '0' : '');
    return /^-?\d+$/.test(folderId) ? folderId : '';
  } catch {
    return '';
  }
}

/** Produces a stable File Cabinet artifact context key or an empty invalid marker. */
export function getFileCabinetArtifactContextKey(urlText: string, accountId: string | undefined, role: string | undefined, folderId: string): string {
  try {
    const url = new URL(urlText);
    return [url.origin, accountId ?? '', role ?? '', url.pathname.toLocaleLowerCase(), folderId].join('|');
  } catch {
    return '';
  }
}

/** Adds audit warnings without changing a warning-free message. */
export function appendAuditWarnings(message: string, warnings: readonly string[]): string {
  return warnings.length ? `${message} ${warnings.join(' ')}` : message;
}
