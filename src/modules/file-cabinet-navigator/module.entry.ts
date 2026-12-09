import { normalizeText as cleanText } from '../../core/utils/text';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface FileCabinetLink {
  id?: string;
  kind: 'file' | 'folder' | 'media' | 'other';
  markdown: string;
  path: string;
  text: string;
  url: string;
}

export interface FileCabinetAssociation {
  id?: string;
  kind: 'file' | 'folder' | 'media' | 'script-deployment' | 'script-record';
  label: string;
  relation: 'related-file' | 'related-script' | 'tree-navigation';
  url: string;
}

export interface FileCabinetAssociationReport {
  current: FileCabinetCurrentLocation;
  relatedFiles: FileCabinetAssociation[];
  relatedScripts: FileCabinetAssociation[];
  treeNavigation: FileCabinetAssociation[];
}

export interface FileCabinetCurrentLocation {
  id?: string;
  isFileCabinetPage: boolean;
  kind?: FileCabinetLink['kind'];
  path?: string;
  title: string;
  url: string;
}

function classify(pathname: string): FileCabinetLink['kind'] | undefined {
  if (/folder\.nl$/i.test(pathname)) return 'folder';
  if (/mediaitem\.nl$/i.test(pathname)) return 'file';
  if (/\/(?:core|app\/common)\/media\/media\.nl$/i.test(pathname)) return 'media';
  if (pathname.includes('/app/common/media/')) return 'other';
  return undefined;
}

function toReadOnlySameOriginUrl(raw: string | null | undefined, currentUrl: string): URL | undefined {
  if (!raw || /^javascript:/i.test(raw.trim())) return undefined;
  try {
    const base = new URL(currentUrl);
    const target = new URL(raw, base);
    if (!/^https?:$/i.test(target.protocol) || target.origin !== base.origin) return undefined;
    const sanitized = new URL(sanitizeNetSuiteUrl(target.toString()));
    sanitized.searchParams.delete('e');
    sanitized.searchParams.delete('edit');
    return sanitized;
  } catch {
    return undefined;
  }
}

function markdownEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

function normalizePath(text: string, url: URL): string {
  const visible = cleanText(text);
  if (visible.includes('/')) return visible;

  const pathFromUrl = cleanText(url.pathname.split('/').filter(Boolean).join('/'));
  if (visible) return visible;
  return pathFromUrl || url.toString();
}

export function buildFileCabinetCopyPayload(link: FileCabinetLink): Pick<FileCabinetLink, 'markdown' | 'path' | 'url'> {
  return {
    markdown: link.markdown,
    path: link.path,
    url: link.url,
  };
}

export function collectFileCabinetLinks(root: ParentNode = document, currentUrl = location.href): FileCabinetLink[] {
  const seen = new Set<string>();
  const links: FileCabinetLink[] = [];
  for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const url = toReadOnlySameOriginUrl(anchor.getAttribute('href'), currentUrl);
    if (!url) continue;
    const kind = classify(url.pathname);
    if (!kind || seen.has(url.toString())) continue;
    seen.add(url.toString());
    const text = cleanText(anchor.textContent) || url.pathname;
    const path = normalizePath(text, url);
    links.push({
      id: url.searchParams.get('id') ?? undefined,
      kind,
      markdown: `[${markdownEscape(text)}](${url.toString()})`,
      path,
      text,
      url: url.toString(),
    });
  }
  return links.sort((a, b) => `${a.kind}:${a.text}`.localeCompare(`${b.kind}:${b.text}`));
}

function classifyScriptAssociation(pathname: string): FileCabinetAssociation['kind'] | undefined {
  if (/\/app\/common\/scripting\/(?:script|scriptrecord)\.nl$/i.test(pathname)) return 'script-record';
  if (/\/app\/common\/scripting\/scriptdeployment\.nl$/i.test(pathname)) return 'script-deployment';
  return undefined;
}

function toAssociation(link: FileCabinetLink): FileCabinetAssociation | undefined {
  if (link.kind === 'other') return undefined;
  return {
    id: link.id,
    kind: link.kind,
    label: link.text,
    relation: link.kind === 'folder' ? 'tree-navigation' : 'related-file',
    url: link.url,
  };
}

function collectScriptAssociations(root: ParentNode, currentUrl: string): FileCabinetAssociation[] {
  const seen = new Set<string>();
  const associations: FileCabinetAssociation[] = [];

  for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const url = toReadOnlySameOriginUrl(anchor.getAttribute('href'), currentUrl);
    if (!url || seen.has(url.toString())) continue;
    const kind = classifyScriptAssociation(url.pathname);
    if (!kind) continue;
    seen.add(url.toString());
    associations.push({
      id: url.searchParams.get('id') ?? undefined,
      kind,
      label: cleanText(anchor.textContent) || url.pathname,
      relation: 'related-script',
      url: url.toString(),
    });
  }

  return associations.sort((a, b) => `${a.kind}:${a.label}`.localeCompare(`${b.kind}:${b.label}`)).slice(0, 50);
}

export function buildFileCabinetAssociationReport(
  root: ParentNode = document,
  currentUrl = location.href,
): FileCabinetAssociationReport {
  const current = inspectCurrentFileCabinetLocation(currentUrl, root);
  const fileLinks = collectFileCabinetLinks(root, currentUrl);
  const currentUrlSafe = current.url;
  const fileAssociations = fileLinks
    .map(toAssociation)
    .filter((association): association is FileCabinetAssociation => Boolean(association))
    .filter((association) => association.url !== currentUrlSafe);

  return {
    current,
    relatedFiles: fileAssociations.filter((association) => association.relation === 'related-file'),
    relatedScripts: collectScriptAssociations(root, currentUrl),
    treeNavigation: fileAssociations.filter((association) => association.relation === 'tree-navigation'),
  };
}

function getVisibleTitle(root: ParentNode): string {
  const selectors = [
    'h1',
    '.uir-record-name',
    '.uir-page-title-firstline',
    '[data-page-title]',
    '[data-widget="page-title"]',
  ];
  for (const selector of selectors) {
    const text = cleanText(root.querySelector<HTMLElement>(selector)?.textContent);
    if (text) return text;
  }
  const ownerDocument = root.nodeType === 9 ? root as Document : root.ownerDocument;
  return cleanText(ownerDocument?.title) || 'Current File Cabinet page';
}

function getVisibleBreadcrumbPath(root: ParentNode, fallback: string): string {
  const crumbs = Array.from(
    root.querySelectorAll<HTMLElement>(
      '.uir-breadcrumb a, .uir-breadcrumb span, .breadcrumb a, .breadcrumb span, [data-ns-breadcrumb] a, [data-ns-breadcrumb] span',
    ),
  )
    .map((node) => cleanText(node.textContent))
    .filter(Boolean);
  if (crumbs.length) return crumbs.join(' / ');
  return fallback;
}

export function inspectCurrentFileCabinetLocation(
  currentUrl = location.href,
  root: ParentNode = document,
): FileCabinetCurrentLocation {
  let url: URL;
  try {
    url = new URL(currentUrl);
  } catch {
    return {
      isFileCabinetPage: false,
      title: 'Unknown page',
      url: currentUrl,
    };
  }

  const kind = classify(url.pathname);
  const title = getVisibleTitle(root);
  const readOnlyUrl = toReadOnlySameOriginUrl(currentUrl, currentUrl) ?? url;
  return {
    id: url.searchParams.get('id') ?? undefined,
    isFileCabinetPage: Boolean(kind),
    kind,
    path: kind ? getVisibleBreadcrumbPath(root, title) : undefined,
    title,
    url: readOnlyUrl.toString(),
  };
}

function appendOpenLink(parent: HTMLElement, label: string, url: string): void {
  const anchor = parent.ownerDocument.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noreferrer';
  anchor.textContent = label;
  parent.append(anchor);
}

function renderAssociationTable(
  titleText: string,
  caption: string,
  associations: readonly FileCabinetAssociation[],
  ownerDocument: Document,
): HTMLElement {
  const section = ownerDocument.createElement('section');
  const title = ownerDocument.createElement('h3');
  title.textContent = titleText;
  section.append(title);

  if (!associations.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'muted';
    empty.textContent = t('featureFileCabinetNavigatorNoAssociations', 'No visible associations detected.');
    section.append(empty);
    return section;
  }

  const { table, body } = createDataTable(
    [
      t('featureFileCabinetNavigatorAssociationKind', 'Kind'),
      t('featureFileCabinetNavigatorAssociationId', 'ID'),
      t('featureFileCabinetNavigatorAssociationLabel', 'Label'),
      t('featureFileCabinetNavigatorAssociationActions', 'Actions'),
    ],
    { caption, document: ownerDocument },
  );

  for (const association of associations) {
    const row = ownerDocument.createElement('tr');
    for (const value of [association.kind, association.id ?? '', association.label]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const actions = ownerDocument.createElement('td');
    actions.style.display = 'flex';
    actions.style.flexWrap = 'wrap';
    actions.style.gap = '6px';
    appendOpenLink(actions, t('featureFileCabinetNavigatorOpenLink', 'Open'), association.url);
    appendCopyButton(actions, t('featureFileCabinetNavigatorCopyUrl', 'Copy URL'), () => association.url);
    row.append(actions);
    body.append(row);
  }

  section.append(table);
  return section;
}

export function renderFileCabinetNavigatorPanel(container: HTMLElement, context?: FeatureContext): void {
  const ownerDocument = container.ownerDocument;
  const sourceDocument = context?.uiAdapter?.contentDocument ?? ownerDocument;
  const sourceUrl = (() => {
    try {
      const parsed = new URL(sourceDocument.location?.href);
      return isNetSuiteHostname(parsed.hostname) && /^\/(?:app|core)\//i.test(parsed.pathname)
        ? parsed.href
        : context?.url ?? location.href;
    } catch {
      return context?.url ?? location.href;
    }
  })();
  const links = collectFileCabinetLinks(sourceDocument, sourceUrl);
  const current = inspectCurrentFileCabinetLocation(sourceUrl, sourceDocument);
  const associations = buildFileCabinetAssociationReport(sourceDocument, sourceUrl);
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  if (current.isFileCabinetPage) {
    const currentPanel = ownerDocument.createElement('section');
    currentPanel.style.border = '1px solid #e2e8f0';
    currentPanel.style.borderRadius = '6px';
    currentPanel.style.padding = '10px';
    const title = ownerDocument.createElement('strong');
    title.textContent = 'Current File Cabinet context';
    const details = ownerDocument.createElement('p');
    details.className = 'muted';
    details.textContent = `${current.kind ?? 'file-cabinet'}${current.id ? ` #${current.id}` : ''} | ${current.path ?? current.title}`;
    const toolbar = ownerDocument.createElement('div');
    toolbar.className = 'toolbar';
    appendCopyButton(toolbar, 'Copy current URL', () => current.url);
    appendCopyButton(toolbar, 'Copy current path', () => current.path ?? current.title);
    appendCopyButton(toolbar, 'Copy current Markdown', () => `[${markdownEscape(current.title)}](${current.url})`);
    currentPanel.append(title, details, toolbar);
    root.append(currentPanel);
  }

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${links.length} File Cabinet links detected in the visible page. Copy actions use only visible URL and label metadata.`;
  const copyToolbar = ownerDocument.createElement('div');
  copyToolbar.className = 'toolbar';
  appendCopyButton(copyToolbar, 'Copy JSON', () => JSON.stringify(links, null, 2), links.length === 0);
  appendCopyButton(
    copyToolbar,
    'Copy Markdown',
    () => links.map((link) => `- ${link.markdown}`).join('\n'),
    links.length === 0,
  );
  root.append(summary, copyToolbar);
  root.append(
    renderAssociationTable(
      t('featureFileCabinetNavigatorRelatedScripts', 'Related scripts'),
      t('featureFileCabinetNavigatorRelatedScriptsCaption', 'Visible related script records and deployments'),
      associations.relatedScripts,
      ownerDocument,
    ),
    renderAssociationTable(
      t('featureFileCabinetNavigatorRelatedFiles', 'Related files'),
      t('featureFileCabinetNavigatorRelatedFilesCaption', 'Visible related File Cabinet files and media'),
      associations.relatedFiles,
      ownerDocument,
    ),
    renderAssociationTable(
      t('featureFileCabinetNavigatorTreeNavigation', 'Tree navigation'),
      t('featureFileCabinetNavigatorTreeNavigationCaption', 'Visible File Cabinet folder navigation'),
      associations.treeNavigation,
      ownerDocument,
    ),
  );

  const table = ownerDocument.createElement('table');
  table.innerHTML = '<thead><tr><th>Kind</th><th>ID</th><th>Name / path</th><th>Open</th><th>Copy</th></tr></thead>';
  const body = ownerDocument.createElement('tbody');
  for (const link of links) {
    const row = ownerDocument.createElement('tr');
    for (const value of [link.kind, link.id ?? '', link.path]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const linkCell = ownerDocument.createElement('td');
    const anchor = ownerDocument.createElement('a');
    anchor.href = link.url;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer';
    anchor.textContent = 'Open';
    linkCell.append(anchor);
    row.append(linkCell);
    const copyCell = ownerDocument.createElement('td');
    appendCopyButton(copyCell, 'URL', () => buildFileCabinetCopyPayload(link).url);
    appendCopyButton(copyCell, 'Path', () => buildFileCabinetCopyPayload(link).path);
    appendCopyButton(copyCell, 'Markdown', () => buildFileCabinetCopyPayload(link).markdown);
    row.append(copyCell);
    body.append(row);
  }
  table.append(body);
  root.append(table);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'file-cabinet-navigator', context });
  },
  renderPanel(container, context) {
    renderFileCabinetNavigatorPanel(container, context);
  },
};

export default entry;
