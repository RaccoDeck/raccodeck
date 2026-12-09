import { isKnownRecordEditRoute } from './record-action-route';
import { detectNetSuitePageType, getNetSuiteUrlContext, type NetSuitePageType } from './detector';

export type RecordActionFamily =
  | 'custom-record-entry'
  | 'custom-transaction'
  | 'saved-search-edit'
  | 'standard-record'
  | 'transaction'
  | 'unknown';

export interface NativeRecordActionBarTarget {
  element: HTMLElement;
  mode: 'after' | 'append';
}

export interface NetSuiteRecordActionContext {
  customtype?: string;
  hasNativeActionsBar: boolean;
  isEligibleRecordPage: boolean;
  isLoginLike: boolean;
  isNoticeLike: boolean;
  isScriptletLike: boolean;
  isTransaction: boolean;
  pageType: NetSuitePageType;
  recordFamily: RecordActionFamily;
  recordId?: string;
  recordType?: string;
  rectype?: string;
  url: string;
}

/** Discovery only, never permission to submit. Execution requires the active
 * write owner, current native/session evidence and a matching durable intent. */
export function canOfferRecordEditAndSave(context: Pick<NetSuiteRecordActionContext,
  'url' | 'pageType' | 'recordId' | 'recordFamily' | 'isEligibleRecordPage'>): boolean {
  try {
    return !isKnownRecordEditRoute(context.url) && context.pageType === 'record' && /^[1-9]\d{0,19}$/.test(context.recordId ?? '')
      && context.recordFamily !== 'unknown' && context.recordFamily !== 'saved-search-edit'
      && (context.isEligibleRecordPage || new URL(context.url).pathname.startsWith('/next/'));
  } catch { return false; }
}

const TRANSACTION_PATH_PATTERN = /\/app\/accounting\/transactions\//i;
const NEXT_RECORD_PATH_PATTERN = /^\/next\/(?:records\/)?([a-z0-9_-]+)\/(?:edit\/(\d+|new|create)|(\d+|new|create)(?:\/edit)?)\/?$/i;
const NEXT_TRANSACTION_SLUGS = new Set([
  'assembly-build',
  'assembly-unbuild',
  'bin-transfer',
  'bin-worksheet',
  'cash-refund',
  'cash-sale',
  'check',
  'credit-memo',
  'customer-deposit',
  'customer-payment',
  'customer-refund',
  'deposit',
  'estimate',
  'inventory-adjustment',
  'inventory-cost-revaluation',
  'inventory-transfer',
  'invoice',
  'item-fulfillment',
  'item-receipt',
  'journal-entry',
  'opportunity',
  'purchase-order',
  'requisition',
  'return-authorization',
  'sales-order',
  'transfer-order',
  'vendor-bill',
  'vendor-credit',
  'vendor-payment',
  'vendor-prepayment',
  'vendor-prepayment-application',
  'vendor-return-authorization',
  'work-order',
  'work-order-close',
  'work-order-completion',
  'work-order-issue',
]);

export function getNextRecordRoute(parsed: URL): { recordId?: string; recordType: string; slug: string; transaction: boolean } | undefined {
  const match = parsed.pathname.match(NEXT_RECORD_PATH_PATTERN);
  if (!match) return undefined;
  const slug = match[1].toLowerCase();
  if (slug === 'home' || slug === 'dashboard' || slug === 'profile' || slug === 'saved-search' || slug === 'saved-search-results' || slug === 'search') return undefined;
  const idOrAction = match[2] ?? match[3];
  return {
    recordId: idOrAction && /^\d+$/.test(idOrAction) ? idOrAction : undefined,
    recordType: slug.replace(/[-_]/g, ''),
    slug,
    transaction: NEXT_TRANSACTION_SLUGS.has(slug),
  };
}

function getElementLabel(element: HTMLElement): string {
  if (element.tagName === 'INPUT') {
    return (element as HTMLInputElement).value || element.getAttribute('aria-label') || element.title || '';
  }
  return element.textContent || element.getAttribute('aria-label') || element.title || '';
}

function isVisibleElement(element: HTMLElement): boolean {
  if (element.hidden) return false;
  if (element.getAttribute('aria-hidden') === 'true') return false;
  const style = element.getAttribute('style') ?? '';
  if (/display\s*:\s*none/i.test(style) || /visibility\s*:\s*hidden/i.test(style)) return false;
  return true;
}

function getTopLevelActionContainer(element: HTMLElement): HTMLElement {
  const body = element.ownerDocument.body;
  const ojButton = element.closest<HTMLElement>('oj-button, oj-menu-button, .oj-toolbar-item');
  if (ojButton && ojButton !== body && ojButton.parentElement) return ojButton;
  const tdContainer = element.closest<HTMLElement>('td');
  if (tdContainer && tdContainer !== body && tdContainer.parentElement) return tdContainer;
  const buttonMenuContainer = element.closest<HTMLElement>('.uir-button-menu, .uir-button');
  if (buttonMenuContainer && buttonMenuContainer !== body && buttonMenuContainer.parentElement) return buttonMenuContainer;
  const container = element.closest<HTMLElement>('.ns-menuitem, .ns-menu-item, .uir-menu-item, li[role="none"], li[role="presentation"], li');
  if (container && container !== body && container.parentElement) return container;
  return element;
}

export function isPortletElement(element: HTMLElement): boolean {
  return Boolean(
    element.closest(
      '.portlet, .uir-portlet, .ns-portlet, .dashboard-portlet, .uir-dashboard-portlet, .portlet-container, .portlet-body, [data-portlet], [data-portlet-id], [data-portlet-type], [id*="portlet"], [id*="Portlet"], [id*="PORTLET"]'
    )
  );
}

function getNativeActionBars(root: ParentNode): HTMLElement[] {
  const buttonParents = Array.from(
    root.querySelectorAll<HTMLElement>(
      '#submitter, #secondarysubmitter, #btn_multibutton_submitter, button.uir-button[data-button-type="primary"], button.oj-button-primary, button[data-automation-id*="save" i], #secondarycancel, #cancel, #autofill'
    ),
  ).map((btn) => btn.parentElement).filter((parent): parent is HTMLElement => Boolean(parent));

  const bars = [
    ...buttonParents,
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-page-title-buttons')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-page-title-secondary-actions')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.ns-header-actions, .ns-page-header-actions')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="page-header-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-buttons')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-header-buttons > table > tbody > tr')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-header-buttons table tr')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-header-buttons')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir_control_bar > tbody > tr, .uir_control_bar tr, table.uir_control_bar tr')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir-control-bar > tbody > tr, .uir-control-bar tr, table.uir-control-bar tr')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.uir_control_bar, .uir-control-bar, .uir-button-bar, #div__controlbar')),
    ...Array.from(root.querySelectorAll<HTMLElement>('#footer_actions_form .uir_control_bar, #footer_actions_form')),
    // NetSuite Next native headers and toolbars
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="header-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('oj-toolbar[data-automation-id="header-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="record-header-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-testid="record-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="button-bar"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.ns-ui-toolkit-header__actions')),
    ...Array.from(root.querySelectorAll<HTMLElement>('oj-toolbar')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="search-actions"]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.ns-ui-omni-box-bottom-bar')),
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-automation-id="omni-box"]')),
  ].filter((bar) => isVisibleElement(bar) && !isPortletElement(bar));

  bars.sort((a, b) => {
    const aFooter = Boolean(a.closest('#footer_actions_form, #footer_actions, [data-automation-id="footer-actions"]'));
    const bFooter = Boolean(b.closest('#footer_actions_form, #footer_actions, [data-automation-id="footer-actions"]'));
    if (aFooter && !bFooter) return 1;
    if (!aFooter && bFooter) return -1;
    return 0;
  });

  return Array.from(new Set(bars));
}

export function findNativeRecordActionBarTarget(root: ParentNode = document): NativeRecordActionBarTarget | undefined {
  const actionBars = getNativeActionBars(root);
  for (const actionBar of actionBars) {
    const nativeActions = Array.from(
      actionBar.querySelectorAll<HTMLElement>('button, a, input[type="button"], input[type="submit"], .uir-button, .pgBntB, oj-button'),
    ).find((element) => {
      if (!isVisibleElement(element)) return false;
      const label = getElementLabel(element).replace(/\s+/g, ' ').trim();
      return /^actions$/i.test(label) || /^more actions$/i.test(label) || /^\.\.\.$/.test(label) || label === '…';
    });
    if (nativeActions) return { element: getTopLevelActionContainer(nativeActions), mode: 'after' };
  }

  for (const actionBar of actionBars) {
    const visibleButtons = Array.from(
      actionBar.querySelectorAll<HTMLElement>('button, a, input[type="button"], input[type="submit"], .uir-button, .pgBntB, oj-button'),
    ).filter(isVisibleElement);
    const lastNativeButton = visibleButtons[visibleButtons.length - 1];
    if (lastNativeButton) return { element: getTopLevelActionContainer(lastNativeButton), mode: 'after' };
  }

  const fallbackActionBar = actionBars[0];
  if (fallbackActionBar) return { element: fallbackActionBar, mode: 'append' };

  const titleSelectors = [
    '#ns-dashboard-heading-panel',
    'td.pagetitle',
    '.uir-page-title',
    'h1.title_text',
    '.title_text',
    '.uir-list-title',
    'td.uir-list-title',
    '[data-widget="PageTitle"]',
    '[data-widget="RecordHeader"]',
    '.uir-list-header',
    '#div__title',
    '#div__header',
    // NetSuite Next title and header targets
    '[data-automation-id="header-title-wrapper"]',
    '[data-testid="record-header"]',
    '[data-automation-id="page-title"]',
    '[data-automation-id="record-header"]',
    'header.ns-record-header',
    '.ns-ui-toolkit-header',
    'header.ns-ui-toolkit-header',
    'header[data-automation-id="header-title-wrapper"]',
    '[data-automation-id="ns-ui-header-title-text"]',
  ];
  for (const selector of titleSelectors) {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(selector));
    const candidate = candidates.find((el) => isVisibleElement(el) && !isPortletElement(el));
    if (!candidate) continue;
    if (candidate.tagName === 'TABLE' || candidate.tagName === 'TBODY' || candidate.tagName === 'TR') {
      const innerCell = candidate.querySelector<HTMLElement>('td.pagetitle, td.uir-list-title, td');
      if (innerCell && isVisibleElement(innerCell) && !isPortletElement(innerCell)) return { element: innerCell, mode: 'append' };
    }
    return { element: candidate, mode: 'append' };
  }

  // If root is the top host document containing an embedded classicIframe, delegate to its document
  try {
    const iframe = 'querySelector' in root ? (root as ParentNode).querySelector<HTMLIFrameElement>('iframe#classicIframe') : null;
    if (iframe?.contentDocument?.body) {
      const iframeTarget = findNativeRecordActionBarTarget(iframe.contentDocument);
      if (iframeTarget) return iframeTarget;
    }
  } catch {}

  return undefined;
}

export function isNetSuiteNoticePage(root: ParentNode = document): boolean {
  const doc = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
    ? root as Document
    : root.ownerDocument ?? document;
  const title = (doc.title || '').trim().toLowerCase();
  const body = doc.body;
  if (!body) return false;
  const bodyText = body.innerText || body.textContent || '';
  const isNoticeShell =
    title === 'notice' ||
    body.classList.contains('uir-error-page') ||
    body.classList.contains('error-page') ||
    Boolean(doc.querySelector('.uir-error-page, .error-page'));
  return isNoticeShell && /permission violation|record does not exist|page not found|you need\s+the|unexpected error/i.test(bodyText);
}

export function getRecordIdFromUrl(urlLike: string): string | undefined {
  try {
    const parsed = new URL(urlLike);
    return parsed.searchParams.get('id') ?? getNextRecordRoute(parsed)?.recordId;
  } catch {
    return undefined;
  }
}

export function isTransactionPageUrl(urlLike: string): boolean {
  try {
    const parsed = new URL(urlLike);
    return TRANSACTION_PATH_PATTERN.test(parsed.pathname) || getNextRecordRoute(parsed)?.transaction === true;
  } catch {
    return false;
  }
}

function getPathRecordType(pathname: string): string | undefined {
  const name = pathname.split('/').pop()?.replace(/\.nl$/i, '');
  return name || undefined;
}

function isLoginLikeUrl(parsed: URL): boolean {
  return /\/app\/login\//i.test(parsed.pathname);
}

function isScriptletLikeUrl(parsed: URL): boolean {
  return /\/scriptlet\.nl$/i.test(parsed.pathname);
}

function getRecordActionFamily(
  parsed: URL,
  pageType: NetSuitePageType,
  recordId: string | undefined,
  rectype: string | undefined,
  customtype: string | undefined,
): RecordActionFamily {
  const path = parsed.pathname.toLowerCase();
  const nextRecord = getNextRecordRoute(parsed);
  if (nextRecord) return nextRecord.transaction ? 'transaction' : 'standard-record';
  if (path.endsWith('/app/common/custom/custrecordentry.nl') && rectype) return 'custom-record-entry';
  if (path.endsWith('/app/accounting/transactions/custom.nl') && customtype) return 'custom-transaction';
  if (path.includes('/app/common/search/search.nl') && recordId) return 'saved-search-edit';
  if (path.includes('/app/accounting/transactions/')) return 'transaction';
  if (path.includes('/app/setup/') || path.includes('/app/common/custom/') || path.includes('/app/common/scripting/')) {
    return 'unknown';
  }
  if (pageType === 'record') return 'standard-record';
  if (path.startsWith('/next/')) return 'standard-record';
  return 'unknown';
}

export function getNetSuiteRecordActionContext(urlLike: string, root: ParentNode = document): NetSuiteRecordActionContext {
  let parsed: URL;
  try {
    parsed = new URL(urlLike, location.href);
  } catch {
    return {
      hasNativeActionsBar: false,
      isEligibleRecordPage: false,
      isLoginLike: false,
      isNoticeLike: false,
      isScriptletLike: false,
      isTransaction: false,
      pageType: 'unknown',
      recordFamily: 'unknown',
      url: urlLike,
    };
  }

  const detected = getNetSuiteUrlContext(parsed.href, root);
  const pageType = detected.pageType || detectNetSuitePageType(parsed.href);
  const nextRecord = getNextRecordRoute(parsed);
  let recordId = parsed.searchParams.get('id') ?? nextRecord?.recordId;
  let rectype = parsed.searchParams.get('rectype') ?? undefined;
  let customtype = parsed.searchParams.get('customtype') ?? undefined;

  // If no recordId was found on host URL, check embedded classicIframe if present
  if (!recordId && root) {
    try {
      const iframe = 'querySelector' in root ? (root as ParentNode).querySelector<HTMLIFrameElement>('iframe#classicIframe') : null;
      if (iframe?.src) {
        const iframeRecordId = getRecordIdFromUrl(iframe.src);
        if (iframeRecordId) {
          recordId = iframeRecordId;
          const iframeUrl = new URL(iframe.src, parsed.href);
          rectype ??= iframeUrl.searchParams.get('rectype') ?? undefined;
          customtype ??= iframeUrl.searchParams.get('customtype') ?? undefined;
        }
      } else if (iframe?.contentDocument?.location?.href) {
        const iframeRecordId = getRecordIdFromUrl(iframe.contentDocument.location.href);
        if (iframeRecordId) {
          recordId = iframeRecordId;
          const iframeUrl = new URL(iframe.contentDocument.location.href);
          rectype ??= iframeUrl.searchParams.get('rectype') ?? undefined;
          customtype ??= iframeUrl.searchParams.get('customtype') ?? undefined;
        }
      }
    } catch {}
  }

  const recordFamily = getRecordActionFamily(parsed, pageType, recordId, rectype, customtype);
  const isLoginLike = isLoginLikeUrl(parsed);
  const isScriptletLike = isScriptletLikeUrl(parsed);
  const isNoticeLike = isNetSuiteNoticePage(root);
  const hasNativeActionsBar = Boolean(findNativeRecordActionBarTarget(root));

  return {
    customtype,
    hasNativeActionsBar,
    isEligibleRecordPage: hasNativeActionsBar && !isLoginLike && !isScriptletLike && !isNoticeLike && (recordFamily !== 'unknown' || parsed.pathname.startsWith('/next/')),
    isLoginLike,
    isNoticeLike,
    isScriptletLike,
    isTransaction: recordFamily === 'transaction' || recordFamily === 'custom-transaction',
    pageType,
    recordFamily,
    recordId,
    recordType: rectype ?? customtype ?? nextRecord?.recordType ?? getPathRecordType(parsed.pathname),
    rectype,
    url: parsed.href,
  };
}
