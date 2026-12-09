import { isNetSuiteHostname } from './hosts';

export type NetSuiteUiMode = 'classic' | 'redwood' | 'next' | 'unknown';

function getDocument(root: ParentNode): Document | undefined {
  if ('ownerDocument' in root && root.ownerDocument) return root.ownerDocument;
  if ('nodeType' in root && root.nodeType === Node.DOCUMENT_NODE) return root as Document;
  return typeof document === 'undefined' ? undefined : document;
}

function getBodyClassText(root: ParentNode): string {
  const doc = getDocument(root);
  return doc?.body?.className?.toString().toLowerCase() ?? '';
}

function hasRedwoodAsset(root: ParentNode): boolean {
  return Array.from(root.querySelectorAll<HTMLLinkElement | HTMLScriptElement>('link[href], script[src]')).some((node) => {
    const source = node instanceof HTMLLinkElement ? node.href : node.src;
    return /(?:\/redwood\/|skin=redwood|\/uiredwood\/|RedwoodIcon\.svg)/i.test(source);
  });
}

function getExplicitTheme(pageTheme?: string, headerTheme?: string): NetSuiteUiMode | undefined {
  const explicitTheme = pageTheme || headerTheme;
  if (explicitTheme === 'next') return 'next';
  if (explicitTheme === 'redwood') return 'redwood';
  if (explicitTheme === 'refreshed' || explicitTheme === 'classic') return 'classic';
  return undefined;
}

function detectRouteUiMode(url: string | undefined): NetSuiteUiMode | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!isNetSuiteHostname(parsed.hostname)) return undefined;
    if (/^\/next(?:\/|$)/i.test(parsed.pathname)) return 'next';
    if (/^\/app(?:\/|$)/i.test(parsed.pathname)) return 'classic';
  } catch {
    return undefined;
  }
  return undefined;
}

export function detectNetSuiteUiMode(
  root: ParentNode = document,
  url?: string,
): NetSuiteUiMode {
  const doc = getDocument(root);
  const bodyClasses = getBodyClassText(root);
  const pageTheme = doc?.body?.getAttribute('data-page-theme')?.toLowerCase();
  const headerTheme = doc?.body?.getAttribute('data-header')?.toLowerCase();
  const explicitTheme = getExplicitTheme(pageTheme, headerTheme);

  if (explicitTheme) {
    return explicitTheme;
  }

  if (
    root.querySelector(
      [
        '[data-ns-next-ui]',
        '[data-ns-ui="next"]',
        '[data-widget="ApplicationShell"]',
        '#classicIframe',
        'oj-form-layout',
        'oj-table',
        '[data-automation-id^="ns-"]',
        '[data-automation-id="header-actions"]',
      ].join(','),
    ) ||
    bodyClasses.includes('next-ui') ||
    bodyClasses.includes('ns-ui-host-body') ||
    bodyClasses.includes('oj-web-applayout-body') ||
    bodyClasses.includes('oj-sp-theme')
  ) {
    return 'next';
  }

  if (
    root.querySelector(
      [
        '[data-widget="ApplicationHeader"]',
        '[data-widget="GlobalNavigation"]',
        '[data-widget="NetsuiteSystemHeader"]',
        '[data-widget="GridRowSegment"]',
        '[data-widget="Popover"][role="dialog"]',
        'button.uir-button[data-button-type]',
        '.ns-header',
        '.ns-nav',
      ].join(','),
    ) ||
    hasRedwoodAsset(root) ||
    bodyClasses.includes('redwood')
  ) {
    return 'redwood';
  }

  if (
    root.querySelector(
      [
        '.uir-page-title',
        '.uir-record-id',
        '.uir-record-type',
        '.uir-field',
        '[id$="_fs_lbl_uir_label"]',
        '[id$="_fs_lbl"]',
      ].join(','),
    ) ||
    bodyClasses.includes('uir-')
  ) {
    return 'classic';
  }

  // A retained iframe document can remain readable after NetSuite protects
  // Document.location. An unavailable route must not make DOM consumers throw.
  try {
    return detectRouteUiMode(url ?? doc?.location?.href) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export function isNetSuiteNext(doc: Document = document): boolean {
  try {
    const url = doc.location?.pathname?.toLowerCase() || (typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '');
    return url.includes('/next/') || Boolean(doc.getElementById('classicIframe'));
  } catch {
    return false;
  }
}

export function getTargetDocument(doc: Document = document): Document {
  if (isNetSuiteNext(doc)) {
    const iframe = doc.getElementById('classicIframe') as HTMLIFrameElement | null;
    if (iframe?.contentDocument) {
      return iframe.contentDocument;
    }
  }
  return doc;
}
