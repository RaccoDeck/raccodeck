import type { FeatureContext, FeaturePanelHelpers } from '../../platform/contracts';
import { defineLifecycle } from '../../platform/contracts';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { resolveNativeControlPage } from '../../core/netsuite/native-control-page';
import { writeClipboardText } from '../../core/clipboard';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { subscribeToLocale, t } from '../../ui/i18n';

export const FOLDER_PAGE_PATH = '/app/common/media/mediaitemfolders.nl';

function validFolderId(value: string | null): value is string { return Boolean(value && /^(?:0|[1-9]\d{0,14})$/.test(value)); }

export function isFileCabinetFolderPage(value: string): boolean {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, value);
  return Boolean(url && url.pathname === FOLDER_PAGE_PATH && !url.username && !url.password);
}

/** Read native navigation links only; do not parse or execute javascript handlers. */
export function extractFolderIdFromHref(href: string, base: string): string | null {
  const url = resolveSameOriginNetSuiteHttpsUrl(href, base);
  if (!url || url.pathname !== FOLDER_PAGE_PATH) return null;
  return getFolderFromUrl(url.href);
}

export function getFolderFromUrl(value: string): string | null {
  if (!isFileCabinetFolderPage(value)) return null;
  const url = new URL(value);
  const hash = new URLSearchParams(url.hash.slice(1)).get('folder');
  const folder = hash ?? url.searchParams.get('folder');
  return validFolderId(folder) ? folder : null;
}

export function buildFolderPermalink(base: string, folderId: string): string | undefined {
  if (!isFileCabinetFolderPage(base) || !validFolderId(folderId)) return undefined;
  const url = new URL(FOLDER_PAGE_PATH, base);
  url.searchParams.set('folder', folderId);
  return url.href;
}

export function renderFileCabinetPermalinksPanel(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('section'); root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style'); style.textContent = inspectionPanelCss;
  const note = doc.createElement('p'); note.className = 'nsp-inspection-panel__muted';
  const input = doc.createElement('input'); input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 15;
  const field = createRedwoodField(doc, { control: input, label: '' });
  const urlBox = doc.createElement('code'); urlBox.className = 'nsp-inspection-panel__preview';
  const open = doc.createElement('a'); open.target = '_blank'; open.rel = 'noopener noreferrer';
  const copy = createRedwoodButton(doc, { icon: 'copy', label: '', variant: 'ghost' });
  const status = createRedwoodStatus(doc);
  root.append(style, note, field.element, urlBox, open, copy, status.element); container.replaceChildren(root);
  let stale = false;
  const session = createInspectionPanelSession(root, context, 'file-cabinet-permalinks', () => {
    stale = true; copy.disabled = true; open.removeAttribute('href');
    status.setText(t('folderPermalinkStale', 'The page changed. Reopen this tool.'));
  });
  const page = resolveNativeControlPage(context);
  const supported = Boolean(page && isFileCabinetFolderPage(page.url));
  input.value = page ? getFolderFromUrl(page.url) ?? '' : '';
  let copying = false;
  const refresh = () => {
    const url = supported && page ? buildFolderPermalink(page.url, input.value.trim()) : undefined;
    urlBox.textContent = url ?? '';
    copy.disabled = copying || !url || stale; input.disabled = !supported || stale;
    if (url && !stale) open.href = url; else open.removeAttribute('href');
    open.setAttribute('aria-disabled', String(!url || stale));
  };
  const localize = () => {
    note.textContent = t('folderPermalinkScope', 'Create a standard folder link without modifying native navigation. Older hash links are read, but never replayed automatically. Open folders explicitly; NetSuite permissions still apply.');
    field.element.querySelector('.nsp-rds-field-label')!.textContent = t('folderPermalinkId', 'Folder internal ID');
    setRedwoodButtonLabel(copy, t('folderPermalinkCopy', 'Copy folder permalink'));
    open.textContent = t('folderPermalinkOpen', 'Open folder in a new tab');
    if (!supported) status.setText(t('folderPermalinkUnsupported', 'Open a recognized File Cabinet folder page to use this tool.'));
    refresh();
  };
  session.scope.listen(input, 'input', refresh);
  session.scope.listen(open, 'click', (event) => { if (!session.isCurrent() || !open.hasAttribute('href')) event.preventDefault(); });
  session.scope.listen(copy, 'click', () => {
    if (copying || !session.isCurrent() || !page) return;
    const url = buildFolderPermalink(page.url, input.value.trim());
    if (!url) return;
    copying = true; refresh(); copy.setAttribute('aria-busy', 'true');
    void writeClipboardText(url, doc).then(() => {
      if (session.isCurrent()) { status.setText(t('folderPermalinkCopied', 'Folder permalink copied.')); status.setTone('success'); }
    }).catch(() => {
      if (session.isCurrent()) { status.setText(t('folderPermalinkCopyError', 'Could not copy. Select the displayed link and copy it manually.')); status.setTone('danger'); }
    }).finally(() => {
      if (!session.isCurrent()) return;
      copying = false; copy.setAttribute('aria-busy', 'false'); refresh();
      helpers?.setStatus({ text: status.element.textContent ?? '', tone: 'neutral' });
    });
  });
  session.scope.add(subscribeToLocale(localize)); localize();
}

export default defineLifecycle({
  action: (context) => { openWorkbench({ initialFeatureId: 'file-cabinet-permalinks', context }); },
  renderPanel: renderFileCabinetPermalinksPanel,
});
