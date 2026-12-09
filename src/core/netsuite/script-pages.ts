export interface ScriptPageContext {
  csrfToken?: string;
  logLevel: string;
  scriptId?: string;
  scriptRecordId?: string;
}

export interface ScriptExecutionLogUrlResult {
  context: ScriptPageContext;
  url: string;
}

function isNumericId(value: string | null | undefined): value is string {
  return /^\d+$/.test(String(value ?? '').trim());
}

function getUrlParam(urlLike: string, name: string): string | undefined {
  try {
    return new URL(urlLike).searchParams.get(name)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function extractIdFromHref(href: string | null | undefined, baseUrl: string): string | undefined {
  if (!href) return undefined;
  try {
    const id = new URL(href, baseUrl).searchParams.get('id')?.trim();
    return isNumericId(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

function valueOfInput(root: ParentNode, selector: string): string | undefined {
  const input = root.querySelector<HTMLInputElement>(selector);
  const value = input?.value || input?.getAttribute('value') || '';
  return value.trim() || undefined;
}

function normalizeLogLevel(value: string | undefined): string {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw || raw === '@ALL@' || raw === '- ALL -') return 'ALL';
  return raw;
}

export function getCurrentScriptLogLevel(root: ParentNode = document): string {
  return normalizeLogLevel(valueOfInput(root, 'input[name="ScriptNote_TYPE"]'));
}

export function getCsrfToken(urlLike: string, root: ParentNode = document): string | undefined {
  const fromUrl = getUrlParam(urlLike, '_csrf');
  if (fromUrl) return fromUrl;

  const fromInput = valueOfInput(root, 'input[name="_csrf"], input[name="csrf"]');
  if (fromInput) return fromInput;

  const meta = root.querySelector<HTMLMetaElement>('meta[name="csrf-token"], meta[name="_csrf"]');
  return meta?.content.trim() || undefined;
}

export function getScriptPageContext(urlLike: string, root: ParentNode = document): ScriptPageContext {
  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    parsed = new URL('https://example.app.netsuite.com/');
  }

  const pathname = parsed.pathname.toLowerCase();
  const recordId = parsed.searchParams.get('id')?.trim() || undefined;
  const isScriptPage = pathname.endsWith('/app/common/scripting/script.nl');
  const isDeploymentPage =
    pathname.endsWith('/app/common/scripting/scriptrecord.nl') ||
    pathname.endsWith('/app/common/scripting/scriptdeployment.nl');

  let scriptId = isScriptPage && isNumericId(recordId) ? recordId : undefined;
  if (!scriptId) {
    scriptId =
      valueOfInput(root, 'input[name="script"], input[name="scriptid"], input[name="scriptId"], input[id*="scriptid"]') ??
      extractIdFromHref(
        root.querySelector<HTMLAnchorElement>('a[href*="/app/common/scripting/script.nl?id="]')?.getAttribute('href'),
        parsed.origin,
      ) ??
      undefined;
  }

  const urlScriptId = getUrlParam(urlLike, 'script') ?? getUrlParam(urlLike, 'scriptid') ?? getUrlParam(urlLike, 'scriptId');
  if (!scriptId && isNumericId(urlScriptId)) scriptId = urlScriptId;

  return {
    csrfToken: getCsrfToken(urlLike, root),
    logLevel: getCurrentScriptLogLevel(root),
    scriptId: isNumericId(scriptId) ? scriptId : undefined,
    scriptRecordId: isDeploymentPage && isNumericId(recordId) ? recordId : undefined,
  };
}

export function buildScriptExecutionLogUrl(
  urlLike: string,
  root: ParentNode = document,
): ScriptExecutionLogUrlResult {
  const context = getScriptPageContext(urlLike, root);
  const base = new URL(urlLike);
  const url = new URL('/app/common/scripting/scriptnotearchive.nl', base.origin);
  const params = url.searchParams;

  params.set('loglevel', context.logLevel);
  params.set('daterange', 'ALL');
  params.set('datefrom', '');
  params.set('dateto', '');
  params.set('scriptId', context.scriptId ?? '');
  params.set('scriptRecordId', context.scriptRecordId ?? '');
  params.set('sortcol', 'timestamp');
  params.set('sortdir', 'DESC');
  params.set('csv', 'HTML');
  params.set('OfficeXML', 'F');
  params.set('pdf', '');
  params.set('size', '1000');
  params.set('datemodi', 'WITHIN');
  params.set('date', 'ALL');
  if (context.csrfToken) params.set('_csrf', context.csrfToken);

  return { context, url: url.toString() };
}
