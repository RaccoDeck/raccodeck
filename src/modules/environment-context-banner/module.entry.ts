import { normalizeText as cleanText } from '../../core/utils/text';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getFeatureHostDocument as getHostDocument } from '../../core/dom/document';
import { getNetSuiteUrlContext, getSiblingEnvironmentTargets, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

const BANNER_ATTR = 'data-nsp-environment-context-banner';
const bannerLeases = new WeakMap<Document, OverlayLease>();
let activeDocument: Document | null = null;

export type EnvironmentPageState = 'login' | 'netsuite' | 'notice' | 'permission' | 'security' | 'unknown';
export type ReleasePreviewSignalState = 'available' | 'current' | 'none';

export interface ReleasePreviewSignal {
  source?: 'environment' | 'visible-page';
  state: ReleasePreviewSignalState;
}

export interface EnvironmentContextBannerModel {
  context: NetSuiteUrlContext;
  pageState: EnvironmentPageState;
  releasePreview: ReleasePreviewSignal;
  role?: string;
  title: string;
}

function pageText(root: ParentNode): string {
  const body = root instanceof Document ? root.body : root.querySelector?.('body');
  return cleanText(body?.textContent).slice(0, 3000);
}

export function detectEnvironmentPageState(root: ParentNode = document, url = location.href): EnvironmentPageState {
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    parsed = undefined;
  }
  const path = parsed?.pathname.toLowerCase() ?? '';
  const text = pageText(root).toLowerCase();

  if (/mfa|multi-factor|passkey|security question|verification code/.test(text)) return 'security';
  if (/permission violation|insufficient permission|you do not have permission|need the .* permission/.test(text)) return 'permission';
  if (/\bnotice\b|unexpected error|an error has occurred/.test(text)) return 'notice';
  if (path.includes('/login') || root.querySelector('input[type="password"]')) return 'login';
  if (parsed) return 'netsuite';
  return 'unknown';
}

function findVisibleRole(root: ParentNode): string | undefined {
  const extractRoleName = (value: string): string | undefined => {
    const quotedRoleName = value.match(/"roleName"\s*:\s*"([^"]{1,120})"/i);
    if (quotedRoleName) return cleanText(quotedRoleName[1]);
    return undefined;
  };

  const selectors = [
    '[data-role-name]',
    '[data-ns-role]',
    '[aria-label*="role" i]',
    '[title*="role" i]',
    '#spn_cRR_d1',
  ];
  for (const selector of selectors) {
    const text = cleanText(root.querySelector<HTMLElement>(selector)?.textContent);
    const roleName = extractRoleName(text);
    if (roleName) return roleName;
    if (text && text.length <= 120) return text;
  }
  return extractRoleName(pageText(root));
}

function collectReleasePreviewText(root: ParentNode): string {
  const visibleText = pageText(root);
  const attributes = Array.from(root.querySelectorAll<HTMLElement>('[aria-label], [title], [data-environment], [data-account], [data-role-name]'))
    .flatMap((element) => [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.getAttribute('data-environment'),
      element.getAttribute('data-account'),
      element.getAttribute('data-role-name'),
    ])
    .filter((value): value is string => Boolean(value));
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).map((link) => link.href);
  return [visibleText, ...attributes, ...links].join(' ');
}

export function detectReleasePreviewSignal(
  root: ParentNode = document,
  context: NetSuiteUrlContext = getNetSuiteUrlContext(location.href, root),
): ReleasePreviewSignal {
  if (context.environment === 'release-preview') {
    return { source: 'environment', state: 'current' };
  }

  const text = collectReleasePreviewText(root);
  if (
    /\brelease\s+preview\b/i.test(text) ||
    /\b\d+_RP\b/i.test(text) ||
    /(?:^|[/:.-])[a-z0-9-]+-rp\.app\.netsuite\.com\b/i.test(text)
  ) {
    return { source: 'visible-page', state: 'available' };
  }

  return { state: 'none' };
}

export function buildEnvironmentContextBannerModel(
  root: ParentNode = document,
  url = location.href,
): EnvironmentContextBannerModel {
  const context = getNetSuiteUrlContext(url, root);
  const rootDocument = root instanceof Document ? root : root.ownerDocument;
  return {
    context,
    pageState: detectEnvironmentPageState(root, url),
    releasePreview: detectReleasePreviewSignal(root, context),
    role: findVisibleRole(root),
    title: cleanText(rootDocument?.title) || context.pageType,
  };
}

function labelForReleasePreviewSignal(signal: ReleasePreviewSignal): string | undefined {
  switch (signal.state) {
    case 'current':
      return t('environmentContextReleasePreviewCurrent', 'Release Preview account');
    case 'available':
      return t('environmentContextReleasePreviewAvailable', 'Release Preview available');
    default:
      return undefined;
  }
}

function labelForState(state: EnvironmentPageState): string {
  switch (state) {
    case 'login':
      return 'Login page';
    case 'notice':
      return 'Notice/error page';
    case 'permission':
      return 'Permission page';
    case 'security':
      return 'Security setup page';
    case 'netsuite':
      return 'NetSuite page';
    default:
      return 'Unknown page';
  }
}

export function renderEnvironmentContextBanner(root: Document = document, url = location.href): boolean {
  const existingBanner = root.querySelector<HTMLElement>(`[${BANNER_ATTR}="1"]`);
  const activeLease = bannerLeases.get(root);
  if (
    existingBanner &&
    activeLease &&
    !activeLease.released &&
    activeLease.host.isConnected &&
    activeLease.host.contains(existingBanner)
  ) {
    return true;
  }
  if (existingBanner || activeLease) cleanupEnvironmentContextBanner(root);
  if (!root.body) return false;

  const model = buildEnvironmentContextBannerModel(root, url);
  if (!model.context.isNetSuite) return false;

  let lease = bannerLeases.get(root);
  if (lease?.released || !lease?.host.isConnected) {
    lease?.release();
    bannerLeases.delete(root);
    lease = undefined;
  }
  lease ??= claimOverlay({
    document: root,
    owner: 'environment-context-banner',
    slot: 'banner',
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.bottomStart,
  });
  bannerLeases.set(root, lease);

  const banner = root.createElement('aside');
  banner.setAttribute(BANNER_ATTR, '1');
  banner.style.background = '#0f172a';
  banner.style.border = '1px solid #334155';
  banner.style.borderRadius = '6px';
  banner.style.boxShadow = '0 10px 30px rgba(15, 23, 42, 0.25)';
  banner.style.color = '#f8fafc';
  banner.style.display = 'flex';
  banner.style.flexWrap = 'wrap';
  banner.style.font = '12px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  banner.style.gap = '8px';
  banner.style.maxWidth = 'min(760px, calc(100vw - 24px))';
  banner.style.padding = '8px 10px';

  const summary = root.createElement('strong');
  summary.textContent = labelForState(model.pageState);
  banner.append(summary);

  const values = [
    model.context.accountId ? `Account ${model.context.accountId}` : undefined,
    model.context.environment,
    labelForReleasePreviewSignal(model.releasePreview),
    model.context.uiMode,
    model.context.pageType,
    model.role ? `Role ${model.role}` : undefined,
  ].filter((value): value is string => Boolean(value));

  for (const value of values) {
    const span = root.createElement('span');
    span.textContent = value;
    banner.append(span);
  }

  const dismiss = root.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = 'Dismiss';
  dismiss.style.background = '#1e293b';
  dismiss.style.border = '1px solid #475569';
  dismiss.style.borderRadius = '4px';
  dismiss.style.color = '#f8fafc';
  dismiss.style.cursor = 'pointer';
  dismiss.style.font = 'inherit';
  dismiss.style.marginLeft = 'auto';
  dismiss.addEventListener('click', () => cleanupEnvironmentContextBanner(root));
  banner.append(dismiss);

  lease.host.append(banner);
  return true;
}

export function cleanupEnvironmentContextBanner(root: Document = document): void {
  root.querySelectorAll<HTMLElement>(`[${BANNER_ATTR}="1"]`).forEach((banner) => banner.remove());
  bannerLeases.get(root)?.release();
  bannerLeases.delete(root);
}

export function renderEnvironmentContextPanel(
  container: HTMLElement,
  sourceDocument: Document = container.ownerDocument,
  url = sourceDocument.location?.href || location.href,
): void {
  const model = buildEnvironmentContextBannerModel(sourceDocument, url);
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  const table = panelDocument.createElement('table');
  const rows = [
    ['Page state', labelForState(model.pageState)],
    ['Host', model.context.hostname],
    ['Account', model.context.accountId ?? '(unknown)'],
    ['Environment', model.context.environment],
    ['Release Preview', labelForReleasePreviewSignal(model.releasePreview) ?? '(not detected)'],
    ['Page type', model.context.pageType],
    ['UI mode', model.context.uiMode],
    ['Role', model.role ?? '(not visible)'],
  ];
  for (const [label, value] of rows) {
    const row = panelDocument.createElement('tr');
    const th = panelDocument.createElement('th');
    th.textContent = label;
    const td = panelDocument.createElement('td');
    td.textContent = value;
    row.append(th, td);
    table.append(row);
  }
  root.append(table);

  const siblings = getSiblingEnvironmentTargets(url);
  if (siblings.length > 0) {
    const siblingSection = panelDocument.createElement('div');
    siblingSection.className = 'nsp-sibling-environments';
    siblingSection.style.marginTop = '12px';
    siblingSection.style.paddingTop = '10px';
    siblingSection.style.borderTop = '1px solid #334155';

    const heading = panelDocument.createElement('strong');
    heading.textContent = 'Sibling Environments:';
    heading.style.display = 'block';
    heading.style.marginBottom = '6px';
    heading.style.fontSize = '12px';
    siblingSection.append(heading);

    const linksContainer = panelDocument.createElement('div');
    linksContainer.style.display = 'flex';
    linksContainer.style.flexWrap = 'wrap';
    linksContainer.style.gap = '6px';

    for (const target of siblings) {
      const link = panelDocument.createElement('a');
      link.href = target.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = target.label;
      link.className = 'nsp-sibling-env-link';
      link.style.display = 'inline-block';
      link.style.padding = '3px 8px';
      link.style.borderRadius = '4px';
      link.style.background = '#1e293b';
      link.style.border = '1px solid #475569';
      link.style.color = '#38bdf8';
      link.style.textDecoration = 'none';
      link.style.fontSize = '11px';
      linksContainer.append(link);
    }
    siblingSection.append(linksContainer);
    root.append(siblingSection);
  }

  container.textContent = '';
  container.append(root);
}

function disableEnvironmentContextBannerRuntime(contextDocument?: Document): void {
  if (activeDocument) cleanupEnvironmentContextBanner(activeDocument);
  if (contextDocument && contextDocument !== activeDocument) {
    cleanupEnvironmentContextBanner(contextDocument);
  }
  activeDocument = null;
}

function renderRuntime(context: FeatureContext): void {
  const nextDocument = getHostDocument(context);
  if (activeDocument && activeDocument !== nextDocument) {
    cleanupEnvironmentContextBanner(activeDocument);
  }
  activeDocument = nextDocument;
  renderEnvironmentContextBanner(nextDocument, context.url);
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableEnvironmentContextBannerRuntime();
    context.scope?.add(() => disableEnvironmentContextBannerRuntime());
  },
  onDisable(context) {
    disableEnvironmentContextBannerRuntime(getHostDocument(context));
  },
  onPageLoad(context) {
    // Environment context is disclosed from the compact RaccoDeck menu, never as a persistent overlay.
    disableEnvironmentContextBannerRuntime(getHostDocument(context));
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'environment-context-banner', context });
  },
  renderPanel(container, context) {
    renderEnvironmentContextPanel(container, getHostDocument(context), context.url);
  },
};

export default entry;
