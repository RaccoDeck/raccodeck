import { collectNetSuiteFields } from '../../../core/netsuite/dom-fields';
import { sanitizeNetSuiteUrl } from '../../../core/netsuite/url-sanitization';

export interface DeploymentUrlCandidate {
  kind: 'restlet' | 'suitelet';
  label: string;
  source: 'generated' | 'visible-link' | 'visible-text';
  url: string;
}

export interface SuiteScriptModuleSummary {
  entryPoints: string[];
  nativeModules: string[];
  relativeModules: string[];
  suiteScriptsModules: string[];
  totalDependencies: number;
}

export interface ScriptWorkspaceLink {
  href: string;
  label: string;
  source: 'derived-from-visible-fields' | 'visible-link';
}

export interface ScriptWorkspaceSourceSummary {
  apiVersions: string[];
  entryPoints: string[];
  fieldIds: string[];
  id: string;
  label: string;
  moduleSummary: SuiteScriptModuleSummary;
  modules: string[];
  recordTypes: string[];
  size: number;
}

export interface ScriptWorkspaceContext {
  deployId?: string;
  fileId?: string;
  pageKind: 'file-cabinet' | 'other' | 'restlet' | 'script-deployment' | 'script-record' | 'suitelet';
  safeCurrentUrl: string;
  scriptId?: string;
  scriptInternalId?: string;
  sources: ScriptWorkspaceSourceSummary[];
  url: string;
  visibleFields: Record<string, string>;
  visibleLinks: ScriptWorkspaceLink[];
  visibleOrCopyOnlyHostingUrls: DeploymentUrlCandidate[];
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

function safeParseUrl(urlLike: string): URL {
  try {
    return new URL(urlLike);
  } catch {
    return new URL('https://example.app.netsuite.com/');
  }
}

export { sanitizeNetSuiteUrl };

export function getScriptWorkspacePageKind(urlLike: string): ScriptWorkspaceContext['pageKind'] {
  const parsed = safeParseUrl(urlLike);
  const path = parsed.pathname.toLowerCase();
  if (path.endsWith('/app/common/scripting/script.nl')) return 'script-record';
  if (path.endsWith('/app/common/scripting/scriptrecord.nl') || path.endsWith('/app/common/scripting/scriptdeployment.nl')) {
    return 'script-deployment';
  }
  if (path.endsWith('/app/common/media/mediaitem.nl')) return 'file-cabinet';
  if (path.endsWith('/app/site/hosting/scriptlet.nl')) return 'suitelet';
  if (path.endsWith('/app/site/hosting/restlet.nl')) return 'restlet';
  return 'other';
}

function sanitizeVisibleFieldValue(value: string | null | undefined): string {
  return cleanText(value).replace(/https?:\/\/[^\s<>"']+/gi, (match) => sanitizeNetSuiteUrl(match));
}

function collectVisibleFields(root: ParentNode): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const field of collectNetSuiteFields(root)) {
    const value = sanitizeVisibleFieldValue(field.value);
    const label = cleanText(field.label);
    if (!value || field.fieldKind === 'hidden') continue;
    if (/(password|secret|token|credential|key)$/i.test(field.id) || /(password|secret|token|credential|key)$/i.test(label)) {
      continue;
    }
    fields[field.id] = value;
  }
  return fields;
}

function valueMatching(fields: Record<string, string>, patterns: RegExp[]): string | undefined {
  for (const [id, value] of Object.entries(fields)) {
    if (patterns.some((pattern) => pattern.test(id))) return value;
  }
  return undefined;
}

function normalizeSameOriginHref(href: string | null | undefined, baseUrl: string): string | undefined {
  if (!href || /^javascript:/i.test(href)) return undefined;
  try {
    const parsed = new URL(href, baseUrl);
    const base = new URL(baseUrl);
    if (!/^https?:$/.test(parsed.protocol) || parsed.origin !== base.origin) return undefined;
    return sanitizeNetSuiteUrl(parsed.toString());
  } catch {
    return undefined;
  }
}

function sanitizeVisibleLinkLabel(label: string | null | undefined): string {
  return cleanText(label).replace(/https?:\/\/[^\s<>"']+/gi, (match) => sanitizeNetSuiteUrl(match));
}

export function collectVisibleScriptWorkspaceLinks(root: ParentNode, url: string): ScriptWorkspaceLink[] {
  const seen = new Set<string>();
  const links: ScriptWorkspaceLink[] = [];
  for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = normalizeSameOriginHref(anchor.getAttribute('href'), url);
    if (!href || seen.has(href)) continue;
    seen.add(href);
    links.push({
      href,
      label: sanitizeVisibleLinkLabel(anchor.textContent || anchor.title) || href,
      source: 'visible-link',
    });
  }
  return links.slice(0, 50);
}

function sanitizeDeploymentCandidate(candidate: DeploymentUrlCandidate): DeploymentUrlCandidate {
  return {
    ...candidate,
    url: sanitizeNetSuiteUrl(candidate.url),
  };
}

export interface ScriptWorkspaceAnalyzers {
  analyzeSuiteScript: (source: string) => {
    apiVersions: string[];
    entryPoints: string[];
    fieldIds: string[];
    modules: string[];
    recordTypes: string[];
  };
  analyzeSuiteScriptModules: (source: string) => SuiteScriptModuleSummary;
  buildScriptDeploymentUrlReport: (root: ParentNode, url: string) => {
    deployId?: string;
    existingUrls: DeploymentUrlCandidate[];
    generatedUrls: DeploymentUrlCandidate[];
    scriptId?: string;
    scriptInternalId?: string;
  };
  collectVisibleSuiteScriptSources: (root: ParentNode) => Array<{ id: string; label: string; text: string }>;
}

export type ScriptWorkspaceAnalyzerLoader = () => Promise<ScriptWorkspaceAnalyzers>;

export interface ScriptWorkspaceService {
  buildScriptWorkspaceContext(root?: ParentNode, url?: string): Promise<ScriptWorkspaceContext>;
}

export function createScriptWorkspaceService(
  loadAnalyzers: ScriptWorkspaceAnalyzerLoader,
): ScriptWorkspaceService {
  return Object.freeze({
    buildScriptWorkspaceContext(root: ParentNode = document, url = location.href) {
      return buildScriptWorkspaceContext(root, url, loadAnalyzers);
    },
  });
}

function summarizeSource(
  source: { id: string; label: string; text: string },
  analyzers: ScriptWorkspaceAnalyzers,
): ScriptWorkspaceSourceSummary {
  const analysis = analyzers.analyzeSuiteScript(source.text);
  return {
    apiVersions: analysis.apiVersions,
    entryPoints: analysis.entryPoints,
    fieldIds: analysis.fieldIds.slice(0, 100),
    id: source.id,
    label: source.label,
    moduleSummary: analyzers.analyzeSuiteScriptModules(source.text),
    modules: analysis.modules,
    recordTypes: analysis.recordTypes,
    size: source.text.length,
  };
}

export async function buildScriptWorkspaceContext(
  root: ParentNode = document,
  url = location.href,
  loadAnalyzers?: ScriptWorkspaceAnalyzerLoader,
): Promise<ScriptWorkspaceContext> {
  if (!loadAnalyzers) {
    throw new Error('Script Workspace analyzers must be supplied by the composition layer.');
  }
  const analyzers = await loadAnalyzers();
  const parsed = safeParseUrl(url);
  const visibleFields = collectVisibleFields(root);
  const deploymentReport = analyzers.buildScriptDeploymentUrlReport(root, url);
  const scriptId =
    deploymentReport.scriptId ??
    parsed.searchParams.get('script') ??
    parsed.searchParams.get('scriptid') ??
    valueMatching(visibleFields, [/scriptid/, /script.*id/]);
  const deployId =
    deploymentReport.deployId ??
    parsed.searchParams.get('deploy') ??
    parsed.searchParams.get('deployid') ??
    valueMatching(visibleFields, [/deployid/, /deployment.*id/]);
  const fileId = parsed.pathname.toLowerCase().endsWith('/app/common/media/mediaitem.nl') ? parsed.searchParams.get('id') ?? undefined : undefined;

  return {
    deployId: deployId ?? undefined,
    fileId,
    pageKind: getScriptWorkspacePageKind(url),
    safeCurrentUrl: sanitizeNetSuiteUrl(url),
    scriptId: scriptId ?? undefined,
    scriptInternalId: deploymentReport.scriptInternalId,
    sources: analyzers.collectVisibleSuiteScriptSources(root).slice(0, 20)
      .map((source) => summarizeSource(source, analyzers)),
    url: sanitizeNetSuiteUrl(url),
    visibleFields,
    visibleLinks: collectVisibleScriptWorkspaceLinks(root, url),
    visibleOrCopyOnlyHostingUrls: [...deploymentReport.existingUrls, ...deploymentReport.generatedUrls].map(sanitizeDeploymentCandidate),
  };
}

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeScriptWorkspaceMarkdown(context: ScriptWorkspaceContext): string {
  return [
    '# Script Workspace Helper',
    '',
    `Source: ${context.safeCurrentUrl}`,
    `Page kind: ${context.pageKind}`,
    `Script: ${context.scriptId ?? 'unknown'}`,
    `Deployment: ${context.deployId ?? 'unknown'}`,
    `File: ${context.fileId ?? 'unknown'}`,
    '',
    '| Source | Size | N modules | Entry points |',
    '| --- | ---: | --- | --- |',
    ...context.sources.map((source) =>
      `| ${escapeMarkdown(source.label)} | ${source.size} | ${escapeMarkdown(source.modules.join(', ') || 'none')} | ${escapeMarkdown(source.entryPoints.join(', ') || 'none')} |`,
    ),
    '',
    '## Visible same-origin links',
    '',
    ...context.visibleLinks.map((link) => `- [${escapeMarkdown(link.label)}](${link.href})`),
  ].join('\n');
}
