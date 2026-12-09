import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import {
  isNetSuiteHostname,
  resolveSameOriginNetSuiteHttpsUrl,
} from '../../core/netsuite/hosts';
import {
  resolveSuiteletContext,
  type BridgeResult,
  type SuiteletContextResolution,
} from '../../core/page-bridge/page-bridge';
import {
  collectVisibleScriptWorkspaceLinks,
  getScriptWorkspacePageKind,
  sanitizeNetSuiteUrl,
  type ScriptWorkspaceLink,
} from '../../core/netsuite/script-workspace';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  makeAuditValuePreview,
  type HighRiskAuditEntryV2,
} from '../../core/storage/write-power-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface SuiteletContextReport {
  accountDomain: string;
  environmentHint: string;
  isHostingEndpoint: boolean;
  pageKind: string;
  params: Record<string, string>;
  safeCurrentUrl: string;
  safeWithoutCustomParams: string;
  visibleLinks: ScriptWorkspaceLink[];
}

export interface SuiteletRecordLink {
  href: string;
  kind: 'deployment' | 'script';
  label: string;
  source:
    | 'derived-from-url'
    | 'resolved-page-context'
    | 'visible-link';
}

export interface SuiteletPreviewResult {
  body: string;
  headers: Record<string, string>;
  status: number;
  truncated: boolean;
}

const CORE_HOSTING_PARAMS = new Set(['script', 'deploy', 'compid', 'h']);
export const SUITELET_PREVIEW_LIMIT = 1_000_000;
const SENSITIVE_RESPONSE_HEADER = /^(?:authorization|cookie|proxy-authorization|set-cookie|www-authenticate|x-(?:auth|csrf|ns|netsuite|oauth|secret|token))/i;

export function getSafeSuiteletResponseHeaders(headers: Headers): Record<string, string> {
  const safe: Record<string, string> = {};
  headers.forEach((value, name) => {
    if (!SENSITIVE_RESPONSE_HEADER.test(name)) safe[name] = value;
  });
  return safe;
}

export function buildSuiteletPreviewDownload(report: SuiteletContextReport, body: string): { content: string; filename: string; mimeType: string } {
  return {
    content: body,
    filename: buildExportFilename(['netsuite', report.pageKind || 'hosting', 'response-preview'], 'txt'),
    mimeType: 'text/plain;charset=utf-8',
  };
}

export function buildSuiteletPreviewJsonDownload(
  report: SuiteletContextReport,
  preview: SuiteletPreviewResult,
): { content: string; filename: string; mimeType: string } {
  return {
    content: JSON.stringify({
      body: preview.body,
      endpoint: report.safeCurrentUrl,
      headers: preview.headers,
      pageKind: report.pageKind,
      status: preview.status,
      truncated: preview.truncated,
    }, null, 2),
    filename: buildExportFilename(['netsuite', report.pageKind || 'hosting', 'response-preview'], 'json'),
    mimeType: 'application/json;charset=utf-8',
  };
}

export async function readSuiteletPreviewBody(
  response: Pick<Response, 'body' | 'text'>,
  limit = SUITELET_PREVIEW_LIMIT,
): Promise<{ body: string; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const body = await response.text();
    return { body: body.slice(0, limit), truncated: body.length > limit };
  }

  const decoder = new TextDecoder();
  let body = '';
  let bytesRead = 0;
  let truncated = false;
  try {
    while (bytesRead < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = limit - bytesRead;
      if (value.byteLength >= remaining) {
        body += decoder.decode(value.slice(0, remaining), { stream: true });
        bytesRead += remaining;
        truncated = true;
        await reader.cancel();
        break;
      }
      bytesRead += value.byteLength;
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    return { body, truncated };
  } finally {
    reader.releaseLock();
  }
}

function parseUrl(urlLike: string): URL {
  try {
    return new URL(urlLike);
  } catch {
    return new URL('https://example.app.netsuite.com/');
  }
}

function getDocumentPageUrl(pageDocument: Document, fallback: string): string {
  const href = pageDocument.location?.href;
  return href && href !== 'about:blank' ? href : fallback;
}

function environmentHint(hostname: string): string {
  const lower = hostname.toLowerCase();
  if (lower.includes('system.') || lower.includes('.system.')) return 'system';
  if (lower.includes('sandbox') || /-sb\d+/.test(lower)) return 'sandbox';
  if (lower.includes('tstdrv')) return 'test-drive';
  if (lower.includes('restlets.api')) return 'restlet-api';
  return 'production-or-unknown';
}

function urlWithoutCustomParams(urlLike: string): string {
  const parsed = parseUrl(sanitizeNetSuiteUrl(urlLike));
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (!CORE_HOSTING_PARAMS.has(key.toLowerCase())) parsed.searchParams.delete(key);
  }
  return parsed.toString();
}

export function buildSuiteletContextReport(root: ParentNode = document, url = location.href): SuiteletContextReport {
  const parsed = parseUrl(url);
  const pageKind = getScriptWorkspacePageKind(url);
  const safeCurrentUrl = sanitizeNetSuiteUrl(url);
  const params: Record<string, string> = {};
  for (const [key, value] of parsed.searchParams.entries()) {
    if (/csrf|token|password|secret|signature|auth/i.test(key)) continue;
    params[key] = value;
  }

  return {
    accountDomain: parsed.hostname,
    environmentHint: environmentHint(parsed.hostname),
    isHostingEndpoint: pageKind === 'suitelet' || pageKind === 'restlet',
    pageKind,
    params,
    safeCurrentUrl,
    safeWithoutCustomParams: urlWithoutCustomParams(safeCurrentUrl),
    visibleLinks: collectVisibleScriptWorkspaceLinks(root, url),
  };
}

function isSafeScriptIdentifier(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

function isInternalRecordId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

function recordKindFromPath(pathname: string): SuiteletRecordLink['kind'] | undefined {
  if (/^\/app\/common\/scripting\/script\.nl$/i.test(pathname)) return 'script';
  if (/^\/app\/common\/scripting\/(?:scriptrecord|scriptdeployment)\.nl$/i.test(pathname)) {
    return 'deployment';
  }
  return undefined;
}

function buildCanonicalRecordLink(
  report: SuiteletContextReport,
  kind: SuiteletRecordLink['kind'],
  id: string,
  source: SuiteletRecordLink['source'],
): SuiteletRecordLink | undefined {
  if (!isSafeScriptIdentifier(id)) return undefined;
  if (kind === 'deployment' && !isInternalRecordId(id)) return undefined;
  try {
    const base = new URL(report.safeCurrentUrl);
    if (base.protocol !== 'https:' || !isNetSuiteHostname(base.hostname)) return undefined;
    const target = new URL(
      kind === 'script'
        ? '/app/common/scripting/script.nl'
        : '/app/common/scripting/scriptrecord.nl',
      base.origin,
    );
    target.searchParams.set('id', id);
    return {
      href: target.toString(),
      kind,
      label: kind === 'script' ? 'Script record' : 'Deployment record',
      source,
    };
  } catch {
    return undefined;
  }
}

export function collectVisibleSuiteletRecordLinks(report: SuiteletContextReport): SuiteletRecordLink[] {
  if (!report.isHostingEndpoint) return [];
  const links: SuiteletRecordLink[] = [];
  for (const link of report.visibleLinks) {
    const target = resolveSameOriginNetSuiteHttpsUrl(link.href, report.safeCurrentUrl);
    if (!target) continue;
    const kind = recordKindFromPath(target.pathname);
    const id = target.searchParams.get('id');
    if (!kind || !isSafeScriptIdentifier(id)) continue;
    const canonical = buildCanonicalRecordLink(report, kind, id, 'visible-link');
    if (!canonical) continue;
    links.push({ ...canonical, label: link.label || canonical.label });
  }
  return links;
}

export function buildDerivedSuiteletRecordLinks(
  report: SuiteletContextReport,
  resolution: SuiteletContextResolution = {},
): SuiteletRecordLink[] {
  if (!report.isHostingEndpoint) return [];
  const scriptId = report.params.script?.trim();
  const deployId = report.params.deploy?.trim();
  if (!isSafeScriptIdentifier(scriptId)) return [];
  const links: SuiteletRecordLink[] = [];
  const resolvedScriptId = isInternalRecordId(resolution.scriptInternalId)
    ? resolution.scriptInternalId
    : scriptId;
  const scriptLink = buildCanonicalRecordLink(
    report,
    'script',
    resolvedScriptId,
    isInternalRecordId(resolution.scriptInternalId)
      ? 'resolved-page-context'
      : 'derived-from-url',
  );
  if (scriptLink) links.push(scriptLink);

  const deploymentInternalId = isInternalRecordId(resolution.deploymentInternalId)
    ? resolution.deploymentInternalId
    : isInternalRecordId(deployId)
      ? deployId
      : undefined;
  if (deploymentInternalId) {
    const deploymentLink = buildCanonicalRecordLink(
      report,
      'deployment',
      deploymentInternalId,
      isInternalRecordId(resolution.deploymentInternalId)
        ? 'resolved-page-context'
        : 'derived-from-url',
    );
    if (deploymentLink) links.push(deploymentLink);
  }
  return links;
}

export function collectSuiteletRecordLinks(
  report: SuiteletContextReport,
  resolution: SuiteletContextResolution = {},
): SuiteletRecordLink[] {
  const visibleLinks = collectVisibleSuiteletRecordLinks(report);
  const links = new Map<string, SuiteletRecordLink>();
  for (const link of visibleLinks) {
    if (!links.has(link.href)) links.set(link.href, link);
  }
  for (const link of buildDerivedSuiteletRecordLinks(report, resolution)) {
    const matchingVisibleLink = visibleLinks.some(
      (candidate) => candidate.kind === link.kind && candidate.href === link.href,
    );
    if (!matchingVisibleLink && !links.has(link.href)) links.set(link.href, link);
  }
  return Array.from(links.values());
}

export function getSuiteletContextResolutionPayload(
  report: SuiteletContextReport,
): { deployId?: string; scriptId: string } | undefined {
  if (!report.isHostingEndpoint) return undefined;
  const scriptId = report.params.script?.trim();
  const deployId = report.params.deploy?.trim();
  if (!isSafeScriptIdentifier(scriptId)) return undefined;
  return isSafeScriptIdentifier(deployId)
    ? { deployId, scriptId }
    : { scriptId };
}

function isEligibleSuiteletResolution(
  report: SuiteletContextReport,
  currentUrl = location.href,
): boolean {
  const reportUrl = resolveSameOriginNetSuiteHttpsUrl(report.safeCurrentUrl, currentUrl);
  if (!reportUrl) return false;
  try {
    return reportUrl.origin === new URL(currentUrl).origin;
  } catch {
    return false;
  }
}

export async function resolveSuiteletRecordLinks(
  report: SuiteletContextReport,
  currentUrl = location.href,
  resolver: (
    scriptId: string,
    deployId?: string,
    timeoutMs?: number,
  ) => Promise<BridgeResult<SuiteletContextResolution>> = resolveSuiteletContext,
): Promise<BridgeResult<SuiteletContextResolution>> {
  const payload = getSuiteletContextResolutionPayload(report);
  if (!payload || !isEligibleSuiteletResolution(report, currentUrl)) {
    return { ok: false, error: 'Suitelet record resolution target failed validation.' };
  }
  return resolver(payload.scriptId, payload.deployId, 8_000);
}

function hasRecordKind(
  links: readonly SuiteletRecordLink[],
  kind: SuiteletRecordLink['kind'],
): boolean {
  return links.some((link) => link.kind === kind);
}

function appendSuiteletRecordLinks(
  root: HTMLElement,
  report: SuiteletContextReport,
  context: FeatureContext | undefined,
  pageDocument: Document,
  pageUrl: string,
  resolver: (
    scriptId: string,
    deployId?: string,
    timeoutMs?: number,
  ) => Promise<BridgeResult<SuiteletContextResolution>>,
): void {
  if (!report.isHostingEndpoint) return;
  const initialLinks = collectSuiteletRecordLinks(report);
  if (!initialLinks.length) return;
  const uiDocument = root.ownerDocument;

  const related = uiDocument.createElement('section');
  const heading = uiDocument.createElement('h3');
  heading.textContent = t(
    'suiteletContextVisibleRecordsTitle',
    'Script and deployment records',
  );
  const note = uiDocument.createElement('p');
  note.className = 'muted';
  note.textContent = t(
    'suiteletContextVisibleRecordsNote',
    'Links are canonical same-account NetSuite URLs derived from validated identifiers or resolved by one typed read-only page operation.',
  );
  const list = uiDocument.createElement('ul');
  const status = uiDocument.createElement('p');
  status.className = 'muted';

  const renderLinks = (resolution: SuiteletContextResolution = {}) => {
    list.replaceChildren();
    for (const link of collectSuiteletRecordLinks(report, resolution)) {
      const item = uiDocument.createElement('li');
      const anchor = uiDocument.createElement('a');
      anchor.href = link.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = link.label;
      item.append(anchor);
      list.append(item);
    }
  };
  renderLinks();
  related.append(heading, note, list, status);
  root.append(related);

  const payload = getSuiteletContextResolutionPayload(report);
  if (
    !payload?.deployId
    || isInternalRecordId(payload.deployId)
  ) {
    return;
  }
  if (!context?.scope || context.scope.signal.aborted) {
    status.textContent = t(
      'suiteletContextDeploymentResolutionUnavailable',
      'Open this feature from its activated panel to resolve the deployment record.',
    );
    return;
  }

  status.textContent = t(
    'suiteletContextDeploymentResolutionLoading',
    'Resolving the exact deployment record…',
  );
  void resolveSuiteletRecordLinks(report, pageUrl, resolver).then((result) => {
    if (context.scope?.signal.aborted || !related.isConnected) return;
    if (!result.ok) {
      status.textContent = t(
        'suiteletContextDeploymentResolutionFailed',
        'The deployment record could not be resolved securely on this page.',
      );
      return;
    }
    renderLinks(result.data);
    status.textContent = hasRecordKind(
      collectSuiteletRecordLinks(report, result.data),
      'deployment',
    )
      ? t('suiteletContextDeploymentResolutionComplete', 'Deployment record resolved.')
      : t(
          'suiteletContextDeploymentResolutionNotFound',
          'No exact deployment record matched the validated script and deployment identifiers.',
        );
  }).catch(() => {
    if (context.scope?.signal.aborted || !related.isConnected) return;
    status.textContent = t(
      'suiteletContextDeploymentResolutionFailed',
      'The deployment record could not be resolved securely on this page.',
    );
  });
}

export function isSuiteletRecordLinkSafe(
  link: SuiteletRecordLink,
  report: SuiteletContextReport,
): boolean {
  const target = resolveSameOriginNetSuiteHttpsUrl(link.href, report.safeCurrentUrl);
  if (!target) return false;
  const kind = recordKindFromPath(target.pathname);
  const id = target.searchParams.get('id');
  return Boolean(
    kind === link.kind
    && isSafeScriptIdentifier(id)
    && (kind !== 'deployment' || isInternalRecordId(id)),
  );
}

export function collectLegacyCompatibleSuiteletRecordLinks(
  report: SuiteletContextReport,
  resolution: SuiteletContextResolution = {},
): SuiteletRecordLink[] {
  return collectSuiteletRecordLinks(report, resolution).filter((link) => {
    try {
      return isSuiteletRecordLinkSafe(link, report);
    } catch {
      return false;
    }
  });
}

export function isSameOriginHostingPreview(report: SuiteletContextReport, currentUrl = location.href): boolean {
  if (!report.isHostingEndpoint) return false;
  return Boolean(
    resolveSameOriginNetSuiteHttpsUrl(report.safeCurrentUrl, currentUrl),
  );
}

export async function previewCurrentSuiteletEndpoint(
  report: SuiteletContextReport,
  options: { fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<SuiteletPreviewResult> {
  if (!isSameOriginHostingPreview(report)) throw new Error('Current endpoint is not an eligible same-origin hosting URL.');
  const response = await (options.fetcher ?? fetch)(report.safeCurrentUrl, {
    credentials: 'same-origin',
    signal: options.signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > SUITELET_PREVIEW_LIMIT) {
    throw new Error(`Response exceeds the ${SUITELET_PREVIEW_LIMIT}-byte preview limit.`);
  }
  const preview = await readSuiteletPreviewBody(response);
  return {
    body: preview.body,
    headers: getSafeSuiteletResponseHeaders(response.headers),
    status: response.status,
    truncated: preview.truncated,
  };
}

export function buildSuiteletClearDeployLogsUrl(
  report: SuiteletContextReport,
  currentUrl = location.href,
): string | undefined {
  const scriptId = report.params.script?.trim();
  if (
    report.pageKind !== 'suitelet'
    || !scriptId
    || !/^[a-zA-Z0-9_-]{1,128}$/.test(scriptId)
  ) {
    return undefined;
  }
  const reportUrl = resolveSameOriginNetSuiteHttpsUrl(report.safeCurrentUrl, currentUrl);
  if (!reportUrl) return undefined;
  const target = new URL('/app/common/scripting/scriptnote.nl', reportUrl.origin);
  target.searchParams.set('delete', 'T');
  target.searchParams.set('script', '1');
  target.searchParams.set('scripttype', scriptId);
  return target.toString();
}

function appendPreviewControls(
  root: HTMLElement,
  report: SuiteletContextReport,
  context?: FeatureContext,
  pageDocument: Document = document,
  pageUrl = location.href,
  getCurrentPageUrl: () => string = () => location.href,
): void {
  if (!isSameOriginHostingPreview(report, pageUrl)) return;
  const uiDocument = root.ownerDocument;
  const sourcePageUrl = pageUrl;
  const sourceRole = buildFeatureExclusionContext(sourcePageUrl, pageDocument).role;
  const card = uiDocument.createElement('section');
  card.style.display = 'grid';
  card.style.gap = '8px';

  const notice = uiDocument.createElement('p');
  notice.className = 'warning';
  notice.textContent = t('suiteletContextPreviewNotice', 'This sends one GET request to the current, same-origin endpoint only. It never submits a form or generates another URL. A GET endpoint can still have server-side effects.');
  const actions = uiDocument.createElement('div');
  actions.className = 'toolbar';
  const preview = uiDocument.createElement('button');
  preview.type = 'button';
  preview.textContent = t('suiteletContextPreviewButton', 'Preview current response');
  const cancel = uiDocument.createElement('button');
  cancel.type = 'button';
  cancel.textContent = t('suiteletContextPreviewCancel', 'Cancel preview');
  cancel.disabled = true;
  const status = uiDocument.createElement('p');
  status.className = 'muted';
  const output = uiDocument.createElement('pre');
  output.hidden = true;
  output.style.maxHeight = '360px';
  output.style.overflow = 'auto';
  const responseActions = uiDocument.createElement('div');
  responseActions.className = 'toolbar';
  responseActions.hidden = true;
  let loadedPreview: SuiteletPreviewResult | undefined;
  const copyResponse = uiDocument.createElement('button');
  copyResponse.type = 'button';
  copyResponse.textContent = t('suiteletContextPreviewCopy', 'Copy preview');
  copyResponse.addEventListener('click', () => uiDocument.defaultView?.navigator.clipboard
    ?.writeText(output.textContent ?? '').catch(() => undefined));
  const downloadResponse = uiDocument.createElement('button');
  downloadResponse.type = 'button';
  downloadResponse.textContent = t('suiteletContextPreviewDownload', 'Download preview');
  downloadResponse.addEventListener('click', () => {
    const download = buildSuiteletPreviewDownload(report, output.textContent ?? '');
    downloadTextFile(download.filename, download.content, download.mimeType);
  });
  const copyResponseJson = uiDocument.createElement('button');
  copyResponseJson.type = 'button';
  copyResponseJson.textContent = t('suiteletContextPreviewCopyJson', 'Copy response JSON');
  copyResponseJson.addEventListener('click', () => {
    if (!loadedPreview) return;
    uiDocument.defaultView?.navigator.clipboard
      ?.writeText(buildSuiteletPreviewJsonDownload(report, loadedPreview).content).catch(() => undefined);
  });
  const downloadResponseJson = uiDocument.createElement('button');
  downloadResponseJson.type = 'button';
  downloadResponseJson.textContent = t('suiteletContextPreviewDownloadJson', 'Download response JSON');
  downloadResponseJson.addEventListener('click', () => {
    if (!loadedPreview) return;
    const download = buildSuiteletPreviewJsonDownload(report, loadedPreview);
    downloadTextFile(download.filename, download.content, download.mimeType);
  });
  responseActions.append(copyResponse, downloadResponse, copyResponseJson, downloadResponseJson);
  let controller: AbortController | undefined;
  context?.scope?.add(() => controller?.abort());
  const canUpdate = (): boolean => (
    card.isConnected && !context?.scope?.signal.aborted
  );
  const currentPreviewScopeMatches = (): boolean => {
    if (!canUpdate()) return false;
    if (
      getCurrentPageUrl() !== sourcePageUrl ||
      buildFeatureExclusionContext(getCurrentPageUrl(), pageDocument).role !== sourceRole
    ) return false;
    const currentReport = buildSuiteletContextReport(pageDocument, getCurrentPageUrl());
    return currentReport.safeCurrentUrl === report.safeCurrentUrl
      && currentReport.safeWithoutCustomParams === report.safeWithoutCustomParams;
  };

  cancel.addEventListener('click', () => controller?.abort());
  preview.addEventListener('click', async () => {
    const requestController = new AbortController();
    controller = requestController;
    preview.disabled = true;
    cancel.disabled = false;
    status.textContent = t('suiteletContextPreviewLoading', 'Loading the current endpoint response…');
    output.hidden = true;
    responseActions.hidden = true;
    loadedPreview = undefined;
    const pageUrl = (() => {
      const parsed = new URL(report.safeWithoutCustomParams);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    })();
    const targetIdentity = sha256Hex(report.safeCurrentUrl).slice(0, 32);
    let intent: HighRiskAuditEntryV2;
    try {
      intent = await beginHighRiskAction({
        actionId: 'preview.current-response',
        featureId: 'suitelet-context-panel',
        operation: 'suiteletPreview',
        pageUrl,
        riskLevel: 'debug',
        role: sourceRole,
        safeguards: {
          backup: { hash: 'not-applicable', state: 'not-applicable' },
          dryRun: false,
          payload: {
            hash: `sha256:${sha256Hex(report.safeCurrentUrl)}`,
            marker: `suitelet-preview:${sha256Hex(report.safeCurrentUrl).slice(0, 32)}`,
          },
        },
        target: `suitelet-preview:${targetIdentity}`,
        targetUrl: pageUrl,
      });
    } catch {
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextPreviewAuditFailed',
          'The response was not requested because its local audit intent could not be recorded.',
        );
      }
      return;
    }

    if (requestController.signal.aborted || !currentPreviewScopeMatches()) {
      requestController.abort();
      try {
        await completeHighRiskAction(intent, {
          result: 'Suitelet preview cancelled because the page or panel changed before the request.',
          status: 'cancelled',
        });
      } catch {
        // The durable intent remains pending.
      }
      return;
    }

    try {
      const result = await previewCurrentSuiteletEndpoint(report, { signal: requestController.signal });
      let auditCompleted = true;
      try {
        await completeHighRiskAction(intent, {
          result: `Suitelet response request completed locally with HTTP ${result.status}; server-side effects are not observable.`,
          status: 'delegated-unobservable',
        });
      } catch {
        auditCompleted = false;
      }
      // Both the request and the final audit write awaited external work. Never
      // write into a panel or page that NetSuite reconciled in the meantime.
      if (requestController.signal.aborted || !currentPreviewScopeMatches()) {
        requestController.abort();
        return;
      }
      loadedPreview = result;
      output.hidden = false;
      output.textContent = result.body || t('suiteletContextPreviewEmpty', 'The response is empty.');
      responseActions.hidden = false;
      status.textContent = !auditCompleted
        ? t('suiteletContextPreviewAuditPending', 'Preview loaded; its durable audit outcome remains pending.')
        : result.truncated
        ? t('suiteletContextPreviewTruncated', 'Preview truncated at 1 MB.')
        : t('suiteletContextPreviewComplete', 'Preview loaded locally. This does not confirm any server-side outcome.');
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === 'AbortError';
      try {
        await completeHighRiskAction(intent, {
          result: aborted
            ? 'Suitelet response request was cancelled.'
            : `Suitelet response request failed; errorHash=sha256:${sha256Hex(error instanceof Error ? error.message : String(error))}`,
          status: aborted ? 'cancelled' : 'error',
        });
      } catch {
        // Preserve the request outcome; the durable intent remains pending.
      }
      if (!currentPreviewScopeMatches()) return;
      status.textContent = aborted
        ? t('suiteletContextPreviewCancelled', 'Preview request cancelled.')
        : `${t('suiteletContextPreviewUnavailable', 'The current endpoint response could not be loaded.')} ${makeAuditValuePreview(error instanceof Error ? error.message : '')}`;
    } finally {
      if (controller === requestController) controller = undefined;
      if (canUpdate()) {
        preview.disabled = false;
        cancel.disabled = true;
      }
    }
  });

  actions.append(preview, cancel);
  card.append(notice, actions, status, output, responseActions);
  root.append(card);
}

function appendClearDeployLogsControl(
  root: HTMLElement,
  report: SuiteletContextReport,
  context?: FeatureContext,
  currentUrl = location.href,
  pageDocument: Document = document,
  getCurrentPageUrl: () => string = () => location.href,
): void {
  const targetUrl = buildSuiteletClearDeployLogsUrl(report, currentUrl);
  if (!targetUrl) return;
  const uiDocument = root.ownerDocument;
  const sourcePageUrl = currentUrl;
  const sourceRole = buildFeatureExclusionContext(sourcePageUrl, pageDocument).role;

  const card = uiDocument.createElement('section');
  card.style.display = 'grid';
  card.style.gap = '8px';
  const note = uiDocument.createElement('p');
  note.className = 'warning';
  note.textContent = t(
    'suiteletContextClearDeployLogsNotice',
    'Clears the Suitelet deployment execution logs through NetSuite’s native server command frame.',
  );
  const button = uiDocument.createElement('button');
  button.type = 'button';
  button.textContent = t('suiteletContextClearDeployLogsButton', 'Clear Deploy Logs');
  const status = uiDocument.createElement('p');
  status.className = 'muted';
  const signal = context?.scope?.signal;
  const canUpdate = (): boolean => Boolean(
    signal &&
    !signal.aborted &&
    root.isConnected &&
    card.isConnected &&
    button.isConnected &&
    root.contains(card)
  );
  const findUniqueCommandFrame = (): HTMLIFrameElement | undefined => {
    const frames = pageDocument.querySelectorAll<HTMLIFrameElement>('iframe#server_commands');
    return frames.length === 1 ? frames[0] : undefined;
  };
  const frameFingerprint = (frame: HTMLIFrameElement): string => JSON.stringify({
    attributes: Array.from(frame.attributes)
      .map((attribute) => [attribute.name, attribute.value] as const)
      .sort(([left], [right]) => left.localeCompare(right)),
    name: frame.name,
    src: frame.src,
  });
  button.addEventListener('click', async () => {
    if (!canUpdate()) return;
    const frame = findUniqueCommandFrame();
    if (!frame) {
      status.textContent = t(
        'suiteletContextClearDeployLogsUnavailable',
        'Exactly one native NetSuite server command frame is required on this page.',
      );
      return;
    }
    const initialFrameFingerprint = frameFingerprint(frame);
    const pageUrl = (() => {
      const parsed = new URL(report.safeWithoutCustomParams);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    })();
    const targetHash = sha256Hex(targetUrl);
    const auditTargetUrl = (() => {
      const parsed = new URL(targetUrl);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    })();
    let intent: HighRiskAuditEntryV2;
    try {
      intent = await beginHighRiskAction({
        actionId: 'clear-deploy-logs.delegate',
        featureId: 'suitelet-context-panel',
        operation: 'suiteletClearDeployLogs',
        pageUrl,
        riskLevel: 'destructive',
        role: sourceRole,
        safeguards: {
          backup: { hash: 'not-applicable', state: 'not-created' },
          dryRun: false,
          payload: {
            hash: `sha256:${targetHash}`,
            marker: `suitelet-clear-logs:${targetHash.slice(0, 32)}`,
          },
        },
        target: `suitelet-clear-logs:${targetHash.slice(0, 32)}`,
        targetUrl: auditTargetUrl,
      });
    } catch {
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsAuditFailed',
          'Clear Deploy Logs was not delegated because its local audit intent could not be recorded.',
        );
      }
      return;
    }

    const frameScopeMatches = (): boolean => {
      const livePageUrl = getCurrentPageUrl();
      const currentReport = buildSuiteletContextReport(pageDocument, livePageUrl);
      const currentTargetUrl = buildSuiteletClearDeployLogsUrl(currentReport, livePageUrl);
      const currentFrame = findUniqueCommandFrame();
      return canUpdate() &&
        livePageUrl === sourcePageUrl &&
        buildFeatureExclusionContext(livePageUrl, pageDocument).role === sourceRole &&
        currentReport.safeCurrentUrl === report.safeCurrentUrl &&
        currentTargetUrl === targetUrl &&
        currentFrame === frame &&
        frame.isConnected &&
        frameFingerprint(frame) === initialFrameFingerprint;
    };
    const cancelChangedFrame = async (): Promise<void> => {
      try {
        await completeHighRiskAction(intent, {
          result: 'Clear Deploy Logs delegation cancelled because the page-owned command frame changed.',
          status: 'cancelled',
        });
      } catch {
        // The durable intent remains pending.
      }
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsTargetChanged',
          'The native NetSuite server command frame changed. Reopen the panel before delegating.',
        );
      }
    };
    if (!frameScopeMatches()) {
      await cancelChangedFrame();
      return;
    }

    let authorized: HighRiskAuditEntryV2;
    try {
      authorized = await authorizeHighRiskDelegation(intent, {
        result: 'Native Clear Deploy Logs delegation authorized; final continuity is pending.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      try {
        await completeHighRiskAction(intent, {
          result: `Clear Deploy Logs authorization failed; errorHash=sha256:${sha256Hex(message)}`,
          status: 'error',
        });
      } catch {
        // The durable intent remains pending when authorization and completion storage fail.
      }
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsAuthorizationFailed',
          'Clear Deploy Logs was not delegated because its authorization could not be recorded.',
        );
      }
      return;
    }

    // No await may occur between this final continuity check and frame navigation.
    if (!frameScopeMatches()) {
      try {
        await completeHighRiskAction(authorized, {
          result: 'Clear Deploy Logs delegation cancelled because the page-owned command frame changed during authorization.',
          status: 'cancelled',
        });
      } catch {
        // The durable authorization remains pending if completion storage is unavailable.
      }
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsTargetChanged',
          'The native NetSuite server command frame changed. Reopen the panel before delegating.',
        );
      }
      return;
    }

    try {
      frame.src = targetUrl;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      try {
        await completeHighRiskAction(authorized, {
          result: `Clear Deploy Logs delegation failed; errorHash=sha256:${sha256Hex(message)}`,
          status: 'error',
        });
      } catch {
        // Preserve the frame navigation failure.
      }
      if (canUpdate()) status.textContent = message;
      return;
    }

    try {
      await completeHighRiskAction(authorized, {
        result: 'Native Clear Deploy Logs navigation delegated; completion is not observed.',
        status: 'delegated-unobservable',
      });
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsDelegated',
          'Clear Deploy Logs was delegated to NetSuite.',
        );
      }
    } catch {
      if (canUpdate()) {
        status.textContent = t(
          'suiteletContextClearDeployLogsAuditPending',
          'Clear Deploy Logs was delegated; its durable audit outcome remains pending.',
        );
      }
    }
  }, signal ? { signal } : undefined);
  card.append(note, button, status);
  root.append(card);
}

export function renderSuiteletContextPanel(
  container: HTMLElement,
  context?: FeatureContext,
  resolver: (
    scriptId: string,
    deployId?: string,
    timeoutMs?: number,
  ) => Promise<BridgeResult<SuiteletContextResolution>> = resolveSuiteletContext,
): void {
  const pageDocument = context?.uiAdapter?.contentDocument ?? document;
  const hostDocument = context?.uiAdapter?.hostDocument ?? document;
  const pageUrl = context?.url || (hostDocument === document
    ? location.href
    : getDocumentPageUrl(hostDocument, location.href));
  const getCurrentPageUrl = (): string => hostDocument === document
    ? location.href
    : getDocumentPageUrl(hostDocument, pageUrl);
  const uiDocument = container.ownerDocument;
  const report = buildSuiteletContextReport(pageDocument, pageUrl);
  const root = uiDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = uiDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = report.isHostingEndpoint
    ? t('suiteletContextHostingSummary', 'Reads the current Suitelet/RESTlet URL and visible context. When needed, one typed read-only lookup resolves the exact Script/Deployment records. Preview can request this current same-origin endpoint only.')
    : t('suiteletContextNotHostingSummary', 'Current page is not a Suitelet/RESTlet hosting endpoint. No generated hosting URL is opened, probed, or requested.');

  const toolbar = uiDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, t('suiteletContextCopyJson', 'Copy JSON'), () => JSON.stringify(report, null, 2));
  appendCopyButton(toolbar, t('suiteletContextCopySafeUrl', 'Copy safe URL'), () => report.safeCurrentUrl);
  appendCopyButton(toolbar, t('suiteletContextCopyCoreUrl', 'Copy core URL'), () => report.safeWithoutCustomParams);

  const metadata = uiDocument.createElement('dl');
  metadata.style.display = 'grid';
  metadata.style.gridTemplateColumns = 'max-content 1fr';
  metadata.style.gap = '4px 10px';
  for (const [label, value] of [
    [t('suiteletContextDomainLabel', 'Domain'), report.accountDomain],
    [t('suiteletContextEnvironmentLabel', 'Environment'), report.environmentHint],
    [t('suiteletContextPageLabel', 'Page'), report.pageKind],
    [t('suiteletContextHostingEndpointLabel', 'Hosting endpoint'), report.isHostingEndpoint ? t('commonYes', 'yes') : t('commonNo', 'no')],
  ]) {
    const term = uiDocument.createElement('dt');
    term.textContent = label;
    const definition = uiDocument.createElement('dd');
    definition.textContent = value;
    metadata.append(term, definition);
  }

  const params = uiDocument.createElement('table');
  const head = uiDocument.createElement('thead');
  const headRow = uiDocument.createElement('tr');
  for (const label of [
    t('suiteletContextParamHeader', 'Param'),
    t('suiteletContextValueHeader', 'Value'),
  ]) {
    const cell = uiDocument.createElement('th');
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);
  params.append(head);
  const body = uiDocument.createElement('tbody');
  for (const [key, value] of Object.entries(report.params)) {
    const row = uiDocument.createElement('tr');
    const keyCell = uiDocument.createElement('td');
    keyCell.textContent = key;
    const valueCell = uiDocument.createElement('td');
    valueCell.textContent = value;
    row.append(keyCell, valueCell);
    body.append(row);
  }
  params.append(body);

  const links = uiDocument.createElement('ul');
  for (const link of report.visibleLinks.slice(0, 20)) {
    const item = uiDocument.createElement('li');
    const anchor = uiDocument.createElement('a');
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer';
    anchor.textContent = link.label;
    item.append(anchor);
    links.append(item);
  }

  root.append(summary, toolbar, metadata, params, links);
  appendSuiteletRecordLinks(root, report, context, pageDocument, pageUrl, resolver);
  appendPreviewControls(root, report, context, pageDocument, pageUrl, getCurrentPageUrl);
  appendClearDeployLogsControl(
    root,
    report,
    context,
    pageUrl,
    pageDocument,
    getCurrentPageUrl,
  );
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suitelet-context-panel', context });
  },
  renderPanel(container, context) {
    renderSuiteletContextPanel(container, context);
  },
};

export default entry;
