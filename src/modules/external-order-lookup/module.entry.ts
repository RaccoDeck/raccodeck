import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { escapeMarkdown } from '../../core/utils/text';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { createRedwoodButton, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { t } from '../../ui/i18n';

export type ExternalPlatform =
  | 'Amazon'
  | 'Celigo / Integrator.io'
  | 'Generic PO'
  | 'Magento'
  | 'Shopify'
  | 'Walmart'
  | 'WooCommerce';

export interface IntegrationSyncInfo {
  errorMessage?: string;
  flowName?: string;
  integratorUrl?: string;
  isError?: boolean;
  jobId?: string;
  status?: string;
}

export interface ExternalOrderReference {
  adminUrl?: string;
  fieldId: string;
  fieldLabel: string;
  orderId: string;
  platform: ExternalPlatform;
}

export interface ExternalOrderReport {
  celigoSync?: IntegrationSyncInfo;
  generatedAt: string;
  primaryReference?: ExternalOrderReference;
  recordId?: string;
  recordType?: string;
  references: ExternalOrderReference[];
  tranId?: string;
  url: string;
  fieldReadState?: string;
}

export interface ExternalOrderSettings {
  autoDetectMarketplaces?: boolean;
  shopifyStoreDomain?: string;
  [key: string]: unknown;
}

const BADGE_ID = 'nsp-external-order-badge';
const MODAL_ID = 'nsp-external-order-modal';
const STYLE_ID = 'nsp-external-order-style';
const activeOverlays = new WeakMap<Document, OverlayLease>();

function escapeExternalOrderHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
}

export function isOrderTransactionPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return (
      path.includes('salesord.nl') ||
      path.includes('cashsale.nl') ||
      path.includes('custinvc.nl') ||
      path.includes('rtnauth.nl') ||
      path.includes('invoice.nl')
    );
  } catch {
    return false;
  }
}

export function inferPlatform(fieldId: string, value: string): ExternalPlatform {
  const f = fieldId.toLowerCase();
  const v = value.toLowerCase();

  if (f.includes('shopify') || v.includes('shopify') || v.startsWith('gid://shopify/')) return 'Shopify';
  if (f.includes('amazon') || /^\d{3}-\d{7}-\d{7}$/.test(value.trim())) return 'Amazon';
  if (f.includes('celigo') || f.includes('integrator') || f.includes('io_') || v.includes('integrator.io')) return 'Celigo / Integrator.io';
  if (f.includes('walmart') || v.includes('walmart')) return 'Walmart';
  if (f.includes('woo') || f.includes('woocommerce')) return 'WooCommerce';
  if (f.includes('magento')) return 'Magento';
  return 'Generic PO';
}

export function buildShopifyAdminUrl(orderId: string, storeDomain?: string): string | undefined {
  if (!storeDomain || !orderId) return undefined;
  const cleanId = /^(?:#|gid:\/\/shopify\/Order\/)?([1-9]\d*)$/.exec(orderId.trim())?.[1];
  try {
    const store = new URL(/^https?:\/\//i.test(storeDomain) ? storeDomain : `https://${storeDomain}`);
    if (!cleanId || store.protocol !== 'https:' || store.username || store.password || store.port
      || store.pathname !== '/' || store.search || store.hash
      || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.myshopify\.com$/i.test(store.hostname)) return undefined;
    return `https://${store.hostname}/admin/orders/${cleanId}`;
  } catch { return undefined; }
}

function safeExternalOrderAdminUrl(href?: string): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href);
    const id = /^\/admin\/orders\/([1-9]\d*)$/.exec(url.pathname)?.[1];
    return id && !url.search && !url.hash ? buildShopifyAdminUrl(id, url.origin) : undefined;
  } catch { return undefined; }
}

function bindExternalOrderCopy(button: HTMLButtonElement, value: string, label: string, isCurrent: () => boolean, signal?: AbortSignal): void {
  const setLabel = (text: string) => {
    if (button.dataset.nspComponent === 'button') setRedwoodButtonLabel(button, text);
    else button.textContent = text;
  };
  button.addEventListener('click', async () => {
    if (button.disabled || !button.isConnected || !isCurrent()) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await copyTextToClipboard(value, button.ownerDocument, { allowFallback: false, signal, timeoutMs: 5000 });
      if (button.isConnected && isCurrent()) setLabel(t('inspectionCopyComplete', 'Copied'));
    } catch {
      if (button.isConnected && isCurrent()) setLabel(t('inspectionCopyFailed', 'Copy failed — retry'));
    } finally {
      if (button.isConnected && isCurrent()) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
  });
  button.title = label;
}

export function detectExternalOrderReferences(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: ExternalOrderSettings = {},
): ExternalOrderReport {
  const collection = resolveNetSuiteUiAdapter(root).collectFieldsResult();
  const fields = collection.items;
  const references: ExternalOrderReference[] = [];
  const seenIds = new Set<string>();

  let tranId: string | undefined;
  let celigoSync: IntegrationSyncInfo | undefined;

  const checkCandidate = (fieldId: string, label: string, val: string) => {
    const fid = fieldId.toLowerCase();
    const cleanVal = val.trim();
    if (!cleanVal) return;

    if (fid === 'tranid' || fid === 'transactionnumber') {
      tranId = tranId || cleanVal;
    }

    // Inspect for Celigo / integrator.io sync fields
    if (
      fid.includes('celigo') ||
      fid.includes('integrator') ||
      fid.includes('custbody_io_') ||
      fid.includes('custentity_io_')
    ) {
      if (!celigoSync) {
        celigoSync = { integratorUrl: 'https://integrator.io' };
      }
      if (fid.includes('status') || fid.includes('state')) {
        celigoSync.status = cleanVal;
        if (/fail|err|reject|unresolved|retry/i.test(cleanVal)) {
          celigoSync.isError = true;
        }
      } else if (fid.includes('error') || fid.includes('err_msg') || fid.includes('errordetail')) {
        celigoSync.errorMessage = cleanVal;
        celigoSync.isError = true;
      } else if (fid.includes('job') || fid.includes('flow') || fid.includes('export_id')) {
        celigoSync.jobId = cleanVal;
        // A local custom field is not evidence of a portal route or a live job.
        celigoSync.integratorUrl = 'https://integrator.io';
      }
    }

    if (seenIds.has(`${fid}:${cleanVal}`)) return;

    const isMatch =
      fid === 'otherrefnum' ||
      fid === 'ponumber' ||
      fid.includes('order_id') ||
      fid.includes('order_number') ||
      fid.includes('shopify') ||
      fid.includes('amazon') ||
      fid.includes('walmart') ||
      fid.includes('celigo') ||
      fid.includes('farapp');

    const isSyncMetadata = /(?:celigo|integrator|custbody_io_|custentity_io_)/i.test(fid)
      && /(?:status|state|error|err_msg|errordetail|job|flow|export_id)/i.test(fid);
    if (isMatch && !isSyncMetadata && (settings.autoDetectMarketplaces !== false || fid === 'otherrefnum' || fid === 'ponumber')) {
      seenIds.add(`${fid}:${cleanVal}`);
      const platform = inferPlatform(fieldId, cleanVal);
      const adminUrl = platform === 'Shopify' ? buildShopifyAdminUrl(cleanVal, settings.shopifyStoreDomain) : undefined;
      references.push({
        adminUrl,
        fieldId,
        fieldLabel: label || fieldId,
        orderId: cleanVal,
        platform,
      });
    }
  };

  for (const field of fields) {
    checkCandidate(field.id, field.label, field.value ?? '');
  }

  const primaryReference = references.find((r) => r.platform === 'Shopify') ?? references[0];

  return {
    celigoSync,
    generatedAt: new Date().toISOString(),
    primaryReference,
    references,
    tranId,
    url: currentUrl,
    fieldReadState: collection.status,
  };
}

export function serializeExternalOrderMarkdown(report: ExternalOrderReport): string {
  const lines = [
    '# External E-Commerce & Marketplace Order Lookup',
    '',
    `- Transaction: ${report.tranId ?? 'Current Record'}`,
    `- Total Detected References: ${report.references.length}`,
  ];

  if (report.celigoSync) {
    lines.push(
      `- Celigo / iPaaS Sync Status: ${escapeMarkdown(report.celigoSync.status ?? 'Unknown (local fields only)')}`,
      report.celigoSync.jobId ? `- Celigo Job ID: ${report.celigoSync.jobId}` : '',
      report.celigoSync.errorMessage ? `- Celigo Sync Error: ${report.celigoSync.errorMessage}` : '',
    );
  }

  lines.push(
    '',
    '| Field ID | Label | Platform | External ID | Admin Link |',
    '| :--- | :--- | :--- | :--- | :--- |',
  );

  for (const ref of report.references) {
    const href = safeExternalOrderAdminUrl(ref.adminUrl);
    const link = href ? `[Open Admin](${href})` : '-';
    lines.push(`| ${escapeMarkdown(ref.fieldId)} | ${escapeMarkdown(ref.fieldLabel)} | ${escapeMarkdown(ref.platform)} | ${escapeMarkdown(ref.orderId)} | ${link} |`);
  }

  return lines.filter(Boolean).join('\n');
}

function ensureExternalOrderLookupStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    #${BADGE_ID} {
      align-items: center;
      background: #f0fdf4;
      border: 1px solid #16a34a;
      border-radius: 999px;
      color: #15803d;
      cursor: pointer;
      display: inline-flex;
      font: 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-weight: 600;
      gap: 5px;
      margin-left: 8px;
      padding: 4px 10px;
      vertical-align: middle;
    }
    #${BADGE_ID}:hover {
      background: #dcfce7;
    }
    #${MODAL_ID} {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
      color: #1e293b;
      display: flex;
      flex-direction: column;
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-height: min(720px, 86vh);
      min-width: min(780px, calc(100vw - 40px));
      padding: 16px;
      position: relative;
    }
    #${MODAL_ID} * { box-sizing: border-box; }
    #${MODAL_ID} .nsp-ecom-header {
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 8px;
    }
    #${MODAL_ID} .nsp-ecom-title { font-size: 16px; font-weight: 700; }
    #${MODAL_ID} .nsp-ecom-cards {
      display: grid;
      gap: 10px;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      margin-bottom: 16px;
    }
    #${MODAL_ID} .nsp-ecom-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 12px;
    }
    #${MODAL_ID} .nsp-ecom-card-title {
      color: #64748b;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    }
    #${MODAL_ID} .nsp-ecom-card-val {
      font-size: 18px;
      font-weight: 700;
      margin-top: 4px;
    }
    #${MODAL_ID} table {
      border-collapse: collapse;
      margin-bottom: 14px;
      width: 100%;
    }
    #${MODAL_ID} th, #${MODAL_ID} td {
      border-bottom: 1px solid #f1f5f9;
      padding: 6px 10px;
      text-align: left;
    }
    #${MODAL_ID} th { background: #f8fafc; font-weight: 600; }
    #${MODAL_ID} .nsp-platform-badge {
      background: #e0f2fe;
      border-radius: 999px;
      color: #0369a1;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 6px;
    }

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.uir-classic #${MODAL_ID} {
      border-color: #cbd5e1;
      font-family: Arial, Helvetica, sans-serif;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.ns-redwood #${MODAL_ID},
    [data-theme="redwood"] #${MODAL_ID} {
      border-radius: 10px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Overrides                              */
    /* ========================================================================== */
    body.ns-next #${MODAL_ID},
    [data-theme="next"] #${MODAL_ID} {
      border-radius: 6px;
    }
  `);
}

export function closeExternalOrderModal(doc: Document = document): void {
  activeOverlays.get(doc)?.release();
  activeOverlays.delete(doc);
  doc.getElementById(MODAL_ID)?.remove();
}

export function renderExternalOrderModal(
  doc: Document = document,
  report: ExternalOrderReport,
  settings: ExternalOrderSettings = {},
): HTMLElement {
  closeExternalOrderModal(doc);
  ensureExternalOrderLookupStyles(doc);

  const overlay = claimOverlay({
    document: doc,
    owner: 'external-order-lookup',
    slot: 'modal',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
  });
  activeOverlays.set(doc, overlay);
  overlay.host.style.inset = '40px auto auto 50%';
  overlay.host.style.transform = 'translateX(-50%)';

  const modal = doc.createElement('section');
  modal.id = MODAL_ID;
  modal.setAttribute('aria-label', 'External Order Lookup Modal');

  const header = doc.createElement('div');
  header.className = 'nsp-ecom-header';
  const title = doc.createElement('div');
  title.className = 'nsp-ecom-title';
  title.textContent = `External Order References (${report.references.length})`;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;padding:4px;border:none;background:transparent;cursor:pointer;border-radius:4px;';
  closeBtn.append(createSvgIcon(doc, 'close', { size: 14 }));
  closeBtn.addEventListener('click', () => closeExternalOrderModal(doc));
  header.append(title, closeBtn);

  const cards = doc.createElement('div');
  cards.className = 'nsp-ecom-cards';
  if (report.primaryReference) {
    cards.innerHTML = `
      <div class="nsp-ecom-card">
        <div class="nsp-ecom-card-title">Primary Order ID</div>
        <div class="nsp-ecom-card-val">${escapeExternalOrderHtml(report.primaryReference.orderId)}</div>
      </div>
      <div class="nsp-ecom-card">
        <div class="nsp-ecom-card-title">Channel / Platform</div>
        <div class="nsp-ecom-card-val">${escapeExternalOrderHtml(report.primaryReference.platform)}</div>
      </div>
    `;
  }

  const table = doc.createElement('table');
  table.innerHTML = `
    <thead>
      <tr>
        <th>Platform</th>
        <th>Field Label</th>
        <th>External ID</th>
        <th>Action</th>
      </tr>
    </thead>
    <tbody>
      ${report.references
        .map(
          (ref) => `
        <tr>
          <td><span class="nsp-platform-badge">${escapeExternalOrderHtml(ref.platform)}</span></td>
          <td>${escapeExternalOrderHtml(ref.fieldLabel)} (<code>${escapeExternalOrderHtml(ref.fieldId)}</code>)</td>
          <td><strong>${escapeExternalOrderHtml(ref.orderId)}</strong></td>
          <td>
            <button type="button" class="nsp-copy-ref-btn" data-val="${escapeExternalOrderHtml(ref.orderId)}">${t('inspectionCopy', 'Copy')}</button>
            ${safeExternalOrderAdminUrl(ref.adminUrl) ? `<a href="${escapeExternalOrderHtml(safeExternalOrderAdminUrl(ref.adminUrl)!)}" target="_blank" rel="noopener noreferrer">${t('externalOrderAdmin', 'Open Admin')}</a>` : ''}
          </td>
        </tr>
      `,
        )
        .join('')}
    </tbody>
  `;

  for (const btn of table.querySelectorAll<HTMLButtonElement>('.nsp-copy-ref-btn')) {
    bindExternalOrderCopy(btn, btn.getAttribute('data-val') ?? '', t('inspectionCopy', 'Copy'), () => modal.isConnected);
  }
  table.querySelectorAll('th').forEach((cell) => cell.scope = 'col');
  table.setAttribute('aria-label', t('externalOrderReferences', 'External order references'));

  modal.append(header, cards, table);
  overlay.host.append(modal);
  return modal;
}

export function mountExternalOrderBadge(root: ParentNode = document, settings: ExternalOrderSettings = {}): void {
  const doc = getDocument(root);
  if (doc.getElementById(BADGE_ID)) return;

  const target = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1');
  if (!target) return;

  const report = detectExternalOrderReferences(doc, location.href, settings);
  if (!report.primaryReference) return;

  ensureExternalOrderLookupStyles(doc);
  const btn = doc.createElement('button');
  btn.id = BADGE_ID;
  btn.type = 'button';
  const icon = createSvgIcon(doc, 'package', { size: 14 });
  icon.style.marginRight = '4px';
  btn.append(icon, doc.createTextNode(`${report.primaryReference.platform}: ${report.primaryReference.orderId}`));
  if (report.celigoSync?.isError) {
    const warn = createSvgIcon(doc, 'warning', { size: 12 });
    warn.style.marginLeft = '4px';
    warn.style.color = '#dc2626';
    btn.append(warn);
  }
  btn.addEventListener('click', () => {
    renderExternalOrderModal(doc, report, settings);
  });

  target.append(btn);
}

export function cleanupExternalOrderLookup(root: ParentNode = document): void {
  const doc = getDocument(root);
  doc.getElementById(BADGE_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
  closeExternalOrderModal(doc);
}

export function renderExternalOrderLookupPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const doc = container.ownerDocument;
  const target = resolveFeatureContentTarget(context, doc, (pathname) => /\/(salesord|cashsale|custinvc|rtnauth|invoice)\.nl$/i.test(pathname));
  const contentDoc = target.contentDocument;
  const pageUrl = target.expectedUrl;

  container.textContent = '';

  if (!isOrderTransactionPage(pageUrl)) {
    helpers?.setStatus?.({ text: 'Not an order transaction page', tone: 'neutral' });
    const empty = doc.createElement('div');
    empty.style.cssText = 'padding:16px;text-align:center;color:#64748b;font-size:12px;border:1px dashed #cbd5e1;border-radius:6px;';
    empty.textContent = 'Open a NetSuite transaction (Sales Order, Invoice, Cash Sale, Return Auth) to inspect external order and Celigo iPaaS sync references.';
    container.append(empty);
    return;
  }

  const report = detectExternalOrderReferences(contentDoc, pageUrl, context.settings as ExternalOrderSettings);
  const hasError = report.celigoSync?.isError;
  helpers?.setStatus?.({
    text: t('externalOrderLocalFieldsOnly', 'Local fields only; external synchronization has not been checked.'),
    tone: hasError ? 'warning' : 'neutral',
  });

  const panelRoot = doc.createElement('div');
  panelRoot.className = 'nsp-rds-scope nsp-inspection-panel';
  panelRoot.style.cssText = 'display:flex;flex-direction:column;gap:12px;font:13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;';
  container.append(panelRoot);
  const session = createInspectionPanelSession(panelRoot, context, 'external-order-lookup', () => {
    panelRoot.querySelectorAll('button').forEach((button) => button.disabled = true);
    helpers?.setStatus({ text: t('inspectionTargetChanged', 'Page changed. Reopen the tool to inspect the current record.'), tone: 'warning' });
  });
  if (report.fieldReadState === 'unknown' || report.fieldReadState === 'unsupported' || report.fieldReadState === 'pending') {
    const notice = doc.createElement('p');
    notice.setAttribute('role', 'status');
    notice.textContent = t('externalOrderUnrecognizedFields', 'The field structure is not recognized. No conclusion can be made about external references.');
    panelRoot.append(notice);
    helpers?.setStatus({ text: notice.textContent, tone: 'warning' });
  }

  // Header Card
  const headerCard = doc.createElement('div');
  headerCard.style.cssText = 'padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;display:flex;align-items:center;gap:10px;';
  const icon = createSvgIcon(doc, 'package', { size: 18 });
  icon.style.color = '#0284c7';
  const textInfo = doc.createElement('div');
  textInfo.innerHTML = `
    <div style="font-weight:600;color:var(--nsp-rds-text-primary);">${t('externalOrderReferences', 'External order references')}</div>
    <div style="font-size:12px;color:var(--nsp-rds-text-secondary);">${t('externalOrderLocalFieldsOnly', 'Local fields only; external synchronization has not been checked.')}</div>
  `;
  headerCard.append(icon, textInfo);
  panelRoot.append(headerCard);

  // Celigo Sync Card (if present)
  if (report.celigoSync) {
    const syncCard = doc.createElement('div');
    syncCard.className = 'nsp-celigo-sync-card';
    syncCard.style.cssText = `padding:10px 12px;border-radius:6px;border:1px solid ${hasError ? '#fca5a5' : '#bbf7d0'};background:${hasError ? '#fef2f2' : '#f0fdf4'};`;
    const syncTitle = doc.createElement('div');
    syncTitle.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:600;';
    syncTitle.innerHTML = `
      <span style="display:inline-flex;align-items:center;gap:6px;color:${hasError ? '#991b1b' : '#166534'};">
        Celigo / Integrator.io Sync Pipeline
      </span>
      <span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:${hasError ? '#fee2e2' : '#dcfce7'};color:${hasError ? '#991b1b' : '#166534'};">
        ${escapeExternalOrderHtml(report.celigoSync.status ?? t('externalOrderStatusUnknown', 'Status unknown'))}
      </span>
    `;
    syncCard.append(syncTitle);

    if (report.celigoSync.jobId) {
      const jobRow = doc.createElement('div');
      jobRow.style.cssText = 'margin-top:4px;font-size:11px;color:#64748b;';
      jobRow.textContent = `${t('externalOrderJobId', 'Job / Flow ID')}: ${report.celigoSync.jobId}`;
      syncCard.append(jobRow);
    }

    if (report.celigoSync.errorMessage) {
      const errBox = doc.createElement('div');
      errBox.className = 'nsp-celigo-err-msg';
      errBox.style.cssText = 'margin-top:6px;padding:8px;background:#fff;border:1px solid #fecaca;border-radius:4px;font-size:12px;color:#991b1b;word-break:break-word;';
      errBox.textContent = report.celigoSync.errorMessage;
      syncCard.append(errBox);
    }

    const syncFooter = doc.createElement('div');
    syncFooter.style.cssText = 'margin-top:8px;display:flex;gap:8px;align-items:center;';
    if (report.celigoSync.integratorUrl) {
      const portalLink = doc.createElement('a');
      portalLink.href = 'https://integrator.io';
      portalLink.target = '_blank';
      portalLink.rel = 'noopener noreferrer';
      portalLink.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:#0284c7;text-decoration:none;';
      portalLink.append(createSvgIcon(doc, 'external-link', { size: 12 }), doc.createTextNode('Open Integrator.io'));
      syncFooter.append(portalLink);
    }
    if (report.celigoSync.errorMessage) {
      const copyErrBtn = createRedwoodButton(doc, { icon: 'copy', label: t('externalOrderCopyError', 'Copy error') });
      copyErrBtn.classList.add('nsp-copy-celigo-err-btn');
      bindExternalOrderCopy(copyErrBtn, report.celigoSync.errorMessage, t('externalOrderCopyError', 'Copy error'), session.isCurrent, session.signal);
      syncFooter.append(copyErrBtn);
    }
    syncCard.append(syncFooter);
    panelRoot.append(syncCard);
  }

  // Summary Metrics
  const metrics = doc.createElement('div');
  metrics.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit, minmax(110px, 1fr));gap:8px;';
  for (const [mLabel, mVal] of [
    ['External References', String(report.references.length)],
    ['Transaction', report.tranId ?? 'Current Record'],
    ['Primary Channel', report.primaryReference?.platform ?? 'None'],
  ]) {
    const card = doc.createElement('div');
    card.style.cssText = 'padding:8px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;';
    const l = doc.createElement('div');
    l.style.cssText = 'font-size:11px;color:#64748b;';
    l.textContent = mLabel;
    const v = doc.createElement('div');
    v.style.cssText = 'font-size:14px;font-weight:700;color:#1e293b;margin-top:2px;';
    v.textContent = mVal;
    card.append(l, v);
    metrics.append(card);
  }
  panelRoot.append(metrics);

  // References List
  if (report.references.length > 0) {
    const refTable = doc.createElement('table');
    refTable.style.cssText = 'width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;';
    refTable.innerHTML = `
      <thead>
        <tr style="background:#f8fafc;text-align:left;border-bottom:1px solid #e2e8f0;">
          <th style="padding:6px 8px;">Platform</th>
          <th style="padding:6px 8px;">Field</th>
          <th style="padding:6px 8px;">External ID</th>
          <th style="padding:6px 8px;text-align:right;">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${report.references.map((ref) => `
          <tr style="border-bottom:1px solid #f1f5f9;">
            <td style="padding:6px 8px;"><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;background:var(--nsp-rds-surface-muted);color:var(--nsp-rds-text-primary);">${escapeExternalOrderHtml(ref.platform)}</span></td>
            <td style="padding:6px 8px;font-family:monospace;font-size:11px;color:#64748b;">${escapeExternalOrderHtml(ref.fieldId)}</td>
            <td style="padding:6px 8px;font-weight:600;color:#1e293b;">${escapeExternalOrderHtml(ref.orderId)}</td>
            <td style="padding:6px 8px;text-align:right;">
              <button type="button" class="nsp-panel-copy-btn" data-val="${escapeExternalOrderHtml(ref.orderId)}" style="padding:2px 6px;font-size:11px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:4px;cursor:pointer;">${t('inspectionCopy', 'Copy')}</button>
              ${safeExternalOrderAdminUrl(ref.adminUrl) ? `<a href="${escapeExternalOrderHtml(safeExternalOrderAdminUrl(ref.adminUrl)!)}" target="_blank" rel="noopener noreferrer" style="margin-left:4px;font-size:11px;color:#0284c7;text-decoration:none;">${t('externalOrderAdmin', 'Open Admin')}</a>` : ''}
            </td>
          </tr>
        `).join('')}
      </tbody>
    `;
    for (const b of refTable.querySelectorAll<HTMLButtonElement>('.nsp-panel-copy-btn')) {
      bindExternalOrderCopy(b, b.getAttribute('data-val') ?? '', t('inspectionCopy', 'Copy'), session.isCurrent, session.signal);
    }
    refTable.querySelectorAll('th').forEach((cell) => cell.scope = 'col');
    refTable.setAttribute('aria-label', t('externalOrderReferences', 'External order references'));
    panelRoot.append(refTable);
  }

  // Toolbar with Copy Markdown
  const toolbar = doc.createElement('div');
  toolbar.style.cssText = 'display:flex;justify-content:flex-end;margin-top:4px;';
  const copyMdBtn = createRedwoodButton(doc, { icon: 'copy', label: t('inspectionCopyMarkdown', 'Copy Markdown summary') });
  copyMdBtn.classList.add('nsp-copy-md-summary-btn');
  bindExternalOrderCopy(copyMdBtn, serializeExternalOrderMarkdown(report), t('inspectionCopyMarkdown', 'Copy Markdown summary'), session.isCurrent, session.signal);
  toolbar.append(copyMdBtn);
  panelRoot.append(toolbar);

  container.append(panelRoot);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'external-order-lookup', context });
  },
  renderPanel(container, context, helpers) {
    return renderExternalOrderLookupPanel(container, context, helpers);
  },
  onDisable(context) {
    cleanupExternalOrderLookup(context.uiAdapter?.contentDocument ?? document);
  },
  onEnable(context) {
    const target = resolveFeatureContentTarget(context, document, (path) => /\/(salesord|cashsale|custinvc|rtnauth|invoice)\.nl$/i.test(path));
    if (isOrderTransactionPage(target.expectedUrl)) {
      mountExternalOrderBadge(target.contentDocument, context.settings as ExternalOrderSettings);
      context.scope?.add(() => cleanupExternalOrderLookup(target.contentDocument));
    }
  },
  onPageLoad(context) {
    const target = resolveFeatureContentTarget(context, document, (path) => /\/(salesord|cashsale|custinvc|rtnauth|invoice)\.nl$/i.test(path));
    cleanupExternalOrderLookup(target.contentDocument);
    if (isOrderTransactionPage(target.expectedUrl)) mountExternalOrderBadge(target.contentDocument, context.settings as ExternalOrderSettings);
    context.scope?.add(() => cleanupExternalOrderLookup(target.contentDocument));
  },
};

export default entry;
