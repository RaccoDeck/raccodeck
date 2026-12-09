/**
 * Direct NetSuite native batch upload helper.
 * Uses NetSuite's built-in /app/common/media/importmediabatch.nl endpoint
 * from the native footer_actions_form present on File Cabinet pages.
 *
 * Inspired by netsuite-utils Filing Cabinet Upload module.
 */

export async function tryDirectBatchUpload(
  file: File,
  folderId: string,
  pageDocument: Document,
  signal: AbortSignal,
): Promise<boolean> {
  const form = pageDocument.querySelector<HTMLFormElement>('form[name="footer_actions_form"]');
  if (!form) return false;
  if (!/^-?\d+$/.test(folderId)) throw new Error('Invalid File Cabinet folder target.');

  const data = new FormData(form);
  const targetNames = new Set(['folder', 'folderid']);
  // Keep the native upload alias contract: unexpected casing and dirname
  // fields cannot silently create a second interpretation of the target.
  for (const name of data.keys()) {
    if (targetNames.has(name.toLowerCase()) && !targetNames.has(name)) {
      throw new Error('Ambiguous File Cabinet folder target.');
    }
  }
  for (const control of Array.from(form.elements)) {
    if (targetNames.has(control.getAttribute('dirname')?.toLowerCase() ?? '')) {
      throw new Error('Ambiguous File Cabinet folder target.');
    }
  }
  const hasFolderAlias = data.has('folderid');
  data.set('mediafile', file);
  // The validated operation target wins over stale native form state. set also
  // removes duplicate folder fields without mutating the native form itself.
  data.delete('folder');
  data.delete('folderid');
  data.set('folder', folderId);
  if (hasFolderAlias) data.set('folderid', folderId);

  const response = await fetch('/app/common/media/importmediabatch.nl', {
    method: 'POST',
    body: data,
    credentials: 'include',
    signal,
  });

  if (!response.ok) {
    throw new Error(`NetSuite rejected upload of ${file.name} (HTTP ${response.status})`);
  }
  return true;
}

export function refreshNetSuiteFolder(pageDocument: Document, folderId?: string): void {
  try {
    // 1. In NetSuite, the breadcrumb (#medialisthdr_t > a:last-child) has an onclick or href
    // executing showFolderContents(id). Clicking it triggers NetSuite's native refresh in page context
    // without executing any inline script, avoiding all CSP violations.
    const breadcrumbAnchor = pageDocument.querySelector<HTMLAnchorElement>('#medialisthdr_t > a:last-child');
    if (breadcrumbAnchor) {
      breadcrumbAnchor.click();
      return;
    }

    // 2. Try the native table refresh icon if present on page
    const refreshBtn = pageDocument.querySelector<HTMLElement>(
      '#tbl_medialist_refresh, #medialisthdr img[onclick], a[onclick*="showFolderContents"]',
    );
    if (refreshBtn) {
      refreshBtn.click();
      return;
    }

    // 3. Clean fallback: reload window or navigate to folder without inline script
    const win = pageDocument.defaultView ?? window;
    if (typeof win.location?.reload === 'function') {
      win.location.reload();
    }
  } catch {
    // Protected or non-browser environment
  }
}
