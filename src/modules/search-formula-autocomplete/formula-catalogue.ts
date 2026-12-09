import { isComputedVisible } from '../../core/dom/visible';
import { FORMULA_OWNED_SELECTOR } from '../../core/netsuite/formula-inspection';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';

export const MAX_FORMULA_OPTIONS = 5_000;

export interface FormulaDropdownOption {
  value: string;
  text?: string;
  textRaw?: string;
  valueText?: string;
}

export interface ResultsFormulaCatalogue {
  groups: FormulaDropdownOption[];
  options: FormulaDropdownOption[];
  raw: string;
}

export interface ResultsFormulaHeaderSource {
  anchor: HTMLAnchorElement;
  baseUrl: string;
  href: string;
  resolvedHref: string;
  root: HTMLElement;
}

export interface ResultsFormulaContext {
  origin: string;
  searchType: string;
  source?: ResultsFormulaHeaderSource;
}

const SEARCH_TYPE = /^[A-Za-z0-9_]{1,100}$/;
const FORMULA_TOKEN = /^[A-Za-z][A-Za-z0-9_.]{0,499}$/;
const FORMULA_GROUP = /^_[A-Za-z0-9_]{1,100}$/;
const RESULTS_OWNED_SELECTOR = `${FORMULA_OWNED_SELECTOR}, [data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]`;
const HEADER_SEARCH_ANCHOR_SELECTOR = 'div.uir-page-title-firstline.uir-page-title-firstline-record > div.page-title-menu.noprint.page-title-menu-context > ul.ns-menu > li.ns-menuitem > a[href]';

function resultsSearchType(pageUrl: string): ResultsFormulaContext | undefined {
  try {
    const url = new URL(pageUrl);
    const searchTypes = url.searchParams.getAll('searchtype');
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname) || url.pathname !== '/app/common/search/search.nl'
      || url.username || url.password || url.port || url.hash || searchTypes.length !== 1 || !SEARCH_TYPE.test(searchTypes[0])) return undefined;
    return { origin: url.origin, searchType: searchTypes[0] };
  } catch { return undefined; }
}

function nativeHeaderSearchContext(pageUrl: URL, doc: Document): ResultsFormulaContext | undefined {
  if (pageUrl.protocol !== 'https:' || !isNetSuiteHostname(pageUrl.hostname) || pageUrl.pathname !== '/app/common/search/search.nl'
    || pageUrl.username || pageUrl.password || pageUrl.port || pageUrl.hash) return undefined;
  const anchors = [...doc.querySelectorAll<HTMLAnchorElement>(HEADER_SEARCH_ANCHOR_SELECTOR)];
  const candidates = anchors.flatMap(anchor => nativeHeaderSearchCandidate(pageUrl, doc, anchor));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function nativeHeaderSearchCandidate(pageUrl: URL, doc: Document, anchor: HTMLAnchorElement): ResultsFormulaContext[] {
  if (anchor.closest(RESULTS_OWNED_SELECTOR) || !isComputedVisible(anchor)) return [];
  const rawHref = anchor.getAttribute('href');
  if (!rawHref) return [];
  try {
    const href = new URL(anchor.href);
    const searchTypes = href.searchParams.getAll('searchtype');
    if (href.protocol !== 'https:' || !isNetSuiteHostname(href.hostname) || href.origin !== pageUrl.origin
      || href.pathname !== '/app/common/search/search.nl' || href.username || href.password || href.port || href.hash
      || searchTypes.length !== 1 || !SEARCH_TYPE.test(searchTypes[0])) return [];
    return [{ origin: href.origin, searchType: searchTypes[0], source: { anchor, baseUrl: doc.baseURI, href: rawHref, resolvedHref: href.href, root: doc.documentElement } }];
  } catch { return []; }
}

/** Resolves only an explicit URL type or the one attested native header source. */
export function resolveResultsFormulaContext(pageUrl: string, doc: Document): ResultsFormulaContext | undefined {
  let page: URL;
  try { page = new URL(pageUrl); } catch { return undefined; }
  const explicitTypes = page.searchParams.getAll('searchtype');
  if (explicitTypes.length) {
    const explicit = resultsSearchType(pageUrl);
    if (!explicit) return undefined;
    const header = nativeHeaderSearchContext(page, doc);
    return header && header.searchType !== explicit.searchType ? undefined : explicit;
  }
  return nativeHeaderSearchContext(page, doc);
}

/** Re-resolves native context so a replacement or href change cannot retain authority. */
export function isResultsFormulaContextCurrent(context: ResultsFormulaContext, pageUrl: string, doc: Document): boolean {
  const current = resolveResultsFormulaContext(pageUrl, doc);
  if (!current || current.origin !== context.origin || current.searchType !== context.searchType) return false;
  if (!context.source) return !current.source;
  return current.source?.anchor === context.source.anchor && current.source.baseUrl === context.source.baseUrl && current.source.href === context.source.href
    && current.source.resolvedHref === context.source.resolvedHref && current.source.root === context.source.root;
}

function buildResultsFormulaCatalogueContextUrl(context: ResultsFormulaContext): string {
  const url = new URL('/app/common/search/search.nl', context.origin);
  url.searchParams.set('formula', '1');
  url.searchParams.set('mach', 'returnfields');
  url.searchParams.set('searchtype', context.searchType);
  url.searchParams.set('ifrmcntnr', 'T');
  return url.href;
}

export function buildResultsFormulaCatalogueUrlForContext(context: ResultsFormulaContext): string {
  return buildResultsFormulaCatalogueContextUrl(context);
}

/** Fixed native Formula form request: never forwards the unsaved Results draft. */
export function buildResultsFormulaCatalogueUrl(pageUrl: string): string | undefined {
  const context = resultsSearchType(pageUrl);
  if (!context) return undefined;
  return buildResultsFormulaCatalogueContextUrl(context);
}

/** Native group drill-down contract observed for Formula Field groups. */
export function buildResultsFormulaJoinUrl(pageUrl: string, groupValue: string): string | undefined {
  const context = resultsSearchType(pageUrl);
  return context ? buildResultsFormulaJoinUrlForContext(context, groupValue) : undefined;
}

export function buildResultsFormulaJoinUrlForContext(context: ResultsFormulaContext, groupValue: string): string | undefined {
  if (!FORMULA_GROUP.test(groupValue)) return undefined;
  const url = new URL('/app/common/search/search.nl', context.origin);
  url.searchParams.set('formulajoin', groupValue.slice(1));
  url.searchParams.set('filterformula', 'F');
  url.searchParams.set('field', 'formula');
  url.searchParams.set('useids', 'F');
  url.searchParams.set('searchtype', context.searchType);
  url.searchParams.set('ifrmcntnr', 'T');
  return url.href;
}

function parseFormulaCatalogueOptions(doc: Document, requireBaseEditor: boolean): ResultsFormulaCatalogue | undefined {
  const editors = doc.querySelectorAll('textarea#formula[name="formula"]');
  const sources = [...doc.querySelectorAll<HTMLElement>('.ns-dropdown[data-name="field"][data-options]')]
    .filter(source => !source.closest(RESULTS_OWNED_SELECTOR));
  if ((requireBaseEditor && editors.length !== 1) || sources.length !== 1) return undefined;
  const raw = sources[0].dataset.options;
  if (!raw) return undefined;
  let records: unknown;
  try { records = JSON.parse(raw); } catch { return undefined; }
  if (!Array.isArray(records) || !records.length || records.length > MAX_FORMULA_OPTIONS
    || records.some(record => !record || typeof record !== 'object'
      || typeof (record as Record<string, unknown>).value !== 'string'
      || typeof (record as Record<string, unknown>).text !== 'string')) return undefined;
  const parsed = parseFormulaDropdownOptions(raw);
  if (!parsed.length) return undefined;
  return {
    raw,
    options: parsed.filter(option => FORMULA_TOKEN.test(option.value)),
    groups: parsed.filter(option => FORMULA_GROUP.test(option.value)),
  };
}

/** Parses detached base Formula markup; it never inserts or executes response content. */
export function parseResultsFormulaCatalogueDocument(doc: Document): ResultsFormulaCatalogue | undefined {
  return parseFormulaCatalogueOptions(doc, true);
}

/** Child Formula-group pages expose the field catalogue but no base Formula editor. */
export function parseFormulaJoinCatalogueDocument(doc: Document): ResultsFormulaCatalogue | undefined {
  return parseFormulaCatalogueOptions(doc, false);
}

export function parseFormulaDropdownOptions(value: string | undefined): FormulaDropdownOption[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_FORMULA_OPTIONS).flatMap((candidate): FormulaDropdownOption[] => {
      if (!candidate || typeof candidate !== 'object') return [];
      const option = candidate as Record<string, unknown>;
      if (typeof option.value !== 'string' || !option.value || option.value.length > 500) return [];
      return [{
        value: option.value,
        text: typeof option.text === 'string' ? option.text.slice(0, 1_000) : undefined,
        textRaw: typeof option.textRaw === 'string' ? option.textRaw.slice(0, 1_000) : undefined,
        valueText: typeof option.valueText === 'string' ? option.valueText.slice(0, 1_000) : undefined,
      }];
    });
  } catch { return []; }
}

/** Only the historical Formula popup's field catalogue is attested. Results'
 * rffield values describe native search columns, not demonstrated Formula tokens.
 * Never normalize them into Formula syntax or use a write bridge as a reader. */
export function readFormulaCatalogue(field: HTMLInputElement | HTMLTextAreaElement): {
  options: FormulaDropdownOption[];
  source: HTMLElement;
  raw: string;
} | undefined {
  if (field.id !== 'formula') return undefined;
  const sources = [...field.ownerDocument.querySelectorAll<HTMLElement>('.ns-dropdown[data-name="field"][data-options]')]
    .filter(source => !source.closest(FORMULA_OWNED_SELECTOR));
  if (sources.length !== 1) return undefined;
  const raw = sources[0].dataset.options ?? '';
  const options = parseFormulaDropdownOptions(raw);
  return options.length ? { options, source: sources[0], raw } : undefined;
}
