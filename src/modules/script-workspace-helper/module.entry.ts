import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { buildScriptWorkspaceContext } from '../../composition/script-workspace-service';
import {
  sanitizeNetSuiteUrl,
  serializeScriptWorkspaceMarkdown,
  type ScriptWorkspaceContext,
} from '../../core/netsuite/script-workspace';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createRedwoodButton } from '../../core/ui-kit/redwood-primitives';
import { t } from '../../ui/i18n';
import {
  buildSdfProjectScaffold,
  createSdfZipArchive,
  downloadBlob,
} from './sdf-scaffold';

function renderMetadata(parent: HTMLElement, context: ScriptWorkspaceContext): void {
  const ownerDocument = parent.ownerDocument;
  const metadata = ownerDocument.createElement('dl');
  metadata.style.display = 'grid';
  metadata.style.gridTemplateColumns = 'max-content 1fr';
  metadata.style.gap = '4px 10px';
  for (const [label, value] of [
    ['Page', context.pageKind],
    ['Script', context.scriptId ?? 'unknown'],
    ['Deployment', context.deployId ?? 'unknown'],
    ['File', context.fileId ?? 'unknown'],
    ['Visible source blocks', String(context.sources.length)],
    ['Visible same-origin links', String(context.visibleLinks.length)],
  ]) {
    const term = ownerDocument.createElement('dt');
    term.textContent = label;
    const definition = ownerDocument.createElement('dd');
    definition.textContent = value;
    metadata.append(term, definition);
  }
  parent.append(metadata);
}

function renderSources(parent: HTMLElement, context: ScriptWorkspaceContext): void {
  const ownerDocument = parent.ownerDocument;
  const section = ownerDocument.createElement('section');
  const heading = ownerDocument.createElement('h3');
  heading.textContent = 'Visible source summaries';
  section.append(heading);

  if (!context.sources.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No visible SuiteScript source block was found. This helper does not fetch hidden files.';
    section.append(empty);
  }

  for (const source of context.sources) {
    const card = ownerDocument.createElement('article');
    card.style.border = '1px solid #d8dee9';
    card.style.borderRadius = '6px';
    card.style.padding = '8px';
    const title = ownerDocument.createElement('strong');
    title.textContent = `${source.label} (${source.size} chars)`;
    const meta = ownerDocument.createElement('p');
    meta.className = 'muted';
    meta.textContent = `${source.modules.length} N/module reference(s), ${source.entryPoints.length} entry point(s), ${source.fieldIds.length} field id(s).`;
    const modules = ownerDocument.createElement('code');
    modules.textContent = source.modules.join(', ') || 'No N/* modules detected';
    card.append(title, meta, modules);
    section.append(card);
  }

  parent.append(section);
}

function renderLinks(parent: HTMLElement, context: ScriptWorkspaceContext): void {
  const ownerDocument = parent.ownerDocument;
  const section = ownerDocument.createElement('section');
  const heading = ownerDocument.createElement('h3');
  heading.textContent = 'Visible links and copy-only hosting URLs';
  const note = ownerDocument.createElement('p');
  note.className = 'muted';
  note.textContent = 'Existing same-origin links are displayed as links. Generated Suitelet/RESTlet candidates are copy-only and are not opened automatically.';
  section.append(heading, note);

  const visibleList = ownerDocument.createElement('ul');
  for (const link of context.visibleLinks.slice(0, 20)) {
    const item = ownerDocument.createElement('li');
    const anchor = ownerDocument.createElement('a');
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer';
    anchor.textContent = link.label;
    item.append(anchor);
    visibleList.append(item);
  }
  section.append(visibleList);

  const generated = context.visibleOrCopyOnlyHostingUrls.filter((candidate) => candidate.source === 'generated');
  if (generated.length) {
    const copyList = ownerDocument.createElement('div');
    copyList.style.display = 'grid';
    copyList.style.gap = '6px';
    for (const candidate of generated) {
      const row = ownerDocument.createElement('div');
      row.style.display = 'flex';
      row.style.flexWrap = 'wrap';
      row.style.gap = '6px';
      const label = ownerDocument.createElement('code');
      label.textContent = `${candidate.label}: ${sanitizeNetSuiteUrl(candidate.url)}`;
      appendCopyButton(row, 'Copy URL', () => sanitizeNetSuiteUrl(candidate.url));
      row.prepend(label);
      copyList.append(row);
    }
    section.append(copyList);
  }

  parent.append(section);
}

function renderSdfScaffoldSection(parent: HTMLElement, context: ScriptWorkspaceContext, isCurrent: () => boolean): void {
  const ownerDocument = parent.ownerDocument;
  const section = ownerDocument.createElement('section');
  section.className = 'nsp-sdf-scaffold-section';
  let scaffold: ReturnType<typeof buildSdfProjectScaffold>;
  try { scaffold = buildSdfProjectScaffold(context); }
  catch {
    section.dataset.sdfState = 'unavailable';
    section.setAttribute('role', 'status'); section.setAttribute('aria-live', 'polite');
    section.textContent = t('sdfScaffoldUnavailable', 'SDF generation is unavailable: verify the script type, IDs, title and JavaScript filename. The visible context remains available.');
    parent.append(section); return;
  }
  section.dataset.sdfState = 'template';
  section.style.cssText = `
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    background: var(--nsp-rds-surface-base, #f8fafc);
    color: var(--nsp-rds-text-primary, #161513);
    border: 1px solid var(--nsp-rds-border-enabled, #e2e8f0);
    border-radius: 6px;
    margin-top: 6px;
  `;

  // Header with vector SVG icon and badge
  const header = ownerDocument.createElement('div');
  header.style.cssText = 'display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;';

  const titleWrap = ownerDocument.createElement('div');
  titleWrap.style.cssText = 'display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; color: inherit;';
  const pkgIcon = createSvgIcon(ownerDocument, 'package', { size: 16 });
  if (pkgIcon) titleWrap.append(pkgIcon);
  titleWrap.append(ownerDocument.createTextNode(t('sdfScaffoldTitle', 'SuiteCloud SDF & Git Project Scaffold')));

  const badge = ownerDocument.createElement('span');
  badge.style.cssText = 'padding: 2px 8px; font-size: 11px; font-weight: 600; color: inherit; border-radius: 4px; border: 1px solid var(--nsp-rds-border-enabled, #bae6fd);';
  badge.textContent = `${scaffold.scriptTypeLabel} (${scaffold.scriptId})`;

  header.append(titleWrap, badge);
  section.append(header);

  const desc = ownerDocument.createElement('p');
  desc.style.cssText = 'font-size: 12px; color: inherit; margin: 0;';
  desc.textContent = t('sdfScaffoldTemplateWarning', 'Generated example code, not the original source. No account validation was performed. Review dependencies and behavior; included deployments are disabled.');
  section.append(desc);
  if (scaffold.warnings.includes('deployment-record-type-required')) {
    const warning = ownerDocument.createElement('p');
    warning.textContent = t('sdfScaffoldRecordTypeWarning', 'Deployment omitted: its target record type is unknown. Add a reviewed deployment before SuiteCloud validation.');
    section.append(warning);
  }
  const status = ownerDocument.createElement('p');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  section.append(status);

  // Actions toolbar
  const actionToolbar = ownerDocument.createElement('div');
  actionToolbar.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px;';
  const copyFile = (label: string, value: string) => appendCopyButton(actionToolbar, label, () => {
    if (!isCurrent() || !section.isConnected) throw new Error('Retired panel.');
    return value;
  }, { allowFallback: false, timeoutMs: 2_000,
    onCopied: () => { if (isCurrent() && section.isConnected) status.textContent = t('sdfScaffoldCopied', 'Copied to clipboard.'); },
    onError: () => { if (isCurrent() && section.isConnected) status.textContent = t('sdfScaffoldCopyFailed', 'Copy failed. Clipboard access is unavailable or unconfirmed.'); },
  });

  // Download ZIP button
  const downloadBtn = createRedwoodButton(ownerDocument, {
    label: t('sdfScaffoldDownload', 'Download SDF Project (.zip)'),
    icon: 'download',
    variant: 'primary',
  });
  downloadBtn.dataset.sdfDownload = '1';
  downloadBtn.addEventListener('click', async () => {
    if (downloadBtn.disabled || !isCurrent() || !section.isConnected) return;
    try {
      downloadBtn.disabled = true;
      section.setAttribute('aria-busy', 'true');
      const blob = await createSdfZipArchive(scaffold);
      if (!isCurrent() || !section.isConnected) return;
      downloadBlob(ownerDocument, blob, `${scaffold.projectName}-sdf.zip`);
      status.textContent = t('sdfScaffoldDownloadDelegated', 'Download requested. File saving and account compatibility are not confirmed.');
    } catch {
      if (isCurrent() && section.isConnected) status.textContent = t('sdfScaffoldDownloadFailed', 'The ZIP could not be prepared or downloaded. Try again from the current panel.');
    } finally {
      if (isCurrent() && section.isConnected) { downloadBtn.disabled = false; section.setAttribute('aria-busy', 'false'); }
    }
  });

  actionToolbar.append(downloadBtn);

  // Copy buttons
  const objectFile = scaffold.files.find((f) => f.path.startsWith('src/Objects/'));
  if (objectFile) {
    copyFile(t('sdfScaffoldCopyObject', 'Copy Object XML'), objectFile.content);
  }

  const manifestFile = scaffold.files.find((f) => f.path === 'src/manifest.xml');
  if (manifestFile) {
    copyFile(t('sdfScaffoldCopyManifest', 'Copy manifest.xml'), manifestFile.content);
  }

  const deployFile = scaffold.files.find((f) => f.path === 'src/deploy.xml');
  if (deployFile) {
    copyFile(t('sdfScaffoldCopyDeploy', 'Copy deploy.xml'), deployFile.content);
  }

  const scriptFile = scaffold.files.find((f) => f.path.startsWith('src/FileCabinet/'));
  if (scriptFile) {
    copyFile(t('sdfScaffoldCopyCode', 'Copy SuiteScript Code'), scriptFile.content);
  }

  section.append(actionToolbar);

  // File Tree Preview
  const treeContainer = ownerDocument.createElement('div');
  treeContainer.style.cssText = 'padding: 8px 10px; background: var(--nsp-rds-surface-base, #ffffff); border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); border-radius: 4px; font-family: monospace; font-size: 11px; color: inherit; overflow-wrap: anywhere;';

  const treeTitle = ownerDocument.createElement('div');
  treeTitle.style.cssText = 'font-weight: 600; margin-bottom: 4px; color: inherit;';
  treeTitle.textContent = `${t('sdfScaffoldTree', 'Project Tree')}: ${scaffold.files.length}`;
  treeContainer.append(treeTitle);

  const fileList = ownerDocument.createElement('ul');
  fileList.style.cssText = 'list-style: none; margin: 0; padding-left: 8px;';
  for (const f of scaffold.files) {
    const li = ownerDocument.createElement('li');
    li.style.cssText = 'padding: 2px 0; display: flex; align-items: center; gap: 6px;';
    const fileIcon = createSvgIcon(ownerDocument, f.path.endsWith('.xml') ? 'file-code' : (f.path.endsWith('.js') ? 'code' : 'file-search'), { size: 12 });
    if (fileIcon) li.append(fileIcon);
    li.append(ownerDocument.createTextNode(f.path));
    fileList.append(li);
  }
  treeContainer.append(fileList);
  section.append(treeContainer);

  parent.append(section);
}

const renderOwners = new WeakMap<HTMLElement, object>();
export async function renderScriptWorkspaceHelperPanel(
  container: HTMLElement,
  featureContext?: FeatureContext,
): Promise<void> {
  const ownerDocument = container.ownerDocument;
  const contentDocument = featureContext?.uiAdapter?.contentDocument ?? ownerDocument;
  const token = {}; renderOwners.set(container, token);
  const documentRoot = contentDocument.documentElement, body = contentDocument.body;
  const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument)
    ?? featureContext?.url
    ?? contentDocument.location?.href
    ?? location.href;
  const capturedUrl = getNetSuiteApplicationDocumentUrl(contentDocument);
  const contentWindow = contentDocument.defaultView;
  let frame: Element | null = null;
  try { frame = contentWindow?.frameElement ?? null; } catch { return; }
  const isCurrent = () => {
    try { return renderOwners.get(container) === token && !featureContext?.scope?.signal.aborted
      && contentDocument.documentElement === documentRoot && contentDocument.body === body
      && getNetSuiteApplicationDocumentUrl(contentDocument) === capturedUrl
      && (!frame || (frame.isConnected && (frame as HTMLIFrameElement).contentDocument === contentDocument));
    } catch { return false; }
  };
  const context = await buildScriptWorkspaceContext(contentDocument, pageUrl);
  if (!isCurrent()) return;
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Reads visible script, deployment, file, and source context only. No File Cabinet crawl, hidden source fetch, upload, save, or script execution is performed.';

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy context JSON', () => JSON.stringify(context, null, 2));
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeScriptWorkspaceMarkdown(context));
  appendCopyButton(toolbar, 'Copy safe URL', () => context.safeCurrentUrl);

  root.append(summary, toolbar);
  renderMetadata(root, context);
  renderSdfScaffoldSection(root, context, isCurrent);
  renderSources(root, context);
  renderLinks(root, context);

  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-workspace-helper', context });
  },
  renderPanel(container, context) {
    return renderScriptWorkspaceHelperPanel(container, context);
  },
};

export default entry;
