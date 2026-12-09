import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { normalizeTextLimited } from '../../core/utils/text';
import { getRecordIdFromUrl } from '../../core/netsuite/record-context';
import {
  resolveNetSuiteUiAdapter,
  type NetSuiteUiAdapter,
} from '../../core/netsuite/ui-adapter';

export type SmartLinkFormat = 'markdown' | 'jira' | 'html' | 'text' | 'slack';

export interface SmartLinkData {
  documentNumber?: string;
  entityName?: string;
  internalId?: string;
  pageTitle: string;
  recordName?: string;
  recordType?: string;
  status?: string;
  totalAmount?: string;
  url: string;
}

export interface CopySmartLinkSettings {
  defaultFormat?: SmartLinkFormat;
  includeAmount?: boolean;
  includeEntity?: boolean;
  includeRecordType?: boolean;
  [key: string]: unknown;
}

const cleanText = (value: string | null | undefined): string => normalizeTextLimited(value, 2_000);

// Ownership, not visibility or duration syntax, distinguishes injected text.
// Theme/StockLens producers put nsp-* classes on existing native nodes. Only
// created-surface markers and the actual generated performance badge ID prove
// ownership here; neither generic classes nor arbitrary data-nsp-* do.
const SMART_LINK_OWNED_UI = '#nsp-perf-analyser-badge, [data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-overlay-owner], [data-nsp-field-id-badge="1"]';

function isOwnedUi(element: Element): boolean {
  return Boolean(element.closest(SMART_LINK_OWNED_UI));
}

function queryNativeElement<T extends Element = HTMLElement>(root: ParentNode, selectors: string): T | null {
  return Array.from(root.querySelectorAll<T>(selectors)).find((element) => !isOwnedUi(element)) ?? null;
}

function readText(element: Element | null | undefined): string {
  if (!element || isOwnedUi(element)) return '';
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll(`${SMART_LINK_OWNED_UI}, script, style, noscript`).forEach((node) => node.remove());
  return cleanText(clone.textContent);
}

function readTextOrValue(element: HTMLElement | null): string {
  if (!element || isOwnedUi(element)) return '';
  return readText(element) || cleanText((element as HTMLInputElement).value);
}

function readSavedSearchName(doc: Document, pageUrl: string): string | undefined {
  try {
    if (new URL(pageUrl, doc.location?.href).pathname !== '/app/common/search/search.nl') return undefined;
  } catch {
    return undefined;
  }
  // searchtitle is evidenced on the Classic saved-search editor. Duplicate or
  // non-native sources remain unknown; no transaction-number/type inference.
  const candidates = doc.querySelectorAll<HTMLElement>('[id="searchtitle"]');
  if (candidates.length !== 1) return undefined;
  const input = candidates[0];
  if (input.tagName !== 'INPUT' || (input as HTMLInputElement).type !== 'text' || isOwnedUi(input)
    || input.closest('[hidden], [aria-hidden="true"]')) return undefined;
  return cleanText((input as HTMLInputElement).value) || undefined;
}

function collectFieldValues(uiAdapter: Pick<NetSuiteUiAdapter, 'collectFields'>): Map<string, string> {
  return new Map(
    uiAdapter.collectFields(500)
      .filter((field) => field.value && !isOwnedUi(field.labelElement) && (!field.valueElement || !isOwnedUi(field.valueElement)))
      .map((field) => [field.id.toLowerCase(), field.valueElement && (field.fieldKind === 'text' || field.fieldKind === 'link')
        ? readText(field.valueElement) : cleanText(field.value)]),
  );
}

function readNextContextualValue(hostDocument: Document, labels: readonly string[]): string | undefined {
  const expectedLabels = new Set(labels.map((label) => label.toLowerCase()));
  const contexts = hostDocument.querySelectorAll<HTMLElement>(
    '[data-automation-id="contextual-info-with-label"]',
  );
  for (let index = 0; index < Math.min(contexts.length, 40); index += 1) {
    const context = contexts[index];
    if (isOwnedUi(context)) continue;
    const label = readText(queryNativeElement(context, 'label')).toLowerCase();
    if (!expectedLabels.has(label)) continue;
    const valueElement = queryNativeElement(context,
      'a, [data-automation-id$="-value"], .ns-ui-toolkit-link, .ns-ui-toolkit-text:not(label .ns-ui-toolkit-text)',
    );
    const value = readText(valueElement);
    if (value && value.toLowerCase() !== label) return value;
  }
  return undefined;
}

export function extractPageMetadata(
  doc: Document = document,
  pageUrl: string = location.href,
  hostDocument: Document = doc,
  uiAdapter: NetSuiteUiAdapter = resolveNetSuiteUiAdapter(doc),
): SmartLinkData {
  const baseUrl = doc.location?.href ?? location.href;
  const fieldValues = collectFieldValues(uiAdapter);
  let url = pageUrl;
  try {
    const parsed = new URL(pageUrl, baseUrl);
    // Remove transient query parameters like 'whence' or 'e=T' if desired, but keep id and record type
    url = parsed.toString();
  } catch {
    // fallback
  }

  // 1. Internal ID extraction
  let internalId = getRecordIdFromUrl(pageUrl);
  if (!internalId) {
    const idInput = queryNativeElement<HTMLInputElement>(doc, 'input[name="id"], input#id');
    if (idInput?.value && /^\d+$/.test(idInput.value)) {
      internalId = idInput.value;
    }
  }

  // 2. Page title extraction
  const nextRecordType = readText(queryNativeElement(hostDocument,
    '[data-automation-id="header-title-wrapper"] .ns-ui-toolkit-header__description > .ns-ui-toolkit-text:not([data-automation-id])',
  ));
  const titleElem =
    queryNativeElement(doc, '.uir-page-title .title, .uir-page-title, .title_records, h1.uir-record-type, h1.title') ??
    queryNativeElement(doc, 'h1, h2');
  const pageTitle = readText(titleElem) || nextRecordType || cleanText(doc.title) || 'NetSuite Page';

  // 3. Record Type extraction
  let recordType: string | undefined;
  const recordTypeElem = queryNativeElement(doc, '.uir-record-type, .uir-page-title .record-type, span.title_records');
  if (recordTypeElem) {
    recordType = readText(recordTypeElem);
  }
  recordType ||= nextRecordType || undefined;
  if (!recordType) {
    const match = pageTitle.match(/^(Sales Order|Invoice|Purchase Order|Estimate|Opportunity|Customer|Vendor|Item|Saved Search|Custom Record)\b/i);
    if (match) {
      recordType = match[1];
    }
  }

  // 4. Document Number / Transaction ID
  let documentNumber = fieldValues.get('tranid') ||
    readText(queryNativeElement(doc, '#tranid_val, .uir-record-id, .uir-page-title .name')) ||
    readText(queryNativeElement(hostDocument, '[data-automation-id="ns-ui-header-title-text"]')) ||
    undefined;
  if (!documentNumber) {
    const tranMatch = pageTitle.match(/#?([A-Z]{1,4}[0-9]{3,12})/);
    if (tranMatch) {
      documentNumber = tranMatch[1];
    }
  }

  // 5. Entity / Customer / Vendor name
  let entityName = fieldValues.get('entity');
  const entityElem = queryNativeElement(doc, '#entity_display, .uir-entity-name, #entity_val, [data-field-name="entity"]');
  if (!entityName && entityElem) {
    entityName = readTextOrValue(entityElem);
  }
  entityName ||= readNextContextualValue(hostDocument, ['Customer', 'Vendor', 'Entity']);

  // 6. Total Amount
  let totalAmount = fieldValues.get('total') || fieldValues.get('amount');
  const totalElem = queryNativeElement(doc, '#total_val, #amount_val, .uir-total-amount, [data-field-name="total"]');
  if (!totalAmount && totalElem) {
    totalAmount = readTextOrValue(totalElem);
  }

  // 7. Status
  let status = fieldValues.get('status');
  const statusElem = queryNativeElement(doc, '#status_val, .uir-status-val, .uir-record-status');
  if (!status && statusElem) {
    status = readText(statusElem);
  }
  status ||= readText(queryNativeElement(hostDocument,
    '[data-automation-id="header-title-wrapper"] .ns-ui-toolkit-header__status .ns-ui-toolkit-badge__text',
  )) || undefined;

  const recordName = readSavedSearchName(doc, pageUrl);
  return {
    ...(recordName ? { recordName } : {}),
    documentNumber,
    entityName,
    internalId,
    pageTitle,
    recordType,
    status,
    totalAmount,
    url,
  };
}

export function formatSmartLink(
  data: SmartLinkData,
  format: SmartLinkFormat = 'markdown',
  settings: CopySmartLinkSettings = {},
): string {
  const parts: string[] = [];

  // Compose display label
  if (data.recordType && settings.includeRecordType !== false) {
    parts.push(data.recordType);
  }
  if (data.recordName) {
    parts.push(data.recordName);
  }
  if (data.documentNumber) {
    parts.push(`#${data.documentNumber.replace(/^#/, '')}`);
  } else if (data.internalId && !data.recordType) {
    parts.push(`(ID: ${data.internalId})`);
  }

  if (data.entityName && settings.includeEntity !== false) {
    parts.push(`- ${data.entityName}`);
  }

  if (data.totalAmount && settings.includeAmount !== false) {
    parts.push(`(${data.totalAmount})`);
  }

  if (data.status) {
    parts.push(`[${data.status}]`);
  }

  let label = parts.join(' ').trim();
  if (!label) {
    label = data.pageTitle || data.url;
  }

  switch (format) {
    case 'markdown':
      return `[${label}](${data.url})`;
    case 'jira':
      return `[${label}|${data.url}]`;
    case 'html':
      return `<a href="${data.url}">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a>`;
    case 'slack':
      return `<${data.url}|${label}>`;
    case 'text':
    default:
      return `${label}: ${data.url}`;
  }
}

export async function copyToClipboard(text: string, root: Document = document): Promise<boolean> {
  try {
    const clipboard = root.defaultView?.navigator.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }

  try {
    const textarea = root.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    root.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const success = root.execCommand('copy');
    textarea.remove();
    return success;
  } catch {
    return false;
  }
}

export const entry: FeatureEntry = {
  renderPanel(container: HTMLElement, context: FeatureContext) {
    const ownerDocument = container.ownerDocument;
    const hostDocument = context.uiAdapter?.hostDocument ?? ownerDocument;
    const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
    const data = extractPageMetadata(
      contentDocument,
      context.url,
      hostDocument,
      context.uiAdapter ?? resolveNetSuiteUiAdapter(contentDocument),
    );
    const settings = (context.settings ?? {}) as CopySmartLinkSettings;

    container.innerHTML = '';
    const wrapper = ownerDocument.createElement('div');
    wrapper.className = 'nsp-smart-link-panel';
    wrapper.setAttribute('data-testid', 'copy-smart-link-panel');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b;';

    const header = ownerDocument.createElement('div');
    header.style.cssText = 'font-weight: 600; font-size: 14px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;';
    header.textContent = 'Copy Smart Link';
    wrapper.appendChild(header);

    // Preview details
    const details = ownerDocument.createElement('div');
    details.style.cssText = 'background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; font-size: 12px;';
    const appendDetail = (label: string, value: string, className?: string) => {
      const line = ownerDocument.createElement('div');
      if (className) line.className = className;
      const strong = ownerDocument.createElement('strong');
      strong.textContent = `${label}: `;
      line.append(strong, ownerDocument.createTextNode(value));
      details.append(line);
    };
    appendDetail('Record', `${data.recordType || 'Page'}${data.recordName ? ` ${data.recordName}` : ''}${data.documentNumber ? ` #${data.documentNumber.replace(/^#/, '')}` : ''}`);
    if (data.entityName) appendDetail('Entity', data.entityName);
    if (data.totalAmount) appendDetail('Amount', data.totalAmount);
    if (data.status) appendDetail('Status', data.status);
    appendDetail('URL', data.url, 'nsp-smart-link-url');
    const urlLine = details.lastElementChild as HTMLElement | null;
    if (urlLine) urlLine.style.cssText = 'word-break: break-all; color: #64748b; margin-top: 4px;';
    wrapper.appendChild(details);

    // Format buttons
    const formats: Array<{ id: SmartLinkFormat; label: string; preview: string }> = [
      { id: 'markdown', label: 'Markdown (Slack, GitHub, Notion)', preview: formatSmartLink(data, 'markdown', settings) },
      { id: 'jira', label: 'Jira Markup', preview: formatSmartLink(data, 'jira', settings) },
      { id: 'slack', label: 'Slack Link Format', preview: formatSmartLink(data, 'slack', settings) },
      { id: 'html', label: 'HTML Anchor', preview: formatSmartLink(data, 'html', settings) },
      { id: 'text', label: 'Plain Text', preview: formatSmartLink(data, 'text', settings) },
    ];

    const formatList = ownerDocument.createElement('div');
    formatList.style.cssText = 'display: flex; flex-direction: column; gap: 8px;';

    const statusMsg = ownerDocument.createElement('div');
    statusMsg.style.cssText = 'font-size: 12px; color: #16a34a; font-weight: 600; min-height: 18px;';

    formats.forEach((fmt) => {
      const row = ownerDocument.createElement('div');
      row.style.cssText = 'display: flex; flex-direction: column; gap: 4px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px;';

      const rowTop = ownerDocument.createElement('div');
      rowTop.style.cssText = 'display: flex; justify-content: space-between; align-items: center;';

      const label = ownerDocument.createElement('span');
      label.style.fontWeight = '500';
      label.textContent = fmt.label;
      rowTop.appendChild(label);

      const copyBtn = ownerDocument.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'nsp-smart-link-btn is-primary';
      copyBtn.setAttribute('data-testid', `copy-smart-link-${fmt.id}`);
      copyBtn.style.cssText = 'padding: 3px 8px; font-size: 11px; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white;';
      copyBtn.textContent = 'Copy';
      copyBtn.onclick = async () => {
        const ok = await copyToClipboard(fmt.preview, ownerDocument);
        if (ok) {
          statusMsg.textContent = `✓ Copied ${fmt.label} to clipboard!`;
          ownerDocument.defaultView?.setTimeout(() => {
            statusMsg.textContent = '';
          }, 3000);
        }
      };
      rowTop.appendChild(copyBtn);
      row.appendChild(rowTop);

      const code = ownerDocument.createElement('code');
      code.style.cssText = 'font-size: 11px; color: #475569; background: #f1f5f9; padding: 3px 6px; border-radius: 4px; word-break: break-all;';
      code.textContent = fmt.preview;
      row.appendChild(code);

      formatList.appendChild(row);
    });

    wrapper.appendChild(formatList);
    wrapper.appendChild(statusMsg);
    container.appendChild(wrapper);
  },
};

export default entry;
