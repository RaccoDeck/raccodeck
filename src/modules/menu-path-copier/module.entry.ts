import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { getFeatureContentDocument as getContentDocument } from '../../core/dom/document';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { IconName } from '../../core/icons/icon-registry';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { t } from '../../ui/i18n';
import { writeClipboardText } from '../../core/clipboard';
import { extractMenuPath, readMenuPathEvidence, type MenuPathSource } from '../../core/netsuite/menu-path';

export { extractMenuPath } from '../../core/netsuite/menu-path';

const BUTTON_CLASS = 'nsp-menu-path-copy-btn';
const COPY_TIMEOUT_MS = 5000;
const inlineSessions = new WeakMap<Document, InspectionPanelSession>();
const sessions = new Set<InspectionPanelSession>();

function sourceCue(source: MenuPathSource): string {
  switch (source) {
    case 'breadcrumb': return t('menuPathSourceBreadcrumb', 'Source: visible breadcrumbs.');
    case 'active-navigation': return t('menuPathSourceActiveNavigation', 'Source: visible active navigation.');
    case 'page-title': return t('menuPathSourcePageTitle', 'Source: page title fallback.');
    case 'document-title': return t('menuPathSourceDocumentTitle', 'Source: document title fallback.');
    case 'fallback': return t('menuPathSourceFallback', 'Source: default label.');
  }
}

function menuPathText(format: 'plain' | 'markdown', doc: Document, url: string): string {
  const path = extractMenuPath(doc, t('menuPathFallbackPage', 'NetSuite page'));
  return format === 'markdown' ? `[${path}](${url})` : path;
}

/** Compatibility helper: returns the payload synchronously, not a copy receipt. */
export function copyMenuPath(
  format: 'plain' | 'markdown' = 'plain',
  doc: Document = document,
  url = doc.location?.href || window.location.href,
): string {
  const result = menuPathText(format, doc, url);
  void writeClipboardText(result, doc).catch(() => undefined);
  return result;
}

function setButtonLabel(button: HTMLButtonElement, icon: IconName, label: string): void {
  const style = button.querySelector('style');
  button.replaceChildren(createSvgIcon(button.ownerDocument, icon), button.ownerDocument.createTextNode(label));
  if (style) button.append(style);
  button.setAttribute('aria-label', label);
}

function createCopyButton(doc: Document, icon: IconName, label: string, testId: string): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'nsp-menu-path-action';
  button.dataset.testid = testId;
  button.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;gap:6px;max-width:100%;white-space:normal;overflow-wrap:anywhere;padding:6px 12px;border:1px solid var(--nsp-rds-border-enabled, #16151380);border-radius:4px;background:var(--nsp-rds-button-secondary-surface, #16151314);color:var(--nsp-rds-text-primary, #161513);font:inherit;cursor:pointer;';
  setButtonLabel(button, icon, label);
  return button;
}

function appendCopyStyles(root: HTMLElement): void {
  root.classList.add('nsp-rds-scope');
  const style = root.ownerDocument.createElement('style');
  style.textContent = redwoodTokenCss + `
    .nsp-menu-path-panel { color: var(--nsp-rds-text-primary); }
    .nsp-menu-path-panel .nsp-menu-path-action,
    .nsp-menu-path-copy-btn { color: var(--nsp-rds-text-primary); background: var(--nsp-rds-button-secondary-surface); border-color: var(--nsp-rds-border-enabled); }
    .nsp-menu-path-panel [data-testid="menu-path-preview"] { background: var(--nsp-rds-surface-subtle); border-color: var(--nsp-rds-border-divider); }
    .nsp-menu-path-panel [data-tone="success"] { color: var(--nsp-rds-text-success); }
    .nsp-menu-path-panel [data-tone="error"] { color: var(--nsp-rds-text-danger); }
    .nsp-menu-path-panel .nsp-menu-path-action:focus-visible,
    .nsp-menu-path-copy-btn:focus-visible { outline: 2px solid var(--nsp-rds-border-focus, currentColor); outline-offset: 2px; }
    .nsp-menu-path-panel .nsp-menu-path-action:disabled,
    .nsp-menu-path-copy-btn:disabled { cursor: default; opacity: .65; }
  `;
  root.append(style);
}

function ownSession(session: InspectionPanelSession): void {
  sessions.add(session);
  session.scope.add(() => { sessions.delete(session); });
}

export function injectMenuPathButton(
  doc: Document = document,
  url = doc.location?.href || window.location.href,
): HTMLButtonElement | null {
  if (doc.querySelector(`.${BUTTON_CLASS}`)) return null;
  const targetHeader = doc.querySelector('.uir-page-title, .title_text, #div__title, .uir-page-title-firstline');
  if (!targetHeader) return null;
  const button = createCopyButton(doc, 'compass', t('menuPathCopyPath', 'Copy path'), 'menu-path-copy-btn');
  button.classList.add(BUTTON_CLASS);
  button.style.marginLeft = '12px';
  button.setAttribute('aria-live', 'polite');
  button.setAttribute('aria-atomic', 'true');
  targetHeader.append(button);
  const session = createInspectionPanelSession(button, { url }, 'menu-path-copier-inline', () => { button.disabled = true; });
  ownSession(session);
  inlineSessions.set(doc, session);
  let busy = false;
  let resetTimer: number | undefined;
  let request = 0;
  session.scope.add(() => {
    request++;
    if (resetTimer !== undefined) doc.defaultView?.clearTimeout(resetTimer);
    if (inlineSessions.get(doc) === session) inlineSessions.delete(doc);
  });
  session.scope.listen(button, 'click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || session.signal.aborted || !session.isCurrent()) return;
    const capturedRequest = ++request;
    const current = () => capturedRequest === request && !session.signal.aborted && session.isCurrent();
    if (resetTimer !== undefined) doc.defaultView?.clearTimeout(resetTimer);
    resetTimer = undefined;
    busy = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    setButtonLabel(button, 'clipboard', t('menuPathCopyPending', 'Copying to the clipboard…'));
    void (async () => {
      try {
        await copyTextToClipboard(menuPathText('plain', doc, url), doc, { signal: session.signal, timeoutMs: COPY_TIMEOUT_MS });
        if (!current()) return;
        setButtonLabel(button, 'check', t('menuPathCopied', 'Copied'));
        resetTimer = doc.defaultView?.setTimeout(() => {
          if (!current()) return;
          setButtonLabel(button, 'compass', t('menuPathCopyPath', 'Copy path'));
          resetTimer = undefined;
        }, 2000);
      } catch {
        if (!current()) return;
        setButtonLabel(button, 'warning', t('menuPathCopyFailed', 'Copy failed or was not confirmed. Try again.'));
      } finally {
        busy = false;
        if (current()) {
          button.disabled = false;
          button.setAttribute('aria-busy', 'false');
        }
      }
    })();
  });
  appendCopyStyles(button);
  return button;
}

export function cleanupMenuPathButton(doc: Document = document): void {
  inlineSessions.get(doc)?.dispose();
  inlineSessions.delete(doc);
  doc.querySelectorAll(`.${BUTTON_CLASS}`).forEach((button) => button.remove());
}

function disableMenuPathCopierRuntime(contextDocument?: Document): void {
  for (const session of sessions) session.dispose();
  sessions.clear();
  if (contextDocument) cleanupMenuPathButton(contextDocument);
}

export const entry: FeatureEntry = {
  onEnable(context) {
    disableMenuPathCopierRuntime(getContentDocument(context));
    // Each mounted session owns its parent scope; an old scope cannot dispose a successor.
  },
  onDisable(context) { disableMenuPathCopierRuntime(getContentDocument(context)); },
  onPageLoad(context) {
    // The persistent inline runtime stays retired; only compatibility helpers remain.
    disableMenuPathCopierRuntime(getContentDocument(context));
  },
  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    const sourceDocument = getContentDocument(context, container.ownerDocument);
    const panelDocument = container.ownerDocument;
    const root = panelDocument.createElement('div');
    root.className = 'nsp-menu-path-panel';
    root.dataset.testid = 'menu-path-copier-panel';
    root.style.cssText = 'display:grid;gap:12px;padding:8px;min-width:0;color:var(--nsp-rds-text-primary, #161513);';
    const title = panelDocument.createElement('h3');
    title.style.cssText = 'margin:0;display:flex;align-items:center;gap:8px;';
    title.append(createSvgIcon(panelDocument, 'compass'), panelDocument.createTextNode(t('menuPathPanelTitle', 'Menu Path Copier')));
    const desc = panelDocument.createElement('p');
    desc.style.cssText = 'margin:0;color:var(--nsp-rds-text-secondary, inherit);';
    desc.textContent = t('menuPathPanelDescription', 'Copy visible breadcrumbs or active navigation, with a page title or default label if the path cannot be identified.');
    const preview = panelDocument.createElement('div');
    preview.dataset.testid = 'menu-path-preview';
    preview.style.cssText = 'padding:10px 14px;min-width:0;overflow-wrap:anywhere;background:var(--nsp-rds-surface-subtle, #f5f4f2);border:1px solid var(--nsp-rds-border-divider, #1615131f);border-radius:4px;font-weight:600;';
    const source = panelDocument.createElement('p');
    source.dataset.testid = 'menu-path-source';
    source.setAttribute('aria-live', 'polite');
    source.setAttribute('aria-atomic', 'true');
    source.style.cssText = 'margin:0;overflow-wrap:anywhere;color:var(--nsp-rds-text-secondary, inherit);';
    const captureEvidence = () => {
      const evidence = readMenuPathEvidence(sourceDocument, t('menuPathFallbackPage', 'NetSuite page'));
      preview.textContent = evidence.text;
      source.textContent = sourceCue(evidence.source);
      source.dataset.source = evidence.source;
      return evidence;
    };
    captureEvidence();
    const row = panelDocument.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;min-width:0;';
    const plain = createCopyButton(panelDocument, 'copy', t('menuPathCopyPlain', 'Copy plain path'), 'copy-plain-path-btn');
    const markdown = createCopyButton(panelDocument, 'link', t('menuPathCopyMarkdown', 'Copy Markdown link'), 'copy-md-path-btn');
    const status = panelDocument.createElement('p');
    status.dataset.testid = 'menu-path-copy-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    status.style.cssText = 'margin:0;overflow-wrap:anywhere;';
    row.append(plain, markdown);
    root.append(title, desc, preview, source, row, status);
    appendCopyStyles(root);
    container.replaceChildren(root);
    let busy = false;
    let request = 0;
    const session = createInspectionPanelSession(root, context, 'menu-path-copier', () => {
      plain.disabled = true;
      markdown.disabled = true;
    });
    ownSession(session);
    session.scope.add(() => { request++; });
    const publish = (tone: 'neutral' | 'success' | 'error' | 'warning', text: string) => {
      status.textContent = text;
      status.dataset.tone = tone;
      status.style.color = `var(--nsp-rds-text-${tone === 'error' ? 'danger' : tone === 'success' ? 'success' : 'secondary'}, inherit)`;
      helpers.setStatus({ tone, text });
    };
    const copy = (format: 'plain' | 'markdown') => {
      if (busy || session.signal.aborted || !session.isCurrent()) return;
      const capturedRequest = ++request;
      const current = () => capturedRequest === request && !session.signal.aborted && session.isCurrent();
      busy = true;
      plain.disabled = true;
      markdown.disabled = true;
      root.setAttribute('aria-busy', 'true');
      publish('neutral', t('menuPathCopyPending', 'Copying to the clipboard…'));
      void (async () => {
        try {
          const evidence = captureEvidence();
          const text = format === 'markdown' ? `[${evidence.text}](${context.url})` : evidence.text;
          await copyTextToClipboard(text, sourceDocument, { signal: session.signal, timeoutMs: COPY_TIMEOUT_MS });
          if (!current()) return;
          publish('success', format === 'plain' ? t('menuPathPlainCopied', 'Path copied to the clipboard.') : t('menuPathMarkdownCopied', 'Markdown link copied to the clipboard.'));
        } catch {
          if (!current()) return;
          publish('error', t('menuPathCopyFailed', 'Copy failed or was not confirmed. Try again.'));
        } finally {
          busy = false;
          if (current()) {
            plain.disabled = false;
            markdown.disabled = false;
            root.setAttribute('aria-busy', 'false');
          }
        }
      })();
    };
    session.scope.listen(plain, 'click', () => copy('plain'));
    session.scope.listen(markdown, 'click', () => copy('markdown'));
    if (!session.signal.aborted && !session.isCurrent()) {
      publish('warning', t('menuPathCopyStale', 'This page changed or is unavailable. Reopen Menu Path Copier.'));
    }
  },
};

export default entry;
