import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';

const CSS = `
  :host {
    all: initial;
    display: block;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    padding: 10px;
    background: #f7f7f7;
    border-bottom: 1px solid #dcdcdc;
    margin-bottom: 10px;
  }
  .nsp-search-favorite-pill {
    display: inline-block;
    background: #e0e0e0;
    border-radius: 12px;
    padding: 4px 10px;
    margin: 2px 4px;
    font-size: 12px;
    text-decoration: none;
    color: #333;
    border: 1px solid #ccc;
  }
  .nsp-search-favorite-pill:hover {
    background: #d0d0d0;
  }
  .nsp-search-filter {
    width: 100%;
    max-width: 400px;
    padding: 6px;
    margin-bottom: 10px;
    border: 1px solid #ccc;
    border-radius: 4px;
  }
`;

const STAR_CSS = `
  [data-nsp-new-search-favorites] {
    cursor: pointer;
    color: #999;
    font-size: 16px;
    margin-right: 4px;
    padding: 0;
    text-decoration: none;
    border: 0;
    background: transparent;
  }
  [data-nsp-new-search-favorites].active {
    color: #f5b400;
  }
`;

let directScope: LifecycleScope | undefined;
let activeContentDocument: Document = document;
const starBridges = new WeakMap<Document, NativeStyleBridge>();

function getFavorites(storage: Storage = localStorage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem('nsp-search-favorites') ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string' && /^[a-z0-9_.:-]{1,120}$/i.test(value))
      .slice(0, 100);
  } catch {
    return [];
  }
}

function setFavorites(favorites: string[], storage: Storage = localStorage): void {
  try {
    storage.setItem('nsp-search-favorites', JSON.stringify(favorites.slice(0, 100)));
  } catch {
    // Storage failure leaves the visible native search list untouched.
  }
}

function toggleFavorite(type: string, storage: Storage = localStorage): void {
  if (!/^[a-z0-9_.:-]{1,120}$/i.test(type)) return;
  let favorites = getFavorites(storage);
  if (favorites.includes(type)) {
    favorites = favorites.filter((favorite) => favorite !== type);
  } else {
    favorites.push(type);
  }
  setFavorites(favorites, storage);
}

export function cleanupNewSearchFavoritesDom(root: ParentNode = document): void {
  const ownerDocument = root.nodeType === 9 ? root as Document : root.ownerDocument ?? document;
  starBridges.get(ownerDocument)?.destroy();
  starBridges.delete(ownerDocument);
  root.querySelector('#nsp-search-favorites-container')?.remove();
  root.querySelectorAll('.nsp-nsf-star').forEach((element) => element.remove());
}

function starBridge(ownerDocument: Document): NativeStyleBridge {
  const existing = starBridges.get(ownerDocument);
  if (existing) return existing;
  const bridge = createNativeStyleBridge({
    document: ownerDocument,
    moduleId: 'new-search-favorites',
    css: STAR_CSS,
  });
  starBridges.set(ownerDocument, bridge);
  return bridge;
}

interface FavoriteRow {
  label: string;
  searchType: string;
  star: HTMLButtonElement;
  url: string;
}

interface SearchTypeRow {
  row: HTMLTableRowElement;
  link: HTMLAnchorElement;
  searchType: string;
  url: string;
}

function collectSearchTypeList(root: ParentNode, pageUrl: URL): { table: HTMLTableElement; rows: SearchTypeRow[] } | undefined {
  // These sublist identifiers are editor evidence, not search-type list anchors.
  if (root.querySelector('#filters_splits, #columns_splits, #results_splits')) return;
  const candidates: Array<{ table: HTMLTableElement; rows: SearchTypeRow[] }> = [];
  for (const table of root.querySelectorAll<HTMLTableElement>('table.listtable')) {
    if (table.closest('[data-nsp-injected], [data-nsp-shadow-surface]')) continue;
    const rows: SearchTypeRow[] = [];
    for (const row of table.querySelectorAll<HTMLTableRowElement>('tr[id]')) {
      if (row.closest('table') !== table || row.querySelector('th') || row.closest('[data-nsp-injected], [data-nsp-shadow-surface]')) continue;
      const links: SearchTypeRow[] = [];
      for (const link of row.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        if (link.closest('tr') !== row || link.closest('[data-nsp-injected], [data-nsp-shadow-surface]')) continue;
        const safeUrl = resolveSameOriginNetSuiteHttpsUrl(link.getAttribute('href'), pageUrl.href);
        const searchType = safeUrl?.searchParams.get('searchtype') ?? '';
        if (!safeUrl || safeUrl.pathname.toLowerCase() !== '/app/common/search/search.nl'
          || safeUrl.searchParams.getAll('searchtype').length !== 1 || !/^[a-z0-9_.:-]{1,120}$/i.test(searchType)) continue;
        links.push({ row, link, searchType, url: safeUrl.href });
      }
      if (links.length === 1) rows.push(links[0]);
    }
    if (rows.length) candidates.push({ table, rows });
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function renderNewSearchFavorites(
  scope: LifecycleScope,
  currentUrl: string,
  root: ParentNode = document,
): void {
  const pageUrl = resolveSameOriginNetSuiteHttpsUrl(currentUrl, currentUrl);
  if (!pageUrl || pageUrl.pathname.toLowerCase() !== '/app/common/search/search.nl') return;
  if (['id', 'searchtype', 'rectype'].some((parameter) => pageUrl.searchParams.has(parameter))) return;

  const title = root.querySelector('.uir-page-title');
  if (!title) return;
  const list = collectSearchTypeList(root, pageUrl);
  if (!list) return;
  const { table, rows: typeRows } = list;
  const ownerDocument = root.nodeType === 9 ? root as Document : (root as Node).ownerDocument ?? document;
  const storage = ownerDocument.defaultView?.localStorage ?? localStorage;
  const nativeBridge = starBridge(ownerDocument);
  scope.add(() => {
    if (starBridges.get(ownerDocument) !== nativeBridge) return;
    nativeBridge.destroy();
    starBridges.delete(ownerDocument);
  });

  root.querySelector('#nsp-search-favorites-container')?.remove();
  root.querySelectorAll('.nsp-nsf-star').forEach((element) => element.remove());

  const rows = typeRows.map(({ row }) => row);
  const originalDisplays = new Map(rows.map((row) => [row, row.style.display]));
  scope.add(() => {
    for (const [row, display] of originalDisplays) {
      if (row.isConnected) row.style.display = display;
    }
  });

  const favoriteContainer = ownerDocument.createElement('div');
  favoriteContainer.id = 'nsp-search-favorites-container';
  favoriteContainer.setAttribute('data-nsp-shadow-surface', 'new-search-favorites');
  const surfaceRoot = favoriteContainer.attachShadow({ mode: 'open' });
  const style = ownerDocument.createElement('style');
  style.textContent = CSS;
  surfaceRoot.append(style);
  scope.trackNode(favoriteContainer);

  const filterInput = ownerDocument.createElement('input');
  filterInput.type = 'search';
  filterInput.placeholder = 'Filter search types...';
  filterInput.className = 'nsp-search-filter';
  const applyFilter = (): void => {
    const term = filterInput.value.toLowerCase().trim();
    for (const row of rows) {
      const text = row.textContent?.toLowerCase() ?? '';
      row.style.display = text.includes(term) ? originalDisplays.get(row) ?? '' : 'none';
    }
  };
  scope.listen(filterInput, 'input', applyFilter);
  scope.listen(filterInput, 'search', applyFilter);
  scope.listen(filterInput, 'keydown', (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === 'Escape') {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      filterInput.value = '';
      for (const row of rows) {
        row.style.display = originalDisplays.get(row) ?? '';
      }
      filterInput.blur();
    }
  });

  const favoriteHeader = ownerDocument.createElement('h4');
  favoriteHeader.textContent = 'Favorites';
  favoriteHeader.style.margin = '0 0 6px 0';
  const pills = ownerDocument.createElement('div');
  surfaceRoot.append(filterInput, favoriteHeader, pills);

  const favoriteRows: FavoriteRow[] = [];
  for (const { link, searchType, url } of typeRows) {
    const star = ownerDocument.createElement('button');
    star.type = 'button';
    star.className = 'nsp-nsf-star';
    star.setAttribute('aria-label', `Toggle favorite ${searchType}`);
    link.parentNode?.insertBefore(star, link);
    nativeBridge.mark(star);
    scope.trackNode(star);
    favoriteRows.push({
      label: link.textContent?.trim() || searchType,
      searchType,
      star,
      url,
    });
  }

  const refreshFavoriteState = (): void => {
    const favorites = new Set(getFavorites(storage));
    pills.replaceChildren();
    for (const item of favoriteRows) {
      const isFavorite = favorites.has(item.searchType);
      item.star.textContent = isFavorite ? '★' : '☆';
      item.star.classList.toggle('active', isFavorite);
      item.star.setAttribute('aria-pressed', String(isFavorite));
      if (!isFavorite) continue;
      const pill = ownerDocument.createElement('a');
      pill.className = 'nsp-search-favorite-pill';
      pill.href = item.url;
      pill.textContent = item.label;
      pills.appendChild(pill);
    }
    favoriteHeader.hidden = pills.childElementCount === 0;
  };

  for (const item of favoriteRows) {
    scope.listen(item.star, 'click', (event) => {
      event.preventDefault();
      toggleFavorite(item.searchType, storage);
      refreshFavoriteState();
    });
  }

  table.parentNode?.insertBefore(favoriteContainer, table);
  refreshFavoriteState();
}

export const entry: FeatureEntry = {
  async onEnable(context: FeatureContext) {
    await entry.onPageLoad?.(context);
  },

  async onPageLoad(context: FeatureContext) {
    if (!context.scope) {
      await directScope?.dispose();
      directScope = new LifecycleScope();
    }
    const scope = context.scope ?? directScope;
    if (!scope) return;
    cleanupNewSearchFavoritesDom(activeContentDocument);
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    cleanupNewSearchFavoritesDom(activeContentDocument);
    renderNewSearchFavorites(scope, context.url, activeContentDocument);
  },

  async onDisable() {
    await directScope?.dispose();
    directScope = undefined;
    cleanupNewSearchFavoritesDom(activeContentDocument);
  },
};

export default entry;
