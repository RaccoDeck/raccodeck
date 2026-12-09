import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton } from '../../core/ui-kit/content';
import type { DeploymentUrlCandidate } from '../../platform/domains/services/script-workspace';

export type { DeploymentUrlCandidate } from '../../platform/domains/services/script-workspace';

export const SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT = 100;
export const SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT = 1000;

export type ScriptDeploymentUrlPageKind = 'deployment' | 'script' | 'unsupported';

export interface ScriptDeploymentUrlReport {
  candidateLimit: number;
  detectedUrlCount: number;
  deployId?: string;
  existingUrls: DeploymentUrlCandidate[];
  generatedUrls: DeploymentUrlCandidate[];
  isLikelyScriptDeploymentPage: boolean;
  nodeScanLimit: number;
  pageKind: ScriptDeploymentUrlPageKind;
  rejectedUrlCount: number;
  scannedNodeCount: number;
  scriptId?: string;
  scriptInternalId?: string;
  truncated: boolean;
  url: string;
  warnings: string[];
}

function parsedUrl(urlLike: string): URL | undefined {
  try {
    return new URL(urlLike);
  } catch {
    return undefined;
  }
}

export function detectScriptDeploymentUrlPageKind(urlLike: string): ScriptDeploymentUrlPageKind {
  const parsed = parsedUrl(urlLike);
  if (!parsed || parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) return 'unsupported';
  const path = parsed.pathname.toLowerCase();
  if (path.endsWith('/app/common/scripting/script.nl')) return 'script';
  if (
    path.endsWith('/app/common/scripting/scriptrecord.nl') ||
    path.endsWith('/app/common/scripting/scriptdeployment.nl')
  ) {
    return 'deployment';
  }
  return 'unsupported';
}

function isValidScriptId(value: string | undefined): value is string {
  return /^(?:\d{1,20}|customscript[a-z0-9_]+)$/i.test(value ?? '');
}

function isValidDeployId(value: string | undefined): value is string {
  return /^(?:\d{1,20}|customdeploy[a-z0-9_]+)$/i.test(value ?? '');
}

function findFieldValue(
  root: ParentNode,
  patterns: readonly RegExp[],
  validate: (value: string | undefined) => value is string,
  excludedPattern?: RegExp,
): string | undefined {
  for (const field of resolveNetSuiteUiAdapter(root).collectFields()) {
    const haystack = `${field.id} ${field.label}`;
    if (field.fieldKind === 'hidden' || excludedPattern?.test(haystack)) continue;
    if (!patterns.some((pattern) => pattern.test(haystack))) continue;
    const value = cleanText(field.value);
    if (validate(value)) return value;
  }
  return undefined;
}

function classifyHostingUrl(url: string): 'restlet' | 'suitelet' {
  const path = new URL(url).pathname.toLowerCase();
  if (path.endsWith('/app/site/hosting/restlet.nl')) return 'restlet';
  return 'suitelet';
}

function isHostingPath(url: URL): boolean {
  return /^\/app\/site\/hosting\/(?:scriptlet|restlet)\.nl$/i.test(url.pathname);
}

function sanitizeLabel(label: string): string {
  return cleanText(label)
    .replace(/https?:\/\/[^\s<>"']+/gi, (url) => sanitizeNetSuiteUrl(url))
    .slice(0, 240);
}

function isVisibleEvidenceNode(node: HTMLElement): boolean {
  if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(node.getAttribute('style') ?? '')) return false;
  return !(node instanceof HTMLInputElement && node.type === 'hidden');
}

function extractHostingUrlsFromText(value: string): string[] {
  return Array.from(
    value.replace(/&amp;/gi, '&').matchAll(
      /https?:\/\/[^\s"'<>]+|\/app\/site\/hosting\/(?:scriptlet|restlet)\.nl\?[^\s"'<>]+/gi,
    ),
    (match) => match[0],
  );
}

interface ExistingUrlCollection {
  candidates: DeploymentUrlCandidate[];
  detectedUrlCount: number;
  rejectedUrlCount: number;
  scannedNodeCount: number;
  truncated: boolean;
}

function collectExistingHostingUrls(root: ParentNode, baseUrl: string): ExistingUrlCollection {
  const accepted = new Map<string, DeploymentUrlCandidate>();
  const rejected = new Set<string>();
  const nodes = [
    ...Array.from(root.querySelectorAll<HTMLElement>('a[href]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('input, textarea, code, pre, span')),
  ];
  const scannedNodes = nodes.slice(0, SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT);

  const push = (raw: string, source: DeploymentUrlCandidate['source'], label: string) => {
    if (!raw || !/\/app\/site\/hosting\/(?:scriptlet|restlet)\.nl/i.test(raw)) return;
    const resolved = resolveSameOriginNetSuiteHttpsUrl(raw, baseUrl);
    if (!resolved || !isHostingPath(resolved)) {
      rejected.add(raw);
      return;
    }
    const url = sanitizeNetSuiteUrl(resolved.toString());
    if (accepted.has(url)) return;
    accepted.set(url, {
      kind: classifyHostingUrl(url),
      label: sanitizeLabel(label) || 'Visible hosting URL',
      source,
      url,
    });
  };

  for (const node of scannedNodes) {
    if (!isVisibleEvidenceNode(node)) continue;
    if (node instanceof HTMLAnchorElement) {
      push(node.getAttribute('href') ?? '', 'visible-link', node.textContent || node.title);
      continue;
    }
    const value = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
      ? node.value
      : cleanText(node.textContent);
    for (const url of extractHostingUrlsFromText(value)) {
      push(url, 'visible-text', 'Visible hosting URL');
    }
  }

  const allCandidates = [...accepted.values()];
  return {
    candidates: allCandidates.slice(0, SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT),
    detectedUrlCount: allCandidates.length + rejected.size,
    rejectedUrlCount: rejected.size,
    scannedNodeCount: scannedNodes.length,
    truncated:
      nodes.length > SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT ||
      allCandidates.length > SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT,
  };
}

function buildHostingUrl(origin: string, path: string, scriptId: string, deployId: string): string {
  const url = new URL(path, origin);
  url.searchParams.set('script', scriptId);
  url.searchParams.set('deploy', deployId);
  return url.toString();
}

export function buildScriptDeploymentUrlReport(root: ParentNode = document, url = location.href): ScriptDeploymentUrlReport {
  const pageKind = detectScriptDeploymentUrlPageKind(url);
  const isLikelyScriptDeploymentPage = pageKind !== 'unsupported';
  const current = parsedUrl(url);
  const urlScriptParam = current?.searchParams.get('script')?.trim() || undefined;
  const urlDeployParam = current?.searchParams.get('deploy')?.trim() || undefined;
  const scriptRecordInternalId = pageKind === 'script' ? current?.searchParams.get('id')?.trim() || undefined : undefined;
  const scriptInternalId =
    (isValidScriptId(urlScriptParam) && /^\d+$/.test(urlScriptParam) ? urlScriptParam : undefined) ??
    (isValidScriptId(scriptRecordInternalId) ? scriptRecordInternalId : undefined) ??
    (isLikelyScriptDeploymentPage
      ? findFieldValue(root, [/script.*internal/i, /internal.*script/i], isValidScriptId)
      : undefined);
  const visibleScriptId = isLikelyScriptDeploymentPage
    ? findFieldValue(root, [/script.?id/i], isValidScriptId, /internal/i)
    : undefined;
  const scriptId = visibleScriptId ?? (isValidScriptId(urlScriptParam) ? urlScriptParam : undefined) ?? scriptInternalId;
  const deployId =
    (isValidDeployId(urlDeployParam) ? urlDeployParam : undefined) ??
    (isLikelyScriptDeploymentPage
      ? findFieldValue(root, [/deployment.?id/i, /deploy.?id/i], isValidDeployId)
      : undefined);
  const existing = isLikelyScriptDeploymentPage
    ? collectExistingHostingUrls(root, url)
    : { candidates: [], detectedUrlCount: 0, rejectedUrlCount: 0, scannedNodeCount: 0, truncated: false };
  const generatedUrls: DeploymentUrlCandidate[] = [];

  if (current && scriptId && deployId) {
    generatedUrls.push(
      {
        kind: 'suitelet',
        label: 'Generated Suitelet URL',
        source: 'generated',
        url: buildHostingUrl(current.origin, '/app/site/hosting/scriptlet.nl', scriptId, deployId),
      },
      {
        kind: 'restlet',
        label: 'Generated RESTlet URL',
        source: 'generated',
        url: buildHostingUrl(current.origin, '/app/site/hosting/restlet.nl', scriptId, deployId),
      },
    );
  }

  const warnings: string[] = [];
  if (!isLikelyScriptDeploymentPage) warnings.push('Open a supported NetSuite Script or Deployment page.');
  if (isLikelyScriptDeploymentPage && (!scriptId || !deployId)) {
    warnings.push('A valid visible script ID and deployment ID are both required to generate hosting URL candidates.');
  }
  if (existing.rejectedUrlCount) {
    warnings.push(`${existing.rejectedUrlCount} cross-origin or invalid hosting URL candidate(s) were rejected.`);
  }
  if (existing.truncated) {
    warnings.push(`Visible URL discovery was bounded to ${SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT} nodes and ${SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT} accepted URLs.`);
  }

  return {
    candidateLimit: SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT,
    detectedUrlCount: existing.detectedUrlCount,
    deployId,
    existingUrls: existing.candidates,
    generatedUrls,
    isLikelyScriptDeploymentPage,
    nodeScanLimit: SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT,
    pageKind,
    rejectedUrlCount: existing.rejectedUrlCount,
    scannedNodeCount: existing.scannedNodeCount,
    scriptId,
    scriptInternalId,
    truncated: existing.truncated,
    url: sanitizeNetSuiteUrl(url),
    warnings,
  };
}

export function serializeScriptDeploymentUrlsMarkdown(report: ScriptDeploymentUrlReport): string {
  const renderCandidates = (candidates: readonly DeploymentUrlCandidate[]) => candidates.length
    ? candidates.map((candidate) =>
      `- ${escapeMarkdown(candidate.label)} (${candidate.kind}, ${candidate.source}): ${candidate.url}`,
    ).join('\n')
    : '_None detected._';
  return [
    '# NetSuite script deployment URLs',
    '',
    `Source: ${report.url}`,
    `Page kind: ${report.pageKind}`,
    `Script: ${report.scriptId ?? 'unknown'}`,
    `Deployment: ${report.deployId ?? 'unknown'}`,
    `Rejected visible candidates: ${report.rejectedUrlCount}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Existing visible hosting URLs',
    '',
    renderCandidates(report.existingUrls),
    '',
    '## Generated copy-only candidates',
    '',
    renderCandidates(report.generatedUrls),
  ].join('\n');
}

function renderUrlList(
  parent: HTMLElement,
  title: string,
  candidates: DeploymentUrlCandidate[],
  copyOnly: boolean,
): void {
  const heading = document.createElement('strong');
  heading.textContent = title;
  parent.append(heading);

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';

  if (!candidates.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No URL detected.';
    list.append(empty);
  }

  for (const candidate of candidates) {
    const row = document.createElement('div');
    row.style.border = '1px solid #d8dee9';
    row.style.borderRadius = '6px';
    row.style.display = 'grid';
    row.style.gap = '4px';
    row.style.padding = '8px';

    const label = document.createElement('span');
    label.textContent = `${candidate.label} (${candidate.kind}, ${candidate.source})`;
    const url = copyOnly ? document.createElement('code') : document.createElement('a');
    if (url instanceof HTMLAnchorElement) {
      url.href = candidate.url;
      url.target = '_blank';
      url.rel = 'noreferrer';
    }
    url.textContent = candidate.url;
    const actions = document.createElement('div');
    actions.className = 'toolbar';
    appendCopyButton(actions, 'Copy URL', () => candidate.url);
    row.append(label, url, actions);
    list.append(row);
  }

  parent.append(list);
}

export function renderScriptDeploymentUrlHelperPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const report = buildScriptDeploymentUrlReport(target.contentDocument, target.expectedUrl);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Reads visible script/deployment identifiers and hosting URLs. No Suitelet, RESTlet, or deployment URL is executed automatically.';

  root.append(summary);

  if (!report.isLikelyScriptDeploymentPage) {
    const unsupported = document.createElement('p');
    unsupported.className = 'muted';
    unsupported.textContent = 'Script/deployment page: Not detected. Open a supported NetSuite Script or Deployment page.';
    root.append(unsupported);
  } else {
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const allUrls = [...report.existingUrls, ...report.generatedUrls].map((item) => item.url).join('\n');
    appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
    appendCopyButton(toolbar, 'Copy Markdown', () => serializeScriptDeploymentUrlsMarkdown(report));
    appendCopyButton(toolbar, 'Copy all URLs', () => allUrls, !allUrls);

    const metadata = document.createElement('p');
    metadata.textContent = `page=${report.pageKind} | script=${report.scriptId ?? 'unknown'} | deploy=${report.deployId ?? 'unknown'} | scriptInternal=${report.scriptInternalId ?? 'unknown'}`;
    root.append(toolbar, metadata);

    for (const warningText of report.warnings) {
      const warning = document.createElement('p');
      warning.className = 'muted';
      warning.textContent = warningText;
      root.append(warning);
    }
    renderUrlList(root, 'Existing visible URLs', report.existingUrls, false);
    renderUrlList(root, 'Generated copy-only candidates', report.generatedUrls, true);
  }

  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-deployment-url-helper', context });
  },
  renderPanel(container, context) {
    renderScriptDeploymentUrlHelperPanel(container, context);
  },
};

export default entry;
