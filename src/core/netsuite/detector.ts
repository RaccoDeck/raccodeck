export type NetSuiteEnvironment = 'production' | 'sandbox' | 'release-preview' | 'test-drive' | 'unknown';
import { detectNetSuiteUiMode, type NetSuiteUiMode } from './ui-mode';
import {
  detectNetSuiteDomainProfile,
  isNetSuiteHostname,
  type NetSuiteBuildProfile,
} from './hosts';

export type NetSuitePageType =
  | 'account-switcher'
  | 'dataset'
  | 'home'
  | 'record'
  | 'record-catalog'
  | 'saved-search'
  | 'script'
  | 'suiteql'
  | 'workbook'
  | 'workflow'
  | 'unknown';

export type NetSuiteBusinessRouteVariant =
  | 'account-switcher'
  | 'dataset'
  | 'home'
  | 'profile'
  | 'record-edit'
  | 'record-view'
  | 'record-catalog'
  | 'saved-search-editor'
  | 'saved-search-list'
  | 'saved-search-results'
  | 'script'
  | 'suiteql'
  | 'workbook'
  | 'workflow'
  | 'unknown';

/**
 * Business-level interpretation of a NetSuite URL. This intentionally keeps
 * transport details (for example a /next/app wrapper) out of the page family.
 */
export interface NetSuiteBusinessRoute {
  readonly pageType: NetSuitePageType;
  readonly variant: NetSuiteBusinessRouteVariant;
  readonly pathname: string;
  readonly recordId?: string;
  readonly recordType?: string;
}

export interface NetSuiteUrlContext {
  isNetSuite: boolean;
  accountId?: string;
  domainProfile: NetSuiteBuildProfile | 'unknown';
  environment: NetSuiteEnvironment;
  hostname: string;
  pageType: NetSuitePageType;
  uiMode: NetSuiteUiMode;
  url: string;
}

export { isNetSuiteHostname } from './hosts';

export function detectNetSuiteEnvironment(hostname: string): NetSuiteEnvironment {
  const first = hostname.split('.')[0]?.toLowerCase() ?? '';

  if (/^td\d+/.test(first)) return 'test-drive';
  if (/^tstdrv\d+/.test(first)) return 'test-drive';
  if (/-sb\d+-rp$/.test(first)) return 'release-preview';
  if (/-rp$/.test(first)) return 'release-preview';
  if (/-sb\d+$/.test(first)) return 'sandbox';
  if (/^\d+/.test(first)) return 'production';

  return 'unknown';
}

export function extractAccountId(hostname: string): string | undefined {
  const first = hostname.split('.')[0]?.toLowerCase() ?? '';
  const account = first.match(/^(?:[a-z]+\d+|\d+)(?:-[a-z0-9]+)*$/);
  return account ? account[0].replaceAll('-', '_').toUpperCase() : undefined;
}

function getBusinessPath(pathname: string): string {
  const lowerPath = pathname.toLowerCase();
  return lowerPath.startsWith('/next/app/') ? lowerPath.slice('/next'.length) : lowerPath;
}

export function detectNetSuiteBusinessRoute(urlLike: string): NetSuiteBusinessRoute {
  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    return { pageType: 'unknown', pathname: '', variant: 'unknown' };
  }

  const transportPath = parsed.pathname.toLowerCase();
  const path = getBusinessPath(transportPath);
  const href = parsed.href.toLowerCase();

  if (path.includes('/app/login/secure/myroles/')) {
    return { pageType: 'account-switcher', pathname: transportPath, variant: 'account-switcher' };
  }
  if (transportPath === '/next/profile' || transportPath.startsWith('/next/profile/')) {
    return { pageType: 'account-switcher', pathname: transportPath, variant: 'profile' };
  }
  if (
    path === '/app/center/card.nl' ||
    path.endsWith('/app/center/card.nl') ||
    transportPath === '/next' ||
    transportPath === '/next/' ||
    transportPath === '/next/home' ||
    transportPath.startsWith('/next/home/') ||
    transportPath === '/next/dashboard' ||
    transportPath.startsWith('/next/dashboard/')
  ) {
    return { pageType: 'home', pathname: transportPath, variant: 'home' };
  }
  if (
    path.includes('/app/common/search/savedsearchlist.nl') ||
    transportPath === '/next/saved-search' ||
    transportPath === '/next/saved-search/'
  ) {
    return { pageType: 'saved-search', pathname: transportPath, variant: 'saved-search-list' };
  }
  if (
    path.includes('/app/common/search/adhocsearchresults.nl')
    || path.includes('/app/common/search/searchresults.nl')
    || path.includes('/app/common/search/savedsearchresults.nl')
    || transportPath.startsWith('/next/saved-search-results')
  ) {
    return { pageType: 'saved-search', pathname: transportPath, variant: 'saved-search-results' };
  }
  if (
    path.includes('/app/common/search/search.nl')
    || path.includes('/app/common/search/savedsearch.nl')
    || transportPath.startsWith('/next/saved-search/')
    || transportPath.startsWith('/next/search/')
  ) {
    return { pageType: 'saved-search', pathname: transportPath, variant: 'saved-search-editor' };
  }
  if (path.includes('/app/common/scripting/script')) {
    return { pageType: 'script', pathname: transportPath, variant: 'script' };
  }
  if (path.includes('/app/recordscatalog/')) {
    return { pageType: 'record-catalog', pathname: transportPath, variant: 'record-catalog' };
  }
  if (path.includes('/app/common/dataset/') || href.includes('/usr-api/datasets/')) {
    return { pageType: 'dataset', pathname: transportPath, variant: 'dataset' };
  }
  if (path.includes('/app/common/reporting/workbook')) {
    return { pageType: 'workbook', pathname: transportPath, variant: 'workbook' };
  }
  if (path.includes('/app/common/workflow/')) {
    return { pageType: 'workflow', pathname: transportPath, variant: 'workflow' };
  }
  if (href.includes('suiteql')) {
    return { pageType: 'suiteql', pathname: transportPath, variant: 'suiteql' };
  }

  const nextRecord = transportPath.match(/^\/next\/(?:records\/)?([a-z0-9_-]+)\/(?:edit\/(\d+|new|create)|(\d+|new|create)(?:\/edit)?)\/?$/i);
  if (nextRecord && nextRecord[1] !== 'home' && nextRecord[1] !== 'dashboard' && nextRecord[1] !== 'profile') {
    const isEdit = parsed.searchParams.get('e')?.toLowerCase() === 't'
      || transportPath.includes('/edit')
      || transportPath.endsWith('/create')
      || transportPath.endsWith('/new');
    const idOrAction = nextRecord[2] ?? nextRecord[3];
    const recordId = idOrAction && /^\d+$/.test(idOrAction) ? decodeURIComponent(idOrAction) : undefined;
    return {
      pageType: 'record',
      pathname: transportPath,
      recordId,
      recordType: nextRecord[1],
      variant: isEdit ? 'record-edit' : 'record-view',
    };
  }
  if (path.startsWith('/app/')) {
    return {
      pageType: 'record',
      pathname: transportPath,
      recordId: parsed.searchParams.get('id') ?? undefined,
      variant: parsed.searchParams.get('e')?.toLowerCase() === 't' ? 'record-edit' : 'record-view',
    };
  }

  return { pageType: 'unknown', pathname: transportPath, variant: 'unknown' };
}

export function detectNetSuitePageType(urlLike: string): NetSuitePageType {
  return detectNetSuiteBusinessRoute(urlLike).pageType;
}

export function getNetSuiteUrlContext(urlLike: string, root?: ParentNode): NetSuiteUrlContext {
  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    return {
      isNetSuite: false,
      domainProfile: 'unknown',
      environment: 'unknown',
      hostname: '',
      pageType: 'unknown',
      uiMode: 'unknown',
      url: urlLike,
    };
  }

  const hostname = parsed.hostname;
  const isNetSuite = isNetSuiteHostname(hostname);

  return {
    isNetSuite,
    accountId: isNetSuite ? extractAccountId(hostname) : undefined,
    domainProfile: detectNetSuiteDomainProfile(hostname) ?? 'unknown',
    environment: isNetSuite ? detectNetSuiteEnvironment(hostname) : 'unknown',
    hostname,
    pageType: isNetSuite ? detectNetSuitePageType(parsed.href) : 'unknown',
    uiMode: root ? detectNetSuiteUiMode(root, parsed.href) : 'unknown',
    url: parsed.href,
  };
}

export type SiblingEnvironmentKey = 'prd' | 'sb1' | 'sb2' | 'sb3' | 'rp';

export interface SiblingEnvironmentTarget {
  key: SiblingEnvironmentKey;
  label: string;
  url: string;
}

export function resolveSiblingEnvironmentUrl(urlLike: string, targetEnv: SiblingEnvironmentKey): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    return undefined;
  }

  const hostParts = parsed.hostname.toLowerCase().split('.');
  if (hostParts.length < 3 || !parsed.hostname.toLowerCase().includes('netsuite.com')) return undefined;

  const subdomain = hostParts[0];
  const match = subdomain.match(/^(\d+)(?:-([a-z0-9]+))?$/);
  if (!match) return undefined;

  const accountId = match[1];
  const currentSuffix = match[2]?.toLowerCase() ?? 'prd';
  if (currentSuffix === targetEnv) return undefined;

  const newSubdomain = targetEnv === 'prd' ? accountId : `${accountId}-${targetEnv}`;
  hostParts[0] = newSubdomain;

  const newUrl = new URL(parsed.toString());
  newUrl.hostname = hostParts.join('.');
  return newUrl.toString();
}

export function getSiblingEnvironmentTargets(urlLike: string): SiblingEnvironmentTarget[] {
  const targets: { key: SiblingEnvironmentKey; label: string }[] = [
    { key: 'prd', label: 'Production' },
    { key: 'sb1', label: 'Sandbox 1' },
    { key: 'sb2', label: 'Sandbox 2' },
    { key: 'sb3', label: 'Sandbox 3' },
    { key: 'rp', label: 'Release Preview' },
  ];

  const results: SiblingEnvironmentTarget[] = [];
  for (const t of targets) {
    const url = resolveSiblingEnvironmentUrl(urlLike, t.key);
    if (url) {
      results.push({ key: t.key, label: t.label, url });
    }
  }
  return results;
}
