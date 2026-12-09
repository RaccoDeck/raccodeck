import type { FeatureEntry } from '../../core/feature-contract';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { buildResponsePreviewFromElement, findResponsePreviewTargets, type ResponsePreview } from '../../core/netsuite/response-preview';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { renderJsonTree } from '../../core/ui-kit/json-tree';
import { appendCopyButton as appendUiCopyButton } from '../../core/ui-kit/content';

const PROCESSED_ATTR = 'data-nsp-json-pretty-viewer';
const ERROR_ATTR = 'data-nsp-json-pretty-viewer-error';
const originalText = new Map<HTMLElement, string>();
let unsubscribeMutations: (() => void) | undefined;
let activeContentDocument: Document = document;
let activeUrl = location.href;

function appendDownloadButton(
  parent: HTMLElement,
  label: string,
  preview: ResponsePreview,
  urlLike: string,
): void {
  const ownerDocument = parent.ownerDocument;
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => {
    const download = buildResponsePreviewDownload(preview, urlLike);
    downloadTextFile(download.filename, download.content, download.mimeType, ownerDocument);
  });
  parent.appendChild(button);
}

function responseKindLabel(preview: ResponsePreview): string {
  if (preview.kind === 'jsonl') return 'JSONL';
  return preview.kind.toUpperCase();
}

function copyLabel(preview: ResponsePreview): string {
  if (preview.encoding === 'base64') return `Copy decoded ${responseKindLabel(preview)}`;
  if (preview.kind === 'jsonl') return 'Copy normalized JSONL';
  return `Copy pretty ${responseKindLabel(preview)}`;
}

function responseDownloadExtension(preview: ResponsePreview): string {
  if (preview.kind === 'jsonl') return 'jsonl';
  if (['csv', 'json', 'tsv', 'xml'].includes(preview.kind)) return preview.kind;
  return 'txt';
}

function responseDownloadMimeType(preview: ResponsePreview): string {
  if (preview.kind === 'csv') return 'text/csv;charset=utf-8';
  if (preview.kind === 'json') return 'application/json;charset=utf-8';
  if (preview.kind === 'jsonl') return 'application/x-ndjson;charset=utf-8';
  if (preview.kind === 'tsv') return 'text/tab-separated-values;charset=utf-8';
  if (preview.kind === 'xml') return 'application/xml;charset=utf-8';
  return 'text/plain;charset=utf-8';
}

function downloadLabel(preview: ResponsePreview): string {
  const extension = responseDownloadExtension(preview);
  if (preview.encoding === 'base64') return `Download decoded .${extension}`;
  if (preview.kind === 'jsonl') return 'Download normalized .jsonl';
  return `Download .${extension}`;
}

function urlFilenameParts(urlLike: string): Array<string | undefined> {
  try {
    const parsed = new URL(urlLike);
    const context = getNetSuiteUrlContext(parsed.href);
    const pathLeaf = parsed.pathname.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '') || undefined;
    const id = parsed.searchParams.get('id') ??
      parsed.searchParams.get('searchid') ??
      parsed.searchParams.get('script') ??
      parsed.searchParams.get('deploy') ??
      undefined;

    return [
      context.pageType !== 'unknown' ? context.pageType : undefined,
      pathLeaf,
      id ? `id-${id}` : undefined,
    ];
  } catch {
    return [];
  }
}

export function buildResponsePreviewDownload(
  preview: ResponsePreview,
  urlLike = location.href,
): { content: string; filename: string; mimeType: string } {
  const extension = responseDownloadExtension(preview);
  const content = preview.kind === 'csv' || preview.kind === 'tsv'
    ? preview.decodedText ?? preview.text
    : preview.formatted;

  return {
    content,
    filename: buildExportFilename(
      [
        'netsuite',
        'response-preview',
        ...urlFilenameParts(urlLike),
        preview.encoding === 'base64' ? 'decoded-base64' : undefined,
        preview.kind !== 'text' ? preview.kind : undefined,
      ],
      extension,
      'netsuite-response-preview',
    ),
    mimeType: responseDownloadMimeType(preview),
  };
}

function renderXmlBlock(formatted: string, ownerDocument: Document): HTMLElement {
  const pre = ownerDocument.createElement('pre');
  pre.setAttribute('data-nsp-xml-pretty-viewer', '1');
  pre.style.margin = '0';
  pre.style.whiteSpace = 'pre-wrap';
  pre.textContent = formatted;
  return pre;
}

function renderDelimitedTable(preview: ResponsePreview, ownerDocument: Document): HTMLElement {
  const table = ownerDocument.createElement('table');
  table.setAttribute('data-nsp-delimited-pretty-viewer', '1');
  const head = ownerDocument.createElement('thead');
  const headRow = ownerDocument.createElement('tr');
  for (const header of preview.preview?.headers ?? []) {
    const cell = ownerDocument.createElement('th');
    cell.textContent = header;
    headRow.append(cell);
  }
  head.append(headRow);

  const body = ownerDocument.createElement('tbody');
  for (const row of preview.preview?.rows.slice(0, 250) ?? []) {
    const tableRow = ownerDocument.createElement('tr');
    for (const value of row) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      tableRow.append(cell);
    }
    body.append(tableRow);
  }
  table.append(head, body);
  return table;
}

function renderJsonLinesBlock(preview: ResponsePreview, ownerDocument: Document): HTMLElement {
  const wrapper = ownerDocument.createElement('div');
  wrapper.setAttribute('data-nsp-jsonl-pretty-viewer', '1');
  const summary = ownerDocument.createElement('div');
  summary.textContent = `${preview.jsonLines?.length ?? 0} JSON Lines entr${preview.jsonLines?.length === 1 ? 'y' : 'ies'}`;
  summary.style.marginBottom = '6px';
  wrapper.append(summary, renderJsonTree(preview.jsonLines ?? [], ownerDocument));
  return wrapper;
}

export function beautifyDebuggingJson(target: HTMLElement, urlLike = location.href): boolean {
  if (target.getAttribute(PROCESSED_ATTR) === '1') return true;

  const preview = buildResponsePreviewFromElement(target);
  if (preview.kind === 'text' || !preview.valid) {
    const error = preview.valid ? 'Unsupported response format' : 'Invalid JSON/XML/CSV/TSV/JSONL/base64 response';
    target.setAttribute(ERROR_ATTR, error);
    target.title = `Invalid JSON/XML/CSV/TSV/JSONL/base64: ${error}`;
    return false;
  }

  originalText.set(target, target.textContent ?? '');
  target.textContent = '';
  target.setAttribute(PROCESSED_ATTR, '1');
  target.removeAttribute(ERROR_ATTR);

  const ownerDocument = target.ownerDocument;
  const toolbar = ownerDocument.createElement('div');
  toolbar.style.marginBottom = '8px';
  appendUiCopyButton(toolbar, copyLabel(preview), () => preview.formatted);
  appendDownloadButton(toolbar, downloadLabel(preview), preview, urlLike);
  if (preview.kind === 'json') {
    target.append(toolbar, renderJsonTree(preview.jsonValue ?? null, ownerDocument));
  } else if (preview.kind === 'jsonl') {
    target.append(toolbar, renderJsonLinesBlock(preview, ownerDocument));
  } else if (preview.kind === 'xml') {
    target.append(toolbar, renderXmlBlock(preview.formatted, ownerDocument));
  } else if (preview.kind === 'csv' || preview.kind === 'tsv') {
    target.append(toolbar, renderDelimitedTable(preview, ownerDocument));
  }
  return true;
}

function refresh(): void {
  for (const target of findResponsePreviewTargets(activeContentDocument)) {
    // NetSuite Next briefly exposes large JSON bootstrap state as the body of
    // an application route. Formatting that body destroys the SPA mount point
    // before Next can hydrate. Explicit response blocks (pre/code/debugging)
    // remain eligible on Next pages.
    if (target === activeContentDocument.body) {
      try {
        if (new URL(activeUrl).pathname.toLowerCase().startsWith('/next/')) continue;
      } catch {
        // Invalid URLs retain the existing bounded response-preview behavior.
      }
    }
    beautifyDebuggingJson(target, activeUrl);
  }
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;

  for (const [target, text] of originalText.entries()) {
    if (!target.isConnected) continue;
    target.textContent = text;
    target.removeAttribute(PROCESSED_ATTR);
    target.removeAttribute(ERROR_ATTR);
    target.removeAttribute('title');
  }
  originalText.clear();

  activeContentDocument.querySelectorAll<HTMLElement>(`[${ERROR_ATTR}]`).forEach((target) => {
    target.removeAttribute(ERROR_ATTR);
    target.removeAttribute('title');
  });
}

const entry: FeatureEntry = {
  onEnable(context) {
    cleanup();
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url;
    refresh();
    unsubscribeMutations = subscribeDomMutations(
      'json-pretty-viewer',
      refresh,
      activeContentDocument.documentElement,
    );
  },
  onDisable() {
    cleanup();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.contentDocument ?? document;
    if (nextDocument !== activeContentDocument) {
      cleanup();
      activeContentDocument = nextDocument;
      unsubscribeMutations = subscribeDomMutations(
        'json-pretty-viewer',
        refresh,
        activeContentDocument.documentElement,
      );
    }
    activeUrl = context.url;
    refresh();
  },
};

export default entry;
