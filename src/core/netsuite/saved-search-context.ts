export interface SavedSearchRouteContext {
  id: string;
  searchType: string;
}

const SAVED_SEARCH_TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;
const NEXT_SAVED_SEARCH_ROUTE = /\/next\/(?:saved-search|saved-search-results)\/([^/]+)\/?$/i;

function normalizeSavedSearchToken(value: string | null | undefined): string {
  const normalized = String(value ?? '').trim();
  return SAVED_SEARCH_TOKEN.test(normalized) ? normalized : '';
}

export function readSavedSearchRouteContext(
  input: string,
  baseUrl = typeof location === 'undefined' ? 'https://system.netsuite.com/' : location.href,
): SavedSearchRouteContext {
  try {
    const url = new URL(input, baseUrl);
    const routeMatch = url.pathname.match(NEXT_SAVED_SEARCH_ROUTE);
    const routeId = routeMatch?.[1]
      ? normalizeSavedSearchToken(decodeURIComponent(routeMatch[1]))
      : '';
    return {
      id: normalizeSavedSearchToken(url.searchParams.get('id') ?? url.searchParams.get('searchid')) || routeId,
      searchType: normalizeSavedSearchToken(url.searchParams.get('searchtype')),
    };
  } catch {
    return { id: '', searchType: '' };
  }
}
