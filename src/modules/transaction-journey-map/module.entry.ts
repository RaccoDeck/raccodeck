import {
  claimOverlay,
  type OverlayLease,
  OVERLAY_LANE,
  OVERLAY_LAYER,
} from '../../core/ui-kit/overlay-layer-manager';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import type {
  BridgeResult,
  CurrentRecordSnapshot,
  TransactionJourneySearchRecord,
  TransactionJourneySearchResult,
} from '../../core/page-bridge/page-bridge';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../../core/netsuite/ui-support';
import { captureReadableJourneyTransaction, getJourneyStandardViewUrl, listenForJourneyOpen, matchesReadableJourneyHost, observeJourneyChild,
  openJourneyFromShell, watchReadableJourneyHost, type JourneyChildLease } from './next-frame-channel';
import { disposeJourneyRail, mountJourneyRail, setJourneyRailExpanded, takeJourneyRailFocus } from './invoice-rail';
import { getJourneyNextTarget, isJourneyNextRecordType, normalizeTransactionRecordType } from './record-type';
export { normalizeTransactionRecordType } from './record-type';
import { journeyNextSlugs } from '../../core/netsuite/journey-next-routes';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { runRecordWriteOperation } from '../../core/page-bridge/page-write-runner';
import { t } from '../../ui/i18n';
import { createSvgIcon } from '../../core/icons/svg-icon';

export type TransactionFlowType = 'order-to-cash' | 'procure-to-pay';

export type TransactionJourneyStageStatus =
  | 'current'
  | 'expected-missing'
  | 'not-applicable'
  | 'observed'
  | 'unknown';
export type TransactionJourneyEvidenceSource =
  | 'currentRecord'
  | 'dom-field'
  | 'read-query'
  | 'read-search'
  | 'url'
  | 'visible-link';
export type TransactionJourneyConfidence = 'high' | 'low' | 'medium';

export interface TransactionJourneySettings {
  allowTreeDeletion?: boolean;
  defaultCollapsed?: boolean;
  enableOrderToCash?: boolean;
  enableProcureToPay?: boolean;
  o2cIncludeCreditsReturns?: boolean;
  o2cIncludeEstimates?: boolean;
  o2cIncludeFulfillments?: boolean;
  o2cIncludeInvoices?: boolean;
  o2cIncludeOpportunities?: boolean;
  o2cIncludePayments?: boolean;
  o2cIncludeSalesOrders?: boolean;
  p2pIncludePurchaseOrders?: boolean;
  p2pIncludeReceipts?: boolean;
  p2pIncludeRequisitions?: boolean;
  p2pIncludeVendorBills?: boolean;
  p2pIncludeVendorCredits?: boolean;
  p2pIncludeVendorPayments?: boolean;
  [key: string]: unknown;
}

export interface TransactionJourneyEvidence {
  confidence: TransactionJourneyConfidence;
  parentSalesOrderId?: string;
  relationship?: TransactionJourneySearchRecord['relationship'];
  viaRecordType?: string;
  viaRecordId?: string;
  rawId?: string;
  rawLabel?: string;
  rawUrl?: string;
  recordId?: string;
  recordType?: string;
  source: TransactionJourneyEvidenceSource;
  stageId?: string;
}

export interface TransactionJourneyLink {
  evidenceSource: TransactionJourneyEvidenceSource;
  /** An order-level or sibling relationship is for navigation only. */
  navigationOnly?: boolean;
  detail?: string;
  journeySources?: Array<{ recordType: string; recordId: string; text: string; url: string }>;
  paymentApplied?: boolean;
  paymentSources?: Array<{ recordType: string; recordId: string; text: string; url: string }>;
  parentSalesOrders?: Array<{ recordId: string; text: string; url: string }>;
  recordId?: string;
  recordType: string;
  stageId: string;
  text: string;
  url: string;
}

export interface TransactionJourneyStage {
  count: number;
  evidence: TransactionJourneyEvidence[];
  expectedRecordTypes: string[];
  id: string;
  label: string;
  links: TransactionJourneyLink[];
  primaryLink?: TransactionJourneyLink;
  status: TransactionJourneyStageStatus;
}

export interface TransactionJourneyReport {
  capture: {
    evidenceCaptured: number;
    evidenceLimit: number;
    linkCandidatesCaptured: number;
    linkCandidatesTotal: number;
    linkLimit: number;
    linksCaptured: number;
    truncated: boolean;
  };
  current: {
    entity?: string;
    recordId?: string;
    recordType?: string;
    statusText?: string;
    tranId?: string;
    detail?: string;
    url: string;
  };
  enrichment: {
    note: string;
    status: 'not-run' | 'search-failed' | 'search-ok' | 'search-partial';
  };
  evidence: TransactionJourneyEvidence[];
  flowDisabled?: boolean;
  flowType: TransactionFlowType;
  generatedAt: string;
  links: TransactionJourneyLink[];
  settings?: TransactionJourneySettings;
  stages: TransactionJourneyStage[];
  warnings: string[];
}

export interface JourneyStageDefinition {
  expectedRecordTypes: string[];
  id: string;
  label: string;
}

export interface BuildJourneyOptions {
  currentRecord?: BridgeResult<CurrentRecordSnapshot> | CurrentRecordSnapshot;
  now?: Date | string;
  settings?: TransactionJourneySettings;
}

type JourneyReportLoader = (isCurrent: () => boolean, signal: AbortSignal) => Promise<TransactionJourneyReport>;

export interface RenderTransactionJourneyOptions {
  currentUrl?: string;
  defaultCollapsed?: boolean;
  isCollapsed?: boolean;
  isSurfaceCurrent?: () => boolean;
  confirmSurface?: () => Promise<boolean>;
  sourceDocument?: Document;
  loadRelationships?: JourneyReportLoader;
  standardViewUrl?: () => string | undefined;
  shellNavigationUrl?: (link: Pick<TransactionJourneyLink, 'recordType' | 'recordId' | 'url'>) => string;
  loadReport?: () => Promise<TransactionJourneyReport>;
  loadOnOpen?: JourneyReportLoader;
  onToggleCollapse?: (collapsed: boolean) => void;
  takeReturnFocus?: () => HTMLElement | undefined;
  settings?: TransactionJourneySettings;
}

interface StageDisplayState {
  label: string;
  relativeClass: 'future' | 'past' | 'present';
  statusLabel: string;
  toneClass: string;
}

const HOST_ID = 'nsp-transaction-journey-map';
const STYLE_ID = 'nsp-transaction-journey-map-style';
const DETAILS_ID = 'nsp-transaction-journey-map-details';
const drawerDisposers = new WeakMap<Document, () => void>();
const detailsSessions = new WeakMap<Document, { close: (restoreFocus?: boolean) => void }>();

export const TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT = 2_000;
export const TRANSACTION_JOURNEY_LINK_LIMIT = 200;
export const TRANSACTION_JOURNEY_EVIDENCE_LIMIT = 500;
export const TRANSACTION_JOURNEY_FIELD_CANDIDATE_LIMIT = 500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');

export const ORDER_TO_CASH_STAGES: JourneyStageDefinition[] = [
  { id: 'opportunity', label: 'Opportunity', expectedRecordTypes: ['opportunity'] },
  { id: 'estimate', label: 'Quote / Estimate', expectedRecordTypes: ['estimate'] },
  { id: 'salesorder', label: 'Sales Order / Cash Sale', expectedRecordTypes: ['salesorder', 'cashsale'] },
  { id: 'fulfillment', label: 'Fulfillment', expectedRecordTypes: ['itemfulfillment'] },
  { id: 'invoice', label: 'Invoice', expectedRecordTypes: ['invoice'] },
  { id: 'payment', label: 'Payment', expectedRecordTypes: ['customerpayment'] },
  {
    id: 'application',
    label: 'Application / Credit / Return',
    expectedRecordTypes: [
      'creditmemo',
      'itemreceipt',
      'customercredit',
      'returnauthorization',
      'customerrefund',
      'cashrefund',
    ],
  },
];

export const PROCURE_TO_PAY_STAGES: JourneyStageDefinition[] = [
  { id: 'requisition', label: 'Requisition', expectedRecordTypes: ['purchaserequisition'] },
  { id: 'purchaseorder', label: 'Purchase Order', expectedRecordTypes: ['purchaseorder'] },
  { id: 'itemreceipt', label: 'Item Receipt', expectedRecordTypes: ['itemreceipt'] },
  { id: 'vendorbill', label: 'Vendor Bill', expectedRecordTypes: ['vendorbill'] },
  { id: 'vendorpayment', label: 'Bill Payment', expectedRecordTypes: ['vendorpayment'] },
  {
    id: 'vendorcredit',
    label: 'Bill Credit / Return',
    expectedRecordTypes: ['vendorcredit', 'vendorreturnauthorization'],
  },
];

const ORDER_TO_CASH_STAGE_ORDER = new Map(ORDER_TO_CASH_STAGES.map((stage, index) => [stage.id, index]));
const PROCURE_TO_PAY_STAGE_ORDER = new Map(PROCURE_TO_PAY_STAGES.map((stage, index) => [stage.id, index]));

function normalizeWhitespace(value: string | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').slice(0, 2_000);
}

export function detectTransactionFlowType(recordType?: string): TransactionFlowType {
  const normalized = normalizeTransactionRecordType(recordType);
  if (!normalized) return 'order-to-cash';
  const isP2P = PROCURE_TO_PAY_STAGES.some((stage) => stage.expectedRecordTypes.includes(normalized));
  return isP2P ? 'procure-to-pay' : 'order-to-cash';
}

export function isFlowEnabled(
  flowType: TransactionFlowType,
  settings: TransactionJourneySettings = {},
): boolean {
  if (flowType === 'order-to-cash') return settings.enableOrderToCash !== false;
  if (flowType === 'procure-to-pay') return settings.enableProcureToPay !== false;
  return true;
}

export function getStagesForFlow(flowType: TransactionFlowType): JourneyStageDefinition[] {
  return flowType === 'procure-to-pay' ? PROCURE_TO_PAY_STAGES : ORDER_TO_CASH_STAGES;
}

export function getFilteredStagesForFlow(
  flowType: TransactionFlowType,
  settings: TransactionJourneySettings = {},
): JourneyStageDefinition[] {
  const baseStages = getStagesForFlow(flowType);
  if (flowType === 'order-to-cash') {
    return baseStages.filter((stage) => {
      if (stage.id === 'opportunity' && settings.o2cIncludeOpportunities === false) return false;
      if (stage.id === 'estimate' && settings.o2cIncludeEstimates === false) return false;
      if (stage.id === 'salesorder' && settings.o2cIncludeSalesOrders === false) return false;
      if (stage.id === 'fulfillment' && settings.o2cIncludeFulfillments === false) return false;
      if (stage.id === 'invoice' && settings.o2cIncludeInvoices === false) return false;
      if (stage.id === 'payment' && settings.o2cIncludePayments === false) return false;
      if (stage.id === 'application' && settings.o2cIncludeCreditsReturns === false) return false;
      return true;
    });
  }

  return baseStages.filter((stage) => {
    if (stage.id === 'requisition' && settings.p2pIncludeRequisitions === false) return false;
    if (stage.id === 'purchaseorder' && settings.p2pIncludePurchaseOrders === false) return false;
    if (stage.id === 'itemreceipt' && settings.p2pIncludeReceipts === false) return false;
    if (stage.id === 'vendorbill' && settings.p2pIncludeVendorBills === false) return false;
    if (stage.id === 'vendorpayment' && settings.p2pIncludeVendorPayments === false) return false;
    if (stage.id === 'vendorcredit' && settings.p2pIncludeVendorCredits === false) return false;
    return true;
  });
}

function isPositiveInternalId(value: string | null | undefined): value is string {
  return Boolean(value && /^[1-9]\d{0,19}$/.test(value));
}

function isEditMode(url: URL): boolean {
  return /^(?:t|true|1)$/i.test(url.searchParams.get('e') ?? '');
}

function isVisibleElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.matches(OWNED_SELECTOR)) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function buildSafeTransactionUrl(url: URL, recordType?: string, recordId?: string): string {
  const normalizedType = normalizeTransactionRecordType(recordType ?? url.pathname.split('/').pop());
  const safeId = recordId ?? url.searchParams.get('id') ?? undefined;
  const safe = new URL(`${url.origin}${url.pathname}`);
  if (normalizedType && isPositiveInternalId(safeId)) safe.searchParams.set('id', safeId);
  return safe.toString();
}

function parseTransactionTarget(urlLike: string): { recordId: string; recordType: string; url: URL } | undefined {
  try {
    const url = new URL(urlLike);
    const file = url.pathname.split('/').pop() ?? '';
    const recordType = normalizeTransactionRecordType(file);
    const recordId = url.searchParams.get('id');
    if (
      url.protocol !== 'https:' ||
      !isNetSuiteHostname(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      !/^\/app\/accounting\/transactions\/[a-z0-9_-]+\.nl$/i.test(url.pathname) ||
      !recordType ||
      !stageIdForRecordType(recordType) ||
      !isPositiveInternalId(recordId) ||
      isEditMode(url)
    ) return undefined;
    return { recordId, recordType, url };
  } catch {
    return undefined;
  }
}

function transactionTargetsMatch(expectedUrl: string, actualUrl: string): boolean {
  const expected = parseTransactionTarget(expectedUrl);
  const actual = parseTransactionTarget(actualUrl);
  return Boolean(
    expected &&
    actual &&
    expected.url.origin === actual.url.origin &&
    expected.url.pathname === actual.url.pathname &&
    expected.recordId === actual.recordId &&
    expected.recordType === actual.recordType,
  );
}

function currentDocumentTargetMatches(root: ParentNode, expectedUrl: string): boolean {
  const actualUrl = getDocument(root).location?.href;
  if (!actualUrl) return true;
  try {
    const actual = new URL(actualUrl);
    if (!isNetSuiteHostname(actual.hostname)) return true;
  } catch {
    return true;
  }
  return transactionTargetsMatch(expectedUrl, actualUrl);
}

export function stageIdForRecordType(
  recordType: string | undefined,
  flowType?: TransactionFlowType,
  settings: TransactionJourneySettings = {},
): string | undefined {
  if (!recordType) return undefined;
  const targetFlow = flowType ?? detectTransactionFlowType(recordType);
  const stages = getFilteredStagesForFlow(targetFlow, settings);
  const matched = stages.find((stage) => stage.expectedRecordTypes.includes(recordType));
  if (matched) return matched.id;
  return [...ORDER_TO_CASH_STAGES, ...PROCURE_TO_PAY_STAGES].find((stage) =>
    stage.expectedRecordTypes.includes(recordType),
  )?.id;
}

export function inferTransactionRecordFromUrl(currentUrl: string): { recordId?: string; recordType?: string; url: string } {
  const target = parseTransactionTarget(currentUrl);
  if (!target) {
    try {
      const parsed = new URL(currentUrl);
      return { url: buildSafeTransactionUrl(parsed) };
    } catch {
      return { url: '' };
    }
  }
  return {
    recordId: target.recordId,
    recordType: target.recordType,
    url: buildSafeTransactionUrl(target.url, target.recordType, target.recordId),
  };
}

function transactionIdentityKey(recordType: string | undefined, recordId: string | undefined): string | undefined {
  const normalizedType = normalizeTransactionRecordType(recordType);
  const normalizedId = normalizeWhitespace(recordId);
  if (!normalizedType || !normalizedId) return undefined;
  return `${normalizedType}:${normalizedId}`;
}

function transactionLinkIdentityKey(link: TransactionJourneyLink): string {
  return transactionIdentityKey(link.recordType, link.recordId) ?? link.url.split('#')[0];
}

export function isTransactionJourneyPage(currentUrl: string): boolean {
  return Boolean(parseTransactionTarget(currentUrl));
}

export function isTransactionJourneyUnavailableNotice(root: ParentNode = document): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim()) || doc.querySelector('input[type="password"]')) return true;
  if (!doc.body) return false;
  const limit = 40_000;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      const element = node as Element;
      return element.matches(OWNED_SELECTOR) || element.matches('script, style, template, [hidden]')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  const parts: string[] = [];
  let length = 0;
  for (let node = walker.nextNode(); node && length < limit; node = walker.nextNode()) {
    const part = (node.textContent ?? '').slice(0, limit - length);
    parts.push(part);
    length += part.length + 1;
  }
  return /record does not exist|permission violation|you do not have permission|unexpected error|your session has timed out/i.test(
    normalizeWhitespace(parts.join(' ')),
  );
}

function currentRecordFromOption(
  currentRecord: BuildJourneyOptions['currentRecord'],
): { snapshot?: CurrentRecordSnapshot; warning?: string } {
  if (!currentRecord) return {};
  if ('ok' in currentRecord) {
    if (currentRecord.ok) return { snapshot: currentRecord.data };
    return { warning: `N/currentRecord unavailable: ${currentRecord.error}` };
  }
  return { snapshot: currentRecord };
}

function findCurrentRecordField(snapshot: CurrentRecordSnapshot | undefined, fieldId: string): string | undefined {
  const field = snapshot?.fields.find((candidate) => candidate.id.toLowerCase() === fieldId.toLowerCase());
  return normalizeWhitespace(field?.text || field?.value) || undefined;
}

export function inferRecordTypeFromText(text: string): string | undefined {
  const normalized = text.toLowerCase();

  // Specific multi-word phrases first
  if (normalized.includes('item receipt') || normalized.includes('itemrcpt')) return 'itemreceipt';
  if (normalized.includes('purchase requisition') || normalized.includes('purchreq') || normalized.includes('purchase request')) return 'purchaserequisition';
  if (normalized.includes('purchase order') || normalized.includes('purchord')) return 'purchaseorder';
  if (normalized.includes('vendor return') || normalized.includes('vendauth')) return 'vendorreturnauthorization';
  if (normalized.includes('vendor credit') || normalized.includes('bill credit') || normalized.includes('vendcred')) return 'vendorcredit';
  if (normalized.includes('bill payment') || normalized.includes('vendor payment') || normalized.includes('vendpymt')) return 'vendorpayment';
  if (normalized.includes('vendor bill') || normalized.includes('vendbill')) return 'vendorbill';

  if (normalized.includes('return authorization') || normalized.includes('return auth') || normalized.includes('rtnauth')) return 'returnauthorization';
  if (normalized.includes('customer refund') || normalized.includes('custrfnd')) return 'customerrefund';
  if (normalized.includes('cash refund') || normalized.includes('cashrfnd')) return 'cashrefund';
  if (normalized.includes('credit memo') || normalized.includes('customer credit') || normalized.includes('custcred')) return 'creditmemo';
  if (normalized.includes('sales order') || normalized.includes('salesorder')) return 'salesorder';
  if (normalized.includes('cash sale') || normalized.includes('cashsale')) return 'cashsale';
  if (normalized.includes('item fulfillment') || normalized.includes('fulfillment') || normalized.includes('itemship')) return 'itemfulfillment';
  if (normalized.includes('customer payment') || normalized.includes('custpymt')) return 'customerpayment';
  if (normalized.includes('estimate') || normalized.includes('quote')) return 'estimate';
  if (normalized.includes('opportunity') || normalized.includes('opprtnty')) return 'opportunity';
  if (normalized.includes('invoice') || normalized.includes('custinvc')) return 'invoice';

  // Single word / acronym fallbacks
  if (/\bpo\b|\bpo#|purchasereq/i.test(normalized)) return 'purchaseorder';
  if (/\bso\b|\bso#/i.test(normalized)) return 'salesorder';
  if (normalized.includes('requisition')) return 'purchaserequisition';
  if (normalized.includes('receipt')) return 'itemreceipt';
  if (normalized.includes('bill')) return 'vendorbill';
  if (normalized.includes('payment')) return 'customerpayment';
  if (normalized.includes('credit')) return 'creditmemo';

  return undefined;
}

function classifyTransactionLink(
  anchor: HTMLAnchorElement,
  currentPage: URL,
  currentUrl: string,
  evidenceSource: TransactionJourneyEvidenceSource,
  flowType: TransactionFlowType = 'order-to-cash',
  settings: TransactionJourneySettings = {},
): TransactionJourneyLink | undefined {
  if (!isVisibleElement(anchor)) return undefined;
  let url: URL;
  try {
    url = new URL(anchor.getAttribute('href') ?? '', currentUrl);
  } catch {
    return undefined;
  }

  const target = parseTransactionTarget(url.toString());
  if (!target || target.url.origin !== currentPage.origin) return undefined;
  const stageId = stageIdForRecordType(target.recordType, flowType, settings);
  if (!stageId) return undefined;

  const text = normalizeWhitespace(
    anchor.textContent || anchor.getAttribute('aria-label') || anchor.getAttribute('title') || '',
  ).slice(0, 160);
  if (!text) return undefined;

  const presentation = visibleJourneyPresentation(target.recordType, text, target.recordId);
  return {
    evidenceSource,
    recordId: target.recordId,
    recordType: target.recordType,
    stageId,
    ...presentation,
    url: buildSafeTransactionUrl(target.url, target.recordType, target.recordId),
  };
}

// Only recognize a bare DOM code when its prefix identifies this transaction type.
const visibleNumberPrefixes: Record<string, RegExp> = {
  opportunity: /^OPP-?\d+$/i, estimate: /^(?:EST|QT)-?\d+$/i, salesorder: /^SO-?\d+$/i,
  itemfulfillment: /^IF-?\d+$/i, invoice: /^INV-?\d+$/i, customerpayment: /^PAY-?\d+$/i,
  returnauthorization: /^(?:RA|RMA)-?\d+$/i, itemreceipt: /^IR-?\d+$/i, creditmemo: /^CM-?\d+$/i,
  cashsale: /^CS-?\d+$/i, purchaseorder: /^PO-?\d+$/i, purchaserequisition: /^(?:PR|REQ)-?\d+$/i,
  vendorbill: /^VB-?\d+$/i, vendorpayment: /^BP-?\d+$/i, vendorcredit: /^VC-?\d+$/i,
};

function journeyLabel(type: string, number?: string, visible?: string): string {
  const label = recordDisplayType(type);
  let value = normalizeWhitespace(number || visible).slice(0, 160);
  const aliases = [label, type, ...(type === 'estimate' ? ['Quote / Estimate', 'Quote'] : [])];
  let explicitType = false;
  for (const prefix of aliases.sort((a, b) => b.length - a.length)) {
    if (value.toLowerCase() === prefix.toLowerCase()) return label;
    if (value.toLowerCase().startsWith(prefix.toLowerCase()) && /^[\s#:]/.test(value.slice(prefix.length))) {
      explicitType = true;
      value = value.slice(prefix.length).trim();
      break;
    }
  }
  value = value.replace(/^[#:]+\s*/, '');
  if (!value || /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:\s|$)/.test(value)) return label;
  if (!number && !/^\d+$/.test(value) && !visibleNumberPrefixes[type]?.test(value)) {
    if (!explicitType || !/^[A-Z0-9][A-Z0-9._/-]*\d[A-Z0-9._/-]*$/i.test(value)) return label;
  }
  return label + ' ' + value;
}

function visibleJourneyPresentation(type: string, value: string, internalId: string): { text: string; detail?: string } {
  const match = /^(.+?)\s+[-–—]\s+(.+)$/.exec(value);
  if ((match?.[1] ?? value).replace(/^#\s*/, '') === internalId) return { text: recordDisplayType(type) };
  if (match) {
    const text = journeyLabel(type, undefined, match[1]);
    if (text !== recordDisplayType(type)) return { text, detail: match[2].trim().slice(0, 160) };
  }
  return { text: journeyLabel(type, undefined, value) };
}

function searchRecordLabel(record: TransactionJourneySearchRecord): string {
  const label = normalizeWhitespace(record.text) || normalizeWhitespace(record.tranId);
  if (label) return label;
  if (record.recordType && record.recordId) return `${record.recordType} #${record.recordId}`;
  return record.recordType ?? 'Related transaction';
}

function journeyDetail(record: TransactionJourneySearchRecord): string | undefined {
  const title = normalizeWhitespace(record.title);
  const status = normalizeWhitespace(record.statusText);
  const detail = title || (status.length > 1 && /[a-z]/i.test(status) && !/[:_]/.test(status) ? status : '');
  return detail && detail !== record.tranId ? detail.slice(0, 160) : undefined;
}

function transactionLinkFromSearchRecord(
  record: TransactionJourneySearchRecord,
  currentPage: URL,
  flowType: TransactionFlowType = 'order-to-cash',
  settings: TransactionJourneySettings = {},
): TransactionJourneyLink | undefined {
  const recordType = normalizeTransactionRecordType(record.recordType);
  const stageId = stageIdForRecordType(recordType, flowType, settings);
  if (!recordType || !stageId || !record.url || !isPositiveInternalId(record.recordId)) return undefined;

  let url: URL;
  try {
    url = new URL(record.url, currentPage.href);
  } catch {
    return undefined;
  }
  const target = parseTransactionTarget(url.toString());
  if (!target || target.url.origin !== currentPage.origin || target.recordId !== record.recordId || target.recordType !== recordType) return undefined;

  return {
    evidenceSource: record.source === 'N/query' ? 'read-query' : 'read-search',
    recordId: record.recordId ?? url.searchParams.get('id') ?? undefined,
    recordType,
    stageId,
    text: journeyLabel(recordType, record.tranId),
    detail: journeyDetail(record),
    url: buildSafeTransactionUrl(target.url, target.recordType, target.recordId),
  };
}

function pushUniqueLink(links: TransactionJourneyLink[], link: TransactionJourneyLink | undefined): boolean {
  if (!link || links.length >= TRANSACTION_JOURNEY_LINK_LIMIT) return false;
  const key = transactionLinkIdentityKey(link);
  if (links.some((existing) => transactionLinkIdentityKey(existing) === key)) return false;
  links.push(link);
  return true;
}

function isCreatedFromInferenceWarning(warning: string): boolean {
  return warning.toLowerCase().includes('created from was visible') && warning.toLowerCase().includes('could not be inferred');
}

export function collectTransactionJourneyLinks(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: TransactionJourneySettings = {},
): TransactionJourneyLink[] {
  return readTransactionJourneyLinks(root, currentUrl, settings).links;
}

function readTransactionJourneyLinks(
  root: ParentNode,
  currentUrl: string,
  settings: TransactionJourneySettings,
): { links: TransactionJourneyLink[]; totalCandidates: number } {
  const source = parseTransactionTarget(currentUrl);
  if (!source) return { links: [], totalCandidates: 0 };
  const currentPage = source.url;
  const flowType = detectTransactionFlowType(source.recordType);

  const links: TransactionJourneyLink[] = [];
  const seen = new Set<string>();
  const current = inferTransactionRecordFromUrl(currentPage.toString());
  const currentKey = transactionIdentityKey(current.recordType, current.recordId);
  let totalCandidates = 0;
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (anchor.closest(OWNED_SELECTOR)) continue;
    totalCandidates += 1;
    if (totalCandidates > TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT || links.length >= TRANSACTION_JOURNEY_LINK_LIMIT) continue;
    const link = classifyTransactionLink(anchor, currentPage, currentUrl, 'visible-link', flowType, settings);
    if (!link) continue;
    const key = transactionLinkIdentityKey(link);
    if ((currentKey && key === currentKey) || seen.has(key)) continue;
    seen.add(key);
    links.push(link);
  }

  const stageOrderMap = flowType === 'procure-to-pay' ? PROCURE_TO_PAY_STAGE_ORDER : ORDER_TO_CASH_STAGE_ORDER;

  links.sort((a, b) => {
    const stageDelta = (stageOrderMap.get(a.stageId) ?? 999) - (stageOrderMap.get(b.stageId) ?? 999);
    if (stageDelta) return stageDelta;
    return `${a.recordType}:${a.text}`.localeCompare(`${b.recordType}:${b.text}`);
  });
  return { links, totalCandidates };
}

function addDomFieldEvidence(
  root: ParentNode,
  currentUrl: string,
  evidence: TransactionJourneyEvidence[],
  links: TransactionJourneyLink[],
  warnings: string[],
  flowType: TransactionFlowType = 'order-to-cash',
  settings: TransactionJourneySettings = {},
): Partial<TransactionJourneyReport['current']> {
  const current: Partial<TransactionJourneyReport['current']> = {};
  const fields = resolveNetSuiteUiAdapter(root).collectFields(TRANSACTION_JOURNEY_FIELD_CANDIDATE_LIMIT);

  for (const field of fields) {
    const value = normalizeWhitespace(field.value);
    if (!value) continue;
    const id = field.id.toLowerCase();
    if (id === 'tranid' || id === 'transactionnumber' || id === 'documentnumber') {
      current.tranId = current.tranId || value;
    }
    if (id === 'status' || id === 'orderstatus' || id === 'shipstatus') {
      current.statusText = current.statusText || value;
    }
    if (id === 'title') current.detail = value.slice(0, 160);
    if (id === 'entity' || id === 'customer' || id === 'vendor') {
      current.entity = current.entity || value;
    }

    if (id === 'createdfrom') {
      const inferredType = inferRecordTypeFromText(`${field.label} ${value}`);
      const linkElement = field.valueElement?.querySelector('a') || (field.labelElement?.parentElement?.querySelector('a') ?? undefined);
      const linkHref = linkElement?.getAttribute('href') ?? undefined;
      const targetFromHref = linkHref ? parseTransactionTarget(new URL(linkHref, currentUrl).toString()) : undefined;
      const targetRecordType = targetFromHref?.recordType ?? inferredType;
      const stageId = stageIdForRecordType(targetRecordType, flowType, settings);

      if (stageId) {
        evidence.push({
          confidence: targetFromHref ? 'high' : 'medium',
          rawId: targetFromHref?.recordId,
          rawLabel: value,
          rawUrl: linkHref ? new URL(linkHref, currentUrl).toString() : undefined,
          recordId: targetFromHref?.recordId,
          recordType: targetRecordType,
          source: 'dom-field',
          stageId,
        });

        if (targetFromHref) {
          pushUniqueLink(links, {
            evidenceSource: 'dom-field',
            recordId: targetFromHref.recordId,
            recordType: targetFromHref.recordType,
            stageId,
            ...visibleJourneyPresentation(targetFromHref.recordType, value, targetFromHref.recordId),
            url: buildSafeTransactionUrl(targetFromHref.url, targetFromHref.recordType, targetFromHref.recordId),
          });
        }
      } else {
        warnings.push('Created From was visible but its transaction type could not be inferred.');
      }
    }
  }

  return current;
}

function currentSelfLink(current: TransactionJourneyReport['current'], stageId: string): TransactionJourneyLink {
  return {
    evidenceSource: 'url',
    recordId: current.recordId,
    recordType: current.recordType ?? 'transaction',
    stageId,
    text: journeyLabel(current.recordType ?? 'transaction', current.tranId),
    detail: current.detail,
    url: current.url,
  };
}

function buildStages(
  current: TransactionJourneyReport['current'],
  links: TransactionJourneyLink[],
  evidence: TransactionJourneyEvidence[],
  flowType: TransactionFlowType = 'order-to-cash',
  settings: TransactionJourneySettings = {},
): TransactionJourneyStage[] {
  const stageDefs = getFilteredStagesForFlow(flowType, settings);
  const currentStageId = stageIdForRecordType(current.recordType, flowType, settings);

  return stageDefs.map<TransactionJourneyStage>((definition) => {
    const stageLinks = links.filter((link) => link.stageId === definition.id);
    const stageEvidence = evidence.filter((item) => item.stageId === definition.id);
    const isCurrent = currentStageId === definition.id;
    const cashSaleCompressed =
      flowType === 'order-to-cash' &&
      current.recordType === 'cashsale' &&
      ['fulfillment', 'invoice', 'payment'].includes(definition.id);

    const status: TransactionJourneyStageStatus = isCurrent
      ? 'current'
      : stageLinks.length || stageEvidence.length
        ? 'observed'
        : cashSaleCompressed
          ? 'not-applicable'
          : 'expected-missing';
    const selfLink = isCurrent ? currentSelfLink(current, definition.id) : undefined;

    return {
      count: isCurrent ? 1 : stageLinks.length || stageEvidence.length,
      evidence: stageEvidence,
      expectedRecordTypes: definition.expectedRecordTypes,
      id: definition.id,
      label: definition.label,
      links: stageLinks,
      primaryLink: selfLink ?? stageLinks[0],
      status,
    };
  });
}

export function sortTransactionsForDeletion(
  links: TransactionJourneyLink[],
  flowType: TransactionFlowType = 'order-to-cash',
): TransactionJourneyLink[] {
  const stageOrder = flowType === 'procure-to-pay' ? PROCURE_TO_PAY_STAGE_ORDER : ORDER_TO_CASH_STAGE_ORDER;
  // Sort descending by stage order (deepest downstream children first before parent transactions)
  return [...links].sort((a, b) => {
    const orderA = stageOrder.get(a.stageId) ?? -1;
    const orderB = stageOrder.get(b.stageId) ?? -1;
    return orderB - orderA;
  });
}

export function buildLightweightTransactionJourneyReport(
  root: ParentNode = document,
  currentUrl = location.href,
  options: BuildJourneyOptions = {},
): TransactionJourneyReport {
  const currentFromUrl = inferTransactionRecordFromUrl(currentUrl);
  const settings = options.settings ?? {};
  const flowType = detectTransactionFlowType(currentFromUrl.recordType);
  const flowDisabled = !isFlowEnabled(flowType, settings);

  const doc = getDocument(root);
  const tranField = doc.querySelector<HTMLInputElement>('#tranid');
  const tranId = normalizeWhitespace(tranField?.value || tranField?.textContent || '');

  const current: TransactionJourneyReport['current'] = {
    recordId: currentFromUrl.recordId,
    recordType: currentFromUrl.recordType,
    tranId: tranId || undefined,
    url: currentFromUrl.url,
  };

  return {
    capture: {
      evidenceCaptured: 0,
      evidenceLimit: TRANSACTION_JOURNEY_EVIDENCE_LIMIT,
      linkCandidatesCaptured: 0,
      linkCandidatesTotal: 0,
      linkLimit: TRANSACTION_JOURNEY_LINK_LIMIT,
      linksCaptured: 0,
      truncated: false,
    },
    current,
    enrichment: {
      note: 'Lazy loading mode active: journey stages will be loaded on demand upon expanding.',
      status: 'not-run',
    },
    evidence: [],
    flowDisabled,
    flowType,
    generatedAt: typeof options.now === 'string' ? options.now : (options.now ?? new Date()).toISOString(),
    links: [],
    settings,
    stages: [],
    warnings: [],
  };
}

export function buildTransactionJourneyReport(
  root: ParentNode = document,
  currentUrl = location.href,
  options: BuildJourneyOptions = {},
): TransactionJourneyReport {
  const currentFromUrl = inferTransactionRecordFromUrl(currentUrl);
  const suppliedCurrentRecord = currentRecordFromOption(options.currentRecord);
  const settings = options.settings ?? {};
  const warnings: string[] = [];
  if (suppliedCurrentRecord.warning) warnings.push(suppliedCurrentRecord.warning);

  const snapshotType = normalizeTransactionRecordType(suppliedCurrentRecord.snapshot?.type);
  const snapshotId = suppliedCurrentRecord.snapshot?.id;
  const snapshotMatches = Boolean(
    suppliedCurrentRecord.snapshot &&
    snapshotType === currentFromUrl.recordType &&
    snapshotId === currentFromUrl.recordId,
  );
  const currentRecord = snapshotMatches ? suppliedCurrentRecord : {};
  if (suppliedCurrentRecord.snapshot && !snapshotMatches) {
    warnings.push('N/currentRecord returned a different transaction identity; its evidence was ignored.');
  }

  const acceptedSnapshotType = normalizeTransactionRecordType(currentRecord.snapshot?.type);
  const effectiveRecordType = acceptedSnapshotType ?? currentFromUrl.recordType;
  const flowType = detectTransactionFlowType(effectiveRecordType);
  const flowDisabled = !isFlowEnabled(flowType, settings);

  const current: TransactionJourneyReport['current'] = {
    recordId: currentRecord.snapshot?.id ?? currentFromUrl.recordId,
    recordType: effectiveRecordType,
    statusText: findCurrentRecordField(currentRecord.snapshot, 'status'),
    detail: findCurrentRecordField(currentRecord.snapshot, 'title'),
    tranId: findCurrentRecordField(currentRecord.snapshot, 'tranid'),
    url: currentFromUrl.url,
  };

  const { links, totalCandidates: linkCandidatesTotal } = readTransactionJourneyLinks(root, currentUrl, settings);
  const evidence: TransactionJourneyEvidence[] = [];

  if (current.recordType) {
    evidence.push({
      confidence: 'high',
      rawId: current.recordId,
      rawLabel: current.recordType,
      rawUrl: current.url,
      recordId: current.recordId,
      recordType: current.recordType,
      source: 'url',
      stageId: stageIdForRecordType(current.recordType, flowType, settings),
    });
  }

  if (currentRecord.snapshot) {
    evidence.push({
      confidence: currentRecord.snapshot.type ? 'high' : 'medium',
      rawId: currentRecord.snapshot.id,
      rawLabel: currentRecord.snapshot.type,
      recordId: currentRecord.snapshot.id,
      recordType: acceptedSnapshotType,
      source: 'currentRecord',
      stageId: stageIdForRecordType(acceptedSnapshotType, flowType, settings),
    });
  }

  Object.assign(current, addDomFieldEvidence(root, currentUrl, evidence, links, warnings, flowType, settings));

  for (const link of links) {
    evidence.push({
      confidence: link.evidenceSource === 'visible-link' ? 'high' : 'medium',
      rawId: link.recordId,
      rawLabel: link.text,
      rawUrl: link.url,
      recordId: link.recordId,
      recordType: link.recordType,
      source: link.evidenceSource,
      stageId: link.stageId,
    });
  }

  if (current.recordType === 'cashsale') {
    warnings.push('Cash Sale is treated as a compressed Order-to-Cash stage for V1; downstream invoice/payment stages may be not applicable unless visible links prove otherwise.');
  }

  const boundedEvidence = evidence.slice(0, TRANSACTION_JOURNEY_EVIDENCE_LIMIT);
  const linkCandidatesCaptured = Math.min(linkCandidatesTotal, TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT);
  const truncated = linkCandidatesTotal > TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT ||
    links.length >= TRANSACTION_JOURNEY_LINK_LIMIT ||
    evidence.length > boundedEvidence.length;
  const stages = buildStages(current, links, boundedEvidence, flowType, settings);

  return {
    capture: {
      evidenceCaptured: boundedEvidence.length,
      evidenceLimit: TRANSACTION_JOURNEY_EVIDENCE_LIMIT,
      linkCandidatesCaptured,
      linkCandidatesTotal,
      linkLimit: TRANSACTION_JOURNEY_LINK_LIMIT,
      linksCaptured: links.length,
      truncated,
    },
    current,
    enrichment: {
      note: 'V1 uses only URL, DOM-visible links/fields, and optional N/currentRecord evidence. It does not run SuiteQL or NetSuite searches automatically.',
      status: 'not-run',
    },
    evidence: boundedEvidence,
    flowDisabled,
    flowType,
    generatedAt: typeof options.now === 'string' ? options.now : (options.now ?? new Date()).toISOString(),
    links,
    settings,
    stages,
    warnings: [...new Set(warnings)],
  };
}

export function mergeTransactionJourneySearchResult(
  report: TransactionJourneyReport,
  searchResult: TransactionJourneySearchResult,
): TransactionJourneyReport {
  let currentPage: URL;
  try {
    currentPage = new URL(report.current.url, location.href);
  } catch {
    currentPage = new URL(location.href);
  }

  const current: TransactionJourneyReport['current'] = {
    ...report.current,
    statusText: report.current.statusText || searchResult.current?.statusText,
    tranId: searchResult.current?.tranId || report.current.tranId,
    detail: (searchResult.current && journeyDetail(searchResult.current)) || report.current.detail,
  };

  const sourceOrders = new Map<string, { recordId: string; text: string; url: string }>();
  const records = searchResult.relatedTransactions.slice(0, TRANSACTION_JOURNEY_LINK_LIMIT);
  const returnReceipt = current.recordType === 'itemreceipt' && records.some(row =>
    row.relationship === 'journey-edge' && row.source === 'N/query' && row.recordType === 'returnauthorization' &&
    row.viaRecordType === 'itemreceipt' && row.viaRecordId === current.recordId &&
    transactionLinkFromSearchRecord(row, currentPage, 'order-to-cash'));
  const flowType = returnReceipt ? 'order-to-cash' : report.flowType;
  const links = report.links.map(link => returnReceipt ? { ...link, stageId: stageIdForRecordType(link.recordType, flowType) ?? link.stageId } : link);
  const paymentParents = new Map<string, NonNullable<TransactionJourneyLink['paymentSources']>[number]>();
  const paymentRows = new Set<TransactionJourneySearchRecord>();
  if (current.recordType === 'customerpayment') {
    // Process each level after its possible parents, independent of the reader's row order.
    for (const type of ['invoice', 'salesorder', 'estimate', 'opportunity']) {
      for (const row of records) {
        if (row.recordType !== type) continue;
        if (row.relationship === 'payment-chain-source' && row.viaRecordType && row.viaRecordId) {
          const from = row.viaRecordType;
          if (!(type === 'salesorder' && from === 'invoice' || type === 'estimate' && from === 'salesorder' ||
            type === 'opportunity' && (from === 'salesorder' || from === 'estimate'))) continue;
          if (!paymentParents.has(from + ':' + row.viaRecordId)) continue;
        } else if (row.relationship !== 'payment-applied-invoice' || type !== 'invoice') continue;
        // A hidden stage still supplies evidence for other stages that are visible.
        const link = transactionLinkFromSearchRecord(row, currentPage, flowType);
        if (!link?.recordId) continue;
        const text = link.text;
        paymentParents.set(type + ':' + link.recordId, { recordType: type, recordId: link.recordId, text, url: link.url });
        paymentRows.add(row);
      }
    }
  }
  for (const record of records) {
    if (record.recordType !== 'salesorder' || record.relationship !== 'created-from') continue;
    const order = transactionLinkFromSearchRecord(record, currentPage, flowType, report.settings);
    if (order?.recordId && !sourceOrders.has(order.recordId)) {
      sourceOrders.set(order.recordId, { recordId: order.recordId, text: order.text, url: order.url });
    }
  }
  if (current.recordType === 'salesorder' && current.recordId) {
    sourceOrders.set(current.recordId, {
      recordId: current.recordId, text: journeyLabel('salesorder', current.tranId), url: current.url,
    });
  }
  const evidence = [...report.evidence];
  const warnings = [...report.warnings, ...searchResult.warnings];
  const settings = report.settings ?? {};

  // Only expose paths connected to this record or to its verified payment applications.
  const graphNodes = new Map(paymentParents);
  const graphVia = new Map<TransactionJourneySearchRecord, NonNullable<TransactionJourneyLink['journeySources']>[number]>();
  if (current.recordId && current.recordType) {
    graphNodes.set(current.recordType + ':' + current.recordId, {
      recordType: current.recordType, recordId: current.recordId, url: current.url,
      text: journeyLabel(current.recordType, current.tranId),
    });
  }
  const graphRows = records.filter(row => row.relationship === 'journey-edge' && row.source === 'N/query');
  let previousSize: number;
  do {
    previousSize = graphNodes.size;
    for (const row of graphRows) {
      if (graphVia.has(row) || !row.viaRecordType || !row.viaRecordId ||
        (row.recordType === current.recordType && row.recordId === current.recordId)) continue;
      const via = graphNodes.get(row.viaRecordType + ':' + row.viaRecordId);
      if (!via) continue;
      const link = transactionLinkFromSearchRecord(row, currentPage, flowType);
      if (!link?.recordId) continue;
      graphVia.set(row, via);
      graphNodes.set(link.recordType + ':' + link.recordId, {
        recordType: link.recordType, recordId: link.recordId, url: link.url, text: link.text,
      });
    }
  } while (graphNodes.size > previousSize);
  const paymentEdges = new Set<string>();
  for (const record of records) {
    const graphSource = graphVia.get(record);
    if (record.relationship === 'journey-edge' && !graphSource) continue;
    const paymentRow = paymentRows.has(record);
    if ((record.relationship === 'payment-chain-source' || record.relationship === 'payment-applied-invoice') && !paymentRow) continue;
    const via = paymentRow && record.viaRecordType && record.viaRecordId
      ? paymentParents.get(record.viaRecordType + ':' + record.viaRecordId) : undefined;
    const link = transactionLinkFromSearchRecord(record, currentPage, flowType, settings);
    const orderSources = current.recordType === 'customerpayment' ? paymentParents : sourceOrders;
    const parent = record.parentSalesOrderId && record.recordType === 'itemfulfillment'
      ? graphSource?.recordType === 'salesorder' && graphSource.recordId === record.parentSalesOrderId
        ? graphSource : orderSources.get((current.recordType === 'customerpayment' ? 'salesorder:' : '') + record.parentSalesOrderId)
      : undefined;
    if (current.recordType === 'customerpayment' && record.relationship === 'created-from-source' && !parent) continue;
    if (graphSource || paymentRow || (parent && current.recordType === 'customerpayment')) {
      const edge = [record.relationship, record.recordType, record.recordId, (graphSource ?? via)?.recordType, (graphSource ?? via)?.recordId, parent?.recordId].join(':');
      if (paymentEdges.has(edge)) continue;
      paymentEdges.add(edge);
    }
    const applied = paymentRow && record.relationship === 'payment-applied-invoice';
    const verifiedLabel = record.tranId && link?.text;
    if (link && applied) link.paymentApplied = true;
    if (link && via) link.paymentSources = [via];
    if (link && graphSource) link.journeySources = [graphSource];
    const navigationOnly = Boolean(graphSource) || paymentRow || record.relationship === 'created-from-source' || Boolean(parent) ||
      (current.recordType === 'invoice' && record.recordType === 'salesorder');
    if (link && navigationOnly) link.navigationOnly = true;
    if (link && parent) link.parentSalesOrders = [parent];
    const existingIndex = link ? links.findIndex((existing) => transactionLinkIdentityKey(existing) === transactionLinkIdentityKey(link)) : -1;
    const added = existingIndex < 0 && pushUniqueLink(links, link);
    if (existingIndex >= 0 && (navigationOnly || verifiedLabel || link?.detail)) {
      const existing = links[existingIndex];
      const parentSalesOrders = existing.parentSalesOrders ?? [];
      links[existingIndex] = {
        ...existing,
        ...(navigationOnly ? { navigationOnly: true } : {}),
        ...(link?.detail ? { detail: link.detail } : {}),
        ...(verifiedLabel ? { text: verifiedLabel } : {}),
        ...(applied ? { paymentApplied: true } : {}),
        ...(graphSource && !existing.journeySources?.some(source => source.recordType === graphSource.recordType && source.recordId === graphSource.recordId)
          ? { journeySources: [...existing.journeySources ?? [], graphSource] } : {}),
        ...(via && !existing.paymentSources?.some(source => source.recordType === via.recordType && source.recordId === via.recordId)
          ? { paymentSources: [...existing.paymentSources ?? [], via] } : {}),
        ...(parent && !parentSalesOrders.some((order) => order.recordId === parent.recordId)
          ? { parentSalesOrders: [...parentSalesOrders, parent] } : {}),
      };
    }
    const recordType = normalizeTransactionRecordType(record.recordType);
    const stageId = stageIdForRecordType(recordType, flowType, settings);
    if (!stageId) continue;
    if (evidence.length < TRANSACTION_JOURNEY_EVIDENCE_LIMIT) evidence.push({
      confidence: added ? 'high' : 'medium',
      ...(parent ? { parentSalesOrderId: parent.recordId } : {}),
      ...((graphSource || via) ? { viaRecordType: (graphSource ?? via)?.recordType, viaRecordId: (graphSource ?? via)?.recordId } : {}),
      relationship: record.relationship,
      rawId: record.recordId,
      rawLabel: searchRecordLabel(record),
      rawUrl: link?.url ?? record.url,
      recordId: record.recordId,
      recordType,
      source: record.source === 'N/query' ? 'read-query' : 'read-search',
      stageId,
    });
  }

  // Older background readers return siblings without the source ID. Preserve each
  // navigable fulfillment and require an actual edge before attributing it to an order.
  const attributedFulfillments = new Set(links.filter((link) =>
    link.recordType === 'itemfulfillment' && link.parentSalesOrders?.length,
  ).map((link) => link.recordId));
  const missingOrderContext = current.recordType === 'invoice' && searchResult.relatedTransactions.some((record) =>
    record.relationship === 'created-from-source' && record.recordType === 'itemfulfillment' &&
    !attributedFulfillments.has(record.recordId),
  );
  if (missingOrderContext) {
    warnings.push(t('tjmUnverifiedFulfillmentOrder', 'Some fulfillments have no verified sales order. If RaccoDeck was updated, reload the extension and the invoice, then read related transactions again.'));
  }
  const dedupedWarnings = [...new Set(warnings)];
  const hasCreatedFromSearchEvidence = searchResult.relatedTransactions.some((record) => {
    if (record.relationship !== 'created-from') return false;
    return Boolean(stageIdForRecordType(normalizeTransactionRecordType(record.recordType), flowType, settings));
  });
  const resolvedWarnings = hasCreatedFromSearchEvidence
    ? dedupedWarnings.filter((warning) => !isCreatedFromInferenceWarning(warning))
    : dedupedWarnings;
  return {
    ...report,
    flowType,
    flowDisabled: !isFlowEnabled(flowType, settings),
    capture: {
      ...report.capture,
      evidenceCaptured: evidence.length,
      linksCaptured: links.length,
      truncated: report.capture.truncated || searchResult.warnings.some((warning) => warning.includes('limit.')) ||
        searchResult.relatedTransactions.length > TRANSACTION_JOURNEY_LINK_LIMIT ||
        links.length >= TRANSACTION_JOURNEY_LINK_LIMIT ||
        evidence.length >= TRANSACTION_JOURNEY_EVIDENCE_LIMIT,
    },
    current,
    enrichment: {
      note: 'Source orders and fulfillments are linked when their transaction relationships are visible to this role. Fulfillments on the same order may cover other invoices.',
      status: searchResult.warnings.length || missingOrderContext ? 'search-partial' : 'search-ok',
    },
    evidence,
    links,
    stages: buildStages(current, links, evidence, flowType, settings),
    warnings: resolvedWarnings,
  };
}

export async function loadTransactionJourneyReport(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: TransactionJourneySettings = {},
): Promise<TransactionJourneyReport> {
  if (!parseTransactionTarget(currentUrl) || isTransactionJourneyUnavailableNotice(root) || !currentDocumentTargetMatches(root, currentUrl)) {
    throw new Error('Transaction Journey requires the unchanged authenticated transaction view target.');
  }
  let currentRecord: BridgeResult<CurrentRecordSnapshot> | undefined;
  try {
    const bridge = await import('../../core/page-bridge/page-bridge');
    currentRecord = await bridge.readCurrentRecordSnapshot({
      fieldIds: ['tranid', 'entity', 'status', 'createdfrom'],
      fieldLimit: 4,
      sublistFieldLimit: 0,
      sublistLineLimit: 0,
    }, 12_000);
  } catch (error) {
    currentRecord = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!currentDocumentTargetMatches(root, currentUrl)) {
    throw new Error('Transaction Journey target changed before the current-record read completed.');
  }
  return buildTransactionJourneyReport(root, currentUrl, { currentRecord, settings });
}

export async function loadTransactionJourneyReportWithSearch(
  root: ParentNode = document,
  currentUrl = location.href,
  baseReport?: TransactionJourneyReport,
  settings: TransactionJourneySettings = {},
): Promise<TransactionJourneyReport> {
  const target = parseTransactionTarget(currentUrl);
  if (!target || isTransactionJourneyUnavailableNotice(root) || !currentDocumentTargetMatches(root, currentUrl)) {
    throw new Error('Transaction Journey requires the unchanged authenticated transaction view target.');
  }
  const report = baseReport?.enrichment.status === 'not-run'
    ? baseReport
    : await loadTransactionJourneyReport(root, currentUrl, settings);
  if (report.current.recordId !== target.recordId || report.current.recordType !== target.recordType) {
    throw new Error('Transaction Journey report identity no longer matches the requested transaction.');
  }
  try {
    const bridge = await import('../../core/page-bridge/page-bridge');
    const search = await bridge.runTransactionJourneySearch({
      recordId: report.current.recordId,
      recordType: report.current.recordType,
      url: report.current.url,
    });
    if (!search.ok) {
      return {
        ...report,
        enrichment: {
          note: 'Explicit read-only transaction relationship enrichment was requested but did not complete.',
          status: 'search-failed',
        },
        warnings: [...new Set([...report.warnings, `Read-only relationship search unavailable: ${search.error}`])],
      };
    }
    if (!currentDocumentTargetMatches(root, currentUrl)) {
      throw new Error('Transaction Journey target changed before relationship enrichment completed.');
    }
    if (
      search.data.current &&
      (search.data.current.recordId !== target.recordId ||
        normalizeTransactionRecordType(search.data.current.recordType) !== target.recordType)
    ) {
      return {
        ...report,
        enrichment: {
          note: 'Explicit read-only transaction relationship enrichment returned a mismatched target and was rejected.',
          status: 'search-failed',
        },
        warnings: [...new Set([...report.warnings, 'Read-only relationship search returned a different transaction identity.'])],
      };
    }
    return mergeTransactionJourneySearchResult(report, search.data);
  } catch (error) {
    return {
      ...report,
      enrichment: {
        note: 'Explicit read-only transaction relationship enrichment was requested but did not complete.',
        status: 'search-failed',
      },
      warnings: [
        ...new Set([
          ...report.warnings,
          `Read-only relationship search unavailable: ${error instanceof Error ? error.message : String(error)}`,
        ]),
      ],
    };
  }
}

function stageIndex(report: TransactionJourneyReport, stageId: string | undefined): number {
  if (!stageId) return -1;
  return report.stages.findIndex((stage) => stage.id === stageId);
}

function currentStageIndex(report: TransactionJourneyReport): number {
  return report.stages.findIndex((stage) => stage.status === 'current');
}

function recordDisplayType(type: string): string {
  const labels: Record<string, string> = {
    // Order to Cash
    cashrefund: 'Cash Refund',
    cashsale: 'Cash Sale',
    creditmemo: 'Credit Memo',
    customercredit: 'Customer Credit',
    customerpayment: 'Customer Payment',
    customerrefund: 'Customer Refund',
    estimate: 'Estimate',
    invoice: 'Invoice',
    itemfulfillment: 'Item Fulfillment',
    opportunity: 'Opportunity',
    returnauthorization: 'Return Authorization',
    salesorder: 'Sales Order',

    // Procure to Pay
    itemreceipt: 'Item Receipt',
    purchaseorder: 'Purchase Order',
    purchaserequisition: 'Purchase Requisition',
    vendorbill: 'Vendor Bill',
    vendorcredit: 'Vendor Credit',
    vendorpayment: 'Bill Payment',
    vendorreturnauthorization: 'Vendor Return Auth',
  };
  return labels[type] ?? type;
}

function stageDisplayLabel(stage: TransactionJourneyStage, report: TransactionJourneyReport): string {
  if (stage.id === 'salesorder') return report.current.recordType === 'cashsale' ? 'Cash Sale' : 'Sales Order';
  if (stage.id === 'application') {
    if (report.current.recordType === 'returnauthorization') return 'Return Auth';
    if (report.current.recordType === 'customerrefund' || report.current.recordType === 'cashrefund') return 'Refund';
    return 'Credit / Return';
  }
  if (stage.id === 'vendorcredit') {
    if (report.current.recordType === 'vendorreturnauthorization') return 'Vendor Return';
    return 'Bill Credit / Return';
  }
  return stage.label;
}

function observedStageStatusLabel(stage: TransactionJourneyStage): string {
  const hasBridgeEvidence = stage.links.some((link) => link.evidenceSource === 'read-query' || link.evidenceSource === 'read-search');
  const noun = hasBridgeEvidence ? 'related transaction' : 'visible link';
  return stage.count === 1 ? `1 ${noun}` : `${stage.count} ${noun}s`;
}

function friendlyWarning(warning: string): string {
  if (warning.toLowerCase().includes('currentrecord') && warning.toLowerCase().includes('timed out')) {
    return 'Current record bridge timed out; using visible page evidence.';
  }
  if (warning.toLowerCase().includes('currentrecord')) {
    return 'Current record bridge unavailable; using visible page evidence.';
  }
  return warning;
}

function stageDisplayState(stage: TransactionJourneyStage, report: TransactionJourneyReport): StageDisplayState {
  const currentIndex = currentStageIndex(report);
  const index = stageIndex(report, stage.id);
  const relativeClass = currentIndex < 0 || index === currentIndex ? 'present' : index < currentIndex ? 'past' : 'future';

  if (stage.status === 'current') {
    return {
      label: stageDisplayLabel(stage, report),
      relativeClass: 'present',
      statusLabel: 'Current transaction',
      toneClass: 'nsp-tjm-current',
    };
  }
  if (stage.status === 'observed') {
    return {
      label: stageDisplayLabel(stage, report),
      relativeClass,
      statusLabel: observedStageStatusLabel(stage),
      toneClass: 'nsp-tjm-observed',
    };
  }
  if (stage.status === 'not-applicable') {
    return {
      label: stageDisplayLabel(stage, report),
      relativeClass,
      statusLabel: 'Not expected',
      toneClass: 'nsp-tjm-na',
    };
  }
  return {
    label: stageDisplayLabel(stage, report),
    relativeClass,
    statusLabel: relativeClass === 'past' ? 'Not visible upstream' : 'Not visible yet',
    toneClass: 'nsp-tjm-missing',
  };
}

function pipelineSummary(report: TransactionJourneyReport): string {
  const currentIndex = currentStageIndex(report);
  const observedBefore = report.stages.filter(
    (stage, index) => index < currentIndex && stage.status === 'observed',
  ).length;
  const observedAfter = report.stages.filter(
    (stage, index) => index > currentIndex && stage.status === 'observed',
  ).length;
  const relatedLinks = report.links.length;
  const current = journeyLabel(report.current.recordType ?? 'transaction', report.current.tranId);
  const flowLabel = report.flowType === 'procure-to-pay' ? 'P2P' : 'O2C';

  if (!relatedLinks) return `[${flowLabel}] ${current} - no related transactions loaded yet`;
  const upstream = observedBefore === 1 ? '1 upstream' : `${observedBefore} upstream`;
  const downstream = observedAfter === 1 ? '1 downstream' : `${observedAfter} downstream`;
  const hasBridgeEvidence = report.links.some((link) => link.evidenceSource === 'read-query' || link.evidenceSource === 'read-search');
  const noun = hasBridgeEvidence ? 'related transaction' : 'visible relation';
  return `[${flowLabel}] ${current} - ${relatedLinks} ${noun}${relatedLinks === 1 ? '' : 's'} (${upstream}, ${downstream})`;
}

function enrichmentStatusLabel(report: TransactionJourneyReport): string {
  if (report.enrichment.status === 'search-ok') return 'Read relationships enriched';
  if (report.enrichment.status === 'search-partial') return 'Read relationships partial';
  if (report.enrichment.status === 'search-failed') return 'Read relationships failed';
  return 'Visible page evidence only';
}

function ensureTransactionJourneyMapStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    #${HOST_ID} {
      box-sizing: border-box;
      color: #241f1c;
      font: 14px/1.45 "Segoe UI", system-ui, sans-serif;
    }
    #${HOST_ID} *, #${DETAILS_ID} * { box-sizing: border-box; }
    #${HOST_ID} :focus-visible, #${DETAILS_ID} :focus-visible {
      outline: 2px solid #087c84; outline-offset: 2px;
    }
    #${HOST_ID} .nsp-tjm-tab {
      display: flex; align-items: center; gap: 8px; writing-mode: vertical-rl;
      min-width: 36px; padding: 14px 8px; border: 1px solid #42635c; border-right: 0;
      border-radius: 9px 0 0 9px; color: white; background: #294e46;
      font: 600 13px/1.25 "Segoe UI", system-ui, sans-serif;
      box-shadow: 0 2px 10px #182e2626; cursor: pointer;
    }
    #${HOST_ID} .nsp-tjm-tab:hover { background: #203e37; }
    #${HOST_ID}.nsp-tjm-drawer {
      display: flex; flex-direction: column; width: min(420px, 100vw); height: 100vh; height: 100dvh;
      max-width: 100vw; background: #fcfbf8; border-left: 1px solid #cfcac2;
      box-shadow: -8px 0 32px #25201a22; overflow: hidden;
      animation: nsp-tjm-slide-in 150ms ease-out;
    }
    @keyframes nsp-tjm-slide-in { from { transform: translateX(24px); opacity: .6; } }
    @media (prefers-reduced-motion: reduce) { #${HOST_ID}.nsp-tjm-drawer { animation: none; } }
    #${HOST_ID} .nsp-tjm-header { padding: 20px 18px 14px; border-bottom: 1px solid #dedad3; background: #fff; }
    #${HOST_ID} .nsp-tjm-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    #${HOST_ID} .nsp-tjm-title { display: flex; align-items: center; gap: 8px; margin: 0; font: 650 18px/1.3 "Segoe UI", system-ui, sans-serif; }
    #${HOST_ID} .nsp-tjm-summary { color: #554f49; margin: 5px 0 0; font-size: 12px; overflow-wrap: anywhere; }
    #${HOST_ID} .nsp-tjm-toolbar { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 18px; border-bottom: 1px solid #dedad3; }
    #${HOST_ID} .nsp-tjm-btn, #${DETAILS_ID} .nsp-tjm-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 6px 9px;
      border: 1px solid #c8c5bc; border-radius: 5px; background: #fff; color: #2c332e;
      font: 600 12px/1.4 "Segoe UI", system-ui, sans-serif; cursor: pointer;
    }
    #${HOST_ID} .nsp-tjm-btn:hover { background: #eeefea; }
    #${HOST_ID} .nsp-tjm-btn:disabled { cursor: wait; opacity: .65; }
    #${HOST_ID} .nsp-tjm-read { color: #fff; background: #294e46; border-color: #294e46; }
    #${HOST_ID} .nsp-tjm-read:hover { background: #203e37; }
    #${HOST_ID} .nsp-tjm-body { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 12px 18px 20px; }
    #${HOST_ID} .nsp-tjm-stage { position: relative; padding: 10px 0 12px 24px; border-left: 2px solid #d1cfc5; margin-left: 6px; }
    #${HOST_ID} .nsp-tjm-stage::before { content: ""; position: absolute; top: 16px; left: -6px; width: 10px; height: 10px; border: 2px solid #b4b1a8; border-radius: 50%; background: #fcfbf8; box-sizing: border-box; }
    #${HOST_ID} .nsp-tjm-stage:last-child { border-left-color: transparent; }
    #${HOST_ID} .nsp-tjm-current::before { border-color: #006e78; box-shadow: 0 0 0 3px #cee9e8; background: #006e78; }
    #${HOST_ID} .nsp-tjm-observed::before { border-color: #537d65; background: #537d65; }
    #${HOST_ID} .nsp-tjm-stage-label { font-weight: 650; }
    #${HOST_ID} .nsp-tjm-stage-meta { display: block; font-size: 12px; color: #625f56; }
    #${HOST_ID} .nsp-tjm-stage-links { margin: 5px 0 0; padding: 0; list-style: none; }
    #${HOST_ID} .nsp-tjm-stage-links li { padding: 3px 0; overflow-wrap: anywhere; }
    #${HOST_ID} .nsp-tjm-stage-links a { color: #165f67; text-decoration: underline; text-underline-offset: 2px; }
    #${HOST_ID} .nsp-tjm-more summary { cursor: pointer; color: #165f67; margin-top: 4px; }
    #${HOST_ID} .nsp-tjm-order-context { display: block; color: #625f56; font-size: 12px; }
    #${HOST_ID} .nsp-tjm-status { display: grid; gap: 4px; margin: 12px 0; color: #56534c; font-size: 12px; }
    #${HOST_ID} .nsp-tjm-chip-warning { color: #805113; }
    #${DETAILS_ID} {
      background: #fff;
      border: 1px solid #9fb3c8;
      box-sizing: border-box;
      box-shadow: 0 14px 40px rgba(15, 23, 42, 0.24);
      color: #1f2933;
      font: 13px/1.45 Arial, Helvetica, sans-serif;
      max-height: min(620px, 82vh);
      overflow: auto;
      padding: 14px;
      width: min(760px, calc(100vw - 40px));
    }
    #${DETAILS_ID} .nsp-tjm-detail-table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
    #${DETAILS_ID} .nsp-tjm-detail-cell { border-bottom: 1px solid #d9e2ec; padding: 6px 8px; text-align: left; vertical-align: middle; }
    #${DETAILS_ID} .nsp-tjm-detail-header { align-items: center; display: flex; justify-content: space-between; margin-bottom: 10px; }
    #${DETAILS_ID} code { word-break: break-word; }
    #${DETAILS_ID} .nsp-tjm-deletion-panel {
      background: #fff5f5;
      border: 1px solid #fecaca;
      border-radius: 6px;
      margin-top: 12px;
      padding: 10px 12px;
    }
    #${DETAILS_ID} .nsp-tjm-deletion-header {
      align-items: center;
      display: flex;
      font-weight: 700;
      gap: 6px;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    #${DETAILS_ID} .nsp-tjm-deletion-actions {
      display: flex;
      gap: 6px;
      margin-top: 8px;
    }

  `);
}

function setButtonBusy(button: HTMLButtonElement, busy: boolean): void {
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}

const CLIPBOARD_WRITE_TIMEOUT_MS = 2500;

async function writeClipboardWithTimeout(text: string): Promise<void> {
  const writeText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  if (writeText) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        writeText(text),
        new Promise<never>((_, reject) => {
          timer = globalThis.setTimeout(() => reject(new Error('Clipboard write timed out.')), CLIPBOARD_WRITE_TIMEOUT_MS);
        }),
      ]);
      return;
    } catch {
      // Content-script clipboard access may be unavailable; use a selection fallback.
    } finally {
      if (timer !== undefined) globalThis.clearTimeout(timer);
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.position = 'absolute';
  textarea.style.top = '0';
  document.body.append(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    if (!document.execCommand('copy')) throw new Error('Clipboard copy unavailable.');
  } finally {
    textarea.remove();
  }
}

async function copyTransactionJourneyReport(text: string, status: HTMLElement, button: HTMLButtonElement, label: string): Promise<void> {
  if (button.getAttribute('aria-busy') === 'true') return;
  setButtonBusy(button, true);
  status.textContent = `Copying ${label}...`;
  try {
    await writeClipboardWithTimeout(text);
    status.textContent = `${label} copied.`;
  } catch {
    status.textContent = `Unable to copy ${label}; clipboard permission is unavailable.`;
  } finally {
    setButtonBusy(button, false);
  }
}

function closeDetailsPanel(doc: Document): void {
  detailsSessions.get(doc)?.close();
}

function renderDetailsPanel(
  doc: Document,
  report: TransactionJourneyReport,
  options: RenderTransactionJourneyOptions,
  opener: HTMLButtonElement,
  status: HTMLElement,
): void {
  closeDetailsPanel(doc);
  const documentRoot = doc.documentElement;
  const view = doc.defaultView;
  const documentUrl = doc.location?.href;
  const ribbon = opener.closest(`#${HOST_ID}`);
  const documentCurrent = () => doc.documentElement === documentRoot && doc.defaultView === view
    && (!view || view.document === doc) && doc.location?.href === documentUrl;
  const openerCurrent = () => documentCurrent() && opener.isConnected && opener.ownerDocument === doc
    && ribbon?.isConnected && ribbon.contains(opener);
  const hasModal = () => Boolean(doc.querySelector('[data-nsp-overlay-owner][data-nsp-overlay-layer="modal"]'));
  const overlay = claimOverlay({
    document: doc,
    owner: 'transaction-journey-map',
    slot: 'details',
    layer: OVERLAY_LAYER.overlay,
    lane: OVERLAY_LANE.free,
    onRequestClose: () => session.close(true),
  });
  if (overlay.released || !overlay.host.isConnected) { overlay.release(); return; }
  overlay.host.style.inset = '76px 20px auto auto';
  const panel = doc.createElement('section');
  panel.id = DETAILS_ID;
  panel.setAttribute('aria-label', 'Transaction journey details');

  const header = doc.createElement('div');
  header.className = 'nsp-tjm-detail-header';
  const title = doc.createElement('strong');
  title.textContent = `Transaction journey evidence (${report.flowType === 'procure-to-pay' ? 'Procure-to-Pay' : 'Order-to-Cash'})`;
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'nsp-tjm-btn';
  close.append(createSvgIcon(doc, 'close', { size: 14 }), 'Close');
  const priorStatusNodes = Array.from(status.childNodes);
  const openedStatus = doc.createTextNode('Details panel opened.');
  let disposed = false;
  const current = () => !disposed && detailsSessions.get(doc) === session && documentCurrent()
    && !overlay.released && panel.isConnected && overlay.host.contains(panel);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && current() && overlay.consumeEscape(event)) {
      event.preventDefault();
      session.close(true);
    }
  };
  const onClose = () => session.close(true);
  const session = {
    close(restoreFocus = false) {
      if (disposed) return;
      const returnFocus = restoreFocus && current() && openerCurrent() && panel.contains(doc.activeElement) && !hasModal();
      disposed = true;
      doc.removeEventListener('keydown', onKeyDown, true);
      close.removeEventListener('click', onClose);
      if (detailsSessions.get(doc) === session) detailsSessions.delete(doc);
      if (documentCurrent() && status.isConnected && status.childNodes.length === 1
        && status.firstChild === openedStatus && openedStatus.textContent === 'Details panel opened.') {
        status.replaceChildren(...priorStatusNodes);
      }
      overlay.release();
      panel.remove();
      if (returnFocus && openerCurrent() && !hasModal()) opener.focus({ preventScroll: true });
    },
  };
  close.addEventListener('click', onClose);
  header.append(title, close);

  const table = doc.createElement('table');
  table.className = 'nsp-tjm-detail-table';
  const thead = doc.createElement('thead');
  const headerRow = doc.createElement('tr');
  const allowDeletion = report.settings?.allowTreeDeletion === true;

  const columnLabels = allowDeletion
    ? ['Select', 'Stage', 'Status', 'Links', 'Evidence']
    : ['Stage', 'Status', 'Links', 'Evidence'];

  for (const label of columnLabels) {
    const cell = doc.createElement('th');
    cell.className = 'nsp-tjm-detail-cell';
    cell.scope = 'col';
    cell.textContent = label;
    headerRow.append(cell);
  }
  thead.append(headerRow);
  const body = doc.createElement('tbody');

  const selectedLinkKeys = new Set<string>();

  for (const stage of report.stages) {
    const row = doc.createElement('tr');

    if (allowDeletion) {
      const selectCell = doc.createElement('td');
      selectCell.className = 'nsp-tjm-detail-cell';
      const eligibleLinks = stage.links.filter(link => !link.navigationOnly);
      if (eligibleLinks.length > 0 && stage.status !== 'current') {
        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('aria-label', `Select ${stage.label} transactions for deletion`);
        checkbox.addEventListener('change', () => {
          for (const link of eligibleLinks) {
            const key = transactionLinkIdentityKey(link);
            if (checkbox.checked) selectedLinkKeys.add(key);
            else selectedLinkKeys.delete(key);
          }
          updateDeletionButton();
        });
        selectCell.append(checkbox);
      } else {
        selectCell.textContent = '-';
      }
      row.append(selectCell);
    }

    const stageCell = doc.createElement('td');
    stageCell.className = 'nsp-tjm-detail-cell';
    stageCell.textContent = stage.label;
    const statusCell = doc.createElement('td');
    statusCell.className = 'nsp-tjm-detail-cell';
    statusCell.textContent = stage.status;
    const linksCell = doc.createElement('td');
    linksCell.className = 'nsp-tjm-detail-cell';
    for (const link of stage.links) {
      const anchor = doc.createElement('a');
      anchor.href = report.flowType === 'order-to-cash' ? options.shellNavigationUrl?.(link) ?? link.url : link.url;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      anchor.textContent = link.text;
      linksCell.append(anchor);
      if (link.detail) linksCell.append(' — ' + link.detail);
      linksCell.append(doc.createElement('br'));
    }
    if (!stage.links.length) linksCell.textContent = '-';
    const evidenceCell = doc.createElement('td');
    evidenceCell.className = 'nsp-tjm-detail-cell';
    evidenceCell.textContent = stage.evidence
      .map((item) => `${item.source}:${item.recordType ?? item.rawLabel ?? item.rawId ?? 'visible'}`)
      .join(', ') || '-';
    row.append(stageCell, statusCell, linksCell, evidenceCell);
    body.append(row);
  }
  table.append(thead, body);

  const limits = doc.createElement('p');
  limits.textContent = report.enrichment.note;
  const warnings = doc.createElement('p');
  warnings.textContent = report.warnings.length ? `Warnings: ${report.warnings.join(' ')}` : 'Warnings: none.';
  panel.append(header, table, limits, warnings);

  let updateDeletionButton = () => {};

  if (allowDeletion) {
    const deletionPanel = doc.createElement('div');
    deletionPanel.className = 'nsp-tjm-deletion-panel';
    const delHeader = doc.createElement('div');
    delHeader.className = 'nsp-tjm-deletion-header';
    delHeader.textContent = 'Tree Deletion (Destructive Action)';
    const delDesc = doc.createElement('p');
    delDesc.textContent = 'Select transactions in the tree to delete them permanently via SuiteScript in reverse topological order (children before parents).';

    const delActions = doc.createElement('div');
    delActions.className = 'nsp-tjm-deletion-actions';

    const deleteBtn = doc.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'nsp-tjm-btn nsp-tjm-btn-danger';
    deleteBtn.append(createSvgIcon(doc, 'trash', { size: 14 }), 'Delete Selected Transactions (0)');
    deleteBtn.disabled = true;

    updateDeletionButton = () => {
      deleteBtn.replaceChildren();
      deleteBtn.append(createSvgIcon(doc, 'trash', { size: 14 }), `Delete Selected Transactions (${selectedLinkKeys.size})`);
      deleteBtn.disabled = selectedLinkKeys.size === 0;
    };

    deleteBtn.addEventListener('click', async () => {
      const targetLinks = report.links.filter((link) => !link.navigationOnly && selectedLinkKeys.has(transactionLinkIdentityKey(link)));
      if (targetLinks.length === 0) return;

      const ordered = sortTransactionsForDeletion(targetLinks, report.flowType);
      const confirmMessage = `WARNING: Are you sure you want to PERMANENTLY delete these ${ordered.length} related transaction(s) in reverse dependency order?\n\n` +
        ordered.map((l) => `• ${l.recordType} #${l.recordId || l.text}`).join('\n') +
        `\n\nThis action cannot be undone.`;

      if (!window.confirm(confirmMessage)) return;

      deleteBtn.disabled = true;
      deleteBtn.textContent = 'Deleting...';

      for (let i = 0; i < ordered.length; i++) {
        const link = ordered[i];
        if (!link.recordId || !link.recordType) continue;
        deleteBtn.replaceChildren();
        const spin = createSvgIcon(doc, 'spinner', { size: 14 });
        spin.classList.add('nsp-tjm-spinner');
        deleteBtn.append(spin, `Deleting ${link.text} (${i + 1}/${ordered.length})...`);
        try {
          await runRecordWriteOperation({
            kind: 'recordDelete',
            recordId: link.recordId,
            recordType: link.recordType,
          });
        } catch (err) {
          window.alert(`Failed to delete ${link.text}: ${err instanceof Error ? err.message : String(err)}`);
          break;
        }
      }

      window.alert('Tree deletion process finished.');
      closeDetailsPanel(doc);
      if (options.loadReport) {
        const next = await options.loadReport();
        renderTransactionJourneyMap(doc, next, options);
      }
    });

    delActions.append(deleteBtn);
    deletionPanel.append(delHeader, delDesc, delActions);
    panel.append(deletionPanel);
  }

  overlay.host.append(panel);
  detailsSessions.set(doc, session);
  doc.addEventListener('keydown', onKeyDown, true);
  status.replaceChildren(openedStatus);
  if (current() && openerCurrent() && doc.activeElement === opener && !hasModal()) close.focus({ preventScroll: true });
}

const renderedOpeners = new WeakMap<Document, () => boolean>();

export function renderTransactionJourneyMap(
  root: ParentNode = document,
  report: TransactionJourneyReport,
  options: RenderTransactionJourneyOptions = {},
): HTMLElement {
  const doc = getDocument(root);
  removeTransactionJourneyMap(doc);
  const renderedDocumentRoot = doc.documentElement;
  const renderedView = doc.defaultView;
  const renderedDocumentUrl = doc.location?.href;
  if (report.flowDisabled) {
    const disabledHost = doc.createElement('section');
    disabledHost.id = HOST_ID;
    disabledHost.hidden = true;
    return disabledHost;
  }

  ensureTransactionJourneyMapStyles(doc);

  const host = doc.createElement('section');
  host.id = HOST_ID;
  host.setAttribute('aria-label', 'Transaction journey map');

  let currentReport = report;
  let isCollapsed = options.isCollapsed ?? options.defaultCollapsed ?? options.settings?.defaultCollapsed ?? report.settings?.defaultCollapsed ?? false;
  const targetUrl = options.currentUrl ?? location.href;

  let lease: OverlayLease | undefined;
  let pendingRead = false;
  let readLifetime = new AbortController();
  const stillCurrent = () => {
    if (!host.isConnected || doc.getElementById(HOST_ID) !== host) return false;
    if (options.isSurfaceCurrent?.() !== false && doc.documentElement === renderedDocumentRoot && doc.location?.href === renderedDocumentUrl
      && currentDocumentTargetMatches(options.sourceDocument ?? root, targetUrl)) return true;
    cleanupTransactionJourneyMap(doc);
    return false;
  };
  const closeDrawer = () => {
    const opener = options.takeReturnFocus?.();
    const returnFocus = host.contains(doc.activeElement) || (!!opener && doc.activeElement === doc.body);
    if (options.sourceDocument) readLifetime.abort();
    isCollapsed = true;
    options.onToggleCollapse?.(true);
    renderCollapsed();
    if (returnFocus) (opener ?? host.querySelector('button'))?.focus({ preventScroll: true });
  };
  const onEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && lease?.consumeEscape(event)) {
      event.preventDefault();
      closeDrawer();
    }
  };
  const place = (collapsed: boolean) => {
    const slot = collapsed ? 'edge-tab' : 'drawer';
    if (lease?.slot === slot && !lease.released) return;
    lease?.release();
    lease = claimOverlay({
      document: doc, owner: 'transaction-journey-map', slot, layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.free, onRequestClose: collapsed ? undefined : closeDrawer,
    });
    lease.host.style.inset = collapsed ? '50% 0 auto auto' : '0 0 auto auto';
    lease.host.style.transform = collapsed ? 'translateY(-50%)' : '';
    lease.host.append(host);
  };
  doc.addEventListener('keydown', onEscape, true);
  drawerDisposers.set(doc, () => {
    readLifetime.abort();
    doc.removeEventListener('keydown', onEscape, true);
    renderedOpeners.delete(doc);
    lease?.release();
  });

  const renderCollapsed = () => {
    closeDetailsPanel(doc);
    place(true);
    host.replaceChildren();
    host.className = 'nsp-tjm-collapsed';
    host.removeAttribute('aria-busy');
    const tab = doc.createElement('button');
    tab.type = 'button';
    tab.className = 'nsp-tjm-tab';
    tab.setAttribute('aria-expanded', 'false');
    tab.setAttribute('aria-label', t('tjmOpenDrawer', 'Open transaction journey'));
    tab.title = tab.getAttribute('aria-label')!;
    tab.append(createSvgIcon(doc, 'route', { size: 16 }), t('tjmJourneyTab', 'Journey'));
    tab.addEventListener('click', openDrawer);
    host.append(tab);
  };

  function openDrawer(): boolean {
    if (!stillCurrent()) return false;
    if (isCollapsed) {
      if (readLifetime.signal.aborted) readLifetime = new AbortController();
      isCollapsed = false;
      options.onToggleCollapse?.(false);
      renderExpanded();
    }
    host.querySelector<HTMLButtonElement>('.nsp-tjm-btn-collapse')?.focus({ preventScroll: true });
    if (!currentReport.stages.length && !pendingRead) void loadInitial(true);
    return true;
  }
  renderedOpeners.set(doc, openDrawer);

  function finishRead(signal: AbortSignal) {
    pendingRead = false;
    if (isCollapsed || !stillCurrent()) return;
    // A reopened drawer waits for its predecessor's already dispatched read.
    if (signal.aborted && !currentReport.stages.length) void loadInitial(true);
    else renderExpanded(true);
  }

  const loadInitial = async (openedByUser: boolean) => {
    const load = openedByUser ? options.loadOnOpen ?? options.loadReport : options.loadReport;
    if (!load || pendingRead) return;
    pendingRead = true;
    renderExpanded(true);
    const { signal } = readLifetime;
    const current = () => !signal.aborted && stillCurrent();
    try {
      const next = await load(current, signal);
      if (!current()) return;
      currentReport = next;
    } catch {
      if (!current()) return;
      if (!options.sourceDocument) currentReport = buildTransactionJourneyReport(root, targetUrl, { settings: options.settings });
      else currentReport.enrichment = { status: 'search-failed', note: 'Native transaction verification or relationship reading was unavailable.' };
      currentReport.warnings.push(t('tjmReadFailed', 'Could not load related records. You can retry the read.'));
    } finally {
      finishRead(signal);
    }
  };

  // Keep the close control connected during a read so a pending native click keeps its target.
  const header = doc.createElement('div');
  header.className = 'nsp-tjm-header';
  const titleWrap = doc.createElement('div');
  const title = doc.createElement('h2');
  title.className = 'nsp-tjm-title';
  title.append(createSvgIcon(doc, 'route', { size: 20 }), t('featureTransactionJourneyMapName', 'Transaction Journey Map'));
  const summary = doc.createElement('p');
  summary.className = 'nsp-tjm-summary';
  titleWrap.append(title, summary);

  const collapse = doc.createElement('button');
  collapse.type = 'button';
  collapse.className = 'nsp-tjm-btn nsp-tjm-btn-collapse';
  collapse.setAttribute('aria-expanded', 'true');
  collapse.title = t('tjmCloseDrawer', 'Close transaction journey');
  collapse.setAttribute('aria-label', t('tjmCloseDrawer', 'Close transaction journey'));
  collapse.append(createSvgIcon(doc, 'close', { size: 16 }));

  const heading = doc.createElement('div');
  heading.className = 'nsp-tjm-heading';
  heading.append(titleWrap, collapse);
  header.append(heading);
  collapse.dataset.tjmAction = 'collapse';
  collapse.addEventListener('click', closeDrawer);

  const renderExpanded = (preserveFocus = false) => {
    const focused = preserveFocus && host.contains(doc.activeElement) ? doc.activeElement?.getAttribute('data-tjm-action') : null;
    closeDetailsPanel(doc);
    place(false);
    if (header.parentElement !== host) host.replaceChildren(header);
    summary.textContent = pipelineSummary(currentReport);
    if (currentReport.current.detail) summary.append(' — ' + currentReport.current.detail);
    host.className = 'nsp-tjm-drawer';
    host.setAttribute('aria-busy', String(pendingRead));

    const toolbar = doc.createElement('div');
    toolbar.className = 'nsp-tjm-toolbar';
    const refresh = doc.createElement('button');
    refresh.type = 'button';
    refresh.className = 'nsp-tjm-btn';
    refresh.append(createSvgIcon(doc, 'refresh', { size: 14 }), 'Refresh visible evidence');

    const readSearch = doc.createElement('button');
    readSearch.type = 'button';
    readSearch.className = 'nsp-tjm-btn nsp-tjm-read';
    readSearch.append(createSvgIcon(doc, 'search', { size: 14 }), 'Read related txns');

    const copyJson = doc.createElement('button');
    copyJson.type = 'button';
    copyJson.className = 'nsp-tjm-btn';
    copyJson.append(createSvgIcon(doc, 'copy', { size: 14 }), 'Copy JSON');

    const copyMarkdown = doc.createElement('button');
    copyMarkdown.type = 'button';
    copyMarkdown.className = 'nsp-tjm-btn';
    copyMarkdown.append(createSvgIcon(doc, 'clipboard', { size: 14 }), 'Copy Markdown');

    const details = doc.createElement('button');
    details.type = 'button';
    details.className = 'nsp-tjm-btn';
    details.append(createSvgIcon(doc, 'list-tree', { size: 14 }), 'Details');

    for (const [action, button] of Object.entries({ refresh, readSearch, copyJson, copyMarkdown, details })) {
      button.dataset.tjmAction = action;
    }
    toolbar.append(readSearch, refresh, details, copyMarkdown, copyJson);
    refresh.disabled = pendingRead;
    readSearch.disabled = pendingRead;
    details.disabled = copyJson.disabled = copyMarkdown.disabled = pendingRead && !currentReport.stages.length;

    const stages = doc.createElement('div');
    stages.className = 'nsp-tjm-stages';
    for (const stage of currentReport.stages) {
      const display = stageDisplayState(stage, currentReport);
      const segment = doc.createElement('div');
      segment.className = `nsp-tjm-stage ${display.toneClass} nsp-tjm-${display.relativeClass}`;
      segment.setAttribute('data-stage-id', stage.id);
      segment.setAttribute('data-stage-status', stage.status);
      const label = doc.createElement('span');
      label.className = 'nsp-tjm-stage-label';
      label.textContent = display.label;
      const meta = doc.createElement('span');
      meta.className = 'nsp-tjm-stage-meta';
      meta.textContent = display.statusLabel;
      segment.append(label, meta);
      if (stage.links.length) {
        const list = doc.createElement('ul');
        list.className = 'nsp-tjm-stage-links';
        const moreLinks = doc.createElement('ul');
        moreLinks.className = 'nsp-tjm-stage-links';
        for (const [linkIndex, link] of stage.links.entries()) {
          const item = doc.createElement('li');
          const anchor = doc.createElement('a');
          anchor.href = currentReport.flowType === 'order-to-cash' ? options.shellNavigationUrl?.(link) ?? link.url : link.url;
          anchor.rel = 'noopener noreferrer';
          anchor.target = '_blank';
          anchor.textContent = link.text;
          item.append(anchor);
          if (link.detail) {
            const detail = doc.createElement('span');
            detail.className = 'nsp-tjm-order-context';
            detail.textContent = link.detail;
            item.append(detail);
          }
          const sources = [...link.paymentSources ?? [], ...link.journeySources ?? []].filter((source, index, all) =>
            !link.parentSalesOrders?.some(order => source.recordType === 'salesorder' && order.recordId === source.recordId) &&
            all.findIndex(other => source.recordType === other.recordType && source.recordId === other.recordId) === index);
          if (link.paymentApplied || sources.length) {
            const context = doc.createElement('span');
            context.className = 'nsp-tjm-order-context';
            if (link.paymentApplied) context.append(t('tjmPaymentApplied', 'Applied to this payment'));
            if (sources.length) context.append((link.paymentApplied ? ' · ' : '') + t('tjmPaymentVia', 'Via') + ' ');
            for (const [index, source] of sources.entries()) {
              if (index) context.append(', ');
              const parent = anchor.cloneNode(false) as HTMLAnchorElement;
              parent.href = currentReport.flowType === 'order-to-cash' ? options.shellNavigationUrl?.(source) ?? source.url : source.url;
              parent.textContent = source.text;
              context.append(parent);
            }
            item.append(context);
          }
          if (link.parentSalesOrders?.length) {
            const context = doc.createElement('span');
            context.className = 'nsp-tjm-order-context';
            context.append(t('tjmViaOrder', 'Via sales order'), ' ');
            for (const [index, order] of link.parentSalesOrders.entries()) {
              if (index) context.append(', ');
              const parent = anchor.cloneNode(false) as HTMLAnchorElement;
              parent.href = currentReport.flowType === 'order-to-cash' ? options.shellNavigationUrl?.({ ...order, recordType: 'salesorder' }) ?? order.url : order.url;
              parent.textContent = order.text;
              context.append(parent);
            }
            item.append(context);
          }
          (linkIndex < 4 ? list : moreLinks).append(item);
        }
        segment.append(list);
        if (moreLinks.childElementCount) {
          const more = doc.createElement('details');
          more.className = 'nsp-tjm-more';
          const toggle = doc.createElement('summary');
          toggle.textContent = t('tjmShowMoreLinks', 'More records') + ' (' + moreLinks.childElementCount + ')';
          more.append(toggle, moreLinks);
          segment.append(more);
        }
      }
      stages.append(segment);
    }

    const status = doc.createElement('div');
    status.className = 'nsp-tjm-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const evidenceChip = doc.createElement('span');
    evidenceChip.className = 'nsp-tjm-chip';
    const hasBridgeEvidence = currentReport.links.some((link) => link.evidenceSource === 'read-query' || link.evidenceSource === 'read-search');
    const evidenceNoun = hasBridgeEvidence ? 'related transaction' : 'visible related transaction link';
    evidenceChip.textContent = currentReport.links.length
      ? `${currentReport.links.length} ${evidenceNoun}${currentReport.links.length === 1 ? '' : 's'}`
      : enrichmentStatusLabel(currentReport);
    status.append(evidenceChip);
    if (currentReport.links.length && currentReport.enrichment.status !== 'not-run') {
      const enrichmentChip = doc.createElement('span');
      enrichmentChip.className = 'nsp-tjm-chip';
      enrichmentChip.textContent = enrichmentStatusLabel(currentReport);
      status.append(enrichmentChip);
    }
    for (const warning of currentReport.warnings) {
      const warningChip = doc.createElement('span');
      warningChip.className = 'nsp-tjm-chip nsp-tjm-chip-warning';
      warningChip.textContent = friendlyWarning(warning);
      status.append(warningChip);
    }

    if (options.standardViewUrl && (currentReport.enrichment.status === 'search-failed'
      || (currentReport.enrichment.status === 'search-partial' && currentReport.links.length === 0))) {
      const url = options.standardViewUrl();
      if (url) {
        const anchor = doc.createElement('a');
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = currentReport.current.recordType === 'invoice'
          ? t('quickActionJourneyStandardInvoice', 'Open invoice in standard view')
          : t('quickActionJourneyStandardTransaction', 'Open transaction in standard view');
        anchor.addEventListener('click', event => { if (!stillCurrent() || options.standardViewUrl?.() !== url) event.preventDefault(); });
        status.append(anchor);
      }
    }

    const read = async (button: HTMLButtonElement, message: string, load: JourneyReportLoader) => {
      if (pendingRead || !stillCurrent()) return;
      pendingRead = true;
      refresh.disabled = readSearch.disabled = true;
      host.setAttribute('aria-busy', 'true');
      button.setAttribute('aria-busy', 'true');
      status.textContent = message;
      const { signal } = readLifetime;
      const current = () => !signal.aborted && stillCurrent();
      try {
        const next = await load(current, signal);
        if (!current()) return;
        currentReport = next;
      } catch {
        if (!current()) return;
        currentReport = { ...currentReport,
          ...(options.sourceDocument ? { enrichment: { status: 'search-failed' as const, note: 'Native transaction verification or relationship reading was unavailable.' } } : {}),
          warnings: [...new Set([...currentReport.warnings,
          t('tjmReadFailed', 'Could not load related records. You can retry the read.')])] };
      } finally {
        finishRead(signal);
      }
    };
    const refreshReport = options.sourceDocument ? options.loadRelationships : options.loadReport;
    refresh.addEventListener('click', () => void read(refresh, 'Refreshing visible evidence...',
      refreshReport ?? (() => loadTransactionJourneyReport(root, targetUrl, options.settings))));
    readSearch.addEventListener('click', () => void read(readSearch, 'Searching related transactions read-only...',
      async (current, signal) => {
        if (options.confirmSurface && (!await options.confirmSurface() || !current())) throw new Error('Transaction frame changed.');
        return options.loadRelationships ? options.loadRelationships(current, signal) : loadTransactionJourneyReportWithSearch(root, targetUrl, currentReport, options.settings);
      }));

    copyJson.addEventListener('click', () => {
      void copyTransactionJourneyReport(JSON.stringify(currentReport, null, 2), status, copyJson, 'JSON');
    });
    copyMarkdown.addEventListener('click', () => {
      void copyTransactionJourneyReport(serializeTransactionJourneyMarkdown(currentReport), status, copyMarkdown, 'Markdown');
    });
    details.addEventListener('click', () => {
      if (!stillCurrent() || !host.contains(details) || !status.isConnected
        || doc.documentElement !== renderedDocumentRoot || doc.defaultView !== renderedView
        || (renderedView && renderedView.document !== doc) || doc.location?.href !== renderedDocumentUrl) return;
      renderDetailsPanel(doc, currentReport, options, details, status);
    });

    const body = doc.createElement('div');
    body.className = 'nsp-tjm-body';
    if (pendingRead) status.textContent = t('tjmLoading', 'Loading transaction links…');
    body.append(status);
    if (['customerpayment', 'invoice'].includes(currentReport.current.recordType ?? '') && currentReport.links.some(link => link.parentSalesOrders?.length)) {
      const note = doc.createElement('p');
      note.className = 'nsp-tjm-summary';
      note.textContent = t('tjmOrderScope', 'Shipments are shown by sales order. Individual invoice lines may cover only part of an order.');
      body.append(note);
    }
    body.append(stages);
    while (header.nextSibling) header.nextSibling.remove();
    host.append(toolbar, body);
    if (focused) host.querySelector<HTMLButtonElement>(`[data-tjm-action="${focused}"]`)?.focus({ preventScroll: true });
  };

  if (isCollapsed) {
    renderCollapsed();
  } else {
    renderExpanded();
    if (!currentReport.stages.length) void loadInitial(false);
  }

  return host;
}

function escapeJourneyMarkdownText(value: string | undefined): string {
  return (value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeTransactionJourneyMarkdown(report: TransactionJourneyReport): string {
  const flowName = report.flowType === 'procure-to-pay' ? 'Procure-to-Pay' : 'Order-to-Cash';
  const lines = [
    '# Transaction Journey',
    '',
    `- Flow: ${flowName}`,
    `- Current: ${escapeJourneyMarkdownText(journeyLabel(report.current.recordType ?? 'transaction', report.current.tranId))}`,
    `- URL: ${report.current.url}`,
    `- Generated: ${report.generatedAt}`,
    '',
    '| Stage | Status | Count | Primary link |',
    '| --- | --- | ---: | --- |',
  ];

  for (const stage of report.stages) {
    const link = stage.primaryLink ? `[${escapeJourneyMarkdownText(stage.primaryLink.text)}](${stage.primaryLink.url})` : '';
    lines.push(`| ${escapeJourneyMarkdownText(stage.label)} | ${stage.status} | ${stage.count} | ${link} |`);
  }

  if (report.current.recordType === 'customerpayment') {
    const markdownLink = (link: { text: string; url: string }) => `[${escapeJourneyMarkdownText(link.text)}](${link.url})`;
    const rows = report.links.filter(link => link.paymentApplied || link.paymentSources?.length || link.parentSalesOrders?.length);
    if (rows.length) lines.push('', '## Payment relationships', '');
    for (const row of rows) {
      const description = row.paymentApplied ? 'Applied to this payment' : row.parentSalesOrders?.length ? 'Via sales order' : 'Via';
      const parents = row.parentSalesOrders ?? row.paymentSources ?? [];
      lines.push(`- ${markdownLink(row)} — ${description}${parents.length ? ' ' + parents.map(markdownLink).join(', ') : ''}`);
    }
  }
  const graphLinks = report.links.filter(link => link.journeySources?.length);
  if (graphLinks.length) {
    lines.push('', '## Transaction relationships', '');
    for (const link of graphLinks) {
      for (const source of link.journeySources ?? []) {
        lines.push(`- [${escapeJourneyMarkdownText(link.text)}](${link.url}) — Via [${escapeJourneyMarkdownText(source.text)}](${source.url})`);
      }
    }
  }
  const details = [currentSelfLink(report.current, ''), ...report.links].filter(link => link.detail);
  if (details.length) {
    lines.push('', '## Transaction details', '');
    for (const link of details) if (link.detail) {
      lines.push(`- [${escapeJourneyMarkdownText(link.text)}](${link.url}) — ${escapeJourneyMarkdownText(link.detail)}`);
    }
  }
  lines.push('', `Limit: ${escapeJourneyMarkdownText(report.enrichment.note)}`);
  if (report.warnings.length) {
    lines.push('', 'Warnings:', ...report.warnings.map((warning) => `- ${escapeJourneyMarkdownText(warning)}`));
  }
  return lines.join('\n');
}

export function cleanupTransactionJourneyMap(root: ParentNode = document): void {
  const doc = getDocument(root);
  removeTransactionJourneyMap(doc);
}

function removeTransactionJourneyMap(doc: Document): void {
  closeDetailsPanel(doc);
  drawerDisposers.get(doc)?.();
  drawerDisposers.delete(doc);
  doc.getElementById(HOST_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
}

const mountDisposers = new WeakMap<Document, () => void>();
const authorizedOpeners = new WeakMap<Document, () => Promise<boolean>>();
const shellTransactions = new WeakMap<Document, () => boolean>();
const shellDisplayEvent = 'nsp:journey-shell-display';

async function authorizeReadableShellTransaction(
  form: NonNullable<ReturnType<typeof captureReadableJourneyTransaction>>, assertCurrent: () => void,
) {
  assertCurrent();
  if (isTransactionJourneyUnavailableNotice(form.doc)) throw new Error('The transaction frame changed.');
  const { resolveFeatureLaunch } = await import('../../core/feature-launch-service');
  const resolution = await resolveFeatureLaunch({
    featureId: 'transaction-journey-map', url: form.url, frame: { isTopFrame: false }, root: form.doc, assertAuthorized: assertCurrent,
  });
  const compatibility = evaluateNetSuiteUiCompatibility(resolution.feature, resolveNetSuiteUiAdapter(form.doc));
  if (!compatibility.allowed) throw new Error(compatibility.reason);
  const settings: TransactionJourneySettings = { ...resolution.context.settings, allowTreeDeletion: false };
  if (!isFlowEnabled(detectTransactionFlowType(form.recordType), settings)) throw new Error('This Journey flow is disabled.');
  assertCurrent();
  return settings;
}

async function openReadableShellTransaction(
  view: Window, context: FeatureContext, form: NonNullable<ReturnType<typeof captureReadableJourneyTransaction>>,
): Promise<void> {
  const shell = view.document;
  const current = () => !context.scope?.signal.aborted && form.current();
  const assertCurrent = () => {
    if (!current() || isTransactionJourneyUnavailableNotice(form.doc)) throw new Error('The transaction frame changed.');
  };
  const authorize = () => authorizeReadableShellTransaction(form, assertCurrent);
  const settings = await authorize();
  const existing = authorizedOpeners.get(shell);
  if (existing && await existing()) return;
  assertCurrent();
  mountDisposers.get(shell)?.();
  const empty = shell.implementation.createHTMLDocument('');
  const report = buildLightweightTransactionJourneyReport(empty, form.url, { settings });
  const read: JourneyReportLoader = async (isOpen, signal) => {
    const { runTransactionJourneySearch } = await import('../../core/page-bridge/page-bridge');
    const payload = {
      recordId: form.recordId, recordType: form.recordType, url: report.current.url, documentTimeOrigin: form.documentTimeOrigin,
    };
    const assertOpen = () => {
      assertCurrent();
      if (!isOpen()) throw new Error('The Journey drawer was closed.');
    };
    // Retry only the receiver's explicit pre-query hydration response. A
    // populated mismatch, permission denial or query failure ends the read.
    const expiresAt = Date.now() + 12_000;
    for (const delay of [0, 200, 500, 1000, 2000]) {
      if (delay) {
        assertOpen();
        if (Date.now() + delay + 1000 > expiresAt) break;
        await new Promise<void>(resolve => {
          const finish = () => { view.clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
          const timer = view.setTimeout(finish, delay);
          signal.addEventListener('abort', finish, { once: true });
        });
      }
      assertOpen();
      const currentSettings = await authorize();
      assertOpen();
      const remaining = expiresAt - Date.now();
      if (remaining < 1000) break;
      const result = await runTransactionJourneySearch(payload, remaining);
      assertOpen();
      if (!result.ok) {
        if (result.error === 'Native transaction identity is not ready.') continue;
        throw new Error(result.error);
      }
      if (!result.data.current || result.data.current.recordId !== form.recordId || result.data.current.recordType !== form.recordType) {
        throw new Error('The native form returned a different transaction.');
      }
      return mergeTransactionJourneySearchResult(buildTransactionJourneyReport(form.doc, form.url, { settings: currentSettings }), result.data);
    }
    throw new Error('The native transaction did not become ready.');
  };
  const host = renderTransactionJourneyMap(shell, report, {
    sourceDocument: form.doc, currentUrl: form.url, settings, isCollapsed: true, isSurfaceCurrent: current,
    onToggleCollapse: collapsed => setJourneyRailExpanded(shell, !collapsed), takeReturnFocus: () => takeJourneyRailFocus(shell),
    loadOnOpen: read, loadRelationships: read,
    standardViewUrl: () => current() ? getJourneyStandardViewUrl(view) : undefined,
    shellNavigationUrl: link => {
      if (!current()) return link.url;
      const native = parseTransactionTarget(link.url);
      if (!native || native.url.origin !== view.location.origin || native.recordType !== link.recordType ||
        native.recordId !== link.recordId) return link.url;
      const slug = journeyNextSlugs.find(value => value.replace(/-/g, '') === native.recordType);
      if (!slug) return link.url;
      const href = new URL('/next/' + slug + '/' + native.recordId, native.url.origin).href;
      const next = getJourneyNextTarget(href);
      return next?.recordType === native.recordType && next.recordId === native.recordId ? href : link.url;
    },
  });
  host.dataset.nspJourneyShellOwner = 'true';
  // This signal changes presentation only. Each child still checks its own lease before reading.
  const notifyChild = () => { try { form.doc.dispatchEvent(new Event(shellDisplayEvent)); } catch { /* The old document may have retired. */ } };
  shellTransactions.set(shell, current);
  notifyChild();
  const open = async () => current() && renderedOpeners.get(shell)?.() === true;
  authorizedOpeners.set(shell, open);
  const unwatch = watchReadableJourneyHost(view, () => { if (!current()) dispose(); }, view);
  function dispose() {
    if (mountDisposers.get(shell) !== dispose) return;
    mountDisposers.delete(shell);
    authorizedOpeners.delete(shell);
    shellTransactions.delete(shell);
    setJourneyRailExpanded(shell, false);
    unwatch();
    cleanupTransactionJourneyMap(shell);
    notifyChild();
  }
  mountDisposers.set(shell, dispose);
  context.scope?.add(dispose);
  if (!await open()) { dispose(); throw new Error('The transaction frame changed.'); }
}

function mountTransactionJourneyMap(context: FeatureContext): void {
  const doc = document;
  const shell = doc.defaultView;
  const shellTarget = shell && getJourneyNextTarget(shell.location.href);
  if (shell && shell === shell.top && context.frame?.isTopFrame !== false && shellTarget) {
    if (shell.location.href === context.url && isFlowEnabled(detectTransactionFlowType(shellTarget.recordType), context.settings ?? {})) {
      mountJourneyRail(shell, context, authorizeReadableShellTransaction);
    } else { disposeJourneyRail(doc); }
    if (!shellTransactions.get(doc)?.()) mountDisposers.get(doc)?.();
    return;
  }
  disposeJourneyRail(doc);
  mountDisposers.get(doc)?.();
  if (!isTransactionJourneyPage(context.url)) return;
  const embedded = context.frame?.isTopFrame === false || doc.defaultView?.top !== doc.defaultView;
  if (embedded && (doc.defaultView?.parent !== doc.defaultView?.top || new URL(context.url).searchParams.get('classicIframe') !== 'T')) return;
  if (!currentDocumentTargetMatches(doc, context.url) || isTransactionJourneyUnavailableNotice(doc)) return;
  const settings = { ...context.settings, ...(embedded ? { allowTreeDeletion: false } : {}) } as TransactionJourneySettings;
  let lease: JourneyChildLease | undefined;
  let admitted = !embedded;
  const view = doc.defaultView!;
  function presentedByShell() {
    try {
      const top = view.top, frame = view.frameElement;
      return !!frame && !!top && frame.ownerDocument === top.document
        && top.document.querySelector('#' + HOST_ID + '[data-nsp-journey-shell-owner]') !== null;
    } catch { return false; }
  }
  const isSurfaceCurrent = () => !context.scope?.signal.aborted && (!embedded
    || (lease?.verifiesDocument() === true && (matchesReadableJourneyHost(view) ?? admitted) && !presentedByShell()));
  const confirmSurface = async () => isSurfaceCurrent() && (!embedded || matchesReadableJourneyHost(view) === true
    || await lease?.check() === true) && isSurfaceCurrent();
  const loadVisible = async () => {
    if (embedded && !await confirmSurface()) throw new Error('Transaction frame changed.');
    return loadTransactionJourneyReport(doc, context.url, settings);
  };
  const loadOnOpen = async (isCurrent: () => boolean) => {
    const visible = await loadVisible();
    if (!isCurrent() || (embedded && !await confirmSurface()) || !isCurrent()) return visible;
    return loadTransactionJourneyReportWithSearch(doc, context.url, visible, settings);
  };
  let mounted: HTMLElement | undefined;
  const reconcile = () => {
    if (!isSurfaceCurrent()) {
      if (mounted) cleanupTransactionJourneyMap(doc);
      mounted = undefined;
      return;
    }
    if (mounted?.isConnected) return;
    const placeholder = buildLightweightTransactionJourneyReport(doc, context.url, { settings });
    mounted = renderTransactionJourneyMap(doc, placeholder, {
      currentUrl: context.url, defaultCollapsed: settings.defaultCollapsed ?? true,
      loadReport: loadVisible, loadOnOpen, settings, isSurfaceCurrent, confirmSurface: embedded ? confirmSurface : undefined,
    });
  };
  const open = async () => {
    if (!currentDocumentTargetMatches(doc, context.url) || isTransactionJourneyUnavailableNotice(doc) || !await confirmSurface()) return false;
    reconcile();
    return renderedOpeners.get(doc)?.() === true;
  };
  authorizedOpeners.set(doc, open);
  let unwatch: (() => void) | undefined;
  let unlisten: (() => void) | undefined;
  if (embedded) {
    lease = observeJourneyChild(view, allowed => { admitted = allowed; reconcile(); });
    if (isJourneyNextRecordType(parseTransactionTarget(context.url)?.recordType ?? '')) {
      doc.addEventListener(shellDisplayEvent, reconcile);
      unwatch = watchReadableJourneyHost(view, reconcile);
      unlisten = listenForJourneyOpen(view, isSurfaceCurrent, async expiresAt => {
        const { launchFeature } = await import('../../core/content-orchestrator');
        if (!isSurfaceCurrent() || !currentDocumentTargetMatches(doc, context.url)) return false;
        const result = await launchFeature('transaction-journey-map', context.url, { isTopFrame: false }, { expiresAt });
        return result.ok || (result.error === 'A matching transaction frame is unavailable.' ? false : 'blocked');
      });
    }
  }
  const dispose = () => {
    if (mountDisposers.get(doc) !== dispose) return;
    mountDisposers.delete(doc);
    authorizedOpeners.delete(doc);
    unlisten?.();
    doc.removeEventListener(shellDisplayEvent, reconcile);
    unwatch?.();
    lease?.dispose();
    cleanupTransactionJourneyMap(doc);
  };
  mountDisposers.set(doc, dispose);
  context.scope?.add(dispose);
  reconcile();
}

const entry: FeatureEntry = {
  onDisable() { disposeJourneyRail(document); mountDisposers.get(document)?.(); },
  onEnable: mountTransactionJourneyMap,
  onPageLoad: mountTransactionJourneyMap,
  async onAction(context) {
    const doc = document;
    const view = doc.defaultView!;
    const settings = context.settings as TransactionJourneySettings | undefined;
    const shellTarget = getJourneyNextTarget(view.location.href);
    if (context.frame?.isTopFrame !== false && view === view.top && shellTarget) {
      if (!isFlowEnabled(detectTransactionFlowType(shellTarget.recordType), settings ?? {})) throw new Error('This Journey flow is disabled.');
      if (!getJourneyStandardViewUrl(view)) throw new Error('A matching transaction frame is unavailable.');
      const form = captureReadableJourneyTransaction(view);
      if (form) return openReadableShellTransaction(view, context, form);
      await openJourneyFromShell(view, () => !context.scope?.signal.aborted && view.location.href === context.url);
      return;
    }
    const target = parseTransactionTarget(context.url);
    if (target && !isFlowEnabled(detectTransactionFlowType(target.recordType), settings ?? {})) throw new Error('This Journey flow is disabled.');
    if (!await authorizedOpeners.get(doc)?.()) throw new Error('A matching transaction frame is unavailable.');
  },
};

export default entry;
