import { isNetSuiteHostname } from './hosts';

/** Public documentation is a separate, read-only content surface. */
export const ORACLE_NETSUITE_HELP_PATTERN = 'https://docs.oracle.com/en/cloud/saas/netsuite/*';
export const NETSUITE_HELP_PATH_PATTERNS = ['/help/helpcenter/*', '/suiteanswers/*'] as const;

export function isSupportedHelpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ((url.hostname === 'docs.oracle.com' && url.pathname.startsWith('/en/cloud/saas/netsuite/'))
        || (isNetSuiteHostname(url.hostname) && (url.pathname.startsWith('/help/helpcenter/')
          || /^\/suiteanswers\/article(?:\/|$)/.test(url.pathname))));
  } catch { return false; }
}

/** An article must be present; a help route alone is not a native DOM contract. */
export function findHelpArticle(doc: Document): HTMLElement | undefined {
  if (!isSupportedHelpUrl(doc.URL)) return;
  if (new URL(doc.URL).pathname.startsWith('/suiteanswers/')) {
    const cards = doc.querySelectorAll<HTMLElement>('.help-center__article-detail__card');
    if (cards.length !== 1) return;
    const card = cards[0];
    const wrapper = card.querySelector(':scope > .help-center__article__content__wrapper');
    return wrapper?.querySelectorAll('.help-center__article-heading-content h1').length === 1
      && wrapper.querySelector(':scope > .help-center__article__content__style') ? card : undefined;
  }
  const articles = doc.querySelectorAll<HTMLElement>('article');
  if (articles.length === 1) return articles[0];
  if (articles.length > 1) return;
  const enhanced = doc.querySelectorAll<HTMLElement>('.ns-enhanced-page');
  return enhanced.length === 1 ? enhanced[0] : undefined;
}

/** Preserve only documented search scope fields, never arbitrary native form data. */
export function buildHelpSearchUrl(doc: Document, query: string): string | undefined {
  if (!isSupportedHelpUrl(doc.URL) || !query.trim() || query.length > 256) return;
  const current = new URL(doc.URL);
  for (const form of doc.forms) {
    if (form.method.toLowerCase() !== 'get') continue;
    const input = form.querySelector<HTMLInputElement>('input[type="search"][name]');
    if (!input || input.disabled || !/^(q|query|search)$/i.test(input.name)) continue;
    const rawAction = form.getAttribute('action');
    if (!rawAction) continue;
    let target: URL;
    try { target = new URL(rawAction, current); } catch { continue; }
    if (target.origin !== current.origin || target.username || target.password) continue;
    if (current.hostname === 'docs.oracle.com' ? target.pathname !== '/search/'
      : !target.pathname.startsWith('/help/helpcenter/')) continue;
    // Rebuild the query from a small scope allowlist; never forward hidden tokens.
    target.search = '';
    target.hash = '';
    for (const name of ['lang', 'book', 'library']) {
      const field = form.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`);
      if (field && !field.disabled && field.value.length <= 512) target.searchParams.set(name, field.value);
    }
    target.searchParams.set(input.name, query.trim());
    return target.href;
  }
}
