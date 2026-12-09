import { browser } from 'wxt/browser';
import { buildHelpSearchUrl, findHelpArticle, isSupportedHelpUrl } from '../../core/netsuite/help-routes';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../../core/storage/feature-storage-keys';
import { setFeatureSetting } from '../../core/storage/feature-toggles';
import { initializeLocale } from '../../ui/i18n';
import { mountHelpCenterEnhancer } from './help-center-search';

const FEATURE_ID = 'help-center-enhancer';
let sequence = 0;
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
    ? value as Record<string, unknown> : {};
}

/** The standalone Help entry has no catalog, page-operation or business runtime. */
export function startHelpDocumentRuntime(doc: Document): () => void {
  if (!isSupportedHelpUrl(doc.URL)) return () => {};
  let disposed = false;
  let generation = 0;
  let enabled = false;
  let paused = false;
  let wide = true;
  let article: HTMLElement | undefined;
  let articleUrl = '';
  let globalAvailable = false;
  let controller: ReturnType<typeof mountHelpCenterEnhancer> | undefined;
  const stopSurface = (): void => { controller?.destroy(); controller = undefined; article = undefined; };
  const reconcile = (): void => {
    if (disposed) return;
    const next = enabled && !paused ? findHelpArticle(doc) : undefined;
    const currentUrl = doc.URL;
    const hasSearch = Boolean(next && buildHelpSearchUrl(doc, 'example'));
    if (next === article && controller && articleUrl === currentUrl && globalAvailable === hasSearch) return;
    stopSurface();
    if (!next) return;
    article = next;
    articleUrl = currentUrl;
    globalAvailable = hasSearch;
    controller = mountHelpCenterEnhancer(doc, {
      article: next, wide,
      onWideChange: async (value) => {
        if (disposed || doc.URL !== currentUrl || article !== next) throw new Error('Help article changed');
        await setFeatureSetting(FEATURE_ID, 'wide', value);
      },
      onGlobalSearch: hasSearch ? (query) => {
        const url = buildHelpSearchUrl(doc, query);
        if (disposed || doc.URL !== currentUrl || article !== next || !url) throw new Error('Help search unavailable');
        doc.defaultView?.location.assign(url);
      } : undefined,
    });
  };
  const refresh = async (): Promise<void> => {
    const current = ++generation;
    try {
      const stored = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY]);
      if (disposed || current !== generation) return;
      // This surface is opt-in even in legacy builds. Unknown storage means off.
      const toggles = record(stored[FEATURE_TOGGLES_STORAGE_KEY]);
      enabled = Object.hasOwn(toggles, FEATURE_ID) && toggles[FEATURE_ID] === true;
      wide = record(record(stored[FEATURE_SETTINGS_STORAGE_KEY])[FEATURE_ID]).wide !== false;
    } catch {
      if (disposed || current !== generation) return;
      enabled = false;
    }
    controller?.setWide(wide);
    reconcile();
  };
  const onStorage = (changes: Record<string, unknown>, area: string): void => {
    if (area === 'local' && (FEATURE_TOGGLES_STORAGE_KEY in changes || FEATURE_SETTINGS_STORAGE_KEY in changes)) void refresh();
  };
  browser.storage.onChanged.addListener(onStorage);
  const removeObserver = subscribeDomMutations(`${FEATURE_ID}:article:${++sequence}`, reconcile, doc.documentElement);
  const onPageHide = (): void => { paused = true; stopSurface(); };
  const onPageShow = (): void => { paused = false; void refresh(); };
  doc.defaultView?.addEventListener('pagehide', onPageHide);
  doc.defaultView?.addEventListener('pageshow', onPageShow);
  doc.defaultView?.addEventListener('popstate', reconcile);
  doc.defaultView?.addEventListener('hashchange', reconcile);
  const navigation = (doc.defaultView as (Window & { navigation?: EventTarget }) | null)?.navigation;
  navigation?.addEventListener('currententrychange', reconcile);
  void initializeLocale().then(refresh, refresh);
  return () => {
    if (disposed) return;
    disposed = true;
    generation += 1;
    browser.storage.onChanged.removeListener(onStorage);
    removeObserver(); stopSurface();
    doc.defaultView?.removeEventListener('pagehide', onPageHide);
    doc.defaultView?.removeEventListener('pageshow', onPageShow);
    doc.defaultView?.removeEventListener('popstate', reconcile);
    doc.defaultView?.removeEventListener('hashchange', reconcile);
    navigation?.removeEventListener('currententrychange', reconcile);
  };
}
