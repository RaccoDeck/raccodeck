import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { fetchIntegrationPayload, normalizeIntegrationPayloadUrl } from '../../core/netsuite/integration-payload';
import { OVERLAY_LANE, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { createRedwoodButton, createRedwoodStatus, redwoodPrimitiveCss, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';

const MODAL_ID = 'nsp-soap-log-modal';
const INLINE_BUTTON_CLASS = 'nsp-soap-xml-btn';
const REQUEST_TIMEOUT_MS = 12_000;
const activeOverlays = new WeakMap<Document, ShadowSurface>();
const activeRequests = new WeakMap<Document, AbortController>();
const modalScopes = new WeakMap<Document, LifecycleScope>();
const inlineLocales = new WeakMap<Document, () => void>();

export function closeSoapXmlModal(doc: Document = document): void {
  activeRequests.get(doc)?.abort();
  activeRequests.delete(doc);
  void modalScopes.get(doc)?.dispose();
  modalScopes.delete(doc);
  activeOverlays.get(doc)?.destroy();
  activeOverlays.delete(doc);
  doc.getElementById(MODAL_ID)?.remove();
}

export function formatXml(xml: string): string {
  let formatted = '';
  let indent = 0;
  const tab = '  ';
  const nodes = xml.replace(/>\s*</g, '><').split(/(?=<)|(?<=>)/);

  for (const node of nodes) {
    if (!node.trim()) continue;
    if (node.startsWith('</')) {
      indent = Math.max(0, indent - 1);
      formatted += `${tab.repeat(indent)}${node}\n`;
    } else if (node.startsWith('<') && !node.endsWith('/>') && !node.startsWith('<?') && !node.startsWith('<!')) {
      formatted += `${tab.repeat(indent)}${node}\n`;
      if (!node.includes('</')) {
        indent += 1;
      }
    } else {
      formatted += `${tab.repeat(indent)}${node}\n`;
    }
  }

  return formatted.trim() || xml;
}

export function isSoapLogPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) return false;
    const path = parsed.pathname.toLowerCase();
    return (
      path.endsWith('/soaplog.nl') ||
      path.endsWith('/wslog.nl') ||
      path.endsWith('/webserviceslog.nl')
    );
  } catch {
    return false;
  }
}

export function normalizeSoapPayloadUrl(
  href: string,
  pageUrl: string,
): string | undefined {
  const normalized = normalizeIntegrationPayloadUrl(href, pageUrl);
  if (!normalized) return undefined;
  try {
    const page = new URL(pageUrl);
    const candidate = new URL(href, page);
    if (
      page.protocol !== 'https:' ||
      candidate.protocol !== 'https:' ||
      !isNetSuiteHostname(page.hostname) ||
      candidate.origin !== page.origin
    ) {
      return undefined;
    }
    if (!isSoapLogPage(page.href)) return undefined;
    const marker = `${candidate.pathname}${candidate.search}`.toLowerCase();
    if (!candidate.pathname.toLowerCase().startsWith('/app/common/integration/')) {
      return undefined;
    }
    if (!/(soaprequest|soapresponse|download=t|xml=t)/.test(marker)) return undefined;
    return normalized;
  } catch {
    return undefined;
  }
}

async function fetchSoapXml(url: string, doc: Document, pageUrl: string): Promise<string> {
  const controller = new AbortController();
  activeRequests.get(doc)?.abort();
  activeRequests.set(doc, controller);
  const timer = doc.defaultView?.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const request = doc.defaultView?.fetch?.bind(doc.defaultView) ?? fetch;
    const xml = await fetchIntegrationPayload(url, request as typeof fetch, controller.signal, pageUrl);
    if (
      /^\s*(?:<!doctype\s+html|<html\b)/i.test(xml) ||
      !/^\s*(?:<\?xml\b|<[A-Za-z_][\w:.-]*(?:\s|>|\/))/i.test(xml)
    ) {
      throw new Error('The response is not XML.');
    }
    return xml;
  } finally {
    if (timer !== undefined) doc.defaultView?.clearTimeout(timer);
    if (activeRequests.get(doc) === controller) activeRequests.delete(doc);
  }
}

export function showSoapXmlModal(title: string, rawXml: string, doc: Document = document): HTMLElement {
  closeSoapXmlModal(doc);

  const scope = new LifecycleScope();
  modalScopes.set(doc, scope);
  const formatted = formatXml(rawXml);
  const requestClose = () => closeSoapXmlModal(doc);
  const overlay = createShadowSurface({
    document: doc,
    owner: 'soap-log-modal-viewer',
    slot: 'payload',
    css: redwoodPrimitiveCss,
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
    onRequestClose: requestClose,
  });
  activeOverlays.set(doc, overlay);

  const modal = doc.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'nsp-rds-scope';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-labelledby', 'nsp-soap-payload-title');
  modal.setAttribute('data-testid', 'soap-xml-modal');
  modal.style.position = 'fixed';
  modal.style.top = '10%';
  modal.style.left = '15%';
  modal.style.width = '70%';
  modal.style.height = '80%';
  modal.style.backgroundColor = 'var(--nsp-rds-surface-base)';
  modal.style.color = 'var(--nsp-rds-text-primary)';
  modal.style.borderRadius = 'var(--nsp-rds-radius-xl)';
  modal.style.boxShadow = 'var(--nsp-rds-shadow-xl)';
  modal.style.display = 'flex';
  modal.style.flexDirection = 'column';
  modal.style.fontFamily = 'monospace';
  modal.style.overflow = 'hidden';

  const header = doc.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.padding = 'var(--nsp-rds-space-md) var(--nsp-rds-space-lg)';
  header.style.backgroundColor = 'var(--nsp-rds-surface-subtle)';
  header.style.borderBottom = '1px solid var(--nsp-rds-border-divider)';

  const titleEl = doc.createElement('span');
  titleEl.id = 'nsp-soap-payload-title';
  titleEl.style.font = 'var(--nsp-rds-type-body-strong)';
  titleEl.style.color = 'var(--nsp-rds-text-primary)';
  titleEl.textContent = `${t('soapLogPayloadTitle', 'SOAP payload')}: ${title}`;

  const actions = doc.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = 'var(--nsp-rds-space-sm)';

  const copyBtn = createRedwoodButton(doc, { label: '', icon: 'copy' });
  copyBtn.setAttribute('data-testid', 'soap-copy-btn');
  const closeBtn = createRedwoodButton(doc, { label: '', icon: 'close', variant: 'ghost' });
  closeBtn.setAttribute('data-testid', 'soap-close-btn');
  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'soap-copy-status';
  let copyState: 'idle' | 'copying' | 'copied' | 'error' = 'idle';
  const localize = () => {
    modal.lang = getLocaleSnapshot().language;
    titleEl.textContent = t('soapLogPayloadTitle', 'SOAP payload') + ': ' + title;
    setRedwoodButtonLabel(copyBtn, t('soapLogCopyXml', 'Copy XML'));
    setRedwoodButtonLabel(closeBtn, t('soapLogClose', 'Close'));
    const message = copyState === 'copying' ? t('soapLogCopying', 'Copying…')
      : copyState === 'copied' ? t('soapLogCopied', 'Copied')
        : copyState === 'error' ? t('soapLogCopyFailed', 'Copy failed. Check clipboard permissions.') : '';
    status.setText(message); status.setBusy(copyState === 'copying');
    status.setTone(copyState === 'error' ? 'warning' : 'neutral');
  };
  scope.listen(copyBtn, 'click', () => void (async () => {
    if (scope.signal.aborted || copyState === 'copying') return;
    copyState = 'copying'; copyBtn.setAttribute('aria-busy', 'true'); localize();
    try {
      await copyTextToClipboard(formatted, doc, { allowFallback: false, signal: scope.signal, timeoutMs: 5000 });
      if (!scope.signal.aborted) copyState = 'copied';
    } catch { if (!scope.signal.aborted) copyState = 'error'; }
    finally { if (!scope.signal.aborted) { copyBtn.setAttribute('aria-busy', 'false'); localize(); } }
  })());
  scope.listen(closeBtn, 'click', requestClose);
  scope.add(subscribeToLocale(localize));
  localize();

  actions.appendChild(copyBtn);
  actions.appendChild(closeBtn);
  header.appendChild(titleEl);
  header.appendChild(actions);

  const pre = doc.createElement('pre');
  pre.setAttribute('data-testid', 'soap-xml-content');
  pre.style.flex = '1';
  pre.style.margin = '0';
  pre.style.padding = 'var(--nsp-rds-space-lg)';
  pre.style.overflow = 'auto';
  pre.style.font = 'var(--nsp-rds-type-caption)';
  // Payload code keeps monospace; interface controls use the shared Redwood typography.
  pre.style.fontFamily = 'monospace';
  pre.style.whiteSpace = 'pre-wrap';
  pre.textContent = formatted;

  modal.appendChild(header);
  modal.appendChild(pre);
  modal.appendChild(status.element);
  overlay.root.appendChild(modal);

  return modal;
}

export function enhanceSoapLogLinks(
  doc: Document = document,
  overlayDocument: Document = doc,
  pageUrl = doc.location?.href || location.href,
): number {
  if (!isSoapLogPage(pageUrl)) return 0;
  let count = 0;
  const links = doc.querySelectorAll<HTMLAnchorElement>('a[href*="soaprequest"], a[href*="soapresponse"], a[href*="download=T"], a[href*="xml=T"]');

  for (const link of links) {
    if (link.parentElement?.querySelector(`.${INLINE_BUTTON_CLASS}`)) continue;
    const payloadUrl = normalizeSoapPayloadUrl(link.href, pageUrl);
    if (!payloadUrl) continue;

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = INLINE_BUTTON_CLASS;
    btn.setAttribute('data-testid', 'soap-inline-view-btn');
    btn.setAttribute('aria-label', t('soapLogViewXmlLabel', 'View SOAP XML payload'));
    btn.style.display = 'inline-flex';
    btn.style.alignItems = 'center';
    btn.style.gap = '4px';
    btn.style.marginLeft = '6px';
    btn.style.padding = '2px 6px';
    btn.style.fontSize = '11px';
    btn.style.backgroundColor = '#0e639c';
    btn.style.color = '#ffffff';
    btn.style.border = 'none';
    btn.style.borderRadius = '3px';
    btn.style.cursor = 'pointer';
    btn.appendChild(createSvgIcon(doc, 'eye', { size: 12 }));
    const btnLabel = doc.createElement('span');
    btnLabel.textContent = t('soapLogViewXml', 'XML');
    btn.appendChild(btnLabel);

    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.disabled = true;
      const loadingLabel = doc.createElement('span');
      loadingLabel.textContent = t('soapLogLoading', 'Loading...');
      btn.replaceChildren(createSvgIcon(doc, 'spinner', { size: 12 }), loadingLabel);
      try {
        const xmlText = await fetchSoapXml(payloadUrl, doc, pageUrl);
        if (!btn.isConnected) return;
        showSoapXmlModal(
          link.textContent?.trim() || t('soapLogDefaultTitle', 'Web Service Log'),
          xmlText,
          overlayDocument,
        );
      } catch (error) {
        if (!btn.isConnected || (error instanceof Error && error.name === 'AbortError')) return;
        showSoapXmlModal(
          t('soapLogLoadErrorTitle', 'Unable to load XML'),
          t('soapLogLoadError', 'The payload could not be loaded safely. Check access, network and response format.'),
          overlayDocument,
        );
      } finally {
        if (btn.isConnected) {
          btn.disabled = false;
          const resetLabel = doc.createElement('span');
          resetLabel.textContent = t('soapLogViewXml', 'XML');
          btn.replaceChildren(createSvgIcon(doc, 'eye', { size: 12 }), resetLabel);
        }
      }
    };

    link.insertAdjacentElement('afterend', btn);
    count += 1;
  }

  if (count && !inlineLocales.has(doc)) {
    inlineLocales.set(doc, subscribeToLocale(() => {
      for (const button of doc.querySelectorAll<HTMLButtonElement>('.' + INLINE_BUTTON_CLASS)) {
        button.setAttribute('aria-label', t('soapLogViewXmlLabel', 'View SOAP XML payload'));
        const label = button.querySelector('span');
        if (label) label.textContent = button.disabled ? t('soapLogLoading', 'Loading...') : t('soapLogViewXml', 'XML');
        button.lang = getLocaleSnapshot().language;
      }
    }));
  }
  return count;
}

export function cleanupSoapLogButtons(doc: Document = document): void {
  inlineLocales.get(doc)?.(); inlineLocales.delete(doc);
  doc.querySelectorAll(`.${INLINE_BUTTON_CLASS}`).forEach((el) => el.remove());
  closeSoapXmlModal(doc);
}

export const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    const contentUrl = contentDocument.location?.href;
    const pageUrl = contentUrl && isSoapLogPage(contentUrl) ? contentUrl : context.url;
    if (isSoapLogPage(pageUrl)) {
      enhanceSoapLogLinks(contentDocument, hostDocument, pageUrl);
      context.scope?.add(() => {
        cleanupSoapLogButtons(contentDocument);
        if (hostDocument !== contentDocument) closeSoapXmlModal(hostDocument);
      });
    }
  },
  onDisable(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    cleanupSoapLogButtons(contentDocument);
    if (hostDocument !== contentDocument) closeSoapXmlModal(hostDocument);
  },
  onPageLoad(context: FeatureContext) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    const contentUrl = contentDocument.location?.href;
    const pageUrl = contentUrl && isSoapLogPage(contentUrl) ? contentUrl : context.url;
    if (isSoapLogPage(pageUrl)) {
      enhanceSoapLogLinks(contentDocument, hostDocument, pageUrl);
      context.scope?.add(() => {
        cleanupSoapLogButtons(contentDocument);
        if (hostDocument !== contentDocument) closeSoapXmlModal(hostDocument);
      });
    }
  },
};

export default entry;
