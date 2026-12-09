import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { normalizeText as cleanText } from '../../core/utils/text';
import { getUrlOrigin as getOrigin } from '../../core/utils/url';
import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton as appendUiCopyButton, appendText } from '../../core/ui-kit/content';
import { t } from '../../ui/i18n';

export const OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR = 'data-nsp-oauth2-setup-guide-highlight';
const OAUTH2_SETUP_GUIDE_ROOT_ATTR = 'data-nsp-oauth2-setup-guide-panel';
const nativeHighlightBridges = new WeakMap<Document, NativeStyleBridge>();
const MAX_HIGHLIGHT_TARGETS = 60;

export type OAuth2SetupStepId = 'access-tokens' | 'enable-features' | 'integrations' | 'roles';

export interface OAuth2SetupGuideStep {
  current: boolean;
  description: string;
  detected: boolean;
  id: OAuth2SetupStepId;
  label: string;
  path: string;
  url: string;
}

export interface OAuth2SetupGuideReport {
  currentPath: string;
  highlightCandidates: number;
  isSetupPage: boolean;
  origin: string;
  steps: OAuth2SetupGuideStep[];
  url: string;
}

interface StepDefinition {
  description: string;
  id: OAuth2SetupStepId;
  keywords: readonly RegExp[];
  label: string;
  path: string;
}

const STEP_DEFINITIONS: readonly StepDefinition[] = [
  {
    description: 'Review SuiteCloud, REST Web Services, OAuth 2.0, and token preference labels. Do not click native Save or enable features from this guide.',
    id: 'enable-features',
    keywords: [/enable features/i, /oauth\s*2(?:\.0)?/i, /rest web services/i, /suitecloud/i, /token-based authentication/i],
    label: 'Enable Features',
    path: '/app/setup/features.nl',
  },
  {
    description: 'Open the integration records list for manual review. This guide does not create, edit, or save integration records.',
    id: 'integrations',
    keywords: [/manage integrations/i, /integration management/i, /integration records?/i, /client credentials/i],
    label: 'Manage Integrations',
    path: '/app/common/integration/integrapplist.nl',
  },
  {
    description: 'Open the role list for manual permission review. This guide does not edit roles or permissions.',
    id: 'roles',
    keywords: [/roles?/i, /permissions?/i, /web services only role/i, /access token management/i],
    label: 'Roles',
    path: '/app/setup/rolelist.nl',
  },
  {
    description: 'Open the access-token list for manual review when token-based authentication is in scope. This guide does not create or reveal tokens.',
    id: 'access-tokens',
    keywords: [/access tokens?/i, /token name/i, /token id/i, /token secret/i, /token-based authentication/i],
    label: 'Access Tokens',
    path: '/app/setup/accesstokens.nl',
  },
];

const HIGHLIGHT_TEXT_PATTERN =
  /\bOAuth(?:\s*2(?:\.0)?)?\b|client credentials?|access tokens?|manage integrations?|integration management|integration records?|REST web services?|token-based authentication|\bTBA\b|SuiteCloud/i;

function getPathname(urlLike: string): string {
  try {
    return new URL(urlLike).pathname.toLowerCase();
  } catch {
    return location.pathname.toLowerCase();
  }
}

function buildSameOriginUrl(origin: string, path: string): string {
  return new URL(path, origin).toString();
}

function getElementSearchText(element: HTMLElement): string {
  const tagName = element.tagName.toUpperCase();
  const formValue =
    tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT'
      ? (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value
      : '';
  return cleanText([
    element.getAttribute('aria-label'),
    element.getAttribute('title'),
    element.getAttribute('placeholder'),
    formValue,
    element.textContent,
  ].filter(Boolean).join(' '));
}

function isHiddenByStyle(element: HTMLElement): boolean {
  const inlineDisplay = element.style.display?.toLowerCase();
  const inlineVisibility = element.style.visibility?.toLowerCase();
  if (inlineDisplay === 'none' || inlineVisibility === 'hidden' || inlineVisibility === 'collapse') return true;
  const ownerWindow = element.ownerDocument.defaultView;
  const computed = ownerWindow?.getComputedStyle?.(element);
  if (!computed) return false;
  return computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse';
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.tagName.toUpperCase() === 'INPUT' && (element as HTMLInputElement).type === 'hidden') return false;
  let current: HTMLElement | null = element;
  while (current) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || isHiddenByStyle(current)) return false;
    current = current.parentElement;
  }
  return true;
}

function isInsideRaccoDeckHost(element: HTMLElement): boolean {
  return Boolean(
    element.closest(
      `[${OAUTH2_SETUP_GUIDE_ROOT_ATTR}], #nsp-command-center, [data-nsp-command-center], [data-nsp-workbench], [id^="nsp-"], [class*="nsp-"]`,
    ),
  );
}

function hasMatchingDescendant(element: HTMLElement): boolean {
  for (const child of Array.from(element.querySelectorAll<HTMLElement>('label, legend, th, td, span, a, button, code, strong, em, input, textarea, select, option'))) {
    if (child === element || !isElementVisible(child) || isInsideRaccoDeckHost(child)) continue;
    if (HIGHLIGHT_TEXT_PATTERN.test(getElementSearchText(child))) return true;
  }
  return false;
}

export function findOAuth2SetupHighlightTargets(root: ParentNode = document): HTMLElement[] {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, label, legend, th, td, span, a, button, code, strong, em, input, textarea, select, option',
    ),
  );
  const targets: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const element of candidates) {
    if (targets.length >= MAX_HIGHLIGHT_TARGETS) break;
    if (seen.has(element) || !isElementVisible(element) || isInsideRaccoDeckHost(element)) continue;
    if (!HIGHLIGHT_TEXT_PATTERN.test(getElementSearchText(element))) continue;
    if (hasMatchingDescendant(element)) continue;
    seen.add(element);
    targets.push(element);
  }

  return targets;
}

function getVisiblePageText(root: ParentNode): string {
  return findOAuth2SetupHighlightTargets(root).map(getElementSearchText).join(' ');
}

export function buildOAuth2SetupGuideReport(root: ParentNode = document, url = location.href): OAuth2SetupGuideReport {
  const origin = getOrigin(url);
  const currentPath = getPathname(url);
  const visibleText = getVisiblePageText(root);
  const steps = STEP_DEFINITIONS.map((definition) => ({
    current: currentPath === definition.path.toLowerCase(),
    description: definition.description,
    detected: definition.keywords.some((pattern) => pattern.test(visibleText)),
    id: definition.id,
    label: definition.label,
    path: definition.path,
    url: buildSameOriginUrl(origin, definition.path),
  }));

  return {
    currentPath,
    highlightCandidates: findOAuth2SetupHighlightTargets(root).length,
    isSetupPage: currentPath.startsWith('/app/setup/') || currentPath.includes('/integration/'),
    origin,
    steps,
    url,
  };
}

function nativeHighlightBridge(ownerDocument: Document): NativeStyleBridge {
  const existing = nativeHighlightBridges.get(ownerDocument);
  if (existing) return existing;
  const bridge = createNativeStyleBridge({
    document: ownerDocument,
    moduleId: 'oauth2-setup-guide',
    css: `
[data-nsp-oauth2-setup-guide] {
  background: rgba(10, 132, 255, 0.16) !important;
  box-shadow: 0 0 0 2px rgba(10, 132, 255, 0.46) !important;
  outline: 2px solid rgba(10, 132, 255, 0.72) !important;
  outline-offset: 2px !important;
  scroll-margin: 96px !important;
}
`,
  });
  nativeHighlightBridges.set(ownerDocument, bridge);
  return bridge;
}

export function highlightOAuth2SetupTargets(root: ParentNode = document): number {
  const ownerDocument = getDocument(root);
  const targets = findOAuth2SetupHighlightTargets(root);
  if (!targets.length) return 0;
  const bridge = nativeHighlightBridge(ownerDocument);
  for (const target of targets) {
    bridge.mark(target);
    target.setAttribute(OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR, '1');
  }
  targets[0]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  return targets.length;
}

export function clearOAuth2SetupHighlights(root: ParentNode = document): void {
  const ownerDocument = getDocument(root);
  for (const element of Array.from(ownerDocument.querySelectorAll<HTMLElement>(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}]`))) {
    element.removeAttribute(OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR);
  }
  nativeHighlightBridges.get(ownerDocument)?.destroy();
  nativeHighlightBridges.delete(ownerDocument);
}

export function serializeOAuth2SetupGuideChecklist(report: OAuth2SetupGuideReport): string {
  return [
    '# OAuth2 setup guide',
    '',
    `Source URL: ${report.url}`,
    `Current path: ${report.currentPath}`,
    `Visible OAuth/setup labels: ${report.highlightCandidates}`,
    '',
    '| Step | Status | Target | Notes |',
    '| --- | --- | --- | --- |',
    ...report.steps.map((step) => {
      const status = step.current ? 'current page' : step.detected ? 'visible labels detected' : 'open manually';
      return `| ${step.label} | ${status} | ${step.url} | ${step.description.replace(/\|/g, '\\|')} |`;
    }),
    '',
    'Safety: this checklist is navigation/highlight only. It does not enable NetSuite features, create tokens, save integration records, or edit roles.',
  ].join('\n');
}

function renderStepsTable(
  report: OAuth2SetupGuideReport,
  ownerDocument: Document,
  helpers?: FeaturePanelHelpers,
): HTMLElement {
  const { table, body } = createDataTable(
    [
      t('oauth2SetupGuideStepHeader', 'Step'),
      t('oauth2SetupGuideStatusHeader', 'Status'),
      t('oauth2SetupGuideTargetHeader', 'Target'),
      t('oauth2SetupGuideActionsHeader', 'Actions'),
    ],
    {
      caption: t('oauth2SetupGuideTableCaption', 'OAuth2 setup review steps'),
      document: ownerDocument,
    },
  );

  for (const step of report.steps) {
    const row = ownerDocument.createElement('tr');
    const label = ownerDocument.createElement('th');
    label.scope = 'row';
    label.textContent = step.label;
    const description = ownerDocument.createElement('small');
    description.className = 'muted';
    description.textContent = ` ${step.description}`;
    label.append(ownerDocument.createElement('br'), description);

    const status = ownerDocument.createElement('td');
    status.textContent = step.current
      ? t('oauth2SetupGuideCurrentPageStatus', 'current page')
      : step.detected
        ? t('oauth2SetupGuideDetectedStatus', 'visible labels detected')
        : t('oauth2SetupGuideOpenManuallyStatus', 'open manually');

    const target = ownerDocument.createElement('td');
    const code = ownerDocument.createElement('code');
    code.textContent = step.url;
    target.append(code);

    const actions = ownerDocument.createElement('td');
    const link = ownerDocument.createElement('a');
    link.href = step.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = t('oauth2SetupGuideOpenSetupPage', 'Open setup page');
    const copy = ownerDocument.createElement('button');
    copy.type = 'button';
    copy.textContent = t('oauth2SetupGuideCopyUrl', 'Copy URL');
    copy.addEventListener('click', () => {
      void ownerDocument.defaultView?.navigator.clipboard?.writeText(step.url);
      helpers?.setStatus({ text: t('oauth2SetupGuideUrlCopiedStatus', 'Setup URL copied.'), tone: 'success' });
    });
    actions.append(link, copy);

    row.append(label, status, target, actions);
    body.append(row);
  }

  return table;
}

export function renderOAuth2SetupGuidePanel(
  container: HTMLElement,
  url = location.href,
  helpers?: FeaturePanelHelpers,
  sourceDocument: Document = container.ownerDocument,
): void {
  const ownerDocument = container.ownerDocument;
  const report = buildOAuth2SetupGuideReport(sourceDocument, url);
  const checklist = serializeOAuth2SetupGuideChecklist(report);
  const root = ownerDocument.createElement('div');
  root.setAttribute(OAUTH2_SETUP_GUIDE_ROOT_ATTR, '1');
  root.style.display = 'grid';
  root.style.gap = '10px';

  appendText(root, 'h3', t('featureOauth2SetupGuideName', 'OAuth2 Setup Guide'));
  appendText(
    root,
    'p',
    t(
      'oauth2SetupGuideSummary',
      'Shows same-account setup links and highlights visible OAuth, integration, and token labels. It does not enable features, create tokens, or edit roles.',
    ),
    'muted',
  );

  const status = createStatusRegion({
    initialText: `${t('oauth2SetupGuideCandidatesLabel', 'Visible setup labels')}: ${report.highlightCandidates}`,
    document: ownerDocument,
  });

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const highlightButton = ownerDocument.createElement('button');
  highlightButton.type = 'button';
  highlightButton.textContent = t('oauth2SetupGuideHighlightButton', 'Highlight visible labels');
  highlightButton.addEventListener('click', () => {
    const count = highlightOAuth2SetupTargets(sourceDocument);
    const text = `${t('oauth2SetupGuideHighlightedStatus', 'Highlighted visible setup labels')}: ${count}`;
    status.setText(text);
    helpers?.setStatus({ text, tone: count ? 'success' : 'warning' });
  });

  const clearButton = ownerDocument.createElement('button');
  clearButton.type = 'button';
  clearButton.textContent = t('oauth2SetupGuideClearButton', 'Clear highlights');
  clearButton.addEventListener('click', () => {
    clearOAuth2SetupHighlights(sourceDocument);
    status.setText(t('oauth2SetupGuideClearedStatus', 'Highlights cleared.'));
    helpers?.setStatus({ text: t('oauth2SetupGuideClearedStatus', 'Highlights cleared.'), tone: 'success' });
  });

  appendUiCopyButton(toolbar, t('oauth2SetupGuideCopyChecklist', 'Copy checklist'), () => checklist, { onCopied: () => {
    status.setText(t('oauth2SetupGuideChecklistCopiedStatus', 'OAuth2 setup checklist copied.'));
    helpers?.setStatus({ text: t('oauth2SetupGuideChecklistCopiedStatus', 'OAuth2 setup checklist copied.'), tone: 'success' });
  }});
  toolbar.prepend(highlightButton, clearButton);

  const summary = ownerDocument.createElement('dl');
  summary.style.display = 'grid';
  summary.style.gap = '8px';
  summary.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
  for (const [label, value] of [
    [t('oauth2SetupGuideCurrentPathLabel', 'Current path'), report.currentPath],
    [t('oauth2SetupGuideSetupPageLabel', 'Setup page'), report.isSetupPage ? t('oauth2SetupGuideYes', 'yes') : t('oauth2SetupGuideNo', 'no')],
    [t('oauth2SetupGuideOriginLabel', 'Account host'), report.origin],
  ] as const) {
    const item = ownerDocument.createElement('div');
    item.style.border = '1px solid #d8dee9';
    item.style.borderRadius = '6px';
    item.style.padding = '8px';
    const term = ownerDocument.createElement('dt');
    term.className = 'muted';
    term.textContent = String(label);
    const description = ownerDocument.createElement('dd');
    description.style.margin = '2px 0 0';
    description.textContent = String(value);
    item.append(term, description);
    summary.append(item);
  }

  root.append(toolbar, status.element, summary, renderStepsTable(report, ownerDocument, helpers));
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'oauth2-setup-guide', context });
  },
  onDisable(context) {
    clearOAuth2SetupHighlights(context.uiAdapter?.contentDocument ?? document);
  },
  renderPanel(container, context, helpers) {
    const sourceDocument = context.uiAdapter?.contentDocument ?? container.ownerDocument;
    renderOAuth2SetupGuidePanel(container, context?.url || location.href, helpers, sourceDocument);
  },
};

export default entry;
