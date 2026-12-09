import { LifecycleScope } from '../../core/lifecycle-scope';
import { writeClipboardText } from '../../core/clipboard';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { formatDate, subscribeToLocale, t } from '../../ui/i18n';
import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import { openWorkbench } from '../../core/ui-kit/workbench';
import {
  RECENT_NETSUITE_PAGES_DEFAULT_LIMIT,
  RECENT_NETSUITE_PAGE_TITLE_MAX_LENGTH,
  RECENT_NETSUITE_PAGES_STORAGE_KEY,
  normalizeStoredRecentNetSuitePages,
  type RecentNetSuitePageEntry,
} from './recent-pages-schema';

export {
  RECENT_NETSUITE_PAGES_DEFAULT_LIMIT,
  RECENT_NETSUITE_PAGE_TITLE_MAX_LENGTH,
  RECENT_NETSUITE_PAGES_MAX_LIMIT,
  RECENT_NETSUITE_PAGES_STORAGE_KEY,
  normalizeRecentNetSuitePageEntry,
  normalizeRecentNetSuitePages,
  normalizeStoredRecentNetSuitePages,
  type RecentNetSuitePageEntry,
} from './recent-pages-schema';

export function cleanPageTitle(title: string): string {
  return title
    .replace(/\s*-\s*NetSuite\s*(Next|\([^)]*\))?/gi, '')
    .trim() || title;
}

export interface ContextStackItem {
  id: string;
  title: string;
  cleanTitle: string;
  url: string;
  pageType: string;
  lastVisited: string;
}

export function buildContextStack(entries: RecentNetSuitePageEntry[], limit = 6): ContextStackItem[] {
  return entries.slice(0, limit).map((e) => ({
    id: e.url,
    title: e.title,
    cleanTitle: cleanPageTitle(e.title),
    url: e.url,
    pageType: e.pageType,
    lastVisited: e.lastVisited,
  }));
}

export function formatJourneyMarkdown(entries: RecentNetSuitePageEntry[], limit = 8): string {
  if (!entries.length) return '';
  return entries
    .slice(0, limit)
    .map((e) => '[' + cleanPageTitle(e.title).replace(/[\[\]\\]/g, (value) => '\\' + value).replace(/[\r\n]+/g, ' ') + '](<' + e.url.replace(/>/g, '%3E') + '>)')
    .join('\n');
}

function resolveLimit(context?: FeatureContext): number {
  const rawLimit = context?.settings?.limit;
  const parsed = typeof rawLimit === 'number'
    ? rawLimit
    : Number(rawLimit ?? RECENT_NETSUITE_PAGES_DEFAULT_LIMIT);
  if (!Number.isFinite(parsed)) return RECENT_NETSUITE_PAGES_DEFAULT_LIMIT;
  return Math.max(5, Math.min(100, Math.trunc(parsed)));
}

export function createRecentNetSuitePageEntry(
  url: string,
  title: string,
  visitedAt: Date = new Date(),
  root: ParentNode = document,
): RecentNetSuitePageEntry | undefined {
  const context = getNetSuiteUrlContext(url, root);
  if (!context.isNetSuite || context.pageType === 'unknown' || context.pageType === 'account-switcher') return undefined;

  return {
    accountId: context.accountId,
    environment: context.environment,
    hostname: context.hostname,
    lastVisited: visitedAt.toISOString(),
    pageType: context.pageType,
    title: title.trim().slice(0, RECENT_NETSUITE_PAGE_TITLE_MAX_LENGTH) || context.pageType,
    uiMode: context.uiMode,
    url: context.url,
    visits: 1,
  };
}

async function readRecentPages(): Promise<RecentNetSuitePageEntry[]> {
  const result = await browser.storage.local.get(
    RECENT_NETSUITE_PAGES_STORAGE_KEY as any,
  );
  return normalizeStoredRecentNetSuitePages(
    (result as any)?.[RECENT_NETSUITE_PAGES_STORAGE_KEY],
  );
}

async function recordCurrentPage(context?: FeatureContext): Promise<void> {
  if (context?.scope?.signal.aborted) return;
  const sourceDocument = context?.uiAdapter?.hostDocument ?? document;
  const entry = createRecentNetSuitePageEntry(
    context?.url ?? sourceDocument.location?.href ?? location.href,
    sourceDocument.title,
    new Date(),
    sourceDocument,
  );
  if (!entry) return;

  await runCollectionStorageMutation({
    entry,
    limit: resolveLimit(context),
    type: 'recent-pages.record',
  });
}


const panels = new WeakMap<HTMLElement, LifecycleScope>();

async function render(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): Promise<void> {
  await panels.get(container)?.dispose();
  const scope = new LifecycleScope(); panels.set(container, scope);
  context.scope?.add(() => scope.dispose());
  const doc = container.ownerDocument;
  const root = doc.createElement('section'); root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style'); style.textContent = inspectionPanelCss;
  const status = createRedwoodStatus(doc);
  root.append(style, status.element); container.replaceChildren(root); scope.trackNode(root);
  const host = context.uiAdapter?.hostDocument ?? doc;
  const openedUrl = host.location?.href;
  const current = () => !scope.signal.aborted && !context.scope?.signal.aborted && root.isConnected && root.parentElement === container
    && panels.get(container) === scope && host.location?.href === openedUrl;
  const labels: (() => void)[] = [];
  const bind = (node: HTMLElement, key: string, fallback: string) => {
    const update = () => { node.textContent = t(key, fallback); }; labels.push(update); update();
  };
  const button = (key: string, fallback: string, icon: 'copy' | 'trash') => {
    const node = createRedwoodButton(doc, { icon, label: t(key, fallback), variant: 'ghost' });
    labels.push(() => setRedwoodButtonLabel(node, t(key, fallback))); return node;
  };
  let statusKey = 'recentPagesLoading'; let statusFallback = 'Loading recent pages…';
  const setStatus = (key: string, fallback: string, error = false) => {
    if (!current()) return;
    statusKey = key; statusFallback = fallback; status.setText(t(key, fallback)); status.setTone(error ? 'danger' : 'neutral');
    helpers?.setStatus({ text: t(key, fallback), tone: error ? 'error' : 'neutral' });
  };
  scope.add(subscribeToLocale(() => { if (current()) { labels.forEach((update) => update()); status.setText(t(statusKey, statusFallback)); } }));
  scope.add(() => { if (panels.get(container) === scope) panels.delete(container); helpers?.setBusy(false); });
  helpers?.setBusy(true); status.setBusy(true); status.setText(t(statusKey, statusFallback));
  try {
    if (!current()) return;
    await recordCurrentPage(context);
    if (!current()) return;
    let entries = await readRecentPages();
    if (!current()) return;
    const note = doc.createElement('p'); note.className = 'nsp-inspection-panel__muted';
    bind(note, 'recentPagesScope', 'Recent pages are stored locally across sessions and accounts. This is not a chronological session journey. Links and titles may contain business information.');
    const actions = doc.createElement('div'); actions.className = 'nsp-inspection-panel__toolbar';
    const clear = button('recentPagesClear', 'Clear recent pages', 'trash');
    const copyRecent = button('recentPagesCopyList', 'Copy recent links', 'copy');
    const input = doc.createElement('input'); input.type = 'search';
    const field = createRedwoodField(doc, { control: input, label: '' });
    bind(field.element.querySelector<HTMLElement>('.nsp-rds-field-label')!, 'recentPagesFilter', 'Filter recent pages by title, type or account');
    const trail = doc.createElement('nav'); trail.className = 'nsp-inspection-panel__toolbar';
    const labelTrail = () => trail.setAttribute('aria-label', t('recentPagesTrail', 'Recent links'));
    labels.push(labelTrail); labelTrail();
    const list = doc.createElement('div'); list.className = 'nsp-inspection-panel__detail';
    actions.append(clear, copyRecent); root.append(note, actions, trail, field.element, list);
    const copy = async (text: string) => {
      if (!current()) return;
      try { await writeClipboardText(text, doc); if (current()) setStatus('recentPagesCopied', 'Recent page links copied.'); }
      catch { if (current()) setStatus('recentPagesCopyError', 'Could not copy these links. Try again.', true); }
    };
    const rows: HTMLElement[] = [];
    const filter = () => {
      const query = input.value.trim().toLocaleLowerCase();
      rows.forEach((row) => { row.hidden = Boolean(query && !row.dataset.search?.includes(query)); });
    };
    const draw = () => {
      list.replaceChildren(); trail.replaceChildren(); rows.length = 0;
      entries.forEach((entry, index) => {
        const row = doc.createElement('article'); row.className = 'nsp-inspection-panel__detail';
        row.dataset.search = [entry.title, entry.pageType, entry.accountId, entry.hostname].join(' ').toLocaleLowerCase();
        const title = doc.createElement('a'); title.href = entry.url; title.target = '_blank'; title.rel = 'noopener noreferrer'; title.textContent = entry.title;
        const metadata = doc.createElement('p'); metadata.className = 'nsp-inspection-panel__meta';
        // Account, page kind and native title are technical/native values, never translated.
        const updateMeta = () => { metadata.textContent = [entry.accountId || entry.hostname, entry.environment, entry.pageType,
          formatDate(new Date(entry.lastVisited), { dateStyle: 'short', timeStyle: 'short' })].join(' | '); };
        labels.push(updateMeta); updateMeta();
        const copyUrl = button('recentPagesCopyUrl', 'Copy URL', 'copy');
        scope.listen(copyUrl, 'click', () => { void copy(entry.url); });
        row.append(title, metadata, copyUrl); rows.push(row); list.append(row);
        if (index < 6) {
          const link = doc.createElement('a'); link.href = entry.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = cleanPageTitle(entry.title);
          if (index) trail.append(createSvgIcon(doc, 'chevron-right', { size: 12 }));
          trail.append(link);
        }
      });
      copyRecent.disabled = !entries.length; clear.disabled = !entries.length;
      if (!entries.length) { const empty = doc.createElement('p'); bind(empty, 'recentPagesEmpty', 'No recent NetSuite pages recorded yet.'); list.append(empty); }
      filter();
    };
    scope.listen(input, 'input', filter);
    scope.listen(copyRecent, 'click', () => { void copy(formatJourneyMarkdown(entries)); });
    scope.listen(clear, 'click', () => {
      if (!current() || clear.disabled) return;
      clear.disabled = true; helpers?.setBusy(true);
      void runCollectionStorageMutation({ type: 'recent-pages.clear' }).then(() => {
        if (!current()) return;
        entries = []; draw(); setStatus('recentPagesCleared', 'Recent pages cleared.');
      }).catch(() => { if (current()) { clear.disabled = false; setStatus('recentPagesClearError', 'Could not clear recent pages. Try again.', true); } })
        .finally(() => { if (current()) helpers?.setBusy(false); });
    });
    draw(); setStatus('recentPagesReady', 'Recent pages ready.');
  } catch { setStatus('recentPagesLoadError', 'Could not load recent pages. Reopen this tool to retry.', true); }
  finally { if (current()) { helpers?.setBusy(false); status.setBusy(false); } }
}

const entry: FeatureEntry = {
  onEnable(context) {
    if (context.scope?.signal.aborted) return;
    return recordCurrentPage(context);
  },
  onAction(context) { openWorkbench({ initialFeatureId: 'recent-netsuite-pages', context }); },
  renderPanel(container, context, helpers) { return render(container, context, helpers); },
};
export default entry;
