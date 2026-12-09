import {
  claimOverlay,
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
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { runRecordWriteOperation } from '../../core/page-bridge/page-write-runner';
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

export interface RenderTransactionJourneyOptions {
  currentUrl?: string;
  defaultCollapsed?: boolean;
  isCollapsed?: boolean;
  loadReport?: () => Promise<TransactionJourneyReport>;
  onToggleCollapse?: (collapsed: boolean) => void;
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
const detailsSessions = new WeakMap<Document, { close: (restoreFocus?: boolean) => void }>();
const mountGenerations = new WeakMap<Document, number>();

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

const TRANSACTION_FILE_TO_RECORD_TYPE: Record<string, string> = {
  // Order to Cash
  cashrfnd: 'cashrefund',
  cashrefund: 'cashrefund',
  cashsale: 'cashsale',
  custcred: 'creditmemo',
  customercredit: 'creditmemo',
  customerpayment: 'customerpayment',
  customerrefund: 'customerrefund',
  custinvc: 'invoice',
  custpymt: 'customerpayment',
  custrfnd: 'customerrefund',
  estimate: 'estimate',
  invoice: 'invoice',
  itemfulfillment: 'itemfulfillment',
  itemship: 'itemfulfillment',
  opportunity: 'opportunity',
  opprtnty: 'opportunity',
  returnauthorization: 'returnauthorization',
  rtnauth: 'returnauthorization',
  salesord: 'salesorder',
  salesorder: 'salesorder',

  // Procure to Pay
  itemrcpt: 'itemreceipt',
  itemreceipt: 'itemreceipt',
  purchaserequisition: 'purchaserequisition',
  purchaseorder: 'purchaseorder',
  purchord: 'purchaseorder',
  purchreq: 'purchaserequisition',
  vendauth: 'vendorreturnauthorization',
  vendbill: 'vendorbill',
  vendcred: 'vendorcredit',
  vendorbill: 'vendorbill',
  vendorcredit: 'vendorcredit',
  vendorpayment: 'vendorpayment',
  vendorreturnauthorization: 'vendorreturnauthorization',
  vendpymt: 'vendorpayment',
};

const ORDER_TO_CASH_STAGE_ORDER = new Map(ORDER_TO_CASH_STAGES.map((stage, index) => [stage.id, index]));
const PROCURE_TO_PAY_STAGE_ORDER = new Map(PROCURE_TO_PAY_STAGES.map((stage, index) => [stage.id, index]));

function normalizeWhitespace(value: string | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').slice(0, 2_000);
}

export function normalizeTransactionRecordType(value: string | undefined): string | undefined {
  const normalized = value?.toLowerCase().replace(/\.nl$/i, '').replace(/[^a-z0-9]/g, '');
  if (!normalized) return undefined;
  return TRANSACTION_FILE_TO_RECORD_TYPE[normalized] ?? normalized;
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
  const text = normalizeWhitespace(doc.body?.innerText || doc.body?.textContent || '').slice(0, 40_000).toLowerCase();
  return /record does not exist|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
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

  return {
    evidenceSource,
    recordId: target.recordId,
    recordType: target.recordType,
    stageId,
    text,
    url: buildSafeTransactionUrl(target.url, target.recordType, target.recordId),
  };
}

function searchRecordLabel(record: TransactionJourneySearchRecord): string {
  const label = normalizeWhitespace(record.text) || normalizeWhitespace(record.tranId);
  if (label) return label;
  if (record.recordType && record.recordId) return `${record.recordType} #${record.recordId}`;
  return record.recordType ?? 'Related transaction';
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
    text: searchRecordLabel(record).slice(0, 160),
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
  const source = parseTransactionTarget(currentUrl);
  if (!source) return [];
  const currentPage = source.url;
  const flowType = detectTransactionFlowType(source.recordType);

  const links: TransactionJourneyLink[] = [];
  const seen = new Set<string>();
  const current = inferTransactionRecordFromUrl(currentPage.toString());
  const currentKey = transactionIdentityKey(current.recordType, current.recordId);
  const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .slice(0, TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT);
  for (const anchor of anchors) {
    const link = classifyTransactionLink(anchor, currentPage, currentUrl, 'visible-link', flowType, settings);
    if (!link) continue;
    const key = transactionLinkIdentityKey(link);
    if ((currentKey && key === currentKey) || seen.has(key)) continue;
    seen.add(key);
    links.push(link);
    if (links.length >= TRANSACTION_JOURNEY_LINK_LIMIT) break;
  }

  const stageOrderMap = flowType === 'procure-to-pay' ? PROCURE_TO_PAY_STAGE_ORDER : ORDER_TO_CASH_STAGE_ORDER;

  return links.sort((a, b) => {
    const stageDelta = (stageOrderMap.get(a.stageId) ?? 999) - (stageOrderMap.get(b.stageId) ?? 999);
    if (stageDelta) return stageDelta;
    return `${a.recordType}:${a.text}`.localeCompare(`${b.recordType}:${b.text}`);
  });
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
            text: value,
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
    text: current.tranId ? `${current.recordType ?? 'transaction'} ${current.tranId}` : current.recordType ?? 'Current transaction',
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
      primaryLink: stageLinks[0] ?? selfLink,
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
  const tranId = doc.querySelector<HTMLElement>('#tranid')?.textContent?.trim() ||
    doc.querySelector<HTMLElement>('.uir-record-id')?.textContent?.trim();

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
    tranId: findCurrentRecordField(currentRecord.snapshot, 'tranid'),
    url: currentFromUrl.url,
  };

  const links = collectTransactionJourneyLinks(root, currentUrl, settings);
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
  const linkCandidatesTotal = root.querySelectorAll('a[href]').length;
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
    tranId: report.current.tranId || searchResult.current?.tranId,
  };
  const links = [...report.links];
  const evidence = [...report.evidence];
  const warnings = [...report.warnings, ...searchResult.warnings];
  const settings = report.settings ?? {};

  for (const record of searchResult.relatedTransactions.slice(0, TRANSACTION_JOURNEY_LINK_LIMIT)) {
    const link = transactionLinkFromSearchRecord(record, currentPage, report.flowType, settings);
    const added = pushUniqueLink(links, link);
    const recordType = normalizeTransactionRecordType(record.recordType);
    const stageId = stageIdForRecordType(recordType, report.flowType, settings);
    if (!stageId) continue;
    if (evidence.length < TRANSACTION_JOURNEY_EVIDENCE_LIMIT) evidence.push({
      confidence: added ? 'high' : 'medium',
      rawId: record.recordId,
      rawLabel: searchRecordLabel(record),
      rawUrl: link?.url ?? record.url,
      recordId: record.recordId,
      recordType,
      source: record.source === 'N/query' ? 'read-query' : 'read-search',
      stageId,
    });
  }

  const dedupedWarnings = [...new Set(warnings)];
  const hasCreatedFromSearchEvidence = searchResult.relatedTransactions.some((record) => {
    if (record.relationship !== 'created-from') return false;
    return Boolean(stageIdForRecordType(normalizeTransactionRecordType(record.recordType), report.flowType, settings));
  });
  const resolvedWarnings = hasCreatedFromSearchEvidence
    ? dedupedWarnings.filter((warning) => !isCreatedFromInferenceWarning(warning))
    : dedupedWarnings;
  return {
    ...report,
    capture: {
      ...report.capture,
      evidenceCaptured: evidence.length,
      linksCaptured: links.length,
      truncated: report.capture.truncated ||
        searchResult.relatedTransactions.length > TRANSACTION_JOURNEY_LINK_LIMIT ||
        links.length >= TRANSACTION_JOURNEY_LINK_LIMIT ||
        evidence.length >= TRANSACTION_JOURNEY_EVIDENCE_LIMIT,
    },
    current,
    enrichment: {
      note: 'Includes explicit read-only N/query SuiteQL enrichment for transactionLine Created From, sibling transactions from the same source, line-link applications, plus N/search fallback when NetSuite exposes those fields there. No writes, transforms, or native Run/Submit controls are used.',
      status: searchResult.warnings.length ? 'search-partial' : 'search-ok',
    },
    evidence,
    links,
    stages: buildStages(current, links, evidence, report.flowType, settings),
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
  const report = baseReport ?? (await loadTransactionJourneyReport(root, currentUrl, settings));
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

function currentDisplayType(report: TransactionJourneyReport): string {
  const type = report.current.recordType ?? 'transaction';
  const labels: Record<string, string> = {
    // Order to Cash
    cashrefund: 'Cash Refund',
    cashsale: 'Cash Sale',
    creditmemo: 'Credit Memo',
    customercredit: 'Customer Credit',
    customerpayment: 'Customer Payment',
    customerrefund: 'Customer Refund',
    estimate: 'Quote / Estimate',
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
  const current = `${currentDisplayType(report)}${report.current.tranId ? ` ${report.current.tranId}` : ''}`;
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
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    #${HOST_ID} {
      background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
      border: 1px solid #d6dee8;
      border-radius: 7px;
      color: #1f2933;
      font: 13px/1.4 Arial, Helvetica, sans-serif;
      margin: 8px 0;
      padding: 12px;
      position: relative;
      z-index: 5;
    }
    #${HOST_ID} * { box-sizing: border-box; }
    #${HOST_ID}.nsp-tjm-collapsed {
      background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
      border: 1px solid #d6dee8;
      border-radius: 6px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      margin: 6px 0;
      padding: 4px 10px;
    }
    #${HOST_ID} .nsp-tjm-ribbon {
      align-items: center;
      cursor: pointer;
      display: flex;
      gap: 10px;
      justify-content: space-between;
      min-height: 28px;
      user-select: none;
    }
    #${HOST_ID} .nsp-tjm-ribbon:focus-visible {
      outline: 2px solid #0066cc;
      outline-offset: 1px;
    }
    #${HOST_ID} .nsp-tjm-ribbon-left {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    #${HOST_ID} .nsp-tjm-ribbon-title {
      color: #102a43;
      font-size: 13px;
      font-weight: 700;
    }
    #${HOST_ID} .nsp-tjm-ribbon-hint {
      color: #627d98;
      font-size: 11px;
      font-style: italic;
    }
    #${HOST_ID} .nsp-tjm-badge {
      border-radius: 999px;
      display: inline-flex;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.3;
      padding: 1px 7px;
    }
    #${HOST_ID} .nsp-tjm-badge-flow {
      background: #ebf8ff;
      border: 1px solid #bae3ff;
      color: #00508a;
    }
    #${HOST_ID} .nsp-tjm-badge-target {
      background: #f0f4f8;
      border: 1px solid #d9e2ec;
      color: #334e68;
    }
    #${HOST_ID} .nsp-tjm-header {
      align-items: center;
      display: flex;
      gap: 10px;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    #${HOST_ID} .nsp-tjm-title {
      align-items: center;
      display: flex;
      font-size: 15px;
      font-weight: 700;
      gap: 8px;
    }
    #${HOST_ID} .nsp-tjm-summary { color: #52606d; font-size: 12px; margin-top: 2px; }
    #${HOST_ID} .nsp-tjm-toolbar { display: flex; flex-wrap: wrap; gap: 6px; }
    #${HOST_ID} .nsp-tjm-btn {
      align-items: center;
      background: #fff;
      border: 1px solid #b6c5d6;
      border-radius: 4px;
      color: #102a43;
      cursor: pointer;
      display: inline-flex;
      font: inherit;
      gap: 5px;
      padding: 4px 8px;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    #${HOST_ID} .nsp-tjm-btn:hover:not(:disabled) {
      background: #f0f4f8;
      border-color: #486581;
    }
    #${HOST_ID} .nsp-tjm-btn:disabled { cursor: wait; opacity: 0.65; }
    @keyframes nsp-tjm-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    #${HOST_ID} .nsp-tjm-spinner {
      animation: nsp-tjm-spin 0.8s linear infinite;
    }
    #${HOST_ID} .nsp-tjm-btn-danger {
      background: #fff5f5;
      border-color: #fca5a5;
      color: #b91c1c;
      font-weight: 700;
    }
    #${HOST_ID} .nsp-tjm-btn-danger:hover:not(:disabled) {
      background: #fee2e2;
      border-color: #ef4444;
    }
    #${HOST_ID} .nsp-tjm-stages {
      display: grid;
      gap: 8px;
      grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
      position: relative;
    }
    #${HOST_ID} .nsp-tjm-stage {
      background: #fff;
      border: 1px solid #d9e2ec;
      border-radius: 6px;
      min-height: 56px;
      padding: 8px;
      position: relative;
    }
    #${HOST_ID} .nsp-tjm-stage::before {
      border-radius: 999px;
      content: "";
      display: block;
      height: 4px;
      margin-bottom: 7px;
      width: 100%;
    }
    #${HOST_ID} .nsp-tjm-stage-label { display: block; font-weight: 700; }
    #${HOST_ID} .nsp-tjm-stage-meta { color: #52606d; display: block; font-size: 11px; margin-top: 4px; }
    #${HOST_ID} .nsp-tjm-current { background: #edf8ff; border-color: #2486c8; box-shadow: inset 0 0 0 1px #2486c8; }
    #${HOST_ID} .nsp-tjm-current::before { background: #2486c8; }
    #${HOST_ID} .nsp-tjm-observed { background: #f1f8f2; border-color: #7ab77e; }
    #${HOST_ID} .nsp-tjm-observed::before { background: #4f9f58; }
    #${HOST_ID} .nsp-tjm-missing { background: #fff; border-color: #d9e2ec; color: #3e4c59; }
    #${HOST_ID} .nsp-tjm-missing::before { background: #d9e2ec; }
    #${HOST_ID} .nsp-tjm-na { background: #f8fafc; border-style: dashed; color: #64748b; }
    #${HOST_ID} .nsp-tjm-na::before { background: #cbd5e1; }
    #${HOST_ID} .nsp-tjm-past { opacity: 0.95; }
    #${HOST_ID} .nsp-tjm-future { opacity: 0.82; }
    #${HOST_ID} .nsp-tjm-status {
      align-items: center;
      color: #334e68;
      display: flex;
      flex-wrap: wrap;
      font-size: 12px;
      gap: 6px;
      margin-top: 9px;
      min-height: 20px;
    }
    #${HOST_ID} .nsp-tjm-chip {
      background: #eef2f7;
      border: 1px solid #d6dee8;
      border-radius: 999px;
      padding: 2px 7px;
    }
    #${HOST_ID} .nsp-tjm-chip-warning {
      background: #fff7ed;
      border-color: #fdba74;
      color: #7c2d12;
    }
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

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Scoped Overrides                                 */
    /* ========================================================================== */
    body.uir-classic #${HOST_ID},
    .uir-page-title ~ #${HOST_ID} {
      border-color: #cbd5e1;
      font-family: Arial, Helvetica, sans-serif;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Scoped Overrides                                 */
    /* ========================================================================== */
    body.ns-redwood #${HOST_ID},
    [data-theme="redwood"] #${HOST_ID},
    .oracle-redwood #${HOST_ID} {
      border-radius: 8px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
    }
    body.ns-redwood #${HOST_ID}.nsp-tjm-collapsed,
    [data-theme="redwood"] #${HOST_ID}.nsp-tjm-collapsed,
    .oracle-redwood #${HOST_ID}.nsp-tjm-collapsed {
      background: #ffffff;
      border-color: #d1d5db;
      border-radius: 8px;
    }
    body.ns-redwood #${HOST_ID} .nsp-tjm-stage,
    [data-theme="redwood"] #${HOST_ID} .nsp-tjm-stage {
      border-radius: 8px;
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Theme Scoped Overrides                 */
    /* ========================================================================== */
    body.ns-next #${HOST_ID},
    [data-theme="next"] #${HOST_ID},
    .suite-experience #${HOST_ID} {
      border-radius: 6px;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
  `);
}

function placeHost(doc: Document, host: HTMLElement): void {
  const title = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1');
  if (title?.parentElement) {
    title.insertAdjacentElement('afterend', host);
    return;
  }

  const bodyAnchor = doc.querySelector<HTMLElement>('#div__body, form[name="main_form"], #main_form');
  if (bodyAnchor?.parentElement) {
    bodyAnchor.insertAdjacentElement('beforebegin', host);
    return;
  }

  (doc.body || doc.documentElement).prepend(host);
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
      if (stage.links.length > 0 && stage.status !== 'current') {
        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('aria-label', `Select ${stage.label} transactions for deletion`);
        checkbox.addEventListener('change', () => {
          for (const link of stage.links) {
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
      anchor.href = link.url;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      anchor.textContent = link.text;
      linksCell.append(anchor, doc.createElement('br'));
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
      const targetLinks = report.links.filter((link) => selectedLinkKeys.has(transactionLinkIdentityKey(link)));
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

  const renderCollapsed = () => {
    closeDetailsPanel(doc);
    host.replaceChildren();
    host.className = 'nsp-tjm-collapsed';

    const ribbon = doc.createElement('div');
    ribbon.className = 'nsp-tjm-ribbon';
    ribbon.setAttribute('role', 'button');
    ribbon.setAttribute('tabindex', '0');
    ribbon.setAttribute('aria-expanded', 'false');
    ribbon.setAttribute('title', 'Click to expand & load lifecycle stage map');

    const ribbonLeft = doc.createElement('div');
    ribbonLeft.className = 'nsp-tjm-ribbon-left';
    const routeIcon = createSvgIcon(doc, 'route', { size: 16 });
    const ribbonTitle = doc.createElement('strong');
    ribbonTitle.className = 'nsp-tjm-ribbon-title';
    ribbonTitle.textContent = 'Transaction Journey';

    const flowBadge = doc.createElement('span');
    flowBadge.className = 'nsp-tjm-badge nsp-tjm-badge-flow';
    flowBadge.textContent = currentReport.flowType === 'procure-to-pay' ? 'Procure-to-Pay' : 'Order-to-Cash';

    const targetBadge = doc.createElement('span');
    targetBadge.className = 'nsp-tjm-badge nsp-tjm-badge-target';
    const displayType = currentDisplayType(currentReport);
    targetBadge.textContent = `${displayType}${currentReport.current.tranId ? ` #${currentReport.current.tranId}` : currentReport.current.recordId ? ` #${currentReport.current.recordId}` : ''}`;

    const hint = doc.createElement('span');
    hint.className = 'nsp-tjm-ribbon-hint';
    const isLazy = currentReport.stages.length === 0;
    hint.textContent = isLazy ? 'Click to expand & load lifecycle stage map' : pipelineSummary(currentReport);

    ribbonLeft.append(routeIcon, ribbonTitle, flowBadge, targetBadge, hint);

    const ribbonRight = doc.createElement('div');
    ribbonRight.className = 'nsp-tjm-ribbon-right';
    const expandBtn = doc.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'nsp-tjm-btn nsp-tjm-btn-toggle';
    expandBtn.setAttribute('aria-expanded', 'false');
    expandBtn.setAttribute('title', 'Expand transaction journey');
    expandBtn.append(createSvgIcon(doc, 'chevron-right', { size: 14 }), 'Expand');

    ribbonRight.append(expandBtn);
    ribbon.append(ribbonLeft, ribbonRight);
    host.append(ribbon);

    let isExpanding = false;
    const expand = async () => {
      if (isExpanding) return;
      if (currentReport.stages.length === 0 && options.loadReport) {
        isExpanding = true;
        expandBtn.disabled = true;
        expandBtn.setAttribute('aria-busy', 'true');
        expandBtn.replaceChildren();
        const spinIcon = createSvgIcon(doc, 'spinner', { size: 14 });
        spinIcon.classList.add('nsp-tjm-spinner');
        expandBtn.append(spinIcon, 'Loading...');
        hint.textContent = 'Loading journey stages & related transactions...';
        try {
          const loadedReport = await options.loadReport();
          if (!host.isConnected || !currentDocumentTargetMatches(root, targetUrl)) {
            cleanupTransactionJourneyMap(root);
            return;
          }
          currentReport = loadedReport;
          isCollapsed = false;
          options.onToggleCollapse?.(false);
          renderExpanded();
        } catch (error) {
          hint.textContent = error instanceof Error ? error.message : String(error);
          expandBtn.disabled = false;
          expandBtn.setAttribute('aria-busy', 'false');
          expandBtn.replaceChildren();
          expandBtn.append(createSvgIcon(doc, 'chevron-right', { size: 14 }), 'Retry');
        } finally {
          isExpanding = false;
        }
      } else {
        isCollapsed = false;
        options.onToggleCollapse?.(false);
        renderExpanded();
      }
    };

    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void expand();
    });
    ribbon.addEventListener('click', () => {
      void expand();
    });
    ribbon.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void expand();
      }
    });
  };

  const renderExpanded = () => {
    closeDetailsPanel(doc);
    host.replaceChildren();
    host.className = '';

    const header = doc.createElement('div');
    header.className = 'nsp-tjm-header';
    const titleWrap = doc.createElement('div');
    const title = doc.createElement('div');
    title.className = 'nsp-tjm-title';
    title.append(createSvgIcon(doc, 'route', { size: 16 }), currentReport.flowType === 'procure-to-pay' ? 'Transaction Journey (Procure-to-Pay)' : 'Transaction Journey (Order-to-Cash)');
    const summary = doc.createElement('div');
    summary.className = 'nsp-tjm-summary';
    summary.textContent = pipelineSummary(currentReport);
    titleWrap.append(title, summary);

    const toolbar = doc.createElement('div');
    toolbar.className = 'nsp-tjm-toolbar';
    const refresh = doc.createElement('button');
    refresh.type = 'button';
    refresh.className = 'nsp-tjm-btn';
    refresh.append(createSvgIcon(doc, 'refresh', { size: 14 }), 'Refresh visible evidence');

    const readSearch = doc.createElement('button');
    readSearch.type = 'button';
    readSearch.className = 'nsp-tjm-btn';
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

    const collapse = doc.createElement('button');
    collapse.type = 'button';
    collapse.className = 'nsp-tjm-btn nsp-tjm-btn-collapse';
    collapse.setAttribute('aria-expanded', 'true');
    collapse.setAttribute('title', 'Collapse transaction journey');
    collapse.append(createSvgIcon(doc, 'chevron-down', { size: 14 }), 'Collapse');

    toolbar.append(refresh, readSearch, copyJson, copyMarkdown, details, collapse);
    header.append(titleWrap, toolbar);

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
    for (const warning of currentReport.warnings.slice(0, 2)) {
      const warningChip = doc.createElement('span');
      warningChip.className = 'nsp-tjm-chip nsp-tjm-chip-warning';
      warningChip.textContent = friendlyWarning(warning);
      status.append(warningChip);
    }

    collapse.addEventListener('click', () => {
      isCollapsed = true;
      options.onToggleCollapse?.(true);
      renderCollapsed();
    });

    const setReadBusy = (button: HTMLButtonElement, busy: boolean) => {
      refresh.disabled = busy;
      readSearch.disabled = busy;
      button.setAttribute('aria-busy', String(busy));
    };

    refresh.addEventListener('click', async () => {
      if (host.getAttribute('aria-busy') === 'true') return;
      setReadBusy(refresh, true);
      host.setAttribute('aria-busy', 'true');
      status.textContent = 'Refreshing visible evidence...';
      try {
        const next = await (options.loadReport ?? (() => loadTransactionJourneyReport(root, targetUrl, options.settings)))();
        if (!host.isConnected || !currentDocumentTargetMatches(root, targetUrl)) {
          cleanupTransactionJourneyMap(root);
          return;
        }
        currentReport = next;
        renderExpanded();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        setReadBusy(refresh, false);
        host.setAttribute('aria-busy', 'false');
      }
    });

    readSearch.addEventListener('click', async () => {
      if (host.getAttribute('aria-busy') === 'true') return;
      setReadBusy(readSearch, true);
      host.setAttribute('aria-busy', 'true');
      status.textContent = 'Searching related transactions read-only...';
      try {
        const next = await loadTransactionJourneyReportWithSearch(root, targetUrl, currentReport, options.settings);
        if (!host.isConnected || !currentDocumentTargetMatches(root, targetUrl)) {
          cleanupTransactionJourneyMap(root);
          return;
        }
        currentReport = next;
        renderExpanded();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        setReadBusy(readSearch, false);
        host.setAttribute('aria-busy', 'false');
      }
    });

    copyJson.addEventListener('click', () => {
      void copyTransactionJourneyReport(JSON.stringify(currentReport, null, 2), status, copyJson, 'JSON');
    });
    copyMarkdown.addEventListener('click', () => {
      void copyTransactionJourneyReport(serializeTransactionJourneyMarkdown(currentReport), status, copyMarkdown, 'Markdown');
    });
    details.addEventListener('click', () => {
      if (!host.isConnected || !host.contains(details) || !status.isConnected
        || doc.documentElement !== renderedDocumentRoot || doc.defaultView !== renderedView
        || (renderedView && renderedView.document !== doc) || doc.location?.href !== renderedDocumentUrl) return;
      renderDetailsPanel(doc, currentReport, options, details, status);
    });

    host.append(header, stages, status);
  };

  if (isCollapsed) {
    renderCollapsed();
  } else {
    renderExpanded();
  }

  placeHost(doc, host);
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
    `- Current: ${escapeJourneyMarkdownText(report.current.recordType ?? 'transaction')}${report.current.tranId ? ` ${escapeJourneyMarkdownText(report.current.tranId)}` : ''}`,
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

  lines.push('', `Limit: ${escapeJourneyMarkdownText(report.enrichment.note)}`);
  if (report.warnings.length) {
    lines.push('', 'Warnings:', ...report.warnings.map((warning) => `- ${escapeJourneyMarkdownText(warning)}`));
  }
  return lines.join('\n');
}

export function cleanupTransactionJourneyMap(root: ParentNode = document): void {
  const doc = getDocument(root);
  mountGenerations.set(doc, (mountGenerations.get(doc) ?? 0) + 1);
  removeTransactionJourneyMap(doc);
}

function removeTransactionJourneyMap(doc: Document): void {
  doc.getElementById(HOST_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
  closeDetailsPanel(doc);
}

async function mountTransactionJourneyMap(context: FeatureContext): Promise<void> {
  const doc = document;
  const generation = (mountGenerations.get(doc) ?? 0) + 1;
  mountGenerations.set(doc, generation);
  if (!isTransactionJourneyPage(context.url) || isTransactionJourneyUnavailableNotice(doc) || !currentDocumentTargetMatches(doc, context.url)) {
    cleanupTransactionJourneyMap(document);
    return;
  }

  const settings = (context.settings ?? {}) as TransactionJourneySettings;
  const startCollapsed = settings.defaultCollapsed ?? true;

  if (startCollapsed) {
    const placeholder = buildLightweightTransactionJourneyReport(doc, context.url, { settings });
    renderTransactionJourneyMap(doc, placeholder, {
      currentUrl: context.url,
      defaultCollapsed: true,
      loadReport: () => loadTransactionJourneyReport(doc, context.url, settings),
      settings,
    });
    return;
  }

  const initial = buildTransactionJourneyReport(doc, context.url, { settings });
  renderTransactionJourneyMap(doc, initial, {
    currentUrl: context.url,
    defaultCollapsed: false,
    loadReport: () => loadTransactionJourneyReport(doc, context.url, settings),
    settings,
  });
  try {
    const report = await loadTransactionJourneyReport(doc, context.url, settings);
    if (
      mountGenerations.get(doc) !== generation ||
      !currentDocumentTargetMatches(doc, context.url) ||
      !doc.getElementById(HOST_ID)
    ) return;
    renderTransactionJourneyMap(doc, report, {
      currentUrl: context.url,
      defaultCollapsed: false,
      loadReport: () => loadTransactionJourneyReport(doc, context.url, settings),
      settings,
    });
  } catch {
    if (mountGenerations.get(doc) !== generation || !currentDocumentTargetMatches(doc, context.url)) {
      removeTransactionJourneyMap(doc);
    }
  }
}

const entry: FeatureEntry = {
  onDisable() {
    cleanupTransactionJourneyMap(document);
  },
  onEnable(context) {
    void mountTransactionJourneyMap(context);
  },
  onPageLoad(context) {
    void mountTransactionJourneyMap(context);
  },
};

export default entry;
